// Icons, keys and the help card of the playground.
const shapes = {
  open: '<path d="M10 21h4a2 2 0 0 0 2-2v-6c0-2-2-3-2-5V6h-4v2c0 2-2 3-2 5v6a2 2 0 0 0 2 2zM8 3l9-1"/>',
  pin: '<path d="M9 3h6l-1 7 3 3v2H7v-2l3-3zM12 15v6"/>',
  drop: '<path d="M12 3v12m-5-5 5 5 5-5M5 21h14"/>',
  steel: '<circle cx="12" cy="13" r="7"/><path d="M9 11a4 4 0 0 1 3-2"/>',
  brick: '<path d="M3 8h18v10H3zM3 13h18M9 8v5m6 0v5"/>',
  flip: '<path d="M4 12a8 8 0 0 1 14-5l2 2m0-5v5h-5M20 12a8 8 0 0 1-14 5l-2-2m0 5v-5h5"/>',
  mend: '<path d="m7 7 10 10M5 9l4-4 10 10-4 4zM10 12h.01M12 14h.01M12 10h.01M14 12h.01"/>',
  slow: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  look: '<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/><circle cx="12" cy="12" r="2"/>',
  person: '<circle cx="12" cy="6" r="3"/><path d="M6 21v-5a6 6 0 0 1 12 0v5"/>',
};
export const icon = (name) =>
  `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shapes[name]}</svg>`;

// One key, one tool. Keys that move or turn are held down and live in the stage.
export const KEYS = { KeyO: 'open', KeyP: 'pin', KeyX: 'drop', KeyB: 'steel', KeyN: 'brick', KeyF: 'flip', KeyM: 'mend', KeyL: 'slow', KeyK: 'pause', KeyC: 'look', KeyV: 'person', KeyT: 'tilt' };
const rows = (title, list) => `<div><h3>${title}</h3><dl>${list.map(([k, t]) => `<div><dt>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}</dt><dd>${t}</dd></div>`).join('')}</dl></div>`;
export const HELP =
  '<h2>How to play</h2>' +
  rows('Mouse and touch', [
    ['Drag', 'Take the print where you grab it, or push a thing'],
    ['Drag desk', 'Look around. Right button or two fingers: move the view'],
    ['Wheel', 'Nearer and farther, also with the print in your hand'],
    ['2nd finger', 'Turn what the first one holds'],
  ]) +
  rows('Hand', [
    ['Space', 'Pick up, and let go'],
    ['← → ↑ ↓', 'Carry it over the desk'],
    ['R Y', 'Higher, lower'],
    ['A D W S Q E', 'Turn it'],
    ['G', 'Take the next piece'],
    ['Shift', 'Hold it down to go faster'],
  ]) +
  rows('Tools', [
    ['O', 'Hook an opener on a bottle. Then hold R to lift it'],
    ['P', 'Pin the piece in your hand. In the air too'],
    ['Backspace', 'Take out the last pin'],
    ['X', 'Drop: ↑ ↓ for the height, T to tilt, Enter to let it fall'],
    ['B N', 'Steel ball, brick'],
    ['F M', 'Turn over, mend'],
    ['[ ]', 'Lay it on the thing before or after'],
  ]) +
  rows('View', [
    ['← → ↑ ↓', 'Look around, while your hand is empty'],
    ['+ −', 'Nearer, farther'],
    ['C V', 'Find the print, see the whole room'],
    ['L K', 'Slow motion, pause'],
    ['?', 'This card'],
    ['Esc', 'One step back'],
  ]);
