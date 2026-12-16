import hashlib
import logging
import os
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from qdrant_client.models import FieldCondition, Filter, MatchValue

from rag import COLLECTION, client, embed_query, generate_answer, search_qdrant
from scraper import (
    DB_PATH,
    SCRAPE_INTERVAL_HOURS,
    get_db,
    read_feed,
    run_scrape,
)

ROOT = Path(__file__).parent.parent
load_dotenv(ROOT / ".env")

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Scheduler
# ---------------------------------------------------------------------------

_scheduler = BackgroundScheduler(timezone="Africa/Nairobi")


def _scheduled_scrape():
    try:
        result = run_scrape()
        logger.info("Scheduled scrape: %s", result)
    except Exception as exc:
        logger.error("Scheduled scrape failed: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure the DB file exists before anything tries to read it
    db = get_db()
    db.close()

    # Schedule periodic scrape
    _scheduler.add_job(
        _scheduled_scrape,
        "interval",
        hours=SCRAPE_INTERVAL_HOURS,
        id="scrape",
        replace_existing=True,
    )
    _scheduler.start()
    logger.info(
        "Scrape scheduler started — interval %d h", SCRAPE_INTERVAL_HOURS
    )

    yield  # app is running

    _scheduler.shutdown(wait=False)


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

# /docs is the documents API, so Swagger UI lives at /swagger.
app = FastAPI(
    title="Kenya Public Documents RAG",
    docs_url="/swagger",
    redoc_url=None,
    lifespan=lifespan,
)

origins = os.getenv("CORS_ORIGINS", "http://localhost:8081").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

DOCS_DIR = ROOT / "docs"
MAX_SCROLL = 10000


class Question(BaseModel):
    question: str


def scroll_all(with_payload: bool = True, query_filter: Filter | None = None):
    """Scroll the collection, tolerating a not-yet-created collection."""
    try:
        points, _ = client.scroll(
            COLLECTION,
            limit=MAX_SCROLL,
            with_payload=with_payload,
            scroll_filter=query_filter,
        )
        return points
    except Exception:
        return []


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.post("/ask")
async def ask(q: Question):
    qvec = await embed_query(q.question)
    hits = await search_qdrant(qvec, top_k=5)
    context = "\n\n".join(h.payload["text"] for h in hits)
    try:
        answer = await generate_answer(q.question, context)
    except Exception as exc:
        raise HTTPException(
            status_code=503, detail=f"Answer generation unavailable: {exc}"
        ) from exc
    sources = list(dict.fromkeys(h.payload["source"] for h in hits))
    return {"answer": answer, "sources": sources}


@app.post("/ingest")
def ingest(only: str | None = None):
    """Ingest all docs, or only those whose filename contains `only`."""
    from ingest import ingest_all

    n = ingest_all(only=only)
    return {"chunks_ingested": n}


@app.post("/scrape")
async def scrape(background_tasks: BackgroundTasks):
    """
    Trigger a scrape run immediately.
    Returns straight away; the scrape runs in the background.
    Poll GET /scrape/status or just check the feed after ~30-60 s.
    """
    background_tasks.add_task(_scheduled_scrape)
    return {"status": "scrape started"}


@app.get("/scrape/status")
def scrape_status():
    """Return the count and age of scraped items currently in the DB."""
    db = get_db()
    row = db.execute(
        "SELECT COUNT(*), MAX(scraped_at), MIN(scraped_at) FROM scraped_feed"
    ).fetchone()
    db.close()
    count, latest, oldest = row
    return {
        "items": count or 0,
        "latest_scraped_at": latest,
        "oldest_scraped_at": oldest,
        "db_path": str(DB_PATH),
    }


@app.get("/feed")
def feed(limit: int = 20, scraped_only: bool = False):
    """
    Merged feed:
      - Up to half the limit from the live scraped DB (newest first)
      - The rest from Qdrant corpus (rotating daily)

    Pass ?scraped_only=true to see only the scraped items (useful for
    debugging the scraper without needing Qdrant).
    """
    # --- Scraped items -------------------------------------------------------
    db = get_db()
    scraped = read_feed(db, limit=limit)
    db.close()

    scraped_rows = [
        {
            "text": item["text"],
            "source": item["source"],
            "url": item.get("url", ""),
            "chunk_index": -1,  # scraped items have no chunk index
            "fact": item["fact"],
            "is_scraped": True,
        }
        for item in scraped
    ]

    if scraped_only:
        return scraped_rows[:limit]

    # --- Qdrant corpus items -------------------------------------------------
    # Allocate half the slots to scraped content when it's available
    scraped_slots = min(len(scraped_rows), limit // 2)
    qdrant_slots = limit - scraped_slots

    qdrant_rows = []
    if qdrant_slots > 0:
        points = scroll_all()
        if points:
            seed = hashlib.md5(str(date.today()).encode()).hexdigest()
            start = int(seed[:8], 16) % len(points)
            ordered = points[start:] + points[:start]
            qdrant_rows = [
                {
                    "text": p.payload["text"],
                    "source": p.payload["source"],
                    "url": "",
                    "chunk_index": p.payload["chunk_index"],
                    "fact": p.payload.get("fact", ""),
                    "is_scraped": False,
                }
                for p in ordered[:qdrant_slots]
            ]

    # Interleave: scraped item, qdrant item, scraped item, ...
    merged = []
    si, qi = 0, 0
    while len(merged) < limit and (si < len(scraped_rows) or qi < len(qdrant_rows)):
        if si < scraped_slots and si < len(scraped_rows):
            merged.append(scraped_rows[si])
            si += 1
        if len(merged) < limit and qi < len(qdrant_rows):
            merged.append(qdrant_rows[qi])
            qi += 1

    return merged


@app.get("/docs")
def list_docs():
    """Distinct ingested sources with chunk counts."""
    counts: dict[str, int] = {}
    for p in scroll_all():
        source = p.payload["source"]
        counts[source] = counts.get(source, 0) + 1

    if not counts:
        return [
            {"source": p.name, "chunks": 0}
            for p in sorted(DOCS_DIR.glob("*.md"))
            if p.name != "SOURCES.md"
        ]
    return [
        {"source": source, "chunks": counts[source]}
        for source in sorted(counts)
    ]


@app.get("/docs/{source}/chunks")
def doc_chunks(source: str):
    """All chunks of one source, in reading order."""
    points = scroll_all(
        query_filter=Filter(
            must=[FieldCondition(key="source", match=MatchValue(value=source))]
        )
    )
    ordered = sorted(points, key=lambda p: p.payload["chunk_index"])
    return [
        {"chunk_index": p.payload["chunk_index"], "text": p.payload["text"]}
        for p in ordered
    ]


@app.get("/healthz")
async def health():
    return {"status": "ok"}
