export type Theme = "light" | "dark";

// Kenya flag palette
export const KENYA = {
  black:  "#1a1a1a",
  red:    "#be0027",    // flag red
  green:  "#006600",   // flag green
  white:  "#f5f5f0",
  // soft tints for blobs
  redSoft:   "rgba(190, 0, 39,  0.18)",
  greenSoft: "rgba(0,  102, 0,  0.18)",
  blackSoft: "rgba(26,  26, 26, 0.18)",
  redDark:   "rgba(190, 0, 39,  0.30)",
  greenDark: "rgba(0,  102, 0,  0.30)",
};

export interface Colors {
  // backgrounds
  bg: string;
  bgGradientStart: string;
  bgGradientEnd: string;
  // glass card
  glassBg: string;
  glassBorder: string;
  glassShadow: string;
  // tab bar glass
  tabGlassBg: string;
  tabGlassBorder: string;
  // text
  text: string;
  textMuted: string;
  textFaint: string;
  // interactive
  accent: string;
  accentSoft: string;
  error: string;
  // legacy compat (screens still reference these)
  surface: string;
  border: string;
  tabActiveBg: string;
}

export const LIGHT: Colors = {
  bg:                 "#f0f2f0",
  bgGradientStart:    "#e8ede8",
  bgGradientEnd:      "#f5f0f0",
  glassBg:            "rgba(255, 255, 255, 0.52)",
  glassBorder:        "rgba(255, 255, 255, 0.70)",
  glassShadow:        "rgba(0,   0,   0,   0.08)",
  tabGlassBg:         "rgba(255, 255, 255, 0.60)",
  tabGlassBorder:     "rgba(255, 255, 255, 0.80)",
  text:               "#111111",
  textMuted:          "#444444",
  textFaint:          "#888888",
  accent:             "#006600",
  accentSoft:         "rgba(0, 102, 0, 0.12)",
  error:              "#be0027",
  // compat
  surface:            "rgba(255,255,255,0.52)",
  border:             "rgba(255,255,255,0.70)",
  tabActiveBg:        "transparent",
};

export const DARK: Colors = {
  bg:                 "#0a0f0a",
  bgGradientStart:    "#0a0f0a",
  bgGradientEnd:      "#120808",
  glassBg:            "rgba(255, 255, 255, 0.07)",
  glassBorder:        "rgba(255, 255, 255, 0.13)",
  glassShadow:        "rgba(0,   0,   0,   0.40)",
  tabGlassBg:         "rgba(0,   0,   0,   0.45)",
  tabGlassBorder:     "rgba(255, 255, 255, 0.10)",
  text:               "#f0f0f0",
  textMuted:          "#aaaaaa",
  textFaint:          "#555555",
  accent:             "#4daf4d",
  accentSoft:         "rgba(77, 175, 77, 0.15)",
  error:              "#f28b82",
  // compat
  surface:            "rgba(255,255,255,0.07)",
  border:             "rgba(255,255,255,0.13)",
  tabActiveBg:        "transparent",
};

export function colors(theme: Theme): Colors {
  return theme === "dark" ? DARK : LIGHT;
}
