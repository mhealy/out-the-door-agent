"""Fictional market. These amounts and sellers are deliberately unrelated to real ads."""

from collections.abc import Callable
from datetime import datetime, timedelta
from decimal import Decimal
from typing import ClassVar

from app.domain.dealer_search import Ad, InventoryPage, Lookup
from app.providers.dealer_feed import utcnow

PRACTICE_ZIP = "77002"


class PracticeMarket:
    # Independent fictional replies for the eight #57 exercises. No feed can
    # set these amounts. They never enter the garage or cash-quote ranking.
    example_totals: ClassVar[dict[str, Decimal]] = {
        "B-114": Decimal(32040),
        "S-216": Decimal(30970),
        "W-428": Decimal(30795),
    }

    def __init__(self, now: Callable[[], datetime] = utcnow):
        self.now = now

    async def search(self, criteria: Lookup) -> InventoryPage:
        now = self.now()
        if criteria.zip_code != PRACTICE_ZIP:
            return InventoryPage(status="unsupported_area", observed_at=now)
        origin = now.replace(hour=0, minute=0, second=0, microsecond=0)
        ads: list[Ad] = []

        def add(
            dealer: str,
            stock: str,
            distance: float | None,
            price: str | None,
            exterior: str,
            features: list[str],
            **other,
        ):
            ads.append(
                Ad.model_validate(
                    {
                        "dealer": dealer,
                        "dealer_id": dealer.casefold().replace(" ", "-"),
                        "listing_id": stock,
                        "stock": stock,
                        "city": "Houston",
                        "state": "TX",
                        "year": 2026,
                        "make": "Alder",
                        "model": "Cove",
                        "trim": "Touring",
                        "condition": "new",
                        "body": "SUV",
                        "mileage": 7 + len(ads),
                        "price": price,
                        "price_terms": "unconditional" if price else "unknown",
                        "exterior": exterior,
                        "interior": "Charcoal",
                        "features": features,
                        "distance_miles": distance,
                        "distance_basis": "sample" if distance is not None else None,
                        "updated_at": origin - timedelta(minutes=45 * (len(ads) + 1)),
                        "availability": "listed",
                    }
                    | other
                )
            )

        add(
            "Brookside",
            "B-114",
            8,
            "30200",
            "Glacier Blue",
            ["Heated seats", "AWD", "Apple CarPlay"],
            absent_features=["Sunroof"],
        )
        add(
            "Summit",
            "S-216",
            16,
            "29870",
            "Pearl White",
            ["AWD", "Blind spot monitor"],
            interior="Gray",
        )
        add(
            "Copper Hill",
            "C-322",
            22,
            "28900",
            "Forest Green",
            ["Heated seats", "Sunroof"],
            price_terms="conditional",
            price_note="Trade-in required",
        )
        add(
            "Willow",
            "W-428",
            28,
            "29940",
            "Steel Gray",
            ["Heated seats", "Apple CarPlay"],
            interior="Tan",
        )
        add(
            "North Bend",
            "N-125",
            25,
            "31000",
            "Silver",
            ["Heated seats", "Hybrid", "AWD"],
            trim="Limited",
            year=2025,
        )
        add(
            "Elm Park",
            "E-613",
            6,
            "28900",
            "Sunset Red",
            ["Hybrid", "Apple CarPlay"],
            trim="SEL",
            absent_features=["Heated seats"],
        )
        add(
            "Bay Point",
            "BP-721",
            14,
            None,
            "White",
            ["Sunroof"],
            trim="Blue",
            msrp="31450",
            interior=None,
        )
        shared = {
            "make": "Briar",
            "model": "Coast",
            "trim": "Sport",
            "year": 2024,
            "condition": "used",
            "vin": "1TEST2345R0000012",
            "certified": True,
            "mileage": 21024,
        }
        add("Elm Park", "E-814", 6, "26750", "Blue", ["Heated seats", "AWD"], **shared)
        add("Pine Ridge", "P-851", 17, "26950", "Blue", ["AWD"], **shared)
        add(
            "Brookside",
            "B-901",
            8,
            "25000",
            "Ink Black",
            ["Hybrid", "Sunroof"],
            make="Briar",
            model="Coast",
            trim="Sport",
            year=2023,
            condition="used",
            certified=False,
            mileage=39000,
            availability="sold",
        )
        add(
            "Willow",
            "W-912",
            28,
            "23599",
            "Graphite",
            ["Hybrid"],
            make="Briar",
            model="Coast",
            trim="Sport",
            condition="used",
            year=2024,
            mileage=29734,
            updated_at=origin - timedelta(days=4),
        )
        add(
            "North Bend",
            "N-450",
            25,
            "26400",
            "White",
            ["Heated seats", "Electric"],
            make="Vale",
            model="Tide",
            trim="Plus",
            body="Sedan",
            condition="used",
            year=2025,
            mileage=19112,
        )
        add(
            "Fox Run",
            "F-323",
            None,
            "27900",
            "Gray",
            ["Electric", "Apple CarPlay"],
            make="Vale",
            model="Tide",
            trim="Base",
            body="Sedan",
            price_terms="unknown",
            updated_at=None,
            city=None,
            state=None,
        )
        add(
            "Summit",
            "S-310",
            16,
            "38100",
            "Deep Blue",
            ["4WD", "Towing package"],
            make="Alder",
            model="Mesa",
            trim="Trail",
            body="Truck",
        )
        add(
            "Pine Ridge",
            "P-260",
            17,
            "32700",
            "Gray",
            ["Third row", "Apple CarPlay"],
            make="Vale",
            model="Atlas",
            trim="Family",
            body="Minivan",
            availability="in_transit",
        )
        return InventoryPage(
            status="ok", observed_at=now, pages=1, total=len(ads), ads=ads
        )
