// Shared helpers (browser, Node, Workers)
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const num = (v) => { const n = typeof v === "string" ? parseFloat(v) : v; return Number.isFinite(n) ? n : null; };
export function fmtUsd(v) {
  const n = num(v); if (n === null) return "n/a";
  const a = Math.abs(n);
  if (a >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  if (a >= 1) return "$" + n.toFixed(2);
  if (a === 0) return "$0";
  return "$" + n.toPrecision(3);
}
export function fmtPct(v, d = 1) { const n = num(v); return n === null ? "n/a" : (n > 0 ? "+" : "") + n.toFixed(d) + "%"; }
export function ageHours(iso) { if (!iso) return null; const t = Date.parse(iso); return Number.isFinite(t) ? (Date.now() - t) / 36e5 : null; }
export function fmtAge(h) { if (h === null || h === undefined) return "n/a"; if (h < 1) return Math.round(h * 60) + "m"; if (h < 48) return h.toFixed(1) + "h"; return Math.round(h / 24) + "d"; }
export const isSolanaAddress = (s) => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
export const stripNet = (id) => (id || "").replace(/^solana_/, "");
export function short(addr) { return addr && addr.length > 12 ? addr.slice(0, 4) + "…" + addr.slice(-4) : addr; }
