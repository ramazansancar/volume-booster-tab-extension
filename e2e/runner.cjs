// The specs and CLI must use the same copy of Playwright Test.
const path = require('node:path');
const { devDependencies } = require('./package.json');
const version = process.env.E2E_PLAYWRIGHT_VERSION || devDependencies['@playwright/test'];
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid Playwright version ' + version);
const name =
  version === devDependencies['@playwright/test'] ? '@playwright/test' : 'playwright-' + version;
if (!Object.hasOwn(devDependencies, name)) throw new Error('Unknown Playwright ' + version);
const folder = path.dirname(require.resolve(name + '/package.json'));

module.exports = require(name);
if (require.main === module) {
  if (process.argv[2] === 'test')
    process.argv.push('--config', path.join(__dirname, 'playwright.config.js'));
  if (process.argv[2] === 'show-report')
    process.argv.push(path.join(__dirname, 'playwright-report', version));
  // These CLIs search upward for a literal @playwright/test and pick up
  // the default version. Register the pinned runner's commands explicitly.
  if (
    ['1.22.2', '1.29.2', '1.31.2'].includes(version) &&
    ['test', 'show-report'].includes(process.argv[2])
  ) {
    const core = path.dirname(require.resolve('playwright-core/package.json', { paths: [folder] }));
    const { program } = require(path.join(core, 'lib/utilsBundle'));
    const cli = require(path.join(folder, 'lib/cli'));
    if (version === '1.22.2') {
      cli.addTestCommand(program);
      cli.addShowReportCommand(program);
    } else {
      cli.addTestCommands(program);
    }
    program.parse(process.argv);
  } else {
    require(path.join(folder, 'cli.js'));
  }
}
