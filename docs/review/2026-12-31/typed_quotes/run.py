"""Types every figure of the made-up quotes in quotes.json and prints what the app's price check says.

Start the backend, then from the root of the repository:

    python3 ../docs/review/2026-12-31/typed_quotes/run.py            (add -v for one line per quote)

It needs only Python and talks only to the backend, http://127.0.0.1:8000 or API=... The quotes end in January 2027, so
start the backend with scripts/backend.py, which gives it December 31, 2026 as its day.
Where a quote can be typed in two right ways (with or without an optional product, with or without the end date), one that passes is enough.
With buyer-decides.diff the check asks questions. Then every question is ticked, so the counts show what a careless buyer lets through.
"""
import json, os, pathlib, re, sys, urllib.error, urllib.request

API = os.environ.get("API", "http://127.0.0.1:8000")
QUOTES = json.loads((pathlib.Path(__file__).resolve().parent / "quotes.json").read_text())


def compare(stock, quote):
    body = {"offers": [{"id": "a", "reference": stock, "quote": quote}], "require_source": True}
    while True:
        request = urllib.request.Request(API + "/buyer/compare", json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            return json.load(urllib.request.urlopen(request, timeout=30))["results"][0]
        except urllib.error.HTTPError as error:
            if error.code != 422 or not body.pop("require_source", None):  # versions before the inbox do not know this field
                raise


def backend_day():
    """The day that the backend takes for today. It names it when an end date has passed."""
    old = {"selling_price": "1", "claimed_otd": "1", "expires_on": "2020-01-01", "source": "Out the door $1", "reviewed": True}
    said = " ".join(i["detail"] for i in compare("", old)["issues"])
    return (re.search(r"comparison date (\S+)", said) or [None, "2026-12-31"])[1]


def check(item):
    """The best result of all right ways to type the quote, after every question is ticked."""
    results = []
    for typed in item["typed"]:
        quote = {**typed, "source": item["text"], "reviewed": True}
        result = compare(item["stock"], quote)
        while open_questions := {i["wording"] for i in result["issues"] if i.get("wording")} - set(quote.get("answered", [])):
            quote["answered"] = sorted(open_questions | set(quote.get("answered", [])))
            result = compare(item["stock"], quote)
        results.append(result)
        if result["status"] == "ready":
            break
    return next((r for r in results if r["status"] == "ready"), results[0])


def names_500(result):
    """Does the check say that the figures and the total are $500 apart?"""
    difference, printed = result.get("difference"), result.get("written_lines")
    said = " ".join(i["detail"] for i in result["issues"])
    return (difference is not None and abs(float(difference)) == 500 and any(i["code"] == "math" for i in result["issues"])
            or bool(printed) and abs(float(printed["difference"])) == 500
            or bool(re.search(r"\$500(\.00)? (below|above|difference)", said)))


try:
    day = backend_day()
except OSError:
    sys.exit("NOT RUN: start the backend first.")
if day != "2026-12-31":
    sys.exit(f"The backend takes {day} for today, and the quotes end in January 2027. Start it with scripts/backend.py.")
sets = {}
for item in QUOTES:
    result = check(item)
    hit = names_500(result) if "total" in item["set"] else result["status"] == "ready"
    sets.setdefault(item["set"], []).append((item, hit, result))
    if "-v" in sys.argv:
        reasons = "; ".join(i["detail"] for i in result["issues"] if i["code"] != "review")
        print(f"{item['id']:5} {'yes' if hit else 'no ':3} {item['note'][:44]:44} {reasons[:140]}")
for name, text in (("complete", "complete cash quotes, every figure typed right: {} can be compared"),
                   ("charge not typed", "quotes that name a charge which the buyer did not type: {} can be compared"),
                   ("total 500 too high", "quotes whose total is $500 too high: the $500 is named in {}"),
                   ("the same with the right total", "of the same quotes with the right total: a gap of $500 is named in {}")):
    got = sets[name]
    yes = [item["id"] for item, hit, _ in got if hit]
    print(f"{len(got)} " + text.format(len(yes)) + (f" ({', '.join(yes)})" if 0 < len(yes) < 4 else ""))
