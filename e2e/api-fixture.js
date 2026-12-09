// Runs in an ordinary browser page. Only the WebExtension API boundary is
// substituted. All message handling, validation, persistence policy and
// rendering live in the packaged background and UI scripts.
function installApi({ target, manifest }) {
  const listeners = [];
  const changed = [];
  const tab = { id: 1, url: location.origin + '/player', active: true };
  const event = { addListener() {} };
  const sender = { id: 'fixture', url: location.href };
  window.canReadPreferences = (from) =>
    listeners.some((listener) => listener({ type: 'ui:get-preferences' }, from, () => {}) === true);
  function reply(value, callback) {
    if (typeof callback === 'function') return callback(value);
    return Promise.resolve(value);
  }
  const api = {
    runtime: {
      id: sender.id,
      getManifest: () => manifest,
      getURL: (resource) => new URL(resource, location.origin + '/').href,
      onInstalled: event,
      onMessage: { addListener: (listener) => listeners.push(listener) },
      sendMessage(message, callback) {
        const result = new Promise((resolve) => {
          if (!listeners.some((listener) => listener(message, sender, resolve) === true))
            resolve(undefined);
        });
        return typeof callback === 'function' ? result.then(callback) : result;
      },
    },
    tabs: {
      onRemoved: event,
      onUpdated: event,
      query: (_query, callback) => reply([tab], callback),
      get: (_id, callback) => reply(tab, callback),
      sendMessage: (_id, _msg, callback) => reply(undefined, callback),
    },
    storage: {
      onChanged: { addListener: (listener) => changed.push(listener) },
      local: {
        get(key, callback) {
          const value = localStorage.getItem(key);
          return reply(value === null ? {} : { [key]: JSON.parse(value) }, callback);
        },
        set(items, callback) {
          for (const [key, value] of Object.entries(items))
            localStorage.setItem(key, JSON.stringify(value));
          for (const listener of changed) listener({}, 'local');
          return reply(undefined, callback);
        },
      },
    },
  };
  // Firefox exposes browser.* promises in MV2 too. Chromium MV2 uses callbacks.
  window[target.startsWith('firefox') ? 'browser' : 'chrome'] = api;
}

module.exports = { installApi };
