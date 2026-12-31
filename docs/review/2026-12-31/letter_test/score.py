"""Scores a result of letters.test.ts:  python3 score.py results/reviewed_version.json [more files]

The rules were written before the first run and stand in SCORING.md. “Usable” are the 54 answers to a deal with a valid cash price.
"""
import collections, json, pathlib, statistics, sys

HERE = pathlib.Path(__file__).resolve().parent
ANSWERS = {a["id"]: a for a in json.loads((HERE / "answers_with_figures.json").read_text())}


def same(read, printed):
    try:
        return abs(float(read) - printed) < 0.005
    except (TypeError, ValueError):
        return False


for name in sys.argv[1:]:
    rows = json.loads(pathlib.Path(name).read_text())
    print(f"\n{name}")
    print(f"{'how the answer arrives':<28}{'usable':>7}{'ready':>7}{'after typing':>14}{'nowhere to type':>17}   the others: ready, after typing")
    for form in dict.fromkeys(row["form"] for row in rows):
        n = collections.Counter()
        for row in (r for r in rows if r["form"] == form):
            good = ANSWERS[row["id"]]["kind"] in ("clean", "addon")
            ready = row["end"].startswith("review")
            typed = ready or row.get("after", "").startswith("review")
            group = "usable" if good else "other"
            n[group] += 1; n[group, "ready"] += ready; n[group, "typed"] += typed
            n[group, "nowhere"] += not ready and row.get("after", "no place to type") == "no place to type"
        print(f"{form:<28}{n['usable']:>7}{n['usable', 'ready']:>7}{n['usable', 'typed']:>14}{n['usable', 'nowhere']:>17}   {n['other']}: {n['other', 'ready']}, {n['other', 'typed']}")
    saved = any(r["form"] == "the saved mail" for r in rows)
    plain = [r for r in rows if r["form"] in ("plain text, nothing quoted", "the saved mail")]
    for letter, label in (("A", "the app’s own letter"), ("B", "the letter with nine lines")):
        mine = [r for r in plain if r["id"][0] == letter]
        total = [r["id"] for r in mine if same(r.get("total"), ANSWERS[r["id"]]["printed"])]
        price = [r["id"] for r in mine if same(r.get("price"), dict(map(tuple, ANSWERS[r["id"]]["lines"]))["Selling price"])]
        print(f"read{'' if saved else ' in plain text'}, {label}: total right in {len(total)} of {len(mine)}, selling price in {len(price)}")
        if saved:  # the two counts for the decision in proposed issue 3
            usable = [r for r in mine if ANSWERS[r["id"]]["kind"] in ("clean", "addon")]
            typed = sum(r["end"].startswith("review") or r.get("after", "").startswith("review") for r in usable)
            print(f"  of its {len(usable)} answers with a valid cash price {typed} can be compared after typing, and {sum(r['id'] in total and r['id'] in price for r in usable)} have both numbers read right without typing")
    wrong = [f"{r['id']} ({r['total']}, printed {ANSWERS[r['id']]['printed']:.2f})" for r in plain if r.get("total") and not same(r["total"], ANSWERS[r["id"]]["printed"])]
    print(f"totals read wrong{'' if saved else ', in plain text'}:", ", ".join(wrong) or "none")
    first = collections.Counter(r["end"] for r in plain if ANSWERS[r["id"]]["kind"] in ("clean", "addon"))
    print(f"where the usable {'' if saved else 'plain '}answers stop first:", "; ".join(f"{count} {where}" for where, count in first.most_common()))
    for inline, label in ((False, "plain, or with the letter quoted below"), (True, "typed between the lines")):
        asked = [len(r["asked"]) for r in rows if "asked" in r and (r["form"] == "typed between the lines") == inline
                 and ANSWERS[r["id"]]["kind"] in ("clean", "addon") and r.get("after", "").startswith("review")]
        if any(asked):
            print(f"questions to tick in a usable answer, {label}: {statistics.median(asked):g} at the median, {max(asked)} at most, none in {asked.count(0)} of {len(asked)}")
    others = [r for r in rows if r["form"] in ("plain text, nothing quoted", "typed between the lines", "the saved mail") and ANSWERS[r["id"]]["kind"] not in ("clean", "addon")]
    print(f"others that pass after typing{'' if saved else ', in plain text'}:", ", ".join(f"{r['id']} ({ANSWERS[r['id']]['kind']})" for r in others if r["end"].startswith("review") or r.get("after", "").startswith("review")) or "none")
