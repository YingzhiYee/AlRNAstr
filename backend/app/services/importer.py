from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import delete
from sqlalchemy.orm import Session

from backend.app.models import RnaSwitch

CORE_COLUMNS = ["name", "species", "sequence", "on_state", "off_state"]
RNA_ALPHABET = re.compile(r"[^ACGUT]", re.IGNORECASE)


@dataclass
class ImportResult:
    source: str
    imported: int = 0
    skipped: int = 0
    warnings: list[str] = field(default_factory=list)


def clean_text(value: Any) -> str | None:
    if pd.isna(value):
        return None
    text = str(value).replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n+", "\n", text)
    text = text.strip()
    return text or None


def clean_sequence(value: Any) -> str | None:
    text = clean_text(value)
    if not text:
        return None
    sequence = RNA_ALPHABET.sub("", text.upper()).replace("T", "U")
    return sequence or None


def clean_doi(value: Any) -> str | None:
    text = clean_text(value)
    if not text:
        return None
    text = text.strip()
    text = re.sub(r"^(doi|DOI)\s*[:：]\s*", "", text)
    text = re.sub(r"^https?://doi\.org/", "", text, flags=re.IGNORECASE)
    return text.strip() or None


def _is_complete_core(row: pd.Series) -> bool:
    return all(clean_text(row.get(column)) for column in CORE_COLUMNS)


def import_excel(path: str | Path, db: Session, reset: bool = False) -> ImportResult:
    source = str(path)
    result = ImportResult(source=source)
    workbook_path = Path(path)
    if not workbook_path.exists():
        raise FileNotFoundError(f"Excel source not found: {source}")

    df = pd.read_excel(workbook_path)
    missing_columns = [column for column in CORE_COLUMNS if column not in df.columns]
    if missing_columns:
        raise ValueError(f"Missing required column(s): {', '.join(missing_columns)}")

    if reset:
        db.execute(delete(RnaSwitch))

    for index, row in df.iterrows():
        row_number = int(index) + 2
        if row.isna().all():
            result.skipped += 1
            result.warnings.append(f"Row {row_number}: skipped empty row.")
            continue
        if not _is_complete_core(row):
            result.skipped += 1
            result.warnings.append(f"Row {row_number}: skipped because a core field is missing.")
            continue

        switch_name = clean_text(row.get("name"))
        species = clean_text(row.get("species"))
        sequence = clean_sequence(row.get("sequence"))
        state_1 = clean_text(row.get("on_state"))
        state_2 = clean_text(row.get("off_state"))

        if not all([switch_name, species, sequence, state_1, state_2]):
            result.skipped += 1
            result.warnings.append(f"Row {row_number}: skipped after normalization removed required content.")
            continue

        db.add(
            RnaSwitch(
                switch_name=switch_name,
                species=species,
                sequence=sequence,
                length=len(sequence),
                category=None,
                state_1_name="on_state",
                state_1_dot_bracket=state_1,
                state_2_name="off_state",
                state_2_dot_bracket=state_2,
                inducer=switch_name,
                inducer_type=None,
                function=None,
                doi=clean_doi(row.get("doi")),
                publication_year=None,
                journal=None,
                remarks=clean_text(row.get("remarks")),
            )
        )
        result.imported += 1

    db.commit()
    return result

