from __future__ import annotations

from dataclasses import dataclass


class ViennaUnavailableError(RuntimeError):
    pass


class StructureComparisonError(ValueError):
    pass


@dataclass(frozen=True)
class StructureComparison:
    secondary_structure_distance: int
    base_pair_distance: int
    method: str


def compare_structures(state_1: str, state_2: str) -> StructureComparison:
    try:
        import RNA  # type: ignore
    except Exception as exc:  # pragma: no cover - depends on optional system package
        raise ViennaUnavailableError(
            "ViennaRNA Python package is required for structure comparison. "
            "Install it with a ViennaRNA-compatible Python environment before using /api/compare."
        ) from exc

    try:
        distance = int(RNA.bp_distance(state_1, state_2))
    except Exception as exc:  # pragma: no cover - exercised only with ViennaRNA installed
        raise StructureComparisonError(f"ViennaRNA could not compare the stored structures: {exc}") from exc

    return StructureComparison(
        secondary_structure_distance=distance,
        base_pair_distance=distance,
        method="ViennaRNA.RNA.bp_distance",
    )

