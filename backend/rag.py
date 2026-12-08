import os
from pathlib import Path

from dotenv import load_dotenv
from qdrant_client import QdrantClient

import embeddings
import llm as chat

load_dotenv(Path(__file__).parent.parent / ".env")

COLLECTION = "documents"
CHAT_MODEL = chat.MODEL

llm = chat.async_client()

client = (
    QdrantClient(
        url=os.getenv("QDRANT_URL"),
        api_key=os.getenv("QDRANT_API_KEY"),
        timeout=120,
    )
    if os.getenv("QDRANT_URL")
    else QdrantClient(path="./qdrant_local")
)


async def embed_query(text: str) -> list[float]:
    return embeddings.embed_query(text)


async def search_qdrant(vec: list[float], top_k: int = 5):
    return client.query_points(
        COLLECTION,
        query=vec,
        limit=top_k,
        with_payload=True,
    ).points


async def generate_answer(question: str, context: str) -> str:
    resp = await llm.chat.completions.create(
        model=CHAT_MODEL,
        messages=[
            {
                "role": "system",
                "content": (
                    "Answer the question using ONLY the provided context. "
                    "Cite the source document. If the answer isn't in the "
                    "context, say so."
                ),
            },
            {
                "role": "user",
                "content": f"Context:\n{context}\n\nQuestion: {question}",
            },
        ],
    )
    return resp.choices[0].message.content
