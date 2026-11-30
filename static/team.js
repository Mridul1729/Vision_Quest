/* "Team Data" tab: shows the team's JSON datasets (data_loader.py) and uses api.py's
   feature calculation + berth recommendation, with the ML models from app.py. */
let TEAM = null;

const prettyKey = (k) => k.replace(/_/g, " ").toUpperCase();

function genericTable(rows, { actions } = {}) {
  if (!rows || !rows.length) return `<div class="empty">No records.</div>`;
  const keys = Object.keys(rows[0]);
  const shown = rows.slice(0, 25);
  const head = keys.map((k) => `<th>${esc(prettyKey(k))}</th>`).join("") + (actions ? "<th></th>" : "");
  const body = shown.map((r) => `<tr>${keys.map((k) => `<td>${esc(r[k])}</td>`).join("")}${actions ? `<td>${actions(r)}</td>` : ""}</tr>`).join("");
  const more = rows.length > shown.length ? `<p class="card-text" style="padding:0 14px 12px">Showing ${shown.length} of ${rows.length} records.</p>` : "";
  return `<div class="tbl-wrap"><table class="tbl"><tr>${head}</tr>${body}</table>${more}</div>`;
}

async function loadTeam() {
  const note = $("teamNote");
  try {
    TEAM = await api("/api/team/data");
  } catch (e) { note.className = "alert high"; note.innerHTML = `<b>Server error</b>${esc(e.message)}`; return; }

  if (!TEAM.available) {
    note.className = "alert high";
    note.innerHTML = `<b>Team data not found</b>${esc(TEAM.error)}<br>Put ships.json, berths.json, cranes.json, containers.json, vehicles.json, drivers.json, warehouses.json and dispatch.json in the <code>data/</code> folder.`;
    return;
  }
  note.className = "hidden";
  const f = TEAM.features;
  const feat = [["WAITING SHIPS", f.waiting_ships], ["AVAILABLE BERTHS", f.available_berths],
    ["ACTIVE CRANES", f.active_cranes], ["CONTAINERS", f.container_count],
    ["PORT WORKLOAD", f.port_workload + "%"]];
  $("teamFeat").innerHTML = feat.map(([l, v]) => `<div class="kpi"><span>${l}</span><b>${esc(v)}</b></div>`).join("");
  $("teamAI").innerHTML = TEAM.ai
    ? aiCards(TEAM.ai)
    : `<div class="empty">AI models unavailable: ${esc(TEAM.ai_error || "unknown error")}</div>`;

  const D = TEAM.data;
  $("teamShips").innerHTML = genericTable(D.ships, {
    actions: (r) => `<button class="small-btn" data-tpredict="${esc(r.ship_id)}">Predict wait</button>
                     <button class="small-btn" data-trec="${esc(r.ship_id)}">Berth</button>`,
  });
  const others = ["berths", "cranes", "vehicles", "drivers", "warehouses", "dispatch", "containers"];
  $("teamTables").innerHTML = others.map((k) =>
    `<h3 class="sec">${k[0].toUpperCase() + k.slice(1)} <small>${(D[k] || []).length} records</small></h3>${genericTable(D[k])}`).join("");
}

$("tabs").addEventListener("click", (e) => {
  const b = e.target.closest(".tab-btn");
  if (b && b.dataset.tab === "team") loadTeam();
});
$("teamRefresh").onclick = loadTeam;

$("tab-team").addEventListener("click", async (e) => {
  const p = e.target.closest("[data-tpredict]"), r = e.target.closest("[data-trec]");
  try {
    if (p) {
      const j = await api("/api/team/predict/" + encodeURIComponent(p.dataset.tpredict));
      $("modalContent").innerHTML = `<h2>${esc(j.ship_name)} <small style="font-size:13px;color:var(--muted)">(${esc(j.ship_size)})</small></h2>
        <div class="detail-row"><span>Predicted waiting time</span><b>${j.predicted_waiting_time_hours} h</b></div>
        <div class="detail-row"><span>Congestion</span><b>${esc(j.congestion.level)}</b></div>
        <div class="detail-row"><span>Anomaly</span><b>${esc(j.anomaly_detection.status)}</b></div>
        <p class="card-text">${esc(j.congestion.alert)}</p>
        <ul class="reason-list">${j.congestion.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
      $("modal").classList.remove("hidden");
    } else if (r) {
      const j = await api("/api/team/recommend/" + encodeURIComponent(r.dataset.trec));
      $("modalContent").innerHTML = `<h2>Berth recommendation</h2>` +
        Object.entries(j).map(([k, v]) => `<div class="detail-row"><span>${esc(prettyKey(k))}</span><b>${esc(v)}</b></div>`).join("");
      $("modal").classList.remove("hidden");
    }
  } catch (err) { toast(err.message, false); }
});
