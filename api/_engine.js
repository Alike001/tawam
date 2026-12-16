// Tawam engine: picks a team of traders the way Centaur's own research says works
// (win rate + independent bets + first calls), and proves it out of sample.
import { api, cached, assetsById, tradersById, person, proofForPositions, allOpenPositions, openForAssets, round } from "./_lib.js";

const DAY = 864e5;
const HISTORY_TTL = 20 * 60 * 1000;
export const TEAM_SIZE = 8;
export const MIN_SCORED = 8; // scored trades a trader needs before we judge them
const MAX_OVERLAP = 0.25; // two traders sharing more than this share of bets count as one bet
const COPY_WINDOW = DAY; // a trade is a copy if another trader made the same call in the 24h before

// Every position opened in the last 90 days, with its 1D/7D/30D fixed returns.
// Pulled as 8 time slices in parallel: about 6,000 rows in ~3 seconds.
export function history() {
  return cached("history", HISTORY_TTL, async () => {
    const now = Date.now();
    const slice = async (gte, lt) => {
      const rows = [];
      let cursor;
      for (let i = 0; i < 30; i++) {
        const res = await fetch("https://api.centaur.io/v2/positions/query", {
          method: "POST",
          headers: { "x-api-key": process.env.CENTAUR_API_KEY, "content-type": "application/json" },
          body: JSON.stringify({
            positions: { state: "any", openedAt: { gte, lt } },
            result: { kind: "page", limit: 200, ...(cursor ? { cursor } : {}) },
            fixedWindows: ["1D", "7D", "30D"],
          }),
        });
        if (!res.ok) {
          const e = new Error(`Centaur positions/query: HTTP ${res.status}`);
          e.status = res.status;
          throw e;
        }
        const d = (await res.json()).data;
        rows.push(...d.rows);
        cursor = d.context.completeness.nextCursor;
        if (!cursor) break;
      }
      return rows;
    };
    const parts = [];
    for (let i = 0; i < 8; i++) parts.push(slice(new Date(now - (i + 1) * 12 * DAY).toISOString(), new Date(now - i * 12 * DAY).toISOString()));
    const raw = (await Promise.all(parts)).flat();
    const rows = raw
      .map((r) => {
        const f = {};
        for (const x of r.fixedReturns || []) f[x.window] = x.status === "ready" ? x.returnPercentage : null;
        return {
          id: r.positionId, t: r.traderId, a: r.assetId, d: r.direction, at: Date.parse(r.openedAt),
          closedAt: r.closedAt ? Date.parse(r.closedAt) : null, price: r.openPrice, quote: r.quoteSymbol,
          r1: f["1D"], r7: f["7D"], r30: f["30D"],
        };
      })
      .sort((x, y) => x.at - y.at);
    // First caller vs copy: was the same asset + direction opened by another trader in the 24h before?
    const recent = new Map();
    for (const r of rows) {
      const k = `${r.a}:${r.d}`;
      const prev = (recent.get(k) || []).filter((p) => r.at - p.at < COPY_WINDOW);
      const leader = prev.find((p) => p.t !== r.t);
      r.first = !leader;
      if (leader) r.copyOf = { t: leader.t, at: leader.at };
      prev.push(r);
      recent.set(k, prev);
    }
    return { rows, from: rows[0]?.at, to: rows.at(-1)?.at, at: now };
  });
}

// Per-trader record from trades scored 7 days after entry.
export function traderStats(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.t)) by.set(r.t, []);
    by.get(r.t).push(r);
  }
  const out = new Map();
  for (const [t, list] of by) {
    const scored = list.filter((r) => r.r7 != null);
    const n = scored.length;
    const wins = scored.filter((r) => r.r7 > 0).length;
    const assets = new Map();
    for (const r of list) assets.set(r.a, (assets.get(r.a) || 0) + 1);
    out.set(t, {
      t, n, trades: list.length, wins,
      win: n ? wins / n : 0,
      // win rate pulled toward 50% when the sample is small, so 3 lucky wins don't top the list
      fairWin: (wins + 5) / (n + 10),
      avg: n ? scored.reduce((s, r) => s + r.r7, 0) / n : 0,
      first: list.filter((r) => r.first).length / list.length,
      bets: new Set(list.map((r) => `${r.a}:${r.d}`)),
      topAssets: [...assets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([a]) => a),
      last: list.at(-1).at,
    });
  }
  return out;
}

export const overlap = (a, b) => {
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i || 1);
};

// Superteam: best fair win rate, a bonus for calling first, and no two members making the same bets.
// Only traders still active (a trade in the last 14 days of the data): quiet accounts send no signals.
export const ACTIVE_DAYS = 14;
const active = (s, asOf) => !asOf || s.last >= asOf - ACTIVE_DAYS * DAY;
export function pickTeam(stats, k = TEAM_SIZE, asOf = 0) {
  const el = [...stats.values()].filter((s) => s.n >= MIN_SCORED && active(s, asOf)).sort((a, b) => b.fairWin + 0.1 * b.first - (a.fairWin + 0.1 * a.first));
  const team = [];
  for (const s of el) {
    if (team.every((p) => overlap(p.bets, s.bets) < MAX_OVERLAP)) team.push(s);
    if (team.length === k) break;
  }
  return team;
}

// All-stars: what a leaderboard shows you, the best average return.
export function pickStars(stats, k = TEAM_SIZE, asOf = 0) {
  return [...stats.values()].filter((s) => s.n >= MIN_SCORED && active(s, asOf)).sort((a, b) => b.avg - a.avg).slice(0, k);
}

// $100 into every trade, held 7 days.
export function score(ids, rows, filter = () => true) {
  const set = new Set(ids);
  const s = rows.filter((r) => (ids === "all" || set.has(r.t)) && r.r7 != null && filter(r));
  const n = s.length;
  if (!n) return { trades: 0, winRate: null, avgReturn: null, weeksUp: null, weeks: 0, pnl: 0, drawdown: 0, curve: [] };
  const weeks = new Map();
  let pnl = 0, peak = 0, dd = 0;
  const daily = new Map();
  for (const r of s) {
    const w = Math.floor(r.at / (7 * DAY));
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w).push(r.r7);
    pnl += r.r7; // $100 * r7%
    peak = Math.max(peak, pnl);
    dd = Math.min(dd, pnl - peak);
    daily.set(Math.floor(r.at / DAY) * DAY, pnl);
  }
  const wk = [...weeks.values()].map((v) => v.reduce((a, b) => a + b, 0) / v.length);
  return {
    trades: n,
    winRate: round((s.filter((r) => r.r7 > 0).length / n) * 100),
    avgReturn: round(s.reduce((a, r) => a + r.r7, 0) / n),
    weeksUp: Math.round((wk.filter((x) => x > 0).length / wk.length) * 100),
    weeks: wk.length,
    pnl: Math.round(pnl),
    drawdown: Math.round(dd),
    curve: [...daily.entries()].map(([t, v]) => [t, Math.round(v)]),
  };
}

// Start with $1,000. Each week, split it evenly across that group's new trades, hold 7 days.
// Weeks with no trades sit in cash. Same budget for every group, so groups of any size compare fairly.
export function equity(ids, rows, from, to, filter = () => true) {
  const set = new Set(ids);
  const s = rows.filter((r) => (ids === "all" || set.has(r.t)) && r.r7 != null && filter(r) && r.at >= from && r.at < to);
  const pts = [[from, 1000]];
  let v = 1000, peak = 1000, dd = 0, up = 0, weeks = 0;
  for (let w = from; w < to; w += 7 * DAY) {
    const wk = s.filter((r) => r.at >= w && r.at < w + 7 * DAY);
    if (wk.length) {
      const m = wk.reduce((a, r) => a + r.r7, 0) / wk.length;
      v *= 1 + m / 100;
      weeks++;
      if (m > 0) up++;
    }
    peak = Math.max(peak, v);
    dd = Math.min(dd, (v - peak) / peak);
    pts.push([Math.min(w + 7 * DAY, to), Math.round(v)]);
  }
  return { end: Math.round(v), change: Math.round((v / 1000 - 1) * 1000) / 10, worstDrop: Math.round(dd * 1000) / 10, weeksUp: up, weeks, points: pts };
}

// Out-of-sample race: choose both teams on the first half, score them only on the second half.
export function race(h) {
  const end = h.to - 7 * DAY; // a trade needs 7 days before it can be scored
  const cut = h.from + (end - h.from) / 2;
  const sel = h.rows.filter((r) => r.at + 7 * DAY < cut);
  const ev = h.rows.filter((r) => r.at >= cut && r.at < end);
  const st = traderStats(sel);
  const team = pickTeam(st, TEAM_SIZE, cut), stars = pickStars(st, TEAM_SIZE, cut);
  return {
    pickedOn: { from: h.from, to: cut },
    scoredOn: { from: cut, to: end },
    team: { ids: team.map((s) => s.t), ...score(team.map((s) => s.t), ev), equity: equity(team.map((s) => s.t), ev, cut, end) },
    stars: { ids: stars.map((s) => s.t), ...score(stars.map((s) => s.t), ev), equity: equity(stars.map((s) => s.t), ev, cut, end) },
    everyone: { ...score("all", ev), equity: equity("all", ev, cut, end) },
    firstCalls: score("all", ev, (r) => r.first),
    copies: score("all", ev, (r) => !r.first),
    robust: robust(h, end),
  };
}

// The same race with seven different pick/score split points, so one lucky split can't carry the result.
export function robust(h, end) {
  const tests = [0.4, 0.45, 0.48, 0.5, 0.52, 0.55, 0.6].map((frac) => {
    const cut = h.from + (end - h.from) * frac;
    const st = traderStats(h.rows.filter((r) => r.at + 7 * DAY < cut));
    const ev = h.rows.filter((r) => r.at >= cut && r.at < end);
    const team = pickTeam(st, TEAM_SIZE, cut).map((s) => s.t), stars = pickStars(st, TEAM_SIZE, cut).map((s) => s.t);
    const g = (ids) => ({ end: equity(ids, ev, cut, end).end, winRate: score(ids, ev).winRate });
    return { split: Math.round(frac * 100), pickedTo: cut, team: g(team), stars: g(stars), everyone: g("all") };
  });
  const n = (f) => tests.filter(f).length;
  return {
    tests,
    beatStars: n((t) => t.team.end > t.stars.end),
    beatEveryone: n((t) => t.team.end > t.everyone.end),
    wonMoreOften: n((t) => t.team.winRate > t.stars.winRate && t.team.winRate > t.everyone.winRate),
    inProfit: n((t) => t.team.end > 1000),
  };
}

export async function people(ids) {
  try {
    const m = await tradersById(ids);
    return new Map([...m].map(([id, t]) => [id, person(t)]));
  } catch {
    return new Map();
  }
}

export function card(s, who, assets) {
  return {
    ...(who || { id: s.t, name: `Trader ${s.t}` }),
    id: s.t,
    scored: s.n,
    trades: s.trades,
    winRate: round(s.win * 100),
    avgReturn: round(s.avg),
    firstRate: Math.round(s.first * 100),
    assets: s.topAssets.map((a) => assets.get(a)?.symbol).filter(Boolean),
    lastTradeAt: new Date(s.last).toISOString(),
  };
}

// Pairs inside a team that are really the same bet.
export function sameBets(team) {
  const out = [];
  for (let i = 0; i < team.length; i++)
    for (let j = i + 1; j < team.length; j++) {
      const o = overlap(team[i].bets, team[j].bets);
      if (o >= MAX_OVERLAP) out.push({ a: team[i].t, b: team[j].t, overlap: Math.round(o * 100) });
    }
  return out;
}

// Hyperliquid markets, so every signal can say where it trades.
export function hlMarkets() {
  return cached("hl", 60 * 60 * 1000, async () => {
    const post = (body) =>
      fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const [core, xyz] = await Promise.all([post({ type: "meta" }), post({ type: "meta", dex: "xyz" }).catch(() => ({ universe: [] }))]);
    const m = new Map();
    for (const u of xyz.universe || []) if (!u.isDelisted) m.set(u.name.replace(/^xyz:/, ""), u.name);
    for (const u of core.universe || []) if (!u.isDelisted) m.set(u.name, u.name);
    return m;
  }).catch(() => new Map());
}

// Map symbol -> Hyperliquid coin. Some coins trade as 1000x units there (kPEPE).
export function hlCoin(markets, symbol) {
  if (!symbol) return null;
  const s = symbol.toUpperCase();
  return markets.get(s) || markets.get(`k${s}`) || null;
}

// Live signals from a team: positions they opened recently, with everything needed to decide.
export async function signals(ids, hours = 72) {
  const marketsP = hlMarkets();
  const h = await history();
  const since = Date.now() - hours * DAY / 24;
  const set = new Set(ids);
  const recent = h.rows.filter((r) => set.has(r.t) && r.at >= since).sort((a, b) => b.at - a.at).slice(0, 60);
  const [open, markets] = await Promise.all([openForAssets(recent.map((r) => r.a)), marketsP]);
  const openById = new Map(open.rows.map((p) => [p.id, p]));
  // latest Centaur price per asset, used for P&L
  const priceByAsset = new Map();
  for (const p of open.rows) {
    const prev = priceByAsset.get(p.assetId);
    if (p.currentPrice != null && (!prev || p.openAt > prev.openAt)) priceByAsset.set(p.assetId, p);
  }
  // stress test: proven traders currently on the other side
  const st = traderStats(h.rows);
  const proven = (t) => {
    const s = st.get(t);
    return s && s.n >= MIN_SCORED && s.win >= 0.55;
  };
  const sides = new Map();
  for (const p of open.rows) {
    const k = p.assetId;
    if (!sides.has(k)) sides.set(k, { long: new Set(), short: new Set(), provenLong: new Set(), provenShort: new Set() });
    const g = sides.get(k);
    g[p.direction].add(p.traderId);
    if (proven(p.traderId)) g[p.direction === "long" ? "provenLong" : "provenShort"].add(p.traderId);
  }
  const traderIds = [...new Set([...recent.map((r) => r.t), ...recent.filter((r) => r.copyOf).map((r) => r.copyOf.t)])];
  const [assets, who, proof] = await Promise.all([
    assetsById(recent.map((r) => r.a)),
    people(traderIds),
    proofForPositions(recent.map((r) => r.id)).catch(() => new Map()),
  ]);
  return {
    asOf: new Date(open.at).toISOString(),
    hours,
    signals: recent.map((r) => {
      const a = assets.get(r.a);
      const live = openById.get(r.id);
      const g = sides.get(r.a);
      const other = r.d === "long" ? "short" : "long";
      const s = st.get(r.t);
      return {
        id: r.id,
        trader: who.get(r.t) || { id: r.t, name: `Trader ${r.t}` },
        record: s ? { scored: s.n, winRate: round(s.win * 100), firstRate: Math.round(s.first * 100) } : null,
        asset: a ? { id: a.id, symbol: a.symbol, name: a.name, logo: a.logoUrl, class: a.resolvedAssetClass || a.assetClass } : { id: r.a, symbol: `#${r.a}` },
        direction: r.d,
        openedAt: new Date(r.at).toISOString(),
        entry: r.price,
        quote: r.quote,
        open: !!live,
        closedAt: r.closedAt ? new Date(r.closedAt).toISOString() : null,
        price: live?.currentPrice ?? priceByAsset.get(r.a)?.currentPrice ?? null,
        returnPct: live ? round(live.currentReturnPercentage) : null,
        first: r.first,
        copyOf: r.copyOf ? { trader: who.get(r.copyOf.t) || { id: r.copyOf.t }, at: new Date(r.copyOf.at).toISOString() } : null,
        crowd: g ? { with: g[r.d].size, against: g[other].size, provenWith: g[r.d === "long" ? "provenLong" : "provenShort"].size, provenAgainst: g[other === "long" ? "provenLong" : "provenShort"].size } : null,
        hl: hlCoin(markets, a?.symbol),
        proof: proof.get(r.id) || null,
      };
    }),
  };
}

// Latest Centaur price per asset (for paper P&L and stop losses).
export async function prices(assetIds) {
  const open = await openForAssets(assetIds);
  const want = new Set(assetIds);
  const out = {};
  for (const p of open.rows) {
    if (!want.has(p.assetId) || p.currentPrice == null) continue;
    const prev = out[p.assetId];
    if (!prev || p.openAt > prev.at) out[p.assetId] = { price: p.currentPrice, at: p.openAt };
  }
  const res = {};
  for (const [k, v] of Object.entries(out)) res[k] = v.price;
  return { asOf: open.at, prices: res };
}

// Time machine: what a bot with these rules would have done on this team's real calls.
// Each copied trade is held 7 days, or closed early at your stop loss / take profit if the
// 1-day or 7-day price had passed it (an estimate: we only know prices at those two points).
export function replay(rows, ids, rules, days = 60) {
  const DAYMS = DAY;
  const set = new Set(ids);
  const now = Math.max(...rows.map((r) => r.at));
  const from = now - days * DAYMS;
  const trades = rows
    .filter((r) => set.has(r.t) && r.at >= from && r.r7 != null)
    .filter((r) => rules.dir === "both" || r.d === rules.dir)
    .filter((r) => !rules.firstOnly || r.first)
    .sort((a, b) => a.at - b.at);
  let eq = 10000, peak = 10000, worst = 0, wins = 0;
  const curve = [[from, 10000]];
  const out = [];
  for (const r of trades) {
    let ret = r.r7, how = "held 7 days";
    if (rules.sl && ((r.r1 != null && r.r1 <= -rules.sl) || r.r7 <= -rules.sl)) { ret = -rules.sl; how = "stop loss"; }
    else if (rules.tp && ((r.r1 != null && r.r1 >= rules.tp) || r.r7 >= rules.tp)) { ret = rules.tp; how = "take profit"; }
    const size = (eq * rules.sizePct) / 100;
    const pnl = (size * ret) / 100;
    eq += pnl;
    if (pnl > 0) wins++;
    peak = Math.max(peak, eq);
    worst = Math.min(worst, (eq - peak) / peak);
    curve.push([r.at, Math.round(eq * 100) / 100]);
    out.push({ t: r.t, a: r.a, d: r.d, at: r.at, ret: round(ret), pnl: Math.round(pnl * 100) / 100, how, first: r.first });
  }
  return {
    days, from, to: now, trades: out.length,
    winRate: out.length ? round((wins / out.length) * 100) : null,
    end: Math.round(eq * 100) / 100,
    change: round((eq / 10000 - 1) * 100),
    worstDrop: round(worst * 100),
    stops: out.filter((x) => x.how === "stop loss").length,
    targets: out.filter((x) => x.how === "take profit").length,
    curve,
    best: [...out].sort((a, b) => b.pnl - a.pnl).slice(0, 3),
    worstTrades: [...out].sort((a, b) => a.pnl - b.pnl).slice(0, 3),
  };
}
