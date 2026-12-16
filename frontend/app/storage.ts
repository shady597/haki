/**
 * storage.ts — thin wrapper around localStorage (web) / in-memory (native).
 * Keeps bookmarks, followed topics, seen item hashes, and push sub status.
 * All values are JSON-serialised strings.
 */

import { Platform } from "react-native";

// In-memory fallback for native (until AsyncStorage is wired in)
const mem: Record<string, string> = {};

function raw(): Storage | null {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return window.localStorage;
  }
  return null;
}

export function storageGet(key: string): string | null {
  return raw()?.getItem(key) ?? mem[key] ?? null;
}

export function storageSet(key: string, value: string): void {
  const s = raw();
  if (s) s.setItem(key, value);
  else mem[key] = value;
}

export function storageRemove(key: string): void {
  const s = raw();
  if (s) s.removeItem(key);
  else delete mem[key];
}

// ── Bookmarks ────────────────────────────────────────────────────────────────

const BOOKMARKS_KEY = "haki:bookmarks";

export type Bookmark = {
  id: string;        // hash of source+text
  fact: string;
  text: string;
  source: string;
  url?: string;
  savedAt: number;
};

export function getBookmarks(): Bookmark[] {
  try {
    return JSON.parse(storageGet(BOOKMARKS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function saveBookmark(b: Bookmark): void {
  const existing = getBookmarks().filter((x) => x.id !== b.id);
  storageSet(BOOKMARKS_KEY, JSON.stringify([b, ...existing]));
}

export function removeBookmark(id: string): void {
  const updated = getBookmarks().filter((x) => x.id !== id);
  storageSet(BOOKMARKS_KEY, JSON.stringify(updated));
}

export function isBookmarked(id: string): boolean {
  return getBookmarks().some((x) => x.id === id);
}

// ── Followed Topics ───────────────────────────────────────────────────────────

const TOPICS_KEY = "haki:topics";

export const ALL_TOPICS = [
  { id: "taxes",       label: "Taxes & KRA",         emoji: "🧾" },
  { id: "cost",        label: "Cost of Living",       emoji: "🛒" },
  { id: "politics",    label: "Political Figures",    emoji: "🏛️" },
  { id: "health",      label: "Health & SHIF",        emoji: "🏥" },
  { id: "education",   label: "Education",            emoji: "📚" },
  { id: "land",        label: "Land & Housing",       emoji: "🏘️" },
  { id: "jobs",        label: "Jobs & Economy",       emoji: "💼" },
  { id: "security",    label: "Security",             emoji: "🛡️" },
  { id: "environment", label: "Environment",          emoji: "🌿" },
  { id: "elections",   label: "Elections & IEBC",     emoji: "🗳️" },
  { id: "judiciary",   label: "Courts & Justice",     emoji: "⚖️" },
  { id: "parliament",  label: "Parliament",           emoji: "📜" },
] as const;

export type TopicId = typeof ALL_TOPICS[number]["id"];

export function getFollowedTopics(): TopicId[] {
  try {
    const stored = JSON.parse(storageGet(TOPICS_KEY) ?? "null");
    if (Array.isArray(stored)) return stored;
  } catch {}
  // Default: follow all topics
  return ALL_TOPICS.map((t) => t.id);
}

export function setFollowedTopics(topics: TopicId[]): void {
  storageSet(TOPICS_KEY, JSON.stringify(topics));
}

// ── Seen items (for unread count) ────────────────────────────────────────────

const SEEN_KEY = "haki:seen";

export function getSeenIds(): Set<string> {
  try {
    return new Set(JSON.parse(storageGet(SEEN_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}

export function markSeen(ids: string[]): void {
  const existing = getSeenIds();
  ids.forEach((id) => existing.add(id));
  // Keep at most 500 entries to avoid bloating storage
  const trimmed = Array.from(existing).slice(-500);
  storageSet(SEEN_KEY, JSON.stringify(trimmed));
}

// ── Push subscription status ─────────────────────────────────────────────────

const PUSH_KEY = "haki:push_subscribed";

export function getPushSubscribed(): boolean {
  return storageGet(PUSH_KEY) === "1";
}

export function setPushSubscribed(v: boolean): void {
  storageSet(PUSH_KEY, v ? "1" : "0");
}
