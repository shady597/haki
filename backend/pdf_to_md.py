"""Convert the PDFs in pdfs/ into pruned Markdown in docs/ for ingestion.

The raw PDFs keep their tables of contents, running headers, page numbers and
broken line wraps. Chunking those would waste tokens (and embedding budget) on
navigation furniture, so each PDF is reduced to clean prose here and only the
Markdown is ingested.

Usage:
    python pdf_to_md.py            # all PDFs
    python pdf_to_md.py --only x   # PDFs whose name contains x
"""

from __future__ import annotations

import argparse
import re
import subprocess
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF_DIR = ROOT / "pdfs"
MD_DIR = ROOT / "docs"

TITLES = {
    "constitution_of_kenya_2010": "The Constitution of Kenya, 2010",
    "vision_2030_blueprint": "Kenya Vision 2030 — Blueprint (2007)",
    "vision_2030_popular_version": "Kenya Vision 2030 — Popular Version",
    "mtp_iv_2023_2027": "Fourth Medium Term Plan 2023–2027 (BETA)",
    "budget_statement_fy2026_27": "Budget Statement FY 2026/27",
    "economic_survey_2026": "Economic Survey 2026 (KNBS)",
    "kenya_health_policy_2014_2030": "Kenya Health Policy 2014–2030",
    "ndc_2020_2030": "Kenya's Updated NDC 2020–2030",
    "ndc_2031_2035": "Kenya's Second NDC 2031–2035",
    "african_charter_human_peoples_rights": "African Charter on Human and Peoples' Rights",
    "universal_declaration_human_rights": "Universal Declaration of Human Rights",
}

PAGE_NUMBER = re.compile(r"^(?:page\s*)?[-–—]?\s*(?:[ivxlcdm]+|\d{1,4})\s*[-–—]?$", re.I)
DOT_LEADER = re.compile(r"\.{3,}\s*\d*\s*$|…{2,}\s*\d*")
URL_LINE = re.compile(r"^(?:https?://|www\.)\S+$", re.I)
TOC_LEADER_MID = re.compile(r"\.{4,}\s*\d{1,4}\b")
TOC_HEADING = re.compile(r"^(?:table of\s+)?contents$", re.I)
OUTLINE_HEADING = re.compile(
    r"^(?:arrangement of (?:articles|sections|provisions)|table of (?:contents|provisions)|contents)$",
    re.I,
)
PROSE_LINE = re.compile(r"^.{80,}$")
# Front-matter lists that are navigation furniture, not content.
LIST_PAGE = re.compile(
    r"^(?:list of\s+(?:tables|figures|boxes|maps|abbreviations|acronyms|statutes|annexes)\b|"
    r"(?:table of contents|contents|glossary|abbreviations|acronyms|list of abbreviations|"
    r"term))",
    re.I,
)
# Outline tokens on a page with no prose mean a TOC that the dot-leader test missed.
OUTLINE_TOKEN = re.compile(r"\b(?:chapter|table|figure|annex|section)\s+\d{1,2}\b", re.I)
TOC_ENTRY = re.compile(r"^.{3,200}?(?:\.{3,}|\.{2,}\s|\s{2,})\d{0,4}$")
ALLCAPS_HEADING = re.compile(r"^[A-Z0-9][A-Z0-9 ,'’&()/.\-–—:]+$")
SENTENCE_END = (".", "!", "?", ":", ";", '"', "'", "”", "’")
BULLET = re.compile(r"^(?:[-•*●▪]|\(?[a-z0-9]{1,2}[).])\s+")
ADDRESS = re.compile(
    r"^(?:p\.?\s*o\.?\s*box|tel(?:ephone)?|email|website|fax|isbn|"
    r"©|copyright|printed by|published by|to obtain copies|"
    r"republic of kenya\s*$|nairobi,?\s*kenya\s*$)",
    re.I,
)
ALWAYS_DROP = re.compile(r"error! bookmark not defined|^## list of (?:tables|figures)", re.I)
BOILERPLATE = re.compile(
    r"(?:all|some) rights reserved|no part of this publication may be reproduced|"
    r"recommended citation|creativecommons\.?\s*org/licenses",
    re.I,
)


def extract_pages(pdf: Path) -> list[str]:
    """Text per page: pdftotext -layout when available, pypdf otherwise."""
    try:
        raw = subprocess.run(
            ["pdftotext", "-enc", "UTF-8", str(pdf), "-"],
            capture_output=True,
            check=True,
        ).stdout.decode("utf-8", "replace")
        return raw.split("\f")
    except (FileNotFoundError, subprocess.CalledProcessError):
        from pypdf import PdfReader

        return [page.extract_text() or "" for page in PdfReader(str(pdf)).pages]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = text.replace("\u00ad", "").replace("\ufeff", "")
    text = text.replace("\t", "    ")
    return text.replace("\r", "\n")


def is_toc_page(lines: list[str]) -> bool:
    if any(TOC_HEADING.match(line) for line in lines[:8]):
        return True
    if not lines:
        return False
    entries = sum(1 for line in lines if TOC_ENTRY.match(line))
    dotted = sum(1 for line in lines if DOT_LEADER.search(line))
    if dotted / len(lines) >= 0.3:
        return True
    if not has_prose(lines) and sum(len(OUTLINE_TOKEN.findall(l)) for l in lines) >= 12:
        return True
    return entries / len(lines) >= 0.4


def looks_like_table(line: str) -> bool:
    return len(re.findall(r"\S  \S", line)) >= 3


def collect_running_furniture(pages_lines: list[list[str]]) -> set[str]:
    """Short lines repeated page after page are running headers/footers."""
    counts: Counter[str] = Counter()
    for lines in pages_lines:
        for line in set(lines):
            if len(line) <= 120:
                counts[line] += 1
    threshold = max(5, len(pages_lines) // 4)
    return {line for line, n in counts.items() if n >= threshold}


def clean_lines(lines: list[str], furniture: set[str]) -> list[str]:
    kept: list[str] = []
    for line in lines:
        line = line.strip()
        line = re.sub(r"\s+", " ", line)
        if not line or line in furniture:
            continue
        if PAGE_NUMBER.match(line) or URL_LINE.match(line):
            continue
        if ADDRESS.match(line) and len(line) < 120:
            continue
        if DOT_LEADER.search(line) or TOC_LEADER_MID.search(line):
            continue
        kept.append(line)
    return kept


def join_wrapped(lines: list[str]) -> list[str]:
    """Reattach words split across lines, then merge soft-wrapped sentences."""
    merged: list[str] = []
    for line in lines:
        if merged and merged[-1].endswith("-") and line[:1].islower():
            merged[-1] = merged[-1][:-1] + line
        else:
            merged.append(line)

    paragraphs: list[str] = []
    for line in merged:
        previous = paragraphs[-1] if paragraphs else ""
        starts_new = (
            not previous
            or previous.endswith(SENTENCE_END)
            or ALLCAPS_HEADING.match(previous)
            or looks_like_table(previous)
            or looks_like_table(line)
            or BULLET.match(line)
        )
        if starts_new:
            paragraphs.append(line)
        else:
            paragraphs[-1] = f"{previous} {line}"
    return paragraphs


def to_heading(line: str) -> str | None:
    if len(line) > 110 or line.endswith((".", ",", ";", ":")):
        return None
    letters = [c for c in line if c.isalpha()]
    if len(letters) < 4:
        return None
    upper_ratio = sum(1 for c in letters if c.isupper()) / len(letters)
    if upper_ratio < 0.85:
        return None
    title = line.title() if line.isupper() else line
    return f"## {title}"


ARTICLE_OUTLINE = re.compile(r"\b\d{1,3}—")


def has_prose(lines: list[str]) -> bool:
    """True once a page has real sentences rather than outline entries."""
    return any(PROSE_LINE.match(line) for line in lines)


def is_outline_block(block: str) -> bool:
    return len(ARTICLE_OUTLINE.findall(block)) >= 2


def is_navigation_block(block: str) -> bool:
    return is_outline_block(block) or is_acronym_list(block)


def is_acronym_list(block: str) -> bool:
    """True for a glossary-style run of acronyms (much denser than prose)."""
    words = block.split()
    if len(words) < 40:
        return False
    acronyms = sum(1 for w in words if w.isupper() and 2 <= len(w) <= 8)
    return acronyms >= 25 and acronyms / len(words) >= 0.12


def render(title: str, pages: list[list[str]], furniture: set[str]) -> str:
    blocks: list[str] = []
    skipping_outline = False
    trimmed = False
    for lines in pages:
        if (
            is_toc_page(lines)
            or any(OUTLINE_HEADING.match(line) for line in lines[:10])
            or any(LIST_PAGE.match(line) for line in lines[:6])
        ):
            skipping_outline = True
            trimmed = True
            continue
        if skipping_outline:
            if not has_prose(lines):
                continue
            skipping_outline = False
        for paragraph in join_wrapped(clean_lines(lines, furniture)):
            if (
                ADDRESS.match(paragraph)
                or ALWAYS_DROP.search(paragraph)
                or (BOILERPLATE.search(paragraph) and len(paragraph) < 1500)
            ):
                continue
            heading = to_heading(paragraph)
            blocks.append(heading or paragraph)

    deduped: list[str] = []
    for block in blocks:
        if not deduped or deduped[-1] != block:
            deduped.append(block)

    # A table of contents was found: drop the cover/outline preamble that follows
    # it (headings, article outlines, acronym dumps) up to the first real paragraph.
    if trimmed:
        for i, block in enumerate(deduped):
            if block.startswith("## "):
                continue
            if (
                len(block) >= 250
                and not is_navigation_block(block)
            ):
                deduped = deduped[i:]
                break

    return f"# {title}\n\n" + "\n\n".join(deduped) + "\n"


def convert(pdf: Path) -> tuple[int, int]:
    semantic_title = TITLES.get(pdf.stem)
    if semantic_title is None:
        semantic_title = pdf.stem.replace("_", " ").title()

    raw_pages = extract_pages(pdf)
    if sum(len(page) for page in raw_pages) < 500:
        raise RuntimeError(f"{pdf.name}: no extractable text (scanned?)")

    pages = []
    for page in raw_pages:
        lines = [re.sub(r"\s+", " ", line).strip() for line in normalize(page).splitlines()]
        pages.append([line for line in lines if line])

    furniture = collect_running_furniture(pages)
    markdown = render(semantic_title, pages, furniture)

    MD_DIR.mkdir(exist_ok=True)
    out = MD_DIR / f"{pdf.stem}.md"
    out.write_text(markdown, encoding="utf-8")
    return len(raw_pages), len(markdown.split())


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="", help="substring filter on filename")
    args = parser.parse_args()

    pdfs = sorted(p for p in PDF_DIR.glob("*.pdf") if args.only in p.stem)
    if not pdfs:
        print(f"no PDFs in {PDF_DIR} matching {args.only!r}")
        return 1

    failures = 0
    for pdf in pdfs:
        try:
            pages, words = convert(pdf)
            print(f"{pdf.name}: {pages} pages -> {words} words")
        except Exception as exc:  # noqa: BLE001 - report every bad file, keep going
            print(f"{pdf.name}: FAILED ({exc})")
            failures += 1
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
