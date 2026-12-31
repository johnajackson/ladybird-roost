// Executed in the top document only while the user has the popup open.
// Return numbers and aggregate labels, never resource URLs or page content.
(() => {
  const entries = kind => {
    try { return performance.getEntriesByType(kind); }
    catch { return []; }
  };
  const navigation = entries("navigation")[0];
  const legacy = performance.timing;
  function milestone(key) {
    const modern = navigation?.[key];
    if (Number.isFinite(modern) && modern > 0) return modern;
    const delta = legacy?.[key] - legacy?.navigationStart;
    return Number.isFinite(delta) && delta > 0 ? delta : null;
  }
  function group(entry) {
    const type = entry.initiatorType;
    const mime = entry.contentType || "";
    const path = (entry.name || "").split(/[?#]/, 1)[0];
    if (type === "script" || mime.includes("javascript") || /\.m?js$/i.test(path)) return "Scripts";
    if (type === "img" || type === "image" || mime.startsWith("image/") ||
        /\.(avif|gif|ico|jpe?g|png|svg|webp)$/i.test(path)) return "Images";
    if (type === "font" || mime.startsWith("font/") || /\.(woff2?|otf|ttf)$/i.test(path)) return "Fonts";
    if (mime === "text/css" || /\.css$/i.test(path)) return "Styles";
    if (type === "fetch" || type === "xmlhttprequest") return "Fetch / XHR";
    return "Other";
  }
  const groups = {};
  let bytes = 0, count = 0, measured = 0;
  function include(entry, label) {
    const bucket = groups[label] ||= { bytes: 0, count: 0, measured: 0 };
    bucket.count++;
    count++;
    const size = entry?.encodedBodySize;
    // Ladybird can report a 300-byte transfer for a document with no body
    // size information. Do not count header estimates as page content.
    if (!Number.isFinite(size) || size <= 0) return;
    bytes += size;
    bucket.bytes += size;
    measured++;
    bucket.measured++;
  }
  include(navigation, "Document");
  const resources = entries("resource");
  for (const entry of resources) include(entry, group(entry));
  const paint = entries("paint").find(entry => entry.name === "first-contentful-paint");
  const load = milestone("loadEventEnd");
  return {
    host: location.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, ""),
    loading: !load && document.readyState !== "complete",
    load,
    firstByte: milestone("responseStart"),
    firstContent: paint?.startTime ?? null,
    domReady: milestone("domContentLoadedEventEnd"),
    protocol: navigation?.nextHopProtocol || "",
    bytes, count, measured, groups,
    limited: resources.length >= 250
  };
})()
