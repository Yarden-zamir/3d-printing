"""Grow the print block by block, and measure every separate body while it stands alone."""
from __future__ import annotations
import re
import math
import numpy as np
from scipy import ndimage
import deposit as D
import gcode as G
import materials as M
from frame import Frame, GROUND, spring

DIRS = np.array([(math.cos(a), math.sin(a)) for a in np.arange(16) * math.pi / 8])
CA = D.CELL ** 2


def stats(x, y, w):
    """Weighted sums and reach in 16 directions of a set of cells."""
    return np.concatenate([[w.sum(), (w * x).sum(), (w * y).sum(), (w * x * x).sum(), (w * y * y).sum(), (w * x * y).sum()],
                           (DIRS @ np.vstack([x, y])).max(1) if len(x) else np.full(16, -1e9)])


def add(a, b): return b if a is None else a if b is None else np.concatenate([a[:6] + b[:6], np.maximum(a[6:], b[6:])])


def moment_capacity(s):
    """Moment that starts to peel this contact, per direction, when the weights are strength times area."""
    w = s[0]
    if w <= 0: return np.zeros(16), (0, 0)
    cx, cy = s[1] / w, s[2] / w; xx, yy, xy = s[3] / w - cx * cx, s[4] / w - cy * cy, s[5] / w - cx * cy
    I = w * (DIRS[:, 0] ** 2 * xx + DIRS[:, 1] ** 2 * yy + 2 * DIRS[:, 0] * DIRS[:, 1] * xy + D.CELL ** 2 / 12)
    c = np.roll(s[6:], 8) + DIRS @ (cx, cy) + D.CELL / 2      # the edge that opens is behind the push
    return np.maximum(I, 0) / np.maximum(c, D.CELL / 2), (cx, cy)


def run(P: G.Print, progress=None, keep_overlay=True):
    n = D.N; shape = (n, n)
    top = np.zeros(shape, np.float32); curl = np.zeros(shape, np.float32); base = np.zeros(shape, np.float32)
    owner = np.full(shape, -1, np.int32); mat = np.zeros(shape, np.int8); stamp = np.zeros(shape, np.int8)
    block_of = np.full(shape, -1, np.int32); gapc = np.zeros(shape, np.int8); tool_of = np.zeros(shape, np.int8)
    names = P.settings.get('filament_type', ['PLA']); names = names.split(';') if isinstance(names, str) else names
    fam = [M.family(x) for x in names]
    while len(fam) <= P.ext_i[:, 2].max(): fam.append(fam[-1])
    prof = P.settings.get('filament_settings_id', []); prof = [s.strip(' "') for s in prof.split(';')] if isinstance(prof, str) else prof
    ids = P.settings.get('filament_ids', []); ids = re.split('[;,]', ids) if isinstance(ids, str) else ids
    mats = [M.filament(prof[i] if i < len(prof) else '', names[i] if i < len(names) else names[-1], ids[i].strip() if i < len(ids) else '') for i in range(len(fam))]
    curl_k = np.array([m['curl'] for m in mats])
    prop = lambda key: np.array([m[key] for m in mats])
    E_, Y_, BED_, IF_, RHO_, SOFT_ = map(prop, ('E', 'y', 'bed', 'iface', 'rho', 'soft'))
    PAIRS = np.array([[M.pair(a, b) for b in fam] for a in fam])
    zone = max(25.0, 0.35 * float(G.setting(P.settings, 'textured_plate_temp', 0, 60) or 60) + 12)
    hot = np.array([float(G.setting(P.settings, 'nozzle_temperature', t, 230) or 230) for t in range(len(fam))])

    order = np.argsort(P.ext_i[:, 0], kind='stable'); ext, ei = P.ext[order], P.ext_i[order]
    starts = np.searchsorted(ei[:, 0], np.arange(len(P.block_z) + 1))
    tstart = np.searchsorted(P.trav_i[:, 0], np.arange(len(P.block_z) + 1))
    parent = []; plate = []; weak = []; mass = []; zlow = []; crit = []; heat = []; topz = []; born = []; pathlen = []
    remain = []; area_of = []
    frame = Frame(); active = {}
    nodes = []; hits = []; free = []; layers = []; air = []; joins = []

    def find(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a

    clock = 0.0
    for b in range(len(P.block_z)):
        s0, s1 = starts[b], starts[b + 1]
        tr = P.trav[tstart[b]:tstart[b + 1]]
        if s1 == s0: continue
        seg = ext[s0:s1]; info = ei[s0:s1]
        # Travels first cross what earlier layers left behind.
        if len(tr):
            out = np.zeros((len(tr), 4)); D.travels(tr, top, curl, out)
            bad = np.where(out[:, 0] > 0.05)[0]
            for q in bad[np.argsort(-out[bad, 0])][:20]:
                i, j = int((out[q, 1] + D.OFF) / D.CELL), int((out[q, 2] + D.OFF) / D.CELL)
                hits.append((b, float(out[q, 0]), float(out[q, 1]), float(out[q, 2]), float(out[q, 3]), int(owner[i, j]), len(bad)))
        facts = np.zeros((len(seg), 7))
        flat = D.lay(seg, info, G.CLASS, top, owner, mat, curl, stamp, block_of, base, gapc, tool_of, b, curl_k, facts)
        z = float(seg[:, G.Z1].max()); secs = float(seg[:, G.DT].sum()); clock += secs
        if not len(flat): continue
        I, J = flat // n, flat % n
        i0, i1, j0, j1 = I.min(), I.max() + 1, J.min(), J.max() + 1
        sub = block_of[i0:i1, j0:j1] == b; st = stamp[i0:i1, j0:j1]
        lab = np.zeros(sub.shape, np.int32); count = 0
        for cl in (1, 2, 3, 4):
            m = sub & (st == cl)
            if m.any():
                l, k = ndimage.label(m); lab[m] = l[m] + count; count += k
        li = lab[I - i0, J - j0] - 1
        x = (I + 0.5) * D.CELL - D.OFF; y = (J + 0.5) * D.CELL - D.OFF
        tl = tool_of[I, J].astype(int); cls = st[I - i0, J - j0].astype(int) - 1; gp = gapc[I, J]; bz = base[I, J]; own = owner[I, J]; low = mat[I, J].astype(int)
        cells = np.bincount(li, minlength=count); A = cells * CA
        cx = np.bincount(li, x, count) / np.maximum(cells, 1); cy = np.bincount(li, y, count) / np.maximum(cells, 1)
        # Line facts per section: direction of the push, time, curl, object.
        mid_i = np.clip(((seg[:, 0] + seg[:, 3]) / 2 + D.OFF) / D.CELL, 0, n - 1).astype(int); mid_j = np.clip(((seg[:, 1] + seg[:, 4]) / 2 + D.OFF) / D.CELL, 0, n - 1).astype(int)
        inbox = (mid_i >= i0) & (mid_i < i1) & (mid_j >= j0) & (mid_j < j1)
        sl = np.full(len(seg), -1); sl[inbox] = lab[mid_i[inbox] - i0, mid_j[inbox] - j0] - 1
        ok = sl >= 0; dx, dy = seg[:, 3] - seg[:, 0], seg[:, 4] - seg[:, 1]; Ls = np.hypot(dx, dy) + 1e-9
        acc = lambda v: np.bincount(sl[ok], v[ok], count)
        LL = acc(Ls); tt_ = acc(seg[:, G.DT]); txx = acc(dx * dx / Ls) / np.maximum(LL, 1e-9); txy = acc(dx * dy / Ls) / np.maximum(LL, 1e-9)
        empty = LL <= 0; txx[empty] = 0.5; txy[empty] = 0
        cu = np.zeros(count); np.maximum.at(cu, sl[ok], facts[ok, 4])
        openw = acc(np.where(np.isin(info[:, 1], (1, 2, 3)), Ls * facts[:, 0], 0))
        toolmax = np.zeros(count, int); objmax = np.full(count, -1); clsmax = np.zeros(count, int); hh = np.full(count, P.block_h[b])
        toolmax[li] = tl; clsmax[li] = cls; objmax[sl[ok]] = info[ok, 3]; hh[sl[ok]] = seg[ok, G.H]
        # Peak flow, free strands.
        fr = facts[:, 2] > 0.8
        if fr.any():
            f0 = np.where(fr)[0]; pid = info[:, 4]
            for q in f0:
                L = Ls[q]; run_ = facts[q, 2]; h0, t0 = facts[q, 5], facts[q, 6]; whole = h0 > L - 0.3
                left = h0 > 0.2 or whole; right = t0 > 0.2 or whole
                # Follow the same path while it stays in the open.
                a = q; length = run_
                if whole or h0 >= run_ - 1e-6:
                    a = q - 1
                    while a >= 0 and pid[a] == pid[q] and facts[a, 5] > Ls[a] - 0.3: length += Ls[a]; a -= 1
                    if a >= 0 and pid[a] == pid[q]: length += facts[a, 6]; left = False
                e = q
                if whole or t0 >= run_ - 1e-6:
                    e = q + 1
                    while e < len(seg) and pid[e] == pid[q] and facts[e, 5] > Ls[e] - 0.3: length += Ls[e]; e += 1
                    if e < len(seg) and pid[e] == pid[q]: length += facts[e, 5]; right = False
                if whole and a >= 0 and q > 0 and pid[q - 1] == pid[q] and facts[q - 1, 5] > Ls[q - 1] - 0.3: continue   # counted at its start
                # Straight distance between the ends decides a bridge; a closed loop in the open has none.
                if length > 1.5: free.append((b, length, int(left) + int(right), (seg[q, 0] + seg[q, 3]) / 2, (seg[q, 1] + seg[q, 4]) / 2, info[q, 1], info[q, 2], z))

        first = len(parent); new = {}
        for c in range(count):
            parent.append(first + c); plate.append(None); weak.append(None); zlow.append(z - hh[c]); crit.append([]); topz.append(z); born.append(b)
            mass.append(A[c] * hh[c] * RHO_[toolmax[c]] / 1000); heat.append(zone); pathlen.append(LL[c]); remain.append(cells[c]); area_of.append(A[c])
            new[first + c] = (cx[c], cy[c], z)
        gid = li + first
        # Contact with the plate.
        on = bz <= 0.02; edges = []
        on &= (z - P.block_h[b]) < 0.36
        srt = np.argsort(li, kind='stable'); ptr = np.searchsorted(li[srt], np.arange(count + 1))
        bond = np.zeros(count); wk = np.zeros(count); strong = [dict() for _ in range(count)]
        for c in range(count):
            q = srt[ptr[c]:ptr[c + 1]]; g = first + c; t = tl[q]
            o = on[q]
            if o.any():
                w = BED_[t[o]] * CA * (0.6 if cls[q[0]] == 3 else 1.0); plate[g] = stats(x[q][o], y[q][o], w); bond[c] += o.sum() * CA
                X, Y = x[q][o], y[q][o]; mx, my = X.mean(), Y.mean(); a = len(X) * CA
                edges.append((g, GROUND, mx, my, z - hh[c], spring(a, mx, my, ((Y - my) ** 2).sum() * CA, ((X - mx) ** 2).sum() * CA, ((X - mx) * (Y - my)).sum() * CA, hh[c], E_[t].mean())))
            up = ~o & (gp[q] > 0) & (own[q] >= 0)
            if up.any():
                qq = q[up]; key = own[qq].astype(np.int64) * 4 + gp[qq]
                for k in np.unique(key):
                    r = qq[key == k]; under = int(k // 4); kind = int(k % 4); a = len(r) * CA
                    X, Y = x[r], y[r]; mx, my = X.mean(), Y.mean()
                    e = np.minimum(E_[tl[r]], E_[low[r]]).mean() * (1.0 if kind == D.BOND else 0.03)
                    if a > 0.06: edges.append((g, under, mx, my, z - hh[c], spring(a, mx, my, ((Y - my) ** 2).sum() * CA, ((X - mx) ** 2).sum() * CA, ((X - mx) * (Y - my)).sum() * CA, hh[c], e)))
                    if kind == D.BOND:
                        bond[c] += a; ys = np.minimum(Y_[tl[r]], Y_[low[r]]) * PAIRS[tl[r], low[r]]
                        strong[c][under] = (a, stats(X, Y, ys * CA), float(PAIRS[tl[r], low[r]].mean()))
                    else: wk[c] += a; weak[g] = add(weak[g], stats(X, Y, IF_[tl[r]] * CA))
        # Cells that are now covered.
        cov = own[own >= 0]
        if len(cov):
            u, k = np.unique(cov, return_counts=True)
            for a, m in zip(u, k): remain[a] -= m
        owner[I, J] = gid; mat[I, J] = tl
        # Brim holds the part that it touches.
        glue = []
        if (cls == 3).any() and z < 1.0:
            big = np.zeros((sub.shape[0] + 6, sub.shape[1] + 6), np.int32); big[3:-3, 3:-3] = np.where(st == 4, 0, lab)
            for c in np.unique(li[cls == 3]):
                q = srt[ptr[c]:ptr[c + 1]]; near = set()
                for di in range(-2, 3):
                    for dj in range(-2, 3): near.update(np.unique(big[I[q] - i0 + 3 + di, J[q] - j0 + 3 + dj]).tolist())
                near.discard(0); glue += [(c, k - 1) for k in near]
        # Join bodies.
        for c in range(count):
            g = first + c; roots = {}
            for u, (a, s, pf) in strong[c].items(): roots.setdefault(find(u), 0); roots[find(u)] += a
            if len(roots) > 1: joins.append((b, len(roots)))
            for r in sorted(roots, key=lambda r: -mass[r]):
                a, g_ = find(r), find(g)
                if a == g_: continue
                if mass[a] < mass[g_] or (g_ != g and mass[a] == mass[g_]): a, g_ = g_, a
                parent[g_] = a; plate[a] = add(plate[a], plate[g_]); weak[a] = add(weak[a], weak[g_]); mass[a] += mass[g_]; zlow[a] = min(zlow[a], zlow[g_])
        for c, k in glue:
            a, g_ = find(first + k), find(first + c)
            if a != g_: parent[g_] = a; plate[a] = add(plate[a], plate[g_]); mass[a] += mass[g_]
        # Narrow necks: inherit from one clear parent.
        for c in range(count):
            g = first + c
            if not strong[c]: continue
            tot = sum(a for a, _, _ in strong[c].values()); u, (a, s, pf) = max(strong[c].items(), key=lambda t: t[1][0])
            whole = None; pfm = 1.0
            for a_, s_, p_ in strong[c].values(): whole = add(whole, s_); pfm = min(pfm, p_)
            cap = float(moment_capacity(whole)[0].min())
            keep = [k for k in (crit[u] if a > 0.9 * tot else []) if k[1] < cap or k[0] > z - hh[c]]
            crit[g] = keep + [(z - hh[c], cap, pfm, float(tot))]
            if len(crit[g]) > 12: crit[g] = sorted(crit[g], key=lambda k: k[1])[:12]
            heat[g] = heat[u]
        # Give of the unfinished print.
        drop = {k for k, zz in active.items() if z - zz > 0.95 or (z - zz > 0.01 and remain[k] < 0.4 * area_of[k] / CA)}
        for k in list(active):
            if k in drop: del active[k]
        tiny = {first + c for c in range(count) if A[c] < 0.3 or (count > 250 and A[c] < np.partition(A, -250)[-250])}
        for k in tiny: frame.rigid.add(k)
        comp = frame.step({k: v for k, v in new.items() if k not in tiny}, [e for e in edges if e[0] not in tiny], drop)
        for k in new:
            if k not in tiny: active[k] = z
        # Judge each section.
        T = max(secs, 0.5); perim_ = None
        for c in range(count):
            g = first + c; r = find(g); m = mats[toolmax[c]]; tool = toolmax[c]
            F = M.FORCE + M.FORCE_CURL * min(cu[c], 1.0); D_ = M.drag(LL[c] / max(tt_[c], 1e-6), hh[c], 0.42) if LL[c] > 0 else 0.0
            tt = np.array([[txx[c], txy[c]], [txy[c], 1 - txx[c]]]) * 0.85 + 0.15 * np.eye(2)
            shape = np.sqrt(np.einsum('ij,jk,ik->i', DIRS, tt, DIRS))
            hold = plate[r] if plate[r] is not None else weak[r]; kind = 'plate' if plate[r] is not None else 'support' if weak[r] is not None else 'air'
            C = comp.get(g); give = 0.0
            if C is not None and kind != 'air':
                per = math.sqrt(max(np.trace(C[:2, :2] @ tt @ C[:2, :2]), 1e-18)); give = D_ * per
                F = max(D_, min(F, M.SNAG_REACH / per))      # a soft body bends away before the full snag builds up
            push = F * shape
            ratio = 0.0; capm = 0.0
            if hold is not None:
                cap, (hx, hy) = moment_capacity(hold)
                if kind == 'plate' and weak[r] is not None:
                    # Supports under it brace it: it must turn over their far edge and pull its foot off the plate.
                    cap = np.maximum(cap, hold[0] * 0.5 * np.maximum(weak[r][6:] - DIRS @ (hx, hy), 0)) + moment_capacity(weak[r])[0]
                lever = z - (0 if kind == 'plate' else zlow[r]); weight = mass[r] * 0.00981
                ratio = float((push * lever / np.maximum(cap + weight * 0.5 * math.sqrt(hold[0] / CA) * D.CELL, 1e-9)).max()); capm = float(cap.min())
            neck = max(((z - k[0]) * F * 0.76 / max(k[1], 1e-9), k[0], k[2]) for k in crit[g]) if crit[g] else (0.0, 0.0, 1.0)
            # A lumped top zone of 2 mm: cooled from the side and the top, fed by each new layer.
            peri = 2 * math.sqrt(math.pi * A[c]) * 1.6; deep = min(2.0, max(z - zlow[r], hh[c]))
            cap_h = 0.0021 * A[c] * deep; loss = 100e-6 * (A[c] + peri * deep) + 0.2e-3 * A[c] / max(deep * 2, 1)
            fresh = hh[c] / deep; t_mix = heat[g] * (1 - fresh) + hot[tool] * fresh
            heat[g] = zone + (t_mix - zone) * math.exp(-T * loss / max(cap_h, 1e-12))
            nodes.append((g, r, b, z, A[c], cx[c], cy[c], clsmax[c], tool, objmax[c], bond[c] / A[c], wk[c] / A[c], cu[c], give, ratio, neck[0], neck[1], neck[2],
                          {'plate': 0, 'support': 1, 'air': 2}[kind], heat[g] - m['soft'], T, mass[r], z - zlow[r], openw[c] / max(LL[c], 1e-9), capm, F, D_))
            if bond[c] < 0.03 * A[c] and wk[c] < 0.1 * A[c]: air.append((g, b, z, A[c], cx[c], cy[c], clsmax[c], objmax[c], LL[c], tool))
        layers.append((b, z, secs, float(A.sum()), count))
        if progress and b % 50 == 0: progress(b, len(P.block_z))
    N_ = np.array(nodes, np.float64)
    final = np.array([find(int(g)) for g in range(len(parent))])
    return dict(nodes=N_, final=final, mass=np.array(mass), hits=hits, free=free, layers=layers, air=air, fam=fam, mats=mats, plate=plate, topz=np.array(topz), joins=joins,
                top=top, curl=curl, frame_lost=frame.lost, rigid=len(frame.rigid))
COLS = {k: i for i, k in enumerate('g r b z area x y cls tool obj bond weak curl give tip neck neck_z neck_pair kind hot secs mass rise open cap force drag'.split())}
