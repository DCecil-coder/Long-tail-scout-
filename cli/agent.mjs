#!/usr/bin/env node
// Headless agent. Examples:
//   node cli/agent.mjs "dd DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"
//   node cli/agent.mjs "scout new pools"
//   node cli/agent.mjs --watch 15 "scout new pools"     (autonomous: re-runs every 15 min, posts to DISCORD_WEBHOOK_URL / Telegram if set)
import { existsSync, readFileSync } from "node:fs";
import { createCoinGecko } from "../public/core/coingecko.js";
import { createSolana } from "../public/core/solana.js";
import { runAgent, createLLM } from "../public/core/agent.js";
if (existsSync(".env")) for (const l of readFileSync(".env", "utf8").split("\n")) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const E = process.env, args = process.argv.slice(2);
let every = 0; if (args[0] === "--watch") { every = Number(args[1]) || 15; args.splice(0, 2); }
const goal = args.join(" ") || "scout new pools";
const cg = createCoinGecko({ proKey: E.CG_PRO_API_KEY, demoKey: E.CG_DEMO_API_KEY });
const sol = createSolana({ rpcUrl: E.SOLANA_RPC_URL || undefined });
const llm = E.XAI_API_KEY && E.USE_LLM === "1" ? createLLM({ endpoint: E.LLM_ENDPOINT || "https://api.x.ai/v1/chat/completions", apiKey: E.XAI_API_KEY, model: E.LLM_MODEL || "grok-4-fast" }) : null;

async function once() {
  console.log("\n▶ " + goal + "  (CoinGecko " + cg.mode + ")");
  const out = await runAgent({ goal, cg, sol, llm, onEvent: (e) => {
    if (e.type === "plan") console.log("  plan  " + e.text);
    if (e.type === "tool_call") console.log("  →     " + e.tool + " " + JSON.stringify(e.args) + "  // " + e.why);
    if (e.type === "tool_result") console.log("  ✓ " + e.evidence + "  " + e.summary + " (" + e.ms + "ms)");
    if (e.type === "tool_error") console.log("  ✗     " + e.tool + ": " + e.error);
    if (e.type === "thought") console.log("  think " + e.text);
  } });
  console.log("\n" + out.memo.replace(/\*\*/g, ""));
  console.log("\nEvidence:"); for (const e of out.evidence) console.log("  [" + e.id + "] " + e.label + " — " + e.url);
  console.log("Grounding: " + out.grounding.grounded + "/" + out.grounding.checked + " numbers traced to evidence" + (out.grounding.ungrounded.length ? "; ungrounded: " + out.grounding.ungrounded.join(", ") : "") + ". API calls: " + out.calls + ". Data: CoinGecko.");
  const text = out.memo.replace(/\*\*/g, "") + "\n(Data: CoinGecko API)";
  if (E.DISCORD_WEBHOOK_URL) await fetch(E.DISCORD_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: text.slice(0, 1900) }) });
  if (E.TELEGRAM_BOT_TOKEN && E.TELEGRAM_CHAT_ID) await fetch("https://api.telegram.org/bot" + E.TELEGRAM_BOT_TOKEN + "/sendMessage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: E.TELEGRAM_CHAT_ID, text: text.slice(0, 4000) }) });
  return out;
}
await once();
if (every) setInterval(() => once().catch((e) => console.error(e.message)), every * 60_000);
