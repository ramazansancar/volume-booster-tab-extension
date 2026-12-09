const fs = require('node:fs/promises');
const { test, expect } = require('../fixtures');

const kind = 'volume-booster-tab/settings';
const curve = [3, -2, 1, 0, 1, 4];
const presetName = 'Mix <b>studio</b>';

function upload(page, contents) {
  const json = typeof contents === 'string' ? contents : JSON.stringify(contents);
  return page.locator('#import-file').setInputFiles({
    name: 'settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  });
}

async function importFile(page, contents, confirm = true) {
  const handled = page.waitForEvent('dialog').then(async (dialog) => {
    expect(dialog.type()).toBe('confirm');
    await (confirm ? dialog.accept() : dialog.dismiss());
  });
  await Promise.all([handled, upload(page, contents)]);
}

test('popup applies gain, bypass, balance, mono, tone and equalizer presets', async ({ app }) => {
  const { panel, open } = app;
  await open('popup');
  await expect(panel.locator('#gain-value')).toHaveText('100%');
  await panel.locator('#limiter').uncheck();
  await panel.locator('[data-preset="200"]').click();
  await expect(panel.locator('#gain-value')).toHaveText('200%');
  await expect(panel.locator('#limiter')).toBeChecked();
  await panel.locator('#bypass').click();
  await expect(panel.locator('#bypass')).toHaveAttribute('aria-pressed', 'true');
  await panel.locator('#bypass').click();
  await expect(panel.locator('#bypass')).toHaveAttribute('aria-pressed', 'false');
  await panel.locator('#balance').press('End');
  await expect(panel.locator('#balance-value')).toHaveText('R 100%');
  await panel.locator('#mono').check();
  await expect(panel.locator('#advanced summary')).toContainText('Advanced');
  await expect(panel.locator('#equalizer input').first()).toBeHidden();
  await panel.locator('#advanced summary').click();
  await expect(panel.locator('#equalizer input').first()).toBeVisible();
  await panel.locator('#preset').selectOption('voice');
  await expect(panel.locator('.eq-band__gain')).toHaveText(['-4', '-2', '+1', '+4', '+5', '+1']);
  await expect(panel.locator('#preset')).toHaveValue('voice');
  await panel.locator('#tone input').first().click();
  await expect(panel.locator('#preset')).toHaveValue('__custom__');
  await panel.locator('#eq-reset').click();
  await expect(panel.locator('#preset')).toHaveValue('flat');
  await expect(panel.locator('.eq-band__gain')).toHaveText(['0', '0', '0', '0', '0', '0']);
  await panel.locator('#reset').click();
  await expect(panel.locator('#gain-value')).toHaveText('100%');
  await expect(panel.locator('#balance-value')).toHaveText('Center');
  await expect(panel.locator('#mono')).not.toBeChecked();
});

test('options persist the ceiling, defaults, capture preference and selected language', async ({
  app,
}) => {
  const { panel, open } = app;
  await open('options');
  await panel.locator('#default-gain').press('End');
  await expect(panel.locator('#default-gain-value')).toHaveText('600%');
  await panel.locator('#max-gain').press('Home');
  await expect(panel.locator('#default-gain')).toHaveAttribute('max', '100');
  await expect(panel.locator('#default-gain-value')).toHaveText('100%');
  await panel.locator('#tab-capture').uncheck();
  await panel.locator('#language').selectOption('tr');
  await expect(panel.locator('#import-settings')).toHaveText(
    require('../../public/_locales/tr/messages.json').optionsImport.message,
  );
  await open('options');
  await expect(panel.locator('#language')).toHaveValue('tr');
  await expect(panel.locator('#max-gain')).toHaveValue('100');
  await expect(panel.locator('#tab-capture')).not.toBeChecked();
  await panel.locator('#reset-max-gain').click();
  await expect(panel.locator('#default-gain')).toHaveAttribute('max', '600');
});

for (const [label, file, key] of [
  ['malformed JSON', '{', 'optionsImportNotJson'],
  ['foreign file', { kind: 'other' }, 'optionsImportNotOurs'],
  ['future schema', { kind, schema: 99 }, 'optionsImportTooNew'],
  ['obsolete schema', { kind, schema: 0 }, 'optionsImportTooOld'],
]) {
  test('import rejects ' + label + ' and preserves saved settings', async ({ app }) => {
    const { panel, open } = app;
    await open('options');
    await panel.locator('#max-gain').press('Home');
    await expect(panel.locator('#default-gain')).toHaveAttribute('max', '100');
    await upload(panel, file);
    await expect(panel.locator('#transfer-status')).toHaveText(
      require('../../public/_locales/en/messages.json')[key].message,
    );
    await expect(panel.locator('#transfer-status')).toHaveAttribute('data-tone', 'error');
    await open('options');
    await expect(panel.locator('#max-gain')).toHaveValue('100');
  });
}

test('import confirmation, safe rendering, normalized export and restored backup', async ({
  app,
}) => {
  const { panel, open } = app;
  await open('options');
  const file = {
    kind,
    schema: 3,
    preferences: {
      maxGain: 3,
      userPresets: [{ id: 'user-studio', name: presetName, gains: curve }],
    },
    origins: { 'https://radio.example': { gain: 80 }, 'file:///sample': { gain: 2 } },
  };
  await importFile(panel, file, false);
  await expect(panel.locator('#max-gain')).toHaveValue('600');
  await importFile(panel, file);
  await expect(panel.locator('#transfer-status')).toHaveAttribute('data-tone', 'ok');
  await expect(panel.locator('.preset-item__name')).toHaveText(presetName);
  await expect(panel.locator('.preset-item__name b')).toHaveCount(0);
  await expect(panel.locator('.origins__name')).toHaveText(['radio.example']);
  await expect(panel.locator('.origins__level')).toHaveText('300%');
  const download = panel.waitForEvent('download');
  await panel.locator('#export-settings').click();
  const backup = await download;
  expect(backup.suggestedFilename()).toMatch(
    /^volume-booster-tab-settings-\d{4}-\d{2}-\d{2}\.json$/,
  );
  const saved = JSON.parse(await fs.readFile(await backup.path(), 'utf8'));
  expect(saved).toMatchObject({
    kind,
    schema: 3,
    appVersion: app.manifest.version,
    preferences: { maxGain: 3 },
    origins: { 'https://radio.example': { gain: 3 } },
  });
  expect(Object.keys(saved.origins)).toEqual(['https://radio.example']);
  panel.once('dialog', (dialog) => dialog.accept());
  await panel.locator('#clear-origins').click();
  await expect(panel.locator('#clear-origins')).toBeDisabled();
  await importFile(panel, saved);
  await expect(panel.locator('.origins__level')).toHaveText('300%');
  await open('options');
  await expect(panel.locator('.preset-item__name')).toHaveText(presetName);
  await expect(panel.locator('.origins__level')).toHaveText('300%');
});

test('schema 1 migrates with no presets and saved sites can be edited and forgotten', async ({
  app,
}) => {
  const { panel, open } = app;
  await open('options');
  await importFile(panel, { kind, schema: 1, origins: { 'https://radio.example': { gain: 2 } } });
  await expect(panel.locator('#presets-empty')).toBeVisible();
  await panel.locator('.origins__toggle').click();
  await panel.locator('.origins__editor input[type=range]').first().press('Home');
  await expect(panel.locator('.origins__level')).toHaveText('0%');
  await panel.locator('.origins__summary .link-button').click();
  await expect(panel.locator('#clear-origins')).toBeDisabled();
  await open('options');
  await expect(panel.locator('.origins__item')).toHaveCount(0);
});
