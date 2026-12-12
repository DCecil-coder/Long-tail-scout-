// Zero-dependency local server: static files from ./public + /api/* proxy. Usage: node server.mjs  (PORT=8787)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { handleApi } from "./lib/proxy.mjs";

const root = new URL("./public/", import.meta.url).pathname;
if (existsSync(".env")) for (const line of readFileSync(".env", "utf8").split("\n")) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon" };
const port = Number(process.env.PORT || 8787);

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const body = req.method === "POST" ? await new Promise((ok) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => ok(b)); }) : undefined;
      const r = await handleApi(new Request(url.href, { method: req.method, headers: req.headers, body }), process.env);
      res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
    }
    let file = normalize(join(root, url.pathname === "/" ? "index.html" : url.pathname));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" }); res.end(data);
  } catch (e) { res.writeHead(e.code === "ENOENT" ? 404 : 500, { "content-type": "text/plain" }); res.end(e.code === "ENOENT" ? "Not found" : String(e)); }
}).listen(port, () => console.log("Long Tail Scout running at http://localhost:" + port));
