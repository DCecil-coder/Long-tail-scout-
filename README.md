# 🦎 Long Tail Scout

**Live app:** https://dcecil-coder.github.io/Long-tail-scout-/ · **Demo video:** demo.mp4 (115 s)

**A grounded, autonomous Solana long-tail token agent built on live CoinGecko data.**
Give it a mint address, a ticker, a question ("why did WIF move?") or a mission ("scout new pools") and it plans a multi-step investigation, calls live CoinGecko + Solana onchain tools, scores the token against your risk rules, and writes a short memo in which **every number links to the exact API response it came from** — then a grounding check verifies that no number was invented.

> Built for the CoinGecko × Superteam **Long Tail** hackathon — AI Agents track (build window 1–15 Dec 2026). Everything in this repo was built from scratch during the hackathon.

| | |
|---|---|
| **User** | Solana traders, researchers and DAO/treasury operators who touch long-tail tokens and need a 60-second, evidence-backed "is this safe / why is it moving" answer. |
| **Runs on** | Zero paid services. Works with **no API keys** (keyless CoinGecko + CoinGecko onchain/GeckoTerminal + public Solana RPC); a free CoinGecko Demo key or the hackathon Analyst key just raises limits. |
| **Stack** | Vanilla ES modules, zero npm dependencies. Static site + one Web-standard API handler shared by a local Node server and Cloudflare Pages Functions. |

## What the agent does

| Mode | Ask | Plan the agent executes |
|---|---|---|
| 🛡 **Due diligence** | a Solana mint, `dd $JUP` | token profile → Token Info (GT score, holders, authorities) → deepest pool → 48h hourly OHLCV → recent trade flow → **mint account read directly from Solana** (mint/freeze authority, Token-2022 extensions) → largest holders (Solana RPC) → CoinGecko listing, categories, 7d/30d → rubric score → cited memo |
| 🔭 **New-pool scout** | `scout new pools` | new + trending Solana pools → cheap prescreen (liquidity floor, FDV/liquidity, trade count) → deep onchain checks on survivors → ranked brief with reasons |
| 📈 **Why did it move?** | `why did WIF move?` | resolve ticker → biggest hourly candle + volume spike → buy/sell flow → category momentum (sector move vs idiosyncratic) → CoinGecko trending (attention-driven?) |
| 👛 **Wallet risk scan** | Connect Phantom, or `scan my wallet <address>` | read SPL + Token-2022 balances from Solana → due-diligence-lite on each holding → flags live mint/freeze authorities and thin liquidity in your bag |
| 🤖 **Autopilot** | Autopilot tab / `npm run watch` | acts on its own every N minutes: re-checks the watchlist (price move, liquidity drain, newly live mint authority) and re-scouts, raising browser notifications — or, headless, posting briefs to Discord/Telegram |

**Optional LLM planner (BYOK).** With an xAI / OpenAI / OpenRouter key (Settings, or `XAI_API_KEY` on the server), an LLM chooses the tools itself through function-calling (13 tools, max 8 steps). The deterministic planner is the default so the app works with no key. Either way the **grounding check** extracts every number in the memo and verifies it against the evidence store; anything unmatched is shown as ungrounded.

## How CoinGecko API is used

CoinGecko data is the core of every answer. Each call is recorded as an evidence item (label, public URL without keys, exact values, timestamp) and cited as `[E#]` in the memo.

| Tool | Endpoint |
|---|---|
| trending_solana_pools | `/onchain/networks/solana/trending_pools` |
| new_solana_pools | `/onchain/networks/solana/new_pools` |
| search_solana_pools | `/onchain/search/pools?network=solana` |
| token_profile | `/onchain/networks/solana/tokens/{address}` + `/info` (Token Info: GT score, holders, mint/freeze authority) |
| token_pools | `/onchain/networks/solana/tokens/{address}/pools` |
| pool_price_action | `/onchain/networks/solana/pools/{pool}/ohlcv/hour` |
| pool_trade_flow | `/onchain/networks/solana/pools/{pool}/trades` |
| coin_market_context | `/coins/solana/contract/{address}` |
| category_momentum | `/coins/categories` |
| market_trending | `/search/trending` |
| sol_price | `/simple/price` |

Routing (`public/core/coingecko.js`): Pro/Analyst key → `pro-api.coingecko.com`; Demo key → `api.coingecko.com`; no key → `api.coingecko.com` for aggregated data and CoinGecko's keyless onchain API (`api.geckoterminal.com/api/v2`) for onchain data. A request queue spaces calls, caches for 60 s and backs off on 429s. Attribution "Data provided by CoinGecko" is shown in the footer and every evidence link points at the CoinGecko source.

## How Solana is used

- **Onchain data**: all market analysis is on the Solana network (`networks/solana`) — pools, trades, OHLCV of Solana DEXes (Raydium, Meteora, Orca, Pump.fun…).
- **Direct Solana RPC verification** (`public/core/solana.js`): `getAccountInfo` (jsonParsed) reads the SPL / Token-2022 mint to verify mint authority, freeze authority, supply and risky Token-2022 extensions (transfer hooks, permanent delegate, transfer fees) straight from chain; `getTokenLargestAccounts` measures holder concentration.
- **Wallets**: connect **Phantom** and the agent reads your SPL + Token-2022 balances (`getTokenAccountsByOwner`, `getBalance`) and risk-scans your holdings.

## Run it (no keys needed)

```bash
git clone <this repo> && cd coingecko-ai-agent
node server.mjs            # Node 20+, no npm install needed → http://localhost:8787
npm test                   # offline tests on real captured CoinGecko responses
npm run smoke              # live checks against CoinGecko APIs
node cli/agent.mjs "dd DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"   # headless agent
node cli/agent.mjs --watch 15 "scout new pools"                      # autonomous watcher
```

Optional: `cp .env.example .env` and add a free CoinGecko Demo key (or the hackathon Analyst key), a Solana RPC URL (free Helius/Triton — the public RPC rate-limits `getTokenLargestAccounts`), an LLM key, and Discord/Telegram targets for the watcher. Keys stay server-side; `.env` is git-ignored. In the browser, keys entered in Settings stay in localStorage only.

## Deploy free on Cloudflare Pages

```bash
npx wrangler login
npx wrangler pages deploy public --project-name long-tail-scout   # functions/ is picked up automatically
npx wrangler pages secret put CG_DEMO_API_KEY --project-name long-tail-scout   # optional
npx wrangler pages secret put SOLANA_RPC_URL --project-name long-tail-scout    # optional
```
Or connect the GitHub repo in the Cloudflare dashboard → Pages → build command: *(none)*, output directory: `public`. The static app also works on any static host (it then calls CoinGecko directly from the browser).

## Architecture

```
public/                 static app (deployable as-is)
  index.html, styles.css, app.js     UI: agent console, live trace, memo + verdict, evidence, autopilot, watchlist, settings, Phantom
  core/agent.js         intent router, 5 playbooks, LLM tool-calling loop, grounding check
  core/tools.js         13 live tools; each registers evidence
  core/risk.js          explainable risk rubric (configurable rules) + prescreen
  core/coingecko.js     routing (Pro / Demo / keyless), queue, cache, 429 backoff
  core/solana.js        dependency-free Solana JSON-RPC client
lib/proxy.mjs           one Request→Response handler for /api/cg, /api/rpc, /api/llm (allow-listed)
functions/api/[[route]].js   Cloudflare Pages Function using lib/proxy.mjs
server.mjs              zero-dep local server using lib/proxy.mjs
cli/agent.mjs           headless agent + autonomous watcher (Discord/Telegram)
test/                   node:test suite on real captured API fixtures + live smoke test
```

The same `core/` modules run in the browser, in Node (CLI) and on Cloudflare — one agent, three surfaces.

## Screenshots

| Due diligence (cited memo, verdict, evidence) | New-pool scout brief | "Why did it move?" |
|---|---|---|
| ![dd](docs/screenshots/01-due-diligence.png) | ![scout](docs/screenshots/02-scout.png) | ![why](docs/screenshots/03-why-move.png) |

## Disclaimer

Research tool, not financial advice. Data provided by [CoinGecko](https://www.coingecko.com/en/api).

MIT License.
