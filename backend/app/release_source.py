"""Provision immutable release inputs separately from the application image."""

import os
import re
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from .config import ROOT
from .release import RELEASE, Catalog, require

MAX_ARCHIVE = 64 * 1024 * 1024
MAX_UNPACKED = 96 * 1024 * 1024
MEMBER = re.compile(
    r"(EXPORT_SUMMARY\.json|sqlite_archive/rna_v12_clean\.sqlite|molecules/TRS[0-9]+\.json|segments/TRS[0-9]+_S[0-9]+\.json)"
)


def unpack(archive, root):
    """Accept a package or the single wrapping directory of a release archive."""
    with zipfile.ZipFile(archive) as z:
        total = 0
        seen = set()
        for entry in z.infolist():
            parts = entry.filename.split("/")
            require(
                ".." not in parts and not entry.filename.startswith("/"), "archive path"
            )
            name = entry.filename
            if not MEMBER.fullmatch(name):
                name = "/".join(parts[1:])
            if not MEMBER.fullmatch(name):
                continue
            total += entry.file_size
            require(
                total <= MAX_UNPACKED and name not in seen, "archive size or duplicate"
            )
            seen.add(name)
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(z.read(entry))


def fetch_archive(url, archive, token=None):
    # Never send credentials to a redirect target. GitHub assets redirect to
    # short-lived signed HTTPS URLs, so only authenticate the first request.
    headers = {"Accept": "application/octet-stream"}
    if token:
        headers["Authorization"] = "Bearer " + token
    with httpx.Client(timeout=60, follow_redirects=False) as client:
        for _ in range(4):
            require(urlsplit(url).scheme == "https", "HTTPS required")
            with client.stream("GET", url, headers=headers) as response:
                if response.is_redirect and response.next_request:
                    url = str(response.next_request.url)
                    headers = {}
                    continue
                require(
                    response.status_code == 200, f"archive HTTP {response.status_code}"
                )
                for block in response.iter_bytes():
                    require(archive.tell() + len(block) <= MAX_ARCHIVE, "archive size")
                    archive.write(block)
                archive.seek(0)
                return
        raise ValueError("Too many archive redirects")


def load_catalog():
    url = os.getenv("RNA_FROZEN_URL")
    if not url:
        return Catalog(Path(os.getenv("RNA_FROZEN_DIR", ROOT / "local_data" / RELEASE)))
    require(not os.getenv("RNA_FROZEN_DIR"), "choose one data source")
    with (
        tempfile.TemporaryDirectory() as directory,
        tempfile.TemporaryFile() as archive,
    ):
        try:
            fetch_archive(url, archive, os.getenv("RNA_FROZEN_TOKEN"))
        except httpx.HTTPError:
            raise RuntimeError("Could not retrieve frozen archive") from None
        unpack(archive, Path(directory))
        return Catalog(Path(directory))
