"""Trial: which tetrahedral mesher takes our STL files. Prints time, size, volume error and the worst element.
uv run --group trial python trial/tets.py <mesher> <file.stl> <edge mm>"""
import sys
import time

import numpy as np
import trimesh

name, path, h = sys.argv[1], sys.argv[2], float(sys.argv[3])
m = trimesh.load_mesh(path)
t = time.perf_counter()
try:
    if name == "ftetwild":
        import pytetwild

        V, T = pytetwild.tetrahedralize(m.vertices, m.faces, edge_length_fac=h / m.scale, epsilon=float((sys.argv+["0.05"])[4]) / m.scale, optimize=True, quiet=True)[:2]
    elif name == "tetgen":
        import tetgen

        g = tetgen.TetGen(m.vertices, m.faces)
        r = g.tetrahedralize(order=1, mindihedral=10, minratio=1.6, maxvolume=h**3 / 8)
        V, T = r[0], r[1]
    elif name == "gmsh":
        import gmsh

        gmsh.initialize(interruptible=False)
        gmsh.option.setNumber("General.Verbosity", 1)
        gmsh.merge(path)
        gmsh.model.mesh.classifySurfaces(np.radians(40), True, True, np.pi)
        gmsh.model.mesh.createGeometry()
        gmsh.model.geo.addVolume([gmsh.model.geo.addSurfaceLoop([s[1] for s in gmsh.model.getEntities(2)])])
        gmsh.model.geo.synchronize()
        gmsh.option.setNumber("Mesh.MeshSizeMax", h)
        gmsh.model.mesh.generate(3)
        ids, xyz, _ = gmsh.model.mesh.getNodes()
        k = np.zeros(int(ids.max()) + 1, int)
        k[ids.astype(int)] = np.arange(len(ids))
        V, T = xyz.reshape(-1, 3), k[gmsh.model.mesh.getElementsByType(4)[1].astype(int)].reshape(-1, 4)
    V, T = np.asarray(V, float), np.asarray(T, int)
    p = V[T]
    vol = np.linalg.det(p[:, 1:] - p[:, :1]) / 6
    e = [np.linalg.norm(p[:, i] - p[:, j], axis=1) for i in range(4) for j in range(i)]
    q = 6 * np.sqrt(2) * np.abs(vol) / np.sqrt(np.mean(np.square(e), 0)) ** 3
    print(f"{name:9} {path[-14:]:14} {time.perf_counter() - t:6.1f} s  {len(T):7} tets  volume {100 * (np.abs(vol).sum() / m.volume - 1):+.2f}%  shape worst {q.min():.3f} 1% {np.percentile(q, 1):.2f}")
except Exception as x:
    print(f"{name:9} {path[-14:]:14} {time.perf_counter() - t:6.1f} s  FAILED {type(x).__name__}: {str(x)[:140]}")
