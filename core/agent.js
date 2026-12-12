// The agent: intent routing -> multi-step tool plans (or LLM tool-calling via BYOK) -> scored, cited memo -> grounding check.
import { TOOLS, TOOL_MAP } from "./tools.js";
import { scoreToken, prescreenPool, DEFAULT_RULES } from "./risk.js";
import { fmtUsd, fmtPct, fmtAge, isSolanaAddress, short } from "./util.js";

export function createContext({ cg, sol }) {
  const evidence = [];
  return { cg, sol, evidence, addEvidence(label, url, values) { const id = "E" + (evidence.length + 1); evidence.push({ id, label, url, values, at: new Date().toISOString() }); return id; } };
}

export function classify(goal) {
  const g = goal.trim(); const addr = (g.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/) || [])[0];
  if (addr && /wallet|portfolio|holdings|my bag/i.test(g)) return { intent: "wallet", address: addr };
  if (addr) return { intent: "diligence", address: addr };
  if (/scout|new pool|new launch|fresh|just launched/i.test(g)) return { intent: "scout" };
  if (/trending|hot|what.?s moving/i.test(g)) return { intent: "trending" };
  const why = g.match(/why (?:did|is)\s+\$?([A-Za-z0-9]{2,15})/i);
  if (why) return { intent: "why", query: why[1] };
  const sym = (g.match(/\$([A-Za-z0-9]{2,15})/) || g.match(/(?:check|analy[sz]e|diligence|dd on|research|about)\s+\$?([A-Za-z0-9]{2,15})/i) || [])[1];
  if (sym) return { intent: "diligence", query: sym };
  const word = g.split(/\s+/).filter((w) => /^[A-Za-z0-9]{2,15}$/.test(w)).pop();
  return word ? { intent: "diligence", query: word } : { intent: "trending" };
}

async function step(ctx, emit, name, args, why) {
  emit({ type: "tool_call", tool: name, args, why });
  const t0 = Date.now();
  try { const r = await TOOL_MAP[name].run(ctx, args); emit({ type: "tool_result", tool: name, ms: Date.now() - t0, evidence: r.evidence, summary: summarize(name, r) }); return r; }
  catch (e) { emit({ type: "tool_error", tool: name, error: e.message }); return { error: e.message }; }
}

function summarize(name, r) {
  if (r.error) return r.error;
  if (r.pools) return r.pools.length + " pools";
  if (r.token) return r.token.symbol + " " + fmtUsd(r.token.priceUsd) + ", liq " + fmtUsd(r.token.liquidityUsd);
  if (r.action) return "48h " + fmtPct(r.action.changePct) + ", max DD " + fmtPct(r.action.maxDrawdownPct);
  if (r.flow) return r.flow.buys + " buys / " + r.flow.sells + " sells, ratio " + (r.flow.buySellRatio?.toFixed(2) ?? "n/a");
  if (r.mint) return "mint auth " + (r.mint.mintAuthority ? "LIVE" : "revoked") + ", freeze " + (r.mint.freezeAuthority ? "LIVE" : "revoked");
  if (r.holders) return "top10 " + (r.holders.top10Pct?.toFixed(1) ?? "n/a") + "%";
  if (r.coin) return "rank " + (r.coin.rank ?? "unranked") + ", 7d " + fmtPct(r.coin.chg7dPct);
  if (r.listed === false) return r.note;
  if (r.solUsd) return "SOL " + fmtUsd(r.solUsd);
  if (r.tokens) return r.sol.toFixed(3) + " SOL, " + r.tokens.length + " tokens";
  return "ok";
}

/** Full due diligence on one Solana token. */
async function diligence(ctx, emit, address, opts = {}) {
  const deep = opts.deep !== false;
  emit({ type: "plan", text: "Due diligence on " + short(address) + ": profile → pools → price action → trade flow → onchain mint security → holder concentration → CoinGecko market context → score + memo" + (deep ? "" : " (lite)") });
  const prof = await step(ctx, emit, "token_profile", { address }, "Price, FDV, volume, liquidity and Token Info");
  if (prof.error) return { address, error: prof.error };
  const tok = prof.token;
  const pools = await step(ctx, emit, "token_pools", { address }, "Find the deepest pool to analyse");
  const top = pools.pools?.[0];
  let action, flow;
  if (top && deep) { action = await step(ctx, emit, "pool_price_action", { pool: top.pool }, "48h candles on " + top.name); flow = await step(ctx, emit, "pool_trade_flow", { pool: top.pool }, "Who is buying vs selling right now"); }
  const mint = await step(ctx, emit, "solana_mint_security", { address }, "Verify authorities directly on Solana, not just from an indexer");
  const holders = deep ? await step(ctx, emit, "solana_holder_concentration", { address, supply: mint.mint?.supply }, "Concentration of supply") : {};
  const ctxCoin = deep ? await step(ctx, emit, "coin_market_context", { address }, "Is it listed on CoinGecko? Category + longer-term trend") : {};
  const facts = { liquidityUsd: tok.liquidityUsd ?? top?.liquidityUsd, fdvUsd: tok.fdvUsd, info: tok.info, mint: mint.mint, holders: holders.holders, flow: flow?.flow, action: action?.action, ageH: top?.ageH,
    ev: { liq: prof.evidence?.[0], info: prof.evidence?.[1], mint: mint.evidence, holders: holders.evidence, flow: flow?.evidence, action: action?.evidence, pool: pools.evidence } };
  const risk = scoreToken(facts, opts.rules || DEFAULT_RULES);
  emit({ type: "thought", text: "Rubric score " + risk.score + "/100 → " + risk.verdict + " (" + risk.flags.filter((f) => f.level !== "good").length + " risk flags)" });
  return { address, token: tok, top, action: action?.action, flow: flow?.flow, mint: mint.mint, holders: holders.holders, coin: ctxCoin?.coin, listed: ctxCoin?.listed, risk, ev: facts.ev, evCoin: ctxCoin?.evidence };
}

function ddMemo(d) {
  if (d.error) return "Could not analyse " + d.address + ": " + d.error;
  const t = d.token, e = d.ev, L = [];
  L.push("**" + (t.name || "") + " (" + (t.symbol || "?") + ")** — verdict **" + d.risk.verdict + "**, score " + d.risk.score + "/100.");
  L.push("Price " + fmtUsd(t.priceUsd) + ", FDV " + fmtUsd(t.fdvUsd) + ", 24h volume " + fmtUsd(t.vol24hUsd) + ", liquidity " + fmtUsd(t.liquidityUsd) + " [" + e.liq + "].");
  if (d.top) L.push("Deepest pool " + d.top.name + " on " + d.top.dex + ", age " + fmtAge(d.top.ageH) + ", 24h " + fmtPct(d.top.chg24h) + " [" + e.pool + "].");
  if (d.action) L.push("48h price " + fmtPct(d.action.changePct) + ", max drawdown " + fmtPct(d.action.maxDrawdownPct) + ", last-6h volume " + (d.action.volumeSpikeX?.toFixed(2) ?? "n/a") + "x the prior average [" + e.action + "].");
  if (d.flow) L.push("Last " + d.flow.trades + " trades: " + d.flow.buys + " buys vs " + d.flow.sells + " sells, buy/sell volume " + (d.flow.buySellRatio?.toFixed(2) ?? "n/a") + ", " + d.flow.uniqueTraders + " unique wallets [" + e.flow + "].");
  if (d.mint) L.push("Onchain mint (" + d.mint.program + "): mint authority " + (d.mint.mintAuthority ? "LIVE" : "revoked") + ", freeze authority " + (d.mint.freezeAuthority ? "LIVE" : "revoked") + " [" + e.mint + "].");
  if (d.holders?.top10Pct != null) L.push("Top-10 token accounts hold " + d.holders.top10Pct.toFixed(1) + "% of supply" + (d.holders.top1Pct != null ? ", largest " + d.holders.top1Pct.toFixed(1) + "% (pool vaults included)" : " (CoinGecko Token Info holder distribution)") + " [" + e.holders + "].");
  else if (t.info?.top10HolderPct != null) L.push("Top-10 holders own " + t.info.top10HolderPct.toFixed(1) + "% across " + (t.info.holders ?? "n/a") + " holders; GeckoTerminal trust score " + (t.info.gtScore?.toFixed(1) ?? "n/a") + " [" + e.info + "].");
  if (d.coin) L.push("CoinGecko-listed as " + d.coin.name + (d.coin.rank ? " (rank " + d.coin.rank + ")" : "") + "; 7d " + fmtPct(d.coin.chg7dPct) + ", 30d " + fmtPct(d.coin.chg30dPct) + "; categories: " + (d.coin.categories.join(", ") || "none") + " [" + d.evCoin + "].");
  else if (d.listed === false) L.push("Not listed on CoinGecko aggregated markets: pure long-tail DEX token.");
  return L.join("\n");
}

async function scout(ctx, emit, opts) {
  const rules = opts.rules || DEFAULT_RULES;
  emit({ type: "plan", text: "Scout: pull newest + trending Solana pools → drop obvious risks with a cheap prescreen → deep-check the survivors onchain → ranked brief" });
  const n = await step(ctx, emit, "new_solana_pools", {}, "Fresh long-tail launches");
  const tr = await step(ctx, emit, "trending_solana_pools", {}, "Where the attention is");
  const seen = new Set(); const all = [...(n.pools || []), ...(tr.pools || [])].filter((p) => p.baseToken && !seen.has(p.baseToken) && seen.add(p.baseToken));
  const screened = all.map((p) => ({ p, s: prescreenPool(p, rules) }));
  const kept = screened.filter((x) => x.s.keep).sort((a, b) => (b.p.vol24hUsd || 0) - (a.p.vol24hUsd || 0));
  emit({ type: "thought", text: all.length + " unique tokens; " + (all.length - kept.length) + " dropped by prescreen (thin liquidity, FDV/liquidity, no trades); deep-checking top " + Math.min(opts.maxDeep || 3, kept.length) });
  const results = [];
  for (const { p } of kept.slice(0, opts.maxDeep || 3)) results.push({ pool: p, dd: await diligence(ctx, emit, p.baseToken, { deep: false, rules }) });
  results.sort((a, b) => (b.dd.risk?.score || 0) - (a.dd.risk?.score || 0));
  const L = ["**Solana long-tail scout brief** — " + all.length + " tokens screened [" + n.evidence + ", " + tr.evidence + "], " + kept.length + " passed prescreen."];
  for (const r of results) L.push("- **" + r.pool.baseSymbol + "** " + (r.dd.risk?.verdict || "ERR") + " " + (r.dd.risk?.score ?? "") + "/100 — liq " + fmtUsd(r.pool.liquidityUsd) + ", 24h vol " + fmtUsd(r.pool.vol24hUsd) + ", 24h " + fmtPct(r.pool.chg24h) + ", age " + fmtAge(r.pool.ageH) + ". " + (r.dd.risk?.flags.filter((f) => f.level !== "good").map((f) => f.text + " [" + f.ev + "]").join("; ") || "No risk flags."));
  const dropped = screened.filter((x) => !x.s.keep).slice(0, 5).map((x) => x.p.baseSymbol + " (" + x.s.reasons.join(", ") + ")");
  if (dropped.length) L.push("Dropped e.g.: " + dropped.join("; ") + ".");
  return { kind: "scout", memo: L.join("\n"), results, screened: screened.length };
}

async function why(ctx, emit, query) {
  emit({ type: "plan", text: "Explain the move in " + query + ": locate pool → candles (when did it move) → trade flow (who) → category + trending context (why)" });
  const s = await step(ctx, emit, "search_solana_pools", { query }, "Resolve the ticker to its deepest Solana pool");
  const top = s.pools?.[0]; if (!top) return { kind: "why", memo: "No Solana pool found for " + query + "." };
  const a = await step(ctx, emit, "pool_price_action", { pool: top.pool }, "When and how big was the move");
  const f = await step(ctx, emit, "pool_trade_flow", { pool: top.pool }, "Buy vs sell pressure");
  const c = await step(ctx, emit, "coin_market_context", { address: top.baseToken }, "Category membership");
  let cat; if (c.coin?.categories?.length) cat = await step(ctx, emit, "category_momentum", { names: c.coin.categories }, "Did the whole sector move?");
  const t = await step(ctx, emit, "market_trending", {}, "Is it trending on CoinGecko?");
  const L = ["**Why did " + top.baseSymbol + " move?** Pool " + top.name + " [" + s.evidence + "]: 1h " + fmtPct(top.chg1h) + ", 24h " + fmtPct(top.chg24h) + "."];
  if (a.action) L.push("Biggest hourly candle " + fmtPct(a.action.biggestHourMovePct) + " at " + a.action.biggestHourAt.slice(0, 16).replace("T", " ") + " UTC; last-6h volume " + (a.action.volumeSpikeX?.toFixed(2) ?? "n/a") + "x prior average [" + a.evidence + "].");
  if (f.flow) L.push("Flow: buy/sell volume ratio " + (f.flow.buySellRatio?.toFixed(2) ?? "n/a") + ", largest trade " + fmtUsd(f.flow.largestTradeUsd) + " across " + f.flow.uniqueTraders + " wallets [" + f.evidence + "]" + (f.flow.buySellRatio > 1.3 ? " → move is demand-led." : f.flow.buySellRatio < 0.77 ? " → move is supply/exit-led." : " → balanced flow."));
  if (cat?.matched?.length) { const best = cat.matched.slice().sort((x, y) => Math.abs(y.mcapChange24hPct || 0) - Math.abs(x.mcapChange24hPct || 0))[0]; L.push("Sector: " + best.name + " market cap " + fmtPct(best.mcapChange24hPct) + " in 24h [" + cat.evidence + "]" + (Math.sign(best.mcapChange24hPct || 0) === Math.sign(top.chg24h || 0) ? " → moving with its sector." : " → idiosyncratic vs its sector.")); }
  const tr = t.coins?.find((x) => x.symbol?.toLowerCase() === top.baseSymbol?.toLowerCase());
  L.push(tr ? "It is in CoinGecko's trending searches right now [" + t.evidence + "] → attention-driven." : "Not in CoinGecko's top trending searches [" + t.evidence + "].");
  return { kind: "why", memo: L.join("\n") };
}

async function trending(ctx, emit, opts) {
  emit({ type: "plan", text: "Trending Solana pools → prescreen → onchain checks on the top 3" });
  const tr = await step(ctx, emit, "trending_solana_pools", {}, "Attention leaders"); const sp = await step(ctx, emit, "sol_price", {}, "Market backdrop");
  const kept = (tr.pools || []).filter((p) => prescreenPool(p, opts.rules).keep).slice(0, 3); const res = [];
  for (const p of kept) res.push({ p, d: await diligence(ctx, emit, p.baseToken, { deep: false, rules: opts.rules }) });
  const L = ["**Trending on Solana** — SOL " + fmtUsd(sp.solUsd) + " (" + fmtPct(sp.sol24hPct) + ") [" + sp.evidence + "]. Top trending pools [" + tr.evidence + "]:"];
  for (const { p, d } of res) L.push("- **" + p.baseSymbol + "** " + (d.risk?.verdict || "") + " " + (d.risk?.score ?? "") + "/100 — liq " + fmtUsd(p.liquidityUsd) + ", 24h " + fmtPct(p.chg24h) + ", vol " + fmtUsd(p.vol24hUsd) + ".");
  return { kind: "trending", memo: L.join("\n"), results: res.map((x) => ({ pool: x.p, dd: x.d })) };
}

async function wallet(ctx, emit, owner, opts) {
  emit({ type: "plan", text: "Wallet risk scan: read holdings from Solana → due-diligence-lite on each SPL token (max " + (opts.maxDeep || 5) + ")" });
  const w = await step(ctx, emit, "wallet_holdings", { owner }, "Read balances onchain"); if (w.error) return { kind: "wallet", memo: w.error };
  const res = []; for (const t of w.tokens.slice(0, opts.maxDeep || 5)) res.push({ t, d: await diligence(ctx, emit, t.mint, { deep: false, rules: opts.rules }) });
  const L = ["**Wallet " + short(owner) + "** — " + w.sol.toFixed(3) + " SOL, " + w.tokens.length + " SPL tokens [" + w.evidence + "]."];
  for (const { t, d } of res) L.push("- " + (d.token?.symbol || short(t.mint)) + ": " + t.amount.toLocaleString("en-US") + " tokens ≈ " + fmtUsd((d.token?.priceUsd || 0) * t.amount) + " — " + (d.risk ? d.risk.verdict + " " + d.risk.score + "/100" : "no market data") + (d.risk ? "; " + d.risk.flags.filter((f) => f.level === "critical").map((f) => f.text).join("; ") : ""));
  return { kind: "wallet", memo: L.join("\n"), results: res };
}

/** Grounding check: every number in the memo must match a value in the evidence store. */
export function groundingCheck(memo, evidence) {
  const pool = []; const walk = (v) => { if (typeof v === "number" && Number.isFinite(v)) pool.push(v); else if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) pool.push(parseFloat(v)); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
  evidence.forEach((e) => walk(e.values));
  const text = memo.replace(/\[E\d+(, ?E\d+)*\]/g, "").replace(/\b\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}\b/g, "").replace(/score \d+\/100/gi, "").replace(/\b(?:top|last)-\d+\b/gi, "").replace(/\b\d+(?:h|d|m)\b/g, "");
  const nums = [...text.matchAll(/\$?(-?\d[\d,]*\.?\d*)\s*([KMB]?)/g)].map((m) => { const mult = { K: 1e3, M: 1e6, B: 1e9 }[m[2]] || 1; return { raw: m[0].trim(), v: parseFloat(m[1].replace(/,/g, "")) * mult }; }).filter((x) => Number.isFinite(x.v) && Math.abs(x.v) >= 10 || (x.v % 1 !== 0));
  const ok = (x) => pool.some((p) => { const d = Math.abs(p) * 0.02 + 0.051 * (Math.abs(x.v) < 100 ? 1 : 0); return Math.abs(Math.abs(p) - Math.abs(x.v)) <= Math.max(d, Math.abs(x.v) * 0.02) || Math.abs(Math.abs(p) - Math.abs(x.v)) <= 0.5 && Math.abs(x.v) < 100; });
  const checked = nums.filter((x) => Math.abs(x.v) >= 0.0000001);
  const ungrounded = checked.filter((x) => !ok(x)).map((x) => x.raw);
  return { checked: checked.length, grounded: checked.length - ungrounded.length, ungrounded };
}

const SYSTEM = "You are Long Tail Scout, an autonomous Solana token research agent. Use the tools to gather live CoinGecko + Solana onchain data. Never invent numbers: every figure you write must come from a tool result, followed by its evidence id like [E3]. Be concise (max 180 words), end with a verdict PASS / WATCH / AVOID and the 2-3 reasons that drive it.";

async function llmLoop(ctx, emit, goal, llm, maxSteps = 8) {
  const tools = TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
  const messages = [{ role: "system", content: SYSTEM }, { role: "user", content: goal }];
  emit({ type: "plan", text: "LLM planner (" + llm.model + ") with " + tools.length + " live tools, max " + maxSteps + " steps" });
  for (let i = 0; i < maxSteps; i++) {
    const msg = await llm.chat({ messages, tools });
    messages.push(msg);
    if (!msg.tool_calls?.length) return { kind: "llm", memo: msg.content || "" };
    for (const tc of msg.tool_calls) {
      let args = {}; try { args = JSON.parse(tc.function.arguments || "{}"); } catch {}
      const r = TOOL_MAP[tc.function.name] ? await step(ctx, emit, tc.function.name, args, "chosen by LLM") : { error: "unknown tool" };
      messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(r).slice(0, 6000) });
    }
  }
  messages.push({ role: "user", content: "Write the final memo now using only the evidence gathered." });
  const fin = await llm.chat({ messages }); return { kind: "llm", memo: fin.content || "" };
}

export async function runAgent({ goal, cg, sol, llm = null, onEvent = () => {}, rules = DEFAULT_RULES, maxDeep = 3 }) {
  const ctx = createContext({ cg, sol }); const emit = (e) => onEvent({ ...e, t: Date.now() });
  const intent = classify(goal); emit({ type: "intent", intent });
  let out;
  try {
    if (llm) out = await llmLoop(ctx, emit, goal, llm);
    else if (intent.intent === "scout") out = await scout(ctx, emit, { rules, maxDeep });
    else if (intent.intent === "trending") out = await trending(ctx, emit, { rules });
    else if (intent.intent === "why") out = await why(ctx, emit, intent.query);
    else if (intent.intent === "wallet") out = await wallet(ctx, emit, intent.address, { rules, maxDeep: 5 });
    else {
      let address = intent.address;
      if (!address) { const s = await step(ctx, emit, "search_solana_pools", { query: intent.query }, "Resolve '" + intent.query + "' to a Solana mint"); address = s.pools?.[0]?.baseToken; if (!address) throw new Error("No Solana pool found for '" + intent.query + "'"); }
      const d = await diligence(ctx, emit, address, { rules }); out = { kind: "diligence", memo: ddMemo(d), dd: d };
    }
  } catch (e) { emit({ type: "error", error: e.message }); out = { kind: "error", memo: "Agent stopped: " + e.message }; }
  const grounding = groundingCheck(out.memo, ctx.evidence);
  emit({ type: "grounding", grounding });
  emit({ type: "memo", memo: out.memo });
  return { ...out, intent, evidence: ctx.evidence, grounding, calls: cg.calls };
}

/** OpenAI-compatible chat client (xAI Grok, OpenAI, or any compatible endpoint / proxy). */
export function createLLM({ endpoint, apiKey, model, fetchImpl = (...a) => fetch(...a) }) {
  return { model, async chat({ messages, tools }) {
    const res = await fetchImpl(endpoint, { method: "POST", headers: { "content-type": "application/json", ...(apiKey ? { authorization: "Bearer " + apiKey } : {}) }, body: JSON.stringify({ model, messages, ...(tools ? { tools, tool_choice: "auto" } : {}), temperature: 0.1 }) });
    const j = await res.json(); if (!res.ok) throw new Error("LLM " + res.status + ": " + JSON.stringify(j).slice(0, 200)); return j.choices[0].message; } };
}
