export type IconName =
  | 'view-page'
  | 'view-deck'
  | 'palette'
  | 'shuffle'
  | 'edit'
  | 'check'
  | 'save'
  | 'download'
  | 'print'
  | 'more'
  | 'sparkle'
  | 'undo'
  | 'redo'
  | 'arrow-up'
  | 'arrow-down'
  | 'layout'
  | 'trash'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'x';

const OPEN =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

function icon(body: string): string {
  return `${OPEN}${body}</svg>`;
}

export const icons: Record<IconName, string> = {
  'view-page': icon(
    '<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4"/><path d="M9 11h6"/><path d="M9 14.5h6"/><path d="M9 18h4"/>',
  ),
  'view-deck': icon(
    '<rect x="3.5" y="5" width="17" height="11" rx="1.5"/><path d="M12 16v3.5"/><path d="M8.5 19.5h7"/><path d="M7 9h5"/><path d="M7 12h3"/>',
  ),
  palette: icon(
    '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-.8 2-1.8 0-.6-.2-1-.5-1.5-.3-.4-.5-.8-.5-1.3 0-1 .8-1.9 2-1.9h1.3a4.2 4.2 0 0 0 4.2-4.2c0-3.5-3.7-6.3-8.5-6.3Z"/><circle cx="7.8" cy="10.2" r="1"/><circle cx="10.6" cy="7.2" r="1"/><circle cx="14.6" cy="7.6" r="1"/><circle cx="17" cy="10.6" r="1"/>',
  ),
  shuffle: icon(
    '<path d="M4 7h3.2c1.2 0 2.3.6 3 1.6l3.6 5.2c.7 1 1.8 1.6 3 1.6H20"/><path d="m17.5 12.8 2.5 2.6-2.5 2.6"/><path d="M4 17h3.2c1.2 0 2.3-.6 3-1.6l.8-1.2"/><path d="m17.5 4.4 2.5 2.6-2.5 2.6"/><path d="M12.2 9.2l.6-.9c.7-1 1.8-1.6 3-1.6H20"/>',
  ),
  edit: icon(
    '<path d="M4.5 19.5h3.2L18.9 8.3a2.3 2.3 0 0 0-3.2-3.2L4.5 16.3z"/><path d="m13.9 6.9 3.2 3.2"/>',
  ),
  check: icon('<path d="m5 12.5 4.2 4.2L19 6.5"/>'),
  save: icon(
    '<path d="M5 4.5h11l3 3v12H5z"/><path d="M8.5 4.5v5h7v-5"/><path d="M8.5 19.5v-5h7v5"/>',
  ),
  download: icon(
    '<path d="M12 4v10"/><path d="m7.8 10.2 4.2 4.2 4.2-4.2"/><path d="M5 17.5v2h14v-2"/>',
  ),
  print: icon(
    '<path d="M7 9V4.5h10V9"/><rect x="4.5" y="9" width="15" height="7" rx="1.5"/><path d="M7 14h10v5.5H7z"/><path d="M17.5 11.5h.01"/>',
  ),
  more: icon(
    '<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>',
  ),
  sparkle: icon(
    '<path d="M12 3.5c.6 3.5 2.5 5.4 6 6-3.5.6-5.4 2.5-6 6-.6-3.5-2.5-5.4-6-6 3.5-.6 5.4-2.5 6-6Z"/><path d="M18.5 15.5c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2Z"/>',
  ),
  undo: icon(
    '<path d="M8.5 7.5 4 12l4.5 4.5"/><path d="M4 12h9.5a5 5 0 0 1 0 10H10"/>',
  ),
  redo: icon(
    '<path d="M15.5 7.5 20 12l-4.5 4.5"/><path d="M20 12h-9.5a5 5 0 0 0 0 10H14"/>',
  ),
  'arrow-up': icon('<path d="M12 19V5"/><path d="m6.5 10.5 5.5-5.5 5.5 5.5"/>'),
  'arrow-down': icon('<path d="M12 5v14"/><path d="m6.5 13.5 5.5 5.5 5.5-5.5"/>'),
  layout: icon(
    '<rect x="4" y="4.5" width="16" height="15" rx="1.5"/><path d="M4 10h16"/><path d="M10 10v9.5"/>',
  ),
  trash: icon(
    '<path d="M4.5 7h15"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 12.5h9l1-12.5"/><path d="M10 10.5v6"/><path d="M14 10.5v6"/>',
  ),
  sun: icon(
    '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2"/><path d="M12 19.5v2"/><path d="M2.5 12h2"/><path d="M19.5 12h2"/><path d="m5.2 5.2 1.4 1.4"/><path d="m17.4 17.4 1.4 1.4"/><path d="m18.8 5.2-1.4 1.4"/><path d="m6.6 17.4-1.4 1.4"/>',
  ),
  moon: icon(
    '<path d="M20 14.2A8 8 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2Z"/>',
  ),
  monitor: icon(
    '<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5"/><path d="M12 16v3.5"/><path d="M8 19.5h8"/>',
  ),
  x: icon('<path d="m6 6 12 12"/><path d="M18 6 6 18"/>'),
};
