// Shared by the Ladybird extensions. Each background.js pins its own public repo and ZIP.
(() => {
  const { repo, asset } = releaseSource;
  const installed = browser.runtime.getManifest().version;
  const api = "https://api.github.com/repos/" + repo + "/releases";
  const day = 86400000;
  const alarm = "release-check";
  const defaults = { automatic: true, download: false, notify: true };
  let state;
  let pending = Promise.resolve();

  // Serialize alarms, restarts, and clicks from multiple settings tabs.
  function enqueue(task) {
    const result = pending.then(task);
    pending = result.catch(error => console.warn("Extension updates", error));
    return result;
  }

  function newer(version) {
    const current = installed.split(".").map(Number);
    const next = version.split(".").map(Number);
    for (let i = 0; i < 3; i++) {
      if (next[i] !== current[i]) return next[i] > current[i];
    }
    return false;
  }

  function release(info) {
    const match = /^v?((?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2})$/.exec(info.tag_name);
    if (!match || info.draft || info.prerelease) throw Error("Invalid stable release");
    const version = match[1];
    if (!newer(version)) return null;
    const zip = info.assets.find(item => item.name === asset && item.state === "uploaded");
    if (!zip || !Number.isSafeInteger(zip.id) || zip.id <= 0 ||
        !Number.isSafeInteger(zip.size) || zip.size <= 0 || zip.size > 10485760 ||
        !/^sha256:[a-f0-9]{64}$/.test(zip.digest)) throw Error("Missing release ZIP or checksum");
    return { version, tag: match[0], id: zip.id, size: zip.size, digest: zip.digest };
  }

  async function request(path, binary = false) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(api + path, {
        signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer",
        cache: "no-store", headers: { Accept: binary ? "application/octet-stream" : "application/vnd.github+json" }
      });
      if (!binary && res.status === 404) return null;
      if (!res.ok) throw Error("GitHub returned " + res.status);
      return await (binary ? res.arrayBuffer() : res.json());
    } finally {
      clearTimeout(timeout);
    }
  }

  async function persist() {
    const notice = state.notify && state.latest ? state.latest.version : "";
    await browser.storage.local.set({ updater: state, updateNotice: notice });
    if (browser.browserAction) {
      await browser.browserAction.setBadgeText({ text: notice ? "↑" : "" }).catch(() => {});
    }
  }

  async function saveZip() {
    const zip = state.latest;
    if (!zip) return;
    try {
      // Use the fixed repository asset endpoint. Never execute code from a release.
      const bytes = await request("/assets/" + zip.id, true);
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
      if (bytes.byteLength !== zip.size || "sha256:" + hex !== zip.digest) {
        state.error = "The ZIP failed its integrity check. No file was saved.";
        return;
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      try {
        const filename = asset.slice(0, -4) + "-" + zip.version + ".zip";
        const id = await browser.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
        for (let i = 0; i < 60; i++) {
          const [item] = await browser.downloads.search({ id });
          if (item?.state === "complete") {
            state.saved = { version: zip.version, filename: item.filename.split(/[\\/]/).pop() };
            state.error = "";
            return;
          }
          if (item?.state === "interrupted") throw Error("Download interrupted");
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        state.error = "Could not confirm the save. Check Ladybird’s downloads before retrying.";
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      state.error = "Could not download the ZIP. Check your connection and try again.";
    }
  }

  async function check() {
    state.attempt = Date.now();
    try {
      const info = await request("/latest");
      state.latest = info ? release(info) : null;
      state.unpublished = !info;
      state.checked = Date.now();
      state.error = "";
      if (state.download && state.latest && state.saved?.version !== state.latest.version) await saveZip();
    } catch {
      state.error = "Could not verify the latest release. Check your connection or try again later.";
    }
    await persist();
  }

  async function schedule() {
    await browser.alarms.clear(alarm);
    if (!state.automatic) return;
    const elapsed = Date.now() - (state.attempt || 0);
    const due = elapsed < 0 || elapsed >= day;
    await browser.alarms.create(alarm, {
      when: Date.now() + (due ? day : day - elapsed), periodInMinutes: 1440,
    });
    if (due) await check();
  }

  browser.alarms.onAlarm.addListener(event => {
    if (event.name === alarm) enqueue(async () => {
      if (state.automatic) await check();
    });
  });

  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === "open-updates") return browser.runtime.openOptionsPage();
    if (message?.type !== "updater" || sender.url !== browser.runtime.getURL("updates.html")) return;
    return enqueue(async () => {
      if (message.action === "check") {
        await check();
        await schedule();
      } else if (message.action === "download" && message.version === state.latest?.version) {
        await saveZip();
        await persist();
      } else if (message.action === "set" && Object.hasOwn(defaults, message.key) &&
                 typeof message.value === "boolean") {
        state[message.key] = message.value;
        await persist();
        if (message.key === "automatic") await schedule();
        if (message.key === "download" && state.download && state.latest &&
            state.saved?.version !== state.latest.version) {
          await saveZip();
          await persist();
        }
      }
      return { ...state, installed, repo };
    });
  });

  enqueue(async () => {
    const { updater } = await browser.storage.local.get("updater");
    state = { ...defaults, ...updater };
    if (state.installed !== installed) {
      state = { ...defaults, automatic: state.automatic, notify: state.notify, download: state.download, installed };
    }
    await persist();
    await schedule();
  });
})();
