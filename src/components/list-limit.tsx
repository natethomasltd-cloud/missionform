'use client';
import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

// Founder rule (MF-D-34): a list in a card shows at most six items; the rest scroll inside it. Applies to every list
// container on every page (.rows, .list, tables in .table-wrap, the journey's steps, the invite's pathways, and anything
// marked data-limit), so new screens get it without extra work. A hint ("↓ 4 more") shows while there is more below.
const LISTS = 'main .rows, main .list, main .table-wrap, main .jsteps, main .invite-paths, main [data-limit]';
const LIMIT = 6;

function itemsOf(el: HTMLElement): HTMLElement[] {
  const all = el.matches('.table-wrap') ? [...el.querySelectorAll<HTMLElement>('tbody > tr')] : [...el.children] as HTMLElement[];
  return all.filter((c) => c.offsetParent !== null || c.getClientRects().length > 0);
}

function apply(el: HTMLElement) {
  if (el.parentElement?.closest('.is-limited')) return;   // a list inside a limited list scrolls with it
  const items = itemsOf(el);
  if (items.length <= LIMIT) {
    if (el.classList.contains('is-limited')) { el.classList.remove('is-limited'); el.style.maxHeight = ''; el.removeAttribute('tabindex'); el.removeAttribute('aria-label'); delete el.dataset.more; }
    return;
  }
  const box = el.getBoundingClientRect();
  const last = items[LIMIT - 1].getBoundingClientRect();
  // six items plus room for the "↓ N more" band, so the band never covers the sixth
  el.style.maxHeight = `${Math.ceil(last.bottom - box.top + el.scrollTop + 1) + 30}px`;
  el.classList.add('is-limited');
  el.tabIndex = 0;   // scrollable regions must be reachable by keyboard
  el.setAttribute('aria-label', `${items.length} items; scroll for more`);
  more(el, items);
}

function more(el: HTMLElement, items = itemsOf(el)) {
  const bottom = el.getBoundingClientRect().bottom;
  // anything not fully in view above the "more" band counts as more
  const below = items.filter((i) => i.getBoundingClientRect().bottom > bottom - 30 + 1).length;
  if (below) el.dataset.more = `↓ ${below} more`; else delete el.dataset.more;
}

export function ListLimit() {
  const path = usePathname(); const params = useSearchParams();
  useEffect(() => {
    const run = () => document.querySelectorAll<HTMLElement>(LISTS).forEach(apply);
    run();
    const onScroll = (e: Event) => { const t = e.target as HTMLElement; if (t?.classList?.contains('is-limited')) more(t); };
    const onToggle = () => requestAnimationFrame(run);
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('toggle', onToggle, true);
    window.addEventListener('resize', onToggle);
    const mo = new MutationObserver(onToggle);
    const main = document.querySelector('main'); if (main) mo.observe(main, { childList: true, subtree: true });
    return () => { document.removeEventListener('scroll', onScroll, true); document.removeEventListener('toggle', onToggle, true); window.removeEventListener('resize', onToggle); mo.disconnect(); };
  }, [path, params]);
  return null;
}
