// CoinGecko API client: routing (proxy / Pro / Demo / keyless), rate-limit queue, cache, retries.
import { sleep } from "./util.js";

export const CG_PUBLIC = "https://api.coingecko.com/api/v3";
export const CG_PRO = "https://pro-api.coingecko.com/api/v3";
export const GT_PUBLIC = "https://api.geckoterminal.com/api/v2"; // CoinGecko's keyless onchain (GeckoTerminal) API

function qs(params) {
  const p = Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return p.length ? "?" + p.map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&") : "";
}

/** Resolve the upstream URL for a CoinGecko path ("/coins/markets", "/onchain/networks/solana/..."). */
export function resolveUpstream(path, params, { proKey, demoKey } = {}) {
  if (proKey) return { url: CG_PRO + path + qs({ ...params, x_cg_pro_api_key: proKey }), tier: "pro" };
  if (demoKey) return { url: CG_PUBLIC + path + qs({ ...params, x_cg_demo_api_key: demoKey }), tier: "demo" };
  if (path.startsWith("/onchain/")) return { url: GT_PUBLIC + path.slice("/onchain".length) + qs(params), tier: "keyless-onchain" };
  return { url: CG_PUBLIC + path + qs(params), tier: "keyless" };
}

/** Public, key-free URL shown as evidence so every number is traceable. */
export function publicUrl(path, params) {
  if (path.startsWith("/onchain/")) return GT_PUBLIC + path.slice("/onchain".length) + qs(params);
  return CG_PUBLIC + path + qs(params);
}

export function createCoinGecko(opts = {}) {
  const { proxyBase = null, proKey = null, demoKey = null, fetchImpl = (...a) => fetch(...a), cacheTtlMs = 60_000, onCall = () => {} } = opts;
  const keyed = !!(proxyBase || proKey || demoKey);
  const minGapMs = opts.minGapMs ?? (keyed ? 250 : 2600);
  const cache = new Map();
  let chain = Promise.resolve();
  let last = 0;
  let calls = 0;

  async function raw(path, params) {
    const url = proxyBase ? proxyBase + path + qs(params) : resolveUpstream(path, params, { proKey, demoKey }).url;
    for (let attempt = 0; attempt < 5; attempt++) {
      const wait = last + minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      calls++;
      let res;
      try { res = await fetchImpl(url, { headers: { accept: "application/json" } }); }
      catch (netErr) { // browsers surface a CORS-less 429 as a network error: back off and retry
        onCall({ path, status: 0, retry: attempt + 1 }); if (attempt === 4) throw new Error("CoinGecko request failed (network/rate limit) on " + path); await sleep(Math.min(20000, 5000 * 2 ** attempt)); continue; }
      if (res.status === 429 || res.status >= 500) { onCall({ path, status: res.status, retry: attempt + 1 }); await sleep(Math.min(20000, 5000 * 2 ** attempt)); continue; }
      if (!res.ok) { const t = await res.text().catch(() => ""); const e = new Error("CoinGecko " + res.status + " on " + path + (t ? ": " + t.slice(0, 160) : "")); e.status = res.status; throw e; }
      onCall({ path, status: res.status });
      return res.json();
    }
    const e = new Error("CoinGecko rate limit: still 429 after retries on " + path + ". Add a free Demo key in Settings for higher limits."); e.status = 429; throw e;
  }

  function get(path, params = {}) {
    const key = path + qs(params);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < cacheTtlMs) return Promise.resolve(hit.v);
    const p = chain.then(() => raw(path, params));
    chain = p.catch(() => {});
    return p.then((v) => { cache.set(key, { t: Date.now(), v }); return v; });
  }
  return { get, publicUrl, keyed, get calls() { return calls; }, mode: proxyBase ? "proxy" : proKey ? "pro" : demoKey ? "demo" : "keyless" };
}
