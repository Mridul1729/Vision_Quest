/* Voice assistant: speak or type a command; replies are shown and spoken.
   Uses the browser's built-in speech recognition + speech synthesis (free, no extra server).
   Speech recognition works in Chrome / Edge (on localhost or https). Typing always works. */
(function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  const NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const TABS = [
    [/team/, "team"], [/what.?if|scenario/, "whatif"], [/alert|report|event|log/, "alerts"],
    [/warehouse|dispatch|yard/, "warehouse"], [/container/, "containers"],
    [/fleet|equipment|crane|vehicle|driver|truck/, "resources"], [/ship|dock|berth/, "ships"], [/dashboard|home|overview/, "dashboard"],
  ];
  let recog = null, listening = false, speakOn = true;

  const el = (id) => document.getElementById(id);
  const log = el("vaLog");

  function say(who, text) {
    const d = document.createElement("div");
    d.className = "va-msg " + who;
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }
  function speak(text) {
    if (!speakOn || !synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[→⚡]/g, " "));
    u.lang = "en-IN"; u.rate = 1;
    synth.speak(u);
  }
  function reply(text) { say("bot", text); speak(text); return text; }

  const num = (t) => {
    const m = t.match(/\d+/);
    if (m) return parseInt(m[0], 10);
    for (const [w, n] of Object.entries(NUM)) if (new RegExp("\\b" + w + "\\b").test(t)) return n;
    return null;
  };
  const shipId = (n) => "S" + String(n).padStart(2, "0");
  const goTab = (name) => { const b = document.querySelector(`.tab-btn[data-tab="${name}"]`); if (b) b.click(); };

  function statusText() {
    const k = S.kpis, a = S.ai;
    let t = `Port health is ${k.health} out of 100. ${k.waiting} ships waiting, ${k.docked} docked, ${k.approaching} approaching. Berths are ${k.berth_occ} percent occupied.`;
    if (a) t += ` The AI predicts a ${a.predicted_waiting_time_hours} hour wait. Congestion is ${a.congestion.level.toLowerCase()}, and activity looks ${a.anomaly_detection.is_anomaly ? "unusual" : "normal"}.`;
    return t;
  }

  async function handle(raw) {
    const t = raw.toLowerCase().trim();
    if (!t) return;
    say("you", raw);
    if (!S) return reply("The port data is still loading. Please try again in a moment.");

    if (/\bhelp\b|what can you do/.test(t))
      return reply("You can say: status, advance, auto allocate, recommend ship 3, allocate ship 3, how many ships are waiting, predicted wait time, congestion, alerts, warehouse, what if 2 more ships, live mode on, reset, or open ships, fleet, containers, warehouse, alerts or team data.");
    if (/\b(reset|restart)\b/.test(t)) { await load("/api/reset", "POST"); return reply("Simulation reset."); }
    if (/\blive\b/.test(t)) {
      const on = !/\b(off|stop|disable|pause)\b/.test(t), box = el("liveToggle");
      box.checked = on; box.dispatchEvent(new Event("change"));
      return reply(on ? "Live mode on. The port will advance every four seconds." : "Live mode off.");
    }
    if (/\bauto\b/.test(t)) { await load("/api/auto", "POST"); return reply(S.message || "Done."); }

    if (/\b(allocate|dock|assign)\b/.test(t) && num(t) != null) {
      await load("/api/allocate", "POST", { ship_id: shipId(num(t)) });
      return reply(S.message || "Done.");
    }
    if (/\b(recommend|suggest)\w*/.test(t)) {
      const n = num(t);
      const w = S.ships.filter((s) => s.status === "waiting").sort((a, b) => (b.priority === "high") - (a.priority === "high"));
      const id = n != null ? shipId(n) : w[0] && w[0].id;
      if (!id) return reply("There are no waiting ships to recommend for.");
      try {
        const r = await api("/api/recommend/" + id);
        if (!r.feasible) return reply(`For ${r.ship}, I can't allocate yet: ${r.blockers.join(", ")}.`);
        return reply(`For ${r.ship}, use berth ${r.berth}, cranes ${r.cranes.join(" and ")}, vehicle ${r.vehicle}, driver ${r.driver}. Estimated berth time ${r.est_berth_min} minutes. Say allocate ship ${parseInt(id.slice(1), 10)} to apply it.`);
      } catch (e) { return reply("I couldn't find that ship."); }
    }
    if (/\b(advance|next|forward|skip|step|cycle)\b/.test(t)) {
      await load("/api/advance", "POST");
      return reply(`Cycle ${S.tick}. ${S.kpis.waiting} ships waiting, health ${S.kpis.health}.`);
    }
    if (/what.?if|scenario|more ships|fewer cranes|less cranes/.test(t)) {
      const n = num(t) ?? 2;
      goTab("whatif");
      fillForm(S.ai_inputs);
      const f = $("waiting_ships"), c = $("active_cranes");
      if (/crane/.test(t)) c.value = Math.max(0, +c.value - n); else f.value = +f.value + n;
      await runScenario();
      try {
        const r = await api("/api/predict", "POST", readForm());
        return reply(`In that scenario the wait becomes ${r.predicted_waiting_time_hours} hours, compared with ${S.ai ? S.ai.predicted_waiting_time_hours : "the current"} hours now. Congestion would be ${r.congestion.level.toLowerCase()}.`);
      } catch (e) { return reply("I couldn't run that scenario."); }
    }
    if (/^(open|show|go|take|switch|view)\b/.test(t)) {
      for (const [re, tab] of TABS) if (re.test(t)) { goTab(tab); return reply("Opening " + tab.replace("resources", "fleet and equipment").replace("whatif", "what if") + "."); }
    }
    if (/alert|warning/.test(t)) {
      const a = S.alerts.filter((x) => x.level !== "info");
      return reply(a.length ? `${a.length} alerts. ` + a.slice(0, 3).map((x) => `${x.title}: ${x.msg}`).join(". ") : "No active alerts.");
    }
    if (/anomal|unusual/.test(t)) return reply(S.ai ? `Activity looks ${S.ai.anomaly_detection.is_anomaly ? "unusual" : "normal"}, anomaly score ${S.ai.anomaly_detection.anomaly_score}.` : "AI models are unavailable.");
    if (/congest|risk/.test(t)) return reply(S.ai ? `Congestion is ${S.ai.congestion.level.toLowerCase()}. ${S.ai.congestion.reasons.join(". ")}.` : "AI models are unavailable.");
    if (/wait|predict|how long/.test(t) && !/how many|queue/.test(t)) return reply(S.ai ? `The AI predicts a waiting time of ${S.ai.predicted_waiting_time_hours} hours.` : "AI models are unavailable.");
    if (/warehouse|yard|storage/.test(t)) return reply(`The warehouse is ${S.warehouse.pct} percent full. ${S.warehouse.rail_queue} containers queued for rail and ${S.warehouse.road_queue} for road.`);
    if (/berth/.test(t)) return reply(`${S.berths.filter((b) => b.status === "vacant").length} berths are vacant and ${S.berths.filter((b) => b.status === "occupied").length} are occupied.`);
    if (/crane/.test(t)) return reply(`${S.cranes.filter((c) => c.status === "busy").length} cranes are working and ${S.cranes.filter((c) => c.status === "idle").length} are idle.`);
    if (/how many|waiting|queue|ships/.test(t)) return reply(`${S.kpis.waiting} ships are waiting and ${S.kpis.approaching} are approaching.`);
    if (/status|summary|health|how is|how's|overview|read/.test(t)) return reply(statusText());
    return reply("Sorry, I didn't catch that. Say help to hear what I can do.");
  }

  // ---------- UI wiring ----------
  const panel = el("vaPanel"), mic = el("vaMic");
  el("vaToggle").onclick = () => panel.classList.toggle("hidden");
  el("vaClose").onclick = () => { panel.classList.add("hidden"); stop(); };
  el("vaSpeak").onchange = (e) => { speakOn = e.target.checked; if (!speakOn && synth) synth.cancel(); };
  el("vaForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const i = el("vaInput"); const v = i.value; i.value = "";
    handle(v);
  });
  document.querySelectorAll("[data-va]").forEach((b) => b.addEventListener("click", () => handle(b.dataset.va)));

  function stop() { if (recog && listening) recog.stop(); }
  if (!SR) {
    mic.disabled = true;
    mic.title = "Voice input needs Chrome or Edge. You can still type commands.";
    say("bot", "Voice input isn't supported in this browser (use Chrome or Edge). You can still type commands.");
  } else {
    recog = new SR();
    recog.lang = "en-IN"; recog.interimResults = false; recog.maxAlternatives = 1;
    recog.onstart = () => { listening = true; mic.classList.add("on"); el("vaState").textContent = "Listening…"; };
    recog.onend = () => { listening = false; mic.classList.remove("on"); el("vaState").textContent = ""; };
    recog.onerror = (e) => { say("bot", e.error === "not-allowed" ? "Microphone permission was blocked. Allow it in the browser address bar." : "Voice error: " + e.error); };
    recog.onresult = (e) => handle(e.results[0][0].transcript);
    mic.onclick = () => { if (listening) return recog.stop(); if (synth) synth.cancel(); try { recog.start(); } catch (_) {} };
  }
  say("bot", "Hi! Tap the mic and speak, or type a command. Say help to see what I can do.");
})();
