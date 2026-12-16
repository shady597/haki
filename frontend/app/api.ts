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
};

export type DocInfo = {
  source: string;
  chunks: number;
};

export type Chunk = {
  chunk_index: number;
  text: string;
};

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) {
    let detail = `API error: ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      // non-JSON error body; keep the status message
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function askQuestion(question: string): Promise<AskResponse> {
  const res = await fetch(`${API_URL}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  });
  if (!res.ok) {
    let detail = `API error: ${res.status}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      // non-JSON error body; keep the status message
    }
    throw new Error(detail);
  }
  return res.json() as Promise<AskResponse>;
}

export function fetchFeed(limit = 12): Promise<FeedItem[]> {
  return getJson<FeedItem[]>(`/feed?limit=${limit}`);
}

export function listDocuments(): Promise<DocInfo[]> {
  return getJson<DocInfo[]>("/docs");
}

export function fetchDocChunks(source: string): Promise<Chunk[]> {
  return getJson<Chunk[]>(`/docs/${encodeURIComponent(source)}/chunks`);
}
