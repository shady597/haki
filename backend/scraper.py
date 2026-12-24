"""
scraper.py — Kenya government website scraper for the live feed.

Each run:
  1. Fetches target pages (HTML) from gov sites.
  2. Extracts text passages worth reading.
  3. Calls OpenRouter to produce a wananchi-focused headline (FACT_PROMPT),
     assign topic tags (TOPICS_PROMPT), and generate an image search query
     (IMAGE_PROMPT) — all in a single combined LLM call per passage.
  4. Drops boilerplate passages (model returns SKIP).
  5. Replaces the entire scraped_feed table — fresh each run.

Also exposes:
  - explain_item(text, fact) → plain-English "what this means for you"
  - generate_weekly_digest(items) → Monday summary card
  - get_weekly_digest() / store_weekly_digest() — cached digest in DB
"""

from __future__ import annotations

import hashlib
import json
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

MAX_FEED_ITEMS = int(os.getenv("SCRAPE_MAX_ITEMS", "60"))
HTTP_TIMEOUT = 20

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (compatible; HakiBot/1.0; "
        "+https://github.com/your-org/haki) Kenya public-info aggregator"
    )
}

# All topic IDs — must match frontend storage.ts ALL_TOPICS
TOPIC_IDS = [
    "taxes", "cost", "politics", "health", "education",
    "land", "jobs", "security", "environment", "elections",
    "judiciary", "parliament",
]

# ---------------------------------------------------------------------------
# Target sites
# ---------------------------------------------------------------------------

@dataclass
class Target:
    name: str
    url: str
    selectors: list[str] = field(default_factory=list)
    follow_pattern: str | None = None
    follow_limit: int = 3


TARGETS: list[Target] = [
    Target(
        name="National Treasury",
        url="https://www.treasury.go.ke/budget/",
        selectors=["article", ".entry-content", ".post-content", "main p", "p"],
    ),
    Target(
        name="Parliament of Kenya",
        url="https://www.parliament.go.ke/",
        selectors=[".views-row", "article", ".field-items", "main p", "p"],
        follow_pattern=r"/parliament\.go\.ke/(news|press|media|updates|whats)",
        follow_limit=3,
    ),
    Target(
        name="IEBC",
        url="https://www.iebc.or.ke/news/",
        selectors=["article", ".post", ".entry-content", ".post-content", "main p", "p"],
        follow_pattern=r"/iebc\.or\.ke/news/\d{4}/",
        follow_limit=4,
    ),
    Target(
        name="Judiciary of Kenya",
        url="https://judiciary.go.ke/news-and-updates/",
        selectors=["article", ".entry-content", ".post-content", "main p", "p"],
        follow_pattern=r"/judiciary\.go\.ke/(news|press|updates)/",
        follow_limit=4,
    ),
    Target(
        name="State House Kenya",
        url="https://www.president.go.ke/news/",
        selectors=["article", ".post", ".entry-content", "main p", "p"],
        follow_pattern=r"/president\.go\.ke/news/\d{4}/",
        follow_limit=4,
    ),
    Target(
        name="NEMA Kenya",
        url="https://nema.go.ke/media-centre/press-releases/",
        selectors=[".item-page", "article", ".entry-content", "table", "p"],
        follow_pattern=r"/nema\.go\.ke/(news|press|media|releases)/",
        follow_limit=3,
    ),
    Target(
        name="Kenya Revenue Authority",
        url="https://www.kra.go.ke/",
        selectors=[".article", ".news-item", "article", ".post", "main p", "p"],
        follow_pattern=r"/kra\.go\.ke/(news|media|press)/",
        follow_limit=3,
    ),
    Target(
        name="Ministry of Health",
        url="https://www.health.go.ke/",
        selectors=["article", ".post", ".entry-content", "main p", "p"],
        follow_pattern=r"/health\.go\.ke/(news|press|releases)/",
        follow_limit=2,
    ),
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
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS scraped_feed (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            source      TEXT NOT NULL,
            url         TEXT NOT NULL,
            text        TEXT NOT NULL,
            fact        TEXT NOT NULL DEFAULT '',
            topics      TEXT NOT NULL DEFAULT '[]',
            image_query TEXT NOT NULL DEFAULT '',
            hash        TEXT NOT NULL UNIQUE,
            scraped_at  INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS weekly_digest (
            id           INTEGER PRIMARY KEY CHECK (id = 1),
            summary      TEXT NOT NULL,
            item_count   INTEGER NOT NULL DEFAULT 0,
            generated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            endpoint     TEXT NOT NULL UNIQUE,
            payload      TEXT NOT NULL,
            created_at   INTEGER NOT NULL
        );
        """
    )
    # Add new columns to existing DBs that predate this schema
    for col, dflt in [
        ("topics",      "'[]'"),
        ("image_query", "''"),
    ]:
        try:
            db.execute(f"ALTER TABLE scraped_feed ADD COLUMN {col} TEXT NOT NULL DEFAULT {dflt}")
        except sqlite3.OperationalError:
            pass  # column already exists
    db.commit()
    return db


def clear_feed(db: sqlite3.Connection) -> None:
    db.execute("DELETE FROM scraped_feed")
    db.commit()


def insert_items(db: sqlite3.Connection, items: list[dict]) -> int:
    inserted = 0
    for item in items:
        try:
            db.execute(
                """
                INSERT INTO scraped_feed
                    (source, url, text, fact, topics, image_query, hash, scraped_at)
                VALUES
                    (:source, :url, :text, :fact, :topics, :image_query, :hash, :scraped_at)
                """,
                item,
            )
            inserted += 1
        except sqlite3.IntegrityError:
            pass
    db.commit()
    return inserted


def read_feed(db: sqlite3.Connection, limit: int = 20) -> list[dict]:
    rows = db.execute(
        """
        SELECT source, url, text, fact, topics, image_query
        FROM scraped_feed
        ORDER BY scraped_at DESC, id DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    return [
        {
            "source":      r[0],
            "url":         r[1],
            "text":        r[2],
            "fact":        r[3],
            "topics":      json.loads(r[4] or "[]"),
            "image_query": r[5] or "",
        }
        for r in rows
    ]


def store_weekly_digest(db: sqlite3.Connection, summary: str, item_count: int) -> None:
    db.execute(
        """
        INSERT INTO weekly_digest (id, summary, item_count, generated_at)
        VALUES (1, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            summary=excluded.summary,
            item_count=excluded.item_count,
            generated_at=excluded.generated_at
        """,
        (summary, item_count, int(time.time())),
    )
    db.commit()


def get_weekly_digest(db: sqlite3.Connection) -> dict | None:
    row = db.execute(
        "SELECT summary, item_count, generated_at FROM weekly_digest WHERE id=1"
    ).fetchone()
    if not row:
        return None
    return {"summary": row[0], "item_count": row[1], "generated_at": row[2]}


def get_push_subscriptions(db: sqlite3.Connection) -> list[dict]:
    rows = db.execute("SELECT endpoint, payload FROM push_subscriptions").fetchall()
    return [{"endpoint": r[0], **json.loads(r[1])} for r in rows]


def save_push_subscription(db: sqlite3.Connection, endpoint: str, payload: dict) -> None:
    db.execute(
        """
        INSERT INTO push_subscriptions (endpoint, payload, created_at)
        VALUES (?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET payload=excluded.payload
        """,
        (endpoint, json.dumps(payload), int(time.time())),
    )
    db.commit()


# ---------------------------------------------------------------------------
# HTTP fetcher
# ---------------------------------------------------------------------------

def fetch_html(url: str, client: httpx.Client) -> str | None:
    try:
        resp = client.get(url, timeout=HTTP_TIMEOUT, follow_redirects=True)
        if resp.status_code == 200 and "text/html" in resp.headers.get("content-type", ""):
            return resp.text
        logger.debug("Skipping %s — status %d", url, resp.status_code)
    except Exception as exc:
        logger.warning("Fetch failed for %s: %s", url, exc)
    return None


# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------

MIN_PASSAGE_LEN = 80
MAX_PASSAGE_LEN = 800


def _clean(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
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
    soup = BeautifulSoup(html, "html.parser")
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
            break

    if not passages:
        for p in soup.find_all("p"):
            cleaned = _clean(p.get_text(separator=" ", strip=True))
            if len(cleaned) >= MIN_PASSAGE_LEN:
                passages.append(cleaned[:MAX_PASSAGE_LEN])

    seen: set[str] = set()
    unique: list[str] = []
    for p in passages:
        if p not in seen:
            seen.add(p)
            unique.append(p)
    return unique[:20]


def collect_links(html: str, base_url: str, pattern: str) -> list[str]:
    soup = BeautifulSoup(html, "html.parser")
    rx = re.compile(pattern)
    found: list[str] = []
    seen: set[str] = set()
    for a in soup.find_all("a", href=True):
        href = urljoin(base_url, a["href"])
        if urlparse(href).netloc != urlparse(base_url).netloc:
            continue
        if rx.search(href) and href not in seen:
            seen.add(href)
            found.append(href)
    return found


# ---------------------------------------------------------------------------
# LLM helpers
# ---------------------------------------------------------------------------

def _llm_client() -> OpenAI:
    api_key = os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY")
    base_url = OPENROUTER_URL if os.getenv("OPENROUTER_API_KEY") else None
    kwargs: dict = {"api_key": api_key}
    if base_url:
        kwargs["base_url"] = base_url
        kwargs["default_headers"] = {"X-Title": "Haki"}
    return OpenAI(**kwargs)


# Combined prompt: headline + topics + image query in one call
COMBINED_PROMPT = """\
You write for ordinary Kenyans — wananchi who care about taxes, cost of unga, \
politicians delivering, jobs, land, healthcare, school fees, water, and accountability.

Given the passage below from a Kenyan government source, respond with ONLY a \
JSON object (no markdown, no code fences) with these exact keys:

  "fact"        — A single plain-English headline MAX 20 WORDS directly naming \
the impact on ordinary Kenyans. Active voice, specific numbers/names where present. \
OR the string "SKIP" if the passage is pure institutional boilerplate (meeting \
notice, ceremonial appointment, website disclaimer) with zero public impact.

  "topics"      — A JSON array of 1-3 topic IDs from this list that best match \
the passage (use [] if SKIP):
{topic_list}

  "image_query" — A short 2-5 word image search phrase that would surface a \
relevant photo (e.g. "Parliament Buildings Kenya", "William Ruto summit", \
"Nairobi market cost of living", "Kenya Revenue Authority"). \
Prefer a named person, building, institution or place from the passage. \
Empty string if SKIP.

Examples of good responses:
{{"fact":"KRA raises fuel levy Ksh 5 per litre from January","topics":["taxes","cost"],"image_query":"KRA Kenya tax office"}}
{{"fact":"Parliament approves Ksh 2.1B for free school meals","topics":["education","parliament"],"image_query":"Kenya parliament building Nairobi"}}
{{"fact":"SKIP","topics":[],"image_query":""}}

Passage:
{text}"""


def _parse_combined(raw: str) -> dict:
    """Parse the JSON response from COMBINED_PROMPT. Returns defaults on failure."""
    raw = raw.strip()
    # Strip markdown code fences if the model adds them
    raw = re.sub(r"^```[a-z]*\n?", "", raw)
    raw = re.sub(r"\n?```$", "", raw)
    try:
        data = json.loads(raw)
        fact = str(data.get("fact", "")).strip().strip('"\'')
        topics = [t for t in data.get("topics", []) if t in TOPIC_IDS]
        image_query = str(data.get("image_query", "")).strip()
        return {"fact": fact, "topics": topics, "image_query": image_query}
    except Exception:
        logger.debug("Could not parse combined response: %r", raw)
        return {"fact": "", "topics": [], "image_query": ""}


def generate_enrichments_batch(passages: list[str], model: str) -> list[dict]:
    """
    For each passage, return {"fact", "topics", "image_query"}.
    Passages where fact=="SKIP" or fact=="" are marked for removal.
    """
    client = _llm_client()
    topic_list = "\n".join(f'  "{t}"' for t in TOPIC_IDS)
    prompt_template = COMBINED_PROMPT.replace("{topic_list}", topic_list)

    results: list[dict] = []
    for text in passages:
        try:
            resp = client.chat.completions.create(
                model=model,
                messages=[
                    {"role": "user", "content": prompt_template.replace("{text}", text)}
                ],
                max_tokens=120,
                temperature=0.3,
            )
            parsed = _parse_combined(resp.choices[0].message.content)
        except Exception as exc:
            logger.warning("Enrichment failed: %s", exc)
            parsed = {"fact": "", "topics": [], "image_query": ""}
        results.append(parsed)
        time.sleep(0.15)
    return results


# ---------------------------------------------------------------------------
# Image query generation for items without one (e.g. document headlines)
# ---------------------------------------------------------------------------

IMAGE_QUERY_PROMPT = """\
You pick cover-photo search phrases for news headlines about Kenya.

For each numbered headline, give a short 2-5 word English search phrase that \
would find a real photo of the most visually specific thing mentioned: a person, \
building, institution, place or event. Prefer a named person, place or \
institution (e.g. "William Ruto", "Parliament Buildings Kenya", \
"Supreme Court of Kenya", "Nairobi skyline"). Use an empty string "" if no \
relevant photo is likely to exist.

Respond with ONLY a JSON object (no markdown, no code fences) that maps each \
number as a string to its phrase, e.g. {{"0": "William Ruto", "1": ""}}.

Headlines:
{headlines}"""


def generate_image_queries(facts: list[str], model: str | None = None) -> list[str]:
    """Return one image search phrase per headline ('' when not applicable)."""
    if not facts:
        return []
    m = model or SCRAPER_MODEL
    client = _llm_client()
    numbered = "\n".join(f"{i}. {fact}" for i, fact in enumerate(facts))
    try:
        resp = client.chat.completions.create(
            model=m,
            messages=[
                {
                    "role": "user",
                    "content": IMAGE_QUERY_PROMPT.format(headlines=numbered),
                }
            ],
            max_tokens=60 + 20 * len(facts),
            temperature=0.3,
            timeout=10,  # never hold up /feed for long
        )
        raw = resp.choices[0].message.content or ""
        raw = raw.strip()
        raw = re.sub(r"^```[a-z]*\n?", "", raw)
        raw = re.sub(r"\n?```$", "", raw)
        data = json.loads(raw)
        if not isinstance(data, dict):
            return [""] * len(facts)
        return [str(data.get(str(i), "") or "").strip() for i in range(len(facts))]
    except Exception as exc:
        logger.warning("Image query generation failed: %s", exc)
        return [""] * len(facts)


# ---------------------------------------------------------------------------
# Plain-English explanation (used by /feed/explain endpoint)
# ---------------------------------------------------------------------------

EXPLAIN_PROMPT = """\
You are a trusted community educator in Kenya. A wananchi has read the following \
government news item and wants to know what it means for their daily life.

Headline: {fact}
Full passage: {text}

Write 2-4 short paragraphs in plain English (no jargon) explaining:
1. What is actually happening or being decided.
2. How it directly affects ordinary Kenyans — give concrete examples \
   (cost at the pump, school fees, clinic visit, job market, etc.).
3. What a Kenyan can do about it or look out for.

Be honest. If the impact is uncertain or small, say so. Do not inflate or minimise."""


def explain_item(text: str, fact: str, model: str | None = None) -> str:
    """Generate a plain-English explanation of a feed item."""
    m = model or SCRAPER_MODEL
    client = _llm_client()
    try:
        resp = client.chat.completions.create(
            model=m,
            messages=[
                {
                    "role": "user",
                    "content": EXPLAIN_PROMPT.format(fact=fact, text=text),
                }
            ],
            max_tokens=400,
            temperature=0.5,
        )
        return resp.choices[0].message.content.strip()
    except Exception as exc:
        logger.error("explain_item failed: %s", exc)
        return "Could not generate explanation. Please try again."


# ---------------------------------------------------------------------------
# Weekly digest
# ---------------------------------------------------------------------------

DIGEST_PROMPT = """\
You are a Kenyan civic journalist writing a weekly summary for ordinary wananchi.

Here are the top government news headlines from the past week:

{headlines}

Write a "What happened this week in Kenya" digest of 3-5 short paragraphs. \
Group related items. Lead with what most affects ordinary Kenyans — cost of living, \
taxes, services, political accountability. Be direct, specific, and plain. \
No jargon. End with one sentence about what to watch next week."""


def generate_weekly_digest(items: list[dict], model: str | None = None) -> str:
    """Generate a weekly digest from a list of feed items (each has 'fact')."""
    m = model or SCRAPER_MODEL
    client = _llm_client()
    headlines = "\n".join(
        f"- {item['fact']}" for item in items if item.get("fact")
    )
    if not headlines:
        return "No significant updates this week."
    try:
        resp = client.chat.completions.create(
            model=m,
            messages=[
                {
                    "role": "user",
                    "content": DIGEST_PROMPT.format(headlines=headlines),
                }
            ],
            max_tokens=600,
            temperature=0.5,
        )
        return resp.choices[0].message.content.strip()
    except Exception as exc:
        logger.error("generate_weekly_digest failed: %s", exc)
        return "Could not generate digest."


# ---------------------------------------------------------------------------
# Main scrape orchestration
# ---------------------------------------------------------------------------

def _hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def scrape_target(target: Target, http: httpx.Client) -> Generator[dict, None, None]:
    urls_to_fetch = [target.url]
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
                "source":      target.name,
                "url":         url,
                "text":        text,
                "fact":        "",
                "topics":      "[]",
                "image_query": "",
                "hash":        _hash(f"{target.name}:{text}"),
                "scraped_at":  int(time.time()),
            }


def run_scrape() -> dict:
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

    all_items = all_items[:MAX_FEED_ITEMS]

    if all_items and (os.getenv("OPENROUTER_API_KEY") or os.getenv("OPENAI_API_KEY")):
        passages = [item["text"] for item in all_items]
        logger.info("Enriching %d passages via %s …", len(passages), SCRAPER_MODEL)
        enrichments = generate_enrichments_batch(passages, SCRAPER_MODEL)

        kept: list[dict] = []
        skipped = 0
        for item, enrich in zip(all_items, enrichments):
            fact = enrich.get("fact", "")
            if not fact or fact.upper() == "SKIP":
                skipped += 1
                continue
            item["fact"]        = fact
            item["topics"]      = json.dumps(enrich.get("topics", []))
            item["image_query"] = enrich.get("image_query", "")
            kept.append(item)

        logger.info("  → kept %d, skipped %d as boilerplate", len(kept), skipped)
        all_items = kept

        # Regenerate weekly digest on each scrape
        try:
            digest_text = generate_weekly_digest(all_items)
            db = get_db()
            store_weekly_digest(db, digest_text, len(all_items))
            db.close()
            logger.info("Weekly digest updated.")
        except Exception as exc:
            logger.error("Weekly digest generation failed: %s", exc)
    else:
        logger.warning("No LLM key — skipping enrichment.")

    db = get_db()
    clear_feed(db)
    inserted = insert_items(db, all_items)
    db.close()

    elapsed = round(time.time() - t0, 1)
    summary = {
        "items_scraped":  len(all_items),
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
