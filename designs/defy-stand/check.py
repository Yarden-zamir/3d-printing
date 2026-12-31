"""Check every exported mesh, and that no two assembled parts occupy the same space."""
import trimesh, itertools, sys
from pathlib import Path
O=Path(__file__).resolve().parent/(sys.argv[1] if len(sys.argv)>1 else 'out')
bad=0
for f in sorted(O.glob('*.stl')):
    m=trimesh.load_mesh(f); ok=m.is_watertight and m.body_count==1; bad+=not ok
    print('ok ' if ok else 'BAD',f.name,[round(x,1) for x in m.extents],f'{m.volume/1000:.1f} cm3')
P={f.stem:trimesh.load_mesh(f) for f in (O/'assembly').glob('*.stl')}
for a,b in itertools.combinations(sorted(P),2):
    A,B=P[a],P[b]
    if (A.bounds[0]>B.bounds[1]).any() or (B.bounds[0]>A.bounds[1]).any(): continue
    v=trimesh.boolean.intersection([A,B],engine='manifold').volume
    if v<(30 if any(n.startswith(('grip-track','grip-side','grip-shoe')) for n in (a,b)) else 14 if 'plug' in a+b else 12) and any(n[:4] in ('foot','grip','plug') for n in (a,b)): continue   # rubber is a press fit
    if v>.5: bad+=1; print('CLASH',a,b,round(v,2))
mac=P['mac'].bounds; hit=[n for n in P if n[-2:] in('-L','-R') and trimesh.boolean.intersection([P[n],trimesh.creation.box(bounds=[[mac[0][0],mac[0][1],mac[0][2]],[mac[1][0],mac[1][1],400]])],engine='manifold').volume>.5]
print('parts over the laptop footprint:',hit or 'none')
d=[P[f'{n}-{s}'].bounds for n in ('defy','keys','palm') for s in 'L']
print('clear gap between halves',round(-2*max(x[1][0] for x in d),1),'mac clearance per side',round(P['mac'].bounds[0][0]-max(x[1][0] for x in d),1))
print('lowest point of a half above desk',round(P['defy-L'].bounds[0][2],1),'highest',round(P['keys-L'].bounds[1][2],1))
sys.exit(bad>0)
