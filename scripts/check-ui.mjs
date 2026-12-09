#!/usr/bin/env node
// MF-DES-001 guard. Fails when screens drift from the shared design layer:
//   1. raw colours (#hex) in components and pages (use --mf-* tokens; a few files are allowed, listed below)
//   2. more inline style={{ }} than the recorded ceiling (use src/app/ui.css classes; the ceiling only goes down)
//   3. the prototype's old colour names (var(--good), var(--line)...) in components and pages
// When you remove inline styles, lower the ceiling in scripts/ui-baseline.json in the same pull request.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const baseline = JSON.parse(readFileSync(join(root, 'scripts/ui-baseline.json'), 'utf8'));
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx')) files.push(p); } };
walk(join(root, 'src'));

const problems = []; let inline = 0;
for (const f of files) {
  const rel = f.slice(root.length);
  const s = readFileSync(f, 'utf8');
  inline += (s.match(/style=\{\{/g) ?? []).length;
  if (!baseline.hexAllowed.includes(rel)) {
    for (const m of s.matchAll(/['"`(:\s](#[0-9a-fA-F]{3,8})\b/g)) {
      if (/href=|#[a-z-]+$/.test(s.slice(Math.max(0, m.index - 10), m.index + m[0].length))) continue;
      if (/^#[0-9a-fA-F]+$/.test(m[1]) && !/[a-fA-F]/.test(m[1].slice(1)) && m[1].length < 4) continue;
      problems.push(`${rel}: raw colour ${m[1]} (use a --mf-* token)`);
    }
  }
  for (const m of s.matchAll(/var\(--(good|good-bg|warn|warn-bg|bad|bad-bg|line|line2|card|teal|teal-bg|teal-ink|bg|sunk|gold)\)/g)) {
    problems.push(`${rel}: old prototype colour var(--${m[1]}) (use the --mf-* name)`);
  }
}
if (inline > baseline.inlineStyles) problems.push(`inline styles: ${inline}, ceiling ${baseline.inlineStyles}. Use classes from src/app/ui.css.`);
if (problems.length) { console.error('MF-DES-001 check failed:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log(`MF-DES-001 check passed: ${inline} inline styles (ceiling ${baseline.inlineStyles}), no raw colours, no old colour names.`);
if (inline < baseline.inlineStyles) console.log(`  Lower the ceiling in scripts/ui-baseline.json to ${inline}.`);
