# Cheets visual direction

Cheets supports character sheets across different tabletop RPG systems. The mandala represents the shared structure that connects them; the active system name supplies the specific context.

## Visual language

- Midnight blue and slate surfaces keep long sessions comfortable; brass marks important actions and states, while muted blue identifies focus and navigation.
- Alegreya gives page and record titles a distinct voice. Source Sans 3 keeps controls and descriptions easy to scan.
- `assets/icons/cheets-mark.svg` is the canonical brand and system mark. Use it unchanged in the brand and active-system badges; do not layer a separate die over it or animate it.
- Keep cards and borders quiet. Use spacing, type, and clear active states to organize the sheet.

| Token | Dark theme | Light theme |
| --- | --- | --- |
| Page ground | `#101722` | `#edf1f3` |
| Raised surface | `#1c2937` | `#e7eef0` |
| Primary text | `#e7edf0` | `#203540` |
| Brass accent | `#c7a05a` | `#78591f` |
| Focus accent | `#6cb7c5` | `#226f7b` |

## Records

- Powers, Spells, and Journal retain Grid as the default view.
- Each tab remembers its own Grid/List choice in local preferences.
- List view places one record on each row and displays its full description. Search covers title, metadata, and description.

## Responsive and accessible behavior

- The desktop navigation rail becomes the current horizontal touch navigation at narrow widths.
- Records controls wrap cleanly on small screens; list entries collapse to one column while keeping descriptions complete.
- Keep keyboard focus visible, controls labeled, and reduced-motion preferences respected.

## Review

- Restored the icon from the previous committed design and removed references to the rejected split mandala/die treatment.
- Kept the existing HTML/CSS/JavaScript architecture; this design work does not require React or new runtime dependencies.
- Removed unused mandala, avatar, and plate artwork, along with obsolete font files. The active font and icon assets remain in use.
