"""Layer check: does any layer start in the air, and where are the flat overhangs? sh run.sh variants_layers.py"""
import numpy as np, variants as v, model as m
from scipy.ndimage import label, binary_dilation
from concurrent.futures import ProcessPoolExecutor
def one(job):
    k, n = job; h = .3
    if k: v.use(k)
    if n == 'now': fn, lo, hi = m.head, (-2, -24, 0), (50, 24, 27)
    elif n == 'head': fn, lo, hi = v.head, (-2, -24, 0), (50, 24, 27)
    elif n == 'eyes': fn, lo, hi = v.fork, (-2, -22, 0), (24, 22, 20)
    else:
        i = int(n[-1]); A, T = v.limb_spec(i)
        if n[0] == 'a': m.foot = v.arm; (a, b, _), (c, d, _) = m.bounds(i); fn, lo, hi = lambda X, Y, Z: m.segment(X, Y, Z, i), (a, -34, 0), (c, 34, 20)
        else: fn, lo, hi = lambda X, Y, Z: v.hand(X, np.abs(Y), Z, A, T), (A[0] - 18, -36, 0), (A[0] + 18, 36, 8)
    X, Y, Z = np.meshgrid(*[np.arange(a, b, h) for a, b in zip(lo[:2], hi[:2])], np.arange(.25, hi[2], .2), indexing='ij', sparse=True); S = np.broadcast_to(fn(X, Y, Z), (X.size, Y.size, Z.size)) < 0
    isl, worst = 0, 0
    for q in range(1, S.shape[2]):
        L, c = label(S[..., q]); held = set(np.unique(L[S[..., q - 1]])); isl += sum((L == g).sum() * h * h > .5 for g in range(1, c + 1) if g not in held)
        free = S[..., q] & ~binary_dilation(S[..., q - 1], iterations=2); worst = max(worst, free.sum() * h * h)
    return f'{k}{n}: islands {isl}, largest area past 0.6 mm reach in one layer {worst:.0f} mm2'
if __name__ == '__main__':
    with ProcessPoolExecutor(6) as ex:
        for r in ex.map(one, [('', 'now')] + [(k, n) for k in 'ABCDE' for n in ('head', 'eyes')] + [('', n) for n in ('arms-1', 'arms-3', 'hands-1', 'hands-3')]): print(r)
