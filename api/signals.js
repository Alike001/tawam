// GET /api/signals?ids=1,2,3&hours=72 -> recent trades from these traders, ready to act on
import { send, query } from "./_lib.js";
import { signals, history, traderStats, pickTeam, TEAM_SIZE } from "./_engine.js";

export default async function handler(req, res) {
  try {
    const q = query(req);
    let ids = String(q.ids || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
    const h = await history();
    if (!ids.length) ids = pickTeam(traderStats(h.rows), TEAM_SIZE, h.to).map((s) => s.t);
    const hours = Math.min(Math.max(Number(q.hours) || 72, 1), 24 * 14);
    send(res, 200, { ids, ...(await signals(ids, hours)) }, 60);
  } catch (err) {
    console.error(err);
    send(res, err.status === 429 ? 429 : 502, { error: "Couldn't load signals. Try again." });
  }
}
