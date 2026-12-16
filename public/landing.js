// Landing page: everything here is live Centaur data, loaded after the page shows.
(async function () {
  const { $, esc, get, raceChart, signalCard, usd, pct, date, avatar, handle } = window.T;
  const COLORS = { team: "#146c43", everyone: "#7a7466", stars: "#b3261e" };

  try {
    const d = await get("/api/team");
    const r = d.race;
    $("#hTraders").textContent = d.traders;
    raceChart($("#chart"), [
      { label: "Everyone", points: r.everyone.equity.points, color: COLORS.everyone, dash: "5 5", width: 2 },
      { label: "Leaderboard stars", points: r.stars.equity.points, color: COLORS.stars },
      { label: "Tawam team", points: r.team.equity.points, color: COLORS.team, width: 3.5 },
    ]);
    const row = (key, label, e, extra) =>
      `<div class="leg"><i style="background:${COLORS[key]}"></i><span>${label} <span class="muted small">${extra}</span></span><b class="${e.change >= 0 ? "g" : "r"}">${usd(e.end)} (${pct(e.change)})</b></div>`;
    $("#legend").innerHTML =
      row("team", "Tawam team", r.team.equity, `${r.team.trades} trades, ${r.team.winRate}% won`) +
      row("everyone", "Copy everyone", r.everyone.equity, `${r.everyone.trades.toLocaleString()} trades, ${r.everyone.winRate}% won`) +
      row("stars", "Leaderboard stars", r.stars.equity, `${r.stars.trades} trades, ${r.stars.winRate}% won`);
    $("#raceFoot").textContent = `Teams picked on ${date(r.pickedOn.from)} – ${date(r.pickedOn.to)} data only, then scored on ${date(r.scoredOn.from)} – ${date(r.scoredOn.to)}. ${d.positions.toLocaleString()} real trades from Centaur. Updated ${new Date(d.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;

    $("#liveLoss").innerHTML = `Live check, last 6 weeks: copying <b>every</b> tracked trader turned $1,000 into <b class="r">${usd(r.everyone.equity.end)}</b>. Copying the <b>leaderboard stars</b> turned it into <b class="r">${usd(r.stars.equity.end)}</b>.`;

    $("#miniTeam").innerHTML = d.team.slice(0, 5).map((t) => `<span class="pill">${avatar(t, "av")} ${esc(t.name)}</span>`).join("") + `<span class="pill">+${Math.max(0, d.team.length - 5)} more</span>`;
    // little avatars inside pills
    document.querySelectorAll("#miniTeam .av").forEach((i) => Object.assign(i.style, { width: "18px", height: "18px" }));

    const proof = (g, el) => {
      $(el).innerHTML =
        `<div class="stats s3" style="margin-bottom:12px">
          <div class="stat" style="padding:12px"><div class="n ${g.equity.change >= 0 ? "g" : "r"}" style="font-size:26px;margin:0 0 4px">${pct(g.equity.change)}</div><p class="small" style="margin:0">$1,000 → ${usd(g.equity.end)}</p></div>
          <div class="stat" style="padding:12px"><div class="n" style="font-size:26px;margin:0 0 4px">${g.winRate}%</div><p class="small" style="margin:0">of ${g.trades} trades won</p></div>
          <div class="stat" style="padding:12px"><div class="n r" style="font-size:26px;margin:0 0 4px">${g.equity.worstDrop}%</div><p class="small" style="margin:0">worst drop</p></div>
        </div>` +
        `<p class="small muted" style="margin:0">${g.names.map(esc).join(" · ")}</p>`;
    };
    const rb = r.robust;
    if (rb) {
      const T = rb.tests.length;
      $("#raceRobust").innerHTML = `<b>Tested ${T} ways:</b> the Tawam team beat the leaderboard stars in <b class="g">${rb.beatStars} of ${T}</b>. <a href="#robust">See all ${T}</a>`;
      const cell = (g, best) => `<td class="${g.end >= 1000 ? "g" : "r"}"${best ? ' style="font-weight:700"' : ""}>${usd(g.end)} <span class="muted small">· ${g.winRate}% won</span></td>`;
      $("#robust").innerHTML = `<h3>One test can be luck. So we ran seven.</h3>
        <p class="small muted" style="margin:0 0 12px">Each row moves the line between “picking” data and “scoring” data. $1,000 each, real Centaur trades. The market fell over this period, so every group lost money in most tests. What matters is which group lost less and won more often.</p>
        <div style="overflow-x:auto"><table class="pos"><thead><tr><th>Picked on first</th><th>Tawam team</th><th>Leaderboard stars</th><th>Everyone</th></tr></thead><tbody>${rb.tests
          .map((t) => { const top = Math.max(t.team.end, t.stars.end, t.everyone.end); return `<tr><td>${t.split}% of the data</td>${cell(t.team, t.team.end === top)}${cell(t.stars, t.stars.end === top)}${cell(t.everyone, t.everyone.end === top)}</tr>`; })
          .join("")}</tbody></table></div>
        <div class="stats s3" style="margin-top:14px">
          <div class="stat" style="padding:12px"><div class="n g" style="font-size:26px;margin:0 0 4px">${rb.beatStars} / ${T}</div><p class="small" style="margin:0">beat the leaderboard stars</p></div>
          <div class="stat" style="padding:12px"><div class="n g" style="font-size:26px;margin:0 0 4px">${rb.wonMoreOften} / ${T}</div><p class="small" style="margin:0">won more often than stars and everyone</p></div>
          <div class="stat" style="padding:12px"><div class="n" style="font-size:26px;margin:0 0 4px">${rb.inProfit} / ${T}</div><p class="small" style="margin:0">ended in profit, in a falling market</p></div>
        </div>`;
    }
    proof(r.team, "#proofTeam");
    proof(r.stars, "#proofStars");

    // fresh calls from today's team
    const s = await get(`/api/signals?ids=${d.team.map((t) => t.id).join(",")}&hours=168`);
    const list = s.signals.slice(0, 3);
    $("#liveSigs").innerHTML = list.length ? list.map((x) => signalCard(x)).join("") : `<p class="muted">No new calls from the team in the last 7 days.</p>`;
  } catch (e) {
    $("#raceFoot").textContent = e.message;
    $("#chart").innerHTML = "";
  }

  try {
    const m = await get("/api/match?p=BTC:long,NVDA:long,ETH:long");
    const tw = m.twins?.[0], ne = m.nemeses?.[0];
    const c = (p, label, cls) =>
      p ? `<div class="tcard">${avatar(p)}<div><div class="nm">${esc(p.name)} <span class="muted small">${handle(p)}</span></div><div class="meta"><span class="${cls}"><b>${label}</b></span><span>${p.overlapPct}% of your book</span>${p.record?.verified ? `<span>${p.record.winRate}% wins</span>` : ""}</div></div></div>` : "";
    $("#twinDemo").innerHTML = `<p class="muted small" style="margin:0 0 4px">Example: you hold BTC, NVDA and ETH long</p>` + c(tw, "Your twin", "g") + c(ne, "Your nemesis", "r");
  } catch {
    /* the teaser is optional */
  }
})();
