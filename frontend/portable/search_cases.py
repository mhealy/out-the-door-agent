"""Freeze the four fictional cars in #57 under eight explicit search choices."""

import asyncio
import json
from itertools import product

from app.api.inventory import search
from app.config import Settings
from app.domain.dealer_search import Filters, Search, VehicleChoice
from app.providers.practice_market import PRACTICE_ZIP
from app.services.dealer_review import recheck


async def examples():
    cases = []
    settings = Settings(_env_file=None, inventory_csv="", autodev_enabled=False)
    for price, priority, miles in product(
        ("ad", "otd"), ("required", "preferred"), (25, 30)
    ):
        filters = Filters(
            zip_code=PRACTICE_ZIP,
            radius=miles,
            condition="new",
            choices=[
                VehicleChoice(
                    min_year=2026,
                    max_year=2026,
                    make="Alder",
                    model="Cove",
                    trim="Touring",
                )
            ],
            price_limit="31000",
            price_basis=price,
            **{priority: ["Heated seats"]},
        )
        report = await search(Search(source="sample", filters=filters), settings)
        if report.status != "ok":
            raise ValueError("Practice search was unavailable.")
        cars = [
            r
            for r in report.results.rows
            if r.ad.make == "Alder"
            and r.ad.model == "Cove"
            and r.ad.trim == "Touring"
            and r.ad.year == 2026
            and r.ad.condition == "new"
        ]
        if len(cars) != 4:
            raise ValueError("Check the exercise against the practice market.")
        cases.append(
            {
                "keys": [price, priority, "near" if miles == 25 else "far"],
                "cars": [
                    {
                        "row": row.model_dump(mode="json"),
                        "question": recheck(row.ad, filters, report).draft,
                    }
                    for row in sorted(cars, key=lambda r: r.ad.distance_miles)
                ],
            }
        )
    return cases


if __name__ == "__main__":
    print(json.dumps(asyncio.run(examples())))
