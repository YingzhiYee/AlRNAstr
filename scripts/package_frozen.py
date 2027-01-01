"""Build an uploadable, verified REL006 artifact outside the Git tree."""

import argparse
import hashlib
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from backend.app.config import ROOT
from backend.app.release import RELEASE, Catalog, read_package
from backend.app.release_source import unpack


def build(source, output):
    if output.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError("Choose a location outside the repository")
    raw, meta, files = read_package(source)
    with tempfile.TemporaryFile() as handle:
        with ZipFile(handle, "w") as archive:

            def add(name, content):
                info = ZipInfo(name)
                info.compress_type = ZIP_DEFLATED
                archive.writestr(info, content)

            add("EXPORT_SUMMARY.json", (source / "EXPORT_SUMMARY.json").read_bytes())
            add(meta["cleaned_sqlite"], raw)
            for path, content in files.items():
                add(path.relative_to(source).as_posix(), content)
        with tempfile.TemporaryDirectory() as folder:
            unpack(handle, Path(folder))
            catalog = Catalog(Path(folder))
            print(RELEASE, catalog.stats("website")["records"], "records verified")
        handle.seek(0)
        data = handle.read()
    with output.open("xb") as f:
        f.write(data)
    print(hashlib.sha256(data).hexdigest(), output.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
