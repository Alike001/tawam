// GET /api/popular -> the assets most tracked traders hold right now (for one-tap picking)
import { popularAssets, allOpenPositions, send } from "./_lib.js";

export default async function handler(req, res) {
  try {
    const [assets, open] = await Promise.all([popularAssets(), allOpenPositions()]);
    const traders = new Set(open.rows.map((p) => p.traderId)).size;
    send(res, 200, { assets, traders, positions: open.rows.length, asOf: open.at }, 300);
  } catch (err) {
    console.error(err);
    send(res, 502, { error: "Couldn't reach Centaur data." });
  }
}
