"""Bounded, display-only US retail inventory. Fixed service and explicit requests."""

import asyncio
import json
import re
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal
from hashlib import sha256
from math import isfinite

import httpx
from fastapi.concurrency import run_in_threadpool
from pydantic import SecretStr

from app.domain.dealer_search import VIN_PATTERN, Ad, InventoryPage, Lookup, Status
from app.providers.dealer_feed import utcnow
from app.services.zip_distance import Point, distance_miles, zip_point

_ENDPOINT = "https://api.auto.dev/listings"
_LIMIT = 20
_MAX_BYTES = 1024 * 1024


def _params(criteria: Lookup, page: int) -> dict[str, str | int]:
    params: dict[str, str | int] = {
        "zip": criteria.zip_code,
        "distance": criteria.radius,
        "page": page,
        "limit": _LIMIT,
        "includes": "total",
        "sort": "updatedAt.desc",
        "includeUnpriced": "true",
        "includeNoVdp": "true",
        "includeNoPhotos": "true",
    }
    for field, name in (("make", criteria.make), ("model", criteria.model)):
        # Mirror the consent summary. Don't turn punctuation into wildcards
        # or send a VIN pasted into the wrong field.
        if (
            name
            and re.fullmatch(r"[\w .'-]+", name)
            and not re.fullmatch(VIN_PATTERN, name, flags=re.IGNORECASE | re.ASCII)
        ):
            params["vehicle." + field] = name
    if criteria.condition == "cpo":
        params["retailListing.cpo"] = "true"
    elif criteria.condition != "any":
        params["retailListing.used"] = (
            "true" if criteria.condition == "used" else "false"
        )
    return params


def _location(value) -> Point | None:
    if not isinstance(value, list) or len(value) != 2:
        return None
    if not all(type(x) in (int, float, Decimal) and isfinite(x) for x in value):
        return None
    lng, lat = map(float, value)
    if abs(lat) > 90 or abs(lng) > 180 or (lat, lng) == (0, 0):
        return None
    return lat, lng


def _money(value):
    if value is None or value == "" or value == 0 or value == "0":
        return None
    if type(value) in (int, Decimal):
        return Decimal(value)
    return value


def _timestamp(value) -> datetime | None:
    # The published space-separated representation is UTC. Creation time
    # does not prove when a car was last seen or when a price was updated.
    if not isinstance(value, str):
        return None
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}", value):
        return datetime.fromisoformat(value).replace(tzinfo=UTC)
    parsed = datetime.fromisoformat(value)
    return parsed.astimezone(UTC) if parsed.tzinfo else None


def _normalize(row, origin: str) -> Ad:
    if not isinstance(row, dict):
        raise TypeError
    vehicle, retail = row.get("vehicle"), row.get("retailListing")
    if not isinstance(vehicle, dict) or not isinstance(retail, dict) or not retail:
        # Never substitute a wholesale buy-now price.
        raise ValueError
    vin = row.get("vin") or vehicle.get("vin")
    if vin and vehicle.get("vin") and vin != vehicle["vin"]:
        raise ValueError
    used = retail.get("used")
    condition = "used" if used is True else "new" if used is False else None
    location = _location(row.get("location"))
    distance = distance_miles(origin, retail.get("zip"), location)
    status = "unknown"
    if row.get("removedAt") or row.get("online") is False:
        status = "removed"
    elif row.get("online") is True:
        status = "listed"
    dealer_id = retail.get("dealerId")
    stock = retail.get("stockNumber")
    # The documented @id may be a VIN URL, shared by sellers. Never follow
    # it or expose a provider URL, arbitrary query strings or credentials.
    source_id = row.get("@id")
    if source_id and not isinstance(source_id, str):
        raise ValueError
    identifier = sha256(
        json.dumps([dealer_id, source_id, vin, stock, retail.get("vdp")]).encode()
    ).hexdigest()[:32]
    return Ad(
        listing_id=identifier,
        dealer=retail.get("dealer"),
        dealer_id=dealer_id,
        city=retail.get("city"),
        state=retail.get("state"),
        dealer_zip=retail.get("zip"),
        vin=vin,
        stock=stock,
        year=vehicle.get("year"),
        make=vehicle.get("make"),
        model=vehicle.get("model"),
        trim=vehicle.get("trim") or None,
        body=vehicle.get("bodyStyle"),
        condition=condition,
        certified=retail.get("cpo"),
        mileage=retail.get("miles"),
        exterior=vehicle.get("exteriorColor"),
        interior=vehicle.get("interiorColor"),
        features=[x for x in (vehicle.get("drivetrain"), vehicle.get("fuel")) if x],
        price=_money(retail.get("price")),
        msrp=_money(vehicle.get("baseMsrp")),
        distance_miles=distance,
        distance_basis=None if distance is None else "location" if location else "zip",
        availability=status,
        updated_at=_timestamp(row.get("updatedAt")),
        url=retail.get("vdp") or None,
    )


class _Stop(Exception):
    def __init__(self, status: Status):
        self.status = status


async def _read(response: httpx.Response, key: str) -> dict:
    if response.status_code in (401, 403):
        raise _Stop("access")
    if response.status_code == 429:
        raise _Stop("rate_limited")
    if response.status_code != 200:
        raise _Stop("unavailable")
    if response.headers.get("content-encoding", "identity").lower() != "identity":
        raise _Stop("invalid")
    raw = bytearray()
    async for chunk in response.aiter_bytes():
        if len(raw) + len(chunk) > _MAX_BYTES:
            raise _Stop("invalid")
        raw.extend(chunk)
    if key.encode() in raw:
        raise _Stop("invalid")
    value = json.loads(raw, parse_float=Decimal)
    if not isinstance(value, dict):
        raise _Stop("invalid")
    items = value.get("data")
    total = value.get("total")
    if (
        not isinstance(items, list)
        or len(items) > _LIMIT
        or (total is not None and (type(total) is not int or not 0 <= total <= 10**9))
    ):
        raise _Stop("invalid")
    return value


class AutoDev:
    def __init__(
        self,
        key: SecretStr,
        reserve: Callable[[], Status | None],
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        now: Callable[[], datetime] = utcnow,
        page_interval: float = 0.3,
        deadline: float = 12,
    ):
        self.key = key
        self.reserve = reserve
        self.transport = transport
        self.now = now
        self.page_interval = page_interval
        self.deadline = deadline

    async def search(self, criteria: Lookup) -> InventoryPage:
        batch = InventoryPage(status="ok", observed_at=self.now())
        if not zip_point(criteria.zip_code):
            return InventoryPage(status="unsupported_area", observed_at=self.now())
        key = self.key.get_secret_value().strip()
        if not key or not key.isascii() or not key.isprintable():
            return InventoryPage(status="disabled", observed_at=self.now())
        try:
            async with (
                asyncio.timeout(self.deadline),
                httpx.AsyncClient(
                    transport=self.transport,
                    headers={
                        "Authorization": f"Bearer {key}",
                        "Accept-Encoding": "identity",
                    },
                    timeout=httpx.Timeout(5, connect=3),
                    follow_redirects=False,
                ) as client,
            ):
                for page in range(1, criteria.pages + 1):
                    if page > 1:
                        await asyncio.sleep(self.page_interval)
                    reason = await run_in_threadpool(self.reserve)
                    if reason:
                        raise _Stop(reason)
                    async with client.stream(
                        "GET", _ENDPOINT, params=_params(criteria, page)
                    ) as response:
                        data = await _read(response, key)
                    batch.pages += 1
                    if not self._append(data, batch, criteria.zip_code):
                        break
                else:
                    batch.status = "partial"
        except _Stop as stop:
            batch.interrupted = stop.status
        except (TimeoutError, httpx.HTTPError, OSError):
            batch.interrupted = "unavailable"
        except (ValueError, OverflowError, RecursionError):
            batch.interrupted = "invalid"
        if batch.interrupted:
            batch.status = "partial" if batch.ads else batch.interrupted
        elif batch.skipped:
            batch.status = "partial" if batch.ads else "invalid"
        batch.observed_at = self.now()
        return batch

    @staticmethod
    def _append(data: dict, batch: InventoryPage, origin: str) -> bool:
        items = data["data"]
        total = data.get("total")
        if batch.pages == 1:
            batch.total = total
        prior_page = {ad.listing_id for ad in batch.ads}
        for row in items:
            try:
                ad = _normalize(row, origin)
                if ad.listing_id in prior_page:
                    # A moving result set may have skipped another car.
                    batch.status = "partial"
                batch.ads.append(ad)
            except (TypeError, ValueError, OverflowError):
                batch.skipped += 1
        seen = len(batch.ads) + batch.skipped
        # We explicitly requested a total. Only fetch another numbered page
        # with consistent evidence. Never follow a distributor-supplied URL.
        more = total is not None and seen < total
        if (
            total is None
            or total != batch.total
            or seen > total
            or (not items and more)
            or not _consistent_links(data, more)
        ):
            batch.status = "partial"
            batch.total = None
            return False
        return more


def _consistent_links(data: dict, more: bool) -> bool:
    if "links" not in data:
        return True
    links = data["links"]
    if not isinstance(links, dict):
        return False
    following = links.get("next")
    if following is None:
        return not more
    return more and isinstance(following, str) and bool(following.strip())
