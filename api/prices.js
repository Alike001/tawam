// GET /api/prices?assets=1,822 -> latest Centaur price per asset (paper P&L, stop losses)
import { send, query } from "./_lib.js";
import { prices } from "./_engine.js";

export default async function handler(req, res) {
  try {
    const ids = String(query(req).assets || "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
    send(res, 200, await prices(ids), 60);
  } catch (err) {
    console.error(err);
    send(res, 502, { error: "Couldn't load prices." });
  }
}
