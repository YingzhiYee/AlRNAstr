from __future__ import annotations

from io import BytesIO, StringIO

import pandas as pd

from backend.app.models import RnaSwitch

EXPORT_COLUMNS = [
    "switch_id",
    "switch_name",
    "species",
    "sequence",
    "length",
    "category",
    "state_1_name",
    "state_1_dot_bracket",
    "state_2_name",
    "state_2_dot_bracket",
    "inducer",
    "inducer_type",
    "function",
    "doi",
    "publication_year",
    "journal",
    "remarks",
]


def records_to_rows(records: list[RnaSwitch]) -> list[dict]:
    return [{column: getattr(record, column) for column in EXPORT_COLUMNS} for record in records]


def export_csv(records: list[RnaSwitch]) -> bytes:
    output = StringIO()
    pd.DataFrame(records_to_rows(records), columns=EXPORT_COLUMNS).to_csv(output, index=False)
    return output.getvalue().encode("utf-8-sig")


def export_xlsx(records: list[RnaSwitch]) -> bytes:
    output = BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        pd.DataFrame(records_to_rows(records), columns=EXPORT_COLUMNS).to_excel(
            writer,
            sheet_name="rna_switches",
            index=False,
        )
    output.seek(0)
    return output.read()


def export_fasta(records: list[RnaSwitch]) -> bytes:
    lines: list[str] = []
    for record in records:
        lines.append(f">{record.switch_id}|{record.switch_name}|{record.species}")
        lines.append(record.sequence)
    return ("\n".join(lines) + "\n").encode("utf-8")


def export_dotbracket(records: list[RnaSwitch]) -> bytes:
    lines: list[str] = []
    for record in records:
        lines.append(f">{record.switch_id}|{record.switch_name}|{record.species}|{record.state_1_name}")
        lines.append(record.sequence)
        lines.append(record.state_1_dot_bracket)
        lines.append(f">{record.switch_id}|{record.switch_name}|{record.species}|{record.state_2_name}")
        lines.append(record.sequence)
        lines.append(record.state_2_dot_bracket)
    return ("\n".join(lines) + "\n").encode("utf-8")

