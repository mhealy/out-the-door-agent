"""Run browser tests with throwaway demo data and no paid providers."""

import os
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

if __name__ == "__main__":
    with TemporaryDirectory(prefix="otd-browser-") as directory:
        root = Path(directory)
        os.environ.update(
            OTD_DATABASE_URL=f"sqlite:///{root / 'purchase.db'}",
            OTD_LANGGRAPH_CHECKPOINT_PATH=str(root / "checkpoints.db"),
            OTD_OPENAI_API_KEY="",
            OTD_DEMO_MODE="sample",
            OTD_SHOPPING_ENABLED="false",
            OTD_SHOPPING_SEND_ENABLED="false",
            OTD_AUTODEV_ENABLED="false",
            OTD_AUTODEV_API_KEY="",
            OTD_INVENTORY_CSV="",
        )
        uvicorn.run("app.main:app", host="127.0.0.1", port=8174, access_log=False)
