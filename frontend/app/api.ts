export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000";

const TITLES: Record<string, string> = {
  "constitution_of_kenya_2010.md": "The Constitution of Kenya, 2010",
  "vision_2030_blueprint.md": "Kenya Vision 2030 — Blueprint (2007)",
  "vision_2030_popular_version.md": "Kenya Vision 2030 — Popular Version",
  "mtp_iv_2023_2027.md": "Fourth Medium Term Plan 2023–2027 (BETA)",
  "kenya_health_policy_2014_2030.md": "Kenya Health Policy 2014–2030",
  "ndc_2020_2030.md": "Kenya's Updated NDC 2020–2030",
  "ndc_2031_2035.md": "Kenya's Second NDC 2031–2035",
  "universal_declaration_human_rights.md": "Universal Declaration of Human Rights",
};

export function prettyName(source: string): string {
  return (
    TITLES[source] ??
    source
      .replace(/\.md$/, "")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

/** Estimate reading time in minutes (avg 200 wpm). */
export function readingTime(text: string): number {
  return Math.max(1, Math.round(text.split(/\s+/).length / 200));
}

/** Deterministic item ID from source + text. */
export function itemId(source: string, text: string): string {
  let h = 0;
  const s = source + text;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}

export type AskResponse = {
  answer: string;
  sources: string[];
};

export type FeedItem = {
  text: string;
  source: string;
  url?: string;
  chunk_index: number;
  fact: string;
  is_scraped?: boolean;
  topics?: string[];       // assigned by backend
  image_query?: string;    // search term for header image
  image_url?: string;      // temporary cover photo resolved per feed load
};

export type DocInfo = {
  source: string;
  chunks: number;
};

export type Chunk = {
  chunk_index: number;
  text: string;
};

export type ExplainResponse = {
  explanation: string;
};

export type WeeklyDigest = {
  summary: string;
  generated_at: number;
  item_count: number;
};

export type PushSubscribeResponse = {
  status: string;
};

// ── HTTP helpers ─────────────────────────────────────────────────────────────

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) {
    let detail = `API error: ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {}
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = `API error: ${res.status}`;
    try {
      const b = await res.json();
      if (b?.detail) detail = String(b.detail);
    } catch {}
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

// ── Endpoints ─────────────────────────────────────────────────────────────────

export function fetchFeed(limit = 20): Promise<FeedItem[]> {
  return getJson<FeedItem[]>(`/feed?limit=${limit}`);
}

export function askQuestion(question: string): Promise<AskResponse> {
  return postJson<AskResponse>("/ask", { question });
}

export type AskStreamEvent =
  | { type: "sources"; sources: string[] }
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

/**
 * Ask a question and show the answer as it is written.
 * Reads the Server-Sent Events from POST /ask/stream with XHR, which works
 * on web and on React Native. Resolves when the stream ends.
 */
export function askQuestionStream(
  question: string,
  onEvent: (ev: AskStreamEvent) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}/ask/stream`);
    xhr.setRequestHeader("Content-Type", "application/json");

    let seen = 0;
    let buffer = "";

    const pump = () => {
      buffer += xhr.responseText.slice(seen);
      seen = xhr.responseText.length;
      let cut = buffer.indexOf("\n\n");
      while (cut !== -1) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data:")) continue;
          try {
            onEvent(JSON.parse(line.slice(5).trim()) as AskStreamEvent);
          } catch {}
        }
        cut = buffer.indexOf("\n\n");
      }
    };

    xhr.onprogress = pump;
    xhr.onload = () => {
      pump();
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`API error: ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(JSON.stringify({ question }));
  });
}

export function explainItem(text: string, fact: string): Promise<ExplainResponse> {
  return postJson<ExplainResponse>("/feed/explain", { text, fact });
}

export function fetchWeeklyDigest(): Promise<WeeklyDigest> {
  return getJson<WeeklyDigest>("/feed/weekly-digest");
}

/** Backend proxy URL for a cover photo. Nothing is stored; it loads with the feed. */
export function feedImageUrl(url: string): string {
  return `${API_URL}/feed/image?url=${encodeURIComponent(url)}`;
}

export function listDocuments(): Promise<DocInfo[]> {
  return getJson<DocInfo[]>("/docs");
}

export function fetchDocChunks(source: string): Promise<Chunk[]> {
  return getJson<Chunk[]>(`/docs/${encodeURIComponent(source)}/chunks`);
}

export function subscribePush(subscription: PushSubscriptionJSON): Promise<PushSubscribeResponse> {
  return postJson<PushSubscribeResponse>("/push/subscribe", subscription);
}

