// Resolve only the hostname. The geolocation service receives only the resulting IP.
function websiteHost(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (host.startsWith("[")) return host.slice(1, -1);
    if (!host.includes(".") || /(?:^|\.)(localhost|local|internal|lan|test|invalid|onion|home\.arpa)$/.test(host)) return "";
    return host;
  } catch {
    return "";
  }
}

function isAddress(host) {
  return host.includes(":") || /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
}

function isPublicAddress(address) {
  if (address.includes(":")) {
    // Only globally routed unicast space. Exclude the IPv6 documentation prefix.
    return /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:0?db8:/i.test(address);
  }

  const [a, b, c] = address.split(".").map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113);
}

async function jsonFrom(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
    if (!response.ok) throw new Error("Lookup service unavailable");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function dnsAddress(host, type) {
  const url = new URL("https://dns.google/resolve");
  url.searchParams.set("name", host);
  url.searchParams.set("type", type);
  url.searchParams.set("edns_client_subnet", "0.0.0.0/0");
  const response = await jsonFrom(url);
  if (response.Status !== 0) return undefined;
  return response.Answer?.find(record =>
    record.type === type && typeof record.data === "string" &&
    isAddress(record.data) && isPublicAddress(record.data)
  )?.data;
}

async function countryForHost(host) {
  let address = host;
  if (!isAddress(host)) {
    const [ipv4, ipv6] = await Promise.allSettled([dnsAddress(host, 1), dnsAddress(host, 28)]);
    address = ipv4.value || ipv6.value;
  }
  if (!address || !isPublicAddress(address)) return null;

  const url = new URL("https://ipwho.is/");
  url.pathname = address;
  url.searchParams.set("fields", "success,country,country_code");
  const response = await jsonFrom(url);
  const code = response.country_code;
  if (response.success !== true || typeof code !== "string" ||
      !/^[A-Z]{2}$/.test(code) || typeof response.country !== "string" || !response.country) {
    return null;
  }
  return { address, code, country: response.country };
}
