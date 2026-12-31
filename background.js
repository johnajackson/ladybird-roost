const action = browser.pageAction;
const globe = "flags/globe.png";
const states = new Map();
const updates = new Map();
const cache = new Map();
const cacheLimit = 256;
const successTTL = 30 * 60 * 1000;
const failureTTL = 60 * 1000;

function lookup(host) {
  const cached = cache.get(host);
  if (cached && cached.expires > Date.now()) return cached.result;

  const entry = { expires: Infinity };
  entry.result = countryForHost(host).catch(() => null).then(location => {
    entry.expires = Date.now() + (location ? successTTL : failureTTL);
    return location;
  });
  cache.delete(host);
  cache.set(host, entry);
  if (cache.size > cacheLimit) cache.delete(cache.keys().next().value);
  return entry.result;
}

function queueUpdate(tabId, state, operation) {
  const pending = (updates.get(tabId) || Promise.resolve()).then(() => {
    if (states.get(tabId) === state) return operation();
  }).catch(error => console.warn("Roost could not update the flag", error));

  updates.set(tabId, pending);
  pending.then(() => {
    if (updates.get(tabId) === pending) updates.delete(tabId);
  });
}

async function render(tabId, location) {
  const title = location ? `${location.country} · IP location estimate` : "Roost";
  const path = location ? `flags/${location.code.toLowerCase()}.png` : globe;
  await Promise.all([
    action.setTitle({ tabId, title }),
    action.setIcon({ tabId, path }).catch(() => action.setIcon({ tabId, path: globe })),
  ]);
  await action.show(tabId);
}

function update(tab, refreshAction = false) {
  if (!Number.isInteger(tab?.id)) return undefined;
  const { id, url } = tab;
  const host = websiteHost(url);
  if (!host) {
    states.delete(id);
    queueUpdate(id, undefined, () => action.hide(id));
    return undefined;
  }

  const previous = states.get(id);
  const location = lookup(host);
  if (!refreshAction && previous?.host === host && previous.location === location) return previous;

  const state = { host, location };
  states.set(id, state);
  if (previous?.host !== host) queueUpdate(id, state, () => action.hide(id));
  // Ladybird can clear page actions on navigation, including within the same host.
  location.then(result => queueUpdate(id, state, () => render(id, result)));
  return state;
}

browser.tabs.onUpdated.addListener((_id, changes, tab) => {
  if (changes.url !== undefined || changes.status === "complete") update(tab, true);
});
browser.tabs.onActivated.addListener(({ tabId }) => {
  browser.tabs.get(tabId).then(tab => update(tab, true)).catch(() => {});
});
browser.tabs.onRemoved.addListener(tabId => states.delete(tabId));

browser.runtime.onMessage.addListener(message => {
  if (message?.type !== "site-country") return undefined;
  return browser.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
    const state = update(tab);
    return state ? { host: state.host, location: await state.location } : {};
  });
});

browser.tabs.query({ active: true }).then(tabs => tabs.forEach(tab => update(tab))).catch(() => {});
