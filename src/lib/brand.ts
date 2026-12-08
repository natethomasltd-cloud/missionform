// Church colours, made safe to use (MF-D-22). MissionForm keeps the frame; a church's colour takes every place
// MissionForm orange would have. Whatever a church picks, the values that reach the page pass WCAG AA:
// text on the accent picks charcoal or white (one of the two always reaches 4.5:1), and accent-coloured words
// are darkened (or, in dark mode, lightened) until they read against the page.
import type { CSSProperties } from 'react';

export const MISSIONFORM_ORANGE = '#FF5C28';
const CHARCOAL = '#17191C', WHITE = '#FFFFFF';
const PAGE_LIGHT = '#F5F4F0', PAGE_DARK = '#17191C';   // --mf-surface, light and dark

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export const luminance = (h: string) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// Charcoal or white, whichever reads better on the colour.
export const onColour = (bg: string) => (contrast(bg, CHARCOAL) >= contrast(bg, WHITE) ? CHARCOAL : WHITE);

// Mix the colour toward black (or white) in small steps until it reaches the ratio against the page.
export function readableOn(colour: string, page: string, ratio = 4.5): string {
  const target = luminance(page) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  const rgb = hex(colour);
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = toHex(rgb.map((v, i) => v + (target[i] - v) * t));
    if (contrast(c, page) >= ratio) return c;
  }
  return toHex(target);
}

export type Brand = { accent: string; onAccent: string; accentText: string; accentTextDark: string; isChurch: boolean };

// A church's brand, or MissionForm's own when no church is in view.
export function brand(accent?: string | null): Brand {
  const a = accent && /^#[0-9a-fA-F]{6}$/.test(accent) ? accent.toUpperCase() : MISSIONFORM_ORANGE;
  return { accent: a, onAccent: onColour(a), accentText: readableOn(a, PAGE_LIGHT), accentTextDark: readableOn(a, PAGE_DARK), isChurch: a !== MISSIONFORM_ORANGE || !!accent };
}

export function brandStyle(b: Brand): CSSProperties {
  return {
    '--mf-accent': b.accent,
    '--mf-on-accent': b.onAccent,
    '--mf-accent-text': `light-dark(${b.accentText}, ${b.accentTextDark})`,
  } as CSSProperties;
}
