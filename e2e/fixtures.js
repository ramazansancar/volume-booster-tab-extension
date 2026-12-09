const fs = require('node:fs');
const path = require('node:path');
const { test: base, expect, chromium } = require('./runner.cjs');
const { installApi } = require('./api-fixture');
const { dist, startSite } = require('./site');

const test = base.extend({
  site: [
    async ({}, use, info) => {
      const site = await startSite(info.project.metadata.target);
      try {
        await use(site);
      } finally {
        await site.close();
      }
    },
    { scope: 'worker' },
  ],

  extension: async ({}, use, info) => {
    if (!info.project.metadata.installed) return use(null);
    const target = info.project.metadata.target;
    const folder = path.join(dist, target);
    const mv2 = target.endsWith('mv2');
    const context = await chromium.launchPersistentContext('', {
      ...(mv2 ? { headless: false } : { channel: 'chromium' }),
      args: [
        ...(mv2 ? ['--headless=new'] : []),
        '--disable-extensions-except=' + folder,
        '--load-extension=' + folder,
        // The first-install welcome tab points at GitHub. Keep the run local.
        '--host-resolver-rules=MAP github.com ~NOTFOUND',
      ],
      locale: 'en-US',
      acceptDownloads: true,
    });
    try {
      const background = mv2
        ? context.backgroundPages()[0] || (await context.waitForEvent('backgroundpage'))
        : context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
      const extensionURL = 'chrome-extension://' + new URL(background.url()).host;
      await use({ context, extensionURL, background });
    } finally {
      await context.close();
    }
  },

  app: async ({ extension, page, site }, use, info) => {
    const target = info.project.metadata.target;
    const folder = path.join(dist, target);
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
    const panel = extension ? await extension.context.newPage() : page;
    const player = extension ? await extension.context.newPage() : null;
    const errors = [];
    panel.on('pageerror', (error) => errors.push(error.message));
    if (player) {
      await player.goto(site.url + '/player');
    } else {
      const bootstrap =
        '(' + installApi.toString() + ')(' + JSON.stringify({ target, manifest }) + ');';
      // One init script guarantees that the API exists before the worker bundle registers listeners.
      await panel.addInitScript({
        content: bootstrap + '\n' + fs.readFileSync(path.join(folder, 'background.js'), 'utf8'),
      });
    }
    const open = async (screen, active = player) => {
      if (active) await active.bringToFront();
      await panel.goto((extension?.extensionURL || site.url) + '/' + screen + '/index.html');
      // A fresh installed profile initializes extension storage and its background
      // before the popup or options page can finish its first render.
      const ready = extension ? { timeout: 20000 } : {};
      if (screen === 'options')
        await expect(panel.locator('#about-version')).toContainText(manifest.version, ready);
      else
        await expect(panel.locator('body')).toHaveAttribute('data-disabled', /true|false/, ready);
    };
    await use({ panel, player, open, manifest });
    expect(errors).toEqual([]);
  },
});

// Read through the extension's public message interface. The DOM and toolbar
// badge can then be checked against the state held by the real background.
async function tabState(panel, url) {
  return panel.evaluate(async (url) => {
    const tabs = await new Promise((resolve) => chrome.tabs.query({}, resolve));
    const tabId = tabs.find((tab) => tab.url === url).id;
    return new Promise((resolve) =>
      chrome.runtime.sendMessage({ type: 'ui:get-tab-state', tabId }, (response) =>
        resolve(response.state),
      ),
    );
  }, url);
}

module.exports = { test, expect, tabState };
