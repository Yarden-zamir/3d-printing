// What the print is made of. `table` holds the strengths, made from lab/verify/materials.json.
// Rough values of our own: grip, bounce, how much of a hit is left when the plastic gives way (`soft`), and how
// much a sharp inner corner raises the load where a stiff plastic cracks (`crack`), how fast a wobble dies (`loss`), and
// how far past its first strength a rubbery one stretches before it tears (`tough`).
const feel = {
  pla: { name: 'PLA', friction: 0.4, bounce: 0.25, soft: 1, density: 1.24, crack: 3, loss: 0.03 },
  'petg-esun-hs': { name: 'PETG', friction: 0.42, bounce: 0.25, soft: 0.8, density: 1.26, crack: 2.2, loss: 0.04 },
  'tpu-ams': { name: 'TPU for AMS', friction: 0.65, bounce: 0.3, soft: 0.1, density: 1.26, crack: 1, loss: 0.12, tough: 5 },
  'tpu-95a': { name: 'TPU 95A', friction: 0.8, bounce: 0.4, soft: 0.05, density: 1.22, crack: 1, loss: 0.15, tough: 8 },
};
// Hard stainless strip, 1.4310. For comparison: nobody prints it here.
const steel = { id: 'steel', name: 'Steel', friction: 0.3, bounce: 0.3, soft: 1, density: 7.9, crack: 1, loss: 0.02, solid: true, strong: { xy: 900, z: 900, young: 190000 } };
export const materialsFrom = (table) => [...Object.entries(feel).map(([id, x]) => ({ id, ...x, strong: table[id] })), steel];
export function materialFor(materials, text = '') {
  const id = /TPU/i.test(text) ? (/AMS|85A|90A/i.test(text) ? 'tpu-ams' : 'tpu-95a') : /PETG|PCTG/i.test(text) ? 'petg-esun-hs' : 'pla';
  return materials.find((m) => m.id === id);
}
