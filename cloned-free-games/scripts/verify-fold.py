#!/usr/bin/env python3
"""Fail-closed check that a staged tree is ONE folded site: library + studio shelf.

The two publishers that used to own game.cluerholdings.com each uploaded a complete
deployment, so each silently erased the other's face. This verifier is the gate that
makes a half-site undeployable: a stage missing the shelf app, the library face, the
gate function, or a single shipped shelf game is a FAIL, not a warning.

    scripts/verify-fold.py --stage <stage> [--shelf-src <shelf checkout>]

Reads: <stage>/public/**, <stage>/functions/_middleware.js,
       <shelf-src>/games/live.txt (the shelf's own ship list)

Prints one line per check plus a JSON summary; exit 1 if any check FAILs.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys

MAX_PAGE_BYTES = 25 * 1024 * 1024  # Cloudflare Pages per-file limit


class Checker:
    def __init__(self) -> None:
        self.rows: list[dict] = []

    def add(self, name: str, ok: bool, detail: str = "") -> bool:
        self.rows.append({"check": name, "ok": bool(ok), "detail": detail})
        print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f" — {detail}" if detail else ""))
        return ok

    def warn(self, name: str, detail: str = "") -> None:
        self.rows.append({"check": name, "ok": True, "warn": True, "detail": detail})
        print(f"WARN  {name}" + (f" — {detail}" if detail else ""))

    @property
    def failed(self) -> list[dict]:
        return [r for r in self.rows if not r["ok"]]


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def shelf_live_paths(shelf_src: str) -> list[str]:
    """Ship list from the shelf checkout (games/live.txt), comments stripped."""
    p = os.path.join(shelf_src, "games", "live.txt")
    if not os.path.isfile(p):
        return []
    out = []
    for line in open(p, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        out.append(line)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--stage", required=True, help="stage dir (contains public/ + functions/)")
    ap.add_argument("--shelf-src", default="", help="shelf checkout whose games/live.txt is the ship list")
    ap.add_argument("--shelf-ref", default="", help="label only: which shelf ref was staged")
    ap.add_argument("--json-out", default="", help="write the summary here")
    args = ap.parse_args()

    stage = os.path.abspath(args.stage)
    public = os.path.join(stage, "public")
    c = Checker()

    if not c.add("stage/public exists", os.path.isdir(public), public):
        print(json.dumps({"ok": False}, indent=1))
        return 1

    # 1. The gate. A deployment without the sign-in middleware is never acceptable.
    mw = os.path.join(stage, "functions", "_middleware.js")
    mw_ok = c.add("gate function present", os.path.isfile(mw) and os.path.getsize(mw) > 0,
                  mw if os.path.isfile(mw) else "functions/_middleware.js missing")
    mw_sha = sha256_file(mw) if mw_ok else ""

    # 2. Library face at the root: the generated page with its shelf door and grid.
    root = os.path.join(public, "index.html")
    root_html = ""
    if c.add("library face at /", os.path.isfile(root) and os.path.getsize(root) > 20000,
             f"{os.path.getsize(root) if os.path.isfile(root) else 0} bytes"):
        root_html = open(root, encoding="utf-8", errors="replace").read()
    c.add("library face renders a grid", 'id="grid"' in root_html)
    c.add("front door links the studio shelf", "The studio shelf" in root_html and 'href="/shelf/"' in root_html)

    # 3. Shelf app at /shelf/, moved one level down with a base tag so its own links resolve.
    shelf = os.path.join(public, "shelf", "index.html")
    shelf_html = ""
    if c.add("shelf app at /shelf/", os.path.isfile(shelf) and os.path.getsize(shelf) > 1000):
        shelf_html = open(shelf, encoding="utf-8", errors="replace").read()
    c.add("shelf app keeps its links", '<base href="/">' in shelf_html)

    # 4. Library catalog alias + data file (old links and the page's own fetch).
    cat = os.path.join(public, "catalog", "index.html")
    c.add("library alias at /catalog/", os.path.isfile(cat))
    gj = os.path.join(public, "games.json")
    data = None
    if c.add("games.json present", os.path.isfile(gj)):
        try:
            data = json.load(open(gj, encoding="utf-8"))
        except ValueError as exc:
            c.add("games.json parses", False, str(exc))
    tiles = (data or {}).get("tiles") or []
    c.add("games.json carries tiles", len(tiles) > 50, f"{len(tiles)} tiles")

    # 5. Every local icon/art reference the page makes must exist as a file.
    missing = []
    for t in tiles:
        for key in ("icon", "art", "shot"):
            ref = (t.get(key) or "")
            if ref.startswith("/") and not os.path.isfile(os.path.join(public, ref.lstrip("/"))):
                missing.append(ref)
    # the generated inline art is a data: URI, so only real files can be missing
    c.add("tile art resolves on disk", not missing, f"{len(missing)} missing, e.g. {missing[:3]}" if missing else "")

    # 6. Every /play/ tile has its mirror, and the mirrors are actually shipped.
    def resolve_route(url: str) -> bool:
        rel = url.lstrip("/")
        target = os.path.join(public, rel)
        if url.endswith("/"):
            return os.path.isfile(os.path.join(target, "index.html"))
        return os.path.isfile(target) or os.path.isfile(os.path.join(target, "index.html"))

    play_tiles = [t for t in tiles if (t.get("url") or "").startswith("/play/")]
    play_missing = [t["url"] for t in play_tiles if not resolve_route(t["url"])]
    c.add("in-browser mirrors shipped", not play_missing,
          f"{len(play_tiles)} mirrors, {len(play_missing)} missing {play_missing[:3]}" if play_missing else
          f"{len(play_tiles)} mirrors")

    # 7. The shelf's own ship list must be fully present — a shelf face that lost a game
    #    is the failure the whole fold exists to prevent.
    if args.shelf_src:
        live = shelf_live_paths(args.shelf_src)
        absent = []
        for entry in live:
            if entry.endswith("/"):
                rel = os.path.join("games", entry.strip("/"), "index.html")
            else:
                rel = os.path.join("games", entry)
            if not os.path.isfile(os.path.join(public, rel)):
                absent.append(rel)
        c.add("every shelf live game shipped", bool(live) and not absent,
              f"{len(live)} in live.txt, missing {absent[:4]}" if absent else f"{len(live)} games")
    else:
        c.warn("shelf ship list", "no --shelf-src; counted games/ only")

    shelf_games = 0
    gdir = os.path.join(public, "games")
    for rootdir, _dirs, files in os.walk(gdir):
        if "index.html" in files and os.path.basename(rootdir) not in ("games", "arcade"):
            shelf_games += 1
    c.add("shelf games present in stage", shelf_games >= 5, f"{shelf_games} game dirs")

    build = os.path.join(public, "build.json")
    build_id = ""
    if os.path.isfile(build):
        try:
            build_id = str(json.load(open(build, encoding="utf-8")).get("build") or "")
        except ValueError:
            build_id = ""
        c.add("shelf build identity shipped", bool(build_id), f"/build.json build={build_id}")
    else:
        c.warn("shelf build identity", "/build.json absent (older shelf ref)")

    # 8. Pages refuses files over 25 MiB; catch it before the upload does.
    big = []
    for rootdir, _dirs, files in os.walk(public):
        for f in files:
            p = os.path.join(rootdir, f)
            try:
                if os.path.getsize(p) > MAX_PAGE_BYTES:
                    big.append(os.path.relpath(p, public))
            except OSError:
                pass
    c.add("no file over the 25 MiB Pages limit", not big, str(big[:3]))

    total = sum(len(f) for _r, _d, f in os.walk(public))
    summary = {
        "ok": not c.failed,
        "shelf_ref": args.shelf_ref,
        "files": total,
        "tiles": len(tiles),
        "play_mirrors": len(play_tiles),
        "shelf_games": shelf_games,
        "build_id": build_id,
        "middleware_sha256": mw_sha,
        "checks": c.rows,
    }
    print("FOLD-VERIFY " + json.dumps({k: summary[k] for k in
          ("ok", "files", "tiles", "play_mirrors", "shelf_games", "build_id", "middleware_sha256")}))
    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as fh:
            json.dump(summary, fh, indent=1)
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
