import argparse
import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from dotenv import load_dotenv
from llama_index.core import Document
from llama_index.core.node_parser import SentenceSplitter
from qdrant_client import QdrantClient
from qdrant_client.models import (
    Distance,
    FieldCondition,
    Filter,
    MatchValue,
    PayloadSchemaType,
    PointStruct,
    VectorParams,
)

import embeddings
import llm as chat

ROOT = Path(__file__).parent.parent
load_dotenv(ROOT / ".env")

DOCS_DIR = ROOT / "docs"
COLLECTION = "documents"
EMBED_BATCH = 32
UPSERT_BATCH = 64
FACT_WORKERS = int(os.getenv("FACT_WORKERS", "8"))
GENERATE_FACTS = os.getenv("GENERATE_FACTS", "1") != "0"

client = (
    QdrantClient(
        url=os.getenv("QDRANT_URL"),
        api_key=os.getenv("QDRANT_API_KEY"),
        timeout=120,
    )
    if os.getenv("QDRANT_URL")
    else QdrantClient(path="./qdrant_local")
)

llm = chat.sync_client()
splitter = SentenceSplitter(chunk_size=512, chunk_overlap=50)


def ensure_collection():
    """Create the collection, or recreate an empty one left by another model."""
    dim = embeddings.dimension()
    if not client.collection_exists(COLLECTION):
        client.create_collection(
            COLLECTION,
            VectorParams(size=dim, distance=Distance.COSINE),
        )
    else:
        size = client.get_collection(COLLECTION).config.params.vectors.size
        if size != dim:
            if client.count(COLLECTION).count:
                raise RuntimeError(
                    f"Collection {COLLECTION!r} holds {size}-dim vectors but the "
                    f"configured model produces {dim}. Delete it or change "
                    "EMBEDDING_PROVIDER/EMBEDDING_MODEL."
                )
            client.delete_collection(COLLECTION)
            client.create_collection(
                COLLECTION,
                VectorParams(size=dim, distance=Distance.COSINE),
            )

    # Qdrant Cloud rejects filtered scrolls on unindexed payload keys.
    try:
        client.create_payload_index(COLLECTION, "source", PayloadSchemaType.KEYWORD)
    except Exception:
        pass  # already indexed


def embed(texts: list[str]) -> list[list[float]]:
    return embeddings.embed_texts(texts)


def generate_fact(text: str) -> str:
    """One-sentence surprising fact, generated once at ingest (never at query time)."""
    resp = llm.chat.completions.create(
        model=chat.MODEL,
        max_tokens=40,
        messages=[
            {
                "role": "system",
                "content": "Write one surprising, specific fact from this text. Max 20 words. No preamble.",
            },
            {"role": "user", "content": text},
        ],
    )
    return (resp.choices[0].message.content or "").strip()


def ingest_file(md_path: Path) -> int:
    ensure_collection()
    document = Document(
        text=md_path.read_text(encoding="utf-8"),
        metadata={"source": md_path.name},
    )
    nodes = splitter.get_nodes_from_documents([document])
    texts = [node.text for node in nodes if node.text.strip()]

    vectors: list[list[float]] = []
    for start in range(0, len(texts), EMBED_BATCH):
        vectors.extend(embed(texts[start : start + EMBED_BATCH]))

    facts: list[str] = [""] * len(texts)
    if GENERATE_FACTS and texts:
        try:
            with ThreadPoolExecutor(max_workers=FACT_WORKERS) as pool:
                facts = list(pool.map(generate_fact, texts))
        except Exception as exc:
            # Facts are a feed nicety; never let them block ingestion.
            print(f"fact generation skipped ({type(exc).__name__}): {exc}", flush=True)
            facts = [""] * len(texts)

    points = []
    for i, (text, vec) in enumerate(zip(texts, vectors)):
        payload = {
            "text": text,
            "source": md_path.name,
            "chunk_index": i,
        }
        if facts[i]:
            payload["fact"] = facts[i]
        points.append(
            PointStruct(
                # Qdrant Cloud only accepts UUIDs or unsigned ints as ids.
                id=str(uuid.uuid5(uuid.NAMESPACE_URL, f"{md_path.stem}_{i}")),
                vector=vec,
                payload=payload,
            )
        )

    # Chunk boundaries shift when a document is re-converted, so this source's
    # previous points are replaced rather than left as orphans.
    client.delete(
        COLLECTION,
        points_selector=Filter(
            must=[
                FieldCondition(
                    key="source", match=MatchValue(value=md_path.name)
                )
            ]
        ),
    )

    for start in range(0, len(points), UPSERT_BATCH):
        batch = points[start : start + UPSERT_BATCH]
        for attempt in range(3):
            try:
                client.upsert(COLLECTION, batch)
                break
            except Exception as exc:
                if attempt == 2:
                    raise
                wait = 2 * (attempt + 1)
                print(
                    f"upsert {start}-{start + len(batch)} failed ({exc}); "
                    f"retrying in {wait}s",
                    flush=True,
                )
                time.sleep(wait)
    return len(points)


def ingest_all(only: str | None = None) -> int:
    """Ingest every pruned doc, or just the ones whose filename contains `only`."""
    files = [
        f
        for f in sorted(DOCS_DIR.glob("*.md"))
        if f.name != "SOURCES.md" and (not only or only in f.stem)
    ]
    if not files:
        raise FileNotFoundError(f"No docs matched {only!r} in {DOCS_DIR}")

    count = 0
    for f in files:
        n = ingest_file(f)
        print(f"{f.name}: {n} chunks", flush=True)
        count += n
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ingest docs/*.md into Qdrant")
    parser.add_argument("--only", help="filename substring, e.g. constitution")
    args = parser.parse_args()
    total = ingest_all(only=args.only)
    print(f"ingested {total} chunks", flush=True)
