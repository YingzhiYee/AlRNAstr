#!/usr/bin/env python3
"""Export exact statistics from a built candidate SQLite database."""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app import store
from backend.app.config import ROOT


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=ROOT / "data_release/builder/candidate_dataset.sqlite")
    parser.add_argument("--output", type=Path, default=ROOT / "docs/statistics-candidate.json")
    args = parser.parse_args()
    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    try:
        payload = store.stats(con)
    finally:
        con.close()
    if payload["status"] != "candidate":
        raise SystemExit("This script exports candidate statistics only")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(args.output)


if __name__ == "__main__":
    main()
