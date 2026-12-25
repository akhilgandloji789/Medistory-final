"""Sentence splitter for streaming TTS. Preserves decimals and common abbreviations."""

from __future__ import annotations

import re

ABBREVIATIONS = {
    "dr",
    "tab",
    "mr",
    "mrs",
    "ms",
    "prof",
    "sr",
    "jr",
    "vs",
    "etc",
    "approx",
    "no",
    "eg",
    "ie",
    "e.g",
    "i.e",
}


def split_sentences(text: str) -> list[str]:
    raw = re.sub(r"\s+", " ", (text or "").strip())
    if not raw:
        return []

    protected = raw
    protected = re.sub(r"(\d)\.(\d)", r"\1<DECIMAL>\2", protected)
    for abbr in ABBREVIATIONS:
        protected = re.sub(rf"\b({abbr})\.", rf"\1<ABBR>", protected, flags=re.IGNORECASE)

    parts = re.split(r"(?<=[।])\s*|(?<=[\.\?\!])\s+", protected)
    sentences = []
    for part in parts:
        restored = part.replace("<DECIMAL>", ".").replace("<ABBR>", ".").strip()
        if restored:
            sentences.append(restored)
    return sentences or [raw]
