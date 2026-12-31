"""Starts the app's own backend, with December 31, 2026 as today for the price check.

The made-up quotes in this folder end in January 2027, and the app holds a price whose end date has passed. With this
start the numbers of the review can be repeated on any later day. From the root of the repository:

    cd backend && python ../../docs/review/2026-12-31/scripts/backend.py

It takes the place of the usual start on port 8000 (PORT=... for another one). Only the price check gets the fixed day.
The examples and the two tests move the clock of the browser in the same way, and they tell you if the two days differ.
"""
import datetime as real
import os
import sys

sys.path.insert(0, os.getcwd())
import uvicorn  # noqa: E402

import app.api.buyer as buyer  # noqa: E402
from app.main import app  # noqa: E402

DAY = real.date.fromisoformat(os.environ.get("DAY", "2026-12-31"))


class ReviewDay(real.datetime):
    @classmethod
    def now(cls, tz=None):
        return real.datetime.combine(DAY, real.datetime.now(tz).timetz())


buyer.datetime = ReviewDay

if __name__ == "__main__":
    print(f"The price check takes {DAY} for today.")
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", "8000")))
