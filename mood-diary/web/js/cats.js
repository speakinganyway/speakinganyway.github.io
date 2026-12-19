// Котики: тонкие линии, мягкие заливки. Используются точечно — в приветствии, пустых состояниях и успехе.

const STROKE = 'currentColor';

export const catPeek = () => `
<svg viewBox="0 0 96 80" class="cat" aria-hidden="true" fill="none" stroke="${STROKE}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ink)">
  <path d="M18 72 C16 50 22 30 30 22 L26 6 L40 17 C45 15 51 15 56 17 L70 6 L66 22 C74 30 80 50 78 72" fill="var(--surface-3)"/>
  <path d="M30 13 L31 19 M66 13 L65 19" stroke="var(--accent-strong)"/>
  <circle cx="38" cy="40" r="3" fill="${STROKE}" stroke="none"/>
  <circle cx="58" cy="40" r="3" fill="${STROKE}" stroke="none"/>
  <path d="M45 47 L48 50 L51 47" />
  <path d="M48 50 C48 54 44 56 41 54 M48 50 C48 54 52 56 55 54"/>
  <path d="M26 46 L10 43 M26 50 L11 53 M70 46 L86 43 M70 50 L85 53" stroke-width="1.6"/>
  <ellipse cx="33" cy="50" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <ellipse cx="63" cy="50" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <path d="M8 72 H88"/>
</svg>`;

export const catSleep = () => `
<svg viewBox="0 0 120 90" class="cat" aria-hidden="true" fill="none" stroke="${STROKE}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ink)">
  <path d="M20 74 C12 58 22 40 44 36 C52 26 70 24 82 30 C100 32 110 50 104 64 C100 74 88 78 74 78 H32 C26 78 22 77 20 74 Z" fill="var(--surface-3)"/>
  <path d="M44 36 L42 24 L52 31 M60 28 L66 19 L69 30"/>
  <path d="M48 50 C50 52 53 52 55 50 M62 49 C64 51 67 51 69 49"/>
  <path d="M57 56 L59 58 L61 56"/>
  <path d="M104 64 C112 66 114 74 106 78 C98 82 84 80 74 78" fill="var(--surface-3)"/>
  <ellipse cx="46" cy="58" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <ellipse cx="72" cy="57" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <path d="M88 14 h8 l-8 8 h8 M100 4 h6 l-6 6 h6" stroke="var(--accent-strong)" stroke-width="2"/>
</svg>`;

export const catHappy = () => `
<svg viewBox="0 0 96 80" class="cat" aria-hidden="true" fill="none" stroke="${STROKE}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ink)">
  <path d="M22 70 C18 52 22 34 32 26 L28 10 L42 20 C46 18 50 18 54 20 L68 10 L64 26 C74 34 78 52 74 70 Z" fill="var(--surface-3)"/>
  <path d="M36 42 C38 39 42 39 44 42 M52 42 C54 39 58 39 60 42"/>
  <path d="M45 49 L48 52 L51 49"/>
  <path d="M42 55 C45 59 51 59 54 55"/>
  <ellipse cx="35" cy="51" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <ellipse cx="61" cy="51" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <path d="M80 18 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="var(--accent)" stroke="none"/>
  <path d="M14 26 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5z" fill="var(--accent)" stroke="none"/>
</svg>`;

export const catPill = () => `
<svg viewBox="0 0 96 80" class="cat" aria-hidden="true" fill="none" stroke="${STROKE}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ink)">
  <path d="M14 72 C12 54 18 36 28 28 L24 12 L38 22 C42 20 46 20 50 22 L64 12 L60 28 C66 34 70 44 70 56" fill="var(--surface-3)"/>
  <circle cx="36" cy="44" r="3" fill="${STROKE}" stroke="none"/>
  <circle cx="54" cy="44" r="3" fill="${STROKE}" stroke="none"/>
  <path d="M42 51 L45 54 L48 51"/>
  <ellipse cx="31" cy="53" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <ellipse cx="59" cy="53" rx="4" ry="2.4" fill="var(--pink)" stroke="none"/>
  <g transform="rotate(-30 76 62)">
    <rect x="62" y="55" width="28" height="14" rx="7" fill="var(--accent)"/>
    <path d="M76 55 V69"/>
  </g>
  <path d="M6 72 H90"/>
</svg>`;

export function catEl(kind = 'peek') {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = { peek: catPeek, sleep: catSleep, happy: catHappy, pill: catPill }[kind]();
  return span.firstElementChild;
}
