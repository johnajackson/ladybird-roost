const releaseSource = { repo: "johnajackson/ladybird-roost", asset: "roost.zip" };

const action = browser.pageAction;
const globe = "flags/globe.png";
const states = new Map();
const updates = new Map();
const cache = new Map();
const cacheLimit = 256;
const successTTL = 30 * 60 * 1000;
const failureTTL = 60 * 1000;
let nextPageId = 0;
let updateNotice = "";

function showUpdateNotice(version) {
  if (version === updateNotice) return;
  updateNotice = version;
  for (const [tabId, state] of states) {
    state.location.then(location => queueUpdate(tabId, state, () =>
      action.setTitle({ tabId, title: tooltip(location, state.page) })));
  }
}
browser.storage.local.get("updateNotice").then(data => showUpdateNotice(data.updateNotice || ""));
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.updateNotice) showUpdateNotice(changes.updateNotice.newValue || "");
});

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

function tooltip(location, page) {
  const place = location ? `${location.country} (estimated) · ${location.address}` : "Location unavailable";
  const hint = page.summary
    ? `${page.summary}\nClick for the full report`
    : "Click for load time, page size and resources";
  return `${place}\n${hint}` + (updateNotice ? `\nRoost v${updateNotice} available` : "");
}

async function render(tabId, location, page) {
  const title = tooltip(location, page);
  const path = location ? `flags/${location.code.toLowerCase()}.png` : globe;
  await Promise.all([
    action.setTitle({ tabId, title }),
    action.setIcon({ tabId, path }).catch(() => action.setIcon({ tabId, path: globe })),
  ]);
  await action.show(tabId);
}

function update(tab, refreshAction = false, navigated = false) {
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

  // Keep a snapshot across tab switches, never across navigations or reloads.
  const page = !navigated && previous?.host === host ? previous.page : { id: ++nextPageId };
  const state = { host, location, page };
  states.set(id, state);
  if (previous?.host !== host) queueUpdate(id, state, () => action.hide(id));
  // Ladybird can clear page actions on navigation, including within the same host.
  location.then(result => queueUpdate(id, state, () => render(id, result, page)));
  return state;
}

browser.tabs.onUpdated.addListener((_id, changes, tab) => {
  const navigated = changes.url !== undefined || changes.status === "loading";
  if (navigated || changes.status === "complete") update(tab, true, navigated);
});
browser.tabs.onActivated.addListener(({ tabId }) => {
  browser.tabs.get(tabId).then(tab => update(tab, true)).catch(() => {});
});
browser.tabs.onRemoved.addListener(tabId => states.delete(tabId));

browser.runtime.onMessage.addListener(message => {
  if (message?.type === "open-feedback") {
    if (message.form !== "bug-report" && message.form !== "feature-request") return;
    const url = new URL("https://github.com/" + releaseSource.repo + "/issues/new");
    url.searchParams.set("template", message.form + ".yml");
    url.searchParams.set("extension_version", browser.runtime.getManifest().version);
    return browser.tabs.create({ url: url.href }).then(() => true);
  }
  if (message?.type === "report-summary") {
    const { tabId, pageId, summary } = message;
    const state = states.get(tabId);
    if (!state || state.page.id !== pageId) return undefined;
    state.page.summary = summary;
    return state.location.then(location => queueUpdate(tabId, state, () =>
      action.setTitle({ tabId, title: tooltip(location, state.page) })));
  }
  if (message?.type !== "site-country") return undefined;
  return browser.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
    const state = update(tab);
    return state ? { host: state.host, location: await state.location, pageId: state.page.id } : {};
  });
});

browser.tabs.query({ active: true }).then(tabs => tabs.forEach(tab => update(tab))).catch(() => {});
