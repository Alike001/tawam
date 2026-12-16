// Tawam app: onboarding -> team, rules, mode -> a bot that copies the team's fresh calls.
// Practice mode keeps everything in this browser. Live mode signs Hyperliquid orders in this browser.
(function () {
  const { $, esc, get, signalCard, traderCard, usd, pct, price, ago, hoursOld, hlUrl, toast, signed } = window.T;
  const KEY = "tawam.v1";
  const START_CASH = 10000;
  const DEFAULT_RULES = { dir: "both", firstOnly: false, maxAgeH: 6, sizePct: 2, sl: 8, tp: 0, maxOpen: 8 };
  const POLL_MS = 60 * 1000;

  let S = load();
  let teamData = null; // /api/team for the default pick (team, bench, race)
  let sigs = []; // latest signals
  let pricesNow = {}; // assetId -> price
  let live = null; // live account snapshot from Hyperliquid
  let hl = null; // Hyperliquid module, loaded only in live mode
  let filter = "pass";
  let lastCheck = 0;
  let timer = null;
  let lastTeamStats = null;

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1) return s;
    } catch {}
    return fresh();
  }
  function fresh() {
    return { v: 1, onboarded: false, team: [], cards: {}, rules: { ...DEFAULT_RULES }, mode: "practice", net: "testnet", bot: { on: true, since: Date.now() }, paper: { cash: START_CASH, open: [], closed: [] }, taken: [] };
  }
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));

  /* ---------- Rules ---------- */
  const RULES = [
    { k: "dir", q: "Which trades?", why: "Shorts made money while the market fell this autumn. Longs-only would have lost.", opts: [["both", "Longs and shorts"], ["long", "Longs only"], ["short", "Shorts only"]] },
    { k: "maxAgeH", q: "Skip calls older than", why: "Centaur: copying within 6 hours lost 1.2% at 30 days; 6 to 24 hours late lost 3.2%.", opts: [[1, "1 hour"], [6, "6 hours"], [24, "24 hours"], [72, "3 days"]] },
    { k: "firstOnly", q: "Only copy first calls?", why: "A first call means no other tracked trader made the same call in the 24 hours before.", opts: [[false, "Copy all"], [true, "First calls only"]] },
    { k: "sizePct", q: "Size of each trade", why: "Share of your balance per trade. Small sizes survive losing streaks.", opts: [[1, "1%"], [2, "2%"], [5, "5%"], [10, "10%"]] },
    { k: "sl", q: "Stop loss", why: "Close a trade when it’s down this much.", opts: [[5, "5%"], [8, "8%"], [15, "15%"], [0, "None"]] },
    { k: "tp", q: "Take profit", why: "Close a trade when it’s up this much. “None” rides until the trader exits.", opts: [[0, "None"], [10, "10%"], [20, "20%"], [50, "50%"]] },
    { k: "maxOpen", q: "Most trades open at once", why: "Stops the bot piling into one busy day.", opts: [[5, "5"], [8, "8"], [15, "15"]] },
  ];
  function rulesForm(el) {
    el.innerHTML = RULES.map(
      (r) => `<div class="rule"><div class="q">${esc(r.q)}</div><p class="why">${esc(r.why)}</p><div class="seg" data-k="${r.k}">${r.opts
        .map(([v, l]) => `<button type="button" data-v='${JSON.stringify(v)}' aria-pressed="${S.rules[r.k] === v}">${esc(l)}</button>`)
        .join("")}</div></div>`
    ).join("");
    el.onclick = (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      const k = b.parentElement.dataset.k;
      S.rules[k] = JSON.parse(b.dataset.v);
      save();
      b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      if (S.onboarded) renderAll();
    };
  }

  // Does this call pass the rules? Returns { ok, why }.
  function verdict(s) {
    const r = S.rules;
    if (S.taken.includes(s.id)) return { ok: false, why: "Already copied", taken: true };
    if (!s.open) return { ok: false, why: "The trader already closed this trade" };
    if (r.dir !== "both" && s.direction !== r.dir) return { ok: false, why: `Your rules copy ${r.dir}s only` };
    if (r.firstOnly && !s.first) return { ok: false, why: "A copy of another trader’s call, not a first call" };
    const age = hoursOld(s.openedAt);
    if (age > r.maxAgeH) return { ok: false, why: `Called ${ago(s.openedAt)}: older than your ${r.maxAgeH}h limit` };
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
  const openCount = () => (S.mode === "live" ? live?.positions?.length || 0 : S.paper.open.length);

  function paperOpen(s) {
    const size = Math.min(S.paper.cash, (paperEquity() * S.rules.sizePct) / 100);
    if (size < 1) return toast("Not enough practice cash. Close a trade or reset.");
    S.paper.cash -= size;
    S.paper.open.push({
      id: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`, sigId: s.id, assetId: s.asset.id, symbol: s.asset.symbol, logo: s.asset.logo,
      dir: s.direction, entry: s.price, last: s.price, size, at: Date.now(), trader: { name: s.trader.name, handle: s.trader.handle },
      sl: S.rules.sl, tp: S.rules.tp, hl: s.hl,
    });
    S.taken.push(s.id);
    save();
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
    save();
  }
  // Stop loss, take profit, and "when the trader exits, you exit".
  function paperRisk() {
    const notes = [];
    for (const p of [...S.paper.open]) {
      const v = value(p);
      const sig = sigs.find((s) => s.id === p.sigId);
      if (p.sl && v.ch <= -p.sl) { paperClose(p.id, `Stop loss ${p.sl}%`); notes.push(`${p.symbol}: stop loss hit`); }
      else if (p.tp && v.ch >= p.tp) { paperClose(p.id, `Take profit ${p.tp}%`); notes.push(`${p.symbol}: take profit hit`); }
      else if (sig && !sig.open) { paperClose(p.id, `${p.trader.name} exited`); notes.push(`${p.symbol}: ${p.trader.name} exited, so did you`); }
    }
    if (notes.length) toast(notes.join(" · "), 5000);
  }

  /* ---------- Live (Hyperliquid) ---------- */
  async function loadHl() {
    if (!hl) hl = await import("/hl.js");
    return hl;
  }
  async function liveRefresh() {
    try {
      await loadHl();
      live = await hl.account(S.net, S.wallet);
    } catch (e) {
      live = { error: e.message, positions: [] };
    }
  }
  async function liveOpen(s) {
    await loadHl();
    const eq = live?.equity || 0;
    const usdSize = Math.max(11, (eq * S.rules.sizePct) / 100);
    const res = await hl.marketOrder({ net: S.net, wallet: S.wallet, coin: s.hl, isBuy: s.direction === "long", usd: usdSize, slPct: S.rules.sl, tpPct: S.rules.tp });
    S.taken.push(s.id);
    (S.liveLog ||= []).unshift({ at: Date.now(), sigId: s.id, symbol: s.asset.symbol, dir: s.direction, coin: s.hl, usd: usdSize, trader: s.trader.name, result: res.summary });
    save();
    return res;
  }

  /* ---------- Alerts ---------- */
  // Browser notification for every fresh call from the team (works while this tab is open).
  function alertCall(s, copied) {
    if (!S.alerts || !("Notification" in window) || Notification.permission !== "granted") return;
    const seen = (S.alerted ||= []);
    if (seen.includes(s.id)) return;
    seen.push(s.id);
    S.alerted = seen.slice(-300);
    try {
      new Notification(`${s.trader.name}: ${s.direction} ${s.asset.symbol}`, {
        body: `${copied ? "Copied by your bot. " : ""}${s.first ? "First call. " : ""}Price ${price(s.price)}. ${s.record ? `${s.record.winRate}% wins in ${s.record.scored} trades.` : ""}`,
        icon: "/favicon.svg",
        tag: `tawam-${s.id}`,
      });
    } catch {}
  }

  /* ---------- Bot loop ---------- */
  async function tick(manual) {
    try {
      const ids = S.team.join(",");
      const d = await get(`/api/signals?ids=${ids}&hours=168`);
      sigs = d.signals;
      const held = S.paper.open.map((p) => p.assetId);
      if (held.length) {
        const pr = await get(`/api/prices?assets=${[...new Set(held)].join(",")}`);
        pricesNow = Object.fromEntries(Object.entries(pr.prices).map(([k, v]) => [Number(k), v]));
        for (const p of S.paper.open) if (pricesNow[p.assetId] != null) p.last = pricesNow[p.assetId];
      }
      if (S.mode === "live") await liveRefresh();
      else paperRisk();
      for (const s of sigs) if (hoursOld(s.openedAt) <= 1 && !S.bot.on) alertCall(s, false);
      if (S.bot.on) {
        for (const s of sigs) {
          const v = verdict(s);
          if (!v.ok) { if (hoursOld(s.openedAt) <= 1) alertCall(s, false); continue; }
          alertCall(s, true);
          if (S.mode === "practice") {
            paperOpen(s);
            toast(`Copied ${s.direction} ${s.asset.symbol} from ${s.trader.name}`, 4500);
          } else if (S.wallet && S.agentOk) {
            try {
              await liveOpen(s);
              toast(`Live order sent: ${s.direction} ${s.asset.symbol}`, 4500);
            } catch (e) {
              S.taken.push(s.id);
              save();
              toast(`Hyperliquid refused ${s.asset.symbol}: ${e.message}`, 6000);
            }
          }
        }
      }
      lastCheck = Date.now();
      save();
      renderAll();
    } catch (e) {
      if (manual) toast(e.message);
      $("#botSub").textContent = `Couldn’t reach data: ${e.message} Retrying…`;
    }
  }
  function startLoop() {
    clearInterval(timer);
    tick();
    timer = setInterval(tick, POLL_MS);
    setInterval(() => lastCheck && ($("#botSub").textContent = botSub()), 5000);
  }
  async function toggleAlerts() {
    if (!("Notification" in window)) return toast("This browser can’t show notifications.");
    if (!S.alerts) {
      const p = await Notification.requestPermission();
      if (p !== "granted") return toast("Notifications are blocked for this site in your browser settings.");
      S.alerts = true;
      toast("Alerts on: you’ll get a ping when your team makes a fresh call.");
    } else {
      S.alerts = false;
      toast("Alerts off.");
    }
    save();
    renderTop();
  }
  function shareTeam(stats) {
    const names = S.team.map((id) => card(id)).filter(Boolean).map((t) => (t.platform === "X" && t.handle ? `@${t.handle}` : t.name));
    const r = teamData?.race;
    const lines = [
      `My trading team, picked from ${teamData?.traders || "340+"} traders on X and Telegram by @centaur_io data:`,
      names.slice(0, 8).join(" "),
      stats ? `${stats.winRate}% of their ${stats.trades} trades won in 90 days (everyone: ${stats.everyoneWin}%).` : "",
      r ? `Leaderboard stars turned $1,000 into $${r.stars.equity.end} in 6 weeks. A Tawam team: $${r.team.equity.end}.` : "",
      "Build yours:",
    ].filter(Boolean);
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(lines.join("\n"))}&url=${encodeURIComponent(location.origin)}`, "_blank", "noopener");
  }

  const botSub = () => `Watching ${S.team.length} traders · checked ${Math.round((Date.now() - lastCheck) / 1000)}s ago · checks every minute`;

  /* ---------- Rendering ---------- */
  function renderAll() {
    renderTop();
    renderSignals();
    renderPortfolio();
    renderTeam();
  }

  function renderTop() {
    const pill = $("#modePill");
    if (S.mode === "live") {
      pill.innerHTML = `<span class="dot"></span>Live · Hyperliquid ${S.net === "mainnet" ? "mainnet" : "testnet"}`;
      const eq = live?.equity;
      $("#equity").textContent = eq != null ? usd(eq, 2) : "–";
      $("#pnl").innerHTML = live?.error ? `<span class="r">${esc(live.error)}</span>` : `<span class="muted">${esc(short(S.wallet))}</span>`;
    } else {
      pill.innerHTML = `Practice mode`;
      const eq = paperEquity();
      const ch = eq - START_CASH;
      $("#equity").textContent = usd(eq, 2);
      $("#pnl").innerHTML = `<span class="${signed(ch)}">${ch >= 0 ? "+" : "−"}${usd(Math.abs(ch), 2)} (${pct((ch / START_CASH) * 100, 2)})</span> <span class="muted">since start</span>`;
    }
    $("#botDot").className = `dot${S.bot.on ? "" : " off"}`;
    $("#botText").textContent = S.bot.on ? "Bot is running" : "Bot is paused";
    $("#botBtn").textContent = S.bot.on ? "Pause bot" : "Start bot";
    $("#botBtn").className = S.bot.on ? "btn sm stop" : "btn sm go";
    $("#botSub").textContent = lastCheck ? botSub() : "Checking your team’s calls…";
    $("#alertBtn").textContent = S.alerts ? "🔔 Alerts on" : "🔔 Get alerts";
    $("#alertBtn").setAttribute("aria-pressed", !!S.alerts);
    $("#cPos").textContent = S.mode === "live" ? live?.positions?.length || 0 : S.paper.open.length;
  }

  function renderSignals() {
    const withV = sigs.map((s) => ({ s, v: verdict(s) }));
    const passing = withV.filter((x) => x.v.ok);
    $("#cSig").textContent = passing.length;
    const list = filter === "pass" ? passing : withV;
    if (!sigs.length) {
      $("#sigList").innerHTML = `<div class="empty">${lastCheck ? "No calls from your team in the last 7 days. Add more traders in the Team tab." : "Loading your team’s calls…"}</div>`;
      return;
    }
    let head = "";
    let show = list;
    if (!list.length) {
      const taken = withV.filter((x) => x.v.taken).length;
      head = `<div class="empty" style="padding:24px 20px"><p style="margin:0 0 6px"><b>Nothing new passes your rules right now.</b></p><p class="small" style="margin:0">${taken ? `${taken} call${taken > 1 ? "s" : ""} already copied. ` : ""}Good traders post a few calls a week, so your bot waits. It checks every minute and copies the moment a fresh call passes.</p></div><h3 style="margin:22px 0 4px">Your team’s recent calls</h3><p class="small muted" style="margin:0 0 12px">Each shows why the bot skipped it. You can still copy any open one yourself.</p>`;
      show = withV;
    }
    $("#sigList").innerHTML = head + show
      .map(({ s, v }) => {
        const vb = v.ok ? `<div class="verdict g">✓ ${esc(v.why)}</div>` : `<div class="verdict muted">✕ ${esc(v.why)}</div>`;
        let acts = "";
        if (v.ok) acts += `<button class="btn go sm" data-copy="${s.id}">${S.mode === "live" ? "Trade now on Hyperliquid" : "Copy in practice"}</button>`;
        else if (!v.taken && s.open && s.price != null) acts += `<button class="btn ghost sm" data-copy="${s.id}" data-force="1">Copy anyway</button>`;
        if (s.hl) acts += `<a class="btn ghost sm" href="${hlUrl(s.hl)}" target="_blank" rel="noopener">Open on Hyperliquid ↗</a>`;
        return signalCard(s, { cls: v.ok ? "pass" : "", verdict: vb, actions: acts });
      })
      .join("");
  }

  function renderPortfolio() {
    if (S.mode === "live") return renderLivePortfolio();
    const eq = paperEquity();
    const closed = S.paper.closed;
    const won = closed.filter((c) => c.pnl > 0).length;
    const openPnl = S.paper.open.reduce((a, p) => a + value(p).pnl, 0);
    const closedPnl = closed.reduce((a, c) => a + c.pnl, 0);
    const st = (n, l, cls = "") => `<div class="stat" style="padding:14px"><div class="n ${cls}" style="font-size:24px;margin:0 0 4px">${n}</div><p class="small" style="margin:0">${l}</p></div>`;
    $("#pfStats").innerHTML =
      st(usd(eq, 0), "Practice balance") + st(usd(openPnl, 2), "Open P&L", signed(openPnl)) + st(usd(closedPnl, 2), "Closed P&L", signed(closedPnl)) + st(closed.length ? `${Math.round((won / closed.length) * 100)}%` : "–", `${closed.length} closed trades won`);
    $("#pfOpen").innerHTML = S.paper.open.length
      ? `<table class="pos"><thead><tr><th>Trade</th><th>From</th><th>Entry</th><th>Now</th><th>Size</th><th>P&L</th><th></th></tr></thead><tbody>${S.paper.open
          .map((p) => {
            const v = value(p);
            return `<tr><td><b>${esc(p.symbol)}</b> <span class="pill ${p.dir}">${p.dir}</span></td><td data-l="From">${esc(p.trader.name)}</td><td data-l="Entry">${price(p.entry)}</td><td data-l="Now">${price(v.now)}</td><td data-l="Size">${usd(p.size)}</td><td class="${signed(v.pnl)}"><b>${usd(v.pnl, 2)}</b> (${pct(v.ch)})</td><td><button class="btn ghost sm" data-close="${p.id}">Close</button></td></tr>`;
          })
          .join("")}</tbody></table><p class="small muted">Stop loss and take profit are checked every minute against Centaur’s latest price. When the trader exits, your trade closes too.</p>`
      : `<div class="empty">No open trades yet. When a fresh call passes your rules, the bot copies it here.</div>`;
    $("#pfClosed").innerHTML = closed.length
      ? `<table class="pos"><thead><tr><th>Trade</th><th>Why it closed</th><th>Entry → exit</th><th>P&L</th></tr></thead><tbody>${closed
          .slice(0, 30)
          .map((c) => `<tr><td><b>${esc(c.symbol)}</b> <span class="pill ${c.dir}">${c.dir}</span></td><td data-l="Why">${esc(c.reason)}</td><td data-l="Price">${price(c.entry)} → ${price(c.exit)}</td><td class="${signed(c.pnl)}"><b>${usd(c.pnl, 2)}</b> (${pct(c.ch)})</td></tr>`)
          .join("")}</tbody></table>`
      : `<p class="muted small">None yet.</p>`;
    $("#pfReset").innerHTML = `<button class="link small" id="paperReset">Reset practice money to $10,000</button>`;
  }

  function renderLivePortfolio() {
    const ps = live?.positions || [];
    const st = (n, l, cls = "") => `<div class="stat" style="padding:14px"><div class="n ${cls}" style="font-size:24px;margin:0 0 4px">${n}</div><p class="small" style="margin:0">${l}</p></div>`;
    const upnl = ps.reduce((a, p) => a + p.pnl, 0);
    $("#pfStats").innerHTML = st(live?.equity != null ? usd(live.equity, 2) : "–", "Account value") + st(usd(upnl, 2), "Open P&L", signed(upnl)) + st(ps.length, "Open positions") + st((S.liveLog || []).length, "Orders by Tawam");
    $("#pfOpen").innerHTML = ps.length
      ? `<table class="pos"><thead><tr><th>Market</th><th>Size</th><th>Entry</th><th>P&L</th><th></th></tr></thead><tbody>${ps
          .map((p) => `<tr><td><b>${esc(p.coin)}</b> <span class="pill ${p.size > 0 ? "long" : "short"}">${p.size > 0 ? "long" : "short"}</span></td><td data-l="Size">${Math.abs(p.size)}</td><td data-l="Entry">${price(p.entry)}</td><td class="${signed(p.pnl)}"><b>${usd(p.pnl, 2)}</b></td><td><button class="btn ghost sm" data-lclose="${esc(p.coin)}">Close</button></td></tr>`)
          .join("")}</tbody></table>`
      : `<div class="empty">No open positions on Hyperliquid.</div>`;
    $("#pfClosed").innerHTML = (S.liveLog || []).length
      ? `<table class="pos"><thead><tr><th>Order</th><th>From</th><th>Size</th><th>Result</th></tr></thead><tbody>${S.liveLog
          .slice(0, 30)
          .map((o) => `<tr><td><b>${esc(o.symbol)}</b> <span class="pill ${o.dir}">${o.dir}</span></td><td data-l="From">${esc(o.trader)}</td><td data-l="Size">${usd(o.usd)}</td><td data-l="Result">${esc(o.result || "")}</td></tr>`)
          .join("")}</tbody></table>`
      : `<p class="muted small">No orders yet.</p>`;
    $("#pfReset").innerHTML = `<a class="small" href="https://app.hyperliquid.xyz${S.net === "testnet" ? "/testnet" : ""}/portfolio" target="_blank" rel="noopener">Open your Hyperliquid account ↗</a>`;
  }

  /* ---------- Team ---------- */
  const card = (id) => S.cards[id] || teamData?.team.find((t) => t.id === id) || teamData?.bench.find((t) => t.id === id);
  function teamRows(el, benchEl, sameEl) {
    el.innerHTML = S.team.map((id) => card(id)).filter(Boolean).map((t) => traderCard(t, `<button class="btn ghost sm" data-rm="${t.id}" aria-label="Remove ${esc(t.name)}">Remove</button>`)).join("") || `<div class="empty">Your team is empty. Add traders below.</div>`;
    const bench = [...(teamData?.team || []), ...(teamData?.bench || [])].filter((t) => !S.team.includes(t.id));
    benchEl.innerHTML = bench.map((t) => traderCard(t, `<button class="btn sm" data-add="${t.id}">Add</button>`)).join("");
    // same-bet warning, from overlap reported by the server for this exact team
    if (sameEl) sameEl.innerHTML = "";
  }
  async function renderTeam() {
    teamRows($("#teamList"), $("#teamBench"), null);
  }
  async function teamCheck(el, sameEl) {
    if (!S.team.length) return (el.innerHTML = "");
    try {
      const d = await get(`/api/team?ids=${S.team.join(",")}`);
      for (const t of d.team) S.cards[t.id] = t;
      save();
      const p = d.past90.team, e = d.past90.everyone;
      lastTeamStats = { winRate: p.winRate, trades: p.trades, everyoneWin: e.winRate };
      el.innerHTML = `<div class="card soft"><h3>Your team over the last 90 days</h3><p class="small muted" style="margin:0 0 10px">$100 into each of their trades, held 7 days. Past results, not a promise.</p>
        <div class="stats s3">
          <div class="stat" style="padding:12px"><div class="n" style="font-size:24px;margin:0 0 4px">${p.winRate ?? "–"}%</div><p class="small" style="margin:0">of ${p.trades} trades won <span class="muted">(everyone: ${e.winRate}%)</span></p></div>
          <div class="stat" style="padding:12px"><div class="n ${signed(p.avgReturn)}" style="font-size:24px;margin:0 0 4px">${pct(p.avgReturn)}</div><p class="small" style="margin:0">average per trade <span class="muted">(everyone: ${pct(e.avgReturn)})</span></p></div>
          <div class="stat" style="padding:12px"><div class="n" style="font-size:24px;margin:0 0 4px">${p.weeksUp ?? "–"}%</div><p class="small" style="margin:0">of weeks in profit <span class="muted">(everyone: ${e.weeksUp}%)</span></p></div>
        </div><p style="margin:14px 0 0"><button class="btn sm" id="shareTeam">Share my team on X</button></p></div>`;
      if (sameEl)
        sameEl.innerHTML = d.sameBets.length
          ? `<div class="warn"><b>Same-bet warning.</b> ${d.sameBets.map((x) => `${esc(x.aName)} and ${esc(x.bName)} share ${x.overlap}% of their bets`).join("; ")}. Two traders making the same bets are really one bet: Centaur found teams of independent traders lose far less in bad weeks.</div>`
          : `<div class="ok">✓ No two traders on your team make the same bets.</div>`;
      teamRows($("#teamList"), $("#teamBench"), null);
      if (!$("#ob").hidden) teamRows($("#obTeam"), $("#obBench"), null);
    } catch (e) {
      el.innerHTML = `<p class="small r">${esc(e.message)}</p>`;
    }
  }

  /* ---------- Mode / live setup ---------- */
  const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
  function liveSetup(el, onReady) {
    const step = (n, done, html) => `<div class="rule"><div class="q">${done ? "✓" : n}. ${html}</div></div>`;
    const draw = () => {
      el.innerHTML = `<div class="card soft">
        <div class="seg" data-k="net" style="margin-bottom:6px"><button type="button" data-net="testnet" aria-pressed="${S.net === "testnet"}">Testnet (play money)</button><button type="button" data-net="mainnet" aria-pressed="${S.net === "mainnet"}">Mainnet (real money)</button></div>
        ${S.net === "mainnet" ? `<div class="warn" style="margin:10px 0">Real money. Copying traders can lose money. Start small.</div>` : `<p class="small muted" style="margin:8px 0">Get free test USDC from <a href="https://app.hyperliquid-testnet.xyz/drip" target="_blank" rel="noopener">Hyperliquid’s testnet faucet</a> (it asks for an address that has used Hyperliquid mainnet).</p>`}
        ${step(1, !!S.wallet, S.wallet ? `Wallet connected: <span class="mono">${esc(short(S.wallet))}</span>` : `<button class="btn sm" id="hlConnect">Connect wallet</button> <span class="small muted">MetaMask, Rabby or any browser wallet</span>`)}
        ${step(2, !!S.agentOk, S.agentOk ? "Trading key approved. It can trade but can’t withdraw." : `<button class="btn sm" id="hlAgent" ${S.wallet ? "" : "disabled"}>Approve trading key</button> <span class="small muted">One signature. The key stays in this browser.</span>`)}
        <p class="small muted" id="hlMsg" style="margin:10px 0 0"></p>
      </div>`;
    };
    draw();
    el.onclick = async (e) => {
      const msg = (t, cls = "muted") => { const m = el.querySelector("#hlMsg"); if (m) { m.className = `small ${cls}`; m.textContent = t; } };
      try {
        if (e.target.dataset.net) { S.net = e.target.dataset.net; S.agentOk = false; save(); draw(); return; }
        if (e.target.id === "hlConnect") {
          msg("Opening your wallet…");
          await loadHl();
          S.wallet = await hl.connect();
          save(); draw(); onReady?.();
        }
        if (e.target.id === "hlAgent") {
          msg("Sign the approval in your wallet…");
          await loadHl();
          await hl.approveAgent(S.net, S.wallet);
          S.agentOk = true; save(); draw(); onReady?.();
          msg("Ready. Your bot can now place orders on Hyperliquid.", "g");
        }
      } catch (err) {
        msg(err.message || String(err), "r");
      }
    };
  }

  /* ---------- Onboarding ---------- */
  let step = 1;
  function showStep(n) {
    step = n;
    document.querySelectorAll("#ob [data-step]").forEach((s) => (s.hidden = Number(s.dataset.step) !== n));
    document.querySelectorAll(".progress i").forEach((i, k) => i.classList.toggle("on", k < n));
    window.scrollTo({ top: 0 });
  }
  function startOnboarding() {
    $("#ob").hidden = false;
    $("#dash").hidden = true;
    teamRows($("#obTeam"), $("#obBench"), null);
    teamCheck($("#obSame"), null).then(() => sameBetCheck($("#obSame")));
    rulesForm($("#obRules"));
    showStep(1);
  }
  async function sameBetCheck(el) {
    try {
      const d = await get(`/api/team?ids=${S.team.join(",")}`);
      el.innerHTML = d.sameBets.length
        ? `<div class="warn"><b>Same-bet warning.</b> ${d.sameBets.map((x) => `${esc(x.aName)} and ${esc(x.bName)} share ${x.overlap}% of their bets`).join("; ")}.</div>`
        : `<div class="ok">✓ ${d.past90.team.winRate}% of this team’s ${d.past90.team.trades} trades won in the last 90 days (everyone: ${d.past90.everyone.winRate}%). No two make the same bets.</div>`;
    } catch {}
  }
  function finishOnboarding() {
    S.onboarded = true;
    S.bot = { on: true, since: Date.now() };
    save();
    showDash();
  }

  /* ---------- Dashboard ---------- */
  function showTab(name) {
    document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === name));
    document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== name));
    if (name === "team") teamCheck($("#teamStats"), $("#teamSame"));
  }
  function showDash() {
    $("#ob").hidden = true;
    $("#dash").hidden = false;
    $("#restart").hidden = false;
    rulesForm($("#dashRules"));
    renderMode();
    renderAll();
    startLoop();
  }
  function renderMode() {
    const el = $("#dashMode");
    el.innerHTML = `<h3>Mode</h3><div class="seg" style="margin:8px 0 12px"><button data-setmode="practice" aria-pressed="${S.mode === "practice"}">Practice</button><button data-setmode="live" aria-pressed="${S.mode === "live"}">Live on Hyperliquid</button></div><div id="dashLive"></div>`;
    if (S.mode === "live") liveSetup($("#dashLive"), () => tick());
  }

  /* ---------- Events ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("button, a");
    if (!t) return;
    if (t.matches("#ob [data-next]")) {
      if (step === 1 && !S.team.length) return toast("Add at least one trader.");
      showStep(step + 1);
    }
    if (t.matches("#ob [data-back]")) showStep(step - 1);
    if (t.id === "quick") { S.rules = { ...DEFAULT_RULES }; S.mode = "practice"; finishOnboarding(); }
    if (t.dataset.mode) {
      S.mode = t.dataset.mode; save();
      document.querySelectorAll("#modeChoice button").forEach((b) => b.setAttribute("aria-pressed", b === t));
      $("#liveSetup").hidden = S.mode !== "live";
      if (S.mode === "live") liveSetup($("#liveSetup"));
    }
    if (t.id === "start") {
      if (S.mode === "live" && !(S.wallet && S.agentOk)) return toast("Connect your wallet and approve the trading key first, or choose Practice.");
      finishOnboarding();
    }
    if (t.dataset.rm) {
      S.team = S.team.filter((id) => id !== Number(t.dataset.rm)); save();
      teamRows($("#obTeam"), $("#obBench"), null); renderTeam();
      if (!$("#ob").hidden) sameBetCheck($("#obSame")); else teamCheck($("#teamStats"), $("#teamSame"));
    }
    if (t.dataset.add) {
      const id = Number(t.dataset.add);
      if (S.team.length >= 20) return toast("A team can have up to 20 traders.");
      if (!S.team.includes(id)) S.team.push(id);
      const c = card(id); if (c) S.cards[id] = c;
      save();
      teamRows($("#obTeam"), $("#obBench"), null); renderTeam();
      if (!$("#ob").hidden) sameBetCheck($("#obSame")); else { teamCheck($("#teamStats"), $("#teamSame")); tick(); }
    }
    if (t.id === "teamReset" && teamData) { S.team = teamData.team.map((x) => x.id); save(); renderTeam(); teamCheck($("#teamStats"), $("#teamSame")); tick(); }
    if (t.dataset.tab) showTab(t.dataset.tab);
    if (t.dataset.f) {
      filter = t.dataset.f;
      document.querySelectorAll("#sigFilter button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === filter));
      renderSignals();
    }
    if (t.dataset.copy) {
      const s = sigs.find((x) => x.id === Number(t.dataset.copy));
      if (!s) return;
      if (S.mode === "practice") {
        paperOpen(s);
        toast(`Copied ${s.direction} ${s.asset.symbol} at ${price(s.price)} (practice)`);
      } else {
        if (!(S.wallet && S.agentOk)) { showTab("rules"); return toast("Connect your wallet and approve the trading key first."); }
        if (!s.hl || s.hl.includes(":")) return window.open(hlUrl(s.hl || s.asset.symbol), "_blank", "noopener");
        t.disabled = true; t.textContent = "Sending…";
        try { const r = await liveOpen(s); toast(`Hyperliquid: ${r.summary}`, 5000); await liveRefresh(); }
        catch (err) { toast(`Hyperliquid refused: ${err.message}`, 6000); }
      }
      renderAll();
    }
    if (t.dataset.close) { paperClose(t.dataset.close, "Closed by you"); renderAll(); }
    if (t.dataset.lclose) {
      t.disabled = true;
      try { await loadHl(); const r = await hl.closePosition({ net: S.net, coin: t.dataset.lclose, wallet: S.wallet }); toast(`Hyperliquid: ${r.summary}`); await liveRefresh(); renderAll(); }
      catch (err) { toast(`Couldn’t close: ${err.message}`, 6000); t.disabled = false; }
    }
    if (t.id === "paperReset" && confirm("Reset practice money to $10,000 and clear practice trades?")) { S.paper = { cash: START_CASH, open: [], closed: [] }; S.taken = []; save(); renderAll(); tick(); }
    if (t.id === "alertBtn") toggleAlerts();
    if (t.id === "shareTeam") shareTeam(lastTeamStats);
    if (t.id === "botBtn") { S.bot.on = !S.bot.on; if (S.bot.on) S.bot.since = Date.now(); save(); renderTop(); if (S.bot.on) tick(); }
    if (t.dataset.setmode) {
      S.mode = t.dataset.setmode; save(); renderMode(); renderAll();
      if (S.mode === "live") toast("Connect your wallet below to trade live.");
      tick();
    }
    if (t.id === "restart" && confirm("Start over? This clears your team, rules and practice trades in this browser.")) { localStorage.removeItem(KEY); location.reload(); }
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
      $("#teamLede").textContent = `Picked from ${teamData.positions.toLocaleString()} real trades by ${teamData.traders} traders: high win rates, many first calls, and no two making the same bets.`;
      if (S.onboarded) showDash();
      else startOnboarding();
    } catch (e) {
      clearInterval(iv);
      $("#bootMsg").innerHTML = `<span class="r">${esc(e.message)}</span> <button class="link" onclick="location.reload()">Try again</button>`;
    }
  })();
})();
