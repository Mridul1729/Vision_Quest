# PortSync 🚢

**Smart Digital Twin and Intelligent Resource Platform for a GOES Port**

PortSync is a web platform that mirrors the operations of a single port, from ship arrival to rail or road dispatch. It recommends the best berth, crane, vehicle and driver for each ship, and it uses machine learning to predict waiting times, assess congestion and flag unusual activity.

> **Note:** The port data (ships, cranes, vehicles, containers) is **simulated**, as allowed by the problem statement. The machine-learning models are trained on `data/port_data.csv`.

---

## 1. Problem Statement

A port is a high-throughput hub where each ship spends only about 5 to 7 minutes at the berth. Docks, cranes, vehicles, drivers, warehouses and rail or road dispatch are largely coordinated by hand, so a small delay ripples through the whole operation.

PortSync is **one connected platform** that sees every resource, synchronises them and recommends the best decision at every step.

**Pain points addressed**

| Pain point | How PortSync addresses it |
|---|---|
| Manual resource allocation | Recommendation engine picks berth, cranes, vehicle and driver |
| Idle equipment | Alerts when cranes or berths sit idle while ships wait |
| Container waiting time | Container lifecycle tracking and dispatch queues |
| Dock congestion | ML waiting-time prediction + rule-based congestion level |
| Poor coordination | One shared live dashboard for all teams |
| No centralised visibility | Single digital-twin view of the whole port |
| Delayed dispatch | Warehouse early warnings, rail and road dispatch planning |

---

## 2. Features

### Dashboard
- Port health score (0–100) and key numbers (ships waiting, berth occupancy, crane utilisation, fleet availability, average turnaround, idle equipment, warehouse usage, containers handled, active alerts).
- **Port flow** strip: Ship Arrives → Dock Allocation → Crane Assignment → Vehicle Allocation → Driver Assignment → Warehouse → Rail/Road Dispatch, each with live counts.
- **AI assessment** cards: predicted waiting time, congestion level and anomaly check, based on the live port state.
- **Berth map** showing which ship is at which berth and how far along it is.

### Ships & Docks
- Table of all ships with size, cargo, priority, status and ETA or berth.
- **Recommend** button for waiting ships: shows the best berth, cranes, vehicle and driver, the reasons, and estimated berth and dispatch time. **Apply** performs the allocation.

### Fleet & Equipment
- Cranes (status, assigned ship), vehicles (type, status, fuel, health, driver) and drivers (duty, trips, assigned vehicle).

### Containers
- A lifecycle board: `waiting → allocated → loading → in transit → delivered`.
- Search by container ID, bill of lading or ship name. Shows yard location, rail or road destination and a flag for sensitive cargo.

### Warehouse & Dispatch
- Yard capacity, zone usage and an early warning when the warehouse is nearly full.
- Rail and road dispatch queues.

### Alerts & Reports
- Live alerts: dock congestion, idle equipment, priority cargo waiting, low fuel, warehouse capacity and equipment under maintenance.
- Event log of docking events and gate passes.
- Utilisation reports for berths, cranes and fleet.

### What-if AI
- Edit any port condition (waiting ships, berths, cranes, containers, ship size, workload) and run the ML models.
- Quick scenarios: +2 waiting ships, −1 crane, +1 berth, +10% workload.
- Compares the scenario with the live port's predicted waiting time.

### Digital-twin controls (top bar)
- **Advance cycle**: moves the simulation forward one step.
- **Auto-allocate**: allocates all waiting ships, high-priority first.
- **Live mode**: advances automatically every 4 seconds.
- **Reset**: restarts the simulation.

---

## 3. Project Structure

```
PortSync/
│
├── main.py                 # Flask app: runs everything (start here)
├── sim.py                  # Simulated port + recommendation engine
├── app.py                  # ML prediction logic (from the AI team)
├── api.py                  # Teammates' FastAPI backend (its helper functions are reused)
├── data_loader.py          # Loads the team's data/*.json files
├── make_sample_data.py     # Creates SAMPLE data/*.json only if they are missing
├── train_model.py          # ML training script (from the AI team)
├── requirements.txt        # Python dependencies
├── README.md               # This file
├── AI_README.md            # Documentation of the ML component
│
├── data/
│   ├── port_data.csv       # Training data for the ML models
│   └── ships.json, berths.json, cranes.json, containers.json,
│       vehicles.json, drivers.json, warehouses.json, dispatch.json
│
├── models/
│   ├── portsync_model.pkl  # Trained XGBoost waiting-time model
│   └── anomaly_model.pkl   # Trained Isolation Forest model
│
├── templates/
│   └── index.html          # Web UI page
│
└── static/
    ├── style.css           # Original theme (colours, cards, layout)
    ├── extra.css           # Additional styles for the new screens
    ├── script.js           # Front-end logic (dashboard, simulation, what-if)
    ├── team.js             # "Team Data" tab
    └── voice.js            # Voice assistant
```

`app.py` and `train_model.py` may sit next to `main.py` or inside a `model/` folder; `main.py` finds them in either place.

### What each file does

| File | Purpose |
|---|---|
| `main.py` | Starts the Flask server, makes sure the ML models exist, imports the prediction logic from `app.py`, and exposes the API used by the web page. |
| `sim.py` | The digital twin: simulated berths, cranes, vehicles, drivers, ships, containers and warehouse; the recommendation engine; alerts; KPIs. |
| `app.py` | Unchanged. Contains `PortData` (input validation) and `predict()` (waiting time, congestion level, anomaly detection). |
| `train_model.py` | Unchanged. Trains the XGBoost and Isolation Forest models and saves them to `models/`. |
| `templates/index.html` | The page layout with tabs. |
| `static/script.js` | Fetches data from the API and draws every screen. |
| `static/style.css`, `extra.css` | The visual theme. |

---

## 4. Installation and Setup

**Requirements:** Python 3.9+

```bash
# 1. Get the project and go into its folder
cd PortSync

# 2. (Optional) create a virtual environment
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Run the app
python main.py
```

Open **http://127.0.0.1:5000** in your browser.

On first start, if `models/portsync_model.pkl` or `models/anomaly_model.pkl` are missing, `main.py` automatically runs `train_model.py` to create them (this needs `data/port_data.csv`). You can also train manually with `python train_model.py`.

---

## 5. How It Works

### 5.1 Overall flow

```
 Browser (index.html + script.js)
        │   fetch JSON
        ▼
 main.py (Flask API)
   ├── sim.py ........ simulated port state, recommendations, alerts
   └── app.py ........ ML models → waiting time, congestion, anomaly
                          ▲
                 models/*.pkl (trained by train_model.py)
```

1. The browser asks `main.py` for the port state.
2. `sim.py` produces the current simulated state (ships, equipment, containers, warehouse, KPIs, alerts).
3. `main.py` turns that state into six numbers and passes them to the ML models through `app.py`.
4. The combined result is returned to the browser, which draws the screens.

### 5.2 The simulation (`sim.py`)

The port has **6 berths** (2 large, 2 medium, 2 small; one under maintenance), **8 cranes** (one under maintenance), **10 vehicles** (trucks, rail wagons, reach stackers) and **10 drivers**. Ships arrive over time with a size, cargo amount and priority.

Each **cycle** (one click of *Advance cycle*):
- Approaching ships get closer and become *waiting* when they arrive.
- Waiting ships accumulate waiting time.
- Docked ships progress; after 3 cycles they depart, freeing their berth, cranes, vehicle and driver. Their containers move to *in transit*, then *delivered*, and gate passes are logged.
- Warehouse usage drifts up and down.
- New ships may arrive.

A ship's status moves through: `approaching → waiting → docked → departed`.

### 5.3 The recommendation engine

For a waiting ship, `recommend()` chooses:

| Resource | Rule |
|---|---|
| **Berth** | The smallest vacant berth that is still large enough for the ship |
| **Cranes** | Idle cranes, up to the number the ship size needs (small 1, medium 2, large 3) |
| **Vehicle** | The idle vehicle with the best fuel and health score, with a bonus for the right type (rail wagon if most cargo goes by rail, otherwise terminal truck) |
| **Driver** | An on-duty, free driver with the fewest trips |
| **Time estimates** | Berth time falls as more cranes are assigned; dispatch time adds travel time for rail or road |

If something is missing (e.g. no free berth), the recommendation lists **blockers** and cannot be applied. `allocate()` applies a recommendation; `auto_allocate()` does this for every waiting ship, high priority first.

### 5.4 The machine-learning part

Two models trained on `data/port_data.csv` (see `AI_README.md` for details):

- **XGBoost Regressor**: predicts vessel waiting time in hours.
- **Isolation Forest**: flags unusual combinations of port conditions.

**Inputs (six values):** `waiting_ships`, `available_berths`, `active_cranes`, `container_count`, `ship_size`, `port_workload`.

**How the live port state becomes those inputs** (`ai_inputs()` in `sim.py`):

| Input | Taken from |
|---|---|
| `waiting_ships` | Number of ships currently waiting |
| `available_berths` | Vacant, usable berths |
| `active_cranes` | Cranes currently working |
| `container_count` | Containers on waiting and docked ships |
| `ship_size` | The most common size among waiting ships (or docked ships if none wait) |
| `port_workload` | Berth occupancy, crane utilisation, warehouse fill and queue pressure combined into a 0–100 score |

**Outputs** (from `app.py`):
- Predicted waiting time (hours)
- Congestion level **LOW / MEDIUM / HIGH** with reasons. HIGH if predicted wait ≥ 12 h, workload ≥ 85%, or ≥ 9 waiting ships with ≤ 2 berths. MEDIUM if predicted wait ≥ 9 h, workload ≥ 70%, or ≥ 7 ships with ≤ 3 berths.
- Anomaly status and score (lower score = more unusual). An anomaly is **not** automatically congestion; it means the pattern is unusual and worth investigating.

### 5.5 Port health score

Starts at 100 and is reduced for waiting ships (up to −40), warehouse usage above 70%, and idle cranes while ships are waiting.

---

## 6. API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/` | The web UI |
| GET | `/api/state` | Full port state, KPIs, alerts, events and AI assessment |
| POST | `/api/advance` | Advance the simulation one cycle, returns new state |
| POST | `/api/auto` | Auto-allocate all waiting ships, returns new state |
| GET | `/api/recommend/<ship_id>` | Recommendation for one waiting ship |
| POST | `/api/allocate` | Apply the recommendation. Body: `{"ship_id": "S03"}` |
| POST | `/api/reset` | Restart the simulation |
| POST | `/api/predict` | What-if: run the ML models on any inputs |

**Example: `POST /api/predict`**

```json
{
  "waiting_ships": 8,
  "available_berths": 3,
  "active_cranes": 6,
  "container_count": 3500,
  "ship_size": "large",
  "port_workload": 75.5
}
```

Response:

```json
{
  "predicted_waiting_time_hours": 13.49,
  "unit": "hours",
  "congestion": {
    "level": "HIGH",
    "alert": "High congestion detected. Immediate operational review recommended.",
    "reasons": ["High predicted ship waiting time"]
  },
  "anomaly_detection": {
    "is_anomaly": false,
    "status": "Normal",
    "anomaly_score": -0.42
  }
}
```

*(Values are illustrative.)* Invalid input returns HTTP 400 with the reasons.

---

## 7. Configuration and Tuning

| What | Where | Notes |
|---|---|---|
| Ship-size dropdown values | `SHIP_SIZES` in `main.py` | Must match the `ship_size` values in `port_data.csv` |
| Number of berths, cranes, vehicles, drivers | `reset()` in `sim.py` | |
| Cranes needed per ship size | `NEED_CRANES` in `sim.py` | |
| Ship cargo ranges | `BASE` in `sim.py` | |
| Time at berth (cycles) | `DURATION` in `sim.py` | |
| Warehouse capacity | `WH_CAPACITY` in `sim.py` | |
| Port-workload formula | `ai_inputs()` in `sim.py` | Tune if predictions look unrealistic compared with the training data |
| Live-mode speed | `setInterval(..., 4000)` in `script.js` | Milliseconds |
| Colours | `:root` variables in `style.css` / `extra.css` | |

---

## 8. Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| `FileNotFoundError: data/port_data.csv` | Run from the project folder and make sure the CSV is in `data/` |
| `ModuleNotFoundError` | Run `pip install -r requirements.txt` |
| AI cards say "AI models unavailable" | The model files may be missing or incompatible. Delete `models/*.pkl` and run again so they retrain. |
| Prediction errors about `ship_size` | Update `SHIP_SIZES` in `main.py` to match the CSV |
| Predictions look unrealistic | Tune `ai_inputs()` in `sim.py` (see above) |
| Port at `5000` already in use | Change the port in the last line of `main.py`: `flask_app.run(port=5001)` |

---

## 9. Limitations

- All operational data is simulated; there is no connection to real port systems.
- The simulation state lives in memory, so restarting the server resets it, and all browser sessions share one port.
- Only a few sample containers are tracked per ship.
- The ML models are trained on a small dataset (300 rows), so predictions are indicative.

---

## 10. Future Scope

- Real-time data from port systems and IoT sensors (cranes, vehicles, GPS tracking)
- Weather-based waiting-time prediction
- AI demand forecasting and predictive maintenance
- Carbon-emission and sustainability monitoring
- Offline-capable tracking for poor connectivity
- Voice or chat assistant for operators
- Persistent database and user roles

---

## 11. Technology Stack

- **Backend:** Python, Flask
- **Machine learning:** XGBoost, scikit-learn (Isolation Forest), pandas, joblib
- **Input validation:** Pydantic (via the existing `app.py`)
- **Frontend:** HTML, CSS, vanilla JavaScript

---

## 12. Team Data tab (`data_loader.py` + `api.py`)

The **Team Data** tab shows the real JSON datasets from the backend team:

- `data_loader.py` reads `data/ships.json`, `berths.json`, `cranes.json`, `containers.json`, `vehicles.json`, `drivers.json`, `warehouses.json` and `dispatch.json`.
- `api.py`'s `build_port_features()` counts waiting ships, available berths, active cranes and containers, and calculates a port workload.
- Those features go to the AI models in `app.py`, giving a waiting-time prediction, congestion level and anomaly check for the dataset.
- Each ship has **Predict wait** (uses that ship's size) and **Berth** (uses `api.py`'s `recommend_berth()`).

Expected fields: ships `ship_id, name, size, status ("waiting")`, berths `berth_id, status ("available")`, cranes `status ("active")`. Other files can have any fields; they are shown as generic tables.

**Sample data:** if a JSON file is missing, `make_sample_data.py` creates a sample one so the tab works. It never overwrites your team's real files. Drop the real files into `data/` to use them.

API endpoints added: `GET /api/team/data`, `GET /api/team/predict/<ship_id>`, `GET /api/team/recommend/<ship_id>`.

> `api.py` and `app.py` are separate FastAPI apps from the team. PortSync does not start them; it imports their functions into the Flask app so everything runs with one command. They can still be run on their own with `uvicorn`.

---

## 13. Voice assistant

Click the round microphone button (bottom right). Tap 🎤 and speak, or type in the box. Replies are shown and spoken aloud (the **Speak replies** box turns speech off).

| Say | What happens |
|---|---|
| "status" | Health, waiting ships, predicted wait, congestion |
| "advance" | Moves the simulation one cycle |
| "auto allocate" | Allocates all waiting ships |
| "recommend ship 3" | Reads out the best berth, cranes, vehicle and driver |
| "allocate ship 3" | Applies the allocation |
| "how many ships are waiting" | Queue count |
| "predicted wait time" / "congestion" / "anomaly" | AI results |
| "alerts" / "warehouse" / "berths" / "cranes" | Reads that information |
| "what if 3 more ships" / "what if 2 fewer cranes" | Runs a what-if scenario |
| "live mode on" / "live mode off" | Starts or stops live mode |
| "open ships" / "open warehouse" / "open alerts" / "open team data" | Switches tab |
| "reset", "help" | Restart simulation, list commands |

**Notes:** voice input uses the browser's built-in speech recognition. It works in **Chrome or Edge** on `localhost` (allow the microphone when asked); Firefox and some other browsers don't support it, but typing commands always works. It needs no extra server, key or cost. Recognition may send audio to the browser vendor's speech service, so an internet connection is needed for the microphone.
