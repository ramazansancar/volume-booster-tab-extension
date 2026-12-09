const { test, expect, tabState } = require('../fixtures');
const { installContent, apply, probe } = require('../content-fixture');

// Both values belong to the synthetic Opus fixture in e2e/media.
const kid = Buffer.from('102030405060708090a0b0c0d0e0f000', 'hex').toString('base64url');
const key = Buffer.from('00112233445566778899aabbccddeeff', 'hex').toString('base64url');

for (const license of ['valid', 'invalid']) {
  test(
    'encrypted audio with ' + license + ' Clear Key license data',
    async ({ app, extension, page, site }, info) => {
      const player = app.player || page;
      await player.goto(site.url + '/protected');
      if (extension) {
        await app.open('popup');
        await app.panel.locator('[data-preset="200"]').click();
        await expect(app.panel.locator('#gain-value')).toHaveText('200%');
      } else {
        await installContent(player, info.project.metadata.target);
        await apply(player, { gain: 2 });
      }
      const count = async () =>
        extension
          ? (await tabState(app.panel, player.url())).mediaElementCount
          : (await probe(player)).count;
      await player.evaluate(async () => {
        const audio = document.querySelector('audio');
        audio.addEventListener(
          'encrypted',
          (event) => {
            window.encryption = { type: event.initDataType, data: event.initData };
          },
          { once: true },
        );
        const source = new MediaSource();
        const opened = new Promise((resolve) =>
          source.addEventListener('sourceopen', resolve, { once: true }),
        );
        audio.src = URL.createObjectURL(source);
        const response = await fetch('/clearkey.webm');
        if (!response.ok)
          throw new Error('Encrypted audio fixture unavailable: ' + response.status);
        const bytes = await response.arrayBuffer();
        await opened;
        const buffer = source.addSourceBuffer('audio/webm; codecs="opus"');
        const appended = new Promise((resolve) =>
          buffer.addEventListener('updateend', resolve, { once: true }),
        );
        buffer.appendBuffer(bytes);
        await appended;
        source.endOfStream();
      });
      await player.locator('button').click();
      await player.waitForFunction(() => !!window.encryption, null, { timeout: 8000 });
      expect(await player.evaluate(() => document.querySelector('audio').mediaKeys)).toBeNull();
      expect(await count()).toBe(0);

      const challenge = await player.evaluate(async () => {
        const access = await navigator.requestMediaKeySystemAccess('org.w3.clearkey', [
          {
            initDataTypes: ['webm'],
            audioCapabilities: [{ contentType: 'audio/webm; codecs="opus"' }],
          },
        ]);
        const keys = await access.createMediaKeys();
        await document.querySelector('audio').setMediaKeys(keys);
        const session = keys.createSession('temporary');
        window.keySession = session;
        const requested = new Promise((resolve) =>
          session.addEventListener(
            'message',
            (event) => resolve(JSON.parse(new TextDecoder().decode(event.message))),
            { once: true },
          ),
        );
        await session.generateRequest(window.encryption.type, window.encryption.data);
        return requested;
      });
      expect(challenge.kids).toEqual([kid]);
      if (license === 'invalid') {
        expect(
          await player.evaluate(async () => {
            try {
              await window.keySession.update(new TextEncoder().encode('{}'));
              return 'accepted';
            } catch (error) {
              return error.name;
            }
          }),
        ).toBe('TypeError');
        expect(await player.evaluate(() => window.keySession.keyStatuses.size)).toBe(0);
        expect(await player.locator('audio').evaluate((audio) => audio.currentTime)).toBe(0);
        expect(await count()).toBe(0);
        return;
      }
      await player.evaluate(
        async ({ kid, key }) => {
          const license = { keys: [{ kty: 'oct', kid, k: key }], type: 'temporary' };
          await window.keySession.update(new TextEncoder().encode(JSON.stringify(license)));
        },
        { kid, key },
      );
      await expect
        .poll(() =>
          player.evaluate(() => {
            const statuses = [];
            window.keySession.keyStatuses.forEach((status) => statuses.push(status));
            return statuses;
          }),
        )
        .toContain('usable');
      await expect
        .poll(() => player.locator('audio').evaluate((audio) => audio.currentTime))
        .toBeGreaterThan(0.25);
      await expect.poll(count).toBe(1);
      await expect
        .poll(() => player.locator('audio').evaluate((audio) => audio.currentTime))
        .toBeGreaterThan(0.75);
    },
  );
}
