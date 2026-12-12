# Superteam Earn submission — Long Tail Scout (AI Agents track)

> Ready-to-paste text. Live app + GitHub links are filled in; only the demo video link (⟨…⟩ below) is left: upload demo.mp4 (in this repo, 115 s, 1280×720) to YouTube/Loom/X and paste the link.

**Project name:** Long Tail Scout

**Links**
- Live app: https://dcecil-coder.github.io/Long-tail-scout-/
- GitHub repo (public): https://github.com/DCecil-coder/Long-tail-scout-
- Demo video (≤ 3 min): ⟨YouTube / Loom / X link⟩

**One-liner:** A grounded, autonomous Solana long-tail token agent: give it a mint, a ticker or a mission and it investigates with live CoinGecko + Solana onchain data, scores the risk, and writes a memo where every number links to the API response behind it.

**Problem & user:** Solana traders, researchers and DAO treasury operators see hundreds of new long-tail tokens a day. Checking one properly (liquidity, authorities, holder concentration, trade flow, why it moved) takes 15 tabs; LLM chatbots answer fast but invent numbers. Long Tail Scout does the full check in under a minute and proves every figure.

**What it does**
- 🛡 Due diligence on any Solana mint or ticker: 7–8 live tool calls (token profile, Token Info, deepest pool, 48h OHLCV, trade flow, Solana mint account, largest holders, CoinGecko listing + categories) → explainable PASS / WATCH / AVOID score against user-set rules → cited memo.
- 🔭 New-pool scout: screens new + trending Solana pools, drops obvious risks cheaply, deep-checks survivors, ranks them with reasons.
- 📈 "Why did it move?": biggest candle, volume spike, buy/sell flow, sector move vs idiosyncratic, CoinGecko trending.
- 👛 Wallet risk scan: connect Phantom → agent reads your SPL/Token-2022 holdings from Solana and flags live mint/freeze authorities and thin liquidity.
- 🤖 Autopilot: re-checks a watchlist and re-scouts on a timer, raising alerts (price move, liquidity drain, live mint authority); headless watcher posts briefs to Discord/Telegram.
- Grounding check: every number in the memo is verified against the evidence store; ungrounded numbers are flagged. Optional BYOK LLM planner (xAI Grok / OpenAI) does real function-calling over the same 13 tools.

**How CoinGecko API is used:** onchain endpoints on the solana network (trending_pools, new_pools, search/pools, tokens/{address}, tokens/{address}/info, tokens/{address}/pools, pools/{pool}/ohlcv/hour, pools/{pool}/trades) plus coins/solana/contract/{address}, coins/categories, search/trending and simple/price. Each response becomes a cited evidence item with its public source URL.

**How Solana is used:** Solana onchain market data throughout; direct Solana RPC reads of the mint account (mint/freeze authority, supply, Token-2022 extensions) and largest token accounts; Phantom wallet connection and wallet holdings scan.

**Runs with zero keys and zero paid services;** is live free on GitHub Pages (static, calls CoinGecko + Solana straight from the browser); also deploys free on Cloudflare Pages with a server-side key proxy. No API keys are committed.

---

## 2-minute demo video script (≈ 2:00, max 3:00)

| Time | On screen | Voice-over |
|---|---|---|
| 0:00–0:12 | Landing page, SOL price pill, "data: CoinGecko" | "Long-tail Solana tokens move fast and most AI tools make up numbers. Long Tail Scout is an agent that only says what the data says." |
| 0:12–0:45 | Click "Due diligence: BONK mint". Trace streams PLAN → CALL → OK E1…E7 | "I give it a mint. It plans eight steps and calls live CoinGecko onchain endpoints: token info, the deepest pool, 48 hours of candles, recent trades — then reads the mint account directly from Solana to verify the authorities itself." |
| 0:45–1:05 | Memo with verdict badge, flags, sparkline; click an [E5] chip → evidence expands | "The verdict comes from a transparent rubric I control. Every number has an evidence tag. Click it and you see the exact CoinGecko response. The grounding check confirms all numbers trace back to data." |
| 1:05–1:25 | Type "why did WIF move?" | "Ask why something moved: it finds the biggest candle, checks whether buyers or sellers drove it, compares with its CoinGecko category and the trending list." |
| 1:25–1:40 | Click "Scout new pools" | "Scout mode screens the newest Solana pools, drops thin-liquidity and no-trade launches, deep-checks the survivors and ranks them." |
| 1:40–1:52 | Connect Phantom → wallet scan; then Autopilot tab → Start | "Connect Phantom and it risk-scans your own bag. Autopilot keeps working on its own — watchlist alerts in the browser, or a headless watcher posting to Discord or Telegram." |
| 1:52–2:00 | README / repo | "Zero keys needed, zero dependencies, free on Cloudflare Pages. Data by CoinGecko. Long Tail Scout." |

## X post (build in public)
Built Long Tail Scout for the @coingecko_api × @superteam Long Tail hackathon: an autonomous Solana token agent where every number links to live CoinGecko data. DD, new-pool scout, "why did it move?", Phantom wallet scan, autopilot alerts. ⟨link⟩
