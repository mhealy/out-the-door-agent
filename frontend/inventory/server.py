"""Standalone, loopback-only Playwright harness. Never serves a user's inventory."""

import csv
import os
from datetime import UTC, datetime, timedelta
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal
from unittest.mock import patch

import httpx
import uvicorn

Scenario = Literal[
    "listed", "raised", "replaced", "sold", "stale", "second", "offline",
    "malformed", "incomplete_pair", "large", "reused_stock",
]
VIN = "1TEST2345T0000001"


def snapshot(path: Path, state: Scenario):
    if state == "offline":
        path.unlink(missing_ok=True)
        return
    updated = datetime.now(UTC) - timedelta(hours=52 if state == "stale" else 2)
    ad = {
        "dealer_id": "D1",
        "listing_id": "L1",
        "dealer": "Summit",
        "city": "Houston",
        "dealer_zip": "77005",
        "vin": "1TEST2345T0000002" if state == "replaced" else VIN,
        "stock": "S-216",
        "condition": "new",
        "year": 2026,
        "make": "Alder",
        "model": "Cove",
        "trim": "Touring",
        "body": "SUV",
        "features": "Heated seats|AWD",
        "price": "30400" if state == "raised" else "29870",
        "price_terms": "unconditional",
        "price_note": "",
        "updated_at": updated.isoformat(),
        "availability": "sold" if state == "sold" else "listed",
        "url": "https://summit.example.test/s-216",
    }
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(ad))
        writer.writeheader()
        if state == "large":
            for i in range(132):
                writer.writerow({
                    **ad, "listing_id": f"L-{i:03}", "stock": f"S-{i:03}",
                    "vin": f"1TEST2345T{i:07}", "dealer_zip": "77002" if i < 120 else "77005",
                    "price": "26700" if i == 127 else "28000" if i >= 128 else "30000",
                    "price_terms": "unknown" if i in {128, 129} else "unconditional",
                    "availability": "sold" if i >= 130 else "listed",
                    "url": f"https://summit.example.test/s-{i:03}",
                })
            return
        writer.writerow(ad)
        if state in {"second", "incomplete_pair", "reused_stock"}:
            writer.writerow({
                **ad,
                "dealer_id": "D2",
                "dealer": "Brookside",
                "url": "https://brookside.example.test/b-114",
                "stock": "S-216" if state == "reused_stock" else "B-114",
                "vin": "1TEST2345T0000002" if state == "reused_stock" else VIN,
                "price": "27050",
                "price_terms": "conditional",
                "price_note": "Trade-in required",
            })
        if state in {"malformed", "incomplete_pair"}:
            writer.writerow({**ad, "listing_id": "L3", "price": "invalid"})


def retail(request: httpx.Request):
    # Never opens a socket. Limit what leaves the server even in this test.
    params = request.url.params
    assert request.url.host == "api.auto.dev"
    assert set(params).issubset({
        "zip", "distance", "page", "limit", "includes", "sort",
        "includeUnpriced", "includeNoVdp", "includeNoPhotos",
        "retailListing.used", "vehicle.make", "vehicle.model",
    })
    if params["page"] == "2":
        return httpx.Response(429)
    row = {
        "vin": VIN,
        "vehicle": {"year": 2026, "make": "Alder", "model": "Cove", "trim": "Touring"},
        "retailListing": {
            "dealer": "Bay Park", "dealerId": "D3", "zip": "77005", "used": False,
            "price": 29995, "stockNumber": "P-032", "vdp": "https://bay.example.test/p-032",
            "primaryImage": "https://image.example.test/no",
        },
    }
    return httpx.Response(200, json={"data": [row], "total": 200})


def serve(root: Path):
    path = root / "market.csv"
    os.environ.update(
        OTD_DATABASE_URL=f"sqlite:///{root / 'purchase.db'}",
        OTD_LANGGRAPH_CHECKPOINT_PATH=str(root / "checkpoints.db"),
        OTD_OPENAI_API_KEY="",
        OPENAI_API_KEY="",
        OTD_DEMO_MODE="sample",
        OTD_SHOPPING_ENABLED="false",
        OTD_SHOPPING_SEND_ENABLED="false",
        OTD_AUTODEV_ENABLED="true",
        OTD_AUTODEV_API_KEY="fictional-retail-fixture",
        OTD_AUTODEV_MONTHLY_LIMIT="100",
        OTD_INVENTORY_CSV=str(path),
        OTD_INVENTORY_ALLOW_SAVE="true",
    )
    from app.main import create_app
    from app.providers.autodev import AutoDev

    server = create_app()

    @server.post("/__fixture/{state}")
    def scenario(state: Scenario):
        snapshot(path, state)
        return {"synthetic": True}

    transport = httpx.MockTransport(retail)
    with patch("app.api.inventory.AutoDev", partial(AutoDev, transport=transport)):
        uvicorn.run(server, host="127.0.0.1", port=8178, access_log=False)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="otd-market-") as directory:
        serve(Path(directory))
