import hashlib
import os
from datetime import date
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from qdrant_client.models import FieldCondition, Filter, MatchValue

from rag import COLLECTION, client, embed_query, generate_answer, search_qdrant

ROOT = Path(__file__).parent.parent
load_dotenv(ROOT / ".env")

# /docs is the documents API, so Swagger UI lives at /swagger.
app = FastAPI(
    title="Kenya Public Documents RAG", docs_url="/swagger", redoc_url=None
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


@app.post("/ask")
async def ask(q: Question):
    qvec = await embed_query(q.question)
    hits = await search_qdrant(qvec, top_k=5)
    context = "\n\n".join(h.payload["text"] for h in hits)
    try:
        answer = await generate_answer(q.question, context)
    except Exception as exc:
        # Retrieve still works; only the LLM call failed (bad key, no credits).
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


@app.get("/feed")
def feed(limit: int = 12):
    """A different slice of the corpus each day. No LLM call at request time."""
    points = scroll_all()
    if not points:
        return []
    seed = hashlib.md5(str(date.today()).encode()).hexdigest()
    start = int(seed[:8], 16) % len(points)
    ordered = points[start:] + points[:start]
    return [
        {
            "text": p.payload["text"],
            "source": p.payload["source"],
            "chunk_index": p.payload["chunk_index"],
            "fact": p.payload.get("fact", ""),
        }
        for p in ordered[:limit]
    ]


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
