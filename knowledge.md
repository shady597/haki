# Project knowledge

## What this is
A RAG app that answers natural-language questions about Kenyan public documents
with grounded answers and source citations. React Native (Expo) frontend for web
+ iOS/Android, FastAPI backend, Qdrant for vectors, local embeddings + OpenRouter
(OpenAI-compatible) chat.
`PROJECTBRIEF.txt` holds the original reference spec; the code is now scaffolded
from it and retargeted to the Kenyan corpus.

**Status:** running against Qdrant Cloud with all 8 documents ingested (969
chunks) and facts enabled. `/ask`, `/feed`, `/docs` and `/docs/{source}/chunks`
verified end-to-end; `npx expo export --platform web` produces `dist/`. The web
UI has not been viewed in a browser yet.

## Stack
| Layer | Choice |
|-------|--------|
| Frontend | React Native / Expo (`npx expo start --web`, `npx expo export --platform web`) |
| Backend | FastAPI + uvicorn on Python 3.11+ |
| Vector DB | Qdrant: embedded `path=./qdrant_local` locally, Cloud URL/key on Render |
| Embeddings | local `fastembed` `BAAI/bge-small-en-v1.5` (384-dim); `EMBEDDING_PROVIDER=openai` for `text-embedding-3-small` |
| LLM | OpenRouter `openai/gpt-4o-mini` when `OPENROUTER_API_KEY` is set, else OpenAI `gpt-4o-mini` |
| Chunking | `llama_index` SentenceSplitter, 512 tokens / 50 overlap |
| Deploy | Render (`render.yaml`), backend web service + static frontend |

## Commands
```bash
# Backend (Terminal 1)
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000

# Frontend (Terminal 2)
cd frontend
npm install
npm run typecheck
npx expo start --web

# Regenerate pruned Markdown from the PDFs in pdfs/ (after adding/removing docs)
cd backend && python pdf_to_md.py

# Ingest the Markdown corpus (all, or one document)
cd backend && .venv/Scripts/python.exe ingest.py --only constitution
curl -X POST "http://localhost:8000/ingest?only=constitution"
```

The first local embedding run downloads the ~130 MB ONNX model to the
`fastembed` cache. `/swagger` is the interactive API docs; `/docs` is the
documents API.

`pdf_to_md.py` needs `pdftotext` (poppler) or `pypdf`; it strips tables of
contents, list-of-tables/figure/abbreviation pages, running headers/footers, page
numbers, address/copyright boilerplate, dot leaders and line-wrap artefacts. A
page with many `Chapter N`/`Table N` tokens and no prose counts as a TOC, and
front matter before the first real paragraph is dropped once a TOC is found.

## API surface
- `POST /ask` `{question}` → `{answer, sources: string[]}` (synchronous, ~2–10s)
- `POST /ingest?only=<substr>` → `{chunks_ingested}` (manual one-off; omit `only` for all docs)
- `GET /feed?limit=12` → `[{text, source, chunk_index, fact}]`; rotates daily by
  date hash, no LLM call. Facts were generated once at ingest.
- `GET /docs` → `[{source, chunks}]` (falls back to on-disk `*.md` when empty)
  — Swagger UI lives at `/swagger` so this path stays free for the API
- `GET /docs/{source}/chunks` → `[{chunk_index, text}]` in reading order
- `GET /healthz` → `{status: "ok"}` (used as Render health check)

## Key files & data flow
- `backend/embeddings.py` — shared embedder for ingest and query; local
  fastembed by default, OpenAI optional. `dimension()` probes the model.
- `backend/llm.py` — shared chat client: OpenRouter (base URL + `X-Title`
  header) when `OPENROUTER_API_KEY` is set, else OpenAI; `CHAT_MODEL` overrides.
- `backend/rag.py` — **query path**: embed question → Qdrant search (`top_k=5`,
  collection `documents`) → join hit payload `text` → chat completion with a
  system prompt that restricts answers to the context. LLM failures return 503
  with the provider's message (retrieval still works).
- `backend/ingest.py` — **write path**: Markdown file → `Document` →
  `SentenceSplitter` → batched embeddings → delete that source's old points →
  `PointStruct` upsert (64-point batches, retries) with payload
  `{text, source, chunk_index, fact}` and stable UUIDv5 point ids (Cloud rejects
  string ids). Re-running a doc is safe: its chunks are replaced, not orphaned.
  `GENERATE_FACTS=0` skips facts; fact failures never abort an ingest.
- `backend/main.py` — FastAPI app, CORS from `CORS_ORIGINS` (comma-separated),
  routes above.
- `frontend/app/api.ts` — fetch wrapper; `EXPO_PUBLIC_API_URL` (default
  `http://localhost:8000`).
- `frontend/App.tsx` — three tabs, **Feed is the default**; opening a document
  swaps in `DocReader`; `Home.tsx` asks questions; `Docs.tsx` lists sources with
  chunk counts; `Feed.tsx` shows daily passages with fact cards.
- `backend/pdf_to_md.py` — corpus converter, `pdfs/*.pdf` → `docs/*.md`.
- `pdfs/` — original PDFs (source of truth for the corpus, not ingested).
- `docs/*.md` — ingestion corpus (8 documents: Constitution incl. the Bill of
  Rights, Vision 2030 blueprint + popular version, MTP IV/BETA, Kenya Health
  Policy, both NDCs, UDHR). Kept to documents with multi-year relevance; the
  annual Economic Survey and Budget Statement were removed for that reason.
  `docs/SOURCES.md` has URLs, page counts and licensing. `SOURCES.md` itself is
  skipped by ingestion. `QDRANT_URL` present ⇒ Cloud, absent ⇒ embedded local
  (`./qdrant_local`).

## Conventions & gotchas
- **No Docker anywhere** (local or prod). No Dockerfile is shipped; run uvicorn
  directly and deploy via `render.yaml`.
- **No Inngest.** The query path is one synchronous request. Revisit only for
  durable batch ingestion (50+ docs, per-doc retries), scheduled re-embedding on
  model change, or fan-out notifications; the architecture then is `POST /ingest`
  → Inngest event → stepped functions, leaving `/ask` and the frontend unchanged.
- Same Qdrant code for both modes; branch on `os.getenv("QDRANT_URL")` presence,
  never hardcode a mode.
- Embedding dim follows the model (384 local / 1536 OpenAI). `ensure_collection()`
  recreates an *empty* mismatched collection and refuses if it holds points.
- Qdrant Cloud needs a payload index before filtered scrolls; `ensure_collection()`
  creates the `source` keyword index. Payload indexes are required only in Cloud
  mode — the embedded/local client accepts unindexed filters.
- Qdrant client timeouts are set to 120 s: a cold Cloud scroll of the whole
  collection can exceed the 5 s default and silently produce empty feeds.
- Frontend deploy is static `dist/` from `npx expo export --platform web`; after
  the first Render deploy, set `EXPO_PUBLIC_API_URL` to the real backend URL and
  rebuild.
- `app.json` uses `web.output: "single"` (SPA). Static/SSR output fails because it
  routes through `@expo/router-server`, which needs `expo-router` — not used here
  (the app is a plain `App.tsx` with an in-file tab switcher).
- Env vars: `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `CHAT_MODEL`,
  `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `QDRANT_URL`, `QDRANT_API_KEY`,
  `CORS_ORIGINS`, `GENERATE_FACTS`, `FACT_WORKERS`, `EXPO_PUBLIC_API_URL`.
  Never commit `.env`.
- The corpus is non-commercial: Constitution CC BY-NC-SA, government documents
  © GoK/ministries. See `docs/SOURCES.md` before monetising.
- Gitignored: `.venv/`, `__pycache__/`, `qdrant_local/`, `node_modules/`,
  `dist/`, `.env`, `.expo/`.
- `kenyalaw.org` (authoritative source) is behind an AWS WAF challenge and returns
  an empty `202` to `curl`; use the Parliament mirror recorded in `docs/SOURCES.md`.
- The Constitution copy is CC BY-NC-SA 4.0 (attribution required); Vision 2030 is
  © Government of Kenya, all rights reserved — keep usage non-commercial.
