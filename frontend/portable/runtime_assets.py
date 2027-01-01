"""Build-only helper. Pin the browser runtime, verify wheels, package no user data."""

import asyncio
import base64
import gzip
import hashlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
PYODIDE = HERE / "node_modules" / "pyodide"
CACHE = HERE.parent / ".vite" / "portable"
BACKEND = HERE.parents[1] / "backend"
WHEELS = (
    "pydantic",
    "pydantic-core",
    "typing-extensions",
    "typing-inspection",
    "annotated-types",
)
SOURCES = (
    "app/portable.py",
    "app/domain/buyer.py",
    "app/domain/registration.py",
    "app/domain/contract.py",
    "app/domain/financing.py",
    "app/domain/trade.py",
    "app/services/buyer.py",
    "app/services/quote_arithmetic.py",
    "app/services/quote_fee_fields.py",
    "app/services/quote_availability.py",
    "app/services/quote_balance.py",
    "app/services/quote_components.py",
    "app/services/quote_context.py",
    "app/services/lender_prices.py",
    "app/services/quote_pair.py",
    "app/services/contract.py",
    "app/services/financing.py",
    "app/services/trade.py",
    "app/services/quote_terms.py",
    "app/services/quote_answers.py",
    "app/services/quote_scope.py",
    "app/services/quote_waivers.py",
    "app/services/quote_attribution.py",
    "app/services/quote_prompts.py",
    "app/services/quote_coverage.py",
    "app/services/quote_validity.py",
    "app/services/quote_adjustments.py",
    "app/services/quote_payment.py",
    "app/services/quote_eligibility.py",
    "app/services/quote_discounts.py",
    "app/services/quote_excerpts.py",
    "app/services/quote_fragments.py",
    "app/services/quote_groups.py",
    "app/services/quote_headlines.py",
    "app/services/quote_labels.py",
    "app/services/quote_tax.py",
    "app/services/quote_places.py",
    "app/data/registration_counties.json",
    "app/services/registration_tax.py",
    "app/services/quote_products.py",
    "app/services/quote_text.py",
    "app/services/vehicle_reference.py",
)


def fetch(url: str, digest: str) -> Path:
    cached = CACHE / digest
    if cached.exists() and hashlib.sha256(cached.read_bytes()).hexdigest() == digest:
        return cached
    with urlopen(url, timeout=45) as response:
        data = response.read(10_000_000)
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected checksum for {url}")
    cached.write_bytes(data)
    return cached


def encode(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def portable_sources() -> dict[str, str]:
    """Check the worker's exact allowlist before building the offline file."""
    sources = {name: (BACKEND / name).read_text("utf8") for name in SOURCES}
    with TemporaryDirectory() as folder:
        # A fresh interpreter and regular packages keep the development
        # checkout and editable installs from satisfying missing imports.
        for name, content in sources.items():
            target = Path(folder) / name
            target.parent.mkdir(parents=True, exist_ok=True)
            (target.parent / "__init__.py").touch()
            target.write_text(content, encoding="utf8")
        subprocess.run(
            [
                sys.executable,
                "-I",
                "-B",
                "-c",
                "import sys\nsys.path.insert(0, sys.argv[1])\nfrom app.portable import dispatch",
                folder,
            ],
            check=True,
        )
    return sources


def main():
    sys.path.insert(0, str(BACKEND))
    from app.api.buyer import example

    sample = asyncio.run(example())
    if sys.argv[1:] == ["--example"]:
        # Compute the two-document handout without fetching an offline engine.
        from datetime import UTC, datetime

        from app.domain.buyer import CompareRequest
        from app.services.buyer import compare

        request = CompareRequest(
            offers=[item.offer for item in sample.listings], budget=sample.budget
        )
        report = compare(request, today=datetime.now(UTC).date())
        json.dump(
            {
                "example": sample.model_dump(mode="json"),
                "report": report.model_dump(mode="json"),
            },
            sys.stdout,
        )
        return

    modules = portable_sources()
    version = json.loads((PYODIDE / "package.json").read_text())["version"]
    lock = json.loads((PYODIDE / "pyodide-lock.json").read_text())
    lock["packages"] = {key: lock["packages"][key] for key in WHEELS}
    CACHE.mkdir(exist_ok=True, parents=True)
    files = {}
    for name in (
        "pyodide.mjs",
        "pyodide.asm.mjs",
        "pyodide.asm.wasm",
        "python_stdlib.zip",
    ):
        content = (PYODIDE / name).read_bytes()
        if not name.endswith(".zip"):
            content = gzip.compress(content, compresslevel=6, mtime=0)
        files[name] = encode(content)

    base = f"https://cdn.jsdelivr.net/pyodide/v{version}/full/"
    sources = f"https://github.com/pyodide/pyodide/tree/{version}"
    licenses = [
        f"Pyodide {version} · MPL-2.0\nUnmodified runtime. Source and build instructions at {sources}",
        fetch(
            f"https://raw.githubusercontent.com/pyodide/pyodide/{version}/LICENSE",
            "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5",
        ).read_text(encoding="utf8"),
        "CPython " + lock["info"]["python"],
        fetch(
            f"https://raw.githubusercontent.com/python/cpython/v{lock['info']['python']}/LICENSE",
            "b0e25a78cffb43f4d92de8b61ccfa1f1f98ecbc22330b54b5251e7b6ba010231",
        ).read_text(encoding="utf8"),
    ]
    with ThreadPoolExecutor(max_workers=4) as pool:
        wheels = {
            record["file_name"]: pool.submit(
                fetch, base + record["file_name"], record["sha256"]
            )
            for record in lock["packages"].values()
        }
        for name, task in wheels.items():
            wheel = task.result()
            files[name] = encode(wheel.read_bytes())
            with ZipFile(wheel) as archive:
                licenses.append(name)
                for path in archive.namelist():
                    if path.endswith("/LICENSE"):
                        licenses.append(archive.read(path).decode("utf8"))

    assets = {
        "files": files,
        "lock": lock,
        "sources": modules,
        "example": sample.model_dump(mode="json"),
        "licenses": "\n\n".join(licenses),
    }
    json.dump(assets, sys.stdout, separators=(",", ":"))


if __name__ == "__main__":
    main()
