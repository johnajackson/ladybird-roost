const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const calls = [];
const handlers = {};
const tab = { id: 2, url: "https://example.com/private?secret=example" };
const action = Object.fromEntries(["setTitle", "setIcon", "show", "hide"].map(method => [
  method, async arg => { calls.push([method, arg]); },
]));
const event = name => ({ addListener: fn => { handlers[name] = fn; } });
const queries = [];
const fetch = async url => {
  queries.push(String(url));
  if (url.hostname === "dns.google") {
    const name = url.searchParams.get("name");
    if (name === "unavailable.example") return { ok: false };
    if (name === "ipv6.example") {
      return { ok: true, json: async () => ({ Status: 0, Answer: [{ type: 28, data: "2606:4700::1111" }] }) };
    }
    return { ok: true, json: async () => ({ Status: 0, Answer: [{ type: 1, data: "104.20.23.154" }] }) };
  }
  assert.equal(url.hostname, "ipwho.is");
  return { ok: true, json: async () => ({ success: true, country: "United States", country_code: "US" }) };
};

const context = vm.createContext({
  URL, AbortController, setTimeout, clearTimeout, console, fetch,
  browser: {
    pageAction: action,
    storage: { local: { get: async () => ({}) }, onChanged: event("storage") },
    tabs: {
      query: async () => [tab], get: async () => tab,
      onUpdated: event("updated"), onActivated: event("activated"), onRemoved: event("removed"),
    },
    runtime: { onMessage: event("message") },
  },
});
for (const file of ["lookup.js", "background.js"]) {
  vm.runInContext(fs.readFileSync(__dirname + "/../" + file, "utf8"), context, { filename: file });
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const lastIcon = () => calls.filter(([method]) => method === "setIcon").at(-1)?.[1]?.path;
const lastTitle = () => calls.filter(([method, arg]) => method === "setTitle" && arg.tabId === tab.id).at(-1)?.[1].title;
function navigate(url) {
  tab.url = url;
  handlers.updated(tab.id, { url }, tab);
}

(async () => {
  await flush();
  assert.equal(lastIcon(), "flags/us.png");
  const { location, pageId } = await handlers.message({ type: "site-country" });
  assert.equal(location.country, "United States");
  assert.match(lastTitle(), /United States .*104\.20\.23\.154\nClick for load time, page size and resources/);
  handlers.storage({ updateNotice: { newValue: "1.0.0" } }, "local");
  await flush();
  assert(lastTitle().includes("Roost v1.0.0 available"));
  handlers.storage({ updateNotice: { newValue: "" } }, "local");
  await flush();
  assert(!lastTitle().includes("1.0.0"));
  assert(queries.every(query => !query.includes("private") && !query.includes("secret")));

  const summary = "Load time: 486 ms · Page size: ≥ 7.02 KB";
  const report = { type: "report-summary", tabId: tab.id, pageId, summary };
  await handlers.message(report);
  await flush();
  assert(lastTitle().includes(summary));
  tab.id = 3;
  handlers.activated({tabId: tab.id});
  await flush();
  assert(!lastTitle().includes(summary));
  tab.id = 2;
  handlers.activated({tabId: tab.id});
  await flush();
  assert(lastTitle().includes(summary));

  const initialRequestCount = queries.length;
  const initialShowCount = calls.filter(([method]) => method === "show").length;
  navigate("https://example.com/next");
  await flush();
  assert.equal(queries.length, initialRequestCount);
  assert.equal(calls.filter(([method]) => method === "show").length, initialShowCount + 1);
  await handlers.message(report);
  await flush();
  assert(!lastTitle().includes(summary), "ignore a delayed measurement from the previous page");

  const next = await handlers.message({ type: "site-country" });
  await handlers.message({ ...report, pageId: next.pageId });
  await flush();
  assert(lastTitle().includes(summary));
  handlers.updated(tab.id, { status: "loading" }, tab);
  handlers.updated(tab.id, { status: "complete" }, tab);
  await flush();
  assert(!lastTitle().includes(summary), "clear the snapshot on same-URL reload");

  navigate("https://unavailable.example/");
  await flush();
  assert.equal(lastIcon(), "flags/globe.png");
  assert.match(lastTitle(), /Location unavailable\nClick for load time/);
  assert.equal((await handlers.message({ type: "site-country" })).location, null);

  navigate("https://ipv6.example/");
  await flush();
  assert.equal((await handlers.message({ type: "site-country" })).location.address, "2606:4700::1111");
  assert(lastTitle().includes("2606:4700::1111"));

  navigate("https://example.com/");
  navigate("http://dev.local/");
  await flush();
  assert.equal(calls.at(-1)[0], "hide");
  assert.equal((await handlers.message({ type: "site-country" })).location, undefined);
  assert(queries.every(query => !query.includes("dev.local")));

  const manifest = JSON.parse(fs.readFileSync(__dirname + "/../manifest.json", "utf8"));
  assert.equal(manifest.page_action.default_popup, "popup.html");
  assert(fs.existsSync(__dirname + "/../" + manifest.page_action.default_popup));
  assert(fs.existsSync(__dirname + "/../flags/us.png"));
  console.log("Passed: flag, hover hints, report snapshots, tab isolation, reload, navigation, DNS privacy, cache, globe and IPv6.");
})().catch(error => { console.error(error); process.exitCode = 1; });
