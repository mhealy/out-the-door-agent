"""The study uses the same synthetic documents as the UI dry run."""

import json
import subprocess
import sys
from email import policy
from email.parser import BytesParser
from html import unescape
from pathlib import Path

STUDY = Path(__file__).resolve().parents[3] / "demo" / "study"


def test_handouts_contain_only_the_requested_case_and_no_response_collection(tmp_path):
    output = tmp_path / "cases"
    subprocess.run(
        [sys.executable, str(STUDY / "prepare.py"), str(output)],
        check=True,
        cwd=tmp_path,
    )
    packets = json.loads((STUDY / "packets.json").read_text(encoding="utf-8"))
    files = sorted(output.glob("*.html"))
    assert [file.stem for file in files] == ["14", "26", "38", "52", "67", "81"]
    for file in files:
        page = unescape(file.read_text(encoding="utf-8"))
        assert "Fictional" in page and "viewport" in page
        for forbidden in ("<form", "fetch(", "https://", "localStorage", "answer key"):
            assert forbidden not in page
        if file.stem in packets:
            packet = packets[file.stem]
            assert packet["task"] in page
            for label, text in packet["documents"]:
                assert label in page and text in page
            assert page.count("<pre") == len(packet["documents"])
            assert "Evergreen" not in page

    mail = unescape((output / "81.html").read_text(encoding="utf-8"))
    files = sorted((output / "81").glob("*.eml"))
    assert len(files) == 3
    previous = 0
    for file in files:
        original = (STUDY / "mail" / file.name).read_bytes()
        assert file.read_bytes() == original
        msg = BytesParser(policy=policy.default).parsebytes(original)
        position = mail.index(msg.get_content().strip())
        assert position > previous
        previous = position
    assert "Grove" not in mail
