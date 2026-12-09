const path = require('node:path');
const { dist } = require('./site');

async function installContent(page, target) {
  await page.evaluate((target) => {
    const runtime = {
      getManifest: () => ({ manifest_version: target.endsWith('mv2') ? 2 : 3 }),
      onMessage: {
        addListener: (listener) => {
          window.deliver = (message) => new Promise((resolve) => listener(message, {}, resolve));
        },
      },
      sendMessage: (_message, callback) => (callback ? callback() : Promise.resolve()),
    };
    window[target.startsWith('firefox') ? 'browser' : 'chrome'] = { runtime };
  }, target);
  await page.addScriptTag({ path: path.join(dist, target, 'content.js') });
}

const probe = (page) => page.evaluate(() => window.deliver({ type: 'bg:probe' }));
const apply = (page, settings) =>
  page.evaluate((settings) => window.deliver({ type: 'bg:apply-settings', settings }), settings);

module.exports = { installContent, apply, probe };
