"""Chat LLM client, shared by /ask and one-time feed facts.

OpenRouter is used when OPENROUTER_API_KEY is set, otherwise OpenAI.
Both speak the OpenAI API, so only the base URL and model head change.
"""

import os
from pathlib import Path

from dotenv import load_dotenv
from openai import AsyncOpenAI, OpenAI

load_dotenv(Path(__file__).parent.parent / ".env")

OPENROUTER_URL = "https://openrouter.ai/api/v1"
DEFAULT_OPENROUTER_MODEL = "openai/gpt-4o-mini"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"


def provider() -> str:
    explicit = os.getenv("LLM_PROVIDER", "").strip().lower()
    if explicit:
        return explicit
    return "openrouter" if os.getenv("OPENROUTER_API_KEY") else "openai"


PROVIDER = provider()
MODEL = os.getenv("CHAT_MODEL") or (
    DEFAULT_OPENROUTER_MODEL if PROVIDER == "openrouter" else DEFAULT_OPENAI_MODEL
)


def _kwargs() -> dict:
    if PROVIDER == "openrouter":
        return {
            "api_key": os.getenv("OPENROUTER_API_KEY"),
            "base_url": os.getenv("OPENROUTER_BASE_URL", OPENROUTER_URL),
            # OpenRouter uses these for app attribution on its dashboard.
            "default_headers": {"X-Title": "Kenya Public Documents RAG"},
        }
    return {"api_key": os.getenv("OPENAI_API_KEY")}


def sync_client() -> OpenAI:
    return OpenAI(**_kwargs())


def async_client() -> AsyncOpenAI:
    return AsyncOpenAI(**_kwargs())
