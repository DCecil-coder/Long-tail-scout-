// Live smoke test against the real CoinGecko + Solana APIs (keyless unless .env has keys). Run: npm run smoke
import { createCoinGecko } from "../public/core/coingecko.js";
import { TOOL_MAP } from "../public/core/tools.js";
const E = process.env;
const cg = createCoinGecko({ proKey: E.CG_PRO_API_KEY, demoKey: E.CG_DEMO_API_KEY });
const ctx = { cg, addEvidence: () => "E" };
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const checks = [["sol_price", {}], ["trending_solana_pools", {}], ["new_solana_pools", {}], ["token_profile", { address: BONK }], ["token_pools", { address: BONK }], ["coin_market_context", { address: BONK }], ["market_trending", {}], ["search_solana_pools", { query: "wif" }]];
let fail = 0;
for (const [name, args] of checks) { try { const r = await TOOL_MAP[name].run(ctx, args); console.log("PASS", name, JSON.stringify(r).slice(0, 110)); } catch (e) { fail++; console.log("FAIL", name, e.message); } }
console.log(fail ? fail + " failed" : "all live checks passed", "(" + cg.mode + ", " + cg.calls + " calls)"); process.exit(fail ? 1 : 0);
