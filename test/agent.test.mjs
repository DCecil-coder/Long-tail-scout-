// Offline tests: real CoinGecko responses captured in test/fixtures, mocked transport. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCoinGecko, resolveUpstream } from "../public/core/coingecko.js";
import { runAgent, classify, groundingCheck } from "../public/core/agent.js";
import { scoreToken } from "../public/core/risk.js";

const fx = (n) => JSON.parse(readFileSync(new URL("./fixtures/" + n, import.meta.url)));
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
function mockFetch(url) {
  const u = new URL(url); const p = u.pathname;
  const map = [[/new_pools/, "new_pools.json"], [/trending_pools/, "trending_pools.json"], [/\/info$/, "token_info.json"], [/\/tokens\/[^/]+\/pools/, "token_pools.json"], [/ohlcv/, "ohlcv.json"], [/\/trades/, "trades.json"], [/coins\/solana\/contract/, "coin_contract.json"], [/coins\/categories/, "categories.json"], [/search\/trending/, "trending.json"], [/simple\/price/, "simple_price.json"], [/search\/pools/, "token_pools.json"]];
  let file = map.find(([r]) => r.test(p))?.[1];
  if (!file && /\/tokens\/[^/]+$/.test(p)) { const pools = fx("token_pools.json"); const a = pools.data[0].attributes; return resp({ data: { attributes: { name: "Bonk", symbol: "Bonk", price_usd: a.base_token_price_usd, fdv_usd: a.fdv_usd, market_cap_usd: a.market_cap_usd, total_reserve_in_usd: a.reserve_in_usd, volume_usd: { h24: a.volume_usd.h24 } } } }); }
  if (!file) return resp({ error: "unmapped " + p }, 404);
  return resp(fx(file));
}
const resp = (j, status = 200) => Promise.resolve({ ok: status < 300, status, json: async () => j, text: async () => JSON.stringify(j) });
const sol = { getMint: async () => ({ program: "SPL Token", supply: 8.8e13, decimals: 5, mintAuthority: null, freezeAuthority: null, extensions: [], slot: 1 }), getHolderConcentration: async () => ({ top1Pct: 12.3, top10Pct: 38.5, accountsSampled: 20, slot: 1 }), getWalletTokens: async () => ({ sol: 1.5, tokens: [{ mint: BONK, amount: 1000000 }] }) };
const cg = () => createCoinGecko({ fetchImpl: mockFetch, minGapMs: 0 });

test("routing: keyless onchain → GeckoTerminal, demo key → api.coingecko.com, never leaks key in evidence", () => {
  assert.match(resolveUpstream("/onchain/networks/solana/new_pools", {}).url, /^https:\/\/api\.geckoterminal\.com\/api\/v2\/networks\/solana\/new_pools/);
  assert.match(resolveUpstream("/coins/categories", {}, { demoKey: "CG-x" }).url, /api\.coingecko\.com.*x_cg_demo_api_key=CG-x/);
  assert.match(resolveUpstream("/coins/categories", {}, { proKey: "k" }).url, /pro-api\.coingecko\.com/);
  assert.doesNotMatch(createCoinGecko({ demoKey: "CG-secret" }).publicUrl("/coins/categories", {}), /secret/);
});

test("intent classification", () => {
  assert.equal(classify("dd " + BONK).intent, "diligence");
  assert.equal(classify("scan my wallet " + BONK).intent, "wallet");
  assert.equal(classify("scout new pools").intent, "scout");
  assert.deepEqual(classify("why did WIF move?"), { intent: "why", query: "WIF" });
  assert.equal(classify("check $JUP").query, "JUP");
});

test("risk rubric flags live mint + thin liquidity as AVOID", () => {
  const r = scoreToken({ liquidityUsd: 3000, mint: { mintAuthority: "abc", freezeAuthority: null, extensions: [] }, ev: {} });
  assert.equal(r.verdict, "AVOID"); assert.ok(r.flags.some((f) => /Mint authority/.test(f.text)));
  const ok = scoreToken({ liquidityUsd: 5e6, fdvUsd: 1e9, mint: { mintAuthority: null, freezeAuthority: null, extensions: [] }, holders: { top10Pct: 30, top1Pct: 10 }, ageH: 500, ev: {} });
  assert.equal(ok.verdict, "PASS");
});

test("due diligence end-to-end on BONK fixtures: cited memo, fully grounded", async () => {
  const events = []; const out = await runAgent({ goal: "dd " + BONK, cg: cg(), sol, onEvent: (e) => events.push(e) });
  assert.equal(out.kind, "diligence");
  assert.ok(out.evidence.length >= 7, "evidence count " + out.evidence.length);
  assert.ok(events.filter((e) => e.type === "tool_call").length >= 7);
  assert.match(out.memo, /\[E\d+\]/);
  assert.ok(["PASS", "WATCH", "AVOID"].includes(out.dd.risk.verdict));
  assert.equal(out.grounding.ungrounded.length, 0, "ungrounded: " + out.grounding.ungrounded.join(","));
});

test("scout, why and wallet playbooks run on fixtures", async () => {
  const s = await runAgent({ goal: "scout new pools", cg: cg(), sol }); assert.equal(s.kind, "scout"); assert.ok(s.screened > 10);
  const w = await runAgent({ goal: "why did BONK move?", cg: cg(), sol }); assert.equal(w.kind, "why"); assert.match(w.memo, /Flow:/);
  const wl = await runAgent({ goal: "scan my wallet " + BONK, cg: cg(), sol }); assert.equal(wl.kind, "wallet");
});

test("grounding check catches invented numbers", () => {
  const g = groundingCheck("Liquidity is $123.4M and price $0.5", [{ id: "E1", values: { liq: 123.4e6 } }]);
  assert.deepEqual(g.ungrounded, ["$0.5"]);
});
