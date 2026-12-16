/**
 * Generates PWA icons from logo.jpeg using sharp.
 * Run: node scripts/gen-icons.mjs
 * Outputs to public/icons/
 */
import sharp from "sharp";
import { mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dir = dirname(fileURLToPath(import.meta.url));
const root   = join(__dir, "..");
const outDir = join(root, "public", "icons");
const logoSrc = join(root, "assets", "logo.jpeg");

mkdirSync(outDir, { recursive: true });

// Kenya flag colours for the background circle behind the logo
const GREEN = "#006600";

/**
 * Build a circular icon: green disc background + the logo centred and scaled
 * to 72% of the disc diameter so the shield/spears have breathing room.
 */
async function makeCircularIcon(size) {
  const logoSize = Math.round(size * 0.72);
  const offset   = Math.round((size - logoSize) / 2);

  // Circular mask (white = keep, black = discard)
  const circleMask = Buffer.from(
    `<svg width="${size}" height="${size}">
       <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/>
     </svg>`
  );

  // Green background disc
  const bg = await sharp({
    create: { width: size, height: size, channels: 4,
              background: { r: 0, g: 102, b: 0, alpha: 1 } },
  })
    .png()
    .toBuffer();

  // Logo resized
  const logo = await sharp(logoSrc)
    .resize(logoSize, logoSize, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  // Composite: green bg → logo on top → circle-clip
  return sharp(bg)
    .composite([
      { input: logo,       top: offset,  left: offset  },
      { input: circleMask, blend: "dest-in" },
    ])
    .png()
    .toBuffer();
}

/**
 * Maskable icon: logo centred on a solid green square (safe zone = inner 80%).
 * The logo itself occupies ~60% of the square so it stays within the safe zone
 * on any adaptive icon shape.
 */
async function makeMaskableIcon(size) {
  const logoSize = Math.round(size * 0.60);
  const offset   = Math.round((size - logoSize) / 2);

  const bg = await sharp({
    create: { width: size, height: size, channels: 4,
              background: { r: 0, g: 102, b: 0, alpha: 1 } },
  })
    .png()
    .toBuffer();

  const logo = await sharp(logoSrc)
    .resize(logoSize, logoSize, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  return sharp(bg)
    .composite([{ input: logo, top: offset, left: offset }])
    .png()
    .toBuffer();
}

const SIZES = [72, 96, 128, 144, 152, 192, 384, 512];

for (const size of SIZES) {
  const buf = await makeCircularIcon(size);
  const out = join(outDir, `icon-${size}.png`);
  await sharp(buf).toFile(out);
  console.log(`  ✓ icon-${size}.png`);
}

// Maskable 512
const maskBuf = await makeMaskableIcon(512);
await sharp(maskBuf).toFile(join(outDir, "maskable-512.png"));
console.log("  ✓ maskable-512.png");

// Favicon (32px PNG)
const favBuf = await makeCircularIcon(32);
await sharp(favBuf).toFile(join(root, "public", "favicon.png"));
console.log("  ✓ favicon.png");

console.log("\nAll icons generated from logo.jpeg.");
