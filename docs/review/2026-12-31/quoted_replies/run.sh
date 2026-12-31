#!/bin/bash
# Runs the 100 replies on the version you have checked out.  bash ../docs/review/2026-12-31/quoted_replies/run.sh OUT.json
# Needs the backend on http://127.0.0.1:8000 (or API=...) and the installed frontend. It copies one file into the app and removes it again.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); app=${FRONTEND:-$PWD/frontend}; out=${1:-../replies.json}; [[ $out = /* ]] || out=$PWD/$out
[ -d "$app/src/shopping" ] || { echo "Start this from the root of the repository, or set FRONTEND."; exit 1; }
[ -e "$app/src/quoted_replies" ] && { echo "$app/src/quoted_replies exists already."; exit 1; }
mkdir "$app/src/quoted_replies"; trap 'rm -r "$app/src/quoted_replies"' EXIT
cp "$here/replies.test.ts" "$app/src/quoted_replies/"
(cd "$app" && REPLIES="$here" OUT="$out" npx --no-install vitest run src/quoted_replies/replies.test.ts --silent=false)
