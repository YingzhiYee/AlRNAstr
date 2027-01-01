"""Read-only REL006 package. One transition is one observation, even with many windows."""

import hashlib
import json
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

VERSION = "v1.2.2"
RELEASE = "REL006"
# Pin the archive and the ordered hashes of summary, molecule and segment files.
# The db_sha256 in projections identifies the pre-cleaning source, not this archive.
SQLITE_SHA = "1e5732d9fb4f9e2db6760611a9db9d4fb2d3c52de0eb1398f2f88dc31cdcc683"
PROJECTIONS_SHA = "2ae88fee3a237353a8f1b0e85897ce5695960311174a2a6c7219a6fe206dc08e"
SIDES = ("state_a", "state_b")


def require(ok, context):
    if not ok:
        raise ValueError(f"Invalid {RELEASE} data: {context}")


def read_package(root: Path):
    raw = (root / "sqlite_archive/rna_v12_clean.sqlite").read_bytes()
    require(hashlib.sha256(raw).hexdigest() == SQLITE_SHA, "archive hash")
    files = [
        root / "EXPORT_SUMMARY.json",
        *sorted(root.glob("molecules/*.json")),
        *sorted(root.glob("segments/*.json")),
    ]
    payloads = {p: p.read_bytes() for p in files}
    digest = hashlib.sha256()
    for data in payloads.values():
        digest.update(hashlib.sha256(data).digest())
    require(digest.hexdigest() == PROJECTIONS_SHA, "projection hash or file inventory")
    meta = json.loads(payloads.pop(files[0]))
    require(
        meta["cleaned_sqlite_sha256"] == SQLITE_SHA
        and meta["release"] == RELEASE
        and meta["version"] == VERSION,
        "manifest",
    )
    return raw, meta, payloads


def fields(row, names):
    return {k: row[k] for k in names.split()}


def positions(intervals):
    return [
        (i["chain_role"], p)
        for i in intervals
        for p in range(i["ref_lo"], i["ref_hi"] + 1)
    ]


def dbn_pairs(text):
    symbols = dict(
        zip("([{<ABCDEFGHIJKLMNOPQRSTUVWXYZ", ")]}>" + "abcdefghijklmnopqrstuvwxyz")
    )
    stacks = {v: [] for v in symbols.values()}
    result = set()
    for i, c in enumerate(text.replace("&", "")):
        if c == ".":
            continue
        if c in symbols:
            stacks[symbols[c]].append(i)
        else:
            require(c in stacks and stacks[c], "unmatched closing bracket")
            result.add((stacks[c].pop(), i))
    require(not any(stacks.values()), "unclosed DBN")
    return result


def state_view(data, meta, common):
    seq = data["sequence"]
    coords = positions(data["intervals"])
    state_id = data["state_id"]
    require(
        len(set(coords))
        == len(coords)
        == len(seq)
        == len(data["dbn"].replace("&", "")),
        state_id,
    )
    residues = []
    for block in data["intervals"]:
        require(len(residues) + 1 == block["seg_lo"], state_id)
        for role, pos in positions([block]):
            residues.append(
                dict(
                    chain_role=role,
                    chain_id=block["chain_id"],
                    ref_pos=pos,
                    parent_base=seq[len(residues)],
                    comparison_excluded=(role, pos) not in common,
                )
            )
        require(len(residues) == block["seg_hi"], state_id)
    annotations = []
    main = set()
    for pair in data["pairs"]:
        i, j = (pair["global_pos_" + k] - 1 for k in "ab")
        for n, k in [(i, "a"), (j, "b")]:
            require(
                0 <= n < len(seq)
                and coords[n] == (pair["ref_role_" + k], pair["ref_pos_" + k])
                and seq[n] == pair["nt_" + k],
                state_id,
            )
        if pair["in_main_dbn"]:
            require(pair["is_normal"], state_id)
            main.add(tuple(sorted((i, j))))
        annotations.append(
            dict(
                i=i,
                j=j,
                chain_a=coords[i][0],
                chain_b=coords[j][0],
                tier="normal" if pair["is_normal"] else "noncanonical",
                **fields(
                    pair,
                    "ref_pos_a ref_pos_b is_pseudoknot is_cross_chain is_normal in_main_dbn lw_class",
                ),
            )
        )
    require(
        main == dbn_pairs(data["dbn"]) and len(main) == data["n_dbn_pairs"], state_id
    )
    require(
        len(annotations) == data["n_pairs_total"]
        and sum(p["is_normal"] for p in annotations)
        == len(main) + len(data["dropped_pairs"]),
        state_id,
    )
    return dict(
        **fields(
            meta,
            "state_id pdb_id method method_en resolution state_class source_type structure_basis",
        ),
        **fields(
            data,
            "sequence dbn structure_source structure_source_en n_normal_pairs n_dbn_dropped_pairs n_dbn_pairs",
        ),
        n_nts=len(seq),
        chain_count=len({r for r, _ in coords}),
        blocks=len(data["intervals"]),
        residues=residues,
        pairs=annotations,
    )


def key(pair):
    return tuple(sorted((pair["chain_" + end], pair["ref_pos_" + end]) for end in "ab"))


def site(pos):
    return dict(chain_role=pos[0], ref_pos=pos[1])


def regions(a, b):
    def partners(pairs):
        out = defaultdict(set)
        for x, y in pairs:
            out[x].add(y)
            out[y].add(x)
        return out

    left, right = partners(a), partners(b)
    result = []
    for role, pos in sorted(left.keys() | right.keys()):
        x, y = left[role, pos], right[role, pos]
        if x == y:
            continue
        fate = "gain" if not x else "loss" if not y else "switch"
        if not result or result[-1]["role"] != role or result[-1]["end"] + 1 != pos:
            result.append(dict(role=role, start=pos, end=pos, fates=[]))
        result[-1]["end"] = pos
        result[-1]["fates"].append(fate)
    return result


def compare(states, normal):
    """Compare endpoint sets independently for normal pairs and all adopted pairs."""
    sides = []
    for s in states:
        residues = s["residues"]
        sides.append(
            {
                key(p): p["tier"]
                for p in s["pairs"]
                if (not normal or p["is_normal"])
                and not any(residues[p[k]]["comparison_excluded"] for k in ("i", "j"))
            }
        )
    a, b = sides

    def unique(first, second):
        return [
            dict(a=site(x), b=site(y), tier=first[x, y])
            for x, y in sorted(first.keys() - second.keys())
        ]

    return dict(
        lost_pairs=unique(a, b),
        gained_pairs=unique(b, a),
        shared=len(a.keys() & b.keys()),
        regions=regions(a, b),
        display_change_count=len(a.keys() ^ b.keys()),
    )


def projection(doc, metas, unordered):
    common = set(positions(doc["comparable_range_json"]["intervals"]))
    states = [state_view(doc[k], meta, common) for k, meta in zip(SIDES, metas)]
    keys = [
        {
            (r["chain_role"], r["ref_pos"])
            for r in s["residues"]
            if not r["comparison_excluded"]
        }
        for s in states
    ]
    require(keys[0] == keys[1], "common positions")
    if "metric" in doc:
        require(keys[0] == common, "incomplete molecule")
    else:
        require(
            all(
                all(pt in common for pt in key(p)) for st in states for p in st["pairs"]
            ),
            "out-of-range pair",
        )
    comparisons = {
        mode: dict(
            **compare(states, mode == "normal"),
            unordered=unordered,
            mode=mode,
            comparable_residue_count=len(keys[0]),
        )
        for mode in ("normal", "all")
    }
    return dict(
        states=states,
        comparisons=comparisons,
        boundary=[
            fields(
                p,
                "scope ref_role_a ref_pos_a ref_role_b ref_pos_b present_in is_normal partner_segment_ids",
            )
            for p in doc.get("cross_boundary_pairs", [])
        ],
    )


def verify_counts(t, view):
    n = view["comparisons"]["normal"]
    summary = (
        n["display_change_count"],
        len(n["gained_pairs"]),
        len(n["lost_pairs"]),
        n["shared"],
        view["comparisons"]["all"]["display_change_count"],
    )
    require(
        summary
        == tuple(
            t[k] for k in ("delta_bp", "n_gained", "n_lost", "n_shared", "delta_ext")
        ),
        t["trans_id"],
    )
    require(
        t["n_comparable"] == n["shared"] + n["display_change_count"]
        and abs(t["delta_bp_norm"] - t["delta_bp"] / t["n_comparable"]) <= 0.00005001,
        t["trans_id"],
    )


SOURCE = {
    "实验结构": "Experimental structure",
    "探针推断": "Probing inference",
    "纯计算": "Computational",
    "来源未证": "Unverified",
}


class Catalog:
    def __init__(self, root):
        raw, manifest, files = read_package(root)
        self.summaries = {}
        self.details = {}
        self.views = {}
        self.papers = {}
        self.search = {}
        self.sequences = {}
        with closing(sqlite3.connect(":memory:")) as db:
            db.deserialize(raw)
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA query_only=ON")
            require(
                db.execute("pragma integrity_check").fetchone()[0] == "ok"
                and not db.execute("pragma foreign_key_check").fetchone(),
                "SQLite integrity",
            )
            for t in db.execute("SELECT * FROM transition ORDER BY trans_id"):
                tid = t["trans_id"]

                def load(path):
                    obj = json.loads(files.pop(root / path))
                    require(
                        (obj["version"], obj["release"], obj["db_sha256"])
                        == (VERSION, RELEASE, manifest["db_sha256"]),
                        tid,
                    )
                    require(
                        all(
                            obj[k] == obj["states"][k] and obj[k]["state_id"] == t[k]
                            for k in SIDES
                        ),
                        tid,
                    )
                    return obj

                m = load(f"molecules/{tid}.json")
                require(
                    m["original_record_id"] == tid and m["molecule_id"] == t["rna_id"],
                    tid,
                )
                span = json.loads(
                    db.execute(
                        "select comparable_range_json from transition_range where trans_id=?",
                        (tid,),
                    ).fetchone()[0]
                )
                require(
                    all(
                        m["comparable_range_json"][k] == span[k]
                        for k in ["intervals", "partial_comparison"]
                    ),
                    tid,
                )
                metas = [
                    db.execute(
                        "select * from structure_state where state_id=?", (t[k],)
                    ).fetchone()
                    for k in SIDES
                ]
                unordered = t["membership_mode"] == "unordered"
                full = projection(m, metas, unordered)
                verify_counts(t, full)
                self.views[tid, 0] = full
                for i, ref in enumerate(m["segments"], 1):
                    seg = load(ref["file"])
                    require(
                        seg["trans_id"] == tid
                        and seg["segment_index"] == i
                        and seg["segment_id"] == ref["segment_id"]
                        and seg["comparable_range_json"] == m["comparable_range_json"],
                        tid,
                    )
                    self.views[tid, i] = projection(seg, metas, unordered)
                self.add(db.execute, t, m, metas)
        require(
            not files
            and len(self.summaries) == manifest["n_transitions"]
            and len(self.views) == manifest["n_segments"] + len(self.summaries),
            "inventory",
        )

    def add(self, q, t, m, metas):
        tid = t["trans_id"]
        r = q("select * from rna where rna_id=?", (t["rna_id"],)).fetchone()
        seq = q("select seq from sequence where rna_id=?", (t["rna_id"],)).fetchone()[0]
        self.sequences[tid] = seq.upper()
        aliases = [
            row[0]
            for row in q("select alias from rna_alias where rna_id=?", (t["rna_id"],))
        ]
        evidence = [
            fields(
                e,
                "ev_id ev_type state_id level strength function_strength description description_en figures figures_en page_ref locator locator_en cite_id source_class",
            )
            for e in m["evidence"]
        ]
        for paper in m["citations"]:
            self.papers.setdefault(paper["cite_id"], dict(paper, records=[]))[
                "records"
            ].append(tid)
        sources = [SOURCE[s["structure_source"]] for s in metas]
        row = dict(
            record_id=tid,
            snapshot_id=VERSION,
            release=RELEASE,
            name=m["molecule_name"],
            sequence_length=len(seq),
            segment_total=len(m["segments"]),
            evidence_count=len(evidence),
            sources=sorted(set(sources)),
            pdb_ids=sorted({s["pdb_id"] for s in metas if s["pdb_id"]}),
            partial=m["comparable_range_json"]["partial_comparison"],
            **fields(
                t,
                "rna_id trigger_type evidence_basis membership_mode mechanism_class change_metric fc_status fc_change delta_bp delta_ext n_gained n_lost n_shared n_comparable delta_bp_norm metric_version",
            ),
            **fields(m, "rna_type organism system_class"),
        )
        self.summaries[tid] = row
        self.details[tid] = dict(
            **row,
            **fields(m, "segments profile function_change citations comparable_range"),
            evidence=evidence,
            aliases=aliases,
            **fields(r, "gene gene_en rfam_acc"),
            state_sources=sources,
        )
        self.search[tid] = " ".join(
            str(x)
            for x in [
                *row.values(),
                r["gene"],
                r["rfam_acc"],
                *aliases,
                *(v for p in m["citations"] for v in p.values()),
            ]
            if x is not None
        ).casefold()

    def filter(self, q="", sequence="", source="", scope="website", **filters):
        for tid, r in self.summaries.items():
            if (
                scope == "partial"
                and not r["partial"]
                or scope == "multiple"
                and r["segment_total"] < 2
            ):
                continue
            if (
                scope == "noncanonical"
                and r["delta_bp"] != 0
                or scope in ("tested", "inferred_only", "not_tested")
                and r["fc_status"] != scope
            ):
                continue
            if source and source not in r["sources"]:
                continue
            if any(v and (r[k] or "Unspecified") != v for k, v in filters.items()):
                continue
            if (
                q.strip().casefold() in self.search[tid]
                and sequence.strip().upper() in self.sequences[tid]
            ):
                yield r

    def stats(self, scope):
        rows = list(self.filter(scope=scope))
        records = [self.details[r["record_id"]] for r in rows]
        return dict(
            snapshot_id=VERSION,
            release=RELEASE,
            scope=scope,
            records=len(rows),
            states=2 * len(rows),
            segments=sum(r["segment_total"] for r in rows),
            evidence=sum(r["evidence_count"] for r in rows),
            partial=sum(r["partial"] for r in rows),
            multiple=sum(r["segment_total"] > 1 for r in rows),
            citations=len({p["cite_id"] for r in records for p in r["citations"]}),
            sources=Counter(s for r in records for s in r["state_sources"]),
            **{
                k: Counter(r[k] or "Unspecified" for r in rows)
                for k in (
                    "fc_status",
                    "trigger_type",
                    "evidence_basis",
                    "rna_type",
                    "organism",
                    "system_class",
                )
            },
        )
