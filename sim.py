"""
PortSync digital twin - simulated port state + recommendation engine.
Uses simulated data (allowed by the problem statement). The ML models
(waiting-time prediction, anomaly detection) are fed from this live state in main.py.
"""
import random
from statistics import mean

SIZE_RANK = {"small": 0, "medium": 1, "large": 2}
NEED_CRANES = {"small": 1, "medium": 2, "large": 3}
BASE = {"small": (120, 220), "medium": (260, 420), "large": (500, 760)}
NAMES = ["MV Ocean Star", "MV Kandla Pride", "MV Blue Meridian", "MV Gujarat Spirit",
         "MV Arabian Wave", "MV Sagar Rani", "MV Coral Trader", "MV Indus Carrier",
         "MV Monsoon Express", "MV Trident Sun", "MV Lotus Bay", "MV Horizon Pearl"]
DURATION = 3          # ticks a ship stays at berth
WH_CAPACITY = 5000


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


class PortSim:
    def __init__(self):
        self.reset()

    # ------------------------------------------------------------ setup
    def reset(self, seed=11):
        self.rng = random.Random(seed)
        self.tick, self.n, self.handled = 0, 0, 0
        self.events, self.turnarounds = [], []
        sizes = ["large", "large", "medium", "medium", "small", "small"]
        self.berths = [{"id": f"B{i+1}", "size": s, "status": "vacant", "ship": None}
                       for i, s in enumerate(sizes)]
        self.berths[5]["status"] = "maintenance"
        self.cranes = [{"id": f"C{i+1}", "status": "idle", "ship": None} for i in range(8)]
        self.cranes[7]["status"] = "maintenance"
        names = ["Ravi", "Anil", "Suresh", "Mohan", "Deepak", "Imran", "Karan", "Vikram", "Arjun", "Sanjay"]
        self.drivers = [{"id": f"D{i+1}", "name": n, "duty": "on" if i < 8 else "off",
                         "trips": self.rng.randint(0, 3), "busy": False, "vehicle": None}
                        for i, n in enumerate(names)]
        types = ["Terminal truck"] * 5 + ["Rail wagon"] * 3 + ["Reach stacker"] * 2
        self.vehicles = [{"id": f"V{i+1}", "type": t, "fuel": self.rng.randint(35, 95),
                          "health": self.rng.randint(70, 100), "status": "idle", "driver": None}
                         for i, t in enumerate(types)]
        self.vehicles[9]["status"] = "maintenance"
        self.wh_used = 3300
        self.ships, self.containers = [], []
        for _ in range(6):
            self._spawn("waiting")
        for _ in range(3):
            self._spawn("approaching")
        for s in sorted([x for x in self.ships if x["status"] == "waiting"],
                        key=lambda x: x["priority"] != "high")[:2]:
            self.allocate(s["id"])
        self.events = []
        self._ev("Digital twin initialised", "info")

    def _spawn(self, status):
        self.n += 1
        size = self.rng.choices(list(SIZE_RANK), [.3, .4, .3])[0]
        lo, hi = BASE[size]
        s = {"id": f"S{self.n:02d}", "name": NAMES[(self.n - 1) % len(NAMES)], "size": size,
             "containers": self.rng.randint(lo, hi),
             "priority": "high" if self.rng.random() < .25 else "normal",
             "status": status, "eta": self.rng.randint(2, 6) if status == "approaching" else 0,
             "berth": None, "cranes": [], "vehicle": None, "driver": None,
             "progress": 0, "waited": 0, "berth_min": None}
        self.ships.append(s)
        for _ in range(4):   # tracked sample containers
            self.containers.append({
                "id": "%s%07d" % (self.rng.choice(["MSKU", "TCLU", "CMAU", "HLXU"]),
                                  self.rng.randint(1000000, 9999999)),
                "ship": s["id"], "bl": "BL%06d" % self.rng.randint(0, 999999),
                "stage": "waiting",
                "yard": "Y-%s%d" % (self.rng.choice("ABCD"), self.rng.randint(1, 9)),
                "sensitive": self.rng.random() < .2,
                "dest": self.rng.choice(["Rail", "Road"])})
        return s

    def _ship(self, sid):
        return next((s for s in self.ships if s["id"] == sid), None)

    def _ev(self, msg, kind="info"):
        self.events.append({"tick": self.tick, "kind": kind, "msg": msg})
        self.events = self.events[-30:]

    def _set_stage(self, sid, stage):
        for c in self.containers:
            if c["ship"] == sid:
                c["stage"] = stage

    # ----------------------------------------------- recommendation engine
    def recommend(self, sid):
        s = self._ship(sid)
        if not s:
            return None
        rank = SIZE_RANK[s["size"]]
        berths = sorted([b for b in self.berths
                         if b["status"] == "vacant" and SIZE_RANK[b["size"]] >= rank],
                        key=lambda b: SIZE_RANK[b["size"]])
        berth = berths[0] if berths else None
        idle = [c for c in self.cranes if c["status"] == "idle"][:NEED_CRANES[s["size"]]]
        mine = [c for c in self.containers if c["ship"] == sid]
        want_rail = sum(c["dest"] == "Road" for c in mine) < len(mine) / 2
        vtype = "Rail wagon" if want_rail else "Terminal truck"
        vs = sorted([v for v in self.vehicles if v["status"] == "idle"],
                    key=lambda v: v["health"] * .4 + v["fuel"] * .4 + (20 if v["type"] == vtype else 0),
                    reverse=True)
        veh = vs[0] if vs else None
        ds = sorted([d for d in self.drivers if d["duty"] == "on" and not d["busy"]],
                    key=lambda d: d["trips"])
        drv = ds[0] if ds else None
        n = max(1, len(idle))
        berth_min = round(4 + s["containers"] / (150 * n), 1)
        dispatch = round(berth_min + 2 + (3 if want_rail else 1.5), 1)
        blockers = []
        if not berth: blockers.append("No vacant berth large enough")
        if not idle: blockers.append("No idle crane available")
        if not veh: blockers.append("No idle vehicle available")
        if not drv: blockers.append("No free driver on duty")
        reasons = []
        if berth: reasons.append(f"{berth['id']} is the closest-fitting vacant berth for a {s['size']} ship")
        if idle: reasons.append(f"{len(idle)} idle crane(s) assigned ({NEED_CRANES[s['size']]} ideal)")
        if veh: reasons.append(f"{veh['id']} ({veh['type']}) has the best fuel/health score; majority of cargo goes by {'rail' if want_rail else 'road'}")
        if drv: reasons.append(f"{drv['name']} is on duty with the fewest trips ({drv['trips']})")
        if s["priority"] == "high": reasons.append("High-priority cargo - serve first")
        return {"ship_id": sid, "ship": s["name"], "feasible": not blockers, "blockers": blockers,
                "berth": berth["id"] if berth else None, "cranes": [c["id"] for c in idle],
                "vehicle": veh["id"] if veh else None, "vehicle_type": veh["type"] if veh else None,
                "driver": drv["name"] if drv else None, "driver_id": drv["id"] if drv else None,
                "est_berth_min": berth_min, "est_dispatch_min": dispatch,
                "dispatch_mode": "Rail" if want_rail else "Road", "reasons": reasons}

    def allocate(self, sid):
        s = self._ship(sid)
        if not s or s["status"] != "waiting":
            return False, "Ship is not waiting for a berth"
        r = self.recommend(sid)
        if not r["feasible"]:
            return False, "Cannot allocate: " + "; ".join(r["blockers"])
        berth = next(b for b in self.berths if b["id"] == r["berth"])
        berth.update(status="occupied", ship=sid)
        for c in self.cranes:
            if c["id"] in r["cranes"]:
                c.update(status="busy", ship=sid)
        veh = next(v for v in self.vehicles if v["id"] == r["vehicle"])
        drv = next(d for d in self.drivers if d["id"] == r["driver_id"])
        veh.update(status="busy", driver=drv["id"])
        drv.update(busy=True, vehicle=veh["id"])
        s.update(status="docked", berth=berth["id"], cranes=r["cranes"], vehicle=veh["id"],
                 driver=drv["id"], progress=0, berth_min=r["est_berth_min"])
        self._set_stage(sid, "allocated")
        self._ev(f"{s['name']} docked at {berth['id']} with {len(r['cranes'])} crane(s), "
                 f"{veh['id']} + {drv['name']}", "dock")
        return True, f"{s['name']} allocated to {berth['id']}"

    def auto_allocate(self):
        done = 0
        order = sorted([s for s in self.ships if s["status"] == "waiting"],
                       key=lambda s: (s["priority"] != "high", -s["waited"]))
        for s in order:
            ok, _ = self.allocate(s["id"])
            done += ok
        return done

    # ------------------------------------------------------------ simulation
    def advance(self):
        self.tick += 1
        for s in self.ships:
            if s["status"] == "approaching":
                s["eta"] -= 1
                if s["eta"] <= 0:
                    s["status"] = "waiting"
                    self._ev(f"{s['name']} arrived and is waiting for a berth", "dock")
            elif s["status"] == "waiting":
                s["waited"] += 1
            elif s["status"] == "docked":
                s["progress"] += 1
                self._set_stage(s["id"], "loading")
                if s["progress"] >= DURATION:
                    self._depart(s)
        for c in self.containers:
            if c["stage"] == "in transit" and self.rng.random() < .6:
                c["stage"] = "delivered"
        self.wh_used = clamp(self.wh_used + self.rng.randint(-200, 300), 1500, 4900)
        if self.rng.random() < .65 and sum(s["status"] != "departed" for s in self.ships) < 14:
            self._spawn("approaching")
        # keep payload small
        gone = [s["id"] for s in [x for x in self.ships if x["status"] == "departed"][:-4]]
        self.ships = [s for s in self.ships if s["id"] not in gone]
        self.containers = [c for c in self.containers if c["ship"] not in gone]

    def _depart(self, s):
        s["status"] = "departed"
        for b in self.berths:
            if b["ship"] == s["id"]:
                b.update(status="vacant", ship=None)
        for c in self.cranes:
            if c["ship"] == s["id"]:
                c.update(status="idle", ship=None)
        v = next((v for v in self.vehicles if v["id"] == s["vehicle"]), None)
        if v:
            v.update(status="idle", driver=None, fuel=max(10, v["fuel"] - self.rng.randint(5, 12)))
        d = next((d for d in self.drivers if d["id"] == s["driver"]), None)
        if d:
            d.update(busy=False, vehicle=None, trips=d["trips"] + 1)
        self._set_stage(s["id"], "in transit")
        self.handled += s["containers"]
        self.turnarounds.append(round(s["berth_min"] + s["waited"] * 2, 1))
        self._ev(f"{s['name']} departed {s['berth']}; gate passes issued for {s['containers']} containers", "gate")

    # ------------------------------------------------------------ views
    def _counts(self):
        ships = [s for s in self.ships if s["status"] != "departed"]
        waiting = [s for s in ships if s["status"] == "waiting"]
        docked = [s for s in ships if s["status"] == "docked"]
        usable_b = [b for b in self.berths if b["status"] != "maintenance"]
        usable_c = [c for c in self.cranes if c["status"] != "maintenance"]
        return ships, waiting, docked, usable_b, usable_c

    def ai_inputs(self):
        _, waiting, docked, ub, uc = self._counts()
        sizes = [s["size"] for s in (waiting or docked)] or ["medium"]
        berth_occ = sum(b["status"] == "occupied" for b in ub) / max(1, len(ub))
        crane_util = sum(c["status"] == "busy" for c in uc) / max(1, len(uc))
        wl = 100 * (.35 * berth_occ + .25 * crane_util + .2 * self.wh_used / WH_CAPACITY) + min(20, len(waiting) * 4)
        return {"waiting_ships": len(waiting),
                "available_berths": sum(b["status"] == "vacant" for b in ub),
                "active_cranes": sum(c["status"] == "busy" for c in uc),
                "container_count": sum(s["containers"] for s in waiting + docked),
                "ship_size": max(set(sizes), key=sizes.count),
                "port_workload": round(clamp(wl, 0, 100), 1)}

    def alerts(self):
        ships, waiting, docked, ub, uc = self._counts()
        out = []
        vac = sum(b["status"] == "vacant" for b in ub)
        idle_c = sum(c["status"] == "idle" for c in uc)
        wh = self.wh_used / WH_CAPACITY * 100
        if len(waiting) >= 4 and vac == 0:
            out.append(("high", "Dock congestion", f"{len(waiting)} ships waiting and no vacant berth"))
        if waiting and vac and idle_c:
            out.append(("medium", "Idle equipment", f"{idle_c} idle crane(s) and {vac} vacant berth(s) while {len(waiting)} ship(s) wait - run allocation"))
        if wh >= 85:
            out.append(("high", "Warehouse capacity", f"Warehouse at {wh:.0f}% - early dispatch needed"))
        elif wh >= 70:
            out.append(("medium", "Warehouse capacity", f"Warehouse at {wh:.0f}% - monitor yard space"))
        for s in waiting:
            if s["priority"] == "high":
                out.append(("medium", "Priority cargo", f"{s['name']} (high priority) has waited {s['waited']} cycle(s)"))
        for v in self.vehicles:
            if v["status"] != "maintenance" and v["fuel"] < 40:
                out.append(("medium", "Low fuel", f"{v['id']} ({v['type']}) fuel at {v['fuel']}%"))
        for kind, items in (("Berth", [b for b in self.berths if b["status"] == "maintenance"]),
                            ("Crane", [c for c in self.cranes if c["status"] == "maintenance"]),
                            ("Vehicle", [v for v in self.vehicles if v["status"] == "maintenance"])):
            for i in items:
                out.append(("info", "Under maintenance", f"{kind} {i['id']} is out of service"))
        return [{"level": l, "title": t, "msg": m} for l, t, m in out]

    def state(self):
        ships, waiting, docked, ub, uc = self._counts()
        wh = self.wh_used / WH_CAPACITY * 100
        uv = [v for v in self.vehicles if v["status"] != "maintenance"]
        idle_c = sum(c["status"] == "idle" for c in uc)
        idle_v = sum(v["status"] == "idle" for v in uv)
        health = clamp(100 - min(40, len(waiting) * 6) - max(0, wh - 70) * .8
                       - (10 if waiting and idle_c else 0), 0, 100)
        queued = {m: sum(1 for c in self.containers if c["dest"] == m and c["stage"] in ("in transit", "delivered"))
                  for m in ("Rail", "Road")}
        zones = [("Zone A - General", 0), ("Zone B - Reefer", 8), ("Zone C - Hazardous", -12), ("Zone D - Bulk", 4)]
        return {
            "tick": self.tick, "berths": self.berths, "ships": self.ships, "cranes": self.cranes,
            "vehicles": self.vehicles, "drivers": self.drivers, "containers": self.containers,
            "warehouse": {"capacity": WH_CAPACITY, "used": self.wh_used, "pct": round(wh, 1),
                          "zones": [{"name": n, "pct": round(clamp(wh + o, 5, 100))} for n, o in zones],
                          "rail_queue": queued["Rail"], "road_queue": queued["Road"],
                          "warning": "Warehouse near capacity - prioritise rail/road dispatch" if wh >= 80 else None},
            "kpis": {"waiting": len(waiting), "docked": len(docked),
                     "approaching": sum(s["status"] == "approaching" for s in ships),
                     "berth_occ": round(100 * sum(b["status"] == "occupied" for b in ub) / max(1, len(ub))),
                     "crane_util": round(100 * sum(c["status"] == "busy" for c in uc) / max(1, len(uc))),
                     "fleet_avail": round(100 * idle_v / max(1, len(uv))),
                     "avg_turnaround": round(mean(self.turnarounds[-10:]), 1) if self.turnarounds else None,
                     "idle_equipment": idle_c + idle_v, "handled": self.handled, "health": round(health)},
            "alerts": self.alerts(), "events": self.events[::-1][:15],
            "ai_inputs": self.ai_inputs()}
