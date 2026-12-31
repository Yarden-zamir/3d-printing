"""Lay the G-code down line by line on a 0.15 mm grid, and record what each line landed on.

A height map holds, per cell: top height, which body section owns it, its material, and how far it is curled up.
Nothing here uses the CAD model."""
from __future__ import annotations
import math
import numpy as np
from numba import njit

CELL = 0.15
N = int(262 / CELL)
OFF = 2.0
AIR, WEAK, BOND = 0, 1, 2


@njit(cache=True)
def lay(seg, info, cls_of, top, owner, mat, curl, stamp, block_of, base, gapc, tool_of, block, curl_k, out_run):
    """Paint one block. Fills base (contact class) and owner-below per cell, per-segment support facts, and curl."""
    nseg = seg.shape[0]
    touched = [0]; touched.pop()
    for s in range(nseg):
        x0, y0, x1, y1 = seg[s, 0] + OFF, seg[s, 1] + OFF, seg[s, 3] + OFF, seg[s, 4] + OFF
        z = seg[s, 5]; w = seg[s, 6]; h = seg[s, 7]
        dx, dy = x1 - x0, y1 - y0; L = math.sqrt(dx * dx + dy * dy)
        if L < 1e-6: continue
        ux, uy = dx / L, dy / L; nx, ny = -uy, ux
        cl = cls_of[info[s, 1]]; tool = info[s, 2]; feat = info[s, 1]
        # What the line lands on, sampled across its width. Read before painting.
        n = max(1, int(L / 0.25 + 0.5)); un = 0.0; weak = 0.0; lat = 0; cmax = 0.0; csum = 0.0
        run = 0.0; longest = 0.0; head_open = 0; head = 0.0
        k0 = curl_k[tool]
        cs = 0.0
        for q in range(n):
            t = (q + 0.5) / n * L; air = 0; wk = 0; below = 0.0; side = 0
            for o in range(9):
                off = (o - 4) * 0.1125 * w
                i = int((x0 + ux * t + nx * off) / CELL); j = int((y0 + uy * t + ny * off) / CELL)
                if i < 0 or j < 0 or i >= N or j >= N: continue
                tz = top[i, j] if block_of[i, j] != block else base[i, j]
                g = (z - h) - tz
                if g > 0.36: air += 1
                elif g > 0.06: wk += 1
                if curl[i, j] > below: below = curl[i, j]
            for o in (-1, 1):
                i = int((x0 + ux * t + nx * o * (w * 0.5 + 0.12)) / CELL); j = int((y0 + uy * t + ny * o * (w * 0.5 + 0.12)) / CELL)
                if 0 <= i < N and 0 <= j < N and block_of[i, j] == block: side = 1
            a = air / 9; un += a; weak += wk / 9
            if side: lat += 1
            if a > 0.79 and not side: run += L / n
            else:
                if head_open == 0: head = run; head_open = 1
                if run > longest: longest = run
                run = 0.0
            # Overhang curl: grows on a part-supported outer line, relaxes where the line below carries it.
            c = 0.0
            if cl == 0:
                # A steep line keeps the curl of the line below and adds to it; a carried line flattens it.
                c = below * (0.45 + 0.5 * a)
                if a > 0.25 and feat <= 3: c += k0 * h * min(1.0, a / 0.8)
                if a > 0.79 and not side: c = below * 0.5
                if c < 0: c = 0.0
                if c > 6 * h: c = 6 * h
            cs += c
            if c > cmax: cmax = c
        if run > longest: longest = run
        # Free length in the open: longest inside, from the start, to the end. A line that is free all along has head = L and tail = L.
        if head_open == 0: head = L
        out_run[s, 0] = un / n; out_run[s, 1] = weak / n; out_run[s, 2] = longest; out_run[s, 3] = lat / n; out_run[s, 4] = cmax
        out_run[s, 5] = head; out_run[s, 6] = run
        cavg = cs / n
        # Paint.
        r = w * 0.5; pad = r
        i0 = max(0, int((min(x0, x1) - pad) / CELL)); i1 = min(N - 1, int((max(x0, x1) + pad) / CELL))
        j0 = max(0, int((min(y0, y1) - pad) / CELL)); j1 = min(N - 1, int((max(y0, y1) + pad) / CELL))
        for i in range(i0, i1 + 1):
            px = (i + 0.5) * CELL - x0
            # Limit j to the strip for long diagonal lines.
            if abs(dx) > 1e-9:
                ta = (px - pad) / dx; tb = (px + pad) / dx
                if ta > tb: ta, tb = tb, ta
                ta = max(0.0, ta); tb = min(1.0, tb)
                ya = y0 + dy * ta; yb = y0 + dy * tb
                if ya > yb: ya, yb = yb, ya
                ja = max(j0, int((ya - pad) / CELL)); jb = min(j1, int((yb + pad) / CELL))
            else: ja, jb = j0, j1
            for j in range(ja, jb + 1):
                py = (j + 0.5) * CELL - y0
                t = px * ux + py * uy
                if t < 0: t = 0.0
                elif t > L: t = L
                ex, ey = px - ux * t, py - uy * t
                if ex * ex + ey * ey > r * r: continue
                if block_of[i, j] != block:
                    block_of[i, j] = block; g = (z - h) - top[i, j]
                    base[i, j] = top[i, j]; stamp[i, j] = cl + 1; tool_of[i, j] = tool
                    gapc[i, j] = BOND if g <= 0.06 else (WEAK if g <= 0.36 else AIR)
                    touched.append(i * N + j); top[i, j] = z; curl[i, j] = cavg
                else:
                    if z > top[i, j]: top[i, j] = z
                    if cavg > curl[i, j]: curl[i, j] = cavg
                    if stamp[i, j] == 4 and cl != 3: stamp[i, j] = cl + 1; tool_of[i, j] = tool
    return np.array(touched, dtype=np.int64)


@njit(cache=True)
def travels(tr, top, curl, out):
    """Clearance of each travel: how much raised material the nozzle meets, in mm above the nozzle tip."""
    for s in range(tr.shape[0]):
        x0, y0, z0, x1, y1, z1 = tr[s, 0] + OFF, tr[s, 1] + OFF, tr[s, 2], tr[s, 3] + OFF, tr[s, 4] + OFF, tr[s, 5]
        L = math.hypot(x1 - x0, y1 - y0); n = max(1, int(L / 0.3)); worst = -1e9; wx = 0.0; wy = 0.0; solid = -1e9
        for q in range(n + 1):
            t = q / n; i = int((x0 + (x1 - x0) * t) / CELL); j = int((y0 + (y1 - y0) * t) / CELL)
            if i < 0 or j < 0 or i >= N or j >= N or top[i, j] <= 0: continue
            z = z0 + (z1 - z0) * t; a = top[i, j] + curl[i, j] - z
            if a > worst: worst = a; wx = x0 + (x1 - x0) * t - OFF; wy = y0 + (y1 - y0) * t - OFF
            if top[i, j] - z > solid: solid = top[i, j] - z
        out[s, 0] = worst; out[s, 1] = wx; out[s, 2] = wy; out[s, 3] = solid
