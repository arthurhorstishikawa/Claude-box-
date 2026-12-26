type Kid = Node | string | number | null | undefined | false;
/** h('button.primary', { onclick }, 'Text') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: `${K}${'' | `.${string}`}`, props?: Record<string, unknown> | null, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t) as HTMLElementTagNameMap[K]; if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener); else if (k === 'style') e.style.cssText = v as string; else if (k in e && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v; else if (v !== false && v != null) e.setAttribute(k, String(v)); }
  for (const k of kids.flat()) if (k || k === 0) e.append(typeof k === 'object' ? k : String(k)); return e;
}
const I: Record<string, string> = {
  add: '<path d="M12 5v14M5 12h14"/>', climate: '<path d="M10 14.2V5.5a2 2 0 0 1 4 0v8.7a4 4 0 1 1-4 0z"/><path d="M12 9v8"/>', journal: '<path d="M4 19V5M4 19h16"/><path d="M7.5 14.5l3.2-4 3 2.4L19 6.5"/>', shelf: '<path d="M8 4h8M9 4v2.4C7 7.4 6 9 6 11v7a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-7c0-2-1-3.600-3-4.600V4"/><path d="M6 14.500h12"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>', photo: '<path d="M4 8h3.500l1.500-2.500h6L16.500 8H20v11H4z"/><circle cx="12" cy="13" r="3.500"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', pause: '<path d="M9 6v12M15 6v12"/>', play: '<path d="M8 5.500l11 6.500-11 6.500z"/>', next: '<path d="M9 5l7 7-7 7"/>', back: '<path d="M15 5l-7 7 7 7"/>', warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.500M12 17.200v.1"/>', trash: '<path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/>',
};
export function icon(n: keyof typeof I | string) { const s = document.createElement('span'); s.className = 'ic'; s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`; return s; }
