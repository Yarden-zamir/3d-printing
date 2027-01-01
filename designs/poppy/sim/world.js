// The things to lay Poppy on. cm, z up, table top at z = 0. Each thing: parts in its own frame, `top` = highest place to lay her, `turn` = her direction there.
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
  { id: 'table', name: 'Flat table', color: 0, top: 0, turn: 0, parts: [] }
];
export const SPOTS = Object.fromEntries(THINGS.map((t, i) => [t.id, [-54 + 36 * (i % 4), -52 + 32 * Math.floor(i / 4)]]));
SPOTS.table = [-10, 78];
