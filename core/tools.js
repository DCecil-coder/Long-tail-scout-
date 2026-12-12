// Agent tools. Every tool hits live data and registers evidence (source URL + exact values) for citations.
import { num, ageHours, stripNet } from "./util.js";

const NET = "/onchain/networks/solana";

function poolRow(p, included = []) {
  const a = p.attributes || {};
  const baseId = p.relationships?.base_token?.data?.id;
  const base = included.find((x) => x.id === baseId)?.attributes;
  return {
    pool: a.address, name: a.name, dex: stripNet(p.relationships?.dex?.data?.id) || p.relationships?.dex?.data?.id,
    baseToken: stripNet(baseId), baseSymbol: base?.symbol || (a.name || "").split(" / ")[0],
    priceUsd: num(a.base_token_price_usd), liquidityUsd: num(a.reserve_in_usd), fdvUsd: num(a.fdv_usd), mcapUsd: num(a.market_cap_usd),
    vol24hUsd: num(a.volume_usd?.h24), chg1h: num(a.price_change_percentage?.h1), chg24h: num(a.price_change_percentage?.h24),
    buys24h: a.transactions?.h24?.buys ?? null, sells24h: a.transactions?.h24?.sells ?? null,
    ageH: ageHours(a.pool_created_at), createdAt: a.pool_created_at,
  };
}

export const TOOLS = [
  { name: "trending_solana_pools", description: "Trending Solana DEX pools right now (CoinGecko onchain).", parameters: { type: "object", properties: {} },
    async run(ctx) { const path = NET + "/trending_pools", params = { include: "base_token,dex" };
      const j = await ctx.cg.get(path, params); const rows = (j.data || []).map((p) => poolRow(p, j.included));
      const ev = ctx.addEvidence("CoinGecko onchain: trending Solana pools", ctx.cg.publicUrl(path, params), rows.slice(0, 10));
      return { evidence: ev, pools: rows.slice(0, 20) }; } },
  { name: "new_solana_pools", description: "Newest Solana DEX pools (long-tail launches).", parameters: { type: "object", properties: {} },
    async run(ctx) { const path = NET + "/new_pools", params = { include: "base_token,dex" };
      const j = await ctx.cg.get(path, params); const rows = (j.data || []).map((p) => poolRow(p, j.included));
      const ev = ctx.addEvidence("CoinGecko onchain: new Solana pools", ctx.cg.publicUrl(path, params), rows.slice(0, 20));
      return { evidence: ev, pools: rows }; } },
  { name: "search_solana_pools", description: "Search Solana pools by token name, symbol or address.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    async run(ctx, { query }) { const path = "/onchain/search/pools", params = { query, network: "solana", include: "base_token,dex" };
      const j = await ctx.cg.get(path, params); const rows = (j.data || []).map((p) => poolRow(p, j.included)).sort((a, b) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0));
      const ev = ctx.addEvidence("CoinGecko onchain: pool search '" + query + "'", ctx.cg.publicUrl(path, params), rows.slice(0, 8));
      return { evidence: ev, pools: rows.slice(0, 10) }; } },
  { name: "token_profile", description: "Onchain token profile: price, FDV, market cap, 24h volume, total liquidity, plus Token Info (GT score, holders, mint/freeze authority) when available.", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
    async run(ctx, { address }) {
      const path = NET + "/tokens/" + address; const j = await ctx.cg.get(path, {}); const a = j.data?.attributes || {};
      const out = { address, name: a.name, symbol: a.symbol, priceUsd: num(a.price_usd), fdvUsd: num(a.fdv_usd), mcapUsd: num(a.market_cap_usd), vol24hUsd: num(a.volume_usd?.h24), liquidityUsd: num(a.total_reserve_in_usd), coingeckoId: a.coingecko_coin_id || null };
      const evidence = [ctx.addEvidence("CoinGecko onchain: token " + (a.symbol || address), ctx.cg.publicUrl(path, {}), out)];
      try {
        const ip = path + "/info"; const ij = await ctx.cg.get(ip, {}); const ia = ij.data?.attributes || {};
        const info = { gtScore: num(ia.gt_score), holders: ia.holders?.count ?? null, top10HolderPct: num(ia.holders?.distribution_percentage?.top_10), mintAuthority: ia.mint_authority ?? null, freezeAuthority: ia.freeze_authority ?? null, categories: ia.categories || [], websites: ia.websites || [], twitter: ia.twitter_handle || null };
        Object.assign(out, { info }); evidence.push(ctx.addEvidence("CoinGecko onchain: Token Info " + (a.symbol || ""), ctx.cg.publicUrl(ip, {}), info));
      } catch (e) { out.infoError = e.message; }
      return { evidence, token: out };
    } },
  { name: "token_pools", description: "Top liquidity pools for a Solana token.", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
    async run(ctx, { address }) { const path = NET + "/tokens/" + address + "/pools", params = { include: "base_token,dex" };
      const j = await ctx.cg.get(path, params); const rows = (j.data || []).map((p) => poolRow(p, j.included)).sort((a, b) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0));
      const ev = ctx.addEvidence("CoinGecko onchain: pools for token", ctx.cg.publicUrl(path, params), rows.slice(0, 5));
      return { evidence: ev, pools: rows.slice(0, 10) }; } },
  { name: "pool_price_action", description: "Hourly OHLCV (48h) for a pool: change, drawdown, volume spike.", parameters: { type: "object", properties: { pool: { type: "string" } }, required: ["pool"] },
    async run(ctx, { pool }) { const path = NET + "/pools/" + pool + "/ohlcv/hour", params = { aggregate: 1, limit: 48 };
      const j = await ctx.cg.get(path, params); const list = (j.data?.attributes?.ohlcv_list || []).slice().sort((a, b) => a[0] - b[0]);
      if (!list.length) return { error: "no candles" };
      const closes = list.map((c) => c[4]), vols = list.map((c) => c[5]);
      const first = closes[0], lastC = closes[closes.length - 1];
      let peak = closes[0], mdd = 0; for (const c of closes) { peak = Math.max(peak, c); mdd = Math.min(mdd, (c - peak) / peak); }
      const recent = vols.slice(-6).reduce((s, v) => s + v, 0) / Math.min(6, vols.length), base = vols.slice(0, -6).reduce((s, v) => s + v, 0) / Math.max(1, vols.length - 6);
      let bigIdx = 1, big = 0; for (let i = 1; i < closes.length; i++) { const ch = (closes[i] - closes[i - 1]) / closes[i - 1]; if (Math.abs(ch) > Math.abs(big)) { big = ch; bigIdx = i; } }
      const out = { candles: list.length, changePct: ((lastC - first) / first) * 100, maxDrawdownPct: mdd * 100, volumeSpikeX: base > 0 ? recent / base : null, biggestHourMovePct: big * 100, biggestHourAt: new Date(list[bigIdx][0] * 1000).toISOString(), closes: closes.slice(-48) };
      const { closes: _c, ...shown } = out;
      const ev = ctx.addEvidence("CoinGecko onchain: hourly OHLCV", ctx.cg.publicUrl(path, params), shown);
      return { evidence: ev, action: out }; } },
  { name: "pool_trade_flow", description: "Recent trades in a pool: buy/sell pressure, unique traders, largest trade.", parameters: { type: "object", properties: { pool: { type: "string" } }, required: ["pool"] },
    async run(ctx, { pool }) { const path = NET + "/pools/" + pool + "/trades"; const j = await ctx.cg.get(path, {});
      const t = (j.data || []).map((x) => x.attributes); let bv = 0, sv = 0, b = 0, s = 0, maxT = 0; const traders = new Set();
      for (const x of t) { const v = num(x.volume_in_usd) || 0; traders.add(x.tx_from_address); maxT = Math.max(maxT, v); if (x.kind === "buy") { b++; bv += v; } else { s++; sv += v; } }
      const out = { trades: t.length, buys: b, sells: s, buyVolUsd: bv, sellVolUsd: sv, buySellRatio: sv > 0 ? bv / sv : null, uniqueTraders: traders.size, largestTradeUsd: maxT };
      const ev = ctx.addEvidence("CoinGecko onchain: recent trades", ctx.cg.publicUrl(path, {}), out); return { evidence: ev, flow: out }; } },
  { name: "solana_mint_security", description: "Read the SPL mint directly from Solana: mint authority, freeze authority, supply, Token-2022 extensions.", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
    async run(ctx, { address }) {
      try { const m = await ctx.sol.getMint(address); const ev = ctx.addEvidence("Solana RPC getAccountInfo (mint)", "solana:" + address + " @slot " + m.slot, m); return { evidence: ev, mint: m }; }
      catch (e) { // RPC unreachable (e.g. browser-origin blocked): fall back to CoinGecko onchain Token Info, clearly labelled
        const ip = NET + "/tokens/" + address + "/info"; const ij = await ctx.cg.get(ip, {}); const ia = ij.data?.attributes || {};
        if (ia.mint_authority === undefined && ia.freeze_authority === undefined) throw e;
        const live = (v) => (v && v !== "no" ? v : null);
        const m = { program: "n/a (via CoinGecko Token Info)", supply: null, decimals: ia.decimals ?? null, mintAuthority: live(ia.mint_authority), freezeAuthority: live(ia.freeze_authority), extensions: [], source: "coingecko-token-info" };
        const ev = ctx.addEvidence("CoinGecko onchain Token Info: mint/freeze authority (Solana RPC unavailable)", ctx.cg.publicUrl(ip, {}), m); return { evidence: ev, mint: m }; } } },
  { name: "solana_holder_concentration", description: "Largest token accounts from Solana RPC: top-1 / top-10 share of supply (includes pool vaults).", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
    async run(ctx, { address, supply }) {
      try { let sup = supply; if (!sup) sup = (await ctx.sol.getMint(address)).supply;
        const h = await ctx.sol.getHolderConcentration(address, sup); const ev = ctx.addEvidence("Solana RPC getTokenLargestAccounts", "solana:" + address + " @slot " + h.slot, h); return { evidence: ev, holders: h }; }
      catch (e) { // RPC unreachable: use CoinGecko onchain Token Info holder distribution instead
        const ip = NET + "/tokens/" + address + "/info"; const ij = await ctx.cg.get(ip, {}); const ia = ij.data?.attributes || {};
        const top10 = num(ia.holders?.distribution_percentage?.top_10); if (top10 === null || top10 === undefined) throw e;
        const h = { top1Pct: null, top10Pct: top10, holderCount: ia.holders?.count ?? null, accountsSampled: null, source: "coingecko-token-info" };
        const ev = ctx.addEvidence("CoinGecko onchain Token Info: holder distribution (Solana RPC unavailable)", ctx.cg.publicUrl(ip, {}), h); return { evidence: ev, holders: h }; } } },
  { name: "coin_market_context", description: "CoinGecko coin data for a Solana contract: rank, categories, 7d/30d change, ATH distance.", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"] },
    async run(ctx, { address }) { const path = "/coins/solana/contract/" + address; let j;
      try { j = await ctx.cg.get(path, {}); } catch (e) { if (e.status === 404) return { listed: false, note: "Not listed on CoinGecko aggregated markets (pure long-tail DEX token)." }; throw e; }
      const md = j.market_data || {};
      const out = { id: j.id, name: j.name, rank: j.market_cap_rank ?? null, categories: (j.categories || []).slice(0, 6), chg24hPct: num(md.price_change_percentage_24h), chg7dPct: num(md.price_change_percentage_7d), chg30dPct: num(md.price_change_percentage_30d), athChangePct: num(md.ath_change_percentage?.usd), totalVolumeUsd: num(md.total_volume?.usd), sentimentUpPct: num(j.sentiment_votes_up_percentage) };
      const ev = ctx.addEvidence("CoinGecko: coin by Solana contract", ctx.cg.publicUrl(path, {}), out); return { evidence: ev, listed: true, coin: out }; } },
  { name: "category_momentum", description: "CoinGecko category leaderboard: 24h market-cap change and volume, optionally filtered by names.", parameters: { type: "object", properties: { names: { type: "array", items: { type: "string" } } } },
    async run(ctx, { names = [] } = {}) { const path = "/coins/categories"; const j = await ctx.cg.get(path, {});
      const rows = j.map((c) => ({ name: c.name, mcapChange24hPct: num(c.market_cap_change_24h), mcapUsd: num(c.market_cap), vol24hUsd: num(c.volume_24h) }));
      const low = names.map((n) => n.toLowerCase()); const picked = low.length ? rows.filter((r) => low.includes(r.name.toLowerCase())) : [];
      const sol = rows.filter((r) => /solana/i.test(r.name)).slice(0, 5);
      const out = { matched: picked, solanaCategories: sol };
      const ev = ctx.addEvidence("CoinGecko: categories", ctx.cg.publicUrl(path, {}), out); return { evidence: ev, ...out }; } },
  { name: "market_trending", description: "CoinGecko trending searches (coins + categories) in the last 24h.", parameters: { type: "object", properties: {} },
    async run(ctx) { const path = "/search/trending"; const j = await ctx.cg.get(path, {});
      const out = { coins: (j.coins || []).slice(0, 10).map((c) => ({ id: c.item.id, symbol: c.item.symbol, rank: c.item.market_cap_rank, chg24hPct: num(c.item.data?.price_change_percentage_24h?.usd) })), categories: (j.categories || []).slice(0, 5).map((c) => c.name) };
      const ev = ctx.addEvidence("CoinGecko: trending search", ctx.cg.publicUrl(path, {}), out); return { evidence: ev, ...out }; } },
  { name: "sol_price", description: "SOL spot price in USD with 24h change.", parameters: { type: "object", properties: {} },
    async run(ctx) { const path = "/simple/price", params = { ids: "solana", vs_currencies: "usd", include_24hr_change: "true" }; const j = await ctx.cg.get(path, params);
      const out = { solUsd: num(j.solana?.usd), sol24hPct: num(j.solana?.usd_24h_change) }; const ev = ctx.addEvidence("CoinGecko: SOL price", ctx.cg.publicUrl(path, params), out); return { evidence: ev, ...out }; } },
  { name: "wallet_holdings", description: "SPL + Token-2022 balances of a Solana wallet (via Solana RPC).", parameters: { type: "object", properties: { owner: { type: "string" } }, required: ["owner"] },
    async run(ctx, { owner }) { const w = await ctx.sol.getWalletTokens(owner); const ev = ctx.addEvidence("Solana RPC getTokenAccountsByOwner", "solana:" + owner, { sol: w.sol, tokenCount: w.tokens.length }); return { evidence: ev, ...w }; } },
];
export const TOOL_MAP = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
