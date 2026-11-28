#!/usr/bin/env bash
# fold-selftest.sh — prove the fold verifier fails closed.
#
# Builds a synthetic stage that IS a folded site and one that is NOT (shelf face
# removed), then asserts verify-fold.py accepts the first and rejects the second.
# Run before trusting a deploy that passed verify-fold.
set -uo pipefail
cd "$(dirname "$0")"
PY=python3
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
fails=0

make_stage() {  # $1 = dir, $2 = with-shelf(1/0)
  local d=$1 shelf=$2
  mkdir -p "$d/public/games/arcade" "$d/public/catalog" "$d/functions"
  printf '<!doctype html><html><head><title>t</title></head><body><nav><a href="/shelf/">go</a></nav><h2>The studio shelf</h2><div id="grid"></div></body></html>' > "$d/public/index.html"
  head -c 25000 /dev/zero | tr '\0' ' ' >> "$d/public/index.html"
  [ "$shelf" = 1 ] && { mkdir -p "$d/public/shelf"
    { printf '<html><head><base href="/"></head><body>shelf'; head -c 1500 /dev/zero | tr '\0' ' '; printf '</body></html>'; } > "$d/public/shelf/index.html"; }
  cp "$d/public/index.html" "$d/public/catalog/index.html"
  printf 'exports.x=1\n' > "$d/functions/_middleware.js"
  "$PY" - "$d" <<'PY'
import json, os, sys
d = sys.argv[1]
tiles = [{"name": f"g{i}", "url": f"/games/a{i}/index.html"} for i in range(60)]
json.dump({"tiles": tiles}, open(os.path.join(d, "public", "games.json"), "w"))
for i in range(6):
    p = os.path.join(d, "public", "games", f"a{i}")
    os.makedirs(p, exist_ok=True)
    open(os.path.join(p, "index.html"), "w").write("<html>game</html>")
PY
}

echo "== folded stage should PASS"
make_stage "$TMP/good" 1
if "$PY" verify-fold.py --stage "$TMP/good" > "$TMP/good.log" 2>&1; then
  echo "PASS  folded stage accepted"
else
  echo "FAIL  folded stage rejected:"; sed 's/^/    /' "$TMP/good.log"; fails=$((fails+1))
fi

echo "== stage with the shelf face removed should FAIL"
make_stage "$TMP/half" 0
if "$PY" verify-fold.py --stage "$TMP/half" > "$TMP/half.log" 2>&1; then
  echo "FAIL  half site was accepted by the verifier"; fails=$((fails+1))
else
  echo "PASS  half site rejected"
  grep -q 'FAIL  shelf app at /shelf/' "$TMP/half.log" && echo "PASS  rejection names the missing shelf" || {
    echo "FAIL  rejection did not name the shelf"; sed 's/^/    /' "$TMP/half.log"; fails=$((fails+1)); }
fi

[ $fails -eq 0 ] && echo "FOLD SELFTEST OK" || echo "FOLD SELFTEST FAILED ($fails)"
exit $fails
