import bpy, sys
SET=sys.argv[1] if len(sys.argv)>1 else 'desk'   # desk, raised or packed
from math import radians
from pathlib import Path
from mathutils import Vector
O=Path(__file__).resolve().parent/'out'
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
def mat(n,c,r=.5,m=0,a=1):
    x=bpy.data.materials.new(n); x.use_nodes=True; b=x.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=m; b.inputs['Alpha'].default_value=a
    return x
M={'bar':mat('bar',(.02,.12,.5)),'frame':mat('frame',(.95,.32,.02)),'saddle':mat('saddle',(.03,.42,.38)),
   'defy':mat('defy',(.06,.06,.07)),'keys':mat('keys',(.5,.5,.52)),'palm':mat('palm',(.03,.03,.035),.8),'wedge':mat('wedge',(.75,.08,.35)),'stud':mat('stud',(.7,.7,.72)),'plug':mat('plug',(.02,.02,.02),.9),'foot':mat('foot',(.02,.02,.02),.9),'grip':mat('grip',(.02,.02,.02),.9),'pin':mat('pin',(.75,.05,.12)),'pouch':mat('pouch',(.45,.5,.55)),'riser':mat('riser',(.95,.62,.05)),'tray':mat('tray',(.3,.32,.36)),'mac':mat('mac',(.55,.56,.58),.35,.6)}
for f in ((O if SET=='desk' else O/SET)/'assembly').glob('*.stl'):
    bpy.ops.wm.stl_import(filepath=str(f)); o=bpy.context.object; o.data.materials.clear(); o.data.materials.append(M[f.stem.split('-')[0]])
bpy.ops.mesh.primitive_plane_add(size=6000,location=(0,0,-.05)); bpy.context.object.data.materials.append(mat('desk',(.78,.76,.73),.8))
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.8,.85,1,1); w.node_tree.nodes['Background'].inputs[1].default_value=.5
l=bpy.data.lights.new('s','AREA'); l.energy=2.2e7; l.size=700; lo=bpy.data.objects.new('s',l); S.collection.objects.link(lo); lo.location=(-500,-700,1100); lo.rotation_euler=(Vector((0,-100,0))-lo.location).to_track_quat('-Z','Y').to_euler()
S.render.engine='CYCLES'; S.cycles.samples=48; S.cycles.use_denoising=True; S.render.resolution_x,S.render.resolution_y=1400,760; S.view_settings.view_transform='Standard'
def shot(name,loc,at,lens,hide=()):
    for o in S.objects:
        if o.type=='MESH': o.hide_render=any(o.name.startswith(h) for h in hide)
    c=bpy.data.cameras.new('c'); c.lens=lens; c.clip_end=9000; co=bpy.data.objects.new('c',c); S.collection.objects.link(co); co.location=loc
    co.rotation_euler=(Vector(at)-co.location).to_track_quat('-Z','Y').to_euler(); S.camera=co
    S.render.filepath=str(O/name); bpy.ops.render.render(write_still=True)
if SET=='desk':
    shot('view-desk.png',(0,-1000,620),(0,-110,25),45)
    shot('view-structure.png',(-520,-760,420),(-60,-105,20),45,('defy','keys','palm','mac'))
    shot('view-top.png',(0,-75,1150),(0,-74.9,0),45)
elif SET=='raised':
    # Show the laptop open, at the 120 degree hinge angle the lean needs.
    import math; from mathutils import Matrix
    e=math.radians(15); m=bpy.data.objects['mac']; bpy.context.view_layer.update()
    bpy.ops.mesh.primitive_cube_add(size=1); q=bpy.context.object; q.data.transform(Matrix.Translation((0,0,124))@Matrix.Diagonal((355.7,4.8,248.1,1)))
    l=math.radians(8); hy=-20+248.1*math.cos(l)-15*math.sin(l); hz=210+15*math.cos(l)
    q.matrix_world=Matrix.Translation((0,hy,hz))@Matrix.Rotation(-e,4,'X'); q.data.materials.append(M['mac']); q.name='mac-lid'
    shot('view-raised.png',(-620,-1150,520),(0,20,190),45)
    shot('view-raised-structure.png',(-520,-700,430),(0,40,85),45,('defy','keys','palm','mac'))
    shot('view-raised-back.png',(700,1050,430),(0,60,185),45)
else:
    shot('view-packed.png',(-330,-420,420),(123,105,20),50)
    shot('view-packed-tray.png',(-330,-420,420),(123,105,15),50,('riser-tie','riser-shelf','frame','wedge'))
