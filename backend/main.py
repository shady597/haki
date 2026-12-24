import hashlib
import logging
import os
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path

from apscheduler.schedulers.background import BackgroundScheduler
from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from qdrant_client.models import FieldCondition, Filter, MatchValue

from rag import COLLECTION, client, embed_query, generate_answer, search_qdrant
from images import fetch_image, find_images
from scraper import (
    DB_PATH,
    SCRAPE_INTERVAL_HOURS,
    explain_item,
    generate_image_queries,
    generate_weekly_digest,
    get_db,
    get_weekly_digest,
    read_feed,
    run_scrape,
    save_push_subscription,
    store_weekly_digest,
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
    db = get_db()
    db.close()
    _scheduler.add_job(
        _scheduled_scrape,
        "interval",
        hours=SCRAPE_INTERVAL_HOURS,
        id="scrape",
        replace_existing=True,
    )
    _scheduler.start()
    logger.info("Scrape scheduler started — interval %d h", SCRAPE_INTERVAL_HOURS)
    yield
    _scheduler.shutdown(wait=False)


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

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


# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------

class Question(BaseModel):
    question: str

class ExplainRequest(BaseModel):
    text: str
    fact: str

class PushSubscription(BaseModel):
    endpoint: str
    keys: dict | None = None
    expirationTime: int | None = None


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def scroll_all(with_payload: bool = True, query_filter: Filter | None = None):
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


# In-memory cache: headline -> image search phrase. Not stored in the DB,
# so images stay as temporary as the headlines.
_image_query_cache: dict[str, str] = {}


def attach_images(items: list[dict]) -> None:
    """Add a temporary `image_url` to each feed item when a photo is found."""
    missing = [it for it in items if not it.get("image_query") and it.get("fact")]
    to_generate = [
        it["fact"] for it in missing if it["fact"] not in _image_query_cache
    ]
    if to_generate:
        try:
            queries = generate_image_queries(to_generate)
            for fact, query in zip(to_generate, queries):
                _image_query_cache[fact] = query
        except Exception as exc:
            logger.warning("Image query generation failed: %s", exc)
    for it in missing:
        it["image_query"] = _image_query_cache.get(it["fact"], "")

    try:
        urls = find_images([it.get("image_query", "") for it in items])
    except Exception as exc:
        logger.warning("Image lookup failed: %s", exc)
        urls = [None] * len(items)
    for it, url in zip(items, urls):
        it["image_url"] = url or ""


# ---------------------------------------------------------------------------
# Endpoints — Ask / RAG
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
    from ingest import ingest_all
    n = ingest_all(only=only)
    return {"chunks_ingested": n}


# ---------------------------------------------------------------------------
# Endpoints — Feed
# ---------------------------------------------------------------------------

@app.get("/feed")
def feed(limit: int = 20, scraped_only: bool = False, topics: str = ""):
    """
    Merged feed. Optional ?topics=taxes,health filters scraped items by topic.
    """
    db = get_db()
    scraped_raw = read_feed(db, limit=limit * 2)  # fetch extra for filtering
    db.close()

    # Topic filter
    topic_filter = [t.strip() for t in topics.split(",") if t.strip()] if topics else []

    scraped_rows = []
    for item in scraped_raw:
        item_topics = item.get("topics", [])
        if topic_filter and not any(t in item_topics for t in topic_filter):
            continue
        scraped_rows.append({
            "text":        item["text"],
            "source":      item["source"],
            "url":         item.get("url", ""),
            "chunk_index": -1,
            "fact":        item["fact"],
            "topics":      item_topics,
            "image_query": item.get("image_query", ""),
            "is_scraped":  True,
        })
        if len(scraped_rows) >= limit:
            break

    if scraped_only:
        rows = scraped_rows[:limit]
        attach_images(rows)
        return rows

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
                    "text":        p.payload["text"],
                    "source":      p.payload["source"],
                    "url":         "",
                    "chunk_index": p.payload["chunk_index"],
                    "fact":        p.payload.get("fact", ""),
                    "topics":      [],
                    "image_query": "",
                    "is_scraped":  False,
                }
                for p in ordered[:qdrant_slots]
            ]

    merged = []
    si, qi = 0, 0
    while len(merged) < limit and (si < len(scraped_rows) or qi < len(qdrant_rows)):
        if si < scraped_slots and si < len(scraped_rows):
            merged.append(scraped_rows[si])
            si += 1
        if len(merged) < limit and qi < len(qdrant_rows):
            merged.append(qdrant_rows[qi])
            qi += 1
    attach_images(merged)
    return merged


@app.get("/feed/image")
def feed_image(url: str):
    """Proxy a cover photo from Wikimedia so the app always gets it."""
    try:
        content, ctype = fetch_image(url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="Image fetch failed") from exc  # noqa: BLE001
    return Response(
        content=content,
        media_type=ctype,
        headers={"Cache-Control": "private, max-age=3600"},
    )


@app.post("/feed/explain")
async def feed_explain(req: ExplainRequest):
    """
    Plain-English explanation of a feed item — what it means for a wananchi.
    Runs the LLM synchronously (fast model, short response).
    """
    result = explain_item(req.text, req.fact)
    return {"explanation": result}


@app.get("/feed/weekly-digest")
def feed_weekly_digest():
    """Return the cached weekly digest, or generate one on demand."""
    db = get_db()
    cached = get_weekly_digest(db)
    if cached:
        db.close()
        return cached

    # Generate on demand from current feed items
    items = read_feed(db, limit=60)
    db.close()

    if not items:
        raise HTTPException(status_code=404, detail="No feed items to summarise yet.")

    summary = generate_weekly_digest(items)
    db = get_db()
    store_weekly_digest(db, summary, len(items))
    db.close()
    return {"summary": summary, "item_count": len(items), "generated_at": int(__import__("time").time())}


# ---------------------------------------------------------------------------
# Endpoints — Scrape
# ---------------------------------------------------------------------------

@app.post("/scrape")
async def scrape(background_tasks: BackgroundTasks):
    background_tasks.add_task(_scheduled_scrape)
    return {"status": "scrape started"}


@app.get("/scrape/status")
def scrape_status():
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


# ---------------------------------------------------------------------------
# Endpoints — Docs
# ---------------------------------------------------------------------------

@app.get("/docs")
def list_docs():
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


# ---------------------------------------------------------------------------
# Endpoints — Push notifications
# ---------------------------------------------------------------------------

@app.post("/push/subscribe")
def push_subscribe(sub: PushSubscription):
    """Store a web push subscription endpoint."""
    db = get_db()
    payload = {"keys": sub.keys or {}}
    if sub.expirationTime:
        payload["expirationTime"] = sub.expirationTime
    save_push_subscription(db, sub.endpoint, payload)
    db.close()
    return {"status": "subscribed"}


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/healthz")
async def health():
    return {"status": "ok"}
