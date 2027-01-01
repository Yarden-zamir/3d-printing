// What the print is made of. `table` holds the strengths, made from lab/verify/materials.json.
// Grip, bounce and how much a soft plastic takes off a hit by giving way are rough values of our own.
const feel = {
  pla: { name: 'PLA', friction: 0.4, bounce: 0.25, soft: 1 },
  'petg-esun-hs': { name: 'PETG', friction: 0.42, bounce: 0.25, soft: 0.8 },
  'tpu-ams': { name: 'TPU for AMS', friction: 0.65, bounce: 0.3, soft: 0.3 },
  'tpu-95a': { name: 'TPU 95A', friction: 0.8, bounce: 0.4, soft: 0.12 },
};
export const materialsFrom = (table) => Object.entries(feel).map(([id, x]) => ({ id, ...x, strong: table[id] }));
export function materialFor(materials, text = '') {
  const id = /TPU/i.test(text) ? (/AMS|85A|90A/i.test(text) ? 'tpu-ams' : 'tpu-95a') : /PETG|PCTG/i.test(text) ? 'petg-esun-hs' : 'pla';
  return materials.find((m) => m.id === id);
}
