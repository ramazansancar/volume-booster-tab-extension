const { test, expect, tabState } = require('../fixtures');

function channel(value) {
  if (!/^[a-z0-9_-]{1,32}$/i.test(value)) throw new Error('Invalid public channel name');
  return encodeURIComponent(value);
}

const youtube = process.env.E2E_YOUTUBE_VIDEO || 'aqz-KE-bpKQ';
if (!/^[a-zA-Z0-9_-]{11}$/.test(youtube)) throw new Error('Invalid YouTube video ID');
const embeds = {
  YouTube: () => 'https://www.youtube.com/embed/' + youtube + '?autoplay=1&mute=1&playsinline=1',
  Twitch: (parent) =>
    'https://player.twitch.tv/?channel=' +
    channel(process.env.E2E_TWITCH_CHANNEL || 'dashducks') +
    '&muted=true&parent=' +
    parent,
  Kick: () =>
    'https://player.kick.com/' +
    channel(process.env.E2E_KICK_CHANNEL || '24-7-music') +
    '?autoplay=true&muted=true',
};

for (const [name, embed] of Object.entries(embeds)) {
  test(name + ' keeps playing through boost and bypass', async ({ app, site }) => {
    test.setTimeout(100000);
    const { player, panel } = app;
    // The providers receive a real parent page, a Referer and permission to autoplay.
    await player.goto(site.url.replace('127.0.0.1', 'localhost') + '/player');
    const url = embed(new URL(player.url()).hostname);
    await player.evaluate((url) => {
      const frame = document.createElement('iframe');
      frame.src = url;
      frame.allow = 'autoplay; encrypted-media; fullscreen';
      frame.width = '960';
      frame.height = '540';
      document.body.replaceChildren(frame);
    }, url);

    let media;
    await test.step('Upstream player starts playback before enabling the extension', async () => {
      const host = new URL(url).hostname;
      await expect
        .poll(
          async () => {
            for (const frame of player.frames()) {
              if (new URL(frame.url() || 'about:blank').hostname !== host) continue;
              const candidate = frame.locator('video,audio').first();
              if (!(await candidate.count())) continue;
              const playing = await candidate.evaluate(
                (el) => !el.error && !el.paused && el.readyState >= 2 && el.currentTime > 0.25,
              );
              if (playing) {
                media = candidate;
                return true;
              }
            }
            return false;
          },
          {
            timeout: 45000,
            message:
              name +
              ' upstream playback unavailable (offline, consent, network or embed restriction)',
          },
        )
        .toBe(true);
    });
    await test.step('Installed extension connects to the player and playback advances', async () => {
      await app.open('popup');
      await panel.locator('[data-preset="150"]').click();
      await expect
        .poll(() => tabState(panel, player.url()))
        .toMatchObject({ pathway: 'media-element', settings: { gain: 1.5 } });
      const before = await media.evaluate((el) => el.currentTime);
      await expect.poll(() => media.evaluate((el) => el.currentTime)).toBeGreaterThan(before + 0.2);
      await panel.locator('#bypass').click();
      await expect
        .poll(() => tabState(panel, player.url()))
        .toMatchObject({ settings: { bypassed: true } });
      const bypassedAt = await media.evaluate((el) => el.currentTime);
      await expect
        .poll(() => media.evaluate((el) => el.currentTime))
        .toBeGreaterThan(bypassedAt + 0.2);
    });
  });
}
