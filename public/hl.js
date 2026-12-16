// Hyperliquid trading from the browser. Loaded only when you choose Live mode.
// 1. Your wallet signs one "approve agent" message. 2. A trading key made in this browser signs orders.
// The key can place and cancel orders but cannot withdraw. Tawam's server never sees it.
import { secp256k1 } from "https://esm.sh/@noble/curves@1.6.0/secp256k1";
import { keccak_256 } from "https://esm.sh/@noble/hashes@1.5.0/sha3";
import { encode } from "https://esm.sh/@msgpack/msgpack@3.0.0-beta2";

const BASE = { mainnet: "https://api.hyperliquid.xyz", testnet: "https://api.hyperliquid-testnet.xyz" };
const SLIPPAGE = 0.03;

const hex = (b) => "0x" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h) => Uint8Array.from((h.replace(/^0x/, "").match(/../g) || []).map((x) => parseInt(x, 16)));
const utf8 = (s) => new TextEncoder().encode(s);
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const pad32 = (b) => concat(new Uint8Array(32 - b.length), b);
const u256 = (n) => { const b = new Uint8Array(32); let v = BigInt(n); for (let i = 31; i >= 0; i--) { b[i] = Number(v & 255n); v >>= 8n; } return b; };

async function post(net, path, body) {
  const r = await fetch(BASE[net] + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text();
  let d;
  try { d = JSON.parse(t); } catch { throw new Error(t.slice(0, 160) || `HTTP ${r.status}`); }
  if (!r.ok) throw new Error(typeof d === "string" ? d : JSON.stringify(d).slice(0, 160));
  return d;
}
export const info = (net, body) => post(net, "/info", body);

/* ---------- wallet ---------- */
// Every installed wallet announces itself (EIP-6963), so the user picks one instead of whichever extension grabbed window.ethereum.
const found = new Map();
window.addEventListener("eip6963:announceProvider", (e) => found.set(e.detail.info.rdns, e.detail));
window.dispatchEvent(new Event("eip6963:requestProvider"));
export async function wallets() {
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  await new Promise((r) => setTimeout(r, 250));
  return [...found.values()].map((w) => ({ id: w.info.rdns, name: w.info.name, icon: w.info.icon }));
}
function eth() {
  const pick = found.get(localStorage.getItem("tawam.walletId"));
  if (pick) return pick.provider;
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask or Rabby, or use Practice mode.");
  return window.ethereum;
}
export async function connect(walletId) {
  if (walletId) localStorage.setItem("tawam.walletId", walletId);
  const [a] = await eth().request({ method: "eth_requestAccounts" });
  if (!a) throw new Error("No account selected.");
  return a.toLowerCase();
}

/* ---------- trading key (agent) ---------- */
const agentKey = (net, wallet) => `tawam.agent.${net}.${wallet}`;
function agentAddress(priv) {
  const pub = secp256k1.getPublicKey(priv, false).slice(1);
  return hex(keccak_256(pub).slice(-20));
}
export function getAgent(net, wallet) {
  const k = localStorage.getItem(agentKey(net, wallet));
  return k ? { priv: unhex(k), address: agentAddress(unhex(k)) } : null;
}

export async function approveAgent(net, wallet) {
  const priv = secp256k1.utils.randomPrivateKey();
  const address = agentAddress(priv);
  const chainId = await eth().request({ method: "eth_chainId" });
  const nonce = Date.now();
  const action = { type: "approveAgent", signatureChainId: chainId, hyperliquidChain: net === "mainnet" ? "Mainnet" : "Testnet", agentAddress: address, agentName: "Tawam", nonce };
  const typed = {
    domain: { name: "HyperliquidSignTransaction", version: "1", chainId: parseInt(chainId, 16), verifyingContract: "0x0000000000000000000000000000000000000000" },
    types: {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      "HyperliquidTransaction:ApproveAgent": [{ name: "hyperliquidChain", type: "string" }, { name: "agentAddress", type: "address" }, { name: "agentName", type: "string" }, { name: "nonce", type: "uint64" }],
    },
    primaryType: "HyperliquidTransaction:ApproveAgent",
    message: { hyperliquidChain: action.hyperliquidChain, agentAddress: address, agentName: "Tawam", nonce },
  };
  const sig = await eth().request({ method: "eth_signTypedData_v4", params: [wallet, JSON.stringify(typed)] });
  const b = unhex(sig);
  const signature = { r: hex(b.slice(0, 32)), s: hex(b.slice(32, 64)), v: b[64] < 27 ? b[64] + 27 : b[64] };
  const res = await post(net, "/exchange", { action, nonce, signature });
  if (res.status !== "ok") throw new Error(typeof res.response === "string" ? res.response : "Hyperliquid rejected the approval.");
  localStorage.setItem(agentKey(net, wallet), hex(priv).slice(2));
  return address;
}

/* ---------- L1 action signing (phantom agent, EIP-712) ---------- */
const kk = (b) => keccak_256(b);
const DOMAIN_TYPE = kk(utf8("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
const AGENT_TYPE = kk(utf8("Agent(string source,bytes32 connectionId)"));
const DOMAIN_SEP = kk(concat(DOMAIN_TYPE, kk(utf8("Exchange")), kk(utf8("1")), u256(1337), pad32(new Uint8Array(20))));

export function actionHash(action, nonce) {
  const n = new Uint8Array(8);
  new DataView(n.buffer).setBigUint64(0, BigInt(nonce));
  return kk(concat(encode(action), n, new Uint8Array([0])));
}
export function signL1(priv, action, nonce, net) {
  const struct = kk(concat(AGENT_TYPE, kk(utf8(net === "mainnet" ? "a" : "b")), actionHash(action, nonce)));
  const digest = kk(concat(new Uint8Array([0x19, 0x01]), DOMAIN_SEP, struct));
  const s = secp256k1.sign(digest, priv);
  return { r: "0x" + s.r.toString(16).padStart(64, "0"), s: "0x" + s.s.toString(16).padStart(64, "0"), v: s.recovery + 27 };
}
async function exchange(net, wallet, action, privOverride) {
  const ag = privOverride ? { priv: privOverride } : getAgent(net, wallet);
  if (!ag) throw new Error("Approve the trading key first.");
  const nonce = Date.now();
  const res = await post(net, "/exchange", { action, nonce, signature: signL1(ag.priv, action, nonce, net), vaultAddress: null });
  if (res.status !== "ok") throw new Error(typeof res.response === "string" ? res.response : JSON.stringify(res.response).slice(0, 160));
  return res.response;
}

/* ---------- markets and numbers ---------- */
let metaCache = {};
async function market(net, coin) {
  if (!metaCache[net]) {
    const [meta, mids] = await Promise.all([info(net, { type: "meta" }), info(net, { type: "allMids" })]);
    metaCache[net] = { meta, mids, at: Date.now() };
  } else if (Date.now() - metaCache[net].at > 15000) {
    metaCache[net].mids = await info(net, { type: "allMids" });
    metaCache[net].at = Date.now();
  }
  const { meta, mids } = metaCache[net];
  const i = meta.universe.findIndex((u) => u.name === coin);
  if (i < 0) throw new Error(`${coin} isn’t listed on Hyperliquid ${net}.`);
  const mid = Number(mids[coin]);
  if (!mid) throw new Error(`No price for ${coin} on Hyperliquid ${net}.`);
  return { asset: i, szDecimals: meta.universe[i].szDecimals, mid };
}
// Same rules as Hyperliquid's own SDK: 5 significant figures, at most 6 - szDecimals decimals.
export function wirePx(px, szDecimals) {
  const r = Number(Number(px).toPrecision(5));
  return trim(r.toFixed(Math.max(0, 6 - szDecimals)));
}
export const wireSz = (sz, szDecimals) => trim(Number(sz).toFixed(szDecimals));
function trim(s) {
  if (!s.includes(".")) return s;
  s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s === "-0" ? "0" : s;
}
function summarize(resp) {
  const st = resp?.data?.statuses || [];
  const out = st.map((x) => (x.filled ? `filled ${x.filled.totalSz} @ ${x.filled.avgPx}` : x.resting ? "stop placed" : x.error ? `error: ${x.error}` : typeof x === "string" ? x : JSON.stringify(x)));
  const err = st.find((x) => x.error);
  if (err && !st.some((x) => x.filled)) throw new Error(err.error);
  return out.join(" · ") || "sent";
}

/* ---------- orders ---------- */
export async function marketOrder({ net, wallet, coin, isBuy, usd, slPct = 0, tpPct = 0, privOverride }) {
  const m = await market(net, coin);
  const sz = Number(wireSz(usd / m.mid, m.szDecimals));
  if (!(sz > 0)) throw new Error(`Order too small for ${coin}.`);
  const px = m.mid * (isBuy ? 1 + SLIPPAGE : 1 - SLIPPAGE);
  const orders = [{ a: m.asset, b: isBuy, p: wirePx(px, m.szDecimals), s: wireSz(sz, m.szDecimals), r: false, t: { limit: { tif: "Ioc" } } }];
  const trig = (pctMove, kind) => {
    const tp = kind === "tp";
    const dirUp = isBuy === tp; // long TP and short SL trigger above the price
    const trigPx = m.mid * (dirUp ? 1 + pctMove / 100 : 1 - pctMove / 100);
    const limit = trigPx * (isBuy ? 1 - SLIPPAGE : 1 + SLIPPAGE);
    return { a: m.asset, b: !isBuy, p: wirePx(limit, m.szDecimals), s: wireSz(sz, m.szDecimals), r: true, t: { trigger: { isMarket: true, triggerPx: wirePx(trigPx, m.szDecimals), tpsl: kind } } };
  };
  if (slPct) orders.push(trig(slPct, "sl"));
  if (tpPct) orders.push(trig(tpPct, "tp"));
  const action = { type: "order", orders, grouping: orders.length > 1 ? "normalTpsl" : "na" };
  const resp = await exchange(net, wallet, action, privOverride);
  return { summary: summarize(resp), raw: resp };
}

export async function closePosition({ net, wallet, coin }) {
  const acct = await account(net, wallet);
  const p = acct.positions.find((x) => x.coin === coin);
  if (!p) throw new Error(`No open ${coin} position.`);
  const m = await market(net, coin);
  const isBuy = p.size < 0;
  const px = m.mid * (isBuy ? 1 + SLIPPAGE : 1 - SLIPPAGE);
  const action = { type: "order", orders: [{ a: m.asset, b: isBuy, p: wirePx(px, m.szDecimals), s: wireSz(Math.abs(p.size), m.szDecimals), r: true, t: { limit: { tif: "Ioc" } } }], grouping: "na" };
  const resp = await exchange(net, wallet, action);
  return { summary: summarize(resp) };
}

export async function account(net, wallet) {
  if (!wallet) return { equity: null, positions: [] };
  const [s, sp] = await Promise.all([
    info(net, { type: "clearinghouseState", user: wallet }),
    info(net, { type: "spotClearinghouseState", user: wallet }).catch(() => ({ balances: [] })),
  ]);
  return {
    equity: Number(s.marginSummary?.accountValue ?? 0),
    spot: Number((sp.balances || []).find((b) => b.coin === "USDC")?.total ?? 0),
    positions: (s.assetPositions || []).map((x) => ({ coin: x.position.coin, size: Number(x.position.szi), entry: Number(x.position.entryPx), pnl: Number(x.position.unrealizedPnl) })).filter((p) => p.size !== 0),
  };
}
