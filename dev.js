// Local server: serves ./public and routes /api/* to the same handlers Vercel runs.
// Usage: npm run dev   (reads CENTAUR_API_KEY from .env)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const routes = {
  "/api/match": (await import("./api/match.js")).default,
  "/api/popular": (await import("./api/popular.js")).default,
  "/api/traders": (await import("./api/traders.js")).default,
  "/api/team": (await import("./api/team.js")).default,
  "/api/signals": (await import("./api/signals.js")).default,
  "/api/prices": (await import("./api/prices.js")).default,
  "/api/replay": (await import("./api/replay.js")).default,
};
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };
const PORT = Number(process.env.PORT || 3000);

http
  .createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://x");
    if (routes[pathname]) return routes[pathname](req, res);
    const file = path.join("public", pathname === "/" ? "index.html" : path.normalize(pathname).replace(/^(\.\.[/\\])+/, ""));
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("Not found");
    }
  })
  .listen(PORT, () => console.log(`Tawam running at http://localhost:${PORT}`));
