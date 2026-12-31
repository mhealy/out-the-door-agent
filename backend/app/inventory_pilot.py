"""Compare two separate, approved local files. Never install them or contact a provider."""

import argparse
import json
from datetime import UTC
from decimal import Decimal
from pathlib import Path

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from app.domain.dealer_search import Filters
from app.providers.dealer_feed import read_feed
from app.providers.dealer_layout import read_config, read_layout
from app.services.inventory_trial import compare_feeds
from app.services.zip_distance import zip_point


class Trial(BaseModel):
    model_config = ConfigDict(extra="forbid")
    as_of: AwareDatetime
    filters: Filters
    total_cost_usd: str | None = Field(
        default=None, pattern=r"^[0-9]{1,9}(\.[0-9]{1,4})?$"
    )

    @field_validator("as_of", mode="before")
    @classmethod
    def require_iso_time(cls, value):
        if not isinstance(value, str) or "T" not in value:
            raise ValueError("Use a timestamp with an offset.")
        return value


def main(args: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path, help="Inventory to evaluate, as CSV.")
    parser.add_argument(
        "reference", type=Path, help="Independent, time-aligned dealer CSV."
    )
    parser.add_argument(
        "--trial",
        type=Path,
        required=True,
        help="JSON with as_of, filters and optional total_cost_usd.",
    )
    parser.add_argument("--map", type=Path, help="Column map for the candidate file.")
    parser.add_argument(
        "--reference-map", type=Path, help="Column map for the reference file."
    )
    options = parser.parse_args(args)
    try:
        trial = Trial.model_validate(read_config(options.trial))
        zip_code = trial.filters.zip_code
        if not zip_point(zip_code) or options.candidate.samefile(options.reference):
            raise ValueError
        now = trial.as_of.astimezone(UTC)
        datasets = []
        for path, mapping in [
            (options.candidate, options.map),
            (options.reference, options.reference_map),
        ]:
            feed = read_feed(
                path, zip_code, now, read_layout(mapping) if mapping else None
            )
            if feed.page.status != "ok":
                raise ValueError
            datasets.append(feed.page.ads)
        report = compare_feeds(
            datasets[0],
            datasets[1],
            trial.filters,
            now,
            Decimal(trial.total_cost_usd) if trial.total_cost_usd is not None else None,
        )
    except (OSError, ValueError, OverflowError, RecursionError):
        print(
            "Check the trial settings, ZIP area and independent files. Validate each input with app.dealer_feed."
        )
        return 1
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
