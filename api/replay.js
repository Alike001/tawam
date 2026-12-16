// GET /api/replay?ids=1,2&dir=both&first=0&sl=8&tp=0&size=2&days=60
// What a bot with these rules would have done on this team's real calls (Time machine).
import { send, query, assetsById } from "./_lib.js";
import { history, traderStats, pickTeam, replay, people, TEAM_SIZE } from "./_engine.js";

const num = (v, d, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

export default async function handler(req, res) {
  try {
    const q = query(req);
    const h = await history();
    let ids = String(q.ids || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
    if (!ids.length) ids = pickTeam(traderStats(h.rows), TEAM_SIZE, h.to).map((s) => s.t);
    const rules = {
      dir: ["long", "short"].includes(q.dir) ? q.dir : "both",
      firstOnly: q.first === "1" || q.first === "true",
      sl: num(q.sl, 8, 0, 90),
      tp: num(q.tp, 0, 0, 500),
      sizePct: num(q.size, 2, 0.1, 100),
    };
    const r = replay(h.rows, ids, rules, num(q.days, 60, 7, 83));
    const pick = [...r.best, ...r.worstTrades];
    const [assets, who] = await Promise.all([assetsById(pick.map((x) => x.a)), people(pick.map((x) => x.t))]);
    const named = (x) => ({ ...x, at: new Date(x.at).toISOString(), symbol: assets.get(x.a)?.symbol || `#${x.a}`, trader: who.get(x.t)?.name || `Trader ${x.t}` });
    send(res, 200, { ids, rules, ...r, from: new Date(r.from).toISOString(), to: new Date(r.to).toISOString(), best: r.best.map(named), worstTrades: r.worstTrades.map(named) }, 300);
  } catch (err) {
    console.error(err);
    send(res, 502, { error: "Couldn't run the time machine. Try again." });
  }
}
