const { devDependencies } = require('./package.json');
const path = require('node:path');
const current = devDependencies['@playwright/test'];
const version = process.env.E2E_PLAYWRIGHT_VERSION || current;
const minor = Number(version.split('.')[1]);

function engine(name, browserName, target) {
  return {
    name,
    metadata: { target },
    use: { browserName },
    testMatch: ['**/controls.spec.js', '**/media.spec.js', '**/security.spec.js'],
  };
}

function installed(target) {
  return {
    name: 'installed-' + target,
    metadata: { target, installed: true },
    use: { browserName: 'chromium' },
    testMatch: ['**/controls.spec.js', '**/extension.spec.js'],
  };
}

const projects = [
  engine('chromium-mv3', 'chromium', 'chrome-mv3'),
  engine('firefox-mv2', 'firefox', 'firefox-mv2'),
];
if (minor < 55) projects.push(engine('chromium-mv2', 'chromium', 'chrome-mv2'));
if (minor >= 31) projects.push(engine('firefox-mv3', 'firefox', 'firefox-mv3'));
// The WebKit build in 1.22 predates the extension's Safari 16.4 minimum.
if (minor >= 29) projects.push(engine('webkit-mv3', 'webkit', 'safari-mv3'));
if (version === current) {
  for (const target of ['chrome-mv3', 'edge-mv3', 'opera-mv3']) projects.push(installed(target));
}
if (version === '1.48.2') projects.push(installed('chrome-mv2'));
if (['1.55.1', '1.64.1'].includes(version)) projects.push(installed('chrome-mv3'));

for (const project of projects) {
  const { target, installed } = project.metadata;
  const currentFirefox = version === current && project.use.browserName === 'firefox';
  if (
    currentFirefox ||
    (installed && (target === 'chrome-mv2' || (target === 'chrome-mv3' && version === current)))
  ) {
    project.testMatch.push('**/drm.spec.js');
  }
}
if (version === current && process.env.E2E_LIVE_PLAYERS === '1') {
  projects.push({
    ...installed('chrome-mv3'),
    name: 'live-players',
    testMatch: ['**/live.spec.js'],
  });
}

module.exports = {
  testDir: './specs',
  projects: projects.filter(
    (project) => !process.env.E2E_ENGINE || project.use.browserName === process.env.E2E_ENGINE,
  ),
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 45000,
  expect: { timeout: 7500 },
  outputDir: path.join(__dirname, 'test-results', version),
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.join(__dirname, 'playwright-report', version) }],
  ],
  use: { locale: 'en-US', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
};
