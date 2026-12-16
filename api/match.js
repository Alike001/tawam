// GET /api/match?p=NVDA:long,BTC:long,TSLA:short   -> your twin, nemesis and stress test
// GET /api/match?trader=578                          -> the same, for a tracked trader's own open book
import { analyse, resolveTickers, traderBook, personById, send, query } from "./_lib.js";

const MAX_ASSETS = 20;

export default async function handler(req, res) {
  try {
    const q = query(req);

    if (q.trader) {
      const id = Number(q.trader);
      if (!Number.isInteger(id)) return send(res, 400, { error: "trader must be a numeric Centaur trader id" });
      const book = (await traderBook(id)).slice(0, MAX_ASSETS);
      if (!book.length) return send(res, 404, { error: "This trader has no open positions right now." });
      const [result, subject] = await Promise.all([analyse(book, { excludeTraderId: id }), personById(id)]);
      return send(res, 200, { book, unknown: [], subject, ...result }, 120);
    }

    const pairs = String(q.p || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, MAX_ASSETS)
      .map((s) => {
        const [ticker, d] = s.split(":");
        const dir = /^s/i.test(d || "") ? "short" : "long";
        return { ticker: ticker.replace(/^\$/, "").toUpperCase(), dir };
      })
      .filter((x) => /^[A-Z0-9.\-]{1,15}$/.test(x.ticker));

    if (!pairs.length) return send(res, 400, { error: "Add at least one asset, e.g. ?p=BTC:long,NVDA:long" });

    const found = await resolveTickers(pairs.map((p) => p.ticker));
    const seen = new Set();
    const book = [];
    const unknown = [];
    for (const p of pairs) {
      const ins = found.get(p.ticker);
      if (!ins) {
        unknown.push(p.ticker);
        continue;
      }
      if (seen.has(ins.assetId)) continue;
      seen.add(ins.assetId);
      book.push({ assetId: ins.assetId, ticker: p.ticker, dir: p.dir });
    }
    if (!book.length) return send(res, 404, { error: `Centaur doesn't track ${unknown.join(", ")} yet.`, unknown });

    const result = await analyse(book);
    return send(res, 200, { book, unknown, ...result }, 120);
  } catch (err) {
    console.error(err);
    const status = err.status === 429 ? 429 : 502;
    return send(res, status, {
      error: status === 429 ? "Too many requests right now. Try again in a minute." : "Couldn't reach Centaur data. Try again.",
    });
  }
}
