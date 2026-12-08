'use client';
import { useEffect, useState } from 'react';
import { brand, contrast } from '@/lib/brand';

// Colours for the church (MF-018, MF-D-22): suggested from the uploaded logo, or chosen by hand. The preview shows
// exactly what screens will use: text on the colour picks charcoal or white, and colour-on-page words are
// darkened until they pass WCAG AA. Nothing here is saved until the form is.

// The logo's main colours: count pixels in coarse buckets, skip near-white, near-black and greys, most common first.
function paletteOf(img: HTMLImageElement): string[] {
  const c = document.createElement('canvas'); const n = 64;
  c.width = n; c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true }); if (!ctx) return [];
  ctx.drawImage(img, 0, 0, n, n);
  const data = ctx.getImageData(0, 0, n, n).data;
  const counts = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max > 235 && min > 235) continue;            // near white
    if (max < 30) continue;                            // near black
    if (max - min < 28) continue;                      // grey
    const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
    const e = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    counts.set(key, { n: e.n + 1, r: e.r + r, g: e.g + g, b: e.b + b });
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 5).map((e) => `#${hex(e.r / e.n)}${hex(e.g / e.n)}${hex(e.b / e.n)}`.toUpperCase());
}

export function PalettePicker({ logoUrl, primary, accent }: { logoUrl: string | null; primary: string; accent: string | null }) {
  const [main, setMain] = useState(primary);
  const [second, setSecond] = useState(accent ?? '');
  const [suggested, setSuggested] = useState<string[]>([]);
  useEffect(() => {
    if (!logoUrl) return;
    const img = new Image();
    img.onload = () => setSuggested(paletteOf(img));
    img.src = logoUrl;
  }, [logoUrl]);
  const b = brand(main);
  const ratio = contrast(b.accent, b.onAccent).toFixed(1);
  return (
    <div style={{ display: 'grid', gap: 'var(--mf-space-3)' }}>
      {suggested.length > 0 && (
        <div>
          <p className="small" style={{ fontWeight: 700 }}>Suggested from your logo</p>
          <div className="row" style={{ gap: 8, marginTop: 6 }}>
            {suggested.map((s) => (
              <button key={s} type="button" className="btn sm" onClick={() => setMain(s)} aria-pressed={main === s} aria-label={`Use ${s} as the main colour`} style={{ gap: 8 }}>
                <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: 4, background: s, border: '1px solid var(--mf-line)' }} />{s}
              </button>
            ))}
          </div>
          <p className="tiny muted" style={{ marginTop: 6 }}>Tap one for your main colour. You can fine-tune either colour below.</p>
        </div>
      )}
      <div className="row" style={{ alignItems: 'end' }}>
        <div><label htmlFor="primary">Main colour</label><input id="primary" name="primary" type="color" value={main} onChange={(e) => setMain(e.target.value.toUpperCase())} style={{ width: 64, height: 44 }} /></div>
        <div><label htmlFor="accent">Second colour <span className="muted" style={{ fontWeight: 500 }}>(optional)</span></label>
          <input id="accent" name={second ? 'accent' : undefined} type="color" value={second || '#FFFFFF'} onChange={(e) => setSecond(e.target.value.toUpperCase())} style={{ width: 64, height: 44 }} /></div>
        {suggested.filter((s) => s !== main)[0] && !second && <button type="button" className="btn sm" onClick={() => setSecond(suggested.filter((s) => s !== main)[0])}>Use {suggested.filter((s) => s !== main)[0]} as the second colour</button>}
      </div>
      <div className="card pad" style={{ display: 'grid', gap: 'var(--mf-space-2)', background: 'var(--mf-surface)' }} aria-label="Preview">
        <p className="eyebrow" style={{ color: b.accentText }}>Preview · how screens will look</p>
        <span className="btn" style={{ background: b.accent, borderColor: b.accent, color: b.onAccent, justifySelf: 'start' }}>Continue →</span>
        <div className="jbar" style={{ background: 'var(--mf-line)' }}><i style={{ width: '58%', background: b.accent }} /></div>
        <p className="tiny muted">Text on your colour uses {b.onAccent === '#17191C' ? 'charcoal' : 'white'} ({ratio}:1). Words in your colour use {b.accentText}{b.accentText !== b.accent ? ', adjusted so they’re readable' : ''}. Every screen passes the accessibility contrast check whatever you choose.</p>
      </div>
    </div>
  );
}
