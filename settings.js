const el = id => document.getElementById(id);
const manifest = browser.runtime.getManifest();
const name = manifest.name === "inspec" ? "Inspec" : manifest.name;
document.title = el("heading").textContent = name + " updates";
el("icon").src = manifest.icons[32];
el("version").textContent = "v" + manifest.version;
el("indicator").textContent = manifest.page_action
  ? "Show new versions in the flag tooltip and report."
  : "Mark the toolbar icon when an update is available.";
const fields = ["automatic", "download", "notify"];
let latest;
let busy = false;

function render(data) {
  for (const key of fields) el(key).checked = data[key];
  latest = data.latest?.version;
  const saved = latest && data.saved?.version === latest;
  el("status").textContent = saved ? "Version " + latest + " downloaded" :
    latest ? "Version " + latest + " available" :
    data.error ? "Update check failed" :
    data.unpublished ? "No public release yet" :
    data.checked ? "You’re up to date" : "No checks yet";
  el("status").parentElement.dataset.status = data.error ? "error" :
    data.unpublished || !data.checked ? "idle" : "ok";
  el("last").textContent = data.checked ? "Last checked " + new Date(data.checked).toLocaleString() : "";
  el("detail").hidden = !latest;
  el("detail").textContent = saved ? "Select " + data.saved.filename + " in Ladybird to finish installing." :
    "The ZIP will be checked against its GitHub SHA-256 checksum before it’s saved.";
  el("error").textContent = data.error || "";
  el("error").hidden = !data.error;
  el("save").hidden = !latest;
  el("save").textContent = saved ? "Download again" : "Download ZIP";
  el("notes").hidden = !data.checked || data.unpublished;
  el("notes").href = "https://github.com/" + data.repo + "/releases/" +
    (latest ? "tag/" + data.latest.tag : "latest");
}

async function run(action, parameters = {}) {
  if (busy) return;
  busy = true;
  const controls = document.querySelectorAll("button, input");
  for (const control of controls) control.disabled = true;
  if (action === "check") el("status").textContent = "Checking for updates…";
  if (action === "download" || (parameters.key === "download" && parameters.value && latest))
    el("status").textContent = "Downloading and checking ZIP…";
  try {
    render(await browser.runtime.sendMessage({ type: "updater", action, ...parameters }));
  } catch {
    el("status").textContent = "Update settings unavailable";
    el("error").textContent = "Reopen this page to reconnect to the extension.";
    el("error").hidden = false;
  } finally {
    busy = false;
    for (const control of controls) control.disabled = false;
  }
}
for (const key of fields) el(key).onchange = () => run("set", {key, value: el(key).checked});
el("check").onclick = () => run("check");
el("save").onclick = () => run("download", {version:latest});
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.updater && !busy) run("read");
});
run("read");
