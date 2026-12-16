"""
scraper.py — Kenya government website scraper for the live feed.

Each run:
  1. Fetches target pages (HTML) from gov sites.
  2. Extracts text passages worth reading (headings + paragraphs, press-release
     style items, table rows with meaningful content).
  3. Deduplicates against what was already stored (SHA-256 of the text).
  4. Calls OpenRouter (google/gemini-flash-1.5) to produce a one-line "fact"
     headline for each new passage.
  5. Replaces the entire scraped_feed table — old entries are dropped, fresh
     ones written.  The /feed endpoint merges this table with Qdrant results.

Run directly:  python scraper.py
Run via API:   POST /scrape  (triggers asyncio.create_task internally)
Scheduled:     APScheduler fires it every SCRAPE_INTERVAL_HOURS hours
               (default 6, set via env var).
"""

from __future__ import annotations

import hashlib
import logging
import os
import re
import sqlite3
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Generator
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from openai import OpenAI

ROOT = Path(__file__).parent.parent
load_dotenv(ROOT / ".env")

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

SCRAPE_INTERVAL_HOURS: int = int(os.getenv("SCRAPE_INTERVAL_HOURS", "6"))
DB_PATH = Path(__file__).parent / "scraped_feed.db"

OPENROUTER_URL = "https://openrouter.ai/api/v1"
SCRAPER_MODEL = os.getenv("SCRAPER_MODEL", "google/gemini-2.5-flash-lite")

# Max passages kept in DB after one scrape run
MAX_FEED_ITEMS = int(os.getenv("SCRAPE_MAX_ITEMS", "60"))

# HTTP timeout per request (seconds)
HTTP_TIMEOUT = 20

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; HakiBot/1.0; "
        "+https://github.com/your-org/haki) Kenya public-info aggregator"
    )
}

# ---------------------------------------------------------------------------
# Target sites
# ---------------------------------------------------------------------------

@dataclass
class Target:
    name: str          # human-readable label used as "source" in feed
    url: str           # page to fetch
    # CSS selectors to try in order; first that yields results wins
    selectors: list[str] = field(default_factory=list)
    # Optionally follow links matching this pattern to sub-pages
    follow_pattern: str | None = None
    # Maximum number of sub-pages to follow
    follow_limit: int = 3


TARGETS: list[Target] = [
    # --- National Treasury ---------------------------------------------------
    # /press-releases/ returns a connection reset; /budget/ is stable
    Target(
        name="National Treasury",
        url="https://www.treasury.go.ke/budget/",
        selectors=["article", ".entry-content", ".post-content", "main p", "p"],
    ),
    # --- Parliament ----------------------------------------------------------
    # /the-national-assembly/whats-new 404s; home page has 1 real passage
    Target(
        name="Parliament of Kenya",
        url="https://www.parliament.go.ke/",
        selectors=[".views-row", "article", ".field-items", "main p", "p"],
        follow_pattern=r"/parliament\.go\.ke/(news|press|media|updates|whats)",
        follow_limit=3,
    ),
    # --- IEBC ----------------------------------------------------------------
    # Confirmed 200 + 15 passages
    Target(
        name="IEBC",
        url="https://www.iebc.or.ke/news/",
        selectors=["article", ".post", ".entry-content", ".post-content", "main p", "p"],
        follow_pattern=r"/iebc\.or\.ke/news/\d{4}/",
        follow_limit=4,
    ),
    # --- Judiciary -----------------------------------------------------------
    # /news-and-updates/ confirmed 200 + 10 passages (redirected from other URLs)
    Target(
        name="Judiciary of Kenya",
        url="https://judiciary.go.ke/news-and-updates/",
        selectors=["article", ".entry-content", ".post-content", "main p", "p"],
        follow_pattern=r"/judiciary\.go\.ke/(news|press|updates)/",
        follow_limit=4,
    ),
    # --- State House / Office of the President -------------------------------
    # /news/ confirmed 200 + 15 passages; home also has 11
    Target(
        name="State House Kenya",
        url="https://www.president.go.ke/news/",
        selectors=["article", ".post", ".entry-content", "main p", "p"],
        follow_pattern=r"/president\.go\.ke/news/\d{4}/",
        follow_limit=4,
    ),
    # --- NEMA ----------------------------------------------------------------
    # Redirects to nema.go.ke/media-centre/press-releases/ — 200 + 1 passage
    # (sparse but functional; keep as it fills out over time)
    Target(
        name="NEMA Kenya",
        url="https://nema.go.ke/media-centre/press-releases/",
        selectors=[".item-page", "article", ".entry-content", "table", "p"],
        follow_pattern=r"/nema\.go\.ke/(news|press|media|releases)/",
        follow_limit=3,
    ),
    # --- KRA -----------------------------------------------------------------
    # Home returns 200 but 0 clean passages with generic selectors.
    # Keep targeting it; real content likely behind JS or pagination.
    # Using broad selectors as a best-effort.
    Target(
        name="Kenya Revenue Authority",
        url="https://www.kra.go.ke/",
        selectors=[".article", ".news-item", "article", ".post", "main p", "p"],
        follow_pattern=r"/kra\.go\.ke/(news|media|press)/",
        follow_limit=3,
    ),
    # --- Ministry of Health --------------------------------------------------
    # /news/ and /press-releases/ both hard-reset; home returns 1 passage.
    Target(
        name="Ministry of Health",
        url="https://www.health.go.ke/",
        selectors=["article", ".post", ".entry-content", "main p", "p"],
        follow_pattern=r"/health\.go\.ke/(news|press|releases)/",
        follow_limit=2,
    ),
    # --- Central Bank of Kenya -----------------------------------------------
    # Persistent 307 redirect loop on all tried URLs; include home as fallback.
    # TODO: CBK may require session cookies or JS; monitor and update URL.
    Target(
        name="Central Bank of Kenya",
        url="https://www.centralbank.go.ke/",
        selectors=["article", ".field-body", ".entry-content", "main p", "p"],
    ),
]

# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

def get_db() -> sqlite3.Connection:
    db = sqlite3.connect(DB_PATH)
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS scraped_feed (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            source      TEXT NOT NULL,
            url         TEXT NOT NULL,
            text        TEXT NOT NULL,
            fact        TEXT NOT NULL DEFAULT '',
            hash        TEXT NOT NULL UNIQUE,
            scraped_at  INTEGER NOT NULL
        )
        """
    )
    db.commit()
    return db


def clear_feed(db: sqlite3.Connection) -> None:
    db.execute("DELETE FROM scraped_feed")
    db.commit()


def insert_items(db: sqlite3.Connection, items: list[dict]) -> int:
    """Insert items; silently skip hash collisions. Returns inserted count."""
    inserted = 0
    for item in items:
        try:
            db.execute(
                """
                INSERT INTO scraped_feed (source, url, text, fact, hash, scraped_at)
                VALUES (:source, :url, :text, :fact, :hash, :scraped_at)
                """,
                item,
            )
            inserted += 1
        except sqlite3.IntegrityError:
            pass  # duplicate hash
    db.commit()
    return inserted


def read_feed(db: sqlite3.Connection, limit: int = 20) -> list[dict]:
    rows = db.execute(
        """
        SELECT source, url, text, fact
        FROM scraped_feed
        ORDER BY scraped_at DESC, id DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    return [
        {"source": r[0], "url": r[1], "text": r[2], "fact": r[3]} for r in rows
    ]


# ---------------------------------------------------------------------------
# HTTP fetcher
# ---------------------------------------------------------------------------

def fetch_html(url: str, client: httpx.Client) -> str | None:
    try:
        resp = client.get(url, timeout=HTTP_TIMEOUT, follow_redirects=True)
        if resp.status_code == 200 and "text/html" in resp.headers.get(
            "content-type", ""
        ):
            return resp.text
        logger.debug("Skipping %s — status %d", url, resp.status_code)
    except Exception as exc:
        logger.warning("Fetch failed for %s: %s", url, exc)
    return None


# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------

MIN_PASSAGE_LEN = 80   # characters; shorter snippets are noise
MAX_PASSAGE_LEN = 800  # truncate long passages fed to the LLM


def _clean(text: str) -> str:
    """Collapse whitespace and strip boilerplate fragments."""
    text = re.sub(r"\s+", " ", text).strip()
    # Drop fragments that are just nav labels or social media noise
    skip_phrases = [
        "home", "skip to", "javascript", "cookie", "privacy policy",
        "terms of use", "site map", "read more", "click here",
        "subscribe", "follow us", "share this", "print this",
    ]
    lower = text.lower()
    if any(lower.startswith(p) for p in skip_phrases):
        return ""
    return text


def extract_passages(html: str, target: Target, page_url: str) -> list[str]:
    """Try each selector in order; return the first non-empty result set."""
    soup = BeautifulSoup(html, "html.parser")

    # Remove nav, footer, aside, scripts, styles
    for tag in soup(["nav", "footer", "aside", "script", "style", "header"]):
        tag.decompose()

    passages: list[str] = []

    for selector in target.selectors:
        elements = soup.select(selector)
        if not elements:
            continue
        for el in elements:
            raw = el.get_text(separator=" ", strip=True)
            cleaned = _clean(raw)
            if len(cleaned) >= MIN_PASSAGE_LEN:
                passages.append(cleaned[:MAX_PASSAGE_LEN])
        if passages:
            break  # found something with this selector; stop

    # Fallback: grab all <p> tags
    if not passages:
        for p in soup.find_all("p"):
            cleaned = _clean(p.get_text(separator=" ", strip=True))
            if len(cleaned) >= MIN_PASSAGE_LEN:
                passages.append(cleaned[:MAX_PASSAGE_LEN])

    # Deduplicate while preserving order
    seen: set[str] = set()
    unique: list[str] = []
    for p in passages:
        if p not in seen:
            seen.add(p)
            unique.append(p)

    return unique[:20]  # cap per page


def collect_links(html: str, base_url: str, pattern: str) -> list[str]:
    """Find links on a page that match the given regex pattern."""
    soup = BeautifulSoup(html, "html.parser")
    rx = re.compile(pattern)
    found: list[str] = []
    seen: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = urljoin(base_url, a["href"])
        # Only same-host links
        if urlparse(href).netloc != urlparse(base_url).netloc:
            continue
        if rx.search(href) and href not in seen:
            seen.add(href)
            found.append(href)
    return found


# ---------------------------------------------------------------------------
# LLM fact generation
# ---------------------------------------------------------------------------

def _llm_client() -> OpenAI:
    api_key = os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY")
    base_url = OPENROUTER_URL if os.getenv("OPENROUTER_API_KEY") else None
    kwargs: dict = {"api_key": api_key}
    if base_url:
        kwargs["base_url"] = base_url
        kwargs["default_headers"] = {"X-Title": "Haki Scraper"}
    return OpenAI(**kwargs)


FACT_PROMPT = """\
You write for ordinary Kenyans — wananchi who care about the cost of unga, \
their tax burden, whether politicians are delivering, job prospects, land rights, \
healthcare access, school fees, water supply, and government accountability.

Given the passage below from a Kenyan government source, do ONE of two things:

1. If the passage contains something that DIRECTLY affects everyday Kenyans \
(policy change, tax, levy, fine, budget allocation, service cut or improvement, \
political action or inaction, corruption finding, election matter, cost-of-living \
impact, public health directive, land ruling, employment figure) — write a single \
plain-English headline of MAX 20 WORDS that names the specific impact on ordinary \
people. Be direct and concrete. Use active voice. No jargon.

   Good examples:
   - "KRA raises fuel levy by Ksh 5 per litre starting January"
   - "Ruto signs bill cutting NHIF contributions for low-income workers"
   - "Parliament approves Ksh 2.1B for free primary school meals"
   - "High Court blocks eviction of 4,000 families in Mukuru"

2. If the passage is pure institutional boilerplate — a committee meeting notice, \
an administrative appointment with no public impact, a ceremonial event, a website \
disclaimer — respond with exactly the word: SKIP

No quotes, no preamble, no explanation. Just the headline or SKIP.

Passage:
{text}"""


def generate_facts_batch(passages: list[str], model: str) -> list[str]:
    """
    Generate a wananchi-focused headline for each passage.
    Returns a parallel list of strings; entries that the model marks as
    institutional boilerplate are returned as the sentinel "SKIP" so the
    caller can filter them out.
    Falls back to empty string on API error.
    """
    client = _llm_client()
    facts: list[str] = []
    for text in passages:
        try:
            resp = client.chat.completions.create(
                model=model,
                messages=[
                    {"role": "user", "content": FACT_PROMPT.format(text=text)}
                ],
                max_tokens=80,
                temperature=0.4,
            )
            fact = resp.choices[0].message.content.strip().strip('"\'')
        except Exception as exc:
            logger.warning("Fact generation failed: %s", exc)
            fact = ""
        facts.append(fact)
        time.sleep(0.15)  # gentle rate-limit
    return facts


# ---------------------------------------------------------------------------
# Main scrape orchestration
# ---------------------------------------------------------------------------

def _hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def scrape_target(target: Target, http: httpx.Client) -> Generator[dict, None, None]:
    """Yield raw passage dicts (without facts) for a single target."""
    urls_to_fetch = [target.url]

    # Optionally follow sub-page links from the index page
    if target.follow_pattern:
        index_html = fetch_html(target.url, http)
        if index_html:
            links = collect_links(index_html, target.url, target.follow_pattern)
            urls_to_fetch.extend(links[: target.follow_limit])

    for url in urls_to_fetch:
        html = fetch_html(url, http)
        if not html:
            continue
        passages = extract_passages(html, target, url)
        for text in passages:
            yield {
                "source": target.name,
                "url": url,
                "text": text,
                "fact": "",
                "hash": _hash(f"{target.name}:{text}"),
                "scraped_at": int(time.time()),
            }


def run_scrape() -> dict:
    """
    Full scrape run: fetch → extract → generate facts → overwrite DB.
    Returns a summary dict.
    """
    logger.info("Scrape run started")
    t0 = time.time()

    all_items: list[dict] = []
    with httpx.Client(headers=HEADERS) as http:
        for target in TARGETS:
            logger.info("Scraping: %s", target.name)
            try:
                items = list(scrape_target(target, http))
                all_items.extend(items)
                logger.info("  → %d passages from %s", len(items), target.name)
            except Exception as exc:
                logger.error("Target %s failed: %s", target.name, exc)

    # Trim to global limit before hitting the LLM
    all_items = all_items[:MAX_FEED_ITEMS]

    # Generate facts and filter out boilerplate passages
    passages = [item["text"] for item in all_items]
    if passages and (os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY")):
        logger.info("Generating %d facts via %s …", len(passages), SCRAPER_MODEL)
        facts = generate_facts_batch(passages, SCRAPER_MODEL)
        kept: list[dict] = []
        skipped = 0
        for item, fact in zip(all_items, facts):
            if fact.upper() == "SKIP" or not fact:
                skipped += 1
                continue
            item["fact"] = fact
            kept.append(item)
        logger.info(
            "  → kept %d items, skipped %d as boilerplate", len(kept), skipped
        )
        all_items = kept
    else:
        logger.warning("No LLM key found — facts will be empty.")

    # Overwrite DB
    db = get_db()
    clear_feed(db)
    inserted = insert_items(db, all_items)
    db.close()

    elapsed = round(time.time() - t0, 1)
    summary = {
        "items_scraped": len(all_items),
        "items_inserted": inserted,
        "elapsed_seconds": elapsed,
    }
    logger.info("Scrape complete: %s", summary)
    return summary


# ---------------------------------------------------------------------------
# CLI entry-point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    result = run_scrape()
    print(result)
