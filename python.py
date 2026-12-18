"""
Optional backend for Maia and Leela Chess Zero analysis.
Runs on http://localhost:5000

Requirements:
  pip install flask flask-cors
  - lc0 binary installed and on PATH (or specify LC0_PATH)
  - Maia weight files downloaded (e.g. maia-1500.pb.gz)
  - Stockfish binary installed (optional fallback)

This uses python-chess to talk UCI to lc0.
"""

import os
import subprocess
import chess
import chess.engine
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

LC0_PATH = os.environ.get("LC0_PATH", "lc0")
MAIA_WEIGHTS = {
    "maia-1100": os.environ.get("MAIA_1100", "maia-1100.pb.gz"),
    "maia-1500": os.environ.get("MAIA_1500", "maia-1500.pb.gz"),
    "maia-1900": os.environ.get("MAIA_1900", "maia-1900.pb.gz"),
}
STOCKFISH_PATH = os.environ.get("STOCKFISH_PATH", "stockfish")

@app.route("/health")
def health():
    return jsonify({"status": "ok"})

@app.route("/analyze", methods=["POST"])
def analyze():
    data = request.get_json()
    engine = data.get("engine", "stockfish")
    fen = data.get("fen")
    depth = int(data.get("depth", 12))

    if not fen:
        return jsonify({"error": "missing fen"}), 400

    try:
        board = chess.Board(fen)
    except Exception as e:
        return jsonify({"error": f"invalid fen: {e}"}), 400

    if engine == "maia":
        return analyze_with_maia(board, depth)
    elif engine == "lc0":
        return analyze_with_lc0(board, depth)
    else:
        return analyze_with_stockfish(board, depth)

def analyze_with_lc0(board, depth):
    try:
        engine = chess.engine.SimpleEngine.popen_uci(LC0_PATH)
        info = engine.analyse(board, chess.engine.Limit(depth=depth))
        engine.quit()
        best = info.get("pv", [None])[0]
        score = info.get("score")
        eval_obj = None
        if score is not None:
            if score.is_mate():
                eval_obj = {"type": "mate", "value": score.mate()}
            else:
                eval_obj = {"type": "cp", "value": score.score()}
        return jsonify({
            "engine": "lc0",
            "bestmove": best.uci() if best else None,
            "evaluation": eval_obj,
            "pv": [m.uci() for m in info.get("pv", [])[:8]]
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

def analyze_with_maia(board, depth):
    # Maia is used via lc0 with the --weights flag
    weights = MAIA_WEIGHTS["maia-1500"]
    if not os.path.exists(weights):
        return jsonify({"error": f"Maia weights not found: {weights}"}), 500
    try:
        engine = chess.engine.SimpleEngine.popen_uci(
            [LC0_PATH, f"--weights={weights}"]
        )
        info = engine.analyse(board, chess.engine.Limit(depth=depth))
        engine.quit()
        best = info.get("pv", [None])[0]
        score = info.get("score")
        eval_obj = None
        if score is not None:
            if score.is_mate():
                eval_obj = {"type": "mate", "value": score.mate()}
            else:
                eval_obj = {"type": "cp", "value": score.score()}
        return jsonify({
            "engine": "maia",
            "bestmove": best.uci() if best else None,
            "evaluation": eval_obj,
            "pv": [m.uci() for m in info.get("pv", [])[:8]]
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

def analyze_with_stockfish(board, depth):
    try:
        engine = chess.engine.SimpleEngine.popen_uci(STOCKFISH_PATH)
        info = engine.analyse(board, chess.engine.Limit(depth=depth))
        engine.quit()
        best = info.get("pv", [None])[0]
        score = info.get("score")
        eval_obj = None
        if score is not None:
            if score.is_mate():
                eval_obj = {"type": "mate", "value": score.mate()}
            else:
                eval_obj = {"type": "cp", "value": score.score()}
        return jsonify({
            "engine": "stockfish",
            "bestmove": best.uci() if best else None,
            "evaluation": eval_obj,
            "pv": [m.uci() for m in info.get("pv", [])[:8]]
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)