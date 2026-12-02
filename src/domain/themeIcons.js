export const ICON_CATEGORIES = [
  { key: 'attributes', label: 'Atributos' },
  { key: 'skills', label: 'Perícias' },
  { key: 'resources', label: 'Recursos' },
  { key: 'weapons', label: 'Armas e combate' },
  { key: 'powers', label: 'Poderes' },
  { key: 'spells', label: 'Magias' },
  { key: 'journal', label: 'Diário' }
];

export const THEME_ICONS = Object.freeze({
  none: { label: 'Nenhum', paths: '' },
  mandala: {
    label: 'Mandala',
    paths: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'
  },
  sword: {
    label: 'Espada',
    paths: '<path d="m14.5 17.5 2-2-8-8V4H5v3.5l8 8-2 2M13 19l6-6M16 16l4 4"/>'
  },
  shield: {
    label: 'Escudo',
    paths: '<path d="M12 3 20 6v6c0 5-8 9-8 9s-8-4-8-9V6z"/>'
  },
  flame: {
    label: 'Chama',
    paths: '<path d="M12 2c2 4 6 6.2 6 11a6 6 0 1 1-12 0c0-2.7 1.3-5.2 3.2-7 .2 1.9 1.4 3.2 2.8 3.6-.5-2.6.1-5.2 0-7.6z"/>'
  },
  spark: {
    label: 'Centelha',
    paths: '<path d="M12 2 14.5 9.5 22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>'
  },
  book: {
    label: 'Tomo',
    paths: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 5.5V21"/>'
  },
  compass: {
    label: 'Bússola',
    paths: '<circle cx="12" cy="12" r="9"/><polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5"/>'
  },
  crown: {
    label: 'Coroa',
    paths: '<path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z"/><path d="M4 21h16"/>'
  },
  rune: {
    label: 'Runa',
    paths: '<path d="M12 3v18M12 3l6 4.5-6 4.5M12 12l6 4.5-6 4.5M7 7l5 5-5 5"/>'
  },
  leaf: {
    label: 'Folha',
    paths: '<path d="M19 5c-7 0-12 4-13 12 8-1 13-6 13-12z"/><path d="M5 19c2.5-2.5 5.5-5 9-7"/>'
  },
  gear: {
    label: 'Engrenagem',
    paths: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>'
  },
  heart: {
    label: 'Vitalidade',
    paths: '<path d="M12 20s-7-4.6-9-9a5.2 5.2 0 0 1 9-3.6A5.2 5.2 0 0 1 21 11c-2 4.4-9 9-9 9z"/>'
  },
  eye: {
    label: 'Visão',
    paths: '<path d="M2 12s3.8-6 10-6 10 6 10 6-3.8 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>'
  }
});

export const ICON_IDS = Object.freeze(Object.keys(THEME_ICONS));

export function createIconSVG(iconId, className = 'theme-icon') {
  const entry = THEME_ICONS[iconId];
  if (!entry || !entry.paths) return null;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = entry.paths;
  return svg;
}
