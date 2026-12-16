// Shared helpers for the landing page and the app. No frameworks: fast on any phone.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (sel, el = document) => el.querySelector(sel);

  async function get(url) {
    const r = await fetch(url);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Something went wrong. Try again.");
    return d;
  }

  function ago(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  }
  const hoursOld = (iso) => (Date.now() - new Date(iso)) / 36e5;

  function price(n) {
    if (n == null || !isFinite(n)) return "–";
    const a = Math.abs(n);
    const d = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
    return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const pct = (n, d = 1) => (n == null || !isFinite(n) ? "–" : `${n > 0 ? "+" : ""}${n.toFixed(d)}%`);
  const usd = (n, d = 0) => (n == null || !isFinite(n) ? "–" : `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`);
  const signed = (n) => (n > 0 ? "g" : n < 0 ? "r" : "");
  const date = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  function logo(a) {
    if (a?.logo) return `<img class="logo" src="${esc(a.logo)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'logo',textContent:'${esc((a.symbol || "?").slice(0, 3))}'}))">`;
    return `<span class="logo">${esc((a?.symbol || "?").slice(0, 3))}</span>`;
  }
  function avatar(p, cls = "av") {
    if (p?.avatar) return `<img class="${cls}" src="${esc(p.avatar)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
    return `<span class="${cls}"></span>`;
  }
  const handle = (p) => (p?.handle ? `@${esc(p.handle)}` : "");
  const platform = (p) => (p?.platform === "TELEGRAM" ? "Telegram" : p?.platform === "X" ? "X" : "");

  // Hyperliquid trade page for a market name like "BTC" or "xyz:NVDA"
  const hlUrl = (coin) => `https://app.hyperliquid.xyz/trade/${encodeURIComponent(coin)}`;

  // One signal card. `extra` lets the app add a verdict and its own buttons.
  function signalCard(s, extra = {}) {
    const dir = s.direction === "long" ? "Long" : "Short";
    const age = hoursOld(s.openedAt);
    const fresh = age <= 6 ? `<span class="pill first" title="Called under 6 hours ago">Fresh</span>` : "";
    const ageCls = age <= 6 ? "g" : age <= 24 ? "a" : "muted";
    const first = s.first
      ? `<span class="pill first" title="No other tracked trader made this call in the 24 hours before">★ First call</span>`
      : `<span class="pill copy" title="Another trader made this call first">Copy of ${esc(s.copyOf?.trader?.name || "another trader")}</span>`;
    const crowd = s.crowd
      ? `<div class="why">Proven traders right now: <b class="g">${s.crowd.provenWith} with</b> · <b class="r">${s.crowd.provenAgainst} against</b> <span class="muted">(${s.crowd.with + s.crowd.against} traders hold ${esc(s.asset.symbol)})</span></div>`
      : "";
    const rec = s.record ? `${s.record.winRate}% wins in ${s.record.scored} scored trades` : "";
    const quote = s.proof?.text ? `<p class="quote">“${esc(s.proof.text)}”</p>` : "";
    const ret = s.open ? `<b class="${signed(s.returnPct)}">${pct(s.returnPct)}</b>` : `<b class="muted">Closed</b>`;
    return `<article class="sig ${extra.cls || ""}" data-id="${s.id}">
      <div class="row1">
        <div class="asset">${logo(s.asset)} ${esc(s.asset.symbol)}</div>
        <span class="pill ${s.direction}">${dir}</span>${first}${fresh}
      </div>
      <div class="who">${avatar(s.trader)} <span><b>${esc(s.trader.name)}</b> ${handle(s.trader)} · ${platform(s.trader)}${rec ? ` · ${rec}` : ""}</span></div>
      <div class="nums">
        <div><span>Their entry</span><b>${price(s.entry)}</b></div>
        <div><span>Price now</span><b>${price(s.price)}</b></div>
        <div><span>Since their call</span>${ret}</div>
        <div><span>Called</span><b class="${ageCls}">${ago(s.openedAt)}</b></div>
      </div>
      ${quote}${crowd}
      ${extra.verdict || ""}
      <div class="acts">${extra.actions || ""}${s.proof?.url ? `<a class="btn ghost sm" href="${esc(s.proof.url)}" target="_blank" rel="noopener">See the post ↗</a>` : ""}</div>
    </article>`;
  }

  function traderCard(t, right = "") {
    return `<div class="tcard" data-id="${t.id}">
      ${avatar(t)}
      <div><div class="nm">${esc(t.name)} <span class="muted small">${handle(t)}${t.platform ? ` · ${platform(t)}` : ""}</span></div>
      <div class="meta"><span><b>${t.winRate}%</b> wins (${t.scored} scored)</span><span><b>${t.firstRate}%</b> first calls</span>${t.assets?.length ? `<span>${t.assets.map(esc).join(" · ")}</span>` : ""}</div></div>
      ${right}
    </div>`;
  }

  // Race chart: one line per group, value of $1,000 over time.
  function raceChart(el, groups) {
    const W = Math.max(330, Math.min(560, el.clientWidth || 560)), H = W < 420 ? 240 : 260, L = 44, R = 64, T = 14, B = 28;
    const all = groups.flatMap((g) => g.points);
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...ys, 1000), y1 = Math.max(...ys, 1000);
    const pad = (y1 - y0) * 0.08 || 20;
    y0 -= pad; y1 += pad;
    const X = (x) => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R);
    const Y = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
    const ticks = [];
    const step = Math.pow(10, Math.floor(Math.log10((y1 - y0) / 3)));
    const st = [1, 2, 5, 10].map((m) => m * step).find((s) => (y1 - y0) / s <= 5);
    for (let v = Math.ceil(y0 / st) * st; v <= y1; v += st) ticks.push(v);
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${groups.map((g) => `${g.label}: $1,000 became $${g.points.at(-1)[1]}`).join(". ")}">`;
    for (const v of ticks) svg += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 1000 ? "#15130e" : "#dcd4c3"}" stroke-width="${v === 1000 ? 1 : 1}" ${v === 1000 ? 'stroke-dasharray="3 4"' : ""}/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">$${v.toLocaleString()}</text>`;
    svg += `<text x="${L}" y="${H - 6}">${date(new Date(x0).toISOString())}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${date(new Date(x1).toISOString())}</text>`;
    const labels = [];
    for (const g of groups) {
      const d = g.points.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
      svg += `<path d="${d}" fill="none" stroke="${g.color}" stroke-width="${g.width || 2.5}" stroke-linejoin="round" stroke-linecap="round" ${g.dash ? `stroke-dasharray="${g.dash}"` : ""} class="ln"/>`;
      const last = g.points.at(-1);
      svg += `<circle cx="${X(last[0])}" cy="${Y(last[1])}" r="4" fill="${g.color}"/>`;
      labels.push({ y: Y(last[1]), x: X(last[0]), text: `$${last[1].toLocaleString()}`, color: g.color });
    }
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 15) labels[i].y = labels[i - 1].y + 15;
    for (const l of labels) svg += `<text x="${l.x + 8}" y="${l.y + 4}" style="fill:${l.color};font-weight:700;font-size:13px">${l.text}</text>`;
    svg += `</svg>`;
    el.innerHTML = svg;
    // draw-in animation (skipped when reduced motion is on)
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      el.querySelectorAll(".ln").forEach((p) => {
        const len = p.getTotalLength();
        p.style.strokeDasharray = p.getAttribute("stroke-dasharray") || `${len}`;
        if (!p.getAttribute("stroke-dasharray")) {
          p.style.strokeDashoffset = len;
          p.getBoundingClientRect();
          p.style.transition = "stroke-dashoffset 1.4s ease";
          p.style.strokeDashoffset = 0;
        }
      });
  }

  function toast(msg, ms = 3200) {
    let t = $("#toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  // In-page dialog (no browser pop-ups). Resolves with the chosen action's value.
  function modal({ title, body, actions = [{ label: "OK", value: true }] }) {
    return new Promise((resolve) => {
      const back = document.createElement("div");
      back.className = "modal-back";
      back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle"><h2 id="mTitle">${esc(title)}</h2><div class="mbody">${body || ""}</div><div class="acts">${actions
        .map((a, i) => `<button class="btn ${a.kind || ""}" data-i="${i}">${esc(a.label)}</button>`)
        .join("")}</div></div>`;
      const done = (v) => { back.remove(); document.removeEventListener("keydown", onKey); resolve(v); };
      const onKey = (e) => e.key === "Escape" && done(null);
      back.addEventListener("click", (e) => {
        if (e.target === back) return done(null);
        const b = e.target.closest("[data-i]");
        if (b) done(actions[Number(b.dataset.i)].value);
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(back);
      back.querySelector(".acts .btn:last-child")?.focus();
    });
  }

  // Tiny line chart for an equity history: [[t, value], ...]
  function spark(el, pts, base) {
    if (!el) return;
    if (!pts || pts.length < 2) { el.innerHTML = ""; return; }
    const W = 260, H = 56;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]).concat(base ?? []);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    // Never zoom in past ±1% of the start, so a few cents don't look like a crash.
    const pad = base ? base * 0.01 : 0;
    const y0 = Math.min(...ys, base != null ? base - pad : Infinity), y1 = Math.max(...ys, base != null ? base + pad : -Infinity);
    const X = (x) => ((x - x0) / (x1 - x0 || 1)) * (W - 4) + 2, Y = (y) => H - 3 - ((y - y0) / (y1 - y0 || 1)) * (H - 6);
    const up = pts.at(-1)[1] >= (base ?? pts[0][1]);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${base != null ? `<line x1="0" x2="${W}" y1="${Y(base)}" y2="${Y(base)}" stroke="#dcd4c3" stroke-dasharray="3 3"/>` : ""}<path d="${d}" fill="none" stroke="${up ? "#146c43" : "#b3261e"}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  }

  window.T = { esc, $, get, ago, hoursOld, price, pct, usd, signed, date, logo, avatar, handle, platform, hlUrl, signalCard, traderCard, raceChart, toast, modal, spark };
})();
