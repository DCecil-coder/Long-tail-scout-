// Deterministic, explainable risk rubric. Every flag points at the evidence id behind it.
export const DEFAULT_RULES = { minLiquidityUsd: 25000, maxTop10Pct: 60, maxTop1Pct: 25, minAgeH: 6, minBuySellRatio: 0.5, maxFdvToLiq: 200, minGtScore: 40 };

export function scoreToken(f, rules = DEFAULT_RULES) {
  const flags = []; let score = 100;
  const add = (level, text, ev, pen = 0) => { flags.push({ level, text, ev }); score -= pen; };
  const mintAuth = f.mint?.mintAuthority ?? f.info?.mintAuthority; const freeze = f.mint?.freezeAuthority ?? f.info?.freezeAuthority;
  const authEv = f.ev?.mint || f.ev?.info;
  if (mintAuth && mintAuth !== "no") add("critical", "Mint authority is still live (" + String(mintAuth).slice(0, 8) + "…): supply can be inflated", authEv, 30);
  else if (f.mint || f.info?.mintAuthority !== undefined) add("good", "Mint authority revoked", authEv);
  if (freeze && freeze !== "no") add("critical", "Freeze authority is live: holder accounts can be frozen", authEv, 25);
  else if (f.mint || f.info?.freezeAuthority !== undefined) add("good", "Freeze authority revoked", authEv);
  if (f.mint?.extensions?.some((x) => /transferHook|permanentDelegate|transferFee/i.test(x))) add("warn", "Token-2022 extensions present: " + f.mint.extensions.join(", "), f.ev?.mint, 15);
  const liq = f.liquidityUsd;
  if (liq !== null && liq !== undefined) { if (liq < rules.minLiquidityUsd) add("critical", "Thin liquidity: $" + Math.round(liq).toLocaleString("en-US") + " (rule ≥ $" + rules.minLiquidityUsd.toLocaleString("en-US") + ")", f.ev?.liq, 20); else add("good", "Liquidity $" + Math.round(liq).toLocaleString("en-US") + " clears the floor", f.ev?.liq); }
  if (f.fdvUsd && liq) { const r = f.fdvUsd / liq; if (r > rules.maxFdvToLiq) add("warn", "FDV is " + Math.round(r) + "x liquidity: exits will slip hard", f.ev?.liq, 10); }
  const top10 = f.holders?.top10Pct ?? f.info?.top10HolderPct;
  if (top10 !== null && top10 !== undefined) { if (top10 > rules.maxTop10Pct) add("warn", "Top-10 accounts hold " + top10.toFixed(1) + "% of supply (incl. pool vaults)", f.ev?.holders || f.ev?.info, 15); else add("good", "Top-10 accounts hold " + top10.toFixed(1) + "% of supply", f.ev?.holders || f.ev?.info); }
  if (f.holders?.top1Pct > rules.maxTop1Pct) add("warn", "Largest account holds " + f.holders.top1Pct.toFixed(1) + "% of supply", f.ev?.holders, 10);
  if (f.ageH !== null && f.ageH !== undefined && f.ageH < rules.minAgeH) add("warn", "Pool is only " + f.ageH.toFixed(1) + "h old", f.ev?.pool, 10);
  if (f.flow?.buySellRatio !== null && f.flow?.buySellRatio !== undefined && f.flow.buySellRatio < rules.minBuySellRatio) add("warn", "Sell pressure: buy/sell volume ratio " + f.flow.buySellRatio.toFixed(2), f.ev?.flow, 10);
  if (f.action?.maxDrawdownPct < -50) add("warn", "48h max drawdown " + f.action.maxDrawdownPct.toFixed(1) + "%", f.ev?.action, 10);
  if (f.info?.gtScore !== null && f.info?.gtScore !== undefined && f.info.gtScore < rules.minGtScore) add("warn", "Low GeckoTerminal trust score " + f.info.gtScore.toFixed(1), f.ev?.info, 5);
  score = Math.max(0, Math.min(100, score));
  const critical = flags.some((x) => x.level === "critical");
  const verdict = critical || score < 50 ? "AVOID" : score < 75 ? "WATCH" : "PASS";
  return { score, verdict, flags };
}

/** Cheap pre-screen used by the scout before spending API calls on deep checks. */
export function prescreenPool(p, rules = DEFAULT_RULES) {
  const reasons = [];
  if ((p.liquidityUsd || 0) < rules.minLiquidityUsd) reasons.push("liquidity < $" + rules.minLiquidityUsd);
  if (p.fdvUsd && p.liquidityUsd && p.fdvUsd / p.liquidityUsd > rules.maxFdvToLiq) reasons.push("FDV/liquidity > " + rules.maxFdvToLiq);
  if ((p.buys24h || 0) + (p.sells24h || 0) < 20) reasons.push("< 20 trades");
  return { keep: reasons.length === 0, reasons };
}
