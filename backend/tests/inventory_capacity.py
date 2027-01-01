"""Local capacity and single-change check using fictional records only."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from random import Random
from time import perf_counter

from app.dealer_feed import _serialize
from app.domain.dealer_search import Ad, Filters, VehicleChoice
from app.providers.dealer_feed import parse_csv
from app.services.dealer_search import search_ads

now = datetime(2026, 12, 27, 23, tzinfo=UTC)
rng = Random(571)  # Fixed input corpus for repeatable comparisons.
choose = rng.choice


def fictional_car(i: int, maxed: bool = False) -> Ad:
    return Ad(
        dealer_id="D" + str(i % 32),
        dealer="Example" + str(i % 32),
        listing_id="L-" + str(i),
        stock="S-" + str(i),
        dealer_zip=choose(
            ["77005", "77012", "77304", "77414", "77840", "77584", "77002", "77401"]
        ),
        vin="1SAMPLE23T" + f"{i:07d}",
        year=choose([None, 2024, 2025, 2026, 2026]),
        make="Alder",
        model=choose(["Cove", "Cove", "Cove", None, "Mesa"]),
        trim=choose(["Touring", None, "Sport"]),
        condition=choose(["new", "used"]),
        body="SUV",
        mileage=5 + i % 78,
        features=["AWD", "CarPlay"]
        + (["Accessory " + str(n) for n in range(32)] if maxed else [])
        + (["Heated seats"] if i % 2 == 1 else []),
        absent_features=["Sunroof"] + (["Heated seats"] if i % 4 == 0 else []),
        price=Decimal(28300 + i % 4100),
        price_terms=choose(["unconditional", "unconditional", "unknown"]),
        availability="sold" if i % 27 == 0 else "listed",
        updated_at=now - timedelta(hours=i % 58),
        distance_miles=None,
        distance_basis=None,
    )


def main() -> None:
    for expanded in (False, True):
        data = _serialize([fictional_car(i, expanded) for i in range(5000)])
        print("payload", len(data))
        started = perf_counter()
        feed = parse_csv(data, "77002", now)
        assert len(feed.page.ads) == 5000, feed.problems[:2]
        ads = feed.page.ads
        parse_seconds = perf_counter() - started
        for args in [
            {},
            {
                "required": ["Heated seats"],
                "avoided": ["Sunroof"],
                "preferred": ["AWD"],
                "price_limit": "31000",
                "choices": [
                    VehicleChoice(
                        min_year=2026, make="Alder", model="Cove", trim="Touring"
                    )
                ],
            },
            {
                "required": ["option " + str(i) for i in range(10)],
                "avoided": ["excluded " + str(i) for i in range(10)],
                "preferred": ["wanted " + str(i) for i in range(10)],
            },
        ]:
            filters = Filters(zip_code="77002", radius=25, **args)
            start = perf_counter()
            result = search_ads(ads, filters, now)
            raw = result.model_dump_json().encode()
            print(
                "parse seconds",
                round(parse_seconds, 3),
                "screen seconds",
                round(perf_counter() - start, 3),
                "output",
                len(raw),
                result.counts,
                flush=True,
            )
            assert sum(result.counts.values()) == 5000
            assert len(result.rows) <= 180
            if result.rows:
                selection = result.rows[-1].ad
                review = search_ads(ads, filters, now, reviewing=selection)
                assert [r.ad for r in review.rows] == [selection]
    verify_suggestions(ads)


def verify_suggestions(ads: list[Ad]) -> None:
    print("cross-checks")
    seen = {}
    for run in range(750):
        sample = rng.sample(ads, 50)
        f = Filters(
            zip_code="77002",
            radius=choose([5, 10, 15, 25, 100]),
            under_radius=choose([True, False]),
            price_limit=choose([None, "29200", "33000"]),
            price_basis=choose(["ad", "ad", "otd"]),
            required=choose(
                [
                    [],
                    ["Heated seats"],
                    ["Heated seats", "Ventilated seats"],
                    ["AWD", "Heated seats"],
                    ["Sunroof"],
                ]
            ),
            choices=choose(
                [
                    [],
                    [
                        VehicleChoice(
                            min_year=choose([2026, 2025]),
                            make="Alder",
                            model="Cove",
                            trim=choose([None, "Touring"]),
                        )
                    ],
                ]
            ),
        )
        result = search_ads(sample, f, now)
        for option in result.alternatives:
            if option.kind == "radius":
                edited = f.model_copy(update={"radius": option.value})
            elif option.kind == "prefer":
                edited = f.model_copy(
                    update={
                        "required": [k for k in f.required if k != option.value],
                        "preferred": [option.value],
                    }
                )
            else:
                edited = f.model_copy(
                    update={
                        "choices": [
                            f.choices[0].model_copy(update={"min_year": option.value})
                        ]
                    }
                )
            alt = search_ads(sample, edited, now)
            assert (alt.counts["match"], alt.counts["check"]) == (
                option.matches,
                option.checks,
            ), (run, option, alt.counts, f)
            seen[option.kind] = seen.get(option.kind, 0) + 1
    print("verified", seen)
    assert set(seen) == {"radius", "prefer", "year"}


if __name__ == "__main__":
    main()
