// GET /api/traders?q=ansem -> tracked traders matching a name or handle
import { searchTraders, send, query } from "./_lib.js";

export default async function handler(req, res) {
  try {
    const q = String(query(req).q || "").trim().replace(/^@/, "");
    if (q.length < 2) return send(res, 200, { traders: [] });
    send(res, 200, { traders: await searchTraders(q) }, 300);
  } catch (err) {
    console.error(err);
    send(res, 502, { error: "Couldn't reach Centaur data." });
  }
}
