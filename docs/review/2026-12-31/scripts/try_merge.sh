#!/bin/bash
# Rehearses the way to main in a throwaway copy that cannot push. Needs Git 2.40 or newer and a clone that has fetched the branches.
#   bash ../docs/review/2026-12-31/scripts/try_merge.sh [PATH_OF_YOUR_CLONE]
set -euo pipefail
case "$(git merge-tree -h 2>&1 || true)" in *merge-base*) ;; *) echo "This needs Git 2.40 or newer."; exit 1 ;; esac
source_repo=$(cd "${1:-.}" && git rev-parse --show-toplevel)
main=6378210     # today's main
garage=7cf6293   # head of #65
search=1298575   # head of #70
inbox=6975059    # head of #83
head=b36b7f0     # head of #86
copy=$(mktemp -d); trap 'rm -rf "$copy"' EXIT
git init -q "$copy/repo"; cd "$copy/repo"; git fetch -q "$source_repo" '+refs/*:refs/copied/*'
git config user.name rehearsal; git config user.email rehearsal@example.invalid
for commit in $main $garage $search $inbox $head; do git cat-file -e "$commit^{commit}" 2>/dev/null || { echo "Fetch the pull request branches first: $commit is not in your clone."; exit 1; }; done
tree() { git rev-parse "$1^{tree}"; }

echo "1. Three merge commits"
git checkout -q --detach $main
for step in "65 $garage" "70 $search" "86 $head"; do set -- $step
  git merge -q --no-ff -m "Merge #$1" "$2"
  [ "$(tree HEAD)" = "$(tree "$2")" ] && same="the same files as its branch" || same="NOT the files of its branch"
  echo "   #$1: tree $(tree HEAD | cut -c1-12), $same"
done
git merge-base --is-ancestor $inbox HEAD && echo "   #83 is part of it now."
git revert -m 1 --no-edit HEAD > /dev/null
[ "$(tree HEAD)" = "$(tree $search)" ] && echo "   Reverting the last merge gives the files of #70 exactly."

echo "2. If #65 is squashed first, and then #70"
git checkout -q --detach $main; git merge -q --squash $garage > /dev/null; git commit -qm "Squash #65"
if git merge -q --squash $search > /dev/null 2>&1; then echo "   no conflict"; else echo "   conflicts in $(git diff --name-only --diff-filter=U | wc -l) files"; fi

echo "3. The inbox without vehicle search: the commits after #70, on top of #65"
change=$(git commit-tree "$(tree $head)" -p $search -m inbox)
if list=$(git merge-tree --write-tree --name-only --no-messages --merge-base=$search $garage "$change"); then echo "   no conflict"; else echo "   conflicts in $(echo "$list" | tail -n +2 | grep -c .) files"; fi
echo "Nothing in your clone was changed."
