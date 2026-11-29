#!/usr/bin/env python3
"""Stamp a folded build at /site-fold.json: which refs built it and what each face holds.

A direct upload replaces the whole deployment, so "what is live" has to be answerable
from the deployment itself. This writes one small JSON file into the staged public tree:

    scripts/site-fold-stamp.py --stage <public> --library-ref <sha> --shelf-ref <ref>

The stamp is plain data — no secrets, no absolute host paths.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from datetime import datetime, timezone


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def count_games(public: str) -> int:
    n = 0
    for rootdir, _dirs, files in os.walk(os.path.join(public, "games")):
        if "index.html" in files and os.path.basename(rootdir) not in ("games", "arcade"):
            n += 1
    return n


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--stage", required=True, help="staged public/ dir")
    ap.add_argument("--library-ref", default="none")
    ap.add_argument("--library-branch", default="none")
    ap.add_argument("--shelf-ref", default="HEAD")
    ap.add_argument("--shelf-repo", default="none")
    args = ap.parse_args()
    public = os.path.abspath(args.stage)

    tiles = []
    try:
        tiles = (json.load(open(os.path.join(public, "games.json"), encoding="utf-8")) or {}).get("tiles") or []
    except (OSError, ValueError):
        tiles = []

    build_id = ""
    bp = os.path.join(public, "build.json")
    if os.path.isfile(bp):
        try:
            build_id = str(json.load(open(bp, encoding="utf-8")).get("build") or "")
        except ValueError:
            build_id = ""

    mw = os.path.join(public, "..", "functions", "_middleware.js")
    mw_sha = sha256_file(mw) if os.path.isfile(mw) else ""

    play_dirs = 0
    pp = os.path.join(public, "play")
    if os.path.isdir(pp):
        play_dirs = sum(1 for d in os.listdir(pp) if os.path.isdir(os.path.join(pp, d)))

    # The live Dust build is pinned by the publisher; record its identity so a later run
    # can prove it was shipped unchanged rather than rebuilt.
    dust = ""
    dust_index = os.path.join(public, "play", "dust-freight", "ed4223f", "index.html")
    if os.path.isfile(dust_index):
        dust = sha256_file(dust_index)

    stamp = {
        "site": "game.cluerholdings.com",
        "fold": 1,
        "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "library": {
            "ref": args.library_ref,
            "branch": args.library_branch,
            "tiles": len(tiles),
        },
        "shelf": {
            "ref": args.shelf_ref,
            "repo": args.shelf_repo,
            "build": build_id,
            "games": count_games(public),
        },
        "gate": {"middleware_sha256": mw_sha},
        "counts": {
            "files": sum(len(f) for _r, _d, f in os.walk(public)),
            "play_dirs": play_dirs,
        },
        "dust_build": {"release": "ed4223f", "index_sha256": dust} if dust else None,
    }
    with open(os.path.join(public, "site-fold.json"), "w", encoding="utf-8") as fh:
        json.dump(stamp, fh, indent=1, sort_keys=True)
        fh.write("\n")
    print("FOLD-STAMP library=%s shelf=%s tiles=%d games=%d files=%d" % (
        (args.library_ref or "")[:8], args.shelf_ref,
        len(tiles), stamp["shelf"]["games"], stamp["counts"]["files"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
