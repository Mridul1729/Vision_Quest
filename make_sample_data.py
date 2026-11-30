"""Creates SAMPLE data/*.json files matching what api.py / data_loader.py expect.
Only runs for files that do not exist, so your team's real JSON files are never overwritten.
Run manually:  python make_sample_data.py"""
import json, os, random
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
os.makedirs(D, exist_ok=True)
r = random.Random(7)

def put(name, rows):
    p = os.path.join(D, name)
    if not os.path.exists(p):
        json.dump(rows, open(p, "w"), indent=2)
        print("created", name)

names = ["MV Ocean Star","MV Kandla Pride","MV Blue Meridian","MV Gujarat Spirit","MV Arabian Wave",
         "MV Sagar Rani","MV Coral Trader","MV Indus Carrier","MV Monsoon Express","MV Trident Sun"]
st = ["waiting","waiting","waiting","waiting","docked","docked","approaching","approaching","waiting","waiting"]
ships = [{"ship_id": f"SH{i+1:03d}", "name": n, "size": r.choice(["small","medium","large"]),
          "status": st[i], "cargo_containers": r.randint(120, 760),
          "priority": r.choice(["normal","normal","high"])} for i, n in enumerate(names)]
berths = [{"berth_id": f"B{i+1}", "size": s, "status": t} for i, (s, t) in enumerate(
    [("large","occupied"),("large","available"),("medium","occupied"),("medium","available"),("small","available"),("small","maintenance")])]
cranes = [{"crane_id": f"C{i+1}", "status": s} for i, s in enumerate(
    ["active","active","active","idle","active","idle","maintenance","active"])]
containers = [{"container_id": f"CNT{i+1:04d}", "ship_id": r.choice(ships)["ship_id"],
               "status": r.choice(["waiting","allocated","loading","in transit","delivered"]),
               "yard_slot": f"Y-{r.choice('ABCD')}{r.randint(1,9)}", "destination": r.choice(["Rail","Road"])}
              for i in range(400)]
vehicles = [{"vehicle_id": f"V{i+1}", "type": t, "status": r.choice(["idle","busy"]), "fuel_percent": r.randint(35, 95)}
            for i, t in enumerate(["Terminal truck"]*5 + ["Rail wagon"]*3 + ["Reach stacker"]*2)]
drivers = [{"driver_id": f"D{i+1}", "name": n, "status": r.choice(["available","on trip"]), "trips_today": r.randint(0, 4)}
           for i, n in enumerate(["Ravi","Anil","Suresh","Mohan","Deepak","Imran","Karan","Vikram"])]
warehouses = [{"warehouse_id": f"W{i+1}", "zone": z, "capacity_teu": 1250, "used_teu": r.randint(500, 1100)}
              for i, z in enumerate(["General","Reefer","Hazardous","Bulk"])]
dispatch = [{"dispatch_id": f"DSP{i+1:03d}", "container_id": containers[i]["container_id"],
             "mode": containers[i]["destination"], "status": r.choice(["scheduled","departed","delivered"])}
            for i in range(12)]
for n, rows in [("ships",ships),("berths",berths),("cranes",cranes),("containers",containers),
                ("vehicles",vehicles),("drivers",drivers),("warehouses",warehouses),("dispatch",dispatch)]:
    put(n + ".json", rows)
