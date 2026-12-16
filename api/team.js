// GET /api/team            -> today's superteam, the leaderboard all-stars, and the out-of-sample race
// GET /api/team?ids=1,2,3  -> the same numbers for a team you picked yourself
import { send, query, assetsById } from "./_lib.js";
import { history, traderStats, pickTeam, pickStars, race, score, people, card, sameBets, MIN_SCORED, TEAM_SIZE } from "./_engine.js";

export default async function handler(req, res) {
  try {
    const q = query(req);
    const h = await history();
    const st = traderStats(h.rows);
    const custom = String(q.ids || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 12);
    const team = custom.length ? custom.map((id) => st.get(id)).filter(Boolean) : pickTeam(st, TEAM_SIZE, h.to);
    const stars = pickStars(st, TEAM_SIZE, h.to);
    const bench = [...st.values()].filter((s) => s.n >= MIN_SCORED && !team.includes(s)).sort((a, b) => b.fairWin + 0.1 * b.first - (a.fairWin + 0.1 * a.first)).slice(0, 24);
    const r = race(h);
    const all = [...team, ...stars, ...bench];
    const ids = [...new Set([...all.map((s) => s.t), ...r.team.ids, ...r.stars.ids])];
    const [who, assets] = await Promise.all([people(ids), assetsById([...new Set(all.flatMap((s) => s.topAssets))])]);
    const c = (s) => card(s, who.get(s.t), assets);
    const name = (id) => who.get(id)?.name || `Trader ${id}`;
    send(res, 200, {
      asOf: new Date(h.at).toISOString(),
      window: { from: new Date(h.from).toISOString(), to: new Date(h.to).toISOString() },
      positions: h.rows.length,
      traders: st.size,
      judged: [...st.values()].filter((s) => s.n >= MIN_SCORED).length,
      rules: { teamSize: TEAM_SIZE, minScored: MIN_SCORED, horizon: "7D" },
      custom: custom.length > 0,
      team: team.map(c),
      stars: stars.map(c),
      bench: bench.map(c),
      sameBets: sameBets(team).map((p) => ({ ...p, aName: name(p.a), bName: name(p.b) })),
      past90: { team: score(team.map((s) => s.t), h.rows), stars: score(stars.map((s) => s.t), h.rows), everyone: score("all", h.rows) },
      race: {
        ...r,
        team: { ...r.team, names: r.team.ids.map(name) },
        stars: { ...r.stars, names: r.stars.ids.map(name) },
        pickedOn: { from: new Date(r.pickedOn.from).toISOString(), to: new Date(r.pickedOn.to).toISOString() },
        scoredOn: { from: new Date(r.scoredOn.from).toISOString(), to: new Date(r.scoredOn.to).toISOString() },
      },
    }, custom.length ? 300 : 900);
  } catch (err) {
    console.error(err);
    send(res, err.status === 429 ? 429 : 502, { error: err.status === 429 ? "Centaur is busy. Try again in a minute." : "Couldn't reach Centaur data. Try again." });
  }
}
