#!/bin/bash
# Runs the letter test on the version you have checked out.  bash ../docs/review/2026-12-31/letter_test/run.sh OUT.json
# Needs the backend on http://127.0.0.1:8000 (or API=...) and the installed frontend. It copies two files into the app and removes them again.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); app=${FRONTEND:-$PWD/frontend}; out=${1:-../letters.json}; [[ $out = /* ]] || out=$PWD/$out
[ -z "${MAILS:-}" ] || export MAILS=$(cd "$MAILS" && pwd)   # real answers instead of the 80, see people.py
[ -d "$app/src/shopping" ] || { echo "Start this from the root of the repository, or set FRONTEND."; exit 1; }
[ -e "$app/src/letter_test" ] && { echo "$app/src/letter_test exists already."; exit 1; }
mkdir "$app/src/letter_test"; trap 'rm -r "$app/src/letter_test"' EXIT
cp "$here/letters.test.ts" "$here/mail_formats.ts" "$app/src/letter_test/"
(cd "$app" && ANSWERS="$here/answers_with_figures.json" OUT="$out" npx --no-install vitest run src/letter_test/letters.test.ts)
python3 "$here/score.py" "$out"
