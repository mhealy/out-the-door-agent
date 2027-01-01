"""Findings refer to verbatim dealer text even after normalizing PDF spacing."""

import re

_PUNCTUATION = str.maketrans(
    {
        "’": "'",
        "‘": "'",
        "‑": "-",
        "‐": "-",
        "–": "-",
        "—": "-",
        "−": "-",
    }
)
_END = re.compile(r"\n|[.!?;](?=\s|$)")
_MAX_EXCERPT = 220


class DealerText:
    """Use normalized text for matching and the original for every citation."""

    def __init__(self, original: str) -> None:
        self.original = original
        folded = original.translate(_PUNCTUATION)
        self.normal = " ".join(folded.split())
        self._offsets: list[int] | None = None
        if len(folded) != len(self.normal):
            # A run of whitespace has one position in the matched text.
            offsets: list[int] = []
            for word in re.finditer(r"\S+", folded):
                if offsets:
                    offsets.append(offsets[-1] + 1)
                offsets.extend(range(word.start(), word.end()))
            self._offsets = offsets

    def original_at(self, index: int) -> int:
        return index if self._offsets is None else self._offsets[index]

    def at_clause_start(self, start: int) -> bool:
        edge = self.original_at(start)
        prefix = self.original[max(0, edge - 40) : edge].rstrip(" *•-\t")
        return not prefix or prefix[-1] in ".!?;\n\r"

    def at_clause_end(self, end: int) -> bool:
        """A normalized space may have been the end of a worksheet line."""
        edge = self.original_at(end - 1) + 1
        suffix = self.original[edge : edge + 40].lstrip(" \t")
        return not suffix or suffix[0] in ".,!?;\n\r"

    def excerpt(self, match: re.Match[str], through: int | None = None) -> str:
        """Include the local sentence for context, stopping at a hard length bound."""
        start = self.original_at(match.start())
        stop = self.original_at((through or match.end()) - 1) + 1
        return excerpt_at(self.original, start, stop)


def excerpt_at(text: str, start: int, stop: int) -> str:
    """Include nearby words when citing an amount in the original source."""
    left = max(0, start - min(90, max(0, _MAX_EXCERPT - (stop - start))))
    for boundary in _END.finditer(text, left, start):
        left = boundary.end()
    right = left + _MAX_EXCERPT
    boundary = _END.search(text, stop, right)
    if boundary:
        right = boundary.end()
    return text[left:right].strip().lstrip("*•- ").strip()
