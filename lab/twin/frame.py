"""How far the growing print gives way under a sideways push.

Every closed outline of a layer is a stiff plate. The area that it shares with the outline below is a spring: shear, tension,
bending, twist. Old layers are eliminated exactly, so the answer belongs to the unfinished print and not to the finished part."""
import numpy as np

GROUND = -1


def spring(area, cx, cy, ixx, iyy, ixy, h, E):
    """6x6 stiffness of a thin contact at its own centre. ixx is the integral of y^2, so it resists rotation about x."""
    G = 0.38 * E; k = np.zeros((6, 6)); m = 0.02 * area * area / 12 + 1e-6
    k[0, 0] = k[1, 1] = 0.83 * G * area / h; k[2, 2] = E * area / h
    k[3, 3] = E * (ixx + m) / h; k[4, 4] = E * (iyy + m) / h; k[3, 4] = k[4, 3] = -E * ixy / h
    k[5, 5] = G * (ixx + iyy + m) / h
    return k


def arm(r):
    """Displacement at offset r from a node with (u, theta)."""
    x, y, z = r; g = np.eye(6)
    g[0, 4], g[0, 5] = z, -y; g[1, 3], g[1, 5] = -z, x; g[2, 3], g[2, 4] = y, -x
    return g


class Frame:
    def __init__(self): self.act = []; self.S = np.zeros((0, 0)); self.pos = {}; self.rigid = set(); self.lost = 0

    def step(self, nodes, edges, drop):
        """nodes: {id: (x, y, z)}. edges: (new, old or GROUND, cx, cy, cz, k6). Returns {id: 6x6 compliance}."""
        ids = list(nodes)
        if not ids: return {}
        old = self.act; at = {n: i for i, n in enumerate(old)}; no = len(old); base = no * 6
        at.update({n: no + i for i, n in enumerate(ids)}); self.pos.update(nodes)
        K = np.zeros((base + 6 * len(ids),) * 2); K[:base, :base] = self.S
        gone = lambda b: b != GROUND and b not in self.rigid and b not in at
        held = {e[0] for e in edges if not gone(e[1])}
        for a, b, cx, cy, cz, k in edges:
            if gone(b):
                # A leftover contact with an eliminated layer adds nothing when the section has another hold.
                if a in held: continue
                self.lost += 1; b = GROUND
            pa = self.pos[a]; ga = arm((cx - pa[0], cy - pa[1], cz - pa[2])); i = at[a] * 6
            K[i:i+6, i:i+6] += ga.T @ k @ ga
            if b != GROUND and b not in self.rigid:
                pb = self.pos[b]; gb = arm((cx - pb[0], cy - pb[1], cz - pb[2])); j = at[b] * 6
                K[j:j+6, j:j+6] += gb.T @ k @ gb; c = ga.T @ k @ gb
                K[i:i+6, j:j+6] -= c; K[j:j+6, i:i+6] -= c.T
        K[np.diag_indices_from(K)] += 1e-6      # a section in the air stays solvable
        C = np.linalg.inv(K); C = (C + C.T) / 2
        out = {n: C[at[n]*6:at[n]*6+6, at[n]*6:at[n]*6+6].copy() for n in ids}
        stiff = {n for n, c in out.items() if max(c[0, 0], c[1, 1]) < 5e-5 and max(c[3, 3], c[4, 4]) * 62500 < 2e-3}
        self.rigid |= stiff
        keep = [n for n in old + ids if n not in drop and n not in stiff]
        fixed = [at[n] for n in old + ids if n in stiff]
        ix = lambda q: np.array([q0 * 6 + d for q0 in q for d in range(6)], int)
        # Fix the stiff sections, then eliminate the dropped ones: S = K_kk - K_kd K_dd^-1 K_dk.
        k = ix([at[n] for n in keep]); fx = set(fixed); d = ix([at[n] for n in old + ids if n in drop and at[n] not in fx])
        S = K[np.ix_(k, k)] if len(k) else np.zeros((0, 0))
        if len(k) and len(d):
            kd = K[np.ix_(k, d)]; S = S - kd @ np.linalg.solve(K[np.ix_(d, d)], kd.T)
        self.S = (S + S.T) / 2; self.act = keep
        for n in drop: self.pos.pop(n, None)
        return out
