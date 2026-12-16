// Tawam front end. Plain JS, no framework, so it runs fast on any phone.
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MIN = 10;

  const picks = new Map(); // ticker -> "long" | "short"
  const known = new Map(); // ticker -> { name, logo }
  let order = [];
  let last = null;

  // ---------- picker ----------
  function chipHTML(t) {
    const k = known.get(t) || {};
    const dir = picks.get(t);
    const img = k.logo ? `<img src="${esc(k.logo)}" alt="" loading="lazy" width="22" height="22">` : `<span class="ph"></span>`;
    const tag = dir === "long" ? "▲ Bought" : dir === "short" ? "▼ Bet it falls" : "+";
    const label = `${t}${k.name && k.name !== t ? `, ${k.name}` : ""}: ${dir ? `you are ${dir}` : "not picked"}`;
    return `<button type="button" class="chip ${dir || ""}" data-t="${esc(t)}" aria-label="${esc(label)}">${img}<span>${esc(t)}</span><span class="tag">${tag}</span></button>`;
  }

  function renderChips() {
    $("#chips").innerHTML = order.map(chipHTML).join("");
    $("#picks").innerHTML = picks.size
      ? `<h4>Your picks</h4>` + [...picks].map(([t, d]) => {
          const k = known.get(t) || {};
          const img = k.logo ? `<img src="${esc(k.logo)}" alt="" width="24" height="24">` : `<span class="ph"></span>`;
          return `<div class="pick">${img}<b>${esc(t)}</b><div class="dir" role="group" aria-label="${esc(t)}: what did you do?">
            <button type="button" data-p="${esc(t)}" data-d="long" aria-pressed="${d === "long"}">▲ I bought it</button>
            <button type="button" data-p="${esc(t)}" data-d="short" aria-pressed="${d === "short"}">▼ I bet it falls</button></div>
            <button type="button" class="x" data-p="${esc(t)}" data-d="" aria-label="Remove ${esc(t)}">✕</button></div>`;
        }).join("")
      : "";
    const n = picks.size;
    $("#goBtn").disabled = n === 0;
    $("#goBtn").textContent = n ? `Find my twin (${n})` : "Find my twin";
    $("#pickedLine").textContent = n
      ? [...picks].map(([t, d]) => `${t} ${d === "long" ? "↑" : "↓"}`).join("  ·  ")
      : "Nothing picked yet";
  }

  function ensureChip(t) {
    if (!order.includes(t)) order.push(t);
  }

  $("#chips").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    const t = b.dataset.t;
    if (picks.has(t)) picks.delete(t);
    else picks.set(t, "long");
    renderChips();
  });

  $("#picks").addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    if (b.dataset.d) picks.set(b.dataset.p, b.dataset.d);
    else picks.delete(b.dataset.p);
    renderChips();
  });

  $("#addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const t = $("#addInput").value.trim().replace(/^\$/, "").toUpperCase();
    if (!/^[A-Z0-9.\-]{1,15}$/.test(t)) return;
    ensureChip(t);
    picks.set(t, picks.get(t) || "long");
    $("#addInput").value = "";
    renderChips();
  });

  function setBook(str) {
    picks.clear();
    for (const part of str.split(",")) {
      const [t, d] = part.split(":");
      if (!t) continue;
      const T = t.toUpperCase();
      ensureChip(T);
      picks.set(T, /^s/i.test(d || "") ? "short" : "long");
    }
    renderChips();
  }

  document.querySelectorAll("[data-ex]").forEach((b) =>
    b.addEventListener("click", () => {
      setBook(b.dataset.ex);
      run();
    })
  );

  $("#goBtn").addEventListener("click", () => run());

  // ---------- trader mode ----------
  $("#traderModeBtn").addEventListener("click", () => {
    const f = $("#traderForm");
    f.hidden = !f.hidden;
    if (!f.hidden) $("#traderInput").focus();
  });
  $("#traderForm").addEventListener("submit", (e) => e.preventDefault());
  let tq;
  $("#traderInput").addEventListener("input", () => {
    clearTimeout(tq);
    const q = $("#traderInput").value.trim();
    if (q.length < 2) return ($("#traderSuggest").innerHTML = "");
    tq = setTimeout(async () => {
      try {
        const r = await fetch(`/api/traders?q=${encodeURIComponent(q)}`).then((x) => x.json());
        $("#traderSuggest").innerHTML = (r.traders || [])
          .map(
            (t) =>
              `<button type="button" data-id="${t.id}">${avatar(t, 32)}<span><b>${esc(t.name)}</b> <span class="muted">${esc(handleText(t))}</span></span></button>`
          )
          .join("") || `<span class="muted">No tracked trader found.</span>`;
      } catch {
        /* ignore */
      }
    }, 250);
  });
  $("#traderSuggest").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-id]");
    if (b) run({ trader: b.dataset.id });
  });

  // ---------- run ----------
  const steps = [
    "Reading every live position on X and Telegram…",
    "Matching their books against yours…",
    "Checking who actually wins, losses included…",
    "Finding the posts behind the trades…",
  ];
  let stepTimer;

  async function run(opts = {}) {
    const params = new URLSearchParams();
    if (opts.trader) params.set("trader", opts.trader);
    else {
      if (!picks.size) return;
      params.set("p", [...picks].map(([t, d]) => `${t}:${d}`).join(","));
    }
    history.replaceState(null, "", `#${params}`);
    $("#error").hidden = true;
    $("#results").hidden = true;
    $("#loading").hidden = false;
    let i = 0;
    $("#loadingText").textContent = steps[0];
    clearInterval(stepTimer);
    stepTimer = setInterval(() => ($("#loadingText").textContent = steps[Math.min(++i, steps.length - 1)]), 1800);
    $("#loading").scrollIntoView({ behavior: "smooth", block: "center" });
    try {
      const res = await fetch(`/api/match?${params}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Something went wrong.");
      last = { ...d, traderMode: !!opts.trader };
      render(last);
    } catch (err) {
      $("#error").textContent = err.message || "Couldn't load. Try again.";
      $("#error").hidden = false;
    } finally {
      clearInterval(stepTimer);
      $("#loading").hidden = true;
    }
  }

  // ---------- render ----------
  function handleText(p) {
    if (!p) return "";
    if (p.platform === "X" && p.handle) return `@${p.handle}`;
    if (p.platform === "TELEGRAM") return "Telegram channel";
    return p.handle ? `@${p.handle}` : "";
  }

  function avatar(p, size = 56) {
    const init = esc((p?.name || "?").trim().slice(0, 1).toUpperCase());
    return p?.avatar
      ? `<img class="ava" src="${esc(p.avatar)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px" loading="lazy" onerror="this.outerHTML='<span class=&quot;ava&quot; style=&quot;width:${size}px;height:${size}px&quot;>${init}</span>'">`
      : `<span class="ava" style="width:${size}px;height:${size}px">${init}</span>`;
  }

  function recordLine(r) {
    if (!r || !r.verified)
      return `<div class="recordline unknown">Not enough trades yet to judge (${r?.trades || 0} of ${MIN} checked)</div>`;
    const avg = r.avgReturn > 0 ? `+${r.avgReturn}` : `${r.avgReturn}`;
    return `<div class="recordline">Wins <b>${r.winRate}%</b> of trades · ${r.trades} trades checked 30 days after entry · average ${avg}%</div>`;
  }

  const fmtDate = (s) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const fmtPrice = (n) =>
    n == null ? "" : n >= 1000 ? `$${Math.round(n).toLocaleString()}` : n >= 1 ? `$${n.toFixed(2)}` : `$${Number(n.toPrecision(3))}`;

  function tradeList(list) {
    if (!list.length) return `<p class="empty">No shared trades.</p>`;
    return `<ul class="trades">${list
      .map((p) => {
        const rt = p.returnPct == null ? "" : `${p.returnPct > 0 ? "+" : ""}${p.returnPct}%`;
        const proof = p.proof?.url
          ? `<span class="pf">${p.proof.text ? `“${esc(p.proof.text.slice(0, 110))}${p.proof.text.length > 110 ? "…" : ""}” ` : ""}<a href="${esc(p.proof.url)}" target="_blank" rel="noopener">See the post ↗</a></span>`
          : "";
        return `<li><span class="tk">${esc(p.ticker)}</span><span class="ds">${p.dir === "long" ? "Long" : "Short"} since ${fmtDate(p.openedAt)} at ${fmtPrice(p.entry)}</span><span class="rt">${rt ? `now ${rt}` : ""}</span>${proof}</li>`;
      })
      .join("")}</ul>`;
  }

  function whoCard(p, kind, total, subject) {
    const pre = subject === "their" ? "Their" : "Your";
    if (!p)
      return `<article class="who ${kind}"><span class="label">${kind === "twin" ? "Twin" : "Nemesis"}</span><p class="empty">${
        kind === "twin" ? `No tracked trader holds ${subject} trades on the same side right now.` : `Nobody tracked is betting against ${subject === "their" ? "them" : "you"} right now. Rare!`
      }</p></article>`;
    const n = kind === "twin" ? p.shared.length : p.against.length;
    const match =
      kind === "twin"
        ? `Holds <b>${n} of ${subject}</b> ${total === 1 ? "trade" : "trades"} on the same side · <b>${p.overlapPct}% match</b>`
        : `Bets against <b>${n} of ${subject}</b> ${total === 1 ? "trade" : "trades"} · <b>${p.overlapPct}% opposite</b>`;
    const name = p.profileUrl
      ? `<a href="${esc(p.profileUrl)}" target="_blank" rel="noopener">${esc(p.name)}</a>`
      : esc(p.name);
    return `<article class="who ${kind}">
      <span class="label">${pre} ${kind === "twin" ? "twin" : "nemesis"}</span>
      <div class="person">${avatar(p)}<div><div class="nm">${name}</div><div class="hd">${esc(handleText(p))}${p.followers ? ` · ${Number(p.followers).toLocaleString()} followers` : ""}</div></div></div>
      <div class="match">${match}</div>
      ${recordLine(p.record)}
      ${tradeList(kind === "twin" ? p.shared : p.against)}
    </article>`;
  }

  function strongTwin(p, total, subject) {
    if (!p) return "";
    return `<div class="better">${avatar(p, 40)}<div><b>Better twin to watch:</b> ${esc(p.name)} <span class="muted">${esc(handleText(p))}</span> holds ${p.shared.length} of ${subject} ${total} trades and wins <b>${p.record.winRate}%</b> of ${p.record.trades} checked trades.</div></div>`;
  }

  function others(list, kind) {
    if (list.length < 2) return "";
    return `<details class="others"><summary>Other close ${kind === "twin" ? "twins" : "nemeses"}</summary><ul>${list
      .slice(1)
      .map((p) => {
        const r = p.record?.verified ? `wins ${p.record.winRate}% of ${p.record.trades}` : "not enough trades yet";
        return `<li><b>${esc(p.name)}</b> ${esc(handleText(p))}: ${p.overlapPct}% ${kind === "twin" ? "match" : "opposite"}, ${r}</li>`;
      })
      .join("")}</ul></details>`;
  }

  const VERDICT = {
    with: ["with", "✓ The stronger traders agree with you"],
    against: ["against", "⚠ The stronger traders are against you"],
    "crowd-with": ["neutral", "More traders agree with you, but the strong ones are split"],
    "crowd-against": ["neutral", "More traders are against you, but the strong ones are split"],
    split: ["neutral", "Evenly split"],
    quiet: ["neutral", "No tracked trader holds this right now"],
  };

  function stressRow(a) {
    const mine = a.dir === "long" ? a.long : a.short;
    const theirs = a.dir === "long" ? a.short : a.long;
    const tot = mine.count + theirs.count;
    const w = tot ? Math.round((mine.count / tot) * 100) : 0;
    const [cls, text] = VERDICT[a.verdict] || VERDICT.split;
    const logo = a.logo ? `<img src="${esc(a.logo)}" alt="" loading="lazy" width="28" height="28">` : `<span class="ph"></span>`;
    const opp = a.bestAgainstYou
      ? `Toughest trader against you: <b>${esc(a.bestAgainstYou.name)}</b>, wins ${a.bestAgainstYou.record.winRate}% of ${a.bestAgainstYou.record.trades}`
      : "";
    const ally = a.bestWithYou
      ? `Best trader with you: <b>${esc(a.bestWithYou.name)}</b>, wins ${a.bestWithYou.record.winRate}% of ${a.bestWithYou.record.trades}`
      : "";
    return `<div class="row">
      <div class="head">${logo}<span class="tk">${esc(a.ticker)}</span><span class="muted">${esc(a.name !== a.ticker ? a.name : "")}</span><span class="you ${a.dir}">${a.traderMode ? "They are" : "You are"} ${a.dir}</span></div>
      <div class="verdict ${cls}">${text}</div>
      ${tot ? `<div class="split" role="img" aria-label="${mine.count} with, ${theirs.count} against"><span class="w" style="width:${w}%"></span><span class="a" style="width:${100 - w}%"></span></div>
      <div class="counts"><span class="g">${mine.count} with (${mine.strong} strong)</span><span class="r">${theirs.count} against (${theirs.strong} strong)</span></div>` : ""}
      ${ally ? `<div class="opp">${ally}</div>` : ""}${opp ? `<div class="opp">${opp}</div>` : ""}
    </div>`;
  }

  function render(d) {
    const twin = d.twins[0];
    const nem = d.nemeses[0];
    const total = d.book.length;
    const who = esc(d.subject?.name || "This trader");
    const subject = d.traderMode ? "their" : "your";
    const s = d.score;
    const summary = d.traderMode
      ? `${who}: the stronger traders are with them on ${s.withYou} of ${total} trades, and against them on ${s.againstYou}.`
      : s.withYou || s.againstYou
        ? `The stronger traders are with you on ${s.withYou} of your ${total} ${total === 1 ? "trade" : "trades"}, and against you on ${s.againstYou}.`
        : `We found who holds your ${total} ${total === 1 ? "trade" : "trades"}. Here's who's with you and who isn't.`;
    const time = new Date(d.asOf).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

    $("#results").innerHTML = `
      ${d.traderMode ? `<p class="sub">Their book right now: ${d.book.map((b) => `${esc(b.ticker)} ${b.dir === "long" ? "↑" : "↓"}`).join(" · ")}</p>` : ""}
      <p class="summary">${summary}</p>
      <p class="sub">Checked ${d.positionsScanned.toLocaleString()} live positions from ${d.tradersScanned} traders at ${time}. ${d.tradersOverlapping} of them hold at least one of ${subject} trades.${d.unknown?.length ? ` Not tracked yet: ${esc(d.unknown.join(", "))}.` : ""}</p>
      <div class="pair">
        <div>${whoCard(twin, "twin", total, subject)}${strongTwin(d.strongTwin, total, subject)}${others(d.twins, "twin")}</div>
        <div>${whoCard(nem, "nem", total, subject)}${others(d.nemeses, "nem")}</div>
      </div>

      <section class="stress">
        <h2>Stress test, trade by trade</h2>
        <p class="sub">On each trade, which side do the stronger traders take? "Strong" means they won at least 55% of ${MIN}+ trades checked 30 days after entry.</p>
        <div class="rows">${d.perAsset.map((a) => stressRow({ ...a, traderMode: d.traderMode })).join("")}</div>
      </section>

      <section class="share">
        <h2>Share your twin</h2>
        <canvas id="card" width="1200" height="630" aria-label="Share card"></canvas>
        <div class="actions">
          <button class="btn primary" id="postX">Post on X</button>
          <button class="btn ghost" id="dl">Download image</button>
          <button class="btn ghost" id="copy">Copy link</button>
        </div>
      </section>
      <p class="again"><button class="link" id="again">← Try another book</button></p>`;
    $("#results").hidden = false;
    drawCard(d);
    $("#postX").onclick = () => postX(d);
    $("#dl").onclick = () => {
      const a = document.createElement("a");
      a.href = $("#card").toDataURL("image/png");
      a.download = "my-trading-twin.png";
      a.click();
    };
    $("#copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        $("#copy").textContent = "Copied ✓";
      } catch {
        prompt("Copy this link:", location.href);
      }
    };
    $("#again").onclick = () => $("#start").scrollIntoView({ behavior: "smooth" });
    $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- share card ----------
  function wrapName(p) {
    if (!p) return "nobody yet";
    return p.name.length > 22 ? p.name.slice(0, 21) + "…" : p.name;
  }

  function drawCard(d) {
    const c = $("#card");
    const x = c.getContext("2d");
    const twin = d.twins[0];
    const nem = d.nemeses[0];
    x.fillStyle = "#f6f3ec";
    x.fillRect(0, 0, 1200, 630);
    x.fillStyle = "#16140f";
    x.fillRect(0, 0, 1200, 14);
    x.font = "700 40px Georgia, serif";
    x.fillText("Tawam", 60, 90);
    x.font = "400 24px system-ui, sans-serif";
    x.fillStyle = "#7d776b";
    x.fillText(d.traderMode ? `${d.subject?.name || "This trader"}'s trading twin and nemesis on X` : "My trading twin and nemesis on X", 60, 130);

    const block = (y, color, label, p, line) => {
      x.fillStyle = color;
      x.fillRect(60, y, 10, 150);
      x.font = "800 22px system-ui, sans-serif";
      x.fillText(label, 95, y + 30);
      x.fillStyle = "#16140f";
      x.font = "700 64px Georgia, serif";
      x.fillText(wrapName(p), 95, y + 95);
      x.font = "400 26px system-ui, sans-serif";
      x.fillStyle = "#4a463d";
      x.fillText(line, 95, y + 138);
    };
    const rec = (p) => (p?.record?.verified ? `wins ${p.record.winRate}% of ${p.record.trades} trades` : "record still building");
    block(165, "#157347", "TWIN", twin, twin ? `${handleText(twin)}  ·  ${twin.overlapPct}% match  ·  ${rec(twin)}` : "");
    block(345, "#b3261e", "NEMESIS", nem, nem ? `${handleText(nem)}  ·  bets against ${nem.against.length}  ·  ${rec(nem)}` : "");

    x.fillStyle = "#16140f";
    x.font = "600 24px system-ui, sans-serif";
    x.fillText(`Strong traders with me on ${d.score.withYou}/${d.score.total} · against on ${d.score.againstYou}/${d.score.total}`, 60, 560);
    x.fillStyle = "#7d776b";
    x.font = "400 22px system-ui, sans-serif";
    x.fillText(`${location.host}  ·  live data from Centaur`, 60, 598);
  }

  function postX(d) {
    const t = d.twins[0];
    const n = d.nemeses[0];
    const tag = (p) => (p?.platform === "X" && p.handle ? `@${p.handle}` : p?.name || "nobody");
    const lines = d.traderMode
      ? [`${tag(d.subject)}'s trading twin on X: ${tag(t)}${t ? ` (${t.overlapPct}% match)` : ""}`, `Their nemesis: ${tag(n)}`]
      : [`My trading twin on X is ${tag(t)}${t ? ` (${t.overlapPct}% match)` : ""}.`, `My nemesis is ${tag(n)}${n ? `, betting against ${n.against.length} of my trades` : ""}.`];
    const text = `${lines.join("\n")}\n\nFind yours 👇\n${location.href}\n\nBuilt on @centaur_io`;
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }

  // ---------- boot ----------
  async function boot() {
    const h = new URLSearchParams(location.hash.slice(1));
    try {
      const r = await fetch("/api/popular").then((x) => x.json());
      if (r.traders) $("#statTraders").textContent = r.traders;
      for (const a of r.assets || []) {
        known.set(a.ticker, { name: a.name, logo: a.logo });
        ensureChip(a.ticker);
      }
      order = order.slice(0, Math.max(18, order.length));
    } catch {
      ["BTC", "ETH", "SOL", "NVDA", "TSLA", "SP500"].forEach(ensureChip);
    }
    if (h.get("p")) setBook(h.get("p"));
    else renderChips();
    if (h.get("p")) run();
    else if (h.get("trader")) run({ trader: h.get("trader") });
  }
  boot();
})();
