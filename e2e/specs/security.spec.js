const { test, expect } = require('../fixtures');

test('only a sender belonging to the extension can read preferences', async ({ app, site }) => {
  await app.open('options');
  const allowed = (from) => app.panel.evaluate((from) => window.canReadPreferences(from), from);
  expect(await allowed({ id: 'fixture', url: site.url + '/options/index.html' })).toBe(true);
  expect(await allowed({ id: 'fixture', url: 'https://radio.example/player' })).toBe(false);
  expect(await allowed({ id: 'different-extension', url: site.url + '/options/index.html' })).toBe(
    false,
  );
  expect(await allowed({ id: 'fixture' })).toBe(false);
});

test('package restricts scripts, host access and capture privileges', async ({ app }, info) => {
  const manifest = app.manifest;
  const hosts = ['http://*/*', 'https://*/*'];
  const expected = ['storage', 'webNavigation'];
  const nativeCapture = ['chrome-mv3', 'edge-mv3', 'opera-mv3'].includes(
    info.project.metadata.target,
  );
  if (manifest.manifest_version === 2) expected.push(...hosts);
  else expect(manifest.host_permissions.slice().sort()).toEqual(hosts);
  if (nativeCapture) expected.push('offscreen', 'tabCapture');
  expect(manifest.permissions.slice().sort()).toEqual(expected.sort());
  expect(manifest.content_scripts.map((script) => script.matches)).toEqual([hosts]);
  const csp = manifest.content_security_policy.extension_pages || manifest.content_security_policy;
  expect(csp).toBe("script-src 'self'; object-src 'self'");
  expect(manifest.externally_connectable).toBeUndefined();
  expect(manifest.web_accessible_resources || []).toEqual([]);
});
