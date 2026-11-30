"""
PortSync - Flask entry point.        Run:  python main.py   ->   http://127.0.0.1:5000

This file ties everything together and does NOT change the team's code:
  * train_model.py  -> run once automatically if models/*.pkl are missing
  * app.py          -> PortData (validation) + predict()  (waiting time, congestion, anomaly)
  * data_loader.py  -> loads the team's JSON data (data/*.json)
  * api.py          -> build_port_features() + recommend_berth() are reused for the "Team Data" tab
  * sim.py          -> the live simulated digital twin (dashboard, allocation, what-if)
"""
import os
import runpy
import sys
from collections import Counter
from pathlib import Path

from flask import Flask, jsonify, render_template, request
from pydantic import ValidationError

BASE_DIR = Path(__file__).resolve().parent
os.chdir(BASE_DIR)  # the team's scripts use relative paths (models/, data/)
for folder in (BASE_DIR / "model", BASE_DIR):
    if folder.is_dir():
        sys.path.insert(0, str(folder))


def find_script(name):
    for folder in (BASE_DIR, BASE_DIR / "model"):
        if (folder / name).is_file():
            return folder / name
    raise FileNotFoundError(f"{name} not found next to main.py or in model/")


# ---- 1. Make sure the ML models exist (train them on first run) -------------
MODEL_FILES = [BASE_DIR / "models" / "portsync_model.pkl", BASE_DIR / "models" / "anomaly_model.pkl"]
if not all(p.is_file() for p in MODEL_FILES):
    print("Model files not found - running train_model.py ...")
    runpy.run_path(str(find_script("train_model.py")), run_name="__main__")

# ---- 2. Make sure there is team data (creates SAMPLE json only if missing) --
if (BASE_DIR / "make_sample_data.py").is_file():
    runpy.run_path(str(BASE_DIR / "make_sample_data.py"), run_name="__main__")

# ---- 3. Import the team's code ---------------------------------------------
from app import PortData                    # noqa: E402
from app import predict as run_prediction   # noqa: E402
import api as team_api                      # noqa: E402  (FastAPI module; we reuse its helper functions)
from data_loader import load_all_data       # noqa: E402
from sim import PortSim                     # noqa: E402

flask_app = Flask(__name__, template_folder="templates", static_folder="static")
flask_app.json.sort_keys = False   # keep JSON column order in the Team Data tables
sim = PortSim()
SHIP_SIZES = ["small", "medium", "large"]   # matches data/port_data.csv


def run_ai(values):
    return run_prediction(PortData(**values))


def full_state(message=None, ok=True):
    st = sim.state()
    try:
        st["ai"] = run_ai(st["ai_inputs"])
    except Exception as exc:
        st["ai"] = None
        st["ai_error"] = str(exc)
    st["message"], st["ok"] = message, ok
    return jsonify(st)


# ------------------------------------------------------------------ pages
@flask_app.route("/")
def index():
    return render_template("index.html", ship_sizes=SHIP_SIZES)


# ------------------------------------------------- live simulation (twin)
@flask_app.route("/api/state")
def api_state():
    return full_state()


@flask_app.route("/api/advance", methods=["POST"])
def api_advance():
    sim.advance()
    return full_state()


@flask_app.route("/api/reset", methods=["POST"])
def api_reset():
    sim.reset()
    return full_state("Simulation reset")


@flask_app.route("/api/recommend/<sid>")
def api_recommend(sid):
    rec = sim.recommend(sid)
    return (jsonify(rec), 200) if rec else (jsonify(error="Ship not found"), 404)


@flask_app.route("/api/allocate", methods=["POST"])
def api_allocate():
    ok, msg = sim.allocate((request.get_json(silent=True) or {}).get("ship_id", ""))
    return full_state(msg, ok)


@flask_app.route("/api/auto", methods=["POST"])
def api_auto():
    n = sim.auto_allocate()
    return full_state(f"Auto-allocated {n} ship(s)" if n else "Nothing could be allocated", bool(n))


@flask_app.route("/api/predict", methods=["POST"])
def api_predict():
    """What-if: run the ML models on any set of port conditions."""
    try:
        data = PortData(**(request.get_json(silent=True) or {}))
    except ValidationError as exc:
        details = [f"{'.'.join(str(x) for x in e['loc'])}: {e['msg']}" for e in exc.errors()]
        return jsonify(error="Invalid input", details=details), 400
    try:
        return jsonify(run_prediction(data))
    except Exception as exc:
        return jsonify(error="Prediction failed", details=[str(exc)]), 500


# ---------------------------------------- team data (data_loader + api.py)
def common_size(ships, only_waiting=True):
    pool = [s.get("size") for s in ships if s.get("status") == "waiting"] if only_waiting else []
    pool = pool or [s.get("size") for s in ships if s.get("size")]
    return Counter(pool).most_common(1)[0][0] if pool else "medium"


@flask_app.route("/api/team/data")
def team_data():
    """All of the team's JSON datasets + features (api.py) + AI assessment (app.py)."""
    try:
        data = load_all_data()
        feats = team_api.build_port_features()
    except Exception as exc:
        return jsonify(available=False, error=f"{type(exc).__name__}: {exc}")
    size = common_size(data["ships"])
    out = {"available": True, "data": data, "features": feats, "ship_size": size}
    try:
        out["ai"] = run_ai({**feats, "ship_size": size})
    except Exception as exc:
        out["ai"], out["ai_error"] = None, str(exc)
    return jsonify(out)


@flask_app.route("/api/team/predict/<ship_id>")
def team_predict(ship_id):
    """Per-ship prediction: api.py features + this ship's size -> app.py models."""
    try:
        ship = next((s for s in load_all_data()["ships"] if s.get("ship_id") == ship_id), None)
        if ship is None:
            return jsonify(error="Ship not found"), 404
        feats = team_api.build_port_features()
        result = run_ai({**feats, "ship_size": ship["size"]})
    except Exception as exc:
        return jsonify(error=f"{type(exc).__name__}: {exc}"), 500
    result.update(ship_id=ship_id, ship_name=ship.get("name"), ship_size=ship["size"], features_used=feats)
    return jsonify(result)


@flask_app.route("/api/team/recommend/<ship_id>")
def team_recommend(ship_id):
    rec = team_api.recommend_berth(ship_id)
    return (jsonify(rec), 200) if rec else (jsonify(error="Ship not found"), 404)


if __name__ == "__main__":
    flask_app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)), debug=True, use_reloader=False)
