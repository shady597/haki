"""
images.py — turn a short image query into a real cover photo URL.

Uses Wikipedia's public API (no key needed):
  1. Try the query as a page title (e.g. "William Ruto").
  2. Else search pages and take the best matching page image.
Logos, coats of arms, flags, maps and SVGs are skipped.

Results are cached in memory for a short time only. Nothing is stored in the
database, so images stay as temporary as the headlines.
"""

from __future__ import annotations

import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor, wait

import httpx

logger = logging.getLogger(__name__)

WIKI_API = "https://en.wikipedia.org/w/api.php"
# Wikipedia's robot policy needs a contact URL in the User-Agent.
USER_AGENT = (
    "Mozilla/5.0 (compatible; HakiBot/1.0; "
    "+https://github.com/your-org/haki) Kenya public-info aggregator"
)
TIMEOUT = 8
CACHE_TTL_SECONDS = 24 * 3600
MIN_WIDTH = 320
# Cover photos are shown ~160 px tall, so a 500 px wide thumb is enough
# and is about 5x smaller than the 960 px version.
THUMB_SIZE = 480

# Files that are not useful as a cover photo.
_BAD_FILE = re.compile(
    r"(coat.?of.?arms|emblem|flag|logo|seal|map\b|diagram|chart|icon|banner|symbol|graph|\.svg)",
    re.I,
)

_cache: dict[str, tuple[float, str | None]] = {}


def _clean_url(url: str) -> str:
    return url.split("?", 1)[0]


def _suitable(page: dict) -> str | None:
    """Return a photo URL for a page, or None if its image is not usable."""
    thumb = page.get("thumbnail") or {}
    src = thumb.get("source") or ""
    if not src:
        return None
    if _BAD_FILE.search(src) or _BAD_FILE.search(page.get("title", "")):
        return None
    if thumb.get("width", 0) < MIN_WIDTH:
        return None
    return _clean_url(src)


def _get(client: httpx.Client, params: dict) -> dict:
    try:
        resp = client.get(WIKI_API, params=params)
        if resp.status_code != 200:
            return {}
        return resp.json()
    except Exception as exc:
        logger.debug("Image lookup failed for %s: %s", params.get("titles") or params.get("gsrsearch"), exc)
        return {}


def _lookup(query: str) -> str | None:
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT) as client:
        # 1. Exact page title.
        data = _get(client, {
            "action": "query",
            "format": "json",
            "titles": query,
            "redirects": 1,
            "prop": "pageimages",
            "piprop": "thumbnail",
            "pithumbsize": THUMB_SIZE,
        })
        pages = list(data.get("query", {}).get("pages", {}).values())
        if pages and not pages[0].get("missing"):
            url = _suitable(pages[0])
            if url:
                return url

        # 2. Search, prefer a landscape image.
        data = _get(client, {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrsearch": query,
            "gsrlimit": 5,
            "prop": "pageimages",
            "piprop": "thumbnail",
            "pithumbsize": THUMB_SIZE,
        })
        pages = sorted(
            data.get("query", {}).get("pages", {}).values(),
            key=lambda p: p.get("index", 99),
        )
        portrait: str | None = None
        for page in pages:
            url = _suitable(page)
            if not url:
                continue
            thumb = page["thumbnail"]
            if thumb.get("width", 0) >= thumb.get("height", 0):
                return url
            portrait = portrait or url
        return portrait


def find_image(query: str) -> str | None:
    """Return a cover photo URL for a query, or None if none is available."""
    q = (query or "").strip()
    if not q:
        return None
    now = time.time()
    cached = _cache.get(q)
    if cached and now - cached[0] < CACHE_TTL_SECONDS:
        return cached[1]
    url = _lookup(q)
    _cache[q] = (now, url)
    return url


def find_images(queries: list[str], timeout: float = 6.0) -> list[str | None]:
    """Resolve many queries in parallel. Duplicate queries cost one request.

    Waits at most `timeout` seconds in total. Queries that are not ready get
    None now and are tried again on the next feed refresh.
    """
    unique = list(dict.fromkeys(q.strip() for q in queries if q and q.strip()))
    if not unique:
        return [None] * len(queries)
    results: dict[str, str | None] = {}
    pool = ThreadPoolExecutor(max_workers=8)
    futures = {pool.submit(find_image, q): q for q in unique}
    done, _ = wait(futures, timeout=timeout)
    for future in done:
        try:
            results[futures[future]] = future.result()
        except Exception:
            pass
    pool.shutdown(wait=False, cancel_futures=True)
    return [results.get((q or "").strip()) for q in queries]


# Only these hosts may be fetched by the image proxy.
ALLOWED_HOSTS = {"upload.wikimedia.org", "thumb.wikimedia.org"}
MAX_IMAGE_BYTES = 6 * 1024 * 1024


def fetch_image(url: str) -> tuple[bytes, str]:
    """Download an image from an allowed Wikimedia host.

    Returns (bytes, content_type). Raises ValueError for a bad URL and
    httpx.HTTPError when the download fails.
    """
    from urllib.parse import urlparse

    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError("Image URL not allowed")
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=TIMEOUT, follow_redirects=True) as client:
        resp = client.get(url)
        resp.raise_for_status()
        ctype = resp.headers.get("content-type", "")
        if not ctype.startswith("image/"):
            raise ValueError("Not an image")
        if len(resp.content) > MAX_IMAGE_BYTES:
            raise ValueError("Image too large")
        return resp.content, ctype
