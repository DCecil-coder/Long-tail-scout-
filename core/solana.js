// Minimal Solana JSON-RPC client (no deps): mint security, holder concentration, wallet holdings.
export const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
// Keyless public endpoints tried in order (the Solana Foundation RPC rejects some browser origins; publicnode allows CORS).
export const FALLBACK_RPCS = ["https://solana-rpc.publicnode.com"];
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export function createSolana({ rpcUrl = DEFAULT_RPC, fetchImpl = (...a) => fetch(...a) } = {}) {
  let id = 0;
  const urls = rpcUrl === DEFAULT_RPC ? [DEFAULT_RPC, ...FALLBACK_RPCS] : [rpcUrl];
  const blocked = new Set(); // endpoints that answered 403 (origin not allowed): skip for the rest of the session
  async function rpc(method, params) {
    let lastErr = "no endpoint";
    for (const u of urls) {
      if (blocked.has(u + "|" + method) && urls.length > 1) continue;
      try {
        const res = await fetchImpl(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
        const j = await res.json().catch(() => ({}));
        if (res.status === 403) blocked.add(u + "|" + method);
        if (!res.ok || j.error) { lastErr = j.error?.message || String(res.status); continue; }
        return j.result;
      } catch (e) { lastErr = e.message; }
    }
    throw new Error("Solana RPC " + method + " failed: " + lastErr + " (set your own RPC URL in Settings, e.g. a free Helius key)");
  }
  async function getMint(mint) {
    const r = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    const v = r?.value; if (!v) throw new Error("Mint account not found on Solana: " + mint);
    const info = v.data?.parsed?.info || {};
    const exts = (info.extensions || []).map((e) => e.extension);
    return { program: v.owner === TOKEN_2022 ? "Token-2022" : v.owner === TOKEN_PROGRAM ? "SPL Token" : v.owner, supply: Number(info.supply) / 10 ** (info.decimals || 0), decimals: info.decimals, mintAuthority: info.mintAuthority || null, freezeAuthority: info.freezeAuthority || null, extensions: exts, slot: r.context?.slot };
  }
  async function getHolderConcentration(mint, supply) {
    const r = await rpc("getTokenLargestAccounts", [mint]);
    const accts = (r?.value || []).map((a) => Number(a.uiAmount || 0));
    const total = supply || null;
    const pct = (n) => (total ? (n / total) * 100 : null);
    const top1 = accts[0] || 0, top10 = accts.slice(0, 10).reduce((s, x) => s + x, 0);
    return { top1Pct: pct(top1), top10Pct: pct(top10), accountsSampled: accts.length, slot: r?.context?.slot };
  }
  async function getWalletTokens(owner) {
    const out = [];
    for (const programId of [TOKEN_PROGRAM, TOKEN_2022]) {
      const r = await rpc("getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }]);
      for (const a of r?.value || []) { const i = a.account.data.parsed.info; const amt = Number(i.tokenAmount.uiAmount || 0); if (amt > 0) out.push({ mint: i.mint, amount: amt }); }
    }
    const lamports = (await rpc("getBalance", [owner]))?.value || 0;
    return { sol: lamports / 1e9, tokens: out };
  }
  return { rpc, getMint, getHolderConcentration, getWalletTokens, rpcUrl };
}
