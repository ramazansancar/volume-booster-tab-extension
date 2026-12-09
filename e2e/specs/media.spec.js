const { installContent, apply, probe } = require('../content-fixture');
const { test, expect } = require('../fixtures');

async function loadContent(page, site, info, needsAudio = true) {
  const target = info.project.metadata.target;
  await page.goto(site.url + '/player');
  // Older headless Firefox builds otherwise fail WAV playback when the host
  // has no audio device. Keep a real decoded stream as their output sink.
  if (process.platform === 'linux' && info.project.use.browserName === 'firefox') {
    await page.evaluate(() => {
      const track = document.querySelector('audio');
      window.playbackStream = track.mozCaptureStream?.();
    });
  }
  if (needsAudio && process.platform === 'win32' && info.project.use.browserName === 'webkit') {
    const hasWebAudio = await page.evaluate(
      () => typeof AudioContext === 'function' && typeof OfflineAudioContext === 'function',
    );
    test.skip(
      !hasWebAudio,
      'The Playwright Windows WebKit port has no Web Audio API. Linux CI runs this test.',
    );
  }
  await installContent(page, target);
}

test('a page without Web Audio reports why processing is unavailable', async ({
  page,
  site,
}, info) => {
  await loadContent(page, site, info, false);
  await page.evaluate(() => {
    window.AudioContext = undefined;
    window.webkitAudioContext = undefined;
  });
  expect(await apply(page, { gain: 2 })).toMatchObject({ pathway: 'unavailable', count: 0 });
});

test('playing media stays untouched at unity, attaches after boost and reconnects after a DOM swap', async ({
  page,
  site,
}, info) => {
  await loadContent(page, site, info);
  await page.locator('button').click();
  await page.waitForFunction(() => document.querySelector('audio').currentTime > 0);
  expect(await probe(page)).toMatchObject({ pathway: 'idle', count: 0 });
  expect(await apply(page, { gain: 2 })).toMatchObject({ pathway: 'media-element', count: 1 });
  await page.evaluate(() => {
    window.track = document.querySelector('audio');
    window.track.remove();
  });
  await expect.poll(() => probe(page)).toMatchObject({ pathway: 'idle', count: 0 });
  await page.evaluate(() => document.body.prepend(window.track));
  await page.locator('button').click();
  await expect.poll(() => probe(page)).toMatchObject({ pathway: 'media-element', count: 1 });
});

test('paused audio and an encrypted event awaiting keys leave the route idle', async ({
  page,
  site,
}, info) => {
  await loadContent(page, site, info);
  expect(await apply(page, { gain: 2 })).toMatchObject({ pathway: 'idle', count: 0 });
  await page.locator('audio').dispatchEvent('encrypted');
  await page.locator('button').click();
  await page.waitForFunction(() => document.querySelector('audio').currentTime > 0);
  expect(await probe(page)).toMatchObject({ pathway: 'idle', count: 0 });
});

async function renderSignal(page, site, info, settings, amplitude = 0.1) {
  await loadContent(page, site, info);
  // Feed a calibrated left-only tone at the media-source boundary and render the
  // packaged processing chain to a buffer. Sampling after the ramps settle
  // avoids dependence on a sound card, volume mixer or wall-clock timing.
  await page.evaluate((amplitude) => {
    const rate = 24000;
    const audio = document.querySelector('audio');
    Object.defineProperties(audio, { paused: { value: false }, readyState: { value: 4 } });
    window.AudioContext = class extends OfflineAudioContext {
      constructor() {
        super(2, rate, rate);
        window.offline = this;
      }
      createMediaElementSource() {
        const buffer = this.createBuffer(2, rate, rate);
        const left = buffer.getChannelData(0);
        for (let i = 0; i < rate; i++)
          left[i] = amplitude * Math.sin((2 * Math.PI * 1000 * i) / rate);
        const source = this.createBufferSource();
        source.buffer = buffer;
        source.start();
        return source;
      }
    };
  }, amplitude);
  expect(await apply(page, { gain: 2, limiterEnabled: false })).toMatchObject({ count: 1 });
  await apply(page, settings);
  return page.evaluate(async () => {
    const result = await window.offline.startRendering();
    return [0, 1].map((channel) => {
      const samples = result.getChannelData(channel).subarray(result.length / 2);
      return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
    });
  });
}

for (const [name, settings, left, right] of [
  ['double gain', { gain: 2 }, 2, 0],
  ['zero gain', { gain: 0 }, 0, 0],
  ['full right balance', { balance: 1 }, 0, 1],
  ['mono', { mono: true }, 1, 1],
  ['1 kHz EQ cut', { equalizer: [0, 0, 0, -6, 0, 0] }, 10 ** (-6 / 20), 0],
  [
    'bypass',
    { bypassed: true, gain: 4, balance: 1, mono: true, equalizer: [0, 0, 0, 12, 0, 0] },
    1,
    0,
  ],
]) {
  test('rendered stereo samples reproduce ' + name, async ({ page, site }, info) => {
    const rms = await renderSignal(page, site, info, { limiterEnabled: false, ...settings });
    const inputRms = 0.1 / Math.sqrt(2);
    expect(rms[0] / inputRms).toBeCloseTo(left, 1);
    expect(rms[1] / inputRms).toBeCloseTo(right, 1);
  });
}

test('limiter reduces a sustained above-threshold signal', async ({ page, site }, info) => {
  const [unlimited] = await renderSignal(page, site, info, { limiterEnabled: false }, 2);
  const [limited] = await renderSignal(page, site, info, { limiterEnabled: true }, 2);
  expect(unlimited).toBeGreaterThan(1);
  expect(limited).toBeGreaterThan(0.1);
  expect(limited).toBeLessThan(unlimited * 0.9);
});
