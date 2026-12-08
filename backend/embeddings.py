"""Embeddings for ingest and query, shared so both use identical vectors.

Default is a local ONNX model (fastembed, no PyTorch, no API cost):
BAAI/bge-small-en-v1.5 at 384 dimensions. Set EMBEDDING_PROVIDER=openai to
use text-embedding-3-small instead (requires credits on OPENAI_API_KEY).
"""

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent / ".env")

PROVIDER = os.getenv("EMBEDDING_PROVIDER", "local").lower()
LOCAL_MODEL = os.getenv("EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
OPENAI_MODEL = "text-embedding-3-small"


@lru_cache
def _local_model():
    from fastembed import TextEmbedding

    return TextEmbedding(model_name=LOCAL_MODEL)


@lru_cache
def dimension() -> int:
    """Vector size of the configured provider, probed once."""
    if PROVIDER == "openai":
        return 1536
    return len(next(iter(_local_model().embed(["dimension probe"]))))


@lru_cache
def _openai_client():
    from openai import OpenAI

    return OpenAI(api_key=os.getenv("OPENAI_API_KEY"))


def embed_texts(texts: list[str]) -> list[list[float]]:
    if PROVIDER == "openai":
        resp = _openai_client().embeddings.create(model=OPENAI_MODEL, input=texts)
        return [d.embedding for d in resp.data]
    return [v.tolist() for v in _local_model().embed(texts)]


def embed_query(text: str) -> list[float]:
    return embed_texts([text])[0]
