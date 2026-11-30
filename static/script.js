const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => esc(s);
const FIELDS = ["waiting_ships", "available_berths", "active_cranes", "container_count", "ship_size", "port_workload"];
let S = null, liveTimer = null, lastLiveWait = null, prefilled = false;

async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error([j.error, ...(j.details || [])].join(" — "));
  return j;
}

async function load(path = "/api/state", method = "GET", body) {
  try {
    S = await api(path, method, body);
    renderAll();
    if (S.message) toast(S.message, S.ok);
  } catch (e) { toast("Server error: " + e.message, false); }
}

function toast(msg, ok = true) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "translation-note" + (ok ? "" : " bad");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.add("hidden"), 4000);
}

const pill = (txt, kind = "") => `<span class="pill ${kind}">${esc(txt)}</span>`;
const statusKind = (s) => ({ vacant: "", idle: "", on: "", docked: "", delivered: "", occupied: "blue", busy: "blue",
  waiting: "warn", approaching: "grey", maintenance: "warn", off: "grey", departed: "grey" }[s] || "");
const meter = (v, low = 40) => `<span class="meter ${v < low ? "low" : ""}"><i style="width:${v}%"></i></span>${v}%`;

/* ---------------- rendering ---------------- */
function renderAll() {
  renderKpis(); renderFlow(); renderAI(); renderBerths(); renderShips(); renderResources();
  renderBoard(); renderWarehouse(); renderAlerts(); renderReports();
  $("tickLabel").textContent = `Cycle ${S.tick}`;
  if (!prefilled) { fillForm(S.ai_inputs); prefilled = true; }
}

function renderKpis() {
  const k = S.kpis;
  const h = k.health, hk = h < 50 ? "bad" : h < 75 ? "warn" : "";
  $("heroHealth").textContent = `${h}/100`;
  const items = [
    ["PORT HEALTH", `${h}`, "score out of 100", "dark"],
    ["SHIPS WAITING", k.waiting, `${k.approaching} approaching · ${k.docked} docked`, k.waiting >= 4 ? "warn" : ""],
    ["BERTH OCCUPANCY", k.berth_occ + "%", "dock occupancy", ""],
    ["CRANE UTILISATION", k.crane_util + "%", "active of usable cranes", ""],
    ["FLEET AVAILABILITY", k.fleet_avail + "%", "idle vehicles ready", ""],
    ["AVG TURNAROUND", k.avg_turnaround == null ? "—" : k.avg_turnaround + " min", "berth + queue time", ""],
    ["IDLE EQUIPMENT", k.idle_equipment, "cranes + vehicles idle", k.idle_equipment > 6 ? "warn" : ""],
    ["WAREHOUSE", S.warehouse.pct + "%", "yard capacity used", S.warehouse.pct >= 85 ? "bad" : S.warehouse.pct >= 70 ? "warn" : ""],
    ["CONTAINERS HANDLED", k.handled.toLocaleString(), "departed ships", ""],
    ["ACTIVE ALERTS", S.alerts.filter((a) => a.level !== "info").length, "need attention", ""],
  ];
  $("kpis").innerHTML = items.map(([l, v, s, c]) => `<div class="kpi ${c}"><span>${l}</span><b>${v}</b><small>${s}</small></div>`).join("");
}

function renderFlow() {
  const k = S.kpis, w = S.warehouse;
  const busyC = S.cranes.filter((c) => c.status === "busy").length;
  const busyV = S.vehicles.filter((v) => v.status === "busy").length;
  const busyD = S.drivers.filter((d) => d.busy).length;
  const steps = [
    ["Ship Arrives", k.waiting + k.approaching, "waiting + approaching"],
    ["Dock Allocation", k.docked, "ships at berth"],
    ["Crane Assignment", busyC, "cranes working"],
    ["Vehicle Allocation", busyV, "vehicles busy"],
    ["Driver Assignment", busyD, "drivers on trips"],
    ["Warehouse", w.pct + "%", "yard used"],
    ["Rail / Road Dispatch", w.rail_queue + w.road_queue, `${w.rail_queue} rail · ${w.road_queue} road`],
  ];
  $("flow").innerHTML = steps.map(([n, v, s]) => `<div class="flow-step"><strong>${n}</strong><b>${v}</b><small>${s}</small></div>`).join("");
}

function aiCards(r, idPrefix = "") {
  const c = r.congestion, a = r.anomaly_detection;
  const waitPct = Math.min(100, (r.predicted_waiting_time_hours / 24) * 100);
  const levelPct = { LOW: 25, MEDIUM: 60, HIGH: 100 }[c.level];
  const anomalyPct = Math.max(0, Math.min(100, (0.5 - a.anomaly_score) * 100));
  return `
    <div class="doctor-card">
      <span class="rank">#1</span><div class="avatar">⏱</div>
      <h3>Waiting time</h3><div class="specialty">XGBoost prediction</div>
      <div class="hospital">Estimated vessel wait</div>
      <div class="score-row"><span class="score-label">Predicted</span><span class="score">${r.predicted_waiting_time_hours} h</span></div>
      <div class="bar"><i style="width:${waitPct}%"></i></div>
      <p class="card-text">Bar shows the wait against a 24-hour scale.</p>
    </div>
    <div class="doctor-card level-${esc(c.level)}">
      <span class="rank">#2</span><div class="avatar">⚓</div>
      <h3>Congestion risk</h3><div class="specialty">Rule-based assessment</div>
      <div class="hospital">${esc(c.alert)}</div>
      <div class="score-row"><span class="score-label">Level</span><span class="score">${esc(c.level)}</span></div>
      <div class="bar"><i style="width:${levelPct}%"></i></div>
      <ul class="reason-list">${c.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    </div>
    <div class="doctor-card ${a.is_anomaly ? "anomaly-yes" : ""}">
      <span class="rank">#3</span><div class="avatar">◎</div>
      <h3>Anomaly check</h3><div class="specialty">Isolation Forest</div>
      <div class="hospital">Compared with learned port patterns</div>
      <div class="score-row"><span class="score-label">Status</span><span class="score" style="font-size:20px">${esc(a.status)}</span></div>
      <div class="bar"><i style="width:${anomalyPct}%"></i></div>
      <p class="card-text">Score ${a.anomaly_score} (lower = more unusual). An anomaly is not automatically congestion.</p>
    </div>`;
}

function renderAI() {
  if (!S.ai) {
    $("aiCards").innerHTML = `<div class="empty">AI models unavailable: ${esc(S.ai_error || "unknown error")}</div>`;
    return;
  }
  lastLiveWait = S.ai.predicted_waiting_time_hours;
  $("aiCards").innerHTML = aiCards(S.ai);
}

function renderBerths() {
  $("berthGrid").innerHTML = S.berths.map((b) => {
    const ship = S.ships.find((s) => s.id === b.ship);
    const body = ship
      ? `<p><b>${esc(ship.name)}</b><br>${ship.containers} containers · cranes ${esc(ship.cranes.join(", "))}</p>
         <div class="bar"><i style="width:${Math.min(100, ship.progress / 3 * 100)}%"></i></div>`
      : `<p>${b.status === "maintenance" ? "Out of service" : "Available for the next ship"}</p>`;
    return `<div class="berth ${b.status}"><header><b>${b.id}</b>${pill(b.status, statusKind(b.status))}</header>
      <small style="color:var(--muted)">${cap(b.size)} berth</small>${body}</div>`;
  }).join("");
}

function renderShips() {
  const order = { docked: 0, waiting: 1, approaching: 2, departed: 3 };
  const rows = [...S.ships].sort((a, b) => order[a.status] - order[b.status]).map((s) => `
    <tr><td><b>${esc(s.name)}</b><br><small>${s.id}</small></td><td>${cap(s.size)}</td><td>${s.containers}</td>
    <td>${pill(s.priority, s.priority === "high" ? "bad" : "grey")}</td>
    <td>${pill(s.status, statusKind(s.status))}</td>
    <td>${s.status === "approaching" ? `ETA ${s.eta} cycle(s)` : s.status === "waiting" ? `waited ${s.waited}` : s.berth || "—"}</td>
    <td>${s.status === "waiting" ? `<button class="small-btn" data-rec="${s.id}">Recommend</button>` : ""}</td></tr>`).join("");
  $("shipTable").innerHTML = `<tr><th>SHIP</th><th>SIZE</th><th>CARGO</th><th>PRIORITY</th><th>STATUS</th><th>BERTH / ETA</th><th></th></tr>${rows}`;
}

function renderResources() {
  $("craneTable").innerHTML = `<tr><th>CRANE</th><th>STATUS</th><th>ASSIGNED SHIP</th></tr>` +
    S.cranes.map((c) => `<tr><td><b>${c.id}</b></td><td>${pill(c.status, statusKind(c.status))}</td>
      <td>${esc((S.ships.find((s) => s.id === c.ship) || {}).name || "—")}</td></tr>`).join("");
  $("vehicleTable").innerHTML = `<tr><th>VEHICLE</th><th>TYPE</th><th>STATUS</th><th>FUEL</th><th>HEALTH</th><th>DRIVER</th></tr>` +
    S.vehicles.map((v) => `<tr><td><b>${v.id}</b></td><td>${esc(v.type)}</td><td>${pill(v.status, statusKind(v.status))}</td>
      <td>${meter(v.fuel)}</td><td>${meter(v.health, 60)}</td>
      <td>${esc((S.drivers.find((d) => d.id === v.driver) || {}).name || "—")}</td></tr>`).join("");
  $("driverTable").innerHTML = `<tr><th>DRIVER</th><th>DUTY</th><th>STATUS</th><th>TRIPS</th><th>VEHICLE</th></tr>` +
    S.drivers.map((d) => `<tr><td><b>${esc(d.name)}</b> <small>${d.id}</small></td><td>${pill(d.duty === "on" ? "on duty" : "off duty", statusKind(d.duty))}</td>
      <td>${d.busy ? pill("on trip", "blue") : d.duty === "on" ? pill("available") : pill("rest", "grey")}</td>
      <td>${d.trips}</td><td>${d.vehicle || "—"}</td></tr>`).join("");
}

function renderBoard() {
  const q = $("containerSearch").value.trim().toLowerCase();
  const stages = ["waiting", "allocated", "loading", "in transit", "delivered"];
  const shipName = (id) => (S.ships.find((s) => s.id === id) || {}).name || id;
  const list = S.containers.filter((c) => !q ||
    [c.id, c.bl, shipName(c.ship)].some((x) => x.toLowerCase().includes(q)));
  $("board").innerHTML = stages.map((st) => {
    const items = list.filter((c) => c.stage === st);
    return `<div class="col"><h4>${st}<span>${items.length}</span></h4>` + items.map((c) => `
      <div class="cchip"><b>${c.id}</b><span>${esc(c.bl)} · ${esc(shipName(c.ship))}</span><br>
      <span>Yard ${c.yard} · ${c.dest}${c.sensitive ? " · ⚠ sensitive" : ""}</span></div>`).join("") + `</div>`;
  }).join("");
}

function renderWarehouse() {
  const w = S.warehouse, cls = w.pct >= 85 ? "bad" : w.pct >= 70 ? "warn" : "";
  $("whBox").innerHTML = `
    ${w.warning ? `<div class="alert high"><b>Early warning</b>${esc(w.warning)}</div>` : ""}
    <div class="search-panel">
      <div class="panel-title"><h2>Warehouse &amp; yard capacity</h2>${pill(`${w.used} / ${w.capacity} TEU`)}</div>
      <div class="wh-bar ${cls}"><i style="width:${w.pct}%"></i></div>
      <small style="color:var(--muted)">${w.pct}% used</small>
    </div>
    <h3 class="sec">Yard zones</h3>
    <div class="berth-grid">${w.zones.map((z) => `<div class="berth ${z.pct >= 85 ? "maintenance" : "occupied"}">
      <header><b style="font-size:15px">${z.name}</b>${pill(z.pct + "%", z.pct >= 85 ? "bad" : "")}</header>
      <div class="bar"><i style="width:${z.pct}%"></i></div></div>`).join("")}</div>
    <h3 class="sec">Rail / road dispatch planning</h3>
    <div class="doctor-grid" style="grid-template-columns:repeat(2,1fr)">
      <div class="doctor-card"><div class="avatar">🚆</div><h3>Rail dispatch</h3>
        <div class="stats" style="grid-template-columns:repeat(2,1fr)"><div><b>${w.rail_queue}</b><small>containers queued</small></div>
        <div><b>${w.rail_queue ? "Next train" : "—"}</b><small>${w.rail_queue ? "loading when full" : "no cargo"}</small></div></div></div>
      <div class="doctor-card"><div class="avatar">🚚</div><h3>Road dispatch</h3>
        <div class="stats" style="grid-template-columns:repeat(2,1fr)"><div><b>${w.road_queue}</b><small>containers queued</small></div>
        <div><b>${S.vehicles.filter((v) => v.type === "Terminal truck" && v.status === "idle").length}</b><small>trucks available</small></div></div></div>
    </div>`;
}

function renderAlerts() {
  $("alertList").innerHTML = S.alerts.length
    ? S.alerts.map((a) => `<div class="alert ${a.level}"><b>${esc(a.title)}</b>${esc(a.msg)}</div>`).join("")
    : `<div class="empty">No active alerts.</div>`;
  $("eventList").innerHTML = S.events.length
    ? S.events.map((e) => `<div class="event"><span>Cycle ${e.tick}</span>${esc(e.msg)}</div>`).join("")
    : `<div class="empty">No events yet. Advance the simulation.</div>`;
}

function renderReports() {
  const k = S.kpis;
  const card = (ic, t, v, sub, pct) => `<div class="doctor-card"><div class="avatar">${ic}</div><h3>${t}</h3>
    <div class="score-row"><span class="score-label">${sub}</span><span class="score">${v}</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div></div>`;
  $("reportCards").innerHTML =
    card("⚓", "Berth utilisation", k.berth_occ + "%", "occupied", k.berth_occ) +
    card("🏗", "Crane utilisation", k.crane_util + "%", "working", k.crane_util) +
    card("🚛", "Fleet availability", k.fleet_avail + "%", "idle & ready", k.fleet_avail);
}

/* ---------------- recommendation modal ---------------- */
async function openRecommendation(id) {
  try {
    const r = await api("/api/recommend/" + id);
    const cell = (l, v) => `<div>${l}<b>${esc(v ?? "—")}</b></div>`;
    $("modalContent").innerHTML = `
      <h2>Recommended allocation</h2><p style="color:var(--muted);margin-top:-8px">${esc(r.ship)}</p>
      <div class="rec-grid">${cell("Berth", r.berth)}${cell("Cranes", r.cranes.join(", "))}
        ${cell("Vehicle", r.vehicle ? `${r.vehicle} (${r.vehicle_type})` : null)}${cell("Driver", r.driver)}
        ${cell("Est. berth time", r.est_berth_min + " min")}${cell("Est. dispatch", r.est_dispatch_min + " min via " + r.dispatch_mode)}</div>
      <ul class="reason-list">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      ${r.blockers.map((b) => `<div class="alert high">${esc(b)}</div>`).join("")}
      <button class="find-btn" style="width:100%;margin-top:10px" ${r.feasible ? "" : "disabled"} id="applyRec" data-ship="${id}">Apply recommendation</button>`;
    $("modal").classList.remove("hidden");
  } catch (e) { toast(e.message, false); }
}

/* ---------------- what-if ---------------- */
function fillForm(v) { FIELDS.forEach((f) => { $(f).value = v[f]; }); }
function readForm() {
  const d = {};
  FIELDS.forEach((f) => {
    const v = $(f).value;
    d[f] = f === "ship_size" ? v : f === "port_workload" ? parseFloat(v) : parseInt(v, 10);
  });
  return d;
}
async function runScenario() {
  $("formError").classList.add("hidden");
  try {
    const r = await api("/api/predict", "POST", readForm());
    const diff = lastLiveWait == null ? null : r.predicted_waiting_time_hours - lastLiveWait;
    $("compare").textContent = diff == null ? "" :
      `Live port: ${lastLiveWait} h → this scenario: ${r.predicted_waiting_time_hours} h ` +
      `(${diff >= 0 ? "+" : ""}${diff.toFixed(2)} h)`;
    $("resultGrid").innerHTML = aiCards(r);
    $("whatifResult").classList.remove("hidden");
  } catch (e) {
    $("formError").textContent = e.message;
    $("formError").classList.remove("hidden");
  }
}
function scenario(kind) {
  const bump = (id, d, min = 0, max = Infinity) => { $(id).value = Math.min(max, Math.max(min, +$(id).value + d)); };
  if (kind === "ships+2") bump("waiting_ships", 2);
  if (kind === "crane-1") bump("active_cranes", -1);
  if (kind === "berth+1") bump("available_berths", 1);
  if (kind === "load+10") bump("port_workload", 10, 0, 100);
  runScenario();
}

/* ---------------- events ---------------- */
$("tabs").addEventListener("click", (e) => {
  const b = e.target.closest(".tab-btn");
  if (!b) return;
  document.querySelectorAll(".tab-btn").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-" + b.dataset.tab));
});
$("btnAdvance").onclick = () => load("/api/advance", "POST");
$("btnAuto").onclick = () => load("/api/auto", "POST");
$("btnReset").onclick = () => { prefilled = false; load("/api/reset", "POST"); };
$("liveToggle").onchange = (e) => {
  clearInterval(liveTimer);
  if (e.target.checked) liveTimer = setInterval(() => load("/api/advance", "POST"), 4000);
};
$("shipTable").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rec]");
  if (b) openRecommendation(b.dataset.rec);
});
$("modal").addEventListener("click", async (e) => {
  if (e.target.id === "modal") $("modal").classList.add("hidden");
  const a = e.target.closest("#applyRec");
  if (a) { $("modal").classList.add("hidden"); await load("/api/allocate", "POST", { ship_id: a.dataset.ship }); }
});
$("closeModal").onclick = () => $("modal").classList.add("hidden");
$("containerSearch").addEventListener("input", () => S && renderBoard());
$("loadLive").onclick = () => S && fillForm(S.ai_inputs);
$("portForm").addEventListener("submit", (e) => { e.preventDefault(); runScenario(); });
document.querySelectorAll("[data-sc]").forEach((b) => b.addEventListener("click", () => scenario(b.dataset.sc)));

load();
