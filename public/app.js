// Tawam app. Onboarding (team -> rules -> mode), then a bot that copies the team's fresh calls.
// Practice mode keeps everything in this browser. Live mode signs Hyperliquid orders in this browser.
(function () {
  const { $, esc, get, signalCard, traderCard, usd, pct, price, ago, hoursOld, hlUrl, toast, signed, modal, spark, raceChart } = window.T;
  const KEY = "tawam.v1";
  const START_CASH = 10000;
  const DEFAULT_RULES = { dir: "both", firstOnly: false, maxAgeH: 6, sizePct: 2, sl: 8, tp: 0, maxOpen: 8 };
  const POLL_MS = 60 * 1000;
  const svg = (d) => `<svg class="ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M3 4v4h4"/>'),
    bell: svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
    bellOff: svg('<path d="M6 8a6 6 0 0 1 9.5-4.9M18 8c0 7 3 8 3 8H9"/><path d="M10 20a2 2 0 0 0 4 0"/><path d="M3 3l18 18"/>'),
    filter: svg('<path d="M3 5h18l-7 8v6l-4-2v-4z"/>'),
    shield: svg('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
    refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  };

  let S = load();
  let teamData = null; // /api/team: today's pick, bench, race
  let sigs = []; // latest calls from the team
  let pricesNow = {}; // assetId -> latest Centaur price
  let live = null; // Hyperliquid account snapshot
  let hl = null; // Hyperliquid module (loaded only when needed)
  let filter = "pass";
  let lastCheck = 0;
  let timer = null;
  let busy = false;

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1) return { log: [], seen: [], eqHist: [], ...s };
    } catch {}
    return fresh();
  }
  function fresh() {
    return { v: 1, onboarded: false, team: [], cards: {}, rules: { ...DEFAULT_RULES }, mode: "practice", net: "testnet", bot: { on: true }, paper: { cash: START_CASH, open: [], closed: [] }, taken: [], log: [], seen: [], eqHist: [] };
  }
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  /* ---------- Bot log ---------- */
  function log(kind, text) {
    const last = S.log[0];
    if (kind === "check" && last?.kind === "check") { last.at = Date.now(); last.text = text; last.n = (last.n || 1) + 1; }
    else S.log.unshift({ at: Date.now(), kind, text });
    S.log = S.log.slice(0, 200);
  }

  /* ---------- Rules ---------- */
  const RULES = [
    { k: "dir", g: "copy", q: "Which trades?", why: "Shorts made money while the market fell this autumn. Longs-only would have lost.", opts: [["both", "Longs and shorts"], ["long", "Longs only"], ["short", "Shorts only"]] },
    { k: "maxAgeH", g: "copy", q: "Skip calls older than", why: "Centaur found copying within 6 hours lost 1.2% at 30 days, and copying 6 to 24 hours late lost 3.2%.", opts: [[1, "1 hour"], [6, "6 hours"], [24, "24 hours"], [72, "3 days"]] },
    { k: "firstOnly", g: "copy", q: "Only copy first calls?", why: "A first call means no other tracked trader made the same call in the 24 hours before.", opts: [[false, "Copy all"], [true, "First calls only"]] },
    { k: "sizePct", g: "risk", q: "Size of each trade", why: "Share of your balance put into each trade. Small sizes survive losing streaks.", opts: [[1, "1%"], [2, "2%"], [5, "5%"], [10, "10%"]] },
    { k: "sl", g: "risk", q: "Stop loss", why: "Close a trade when it’s down this much.", opts: [[5, "5%"], [8, "8%"], [15, "15%"], [0, "None"]] },
    { k: "tp", g: "risk", q: "Take profit", why: "Close a trade when it’s up this much. “None” rides until the trader exits.", opts: [[0, "None"], [10, "10%"], [20, "20%"], [50, "50%"]] },
    { k: "maxOpen", g: "risk", q: "Most trades open at once", why: "Stops the bot piling into one busy day.", opts: [[5, "5"], [8, "8"], [15, "15"]] },
  ];
  function rulesForm(el, machineEl) {
    const one = (r) => `<div class="rule"><div class="q">${esc(r.q)}</div><p class="why">${esc(r.why)}</p><div class="seg" data-k="${r.k}">${r.opts
        .map(([v, l]) => `<button type="button" data-v='${JSON.stringify(v)}' aria-pressed="${S.rules[r.k] === v}">${esc(l)}</button>`)
        .join("")}</div></div>`;
    const group = (g, title, sub, icon) => `<fieldset class="rgroup"><legend>${icon}<span><b>${title}</b><span>${sub}</span></span></legend>${RULES.filter((r) => r.g === g).map(one).join("")}</fieldset>`;
    el.innerHTML =
      group("copy", "What to copy", "Which of your team’s calls the bot takes", ICON.filter) +
      group("risk", "Risk per trade", "How much it puts in, and when it gets out", ICON.shield);
    el.onclick = (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      S.rules[b.parentElement.dataset.k] = JSON.parse(b.dataset.v);
      save();
      b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      machine(machineEl);
      if (S.onboarded) { renderSignals(); log("rule", `Rules changed: ${rulesText()}`); renderLog(); }
    };
    machine(machineEl);
  }
  const rulesText = () => {
    const r = S.rules;
    return `${r.dir === "both" ? "longs and shorts" : `${r.dir}s only`}, skip after ${r.maxAgeH}h${r.firstOnly ? ", first calls only" : ""}, ${r.sizePct}% per trade, stop ${r.sl ? `${r.sl}%` : "none"}, target ${r.tp ? `${r.tp}%` : "none"}`;
  };

  /* ---------- Time machine ---------- */
  let machineSeq = 0;
  const replayCache = new Map();
  const replayUrl = (r) => `/api/replay?ids=${S.team.join(",")}&dir=${r.dir}&first=${r.firstOnly ? 1 : 0}&sl=${r.sl}&tp=${r.tp}&size=${r.sizePct}&days=60`;
  function replay(r) {
    const u = replayUrl(r);
    if (!replayCache.has(u)) replayCache.set(u, get(u).catch((e) => { replayCache.delete(u); throw e; }));
    return replayCache.get(u);
  }
  // Quietly fetch what every one-click change would show, so the next click is instant.
  let prefetching = false;
  async function prefetch() {
    if (prefetching) return;
    prefetching = true;
    try {
      for (const rule of RULES) for (const [v] of rule.opts) {
        if (rule.k === "maxAgeH" || rule.k === "maxOpen") continue; // these don't change the replay
        const r = { ...S.rules, [rule.k]: v };
        if (!replayCache.has(replayUrl(r))) await replay(r).catch(() => {});
      }
    } finally { prefetching = false; }
  }
  async function machine(el) {
    if (!el) return;
    const seq = ++machineSeq;
    const u = replayUrl(S.rules);
    const ready = replayCache.has(u);
    if (!el.innerHTML) el.innerHTML = `<h3>${ICON.clock} Time machine</h3><div class="skeleton" style="height:180px;margin-top:10px"></div>`;
    if (!ready) { el.classList.add("loading"); const h = el.querySelector("h3"); if (h) h.innerHTML = `${ICON.clock} Time machine <span class="upd">Updating…</span>`; }
    try {
      const [d, def] = await Promise.all([replay(S.rules), replay({ ...DEFAULT_RULES, maxAgeH: S.rules.maxAgeH, maxOpen: S.rules.maxOpen })]);
      if (seq !== machineSeq) return;
      const isDef = replayUrl(S.rules) === replayUrl({ ...DEFAULT_RULES, maxAgeH: S.rules.maxAgeH, maxOpen: S.rules.maxOpen });
      const diff = Math.round((d.change - def.change) * 10) / 10;
      el.classList.remove("loading");
      el.innerHTML = `<h3>${ICON.clock} Time machine</h3>
        <p class="small muted" style="margin:0">Your rules on this team, replayed on their real calls from the last 60 days:</p>
        <div class="big ${signed(d.change)}">${usd(d.end, 0)}</div>
        <div class="small" style="margin-bottom:6px"><b class="${signed(d.change)}">${pct(d.change)}</b> <span class="muted">from $10,000</span>
          <span class="vs">${isDef ? "Recommended rules" : `${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff)} pts vs recommended`}</span></div>
        <div class="chart" id="${el.id}Chart"></div>
        <div class="row"><span>Trades copied</span><b>${d.trades}</b></div>
        <div class="row"><span>Won</span><b>${d.winRate ?? "–"}%</b></div>
        <div class="row"><span>Worst drop</span><b class="r">${d.worstDrop}%</b></div>
        <div class="row"><span>Stopped out / hit target</span><b>${d.stops} / ${d.targets}</b></div>
        ${d.best[0] ? `<div class="row"><span>Best trade</span><b class="g">${esc(d.best[0].symbol)} ${esc(d.best[0].d)} · ${usd(d.best[0].pnl, 0)}</b></div>` : ""}
        <p class="fine">Held 7 days or until your stop/target. This team was picked on the same 90 days, so read it as a best case. The fair test is the <a href="/#robust">7-way race</a>.</p>`;
      spark($(`#${el.id}Chart`), d.curve, 10000);
      const hint = $("#obHint");
      if (hint && !$("#ob").hidden) hint.innerHTML = `Last 60 days with these rules: <b class="${signed(d.change)}">${pct(d.change)}</b>`;
      prefetch();
    } catch (e) {
      if (seq === machineSeq) { el.classList.remove("loading"); el.innerHTML = `<h3>${ICON.clock} Time machine</h3><p class="small r">${esc(e.message)}</p>`; }
    }
  }

  // Does this call pass the rules?
  function verdict(s) {
    const r = S.rules;
    if (S.taken.includes(s.id)) return { ok: false, why: "Already copied", taken: true };
    if (!s.open) return { ok: false, why: "The trader already closed this trade" };
    if (r.dir !== "both" && s.direction !== r.dir) return { ok: false, why: `Your rules copy ${r.dir}s only` };
    if (r.firstOnly && !s.first) return { ok: false, why: "A copy of another trader’s call, not a first call" };
    if (hoursOld(s.openedAt) > r.maxAgeH) return { ok: false, why: `Called ${ago(s.openedAt)}: older than your ${r.maxAgeH}h limit` };
    if (s.price == null) return { ok: false, why: "No live price yet" };
    if (S.mode === "live") {
      if (!s.hl) return { ok: false, why: "Not listed on Hyperliquid" };
      if (s.hl.includes(":")) return { ok: false, why: "Stock market: open it on Hyperliquid yourself", manual: true };
    }
    if (openCount() >= r.maxOpen) return { ok: false, why: `You already hold ${r.maxOpen} trades (your limit)` };
    return { ok: true, why: "Passes all your rules" };
  }

  /* ---------- Practice portfolio ---------- */
  const value = (p) => {
    const now = pricesNow[p.assetId] ?? p.last ?? p.entry;
    const ch = ((now - p.entry) / p.entry) * (p.dir === "long" ? 1 : -1);
    return { now, ch: ch * 100, pnl: p.size * ch };
  };
  const paperEquity = () => S.paper.cash + S.paper.open.reduce((a, p) => a + p.size + value(p).pnl, 0);
  const liveReady = () => !!(S.wallet && S.agentOk && S.agentNet === S.net);
  const openCount = () => (S.mode === "live" ? live?.positions?.length || 0 : S.paper.open.length);

  function paperOpen(s, by) {
    const size = Math.min(S.paper.cash, (paperEquity() * S.rules.sizePct) / 100);
    if (size < 1) { toast("Not enough practice cash. Close a trade or reset."); return false; }
    S.paper.cash -= size;
    S.paper.open.push({
      id: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`, sigId: s.id, assetId: s.asset.id, symbol: s.asset.symbol, logo: s.asset.logo,
      dir: s.direction, entry: s.price, last: s.price, size, at: Date.now(), trader: { name: s.trader.name, handle: s.trader.handle },
      sl: S.rules.sl, tp: S.rules.tp, hl: s.hl,
    });
    S.taken.push(s.id);
    log("copy", `${by === "you" ? "You copied" : "Copied"} ${s.direction} ${s.asset.symbol} from ${s.trader.name} at ${price(s.price)} · ${usd(size)} (practice)`);
    save();
    return true;
  }
  function paperClose(id, reason) {
    const i = S.paper.open.findIndex((p) => p.id === id);
    if (i < 0) return;
    const p = S.paper.open[i];
    const v = value(p);
    S.paper.cash += p.size + v.pnl;
    S.paper.open.splice(i, 1);
    S.paper.closed.unshift({ ...p, exit: v.now, ch: v.ch, pnl: v.pnl, closedAt: Date.now(), reason });
    S.paper.closed = S.paper.closed.slice(0, 100);
    log("close", `Closed ${p.symbol} ${p.dir}: ${reason} · ${v.pnl >= 0 ? "+" : "−"}${usd(Math.abs(v.pnl), 2)} (${pct(v.ch)})`);
    save();
  }
  // Stop loss, take profit, and "when the trader exits, you exit".
  function paperRisk() {
    const notes = [];
    for (const p of [...S.paper.open]) {
      const v = value(p);
      const sig = sigs.find((s) => s.id === p.sigId);
      if (p.sl && v.ch <= -p.sl) { paperClose(p.id, `stop loss ${p.sl}%`); notes.push(`${p.symbol}: stop loss`); }
      else if (p.tp && v.ch >= p.tp) { paperClose(p.id, `take profit ${p.tp}%`); notes.push(`${p.symbol}: take profit`); }
      else if (sig && !sig.open) { paperClose(p.id, `${p.trader.name} exited, so did you`); notes.push(`${p.symbol}: trader exited`); }
    }
    if (notes.length) toast(notes.join(" · "), 5000);
  }

  /* ---------- Live (Hyperliquid) ---------- */
  async function loadHl() {
    if (!hl) hl = await import("/hl.js");
    return hl;
  }
  async function liveRefresh() {
    if (!S.wallet) { live = { equity: null, positions: [] }; return; }
    try { await loadHl(); live = await hl.account(S.net, S.wallet); }
    catch (e) { live = { error: friendly(e.message), positions: [] }; }
  }
  function friendly(m = "") {
    if (/must deposit/i.test(m)) return `This wallet has no funds on Hyperliquid ${S.net} yet. Deposit first, then try again.`;
    if (/user rejected|denied/i.test(m)) return "You cancelled in your wallet. Nothing was sent.";
    if (/does not exist/i.test(m)) return "Hyperliquid doesn’t know this trading key yet. Approve it again.";
    if (/insufficient margin/i.test(m)) return "Not enough free margin on Hyperliquid for this size.";
    return m;
  }
  async function liveOpen(s) {
    await loadHl();
    const eq = live?.equity || 0;
    const usdSize = Math.max(11, (eq * S.rules.sizePct) / 100); // Hyperliquid's minimum order is $10
    const res = await hl.marketOrder({ net: S.net, wallet: S.wallet, coin: s.hl, isBuy: s.direction === "long", usd: usdSize, slPct: S.rules.sl, tpPct: S.rules.tp });
    S.taken.push(s.id);
    (S.liveLog ||= []).unshift({ at: Date.now(), sigId: s.id, symbol: s.asset.symbol, dir: s.direction, coin: s.hl, usd: usdSize, trader: s.trader.name, result: res.summary });
    log("copy", `Live order: ${s.direction} ${s.hl} from ${s.trader.name} · ${usd(usdSize)} · ${res.summary}`);
    save();
    return res;
  }

  // Guided live setup: network -> wallet -> funds -> trading key.
  async function liveSetup(el, onDone, note) {
    const net = S.net;
    const hasWallet = !!S.wallet;
    let bal = null, spotBal = 0, ws = [];
    try { await loadHl(); } catch {}
    if (hasWallet) {
      try { const a = await hl.account(net, S.wallet); bal = a.equity + (a.spot || 0); spotBal = a.spot || 0; } catch { bal = null; }
    } else if (hl) {
      ws = await hl.wallets();
    }
    const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
    const walletBtns = ws.length
      ? `<p>Pick your wallet. Tawam only reads your address.</p><div class="wallets">${ws.map((w) => `<button class="btn ghost sm" data-lv="connect" data-w="${esc(w.id)}">${w.icon ? `<img src="${esc(w.icon)}" alt="">` : ""}${esc(w.name)}</button>`).join("")}</div>`
      : `<p>MetaMask, Rabby or any browser wallet. Tawam only reads your address.</p><div class="btns"><button class="btn sm" data-lv="connect">Connect wallet</button></div>`;
    const funded = bal != null && bal > 0;
    const keyOk = liveReady();
    const cls = (done, now) => (done ? "done" : now ? "now" : "wait");
    const appUrl = net === "testnet" ? "https://app.hyperliquid-testnet.xyz" : "https://app.hyperliquid.xyz";
    el.innerHTML = `
      <div class="seg" style="margin-bottom:4px"><button type="button" data-net="testnet" aria-pressed="${net === "testnet"}">Testnet · play money</button><button type="button" data-net="mainnet" aria-pressed="${net === "mainnet"}">Mainnet · real money</button></div>
      ${net === "mainnet" ? `<div class="warn" style="margin-top:10px">Real money. Copying traders can lose money. Start with a small amount.</div>` : ""}
      <ol class="lsteps">
        <li class="${cls(hasWallet, !hasWallet)}"><span class="n">${hasWallet ? "✓" : 1}</span><div><h4>Connect your wallet</h4>
          ${hasWallet ? `<p>Connected: <span class="mono">${esc(short(S.wallet))}</span> · <button class="link small" data-lv="disconnect">use another wallet</button></p>` : walletBtns}</div></li>
        <li class="${cls(funded, hasWallet && !funded)}"><span class="n">${funded ? "✓" : 2}</span><div><h4>Have USDC on Hyperliquid ${net}</h4>
          ${funded ? `<p>Balance: <b>${usd(bal, 2)}</b></p>${spotBal > 0 && spotBal >= bal - 0.01 ? `<p class="small">Your USDC is in your <b>Spot</b> balance. Before trading, move it to <b>Perps</b> on Hyperliquid (Portfolio → Transfer).</p>` : ""}` : hasWallet ? (net === "testnet"
            ? `<p>Balance of <span class="mono">${esc(short(S.wallet))}</span> on testnet: <b>${bal == null ? "unknown" : usd(bal, 2)}</b>. Hyperliquid only accepts a trading key from a funded account.</p>
               <ol class="how"><li>Open the <a href="${appUrl}/drip" target="_blank" rel="noopener">testnet faucet ↗</a> and connect <b>this same address</b> (${esc(short(S.wallet))}).</li><li>Press <b>Claim 1,000 mock USDC</b>.</li><li>If it says the user “does not exist on mainnet”, Hyperliquid wants this address to have deposited on mainnet once (minimum 5 USDC). Do that, or switch to <b>Mainnet</b> above, or keep using Practice.</li></ol>
               <div class="btns"><button class="btn sm" data-lv="recheck">I’ve claimed it, check again</button></div>`
            : `<p>Balance of <span class="mono">${esc(short(S.wallet))}</span> on mainnet: <b>${bal == null ? "unknown" : usd(bal, 2)}</b>.</p>
               <ol class="how"><li>Open <a href="${appUrl}" target="_blank" rel="noopener">Hyperliquid ↗</a> with <b>this same address</b>.</li><li>Press <b>Deposit</b> and send USDC from Arbitrum (at least 5 USDC; each trade needs $10, so $15+ is best).</li><li>Come back and check again.</li></ol>
               <div class="btns"><button class="btn sm" data-lv="recheck">I’ve deposited, check again</button></div>`) : `<p>We’ll check your balance after you connect.</p>`}</div></li>
        <li class="${cls(keyOk, funded && !keyOk)}"><span class="n">${keyOk ? "✓" : 3}</span><div><h4>Approve a trading key</h4>
          ${keyOk ? `<p>Approved. It can place and close trades, but it can’t withdraw. It stays in this browser.</p>` : `<p>One signature in your wallet, no gas. The key can trade but can’t withdraw, and you can revoke it on Hyperliquid any time.</p><div class="btns"><button class="btn sm" data-lv="approve" ${funded ? "" : "disabled"}>Approve trading key</button></div>`}</div></li>
      </ol>
      <p class="small ${note?.cls || ""}" id="lvMsg" style="margin:10px 0 0">${esc(note?.text || "")}</p>`;
    el.onclick = async (e) => {
      const b = e.target.closest("[data-net],[data-lv]");
      if (!b) return;
      const msg = (t, c = "muted") => { const m = el.querySelector("#lvMsg"); if (m) { m.className = `small ${c}`; m.textContent = t; } };
      try {
        if (b.dataset.net) { S.net = b.dataset.net; save(); await liveSetup(el, onDone); return onDone?.(); }
        if (b.dataset.lv === "connect") { msg("Opening your wallet… approve the connection there."); await loadHl(); S.wallet = await hl.connect(b.dataset.w); save(); log("live", `Wallet connected ${S.wallet.slice(0, 6)}…`); return liveSetup(el, onDone); }
        if (b.dataset.lv === "disconnect") { S.wallet = null; S.agentOk = false; save(); return liveSetup(el, onDone); }
        if (b.dataset.lv === "recheck") {
          b.disabled = true; b.textContent = "Checking Hyperliquid…";
          let eq = null;
          try { const a = await hl.account(S.net, S.wallet); eq = a.equity + (a.spot || 0); } catch {}
          const note = eq > 0 ? { text: `✓ Found ${usd(eq, 2)}. Now approve the trading key.`, cls: "g" } : { text: `Checked just now: still ${eq == null ? "no account" : usd(eq || 0, 2)} on ${S.net} for ${S.wallet.slice(0, 6)}…${S.wallet.slice(-4)}. Is it the same address you funded on Hyperliquid?`, cls: "r" };
          return liveSetup(el, onDone, note);
        }
        if (b.dataset.lv === "approve") {
          msg("Sign the approval in your wallet…");
          await loadHl();
          await hl.approveAgent(S.net, S.wallet);
          S.agentOk = true; S.agentNet = S.net; save();
          log("live", `Trading key approved on Hyperliquid ${S.net}`);
          await liveSetup(el, onDone);
          onDone?.();
        }
      } catch (err) {
        msg(friendly(err.message || String(err)), "r");
      }
    };
  }

  async function goLive() {
    const box = document.createElement("div");
    const p = modal({ title: "Trade live on Hyperliquid", body: `<p class="small muted" style="margin:0">Three quick steps. Your practice account stays as it is.</p><div id="lvBox"></div>`, actions: [{ label: "Stay in practice", kind: "ghost", value: false }, { label: "Switch to live", kind: "go", value: true }] });
    const host = document.querySelector(".modal #lvBox");
    await liveSetup(host);
    const ok = await p;
    if (!ok) return;
    if (!liveReady()) { toast("Finish the three steps first, or stay in practice."); return goLive(); }
    S.mode = "live"; save();
    log("live", `Switched to live trading on Hyperliquid ${S.net}`);
    await liveRefresh(); renderAll(); tick();
  }

  /* ---------- Alerts and sharing ---------- */
  function alertCall(s, copied) {
    if (!S.alerts || !("Notification" in window) || Notification.permission !== "granted") return;
    try { new Notification(`${s.trader.name}: ${s.direction} ${s.asset.symbol}`, { body: `${copied ? "Copied by your bot. " : ""}${s.first ? "First call. " : ""}Price ${price(s.price)}.`, icon: "/favicon.svg", tag: `tawam-${s.id}` }); } catch {}
  }
  async function toggleAlerts() {
    if (!("Notification" in window)) return toast("This browser can’t show notifications.");
    if (!S.alerts) {
      const p = await Notification.requestPermission();
      if (p !== "granted") return toast("Notifications are blocked for this site in your browser settings.");
      S.alerts = true; toast("Alerts on: you’ll get a ping when your team makes a fresh call.");
    } else { S.alerts = false; toast("Alerts off."); }
    save(); renderTop();
  }
  function shareTeam(stats) {
    const names = S.team.map((id) => card(id)).filter(Boolean).filter((t) => t.platform === "X" && t.handle).map((t) => `@${t.handle}`).slice(0, 4);
    const lines = [
      `My copy-trading team, picked with @centaur_io data:`,
      `${names.join(" ")}${S.team.length > names.length ? ` +${S.team.length - names.length} more` : ""}`,
      stats ? `${stats.winRate}% of their ${stats.trades} trades won in 90 days (everyone: ${stats.everyoneWin}%).` : "",
      `Build yours:`,
    ].filter(Boolean);
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(lines.join("\n"))}&url=${encodeURIComponent(location.origin)}`, "_blank", "noopener");
  }

  /* ---------- Bot loop ---------- */
  async function tick(manual) {
    if (busy) return;
    busy = true;
    $("#checkNow") && ($("#checkNow").disabled = true);
    try {
      const d = await get(`/api/signals?ids=${S.team.join(",")}&hours=168`);
      sigs = d.signals;
      const held = [...new Set(S.paper.open.map((p) => p.assetId))];
      if (held.length) {
        const pr = await get(`/api/prices?assets=${held.join(",")}`);
        pricesNow = Object.fromEntries(Object.entries(pr.prices).map(([k, v]) => [Number(k), v]));
        for (const p of S.paper.open) if (pricesNow[p.assetId] != null) p.last = pricesNow[p.assetId];
      }
      if (S.mode === "live") await liveRefresh();
      else paperRisk();
      // first time we see a call: note it once
      const fresh = sigs.filter((s) => !S.seen.includes(s.id));
      const firstRun = S.seen.length === 0;
      for (const s of fresh) S.seen.push(s.id);
      S.seen = S.seen.slice(-500);
      let copied = 0;
      for (const s of sigs) {
        const v = verdict(s);
        const isNew = fresh.includes(s);
        if (!v.ok) {
          if (isNew && !firstRun && !v.taken) { log("skip", `Skipped ${s.direction} ${s.asset.symbol} from ${s.trader.name}: ${v.why}`); alertCall(s, false); }
          continue;
        }
        if (!S.bot.on) { if (isNew) alertCall(s, false); continue; }
        if (S.mode === "practice") {
          if (paperOpen(s, "bot")) { copied++; alertCall(s, true); toast(`Copied ${s.direction} ${s.asset.symbol} from ${s.trader.name}`, 4500); }
        } else if (liveReady()) {
          try { await liveOpen(s); copied++; alertCall(s, true); toast(`Live order sent: ${s.direction} ${s.asset.symbol}`, 4500); }
          catch (e) { S.taken.push(s.id); log("err", `Hyperliquid refused ${s.asset.symbol}: ${friendly(e.message)}`); toast(`Hyperliquid refused ${s.asset.symbol}: ${friendly(e.message)}`, 6000); }
        }
      }
      const passing = sigs.filter((s) => verdict(s).ok).length;
      log("check", `Checked ${S.team.length} traders: ${sigs.length} calls this week, ${fresh.length && !firstRun ? `${fresh.length} new, ` : ""}${copied ? `${copied} copied` : passing ? `${passing} ready` : "none fresh enough to copy"}`);
      lastCheck = Date.now();
      if (S.mode === "practice") {
        const eq = Math.round(paperEquity() * 100) / 100;
        const lastPt = S.eqHist.at(-1);
        if (!lastPt || lastPt[1] !== eq || Date.now() - lastPt[0] > 15 * 60e3) S.eqHist.push([Date.now(), eq]);
        S.eqHist = S.eqHist.slice(-400);
      }
      save();
      renderAll();
    } catch (e) {
      log("err", `Couldn’t reach data: ${e.message}`);
      if (manual) toast(e.message);
      renderLog();
    } finally {
      busy = false;
      $("#checkNow") && ($("#checkNow").disabled = false);
    }
  }
  function startLoop() {
    clearInterval(timer);
    tick();
    timer = setInterval(tick, POLL_MS);
    setInterval(() => { if (lastCheck) $("#botSub").textContent = botSub(); }, 1000);
  }
  const botSub = () => {
    const next = Math.max(0, Math.round((lastCheck + POLL_MS - Date.now()) / 1000));
    return S.bot.on ? `Watching ${S.team.length} traders · next check in ${next}s` : `Paused · it still shows new calls but won’t copy them`;
  };

  /* ---------- Rendering ---------- */
  function renderAll() { renderTop(); renderSignals(); renderPortfolio(); renderLog(); }

  function renderTop() {
    document.querySelectorAll("[data-setmode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.setmode === S.mode));
    if (S.mode === "live") {
      const eq = live?.equity;
      $("#acctSub").innerHTML = `Hyperliquid ${esc(S.net)} · <span class="mono">${esc((S.wallet || "").slice(0, 6))}…</span>`;
      $("#equity").textContent = eq != null ? usd(eq, 2) : "–";
      $("#pnl").innerHTML = live?.error ? `<span class="r">${esc(live.error)}</span>` : `<span class="muted">Account value on Hyperliquid</span>`;
      $("#spark").innerHTML = "";
    } else {
      $("#acctSub").textContent = "Practice money · saved in this browser";
      const eq = paperEquity(), ch = eq - START_CASH;
      $("#equity").textContent = usd(eq, 2);
      $("#pnl").innerHTML = `<span class="${signed(ch)}">${ch >= 0 ? "+" : "−"}${usd(Math.abs(ch), 2)} (${pct((ch / START_CASH) * 100, 2)})</span> <span class="muted">since you started</span>`;
      if (S.eqHist.length >= 2) spark($("#spark"), [...S.eqHist, [Date.now(), eq]], START_CASH);
      else $("#spark").innerHTML = `<span class="spark-empty">Your balance chart starts with your first trade</span>`;
    }
    $("#botDot").className = `dot${S.bot.on ? "" : " off"}`;
    $("#botText").textContent = S.bot.on ? "Bot is running" : "Bot is paused";
    $("#botBtn").textContent = S.bot.on ? "Pause bot" : "Start bot";
    $("#botBtn").className = S.bot.on ? "btn sm stop" : "btn sm go";
    $("#botSub").textContent = lastCheck ? botSub() : "Checking your team’s calls…";
    $("#alertBtn").innerHTML = S.alerts ? `${ICON.bell} Alerts on` : `${ICON.bellOff} Alerts off`;
    $("#checkNow").innerHTML = `${ICON.refresh} Check now`;
    const faces = S.team.map(card).filter(Boolean);
    $("#botFaces").innerHTML = faces.slice(0, 5).map((t) => window.T.avatar(t, "av")).join("") + (faces.length > 5 ? `<span class="more">+${faces.length - 5}</span>` : "");
    const closed = S.paper.closed, won = closed.filter((c) => c.pnl > 0).length;
    const stat = (n, l) => `<div><b>${n}</b><span>${l}</span></div>`;
    $("#acctStats").innerHTML = S.mode === "live"
      ? stat(live?.positions?.length || 0, "open on Hyperliquid") + stat((S.liveLog || []).length, "orders by Tawam") + stat(esc(S.net), "network")
      : stat(S.paper.open.length, "open trades") + stat(closed.length, "closed") + stat(closed.length ? `${Math.round((won / closed.length) * 100)}%` : "–", "won");
    $("#alertBtn").setAttribute("aria-pressed", !!S.alerts);
    $("#cPos").textContent = S.mode === "live" ? live?.positions?.length || 0 : S.paper.open.length;
  }

  function renderSignals() {
    const withV = sigs.map((s) => ({ s, v: verdict(s) }));
    const passing = withV.filter((x) => x.v.ok);
    $("#cSig").textContent = passing.length;
    if (!sigs.length) {
      $("#sigList").innerHTML = `<div class="empty">${lastCheck ? "No calls from your team in the last 7 days. Add more traders in the Team tab." : "Loading your team’s calls…"}</div>`;
      return;
    }
    let head = "", show = filter === "pass" ? passing : withV;
    if (filter === "pass" && !passing.length) {
      const taken = withV.filter((x) => x.v.taken).length;
      head = `<div class="empty" style="padding:22px 20px;text-align:left"><p style="margin:0 0 6px"><b>Nothing new is ready to copy right now.</b></p><p class="small" style="margin:0">${taken ? `Your bot already copied ${taken} call${taken > 1 ? "s" : ""}. ` : ""}Good traders post a few calls a week, so the bot waits. It checks every minute and copies the moment a fresh call passes your rules.</p></div><h3 style="margin:22px 0 4px">Your team’s recent calls</h3><p class="small muted" style="margin:0 0 12px">Each one says why the bot skipped it. You can still copy any open call yourself.</p>`;
      show = withV;
    }
    $("#sigList").innerHTML = head + show.map(({ s, v }) => {
      const vb = v.ok ? `<div class="verdict g">✓ ${esc(v.why)}</div>` : `<div class="verdict muted">✕ ${esc(v.why)}</div>`;
      let acts = "";
      if (v.ok) acts += `<button class="btn go sm" data-copy="${s.id}">${S.mode === "live" ? "Trade now" : "Copy now"}</button>`;
      else if (!v.taken && s.open && s.price != null && !v.manual) acts += `<button class="btn ghost sm" data-copy="${s.id}" data-force="1">Copy anyway</button>`;
      if (s.hl) acts += `<a class="btn ghost sm" href="${hlUrl(s.hl)}" target="_blank" rel="noopener">Open on Hyperliquid ↗</a>`;
      return signalCard(s, { cls: v.ok ? "pass" : "", verdict: vb, actions: acts });
    }).join("");
  }

  function renderPortfolio() {
    const st = (n, l, cls = "") => `<div class="stat" style="padding:14px"><div class="n ${cls}" style="font-size:24px;margin:0 0 4px">${n}</div><p class="small" style="margin:0">${l}</p></div>`;
    if (S.mode === "live") {
      const ps = live?.positions || [];
      const upnl = ps.reduce((a, p) => a + p.pnl, 0);
      $("#pfStats").innerHTML = st(live?.equity != null ? usd(live.equity, 2) : "–", "Account value") + st(usd(upnl, 2), "Open P&L", signed(upnl)) + st(ps.length, "Open positions") + st((S.liveLog || []).length, "Orders by Tawam");
      $("#pfOpen").innerHTML = ps.length
        ? `<table class="pos"><thead><tr><th>Market</th><th>Size</th><th>Entry</th><th>P&L</th><th></th></tr></thead><tbody>${ps.map((p) => `<tr><td><b>${esc(p.coin)}</b> <span class="pill ${p.size > 0 ? "long" : "short"}">${p.size > 0 ? "long" : "short"}</span></td><td data-l="Size">${Math.abs(p.size)}</td><td data-l="Entry">${price(p.entry)}</td><td class="${signed(p.pnl)}"><b>${usd(p.pnl, 2)}</b></td><td><button class="btn ghost sm" data-lclose="${esc(p.coin)}">Close</button></td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">No open positions on Hyperliquid yet.</div>`;
      $("#pfClosed").innerHTML = (S.liveLog || []).length
        ? `<table class="pos"><thead><tr><th>Order</th><th>From</th><th>Size</th><th>Result</th></tr></thead><tbody>${S.liveLog.slice(0, 30).map((o) => `<tr><td><b>${esc(o.symbol)}</b> <span class="pill ${o.dir}">${o.dir}</span></td><td data-l="From">${esc(o.trader)}</td><td data-l="Size">${usd(o.usd)}</td><td data-l="Result">${esc(o.result || "")}</td></tr>`).join("")}</tbody></table>`
        : `<p class="muted small">No orders yet.</p>`;
      $("#pfReset").innerHTML = `<a class="small" href="https://app.hyperliquid${S.net === "testnet" ? "-testnet" : ""}.xyz/portfolio" target="_blank" rel="noopener">Open your Hyperliquid account ↗</a>`;
      return;
    }
    const eq = paperEquity(), closed = S.paper.closed;
    const won = closed.filter((c) => c.pnl > 0).length;
    const openPnl = S.paper.open.reduce((a, p) => a + value(p).pnl, 0);
    const closedPnl = closed.reduce((a, c) => a + c.pnl, 0);
    $("#pfStats").innerHTML = st(usd(eq, 0), "Practice balance") + st(usd(openPnl, 2), "Open P&L", signed(openPnl)) + st(usd(closedPnl, 2), "Closed P&L", signed(closedPnl)) + st(closed.length ? `${Math.round((won / closed.length) * 100)}%` : "–", `of ${closed.length} closed trades won`);
    $("#pfOpen").innerHTML = S.paper.open.length
      ? `<table class="pos"><thead><tr><th>Trade</th><th>From</th><th>Entry</th><th>Now</th><th>Size</th><th>P&L</th><th></th></tr></thead><tbody>${S.paper.open.map((p) => {
          const v = value(p);
          return `<tr><td><b>${esc(p.symbol)}</b> <span class="pill ${p.dir}">${p.dir}</span></td><td data-l="From">${esc(p.trader.name)}</td><td data-l="Entry">${price(p.entry)}</td><td data-l="Now">${price(v.now)}</td><td data-l="Size">${usd(p.size)}</td><td class="${signed(v.pnl)}"><b>${usd(v.pnl, 2)}</b> (${pct(v.ch)})</td><td><button class="btn ghost sm" data-close="${p.id}">Close</button></td></tr>`;
        }).join("")}</tbody></table><p class="small muted">Stop loss ${S.rules.sl ? `${S.rules.sl}%` : "off"}, take profit ${S.rules.tp ? `${S.rules.tp}%` : "off"}, checked every minute on Centaur’s latest price. When the trader exits, your trade closes too.</p>`
      : `<div class="empty">No open trades yet. When a fresh call passes your rules, the bot copies it here. You can also press “Copy anyway” on any open call in Signals.</div>`;
    $("#pfClosed").innerHTML = closed.length
      ? `<table class="pos"><thead><tr><th>Trade</th><th>Why it closed</th><th>Entry → exit</th><th>P&L</th></tr></thead><tbody>${closed.slice(0, 30).map((c) => `<tr><td><b>${esc(c.symbol)}</b> <span class="pill ${c.dir}">${c.dir}</span></td><td data-l="Why">${esc(c.reason)}</td><td data-l="Price">${price(c.entry)} → ${price(c.exit)}</td><td class="${signed(c.pnl)}"><b>${usd(c.pnl, 2)}</b> (${pct(c.ch)})</td></tr>`).join("")}</tbody></table>`
      : `<p class="muted small">None yet.</p>`;
    $("#pfReset").innerHTML = `<button class="link small" id="paperReset">Reset practice money to $10,000</button>`;
  }

  function renderLast() {
    const el = $("#botLast");
    if (!el) return;
    const l = S.log[0];
    el.innerHTML = l ? `<span class="muted">Latest ·</span> ${esc(l.text)} <button class="link small" data-tab="activity">Bot log</button>` : "";
  }
  function renderLog() {
    renderLast();
    const icon = { check: "↻", copy: "+", close: "✓", skip: "–", err: "!", live: "⚡", rule: "⚙", start: "▶" };
    const t = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    $("#log").innerHTML = S.log.length
      ? S.log.map((l) => `<li class="${l.kind}"><time>${t(l.at)}</time><span class="ic">${icon[l.kind] || "·"}</span><span>${esc(l.text)}${l.n > 1 ? ` <span class="muted small">(×${l.n})</span>` : ""}</span></li>`).join("")
      : `<li><span></span><span></span><span class="muted">Nothing yet.</span></li>`;
  }

  /* ---------- Team ---------- */
  let lastTeamStats = null;
  const card = (id) => S.cards[id] || teamData?.team.find((t) => t.id === id) || teamData?.bench.find((t) => t.id === id);
  function teamRows(el, benchEl) {
    el.innerHTML = S.team.map(card).filter(Boolean).map((t) => traderCard(t, `<button class="btn ghost sm" data-rm="${t.id}" aria-label="Remove ${esc(t.name)}">Remove</button>`)).join("") || `<div class="empty">Your team is empty. Add traders below.</div>`;
    const bench = [...(teamData?.team || []), ...(teamData?.bench || [])].filter((t) => !S.team.includes(t.id));
    benchEl.innerHTML = bench.map((t) => traderCard(t, `<button class="btn sm" data-add="${t.id}">Add</button>`)).join("");
  }
  async function teamCheck(statsEl, sameEl) {
    if (!S.team.length) { if (statsEl) statsEl.innerHTML = ""; if (sameEl) sameEl.innerHTML = ""; return; }
    try {
      const d = await get(`/api/team?ids=${S.team.join(",")}`);
      for (const t of d.team) S.cards[t.id] = t;
      save();
      const p = d.past90.team, e = d.past90.everyone;
      lastTeamStats = { winRate: p.winRate, trades: p.trades, everyoneWin: e.winRate };
      if (statsEl)
        statsEl.innerHTML = `<div class="card soft"><h3>Your team over the last 90 days</h3><p class="small muted" style="margin:0 0 10px">$100 into each of their trades, held 7 days. Past results, not a promise.</p>
        <div class="stats s3">
          <div class="stat" style="padding:12px"><div class="n" style="font-size:24px;margin:0 0 4px">${p.winRate ?? "–"}%</div><p class="small" style="margin:0">of ${p.trades} trades won <span class="muted">(everyone: ${e.winRate}%)</span></p></div>
          <div class="stat" style="padding:12px"><div class="n ${signed(p.avgReturn)}" style="font-size:24px;margin:0 0 4px">${pct(p.avgReturn)}</div><p class="small" style="margin:0">average per trade <span class="muted">(everyone: ${pct(e.avgReturn)})</span></p></div>
          <div class="stat" style="padding:12px"><div class="n" style="font-size:24px;margin:0 0 4px">${p.weeksUp ?? "–"}%</div><p class="small" style="margin:0">of weeks in profit <span class="muted">(everyone: ${e.weeksUp}%)</span></p></div>
        </div><p style="margin:14px 0 0"><button class="btn sm" id="shareTeam">Share my team on X</button></p></div>`;
      if (sameEl)
        sameEl.innerHTML = d.sameBets.length
          ? `<div class="warn"><b>Same-bet warning:</b> ${d.sameBets.map((x) => `${esc(x.aName)} and ${esc(x.bName)} share ${x.overlap}% of their bets`).join("; ")}. Two traders making the same bets are really one bet. Centaur found independent teams lose far less in bad weeks.</div>`
          : `<div class="ok">✓ <b>${p.winRate}%</b> of this team’s ${p.trades} trades won in the last 90 days (everyone: ${e.winRate}%). No two of them make the same bets.</div>`;
    } catch (err) {
      if (statsEl) statsEl.innerHTML = `<p class="small r">${esc(err.message)}</p>`;
    }
  }
  function teamChanged() {
    save();
    if (!$("#ob").hidden) { teamRows($("#obTeam"), $("#obBench")); teamCheck(null, $("#obSame")); }
    else { teamRows($("#teamList"), $("#teamBench")); teamCheck($("#teamStats"), $("#teamSame")); machine($("#dashMachine")); tick(); }
  }

  /* ---------- Onboarding ---------- */
  let step = 1;
  const NEXT = { 1: "Next: your rules →", 2: "Next: how to run →", 3: "Start my bot ▶" };
  function showStep(n, keepScroll) {
    step = n;
    document.querySelectorAll("#ob [data-step]").forEach((s) => (s.hidden = Number(s.dataset.step) !== n));
    document.querySelectorAll(".progress i").forEach((i, k) => i.classList.toggle("on", k < n));
    $("#obNext").textContent = NEXT[n];
    $("#obNext").className = n === 3 ? "btn go" : "btn";
    $("#obBack").textContent = n === 1 ? "Skip: use recommended" : "← Back";
    $("#obHint").innerHTML = n === 1 ? `<b>${S.team.length}</b> traders on your team` : n === 3 ? (S.mode === "live" ? (liveReady() ? "Live trading ready" : "Finish the 3 steps above, or pick Practice") : "Practice: $10,000, nothing to connect") : $("#obHint").innerHTML;
    if (n === 2 && !keepScroll) machine($("#obMachine"));
    if (!keepScroll) window.scrollTo({ top: 0 });
  }
  function startOnboarding() {
    $("#ob").hidden = false;
    $("#dash").hidden = true;
    teamRows($("#obTeam"), $("#obBench"));
    teamCheck(null, $("#obSame"));
    rulesForm($("#obRules"), $("#obMachine"));
    showStep(1);
  }
  function finishOnboarding() {
    S.onboarded = true;
    S.bot = { on: true };
    log("start", `Bot started in ${S.mode === "live" ? `live mode (Hyperliquid ${S.net})` : "practice mode with $10,000"}. Rules: ${rulesText()}`);
    save();
    showDash();
  }

  /* ---------- Dashboard ---------- */
  function showTab(name) {
    document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === name));
    document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== name));
    if (name === "team") { teamRows($("#teamList"), $("#teamBench")); teamCheck($("#teamStats"), $("#teamSame")); }
    if (name === "rules") machine($("#dashMachine"));
  }
  function showDash() {
    $("#ob").hidden = true;
    $("#dash").hidden = false;
    rulesForm($("#dashRules"), null);
    renderAll();
    if (S.mode === "live") liveRefresh().then(renderAll);
    startLoop();
  }

  /* ---------- Events ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("button, a");
    if (!t) return;
    if (t.id === "obNext") {
      if (step === 1 && !S.team.length) return toast("Add at least one trader.");
      if (step < 3) return showStep(step + 1);
      if (S.mode === "live" && !liveReady()) return toast("Finish the three live steps, or choose Practice.");
      return finishOnboarding();
    }
    if (t.id === "obBack") { if (step === 1) { S.rules = { ...DEFAULT_RULES }; S.mode = "practice"; return finishOnboarding(); } return showStep(step - 1); }
    if (t.dataset.mode) {
      S.mode = t.dataset.mode; save();
      document.querySelectorAll("#modeChoice button").forEach((b) => b.setAttribute("aria-pressed", b === t));
      $("#obLive").hidden = S.mode !== "live";
      if (S.mode === "live") await liveSetup($("#obLive"), () => showStep(3, true));
      showStep(3, true);
    }
    if (t.dataset.rm) { S.team = S.team.filter((id) => id !== Number(t.dataset.rm)); teamChanged(); if (!$("#ob").hidden) showStep(1, true); }
    if (t.dataset.add) {
      const id = Number(t.dataset.add);
      if (S.team.length >= 20) return toast("A team can have up to 20 traders.");
      if (!S.team.includes(id)) S.team.push(id);
      const c = card(id); if (c) S.cards[id] = c;
      teamChanged(); if (!$("#ob").hidden) showStep(1, true);
    }
    if (t.id === "teamReset" && teamData) { S.team = teamData.team.map((x) => x.id); log("rule", "Team reset to Tawam’s pick"); teamChanged(); }
    if (t.dataset.tab) showTab(t.dataset.tab);
    if (t.dataset.f) {
      filter = t.dataset.f;
      document.querySelectorAll("#sigFilter button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === filter));
      renderSignals();
    }
    if (t.dataset.copy) {
      const s = sigs.find((x) => x.id === Number(t.dataset.copy));
      if (!s) return;
      if (S.mode === "practice") { if (paperOpen(s, "you")) toast(`Copied ${s.direction} ${s.asset.symbol} at ${price(s.price)} (practice)`); }
      else {
        if (!liveReady()) return goLive();
        if (!s.hl || s.hl.includes(":")) return window.open(hlUrl(s.hl || s.asset.symbol), "_blank", "noopener");
        t.disabled = true; t.textContent = "Sending…";
        try { const r = await liveOpen(s); toast(`Hyperliquid: ${r.summary}`, 5000); await liveRefresh(); }
        catch (err) { log("err", `Hyperliquid refused ${s.asset.symbol}: ${friendly(err.message)}`); toast(`Hyperliquid refused: ${friendly(err.message)}`, 6000); }
      }
      save(); renderAll();
    }
    if (t.dataset.close) { paperClose(t.dataset.close, "closed by you"); renderAll(); }
    if (t.dataset.lclose) {
      t.disabled = true;
      try { await loadHl(); const r = await hl.closePosition({ net: S.net, coin: t.dataset.lclose, wallet: S.wallet }); log("close", `Closed ${t.dataset.lclose} on Hyperliquid: ${r.summary}`); toast(`Hyperliquid: ${r.summary}`); await liveRefresh(); renderAll(); }
      catch (err) { toast(`Couldn’t close: ${friendly(err.message)}`, 6000); t.disabled = false; }
    }
    if (t.id === "paperReset") {
      const ok = await modal({ title: "Reset practice money?", body: `<p>Your practice balance goes back to $10,000 and practice trades are cleared. Your team and rules stay.</p>`, actions: [{ label: "Cancel", kind: "ghost", value: false }, { label: "Reset to $10,000", kind: "stop", value: true }] });
      if (ok) { S.paper = { cash: START_CASH, open: [], closed: [] }; S.taken = []; S.eqHist = []; log("rule", "Practice money reset to $10,000"); save(); renderAll(); tick(); }
    }
    if (t.id === "botBtn") { S.bot.on = !S.bot.on; log("start", S.bot.on ? "Bot started" : "Bot paused"); save(); renderTop(); renderLog(); if (S.bot.on) tick(); }
    if (t.id === "checkNow") tick(true);
    if (t.id === "alertBtn") toggleAlerts();
    if (t.id === "shareTeam") shareTeam(lastTeamStats);
    if (t.dataset.setmode) {
      if (t.dataset.setmode === S.mode) return;
      if (t.dataset.setmode === "live") return goLive();
      S.mode = "practice"; save(); log("live", "Switched to practice mode"); renderAll(); tick();
    }
    if (t.id === "restart") {
      const ok = await modal({ title: "Start over?", body: `<p>This clears your team, rules, practice trades and bot log in this browser. Live positions on Hyperliquid are not touched.</p>`, actions: [{ label: "Cancel", kind: "ghost", value: false }, { label: "Start over", kind: "stop", value: true }] });
      if (ok) { localStorage.removeItem(KEY); location.reload(); }
    }
  });

  /* ---------- Boot ---------- */
  (async function boot() {
    const msgs = ["Reading 90 days of trades from Centaur…", "Scoring every trader on wins and first calls…", "Dropping traders who make the same bets…", "Picking your team…"];
    let i = 0;
    const iv = setInterval(() => ($("#bootMsg").textContent = msgs[++i % msgs.length]), 1600);
    try {
      teamData = await get("/api/team");
      for (const t of [...teamData.team, ...teamData.bench]) S.cards[t.id] ??= t;
      if (!S.team.length) S.team = teamData.team.map((t) => t.id);
      save();
      clearInterval(iv);
      $("#boot").hidden = true;
      $("#teamLede").textContent = `Picked from ${teamData.positions.toLocaleString()} real trades by ${teamData.traders} traders on X and Telegram: high win rates, many first calls, and no two making the same bets.`;
      if (S.onboarded) showDash();
      else startOnboarding();
    } catch (e) {
      clearInterval(iv);
      $("#bootMsg").innerHTML = `<span class="r">${esc(e.message)}</span> <button class="link" onclick="location.reload()">Try again</button>`;
    }
  })();
})();
