/**
 * post-build.mjs
 *
 * Runs after `expo export --platform web`:
 *   1. Copies everything in public/ → dist/
 *   2. Patches dist/index.html to inject PWA head tags
 *      (manifest, theme-color, apple-touch-icon, SW registration inline script)
 *
 * Usage: node scripts/post-build.mjs
 * Called automatically by the "build:web" npm script.
 */

import { cpSync, existsSync, readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dir  = dirname(fileURLToPath(import.meta.url));
const root   = join(__dir, "..");
const dist   = join(root, "dist");
const pub    = join(root, "public");

// ── 1. Copy public/ → dist/ ────────────────────────────────────────────────
if (existsSync(pub)) {
  cpSync(pub, dist, { recursive: true, force: true });
  console.log("✓ Copied public/ → dist/");
}

// ── 2. Patch index.html ────────────────────────────────────────────────────
const indexPath = join(dist, "index.html");
if (!existsSync(indexPath)) {
  console.error("✗ dist/index.html not found — run expo export first");
  process.exit(1);
}

let html = readFileSync(indexPath, "utf-8");

// Don't patch twice
if (html.includes("rel=\"manifest\"")) {
  console.log("✓ index.html already patched — skipping");
  process.exit(0);
}

const PWA_TAGS = `
    <!-- PWA manifest -->
    <link rel="manifest" href="/manifest.json" />

    <!-- Theme colour (Android Chrome tab, iOS status bar) -->
    <meta name="theme-color" content="#006600" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Haki" />

    <!-- Apple touch icon -->
    <link rel="apple-touch-icon" href="/icons/icon-192.png" />
    <link rel="apple-touch-icon" sizes="152x152" href="/icons/icon-152.png" />

    <!-- Favicon -->
    <link rel="icon" type="image/png" href="/favicon.png" />

    <!-- Open Graph / share preview -->
    <meta property="og:title" content="Haki — Kenya Public Documents" />
    <meta property="og:description" content="Live feed, AI Q&A, and full-text access to Kenya's public government documents." />
    <meta property="og:image" content="/icons/icon-512.png" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary" />`;

// Insert before </head>
html = html.replace("</head>", `${PWA_TAGS}\n  </head>`);

// Also update <title> if it's the default
html = html.replace(
  "<title>Kenya Public Documents</title>",
  "<title>Haki — Kenya Public Documents</title>"
);

writeFileSync(indexPath, html, "utf-8");
console.log("✓ Patched dist/index.html with PWA tags");
console.log("\nBuild complete. Deploy the dist/ folder.");
