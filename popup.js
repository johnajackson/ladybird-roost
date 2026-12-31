const el = id => document.getElementById(id);
const colors = {
  Document: "#c1a3ff", Scripts: "#8fafff", Images: "#62ddba",
  Styles: "#ffafce", Fonts: "#ffcc88", "Fetch / XHR": "#71d6ff", Other: "#a59cb8",
};
const unavailable = "—";
let revision = 0;
let timer;

function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return unavailable;
  if (ms < 1) return "<1 ms";
  if (ms < 1000) return Math.round(ms) + " ms";
  return (ms / 1000).toFixed(2) + " s";
}

function size({ measured, count, bytes, limited }) {
  if (!measured) return unavailable;
  const unit = Math.min(3, Math.floor(Math.log10(bytes) / 3));
  const amount = bytes / 1000 ** unit;
  const digits = unit === 0 ? 0 : amount < 10 ? 2 : 1;
  const partial = measured < count || limited;
  const value = partial ? Math.floor(amount * 10 ** digits) / 10 ** digits : amount;
  return (partial ? "≥ " : "") + value.toFixed(digits) + " " + ["B", "KB", "MB", "GB"][unit];
}

function message(text) {
  el("status").textContent = text;
  el("status").hidden = !text;
}

function locationInfo(result, host) {
  const place = result?.host === host && result?.location;
  el("country").textContent = place ? place.country : "Location unavailable";
  el("address").textContent = place ? place.address : "IP unavailable";
  el("flag").src = place ? "flags/" + place.code.toLowerCase() + ".png" : "flags/globe.png";
}

function updateTooltip(tabId, pageId, data) {
  const summary = [
    Number.isFinite(data.load) && `Load time: ${duration(data.load)}`,
    data.measured && `Page size: ${size(data)}`,
  ].filter(Boolean).join(" · ");
  browser.runtime.sendMessage({ type: "report-summary", tabId, pageId, summary }).catch(() => {});
}

function paint(data) {
  el("metrics").hidden = false;
  el("protocol").textContent = ({ h2: "HTTP/2", h3: "HTTP/3" })[data.protocol] ||
    data.protocol.toUpperCase();
  el("load").textContent = data.loading ? "Loading…" : duration(data.load);
  el("size").textContent = size(data);
  el("count").textContent = data.count + (data.limited ? "+" : "") + " recorded";
  for (const key of ["firstByte", "firstContent", "domReady"]) {
    el(key).textContent = duration(data[key]);
  }
  const bar = el("bar"), list = el("groups");
  bar.replaceChildren();
  list.replaceChildren();
  bar.hidden = !data.bytes;
  for (const [label, group] of Object.entries(data.groups).sort((a,b) => b[1].bytes - a[1].bytes)) {
    const color = colors[label] || colors.Other;
    if (group.bytes > 0) {
      const part = document.createElement("i");
      part.style.backgroundColor = color;
      part.style.width = (100 * group.bytes / data.bytes) + "%";
      bar.append(part);
    }
    const row = document.createElement("div");
    const name = document.createElement("dt");
    const dot = document.createElement("i");
    dot.style.backgroundColor = color;
    const count = document.createElement("span");
    count.textContent = group.count;
    name.append(dot, label, count);
    const amount = document.createElement("dd");
    amount.textContent = size(group);
    row.append(name, amount);
    list.append(row);
  }
  let note = data.measured ?
    "Encoded sizes available for " + data.measured + " of " + data.count + " resources, including cached files." :
    "Ladybird didn’t report any body sizes for this page.";
  if (data.limited) note += " The timing list may be full.";
  el("coverage").textContent = note;
  message("");
}

async function refresh() {
  const current = ++revision;
  clearTimeout(timer);
  el("refresh").disabled = true;
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab.url);
    if (!/^https?:$/.test(url.protocol)) throw new Error("Unsupported tab");
    const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
    if (current !== revision) return;
    el("host").textContent = host;
    el("host").title = host;
    el("protocol").textContent = "";
    // Resolve the flag and measure independently, even when the IP provider is slow.
    const country = browser.runtime.sendMessage({ type: "site-country" }).catch(() => null);
    country.then(result => {
      if (current === revision) locationInfo(result, host);
    });
    const [data] = await browser.tabs.executeScript(tab.id, {
      file: "measure.js", runAt: "document_start", allFrames: false,
    });
    if (current !== revision) return;
    if (!data || data.host !== host) throw new Error("Missing page data");
    paint(data);
    if (data.loading) {
      timer = setTimeout(refresh, 800);
      return;
    }
    country.then(result => {
      if (current === revision && result?.host === host && result.pageId) {
        updateTooltip(tab.id, result.pageId, data);
      }
    });
  } catch {
    if (current !== revision) return;
    el("metrics").hidden = true;
    if (el("country").textContent === "Looking up location…") el("country").textContent = "Location unavailable";
    message("Page measurements unavailable. Reopen the flag on a regular website or reload the page.");
  } finally {
    if (current === revision) el("refresh").disabled = false;
  }
}

el("flag").addEventListener("error", () => { el("flag").src = "flags/globe.png"; }, { once: true });
el("refresh").addEventListener("click", refresh);
for (const button of document.querySelectorAll(".feedback button")) {
  button.onclick = async () => {
    const opened = await browser.runtime.sendMessage({
      type: "open-feedback", form: button.dataset.form,
    }).catch(() => false);
    if (!opened) message("Couldn’t open GitHub. Visit Issues in johnajackson/ladybird-roost.");
  };
}
el("updates").onclick = () => browser.runtime.openOptionsPage().catch(() => {
  message("Open Roost’s settings in Ladybird’s Extensions menu.");
});
function updateLabel(version) {
  el("updates").textContent = version ? "Update · v" + version : "Updates";
  el("updates").classList.toggle("available", Boolean(version));
}
browser.storage.local.get("updateNotice").then(data => updateLabel(data.updateNotice));
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.updateNotice) updateLabel(changes.updateNotice.newValue);
});
refresh();
