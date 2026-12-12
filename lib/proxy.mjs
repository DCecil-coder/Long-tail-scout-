// One Web-standard (Request -> Response) API handler shared by the local Node server and Cloudflare Pages Functions.
// Keys live ONLY in server env (CG_PRO_API_KEY / CG_DEMO_API_KEY / XAI_API_KEY / SOLANA_RPC_URL). Never shipped to the browser.
import { resolveUpstream } from "../public/core/coingecko.js";

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

export async function handleApi(request, env = {}) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p === "/api/health") return json({ proxy: true, cgTier: env.CG_PRO_API_KEY ? "pro" : env.CG_DEMO_API_KEY ? "demo" : "keyless", llm: !!env.XAI_API_KEY, rpc: !!env.SOLANA_RPC_URL });
  if (p.startsWith("/api/cg/")) {
    if (request.method !== "GET") return json({ error: "GET only" }, 405);
    const path = "/" + p.slice("/api/cg/".length);
    if (!/^\/(onchain|coins|search|simple|global)\b/.test(path)) return json({ error: "path not allowed" }, 403);
    const params = Object.fromEntries(url.searchParams);
    const { url: up } = resolveUpstream(path, params, { proKey: env.CG_PRO_API_KEY, demoKey: env.CG_DEMO_API_KEY });
    const r = await fetch(up, { headers: { accept: "application/json" } });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": r.ok ? "public, max-age=30" : "no-store" } });
  }
  if (p === "/api/rpc") {
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    const body = await request.text();
    const allowed = ["getAccountInfo", "getTokenLargestAccounts", "getTokenAccountsByOwner", "getBalance"];
    let m; try { m = JSON.parse(body).method; } catch { return json({ error: "bad json" }, 400); }
    if (!allowed.includes(m)) return json({ error: "method not allowed" }, 403);
    const r = await fetch(env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", { method: "POST", headers: { "content-type": "application/json" }, body });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  }
  if (p === "/api/llm") {
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    const userKey = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const key = userKey || env.XAI_API_KEY; if (!key) return json({ error: "No LLM key: add one in Settings (BYOK) or set XAI_API_KEY" }, 400);
    const endpoint = request.headers.get("x-llm-endpoint") || env.LLM_ENDPOINT || "https://api.x.ai/v1/chat/completions";
    if (!/^https:\/\/(api\.x\.ai|api\.openai\.com|openrouter\.ai)\//.test(endpoint)) return json({ error: "endpoint not allowed" }, 403);
    const r = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + key }, body: await request.text() });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  }
  return json({ error: "not found" }, 404);
}
