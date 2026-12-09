const { test, expect, tabState } = require('../fixtures');
const { startSite } = require('../site');

test('session gain is isolated between tabs, survives reload and clears on close', async ({
  app,
  extension,
  site,
}) => {
  const { panel, player, open } = app;
  await open('popup');
  await expect(panel.locator('#origin')).toHaveText(new URL(site.url).host);
  await panel.locator('[data-preset="300"]').click();
  await expect
    .poll(() => tabState(panel, player.url()))
    .toMatchObject({ settings: { gain: 3 }, persistence: 'session' });
  const second = await extension.context.newPage();
  await second.goto(site.url + '/player?second');
  await open('popup', second);
  await expect(panel.locator('#gain-value')).toHaveText('100%');
  await player.reload();
  await open('popup');
  await expect(panel.locator('#gain-value')).toHaveText('300%');
  await player.close();
  const fresh = await extension.context.newPage();
  await fresh.goto(site.url + '/player?fresh');
  await open('popup', fresh);
  await expect(panel.locator('#gain-value')).toHaveText('100%');
});

test('remembered gain follows the top-level origin and can be forgotten', async ({
  app,
  site,
}, info) => {
  const { panel, player, open } = app;
  const other = await startSite(info.project.metadata.target);
  try {
    await open('popup');
    await panel.locator('[data-preset="200"]').click();
    await expect(panel.locator('#gain-value')).toHaveText('200%');
    await panel.locator('#remember').check();
    await expect.poll(() => tabState(panel, player.url())).toMatchObject({ persistence: 'origin' });
    await player.goto(other.url + '/player');
    await open('popup');
    await expect(panel.locator('#origin')).toHaveText(new URL(other.url).host);
    await expect(panel.locator('#gain-value')).toHaveText('100%');
    await player.goto(site.url + '/player');
    await open('popup');
    await expect(panel.locator('#gain-value')).toHaveText('200%');
    await expect(panel.locator('#remember')).toBeChecked();
    await open('options');
    await expect(panel.locator('.origins__name')).toHaveText([new URL(site.url).host]);
    await panel.locator('.origins__summary .link-button').click();
    await expect(panel.locator('#clear-origins')).toBeDisabled();
    await expect
      .poll(() => tabState(panel, player.url()))
      .toMatchObject({ persistence: 'session' });
  } finally {
    await other.close();
  }
});

test('cross-origin player reports its audio without owning the parent tab or saved site', async ({
  app,
  site,
}, info) => {
  const { panel, player, open } = app;
  const embedded = await startSite(info.project.metadata.target);
  try {
    await player.evaluate((url) => {
      const frame = document.createElement('iframe');
      frame.src = url;
      document.body.append(frame);
    }, embedded.url + '/player');
    await player.frameLocator('iframe').locator('button').click();
    await open('popup');
    await panel.locator('[data-preset="200"]').click();
    await expect
      .poll(() => tabState(panel, player.url()))
      .toMatchObject({
        origin: site.url,
        pathway: 'media-element',
        mediaElementCount: 1,
      });
    const state = await tabState(panel, player.url());
    const badge = await panel.evaluate(
      (id) =>
        new Promise((resolve) =>
          (chrome.action || chrome.browserAction).getBadgeText({ tabId: id }, resolve),
        ),
      state.tabId,
    );
    expect(badge).toBe('200%');
    await panel.locator('#remember').check();
    await open('options');
    await expect(panel.locator('.origins__name')).toHaveText([new URL(site.url).host]);
    expect(await player.evaluate(() => typeof window.chrome?.storage?.local)).toBe('undefined');
  } finally {
    await embedded.close();
  }
});

test('internal pages show the unavailable state and never offer capture', async ({ app }) => {
  const { panel, player, open } = app;
  await player.goto('about:blank');
  await open('popup');
  await expect(panel.locator('body')).toHaveAttribute('data-disabled', 'true');
  await expect(panel.locator('#status')).toHaveAttribute('data-tone', 'warn');
  await expect(panel.locator('#use-capture')).toBeHidden();
});

test('lowering the ceiling clamps live gain and the two reset buttons apply different defaults', async ({
  app,
}) => {
  const { panel, player, open } = app;
  await open('popup');
  await panel.locator('[data-preset="500"]').click();
  await expect(panel.locator('#gain-value')).toHaveText('500%');
  await open('options');
  await panel.locator('#max-gain').press('Home');
  await expect.poll(() => tabState(panel, player.url())).toMatchObject({ settings: { gain: 1 } });
  await panel.locator('#reset-max-gain').click();
  await expect(panel.locator('#default-gain')).toHaveAttribute('max', '600');
  await panel.locator('#default-gain').press('End');
  await expect(panel.locator('#default-gain-value')).toHaveText('600%');
  await open('popup');
  await panel.locator('#advanced summary').click();
  await panel.locator('#reset-defaults').click();
  await expect(panel.locator('#gain-value')).toHaveText('600%');
  await panel.locator('#reset').click();
  await expect(panel.locator('#gain-value')).toHaveText('100%');
});

test('disabling fallback prevents capture and leaves the tab on its normal audio path', async ({
  app,
}) => {
  const { panel, player, open } = app;
  await open('options');
  await panel.locator('#tab-capture').uncheck();
  await open('options');
  await expect(panel.locator('#tab-capture')).not.toBeChecked();
  const { tabId } = await tabState(panel, player.url());
  const response = await panel.evaluate(
    (id) =>
      new Promise((resolve) =>
        chrome.runtime.sendMessage({ type: 'ui:request-fallback', tabId: id }, resolve),
      ),
    tabId,
  );
  expect(response.state.pathway).toBe('unavailable');
  expect(response.state.pathwayReason).toContain('switched off');
  await open('popup');
  await expect(panel.locator('#use-capture')).toBeHidden();
  if (app.manifest.permissions.includes('tabCapture')) {
    const captured = await panel.evaluate(
      () => new Promise((resolve) => chrome.tabCapture.getCapturedTabs(resolve)),
    );
    expect(captured).toEqual([]);
  }
});

test('a saved custom curve can be selected again, renamed and deleted', async ({ app }) => {
  const { panel, open } = app;
  await open('popup');
  await panel.locator('#advanced summary').click();
  await panel.locator('#equalizer input').first().press('End');
  await expect(panel.locator('#preset')).toHaveValue('__custom__');
  panel.once('dialog', (dialog) => dialog.accept('My studio'));
  await panel.locator('#save-preset').click();
  const saved = panel.locator('#preset option').filter({ hasText: 'My studio' });
  await expect(saved).toHaveCount(1);
  await panel.locator('#eq-reset').click();
  await expect(panel.locator('#preset')).toHaveValue('flat');
  await panel.locator('#preset').selectOption({ label: 'My studio' });
  await expect(panel.locator('.eq-band__gain').first()).toHaveText('+12');
  await open('options');
  panel.once('dialog', (dialog) => dialog.accept('Headphones'));
  await panel.locator('.preset-item__actions .link-button').first().click();
  await expect(panel.locator('.preset-item__name')).toHaveText('Headphones');
  panel.once('dialog', (dialog) => dialog.dismiss());
  await panel.locator('.preset-item .link-button--danger').click();
  await expect(panel.locator('.preset-item__name')).toHaveText('Headphones');
  panel.once('dialog', (dialog) => dialog.accept());
  await panel.locator('.preset-item .link-button--danger').click();
  await expect(panel.locator('#presets-empty')).toBeVisible();
  await open('popup');
  await expect(panel.locator('#preset option').filter({ hasText: 'Headphones' })).toHaveCount(0);
});
