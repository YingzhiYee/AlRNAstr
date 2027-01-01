"""Synthetic regressions always run. Package checks require an external REL006 directory."""

import csv
import io
import os
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import frozen
from backend.app.release import Catalog, compare, dbn_pairs, positions
from backend.app.release_source import unpack


def test_normal_vs_all_and_excluded_partner():
    def state(items):
        return dict(
            residues=[dict(comparison_excluded=(i == 3)) for i in range(4)],
            pairs=[
                dict(
                    i=i,
                    j=j,
                    chain_a="a",
                    chain_b="a" if j != 2 else "b",
                    ref_pos_a=i + 1,
                    ref_pos_b=j + 1,
                    is_normal=normal,
                    tier="normal" if normal else "noncanonical",
                )
                for i, j, normal in items
            ],
        )

    a = state([(0, 1, True), (1, 3, True)])
    b = state([(0, 1, False), (1, 2, False)])
    normal = compare([a, b], True)
    all_pairs = compare([a, b], False)
    assert len(normal["lost_pairs"]) == 1 and not normal["gained_pairs"]
    assert all_pairs["shared"] == 1 and all_pairs["display_change_count"] == 1
    assert all_pairs["gained_pairs"][0]["b"] == {"chain_role": "b", "ref_pos": 3}
    assert {r["role"] for r in all_pairs["regions"]} == {"a", "b"}


def test_blocks_and_pseudoknots():
    assert positions(
        [
            dict(chain_role="a", ref_lo=8, ref_hi=9),
            dict(chain_role="a", ref_lo=15, ref_hi=15),
        ]
    ) == [("a", 8), ("a", 9), ("a", 15)]
    assert dbn_pairs("([&A)]a") == {(0, 3), (1, 4), (2, 5)}
    for bad in ["([)", "..)", ".?"]:
        with pytest.raises(ValueError):
            dbn_pairs(bad)


def test_bad_archive_and_unsafe_members(tmp_path):
    (tmp_path / "sqlite_archive").mkdir()
    (tmp_path / "sqlite_archive/rna_v12_clean.sqlite").write_bytes(b"wrong")
    with pytest.raises(ValueError, match="archive hash"):
        Catalog(tmp_path)
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        z.writestr("../EXPORT_SUMMARY.json", "invalid")
    with pytest.raises(ValueError, match="archive path"):
        unpack(data, tmp_path)


def test_cloud_requires_credentials(monkeypatch):
    monkeypatch.setattr(frozen, "load_catalog", lambda: None)
    monkeypatch.setenv("RNA_ACCESS", "private")
    monkeypatch.delenv("RNA_REVIEW_PASSWORD", raising=False)
    with pytest.raises(ValueError, match="private password"), TestClient(frozen.app):
        pass
    password = "only-a-test-password"
    monkeypatch.setenv("RNA_REVIEW_PASSWORD", password)
    with TestClient(frozen.app) as c:
        assert c.get("/api/health").status_code == 200
        for path in [
            "/",
            "/docs",
            "/openapi.json",
            "/api/v1/download",
            "/api/v1/stats",
        ]:
            assert c.get(path).status_code == 401
        assert c.get("/docs", auth=("review", password)).status_code == 200
    monkeypatch.setenv("RNA_ACCESS", "local")
    with TestClient(frozen.app, base_url="http://external.example") as c:
        assert c.get("/docs").status_code == 403


@pytest.fixture(scope="module")
def release_client():
    if not os.environ.get("RNA_FROZEN_DIR"):
        pytest.skip("Set RNA_FROZEN_DIR to check an authorized release")
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("RNA_ACCESS", "local")
        patch.delenv("RNA_FROZEN_URL", raising=False)
        with TestClient(frozen.app) as c:
            yield c


def test_frozen_scopes_and_exports(release_client):
    c = release_client
    for scope in (
        "website",
        "multiple",
        "partial",
        "tested",
        "inferred_only",
        "not_tested",
        "noncanonical",
    ):
        params = {"scope": scope}
        stats = c.get("/api/v1/stats", params=params).json()
        assert c.get("/api/v1/stats/download", params=params).json() == stats
        rows = c.get("/api/v1/download", params=dict(params, format="json")).json()[
            "items"
        ]
        ids = [x["record_id"] for x in rows]
        assert (
            len(ids)
            == len(set(ids))
            == stats["records"]
            == sum(stats["fc_status"].values())
        )
        assert sum(r["segment_total"] for r in rows) == stats["segments"]
        assert sum(stats["sources"].values()) == stats["states"] == len(ids) * 2
        assert (
            c.get("/api/v1/publications", params=params).json()["total"]
            == stats["citations"]
        )
        csv_rows = csv.DictReader(
            io.StringIO(
                c.get("/api/v1/download", params=params).content.decode("utf-8-sig")
            )
        )
        assert [r["record_id"] for r in csv_rows] == ids
        if scope == "noncanonical":
            assert rows and all(x["delta_bp"] == 0 and x["delta_ext"] > 0 for x in rows)
    for query in ("scope=thesis", "limit=101", "sort=bogus", "offset=-1"):
        assert c.get("/api/v1/records?" + query).status_code == 422
    for path in (
        "/sqlite_archive/rna_v12_clean.sqlite",
        "/EXPORT_SUMMARY.json",
        "/api/v1/records/unknown",
    ):
        assert c.get(path).status_code == 404


def test_each_molecule_and_segment(release_client):
    c = release_client
    records = c.get("/api/v1/records?limit=100").json()
    assert records["total"] == len(records["items"])
    for record in records["items"]:
        path = "/api/v1/records/" + record["record_id"]
        full = c.get(path).json()
        assert (
            full["comparisons"]["normal"]["display_change_count"] == record["delta_bp"]
        )
        assert full["comparisons"]["all"]["display_change_count"] == record["delta_ext"]
        assert (
            c.get(path + "?segment=" + str(record["segment_total"] + 1)).status_code
            == 404
        )
        for idx in range(1, record["segment_total"] + 1):
            part = c.get(path, params={"segment": idx}).json()
            assert part["function_change"] == full["function_change"]
            assert part["evidence"] == full["evidence"]
            assert part["segment_index"] == idx
            for st in part["states"]:
                excluded = {
                    i for i, r in enumerate(st["residues"]) if r["comparison_excluded"]
                }
                assert all(st["dbn"].replace("&", "")[i] == "." for i in excluded)
                assert not any(
                    pair[k] in excluded for pair in st["pairs"] for k in ("i", "j")
                )
            for mode in ("normal", "all"):
                comp = c.get(
                    path + "/compare", params={"mode": mode, "segment": idx}
                ).json()
                assert comp["display_change_count"] == len(comp["lost_pairs"]) + len(
                    comp["gained_pairs"]
                )
                assert comp["regions"] == part["comparisons"][mode]["regions"]


def test_archive_redirect_drops_token(monkeypatch):
    import httpx

    from backend.app import release_source

    requests = []
    client = httpx.Client

    def respond(request):
        requests.append(request)
        if len(requests) == 1:
            return httpx.Response(
                302, headers={"Location": "https://storage.example/archive"}
            )
        return httpx.Response(200, content=b"test zip payload")

    monkeypatch.setattr(
        httpx,
        "Client",
        lambda **kw: client(transport=httpx.MockTransport(respond), **kw),
    )
    out = io.BytesIO()
    release_source.fetch_archive("https://example.org/asset", out, "fake")
    assert requests[0].headers["Authorization"] == "Bearer fake"
    assert "Authorization" not in requests[1].headers
    assert out.read() == b"test zip payload"
    with pytest.raises(ValueError, match="HTTPS"):
        release_source.fetch_archive("http://example.org/asset", out)


def test_wrong_projection_bytes_are_rejected(tmp_path, release_client):
    original = Path(os.environ["RNA_FROZEN_DIR"])
    (tmp_path / "sqlite_archive").symlink_to(original / "sqlite_archive")
    (tmp_path / "molecules").symlink_to(original / "molecules")
    (tmp_path / "segments").symlink_to(original / "segments")
    (tmp_path / "EXPORT_SUMMARY.json").write_text("{}")
    with pytest.raises(ValueError, match="projection hash"):
        Catalog(tmp_path)
