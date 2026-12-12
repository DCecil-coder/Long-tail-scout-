// Long Tail Scout UI
import { createCoinGecko } from "./core/coingecko.js";
import { createSolana, DEFAULT_RPC } from "./core/solana.js";
import { runAgent, createLLM } from "./core/agent.js";
import { TOOL_MAP } from "./core/tools.js";
import { DEFAULT_RULES } from "./core/risk.js";
import { fmtUsd, fmtPct, short } from "./core/util.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const S = JSON.parse(localStorage.getItem("lts.settings") || "{}");
let proxy = false, tier = "keyless", cg, sol, busy = false, lastResult = null;

async function init() {
  const staticHost = /\.github\.io$/.test(location.hostname); // static hosting: no /api proxy, call CoinGecko + Solana directly from the browser
  if (!staticHost) try { const r = await fetch("/api/health"); if (r.ok) { const h = await r.json(); proxy = h.proxy === true; tier = h.cgTier || "keyless"; } } catch {}
  build(); loadSettingsUI(); renderWatch();
  try { const r = await TOOL_MAP.sol_price.run({ cg, addEvidence: () => "" }); $("solPrice").textContent = "SOL " + fmtUsd(r.solUsd) + " " + fmtPct(r.sol24hPct); } catch {}
  const q = new URLSearchParams(location.search).get("q"); if (q) { $("goal").value = q; run(q); }
}
function build() {
  cg = createCoinGecko(S.demoKey ? { demoKey: S.demoKey } : proxy ? { proxyBase: "/api/cg", minGapMs: tier === "keyless" ? 2600 : 250 } : {});
  sol = createSolana({ rpcUrl: S.rpc || (proxy ? "/api/rpc" : DEFAULT_RPC) });
  $("dataMode").textContent = "data: CoinGecko " + (cg.mode === "proxy" ? "via server · " + tier : cg.mode) + (cg.mode === "keyless" || tier === "keyless" ? " (rate-limited)" : "");
}
function rules() { return { ...DEFAULT_RULES, ...(S.rules || {}) }; }
function llm() {
  if (!S.useLlm) return null;
  if (proxy) return createLLM({ endpoint: "/api/llm", apiKey: S.key || "", model: S.model, fetchImpl: (u, o) => fetch(u, { ...o, headers: { ...o.headers, "x-llm-endpoint": S.endpoint } }) });
  return S.key ? createLLM({ endpoint: S.endpoint, apiKey: S.key, model: S.model }) : null;
}

function renderMemo(md, evidence) {
  const evIds = new Set(evidence.map((e) => e.id));
  let html = esc(md).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\[((?:E\d+(?:, ?)?)+)\]/g, (m, ids) => ids.split(/, ?/).map((id) => evIds.has(id) ? '<a class="ev" href="#ev-' + id + '">' + id + "</a>" : id).join(""));
  html = html.replace(/(^|\n)- (.*)/g, "$1<li>$2</li>").replace(/(<li>[\s\S]*<\/li>)/, "<ul>$1</ul>");
  return html;
}
function spark(closes) {
  if (!closes?.length) return "";
  const min = Math.min(...closes), max = Math.max(...closes), w = 600, hgt = 70;
  const pts = closes.map((c, i) => (i / (closes.length - 1)) * w + "," + (hgt - ((c - min) / (max - min || 1)) * (hgt - 6) - 3)).join(" ");
  const up = closes.at(-1) >= closes[0];
  return '<svg class="spark" viewBox="0 0 ' + w + " " + hgt + '" preserveAspectRatio="none"><polyline fill="none" stroke="' + (up ? "#8dc63f" : "#ff5d5d") + '" stroke-width="2" points="' + pts + '"/></svg><div class="muted" style="font-size:11px">48h hourly close · CoinGecko onchain OHLCV</div>';
}

function trace(e) {
  const li = document.createElement("li");
  const m = { plan: ["t-plan", "PLAN  " + e.text], tool_call: ["t-call", "CALL  " + e.tool + "(" + Object.entries(e.args || {}).filter(([k]) => k !== "supply").map(([k, v]) => k + "=" + (String(v).length > 14 ? short(String(v)) : v)).join(", ") + ")  — " + e.why], tool_result: ["t-ok", "OK " + [].concat(e.evidence || []).join(",") + "  " + e.summary + "  · " + e.ms + "ms"], tool_error: ["t-err", "FAIL  " + e.tool + ": " + e.error], thought: ["t-think", "THINK " + e.text], intent: ["t-plan", "INTENT " + JSON.stringify(e.intent)], error: ["t-err", "ERROR " + e.error], grounding: ["t-ok", "GROUNDING " + (e.grounding ? e.grounding.grounded + "/" + e.grounding.checked : "") + " numbers traced to evidence"] }[e.type];
  if (!m) return; li.className = m[0]; li.textContent = m[1]; $("trace").appendChild(li); li.scrollIntoView({ block: "nearest" });
}

async function run(goal) {
  if (busy || !goal.trim()) return; busy = true; $("runBtn").disabled = true; $("runBtn").textContent = "Working…";
  $("trace").innerHTML = ""; $("memo").innerHTML = '<span class="muted">Agent is gathering evidence…</span>'; $("flags").innerHTML = ""; $("spark").innerHTML = ""; $("verdict").innerHTML = ""; $("evidence").innerHTML = ""; $("grounding").innerHTML = ""; $("memoActions").innerHTML = "";
  const t0 = performance.now();
  try {
    const out = await runAgent({ goal, cg, sol, llm: llm(), rules: rules(), onEvent: trace });
    lastResult = out;
    $("traceMeta").textContent = out.evidence.length + " evidence · " + out.calls + " API calls · " + ((performance.now() - t0) / 1000).toFixed(1) + "s";
    $("memo").classList.remove("muted"); $("memo").innerHTML = renderMemo(out.memo, out.evidence);
    const risk = out.dd?.risk; if (risk) { $("verdict").innerHTML = '<span class="verdict v-' + risk.verdict + '">' + risk.verdict + " · " + risk.score + "/100</span>"; $("flags").innerHTML = '<ul class="flags">' + risk.flags.map((f) => '<li class="f-' + f.level + '">' + esc(f.text) + (f.ev ? ' <a class="ev" href="#ev-' + f.ev + '">' + f.ev + "</a>" : "") + "</li>").join("") + "</ul>"; $("spark").innerHTML = spark(out.dd.action?.closes);
      const b = document.createElement("button"); b.className = "btn ghost"; b.textContent = "＋ Add to watchlist"; b.onclick = () => { addWatch(out.dd); b.textContent = "✓ Watching"; }; $("memoActions").appendChild(b); }
    const g = out.grounding; $("grounding").innerHTML = '<span class="pill" style="color:' + (g.ungrounded.length ? "#f5a623" : "#8dc63f") + '">' + (g.ungrounded.length ? "⚠ " : "✓ ") + g.grounded + "/" + g.checked + " numbers grounded</span>";
    $("evidence").innerHTML = out.evidence.map((e) => '<li id="ev-' + e.id + '"><code>' + e.id + "</code> " + esc(e.label) + " · " + (e.url.startsWith("http") ? '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">source</a>' : esc(e.url)) + ' <span class="muted">' + e.at.slice(11, 19) + " UTC</span><details><summary>values</summary><pre>" + esc(JSON.stringify(e.values, null, 1)).slice(0, 3000) + "</pre></details></li>").join("");
  } finally { busy = false; $("runBtn").disabled = false; $("runBtn").textContent = "Run agent"; }
}

// Watchlist + autopilot
const W = () => JSON.parse(localStorage.getItem("lts.watch") || "[]");
const saveW = (w) => localStorage.setItem("lts.watch", JSON.stringify(w));
function addWatch(d) { const w = W().filter((x) => x.address !== d.address); w.push({ address: d.address, symbol: d.token.symbol, p0: d.token.priceUsd, l0: d.token.liquidityUsd, now: d.token.priceUsd, liq: d.token.liquidityUsd, t: Date.now() }); saveW(w); renderWatch(); }
function renderWatch() {
  const w = W(); $("watchBody").innerHTML = w.length ? w.map((x) => { const ch = x.p0 ? ((x.now - x.p0) / x.p0) * 100 : null; return "<tr><td><b>" + esc(x.symbol) + '</b> <span class="muted">' + short(x.address) + "</span></td><td>" + fmtUsd(x.p0) + "</td><td>" + fmtUsd(x.now) + '</td><td class="' + (ch >= 0 ? "up" : "down") + '">' + fmtPct(ch) + "</td><td>" + fmtUsd(x.liq) + '</td><td><button class="chip" data-rm="' + x.address + '">✕</button></td></tr>'; }).join("") : '<tr><td colspan="6" class="muted">Run a due diligence and click “Add to watchlist”.</td></tr>';
}
$("watchBody").addEventListener("click", (e) => { const a = e.target.dataset?.rm; if (a) { saveW(W().filter((x) => x.address !== a)); renderWatch(); } });
function apLog(text, cls = "t-ok") { const li = document.createElement("li"); li.className = cls; li.textContent = new Date().toLocaleTimeString() + "  " + text; $("apLog").prepend(li); }
function notify(text) { apLog("ALERT " + text, "t-alert"); if (window.Notification?.permission === "granted") new Notification("Long Tail Scout", { body: text }); }
async function cycle() {
  apLog("cycle started");
  const ctx = { cg, sol, addEvidence: () => "" }; const w = W(); const move = +$("apMove").value, liqDrop = +$("apLiq").value;
  for (const x of w) {
    try { const r = await TOOL_MAP.token_profile.run(ctx, { address: x.address }); x.now = r.token.priceUsd; x.liq = r.token.liquidityUsd;
      const ch = ((x.now - x.p0) / x.p0) * 100, ld = x.l0 ? ((x.l0 - x.liq) / x.l0) * 100 : 0;
      if (Math.abs(ch) >= move) notify(x.symbol + " moved " + fmtPct(ch) + " since added (" + fmtUsd(x.p0) + " → " + fmtUsd(x.now) + ")");
      if (ld >= liqDrop) notify(x.symbol + " liquidity down " + ld.toFixed(0) + "% (" + fmtUsd(x.l0) + " → " + fmtUsd(x.liq) + ")");
      if (r.token.info?.mintAuthority && r.token.info.mintAuthority !== "no") notify(x.symbol + " has a LIVE mint authority");
      apLog(x.symbol + " " + fmtUsd(x.now) + " (" + fmtPct(ch) + "), liq " + fmtUsd(x.liq));
    } catch (e) { apLog(x.symbol + ": " + e.message, "t-err"); }
  }
  saveW(w); renderWatch();
  if ($("apScout").checked) { const out = await runAgent({ goal: "scout new pools", cg, sol, rules: rules(), maxDeep: 2 }); const pass = (out.results || []).filter((r) => r.dd.risk?.verdict === "PASS"); apLog("scout: " + out.screened + " screened, " + pass.length + " PASS" + (pass.length ? ": " + pass.map((r) => r.pool.baseSymbol).join(", ") : "")); if (pass.length) notify("Scout found " + pass.map((r) => r.pool.baseSymbol).join(", ") + " passing your rules"); }
  apLog("cycle done · " + cg.calls + " total API calls");
}
let apTimer = null;
$("apToggle").onclick = async () => {
  if (apTimer) { clearInterval(apTimer); apTimer = null; $("apToggle").textContent = "Start autopilot"; $("apStatus").textContent = "stopped"; return; }
  if (window.Notification && Notification.permission === "default") await Notification.requestPermission();
  const mins = Math.max(2, +$("apEvery").value); apTimer = setInterval(() => cycle().catch((e) => apLog(e.message, "t-err")), mins * 60000);
  $("apToggle").textContent = "Stop autopilot"; $("apStatus").textContent = "running · every " + mins + "m"; cycle().catch((e) => apLog(e.message, "t-err"));
};
$("apNow").onclick = () => cycle().catch((e) => apLog(e.message, "t-err"));

// Settings
function loadSettingsUI() { $("sDemo").value = S.demoKey || ""; $("sRpc").value = S.rpc || ""; $("sEndpoint").value = S.endpoint || "https://api.x.ai/v1/chat/completions"; $("sModel").value = S.model || "grok-4-fast"; $("sKey").value = S.key || ""; $("sUseLlm").checked = !!S.useLlm; const r = rules(); $("rLiq").value = r.minLiquidityUsd; $("rTop10").value = r.maxTop10Pct; $("rAge").value = r.minAgeH; $("rFdv").value = r.maxFdvToLiq; }
$("saveSettings").onclick = () => { Object.assign(S, { demoKey: $("sDemo").value.trim(), rpc: $("sRpc").value.trim(), endpoint: $("sEndpoint").value, model: $("sModel").value.trim(), key: $("sKey").value.trim(), useLlm: $("sUseLlm").checked, rules: { minLiquidityUsd: +$("rLiq").value, maxTop10Pct: +$("rTop10").value, minAgeH: +$("rAge").value, maxFdvToLiq: +$("rFdv").value } }); localStorage.setItem("lts.settings", JSON.stringify(S)); build(); $("saved").textContent = "Saved ✓"; setTimeout(() => ($("saved").textContent = ""), 1500); };

// Phantom wallet → wallet risk scan
$("connectWallet").onclick = async () => {
  const p = window.phantom?.solana || window.solana;
  if (!p?.isPhantom) { window.open("https://phantom.app/", "_blank"); return; }
  const { publicKey } = await p.connect(); const addr = publicKey.toString();
  $("connectWallet").textContent = "◎ " + short(addr); $("goal").value = "scan my wallet " + addr; document.querySelector('[data-tab="agent"]').click(); run($("goal").value);
};

document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => { document.querySelectorAll(".tab,.tabpane").forEach((x) => x.classList.remove("active")); t.classList.add("active"); $("tab-" + t.dataset.tab).classList.add("active"); }));
$("goalForm").onsubmit = (e) => { e.preventDefault(); run($("goal").value); };
$("chips").onclick = (e) => { const g = e.target.dataset?.goal; if (g) { $("goal").value = g; run(g); } };
init();
