// Shared server code for Tawam: Centaur API client, caching and twin/nemesis matching.
// The API key never leaves the server.

const BASE = "https://api.centaur.io/v2";
const KEY = process.env.CENTAUR_API_KEY;

// A trader needs at least this many positions scored 30 days after entry
// before we call their record "verified". Below it we say "not enough trades yet".
export const MIN_SAMPLE = 10;
const STRONG_WIN_RATE = 55;
const OPEN_TTL_MS = 5 * 60 * 1000;

const cache = new Map();

export async function api(path, params = {}) {
  if (!KEY) throw new Error("CENTAUR_API_KEY is not set");
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    qs.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const url = `${BASE}${path}${qs.toString() ? `?${qs}` : ""}`;
  const res = await fetch(url, { headers: { "x-api-key": KEY } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    const msg = body?.error?.message || `HTTP ${res.status}`;
    const err = new Error(`Centaur ${path}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return body.data;
}

export async function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}

export const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

// Every open position across every tracked trader (about 1,800, 10 pages).
export function allOpenPositions() {
  return cached("open", OPEN_TTL_MS, async () => {
    const rows = [];
    let cursor;
    for (let page = 0; page < 40; page++) {
      const d = await api("/positions/open", { limit: 200, cursor });
      rows.push(...d.results);
      if (!d.meta?.hasMore) break;
      cursor = d.meta.nextCursor;
    }
    return { rows, at: new Date().toISOString() };
  });
}

// Open positions for a few assets only, one parallel request per asset (about 1s).
export async function openForAssets(assetIds) {
  const ids = [...new Set(assetIds)].filter(Boolean);
  const per = await Promise.all(
    ids.map((a) =>
      cached(`open:${a}`, 2 * 60 * 1000, async () => {
        const rows = [];
        let cursor;
        for (let page = 0; page < 10; page++) {
          const d = await api("/positions/open", { assetIds: a, limit: 200, cursor });
          rows.push(...d.results);
          if (!d.meta?.hasMore) break;
          cursor = d.meta.nextCursor;
        }
        return rows;
      })
    )
  );
  return { rows: per.flat(), at: new Date().toISOString() };
}

// traderId -> assetId -> latest open position on that asset
function bookByTrader(rows) {
  const books = new Map();
  for (const p of rows) {
    if (!books.has(p.traderId)) books.set(p.traderId, new Map());
    const b = books.get(p.traderId);
    const prev = b.get(p.assetId);
    if (!prev || new Date(p.openAt) > new Date(prev.openAt)) b.set(p.assetId, p);
  }
  return books;
}

export async function resolveTickers(tickers) {
  const uniq = [...new Set(tickers.map((t) => t.toUpperCase()))];
  if (!uniq.length) return new Map();
  const found = new Map();
  for (const part of chunk(uniq, 50)) {
    const d = await api("/instruments", { instrumentRefs: part, limit: 200 });
    for (const ins of d.results) {
      const t = ins.ticker.toUpperCase();
      const prev = found.get(t);
      if (!prev || (ins.isMain && !prev.isMain)) found.set(t, ins);
    }
  }
  return found;
}

export async function assetsById(ids) {
  const out = new Map();
  for (const part of chunk([...new Set(ids)], 100)) {
    const d = await api("/assets", { assetIds: part, limit: 200 });
    for (const a of d.results) out.set(a.id, a);
  }
  return out;
}

export async function statsById(ids) {
  const out = new Map();
  for (const part of chunk([...new Set(ids)], 150)) {
    const d = await api("/traders/stats", { traderIds: part });
    for (const s of d.results) out.set(s.traderId, s);
  }
  return out;
}

export async function tradersById(ids) {
  const out = new Map();
  for (const part of chunk([...new Set(ids)], 150)) {
    const d = await api("/traders", { traderIds: part, limit: 200 });
    for (const t of d.results) out.set(t.id, t);
  }
  return out;
}

export async function searchTraders(q) {
  const d = await api("/traders", { search: q, limit: 8 });
  return d.results.map(person);
}

export function record(stats) {
  const p = stats?.summary?.timeBasedPerformances?.["30D"];
  if (!p || !p.positionsCount) return { verified: false, trades: 0 };
  return {
    verified: p.positionsCount >= MIN_SAMPLE,
    trades: p.positionsCount,
    winRate: round(p.winRatePercentage),
    avgReturn: round(p.averageReturnPercentage),
    medianReturn: round(p.medianReturnPercentage),
  };
}

export function person(t) {
  if (!t) return null;
  const s = t.source || {};
  return {
    id: t.id,
    name: t.name,
    handle: s.handle || null,
    platform: s.platform || null,
    avatar: t.avatarUrl || s.avatarUrl || null,
    profileUrl: s.profileUrl || (s.platform === "X" && s.handle ? `https://x.com/${s.handle}` : null),
    followers: s.audienceCount ?? null,
  };
}

// Telegram text arrives as a subset of HTML and X text arrives escaped: turn both into plain text.
function plain(s) {
  return String(s)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export const round = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);

// The post that opened each position: position -> open event -> source message.
export async function proofForPositions(positionIds) {
  const out = new Map();
  if (!positionIds.length) return out;
  const firstMsg = new Map();
  for (const part of chunk(positionIds, 100)) {
    const d = await api("/events", { positionIds: part, limit: 200, startTime: "2023-01-01T00:00:00Z" });
    const sorted = [...d.results].sort((a, b) => new Date(a.timeOfEvent) - new Date(b.timeOfEvent));
    for (const e of sorted) {
      if (e.autoGenerated) continue;
      if (!firstMsg.has(e.positionId) && e.messageId) firstMsg.set(e.positionId, e);
    }
  }
  const msgIds = [...new Set([...firstMsg.values()].map((e) => e.messageId))];
  const msgs = new Map();
  for (const part of chunk(msgIds, 50)) {
    try {
      const d = await api("/messages", { ids: part, limit: 200, startTime: "2023-01-01T00:00:00Z" });
      for (const m of d.results) msgs.set(m.id, m);
    } catch {
      /* proof links are a bonus; never fail the whole request */
    }
  }
  for (const [posId, e] of firstMsg) {
    const m = msgs.get(e.messageId);
    const pv = m?.source?.preview;
    out.set(posId, {
      url: pv?.url || null,
      text: pv?.text ? plain(pv.text).slice(0, 220) : null,
      at: e.timeOfEvent,
      assumed: !!e.assumed,
    });
  }
  return out;
}

/**
 * book: [{ assetId, ticker, dir: "long"|"short" }]
 * excludeTraderId: when analysing a trader's own book, leave them out.
 */
export async function analyse(book, { excludeTraderId = null } = {}) {
  const { rows, at } = await allOpenPositions();
  const books = bookByTrader(rows);
  const userAssets = new Map(book.map((b) => [b.assetId, b]));

  const matches = [];
  const holders = new Map(); // assetId -> { long: [traderId], short: [traderId] }
  for (const b of book) holders.set(b.assetId, { long: [], short: [] });

  for (const [traderId, tb] of books) {
    if (traderId === excludeTraderId) continue;
    const same = [];
    const opp = [];
    for (const [assetId, pos] of tb) {
      const mine = userAssets.get(assetId);
      if (!mine) continue;
      holders.get(assetId)[pos.direction].push(traderId);
      (pos.direction === mine.dir ? same : opp).push(pos);
    }
    if (same.length || opp.length) matches.push({ traderId, same, opp, bookSize: tb.size });
  }

  const ids = matches.map((m) => m.traderId);
  const [stats, people, assets] = await Promise.all([
    statsById(ids),
    tradersById(ids),
    assetsById(book.map((b) => b.assetId)),
  ]);

  const rec = (id) => record(stats.get(id));
  const quality = (id) => {
    const r = rec(id);
    return r.verified ? r.avgReturn ?? -999 : -1000;
  };

  const twins = matches
    .filter((m) => m.same.length)
    .sort(
      (a, b) =>
        b.same.length - a.same.length ||
        a.opp.length - b.opp.length ||
        quality(b.traderId) - quality(a.traderId)
    )
    .slice(0, 4);

  const nemeses = matches
    .filter((m) => m.opp.length)
    .sort(
      (a, b) =>
        b.opp.length - a.opp.length ||
        a.same.length - b.same.length ||
        (rec(b.traderId).verified ? rec(b.traderId).winRate : -1) -
          (rec(a.traderId).verified ? rec(a.traderId).winRate : -1)
    )
    .slice(0, 4);

  // The closest twin isn't always a good trader. Find the best verified trader
  // who still shares at least half of the book on the same side.
  const half = Math.max(1, Math.ceil(book.length / 2));
  const strongTwin = matches
    .filter((m) => m.same.length >= half && rec(m.traderId).verified)
    .sort((a, b) => rec(b.traderId).winRate - rec(a.traderId).winRate || b.same.length - a.same.length)[0];

  // Proof posts for the top twin and top nemesis.
  const proofIds = [
    ...(twins[0]?.same || []).slice(0, 8),
    ...(nemeses[0]?.opp || []).slice(0, 8),
  ].map((p) => p.id);
  const proof = await proofForPositions(proofIds).catch(() => new Map());

  const tickerOf = (assetId) => userAssets.get(assetId)?.ticker || assets.get(assetId)?.symbol;
  const posView = (p) => ({
    ticker: tickerOf(p.assetId),
    dir: p.direction,
    openedAt: p.openAt,
    entry: p.openPrice,
    now: p.currentPrice ?? null,
    returnPct: round(p.currentReturnPercentage),
    proof: proof.get(p.id) || null,
  });

  const card = (m, kind) => ({
    ...person(people.get(m.traderId)),
    record: rec(m.traderId),
    shared: m.same.map(posView),
    against: m.opp.map(posView),
    overlapPct: Math.round(((kind === "twin" ? m.same.length : m.opp.length) / book.length) * 100),
    bookSize: m.bookSize,
  });

  // Stress test: on each asset, which side do the stronger traders take?
  const perAsset = book.map((b) => {
    const h = holders.get(b.assetId);
    const side = (list) => {
      const verified = list.map(rec).filter((r) => r.verified);
      const strong = verified.filter((r) => r.winRate >= STRONG_WIN_RATE).length;
      const avgWin = verified.length ? round(verified.reduce((s, r) => s + r.winRate, 0) / verified.length) : null;
      return { count: list.length, verified: verified.length, strong, avgWin };
    };
    const L = side(h.long);
    const S = side(h.short);
    const mine = b.dir === "long" ? L : S;
    const theirs = b.dir === "long" ? S : L;
    let verdict = "quiet";
    if (L.count + S.count === 0) verdict = "quiet";
    else if (mine.strong > theirs.strong) verdict = "with";
    else if (theirs.strong > mine.strong) verdict = "against";
    else if (mine.count > theirs.count) verdict = "crowd-with";
    else if (theirs.count > mine.count) verdict = "crowd-against";
    else verdict = "split";
    const best = (list) => {
      const top = list
        .filter((id) => rec(id).verified)
        .sort((x, y) => rec(y).winRate - rec(x).winRate)[0];
      return top ? { ...person(people.get(top)), record: rec(top) } : null;
    };
    const a = assets.get(b.assetId);
    return {
      ticker: b.ticker,
      name: a?.name || b.ticker,
      logo: a?.logoUrl || null,
      assetClass: a?.assetClass || null,
      dir: b.dir,
      long: L,
      short: S,
      verdict,
      bestWithYou: best(b.dir === "long" ? h.long : h.short),
      bestAgainstYou: best(b.dir === "long" ? h.short : h.long),
    };
  });

  const withYou = perAsset.filter((a) => a.verdict === "with").length;
  const againstYou = perAsset.filter((a) => a.verdict === "against").length;

  return {
    asOf: at,
    minSample: MIN_SAMPLE,
    tradersScanned: books.size,
    positionsScanned: rows.length,
    tradersOverlapping: matches.length,
    twins: twins.map((m) => card(m, "twin")),
    strongTwin:
      strongTwin && strongTwin.traderId !== twins[0]?.traderId &&
      rec(strongTwin.traderId).winRate > (rec(twins[0]?.traderId).winRate ?? -1)
        ? card(strongTwin, "twin")
        : null,
    nemeses: nemeses.map((m) => card(m, "nemesis")),
    perAsset,
    score: { withYou, againstYou, total: book.length },
  };
}

export async function personById(id) {
  return person((await tradersById([id])).get(id));
}

// A trader's own open book, to answer "who is X's twin / nemesis?"
export async function traderBook(traderId) {
  const { rows } = await allOpenPositions();
  const mine = rows.filter((p) => p.traderId === traderId);
  const latest = bookByTrader(mine).get(traderId) || new Map();
  const assets = await assetsById([...latest.keys()]);
  return [...latest.values()].map((p) => ({
    assetId: p.assetId,
    ticker: assets.get(p.assetId)?.symbol || String(p.assetId),
    dir: p.direction,
  }));
}

// Most-held assets right now, for one-tap picking.
export function popularAssets() {
  return cached("popular", OPEN_TTL_MS, async () => {
    const { rows } = await allOpenPositions();
    const per = new Map();
    for (const p of rows) {
      if (!per.has(p.assetId)) per.set(p.assetId, { long: new Set(), short: new Set() });
      per.get(p.assetId)[p.direction].add(p.traderId);
    }
    const top = [...per.entries()]
      .map(([assetId, s]) => ({ assetId, long: s.long.size, short: s.short.size }))
      .sort((a, b) => b.long + b.short - (a.long + a.short))
      .slice(0, 24);
    const assets = await assetsById(top.map((t) => t.assetId));
    return top
      .map((t) => {
        const a = assets.get(t.assetId);
        return a ? { ticker: a.symbol, name: a.name, logo: a.logoUrl, assetClass: a.assetClass, long: t.long, short: t.short } : null;
      })
      .filter(Boolean);
  });
}

export function send(res, status, body, cacheSeconds = 0) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("access-control-allow-origin", "*");
  if (cacheSeconds) res.setHeader("cache-control", `public, s-maxage=${cacheSeconds}, stale-while-revalidate=3600`);
  res.end(JSON.stringify(body));
}

export function query(req) {
  return Object.fromEntries(new URL(req.url, "http://x").searchParams);
}
