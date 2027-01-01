// The things to lay a print on. cm, z up, desk top at z = 0. Each thing: parts in its own frame, `top` = highest
// place to lay a print, `turn` = the direction of its long side there, `shift` = away from the middle,
// `hang` = how far loose arms already hang down there, in degrees. Dropped flat they would slide off before they open.
const box = (x, y, z, sx, sy, sz, r = .2, rot) => ({ kind: 'box', at: [x, y, z], size: [sx, sy, sz], r, rot });
const rod = (a, b, r) => ({ kind: 'rod', a, b, r });
const ball = (x, y, z, r, s = [1, 1, 1]) => ({ kind: 'ball', at: [x, y, z], r, s });
const turned = (profile, cells) => ({ kind: 'turned', profile, at: [0, 0, 0], cells });   // closed profile [radius, height]; cells: the same wall in convex pieces
const ring = (at, R, r, rot) => ({ kind: 'ring', at, R, r, rot });
const Q = Math.PI / 2, skin = 0xd9a37e, wood = 0xb98a5e;
export const THINGS = [
  { id: 'finger', name: 'Finger', color: skin, top: 9, turn: Q, hang: 72, parts: [rod([0, -5.5, 8], [0, 5, 8], 1), box(0, -9, 7, 8, 7, 9, 2.4), rod([0, -9, 1.5], [0, -9, 7], 3)] },
  { id: 'palm', name: 'Open palm', color: skin, top: 4.6, turn: 0, parts: [box(-3.6, 0, 2.6, 9.5, 8.6, 2.8, 1.3), rod([1, 3.1, 2.7], [8, 4.4, 3.4], .85), rod([1, 1.1, 2.7], [9.4, 1.5, 3.3], .95), rod([1, -1, 2.7], [9, -1.3, 3.2], .95), rod([1, -3, 2.7], [7.4, -4, 3.2], .8), rod([-5.5, -3.6, 2.9], [-.5, -7.4, 3.8], 1.05), rod([-16, 0, 2.7], [-7.5, 0, 2.7], 2.6)] },
  { id: 'forearm', name: 'Forearm', color: skin, top: 7.8, turn: 0, hang: 30, parts: [rod([-11, 0, 4], [11, 0, 3.6], 3.8)] },
  { id: 'ball', name: 'Ball', color: 0x7fa9c4, top: 8, turn: 0, parts: [ball(0, 0, 4.5, 3.5), ring([0, 0, .6], 2.2, .6)] },
  { id: 'phone', name: 'Phone edge', color: 0x3f5266, top: 9, turn: 0, hang: 90, parts: [box(0, 0, 5.2, 15.4, .9, 7.4, .35), box(-4, 0, .9, 2, 7, 1.8, .4), box(4, 0, .9, 2, 7, 1.8, .4)] },
  { id: 'box', name: 'Box edge', color: 0x9cbfb0, top: 9, turn: 0, shift: [7, 0], parts: [box(0, 0, 4.5, 14, 14, 9, .3)] },
  { id: 'books', name: 'Books', color: 0xc46a4f, top: 7.5, turn: 0, shift: [4, 0], parts: [box(0, 0, 1.25, 22, 15, 2.5, .15), box(-2.5, .4, 3.75, 17, 13, 2.5, .15), box(-5, -.3, 6.2, 12, 11, 2.4, .15)] },
  { id: 'mug', name: 'Mug', color: 0xe9e1d2, top: 9.5, turn: 0, parts: [turned([[0, 0], [4, 0], [4.2, .3], [4.2, 9], [4, 9.3], [3.8, 9], [3.8, .8], [0, .8]], [[[0, 0], [4.2, 0], [4.2, .8], [0, .8]], [[3.8, .5], [4.2, .5], [4.2, 9.2], [3.8, 9.2]]]), ring([0, 5, 4.7], 2.3, .55, [0, Q, 0])] },
  { id: 'bowl', name: 'Bowl', color: 0xd8c08a, top: 6.5, turn: 0, parts: [turned([[0, 0], [4, 0], [7.5, 2.4], [9.4, 6], [9.2, 6.3], [8.9, 6.1], [7, 2.9], [3.8, .8], [0, .7]], [[[0, 0], [4, 0], [3.8, .8], [0, .7]], [[3.8, .8], [4, 0], [7.5, 2.4], [7, 2.9]], [[7, 2.9], [7.5, 2.4], [9.4, 6], [9.2, 6.3], [8.9, 6.1]]])] },
  { id: 'pencil', name: 'Pencil', color: 0xe3b34a, top: 8.4, turn: 0, hang: 88, parts: [rod([-9, 0, 8], [9, 0, 8], .4), box(-9.5, 0, 4, 1.6, 4, 8.8, .5), box(9.5, 0, 4, 1.6, 4, 8.8, .5)] },
  { id: 'branch', name: 'Branch', color: wood, top: 9.6, turn: 0, hang: 75, parts: [rod([-10, 0, 1], [-7, 0, 6.5], 1.5), rod([-7, 0, 6.5], [0, 0, 8.2], 1.35), rod([0, 0, 8.2], [7, 1, 8], 1.15), rod([7, 1, 8], [11, 3, 10.5], .8), rod([1, 0, 8], [4, -4.5, 10.5], .7), ball(-10, 0, .6, 3, [1, 1, .5])] },
  { id: 'ring', name: 'Ring', color: 0xa98bc0, top: 12.4, turn: 0, hang: 70, parts: [ring([0, 0, 6.2], 4.9, 1.1, [Q, 0, 0]), box(0, 0, .5, 7, 4, 1, .3)] },
  { id: 'laptop', name: 'Laptop screen', color: 0x8d949c, top: 19.5, turn: Q, hang: 88, parts: [box(-9, 0, .8, 20, 29, 1.5, .25), box(3.4, 0, 10.2, .6, 29, 19, .22, [0, .22, 0])] },
  { id: 'hill', name: 'Hill', color: 0x86a86f, top: 7.6, turn: 0, parts: [turned([[0, 0], [9.5, 0], [8.6, 1.4], [5.6, 4.6], [3, 6.8], [1.2, 7.5], [0, 7.6]])] },
  { id: 'stones', name: 'Stones', color: 0x8b8a86, top: 6, turn: 0, parts: [ball(-5, 1, 2, 3.4, [1.2, 1, .8]), ball(1.5, -1.5, 1.6, 3, [1, 1.1, .75]), ball(6.5, 2, 2.4, 3, [1, .9, 1.1]), ball(1, 5.5, 1.4, 2.6)] },
  { id: 'pillow', name: 'Pillow', color: 0xc9b3c4, top: 6, turn: .6, parts: [ball(0, 0, 2.4, 10, [1.15, .9, .34])] },
  { id: 'table', name: 'Desk', color: 0, top: 0, turn: 0, parts: [] },
];
export const SPOTS = Object.fromEntries(THINGS.map((t, i) => [t.id, [-54 + 36 * (i % 4), -52 + 32 * Math.floor(i / 4)]]));
SPOTS.table = [-4, 84];
export const DESK = { half: [88, 92], at: [0, 20] };

// Loose things. They fall, roll and hit. `grams` is their real weight.
export const LOOSE = [
  { id: 'steel', name: 'Steel ball', note: '1 kg', color: 0xaab2b8, grams: 1047, metal: true, z: 3.2, spot: [34, 84], bounce: 0.3, parts: [ball(0, 0, 0, 3.2)] },
  { id: 'rubber', name: 'Rubber ball', note: '60 g', color: 0xd9574a, grams: 60, z: 2.5, spot: [48, 90], bounce: 0.8, parts: [ball(0, 0, 0, 2.5)] },
  { id: 'brick', name: 'Brick', note: '2.5 kg', color: 0xb0553a, grams: 2500, z: 3.3, spot: [62, 98], bounce: 0.05, parts: [box(0, 0, 0, 21, 10, 6.5, 0.3)] },
];
// A glass tank. Open at the top, 24 cm of water.
export const TANK = { id: 'water', name: 'Water', at: [62, 62], half: [20, 14], deep: 20, high: 24 };

// An adult of 175 cm behind the desk, one hand on it. The feet are on the floor at z = -75.
const P = 0x4d6a86, S = 0xd9a37e, T = 0x39424c;
export const PERSON = { id: 'person', name: 'Person', tall: 175, at: [6, 133], parts: [
  ...[-1, 1].flatMap((s) => [
    { ...rod([9 * s, 0, -66], [9.5 * s, 0, -32], 5), color: T }, { ...rod([9.5 * s, 0, -32], [9 * s, 0, 14], 7.2), color: T },
    { ...box(9.5 * s, -5, -72, 9.5, 27, 6, 2.5), color: 0x2b2b2e },
  ]),
  { ...box(0, 0, 14, 32, 19, 20, 7), color: T },
  { ...box(0, 0, 40, 36, 21, 48, 9), color: P },
  { ...rod([0, 0, 62], [0, -1, 74], 5), color: S },
  { ...ball(0, -2, 86.5, 10, [0.84, 1, 1.32]), color: S }, { ...ball(0, 2.2, 91.5, 10, [0.88, 0.98, 1.02]), color: 0x4a3328 },
  ...[-1, 1].map((s) => ({ ...ball(3.3 * s, -11.1, 87.5, 0.8), color: 0x2b2b2e })),
  // the arm on the desk, and the one that hangs
  { ...rod([20, 0, 57], [27, -10, 29], 4.6), color: P }, { ...rod([27, -10, 29], [22, -30, 6.5], 3.7), color: S }, { ...box(21, -38, 2.2, 9, 17, 3, 1.4), color: S },
  { ...rod([-20, 0, 57], [-26, 1, 29], 4.6), color: P }, { ...rod([-26, 1, 29], [-25, -5, 4], 3.7), color: S }, { ...box(-25, -7, -6, 3.5, 9, 18, 1.6), color: S },
] };

// A longneck bottle of 0.33 l and its crown cap. The force at the skirt that opens the cap is not measured: sources
// that fit give 34 to 86 N, see designs/bottle-card.
export const BOTTLE = { at: [-48, 88], top: 23, caps: [['Weak', 34], ['Usual', 60], ['Hard', 86]], parts: [
  turned([[0, 0], [2.9, 0], [3.05, .3], [3.05, 12.2], [2.7, 14.4], [1.7, 17.2], [1.42, 19], [1.3, 21.9], [1.42, 22], [1.42, 22.3], [1.3, 22.4], [1.3, 22.95], [0, 22.95]],
    [[[0, 0], [3.05, 0], [3.05, 12.2], [0, 12.2]], [[0, 12.2], [3.05, 12.2], [1.7, 17.2], [0, 17.2]], [[0, 17.2], [1.7, 17.2], [1.3, 22.3], [0, 22.3]]]),
] };
export const CAP = { id: 'cap', name: 'Cap', grams: 2.3, z: 22.4, color: 0xd9a514, metal: true, bounce: 0.35, parts: [
  { kind: 'crown', at: [0, 0, 0], cells: [[[0, 0], [1.435, 0], [1.3, .6], [0, .6]]] },
] };
