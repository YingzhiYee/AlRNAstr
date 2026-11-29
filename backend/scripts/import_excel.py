from __future__ import annotations

import argparse
from pathlib import Path

from sqlalchemy.orm import sessionmaker

from backend.app.database import Base, make_engine
from backend.app.services.importer import import_excel


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import RNA switch records from Excel.")
    parser.add_argument(
        "--source",
        default="data/structure switch.xlsx",
        help="Path to the Excel workbook.",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Override DATABASE_URL. Defaults to app settings.",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Delete existing RNA switch rows before importing.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    engine = make_engine(args.database_url)
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)
    with SessionLocal() as db:
        report = import_excel(Path(args.source), db, reset=args.reset)
    print(f"source={report.source}")
    print(f"imported={report.imported}")
    print(f"skipped={report.skipped}")
    for warning in report.warnings:
        print(f"warning={warning}")


if __name__ == "__main__":
    main()

