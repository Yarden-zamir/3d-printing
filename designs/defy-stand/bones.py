"""Group BodyParts3D bones into rigid segments and find joint centers. python bones.py <folder with full.zip, bones.json> <out.npz>
Bones: BodyParts3D, (c) The Database Center for Life Science, CC Attribution 4.0 International. Posed for this animation.
Output axes: x to the subject's right, y forward, z up, millimeters, scaled to the ANSUR II median male stature."""
import sys, json, zipfile, re
import numpy as np
D, OUT = sys.argv[1:3]
info = json.load(open(D+'/bones.json')); z = zipfile.ZipFile(D+'/full.zip')
STATURE, SOFT = 1755., 12.     # ANSUR II median; skin and scalp above and below the bones
allz = [q for v in info.values() for q in (v[1][2], v[2][2])]
K = (STATURE-SOFT)/(max(allz)-min(allz)); print('scale %.4f' % K)
mesh = {}
for f, (n, *_ ) in info.items():
    if f == 'FJ3201': continue                      # the hyoid is listed twice
    v, t = [], []
    for l in z.read(f'isa_BP3D_4.0_obj_99/{f}.obj').decode().splitlines():
        if l.startswith('v '): v.append([float(q) for q in l.split()[1:4]])
        elif l.startswith('f '): i = [int(q.split('/')[0])-1 for q in l.split()[1:]]; t += [(i[0], i[k], i[k+1]) for k in range(1, len(i)-1)]
    v = np.array(v)*K; v[:, :2] *= -1               # turn to face +y; a half turn, so faces keep their winding
    mesh[n if n not in mesh else n+f] = (v, np.array(t))
ORD = 'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'.split()
FING = ['thumb', 'index finger', 'middle finger', 'ring finger', 'little finger']
def seg(n):
    s = 'L' if 'left' in n else 'R' if 'right' in n else ''
    toe = 'toe' in n
    if 'tooth' in n: return 'teeth'
    if 'intervertebral' in n:
        m = re.search(r'of (?:(\w+) )?(cervical|thoracic|lumbar)', n)
        if 'axis' in n: return 'dC2'
        if not m: return 'cart'                     # T12/L1, moves with the chest
        return f"d{m[2][0].upper()}{ORD.index(m[1])+1}" if m[2] != 'thoracic' else 'cart'
    if n == 'atlas': return 'C1'
    if n == 'axis': return 'C2'
    m = re.match(r'(\w+) (cervical|lumbar) vertebra', n)
    if m: return m[2][0].upper()+str(ORD.index(m[1])+1)
    if 'costal cartilage' in n: return 'cart'
    if re.search(r'thoracic|\brib\b|sternum|manubrium|scapula|clavicle|xiphoid', n): return 'chest'
    if 'hip bone' in n or n == 'sacrum' or 'coccy' in n: return 'pelvis'
    for k in ('humerus', 'ulna', 'radius', 'femur', 'patella'):
        if k in n: return k+s
    if 'tibia' in n or 'fibula' in n: return 'shank'+s
    if toe or re.search('foot|metatarsal|calcaneus|talus|cuboid|cuneiform', n): return 'foot'+s
    m = re.match(r'(proximal|middle|distal) phalanx of (left|right) (.*)', n)
    if m: return f"{'PMD'['pmd'.index(m[1][0])]}{FING.index(m[3])}{s}"
    if 'first metacarpal' in n: return 'M0'+s
    if re.search('metacarpal|capitate|hamate|lunate|pisiform|scaphoid|trapezi|trapezoid|triquetral', n): return 'hand'+s
    if 'hyoid' in n: return 'C4'
    return 'skull'
groups = {}
for n in mesh: groups.setdefault(seg(n), []).append(n)
for g in sorted(groups): print(g, len(groups[g]), end=' | ')
print(); print('skull:', groups['skull']); print('chest without rib/thoracic:', [n for n in groups['chest'] if 'rib' not in n and 'thoracic' not in n])
out = {}
for g, ns in groups.items():
    V, T, o = [], [], 0
    for n in ns: v, t = mesh[n]; V.append(v); T.append(t+o); o += len(v)
    out['v_'+g], out['f_'+g] = np.concatenate(V).astype('f4'), np.concatenate(T).astype('i4')
def sphere(p):                                      # least squares sphere, trimmed twice
    for _ in range(4):
        A = np.c_[2*p, np.ones(len(p))]; c = np.linalg.lstsq(A, (p**2).sum(1), rcond=None)[0]; r = (c[3]+c[:3]@c[:3])**.5
        e = abs(np.linalg.norm(p-c[:3], axis=1)-r); p = p[e <= np.quantile(e, .85)]
    return c[:3], r
def end(v, low, mm): z = v[:, 2]; return v[z < z.min()+mm] if low else v[z > z.max()-mm]
J = {}
for s, side in (('L', 'left'), ('R', 'right')):
    med = 1 if s == 'L' else -1                     # x direction from the limb to the midline
    h = mesh[f'{side} humerus'][0]; p = end(h, 0, 42); p = p[(p[:, 0]*med) > np.quantile(p[:, 0]*med, .5)]; J['shoulder'+s], r = sphere(p); print(s, 'humeral head r %.1f' % r, end=' ')
    e = end(h, 1, 28); a, b = e[np.argmax(e[:, 0]*med)], e[np.argmin(e[:, 0]*med)]
    q = end(h, 1, 14); J['elbow'+s] = np.array([q[:, 0].mean(), q[:, 1].mean(), q[:, 2].mean()+2]); J['elbowaxis'+s] = (b-a)/np.linalg.norm(b-a)
    J['radhead'+s] = end(mesh[f'{side} radius'][0], 0, 8).mean(0); J['ulnhead'+s] = end(mesh[f'{side} ulna'][0], 1, 14).mean(0)
    J['wrist'+s] = (mesh[f'{side} lunate'][0].mean(0)+mesh[f'{side} capitate'][0].mean(0))/2
    f = mesh[f'{side} femur'][0]; p = end(f, 0, 45); p = p[(p[:, 0]*med) > np.quantile(p[:, 0]*med, .6)]; J['hip'+s], r = sphere(p); print('femoral head r %.1f' % r)
    J['knee'+s] = end(f, 1, 40).mean(0); J['ankle'+s] = end(mesh[f'{side} talus'][0], 0, 14).mean(0)
    J['mc1'+s] = end(mesh[f'{side} first metacarpal bone'][0], 0, 7).mean(0)
    J['k0'+s] = end(mesh[f'{side} first metacarpal bone'][0], 1, 8).mean(0)
    for i in range(1, 5): J[f'k{i}{s}'] = end(mesh[f'{side} {ORD[i]} metacarpal bone'][0], 1, 10).mean(0)
    for i, g in enumerate(FING):
        J[f'p{i}{s}'] = end(mesh[f'proximal phalanx of {side} {g}'][0], 1, 6).mean(0)
        if i: J[f'd{i}{s}'] = end(mesh[f'middle phalanx of {side} {g}'][0], 1, 4).mean(0)
        J[f't{i}{s}'] = end(mesh[f'distal phalanx of {side} {g}'][0], 1, 2).mean(0)
for g in groups:
    if g[0] == 'd' and g[1] in 'CL': J[g] = out['v_'+g].mean(0)
hip = out['v_pelvis']; J['ischium'] = hip[np.argmin(hip[:, 2])]
J['orbit'] = np.array([0, *(mesh['left zygomatic bone'][0].mean(0)[1:] + [18*K, 12*K])])
for k, v in J.items(): out['j_'+k] = np.array(v)
np.savez_compressed(OUT, **out)
d = lambda a, b: np.linalg.norm(J[a]-J[b])
print('humerus %.0f forearm %.0f hand to tip %.0f femur %.0f shank %.0f' % (d('shoulderL', 'elbowL'), d('elbowL', 'wristL'), d('wristL', 'k2L')+d('k2L', 'p2L')+d('p2L', 'd2L')+d('d2L', 't2L'), d('hipL', 'kneeL'), d('kneeL', 'ankleL')))
print({k: np.round(v, 0).tolist() for k, v in J.items() if k[-1] != 'R'})
