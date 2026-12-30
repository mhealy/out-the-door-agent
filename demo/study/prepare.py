"""Render separate browser handouts without installing anything or sending data."""

import argparse
import json
from email import policy
from email.parser import BytesParser
from html import escape
from pathlib import Path
from shutil import copyfile

HERE = Path(__file__).resolve().parent


def correspondence():
    for source in sorted((HERE / "mail").glob("*.eml")):
        message = BytesParser(policy=policy.default).parsebytes(source.read_bytes())
        sender = message["From"].addresses[0].display_name
        date = message["Date"].datetime.strftime("%b %d, %Y")
        yield [f"{sender} · {date}", message.get_content().strip()]


def render(template, code, task, documents):
    items = []
    for name, text in documents:
        items.append(
            f"<article><header><h2>{escape(name)}</h2>"
            f'<button hidden aria-label="Copy {escape(name)}">Copy</button></header>'
            f"<pre>{escape(text)}</pre></article>"
        )
    return (
        template.replace("{{CODE}}", escape(code))
        .replace("{{TASK}}", escape(task))
        .replace("{{DOCUMENTS}}", "\n".join(items))
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New directory for participant files")
    out = parser.parse_args().output
    template = (HERE / "packet.html").read_text(encoding="utf-8")
    packets = json.loads((HERE / "packets.json").read_text(encoding="utf-8"))
    packets["81"] = {
        "task": (
            "These messages concern two available Civic Sport cars with the same equipment. "
            "Which price would you use to plan a visit, if any? Show why."
        ),
        "documents": list(correspondence()),
    }
    out.mkdir(parents=True)
    for code, packet in packets.items():
        page = render(template, code, packet["task"], packet["documents"])
        (out / f"{code}.html").write_text(page, encoding="utf-8")
    (out / "81").mkdir()
    for file in (HERE / "mail").glob("*.eml"):
        copyfile(file, out / "81" / file.name)


if __name__ == "__main__":
    main()
