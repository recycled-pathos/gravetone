"""GRAVETONE models. blender -b --factory-startup -P tools/make_models.py -- [names...]
Blender: Z up, models face -Y  =>  three.js: Y up, facing +Z."""
import bpy, bmesh, sys, os, math, random, traceback
from math import sin, cos, pi, tau
from mathutils import Vector as V, Matrix as M, noise
from mathutils.bvhtree import BVHTree
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'models')
PARTS = []

# ---------- materials: name -> (colour, rough, metal, emission, strength, kind)
MATS = {
 'stone':   ((.34,.35,.34), .92, 0, None, 0, 'stone'),
 'stone_d': ((.20,.21,.215), .9, 0, None, 0, 'stone'),
 'marble':  ((.52,.53,.50), .75, 0, None, 0, 'stone'),
 'carve':   ((.035,.04,.038), 1, 0, None, 0, 'plain'),
 'slate':   ((.10,.115,.13), .7, 0, None, 0, 'stone'),
 'bark':    ((.085,.072,.062), .95, 0, None, 0, 'bark'),
 'timber':  ((.13,.09,.06), .85, 0, None, 0, 'wood'),
 'walnut':  ((.20,.085,.035), .38, 0, None, 0, 'wood'),
 'iron':    ((.075,.075,.08), .55, .8, None, 0, 'iron'),
 'rust':    ((.27,.19,.15), .62, .75, None, 0, 'iron'),
 'brass':   ((.72,.46,.17), .3, 1, None, 0, 'metal'),
 'copper':  ((.75,.31,.16), .33, 1, None, 0, 'metal'),
 'bronze':  ((.55,.30,.12), .36, 1, None, 0, 'metal'),
 'silver':  ((.80,.84,.88), .25, 1, None, 0, 'metal'),
 'gold':    ((1.,.66,.22), .2, 1, None, 0, 'metal'),
 'steel':   ((.42,.43,.45), .38, 1, None, 0, 'metal'),
 'cloth':   ((.60,.60,.56), .95, 0, None, 0, 'cloth'),
 'wire':    ((.22,.06,.045), .95, 0, None, 0, 'plain'),
 'skin':    ((.62,.61,.55), .7, 0, None, 0, 'cloth'),
 'bone':    ((.74,.66,.49), .6, 0, None, 0, 'bone'),
 'enamel':  ((.86,.80,.64), .28, 0, None, 0, 'bone'),
 'ivory':   ((.80,.74,.58), .45, 0, None, 0, 'plain'),
 'black':   ((.012,.012,.014), .5, 0, None, 0, 'plain'),
 'gem':     ((.32,.008,.03), .04, .1, (.35,.0,.02), .12, 'flat'),
 'window':  ((.9,.45,.12), .4, 0, (1,.48,.13), 5, 'flat'),
 'flame':   ((1,.7,.3), .5, 0, (1,.55,.16), 9, 'flat'),
 'moonsilver':((.62,.565,.855), .2, 1, None, 0, 'metal'),
 'gem_moon':((.485,.371,1), .1, 0, (.485,.371,1), 3, 'flat'),
 'rune':    ((.485,.371,1), .4, 0, (.485,.371,1), 4, 'flat'),
 'glass':   ((.95,.75,.45), .08, 0, (1,.5,.15), .25, 'glass'),
}
def mat(n):
    m = bpy.data.materials.get(n)
    if m: return m
    c, r, me, em, es, k = MATS[n]
    m = bpy.data.materials.new(n); m.use_nodes = True
    b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Roughness'].default_value = r
    b.inputs['Metallic'].default_value = me
    if em:
        b.inputs['Emission Color'].default_value = (*em, 1)
        b.inputs['Emission Strength'].default_value = es
    if k == 'glass':
        b.inputs['Alpha'].default_value = .22
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    return m

# ---------- primitives (every one appends an object to PARTS)
def add_bm(bm, mt, mx=None, name='p'):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return add_me(me, mt, mx)
def add_me(me, mt, mx=None):
    o = bpy.data.objects.new('p', me); bpy.context.collection.objects.link(o)
    me.materials.clear(); me.materials.append(mat(mt))
    if mx is not None: me.transform(mx)
    PARTS.append(o); return o
def T(x=0,y=0,z=0): return M.Translation((x,y,z))
def R(a, ax): return M.Rotation(a, 4, ax)
def S(x,y,z): return M.Diagonal((x,y,z,1))
def aim(d): return V(d).to_track_quat('Z','Y').to_matrix().to_4x4()

def box(sx,sy,sz,mt,mx=None,bev=0,seg=1,cuts=0,taper=1):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = V((v.co.x*sx*k, v.co.y*sy*k, v.co.z*sz))
    if bev: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=seg, affect='EDGES', profile=.6)
    if cuts: bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    return add_bm(bm, mt, mx)
def grid(nu, nv, f, mt, closeu=True, capv=False, mx=None):
    """f(u 0..1, v 0..1)->Vector"""
    bm = bmesh.new(); rows = []
    for j in range(nv+1):
        rows.append([bm.verts.new(f(i/nu, j/nv)) for i in range(nu if closeu else nu+1)])
    n = nu
    for j in range(nv):
        for i in range(n):
            i2 = (i+1) % nu if closeu else i+1
            bm.faces.new((rows[j][i], rows[j][i2], rows[j+1][i2], rows[j+1][i]))
    if capv:
        bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return add_bm(bm, mt, mx)
def lathe(prof, mt, seg=24, mx=None, cap=False):
    n = len(prof)-1
    def f(u,v):
        r,z = prof[round(v*n)]; return V((cos(u*tau)*r, sin(u*tau)*r, z))
    return grid(seg, n, f, mt, True, cap, mx)
def tube(pts, rad, mt, sides=8, mx=None, flat=1, wob=None, closed=False, phase=0):
    pts = [V(p) for p in pts]; n = len(pts)
    if not hasattr(rad,'__len__'): rad = [rad]*n
    bm = bmesh.new(); rows = []; up = None
    for i,p in enumerate(pts):
        a = pts[(i-1)%n] if closed else pts[max(i-1,0)]; b = pts[(i+1)%n] if closed else pts[min(i+1,n-1)]
        t = (b-a).normalized()
        if up is None: up = t.orthogonal().normalized() if abs(t.z)>.95 else V((0,0,1)).cross(t).normalized()
        up = (up - t*up.dot(t)).normalized(); w = t.cross(up)
        rows.append([bm.verts.new(p + (up*cos(k/sides*tau+phase) + w*sin(k/sides*tau+phase)*flat)*rad[i]*(wob(i/n,k/sides) if wob else 1)) for k in range(sides)])
    for i in range(n if closed else n-1):
        for k in range(sides):
            k2=(k+1)%sides; bm.faces.new((rows[i][k],rows[i][k2],rows[(i+1)%n][k2],rows[(i+1)%n][k]))
    if not closed:
        bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1])
    return add_bm(bm, mt, mx)
def torus(R0, r, mt, mx=None, seg=28, sides=8, flat=1):
    return tube([(cos(i/seg*tau)*R0, sin(i/seg*tau)*R0, 0) for i in range(seg)], r, mt, sides, mx, flat, closed=True)
def ball(r, mt, mx=None, sub=2):
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r); return add_bm(bm, mt, mx)
def poly(outline, th, mt, mx=None, holes=(), bev=0, grid_s=0):
    """2D outline in XZ extruded along Y, holes allowed. Front at -Y."""
    cu = bpy.data.curves.new('c','CURVE'); cu.dimensions='2D'; cu.fill_mode='BOTH'
    cu.extrude = max(th/2-bev, 0); cu.bevel_depth = bev; cu.bevel_resolution = 0; cu.offset = -bev
    for ol in [outline,*holes]:
        s = cu.splines.new('POLY'); s.points.add(len(ol)-1); s.use_cyclic_u = True
        for p,q in zip(s.points, ol): p.co = (q[0], q[1], 0, 1)
    o = bpy.data.objects.new('c', cu); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    if grid_s:
        xs=[p[0] for p in outline]; zs=[p[1] for p in outline]
        for lo,hi,ax in ((min(xs),max(xs),V((1,0,0))),(min(zs),max(zs),V((0,1,0)))):
            k = lo+grid_s
            while k < hi-.05:
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=ax*k, plane_no=ax, dist=1e-4); k += grid_s
    return add_bm(bm, mt, (mx or M()) @ R(pi/2,'X'))
def arch(cx, z0, w, h, n=6):
    """pointed gothic arch outline"""
    hw=w/2; spring=h-w*.9; spring=max(spring,h*.35); pts=[(cx-hw,z0),(cx+hw,z0)]
    rise=h-spring; r=(hw*hw+rise*rise)/(2*hw); a1=math.asin(min(1,rise/r))
    pts += [(cx+hw-r+r*cos(a1*i/n), z0+spring+r*sin(a1*i/n)) for i in range(n+1)]
    pts += [(cx-hw+r-r*cos(a1*i/n), z0+spring+r*sin(a1*i/n)) for i in range(n-1,-1,-1)]
    return pts
def arch_line(cx,z0,w,h,y,n=6):
    p=arch(cx,z0,w,h,n); return [(a,y,b) for a,b in p[1:]+p[:1]]
SERIF=None
def text(s, size, x, y, z, mt='carve', th=0):
    global SERIF
    if SERIF is None:
        import glob
        g=[p for k in ('LiberationSerif-Bold.','DejaVuSerif-Bold.','NotoSerif-Bold.','*Serif*Bold*') for p in glob.glob('/usr/share/fonts/**/'+k+'*tf',recursive=True)]
        try: SERIF = bpy.data.fonts.load(g[0]) if g else False
        except Exception: SERIF=False
    cu=bpy.data.curves.new('t','FONT'); cu.body=s; cu.size=size; cu.align_x='CENTER'; cu.resolution_u=1; cu.extrude=th
    if SERIF: cu.font=SERIF
    o=bpy.data.objects.new('t',cu); bpy.context.collection.objects.link(o); bpy.context.view_layer.update()
    me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    return add_me(me, mt, T(x,y,z)@R(pi/2,'X'))

# ---------- processing
def join(objs):
    global PARTS
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs)>1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    PARTS = [p for p in PARTS if p not in objs or p is o] if False else [p for p in PARTS if p.name in bpy.data.objects] if False else PARTS
    return o
def fbm(p, s, o=3):
    v=0;a=1
    for i in range(o): v+=noise.noise(p*s)*a; s*=2.1;a*=.5
    return v
def stoneify(start, voxel, tris, amp, freq=5, mt='stone', chip=1):
    """fuse PARTS[start:] into one weathered stone"""
    objs = PARTS[start:]; del PARTS[start:]
    o = join(objs); me = o.data
    md=o.modifiers.new('r','REMESH'); md.mode='VOXEL'; md.voxel_size=voxel
    bpy.ops.object.modifier_apply(modifier='r'); me=o.data
    ns=[v.normal.copy() for v in me.vertices]; sd=V((random.random()*50,3,7))
    for v,n in zip(me.vertices,ns):
        k=fbm(v.co+sd,freq)*amp
        c=noise.noise((v.co+sd)*freq*1.7)
        if c>.38: k-=(c-.38)*amp*5*chip
        v.co += n*k
    n=len(me.polygons)*2
    if n>tris:
        md=o.modifiers.new('d','DECIMATE'); md.ratio=tris/n; bpy.ops.object.modifier_apply(modifier='d')
    o.data.materials.clear(); o.data.materials.append(mat(mt)); PARTS.append(o); return o
def warp(o, f):
    for v in o.data.vertices: v.co = f(v.co)
def paint(o, ground, ao_dist, up_moss=.5):
    me=o.data; me.calc_loop_triangles(); bm=bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    tree=BVHTree.FromBMesh(bm); rnd=random.Random(1)
    dirs=[V((rnd.gauss(0,1),rnd.gauss(0,1),rnd.gauss(0,1))).normalized() for _ in range(14)]
    zs=[v.co.z for v in bm.verts]; z0=min(zs); H=max(zs)-z0
    kinds=[MATS[m.name][5] for m in me.materials]
    at=me.color_attributes.new('Color','FLOAT_COLOR','POINT'); me.color_attributes.active_color=at
    for v in bm.verts:
        k=kinds[v.link_faces[0].material_index] if v.link_faces else 'plain'
        if k in('flat','glass'): at.data[v.index].color=(1,1,1,1); continue
        n=v.normal; p=v.co; hit=0
        for d in dirs:
            if d.dot(n)<0: d=-d
            h=tree.ray_cast(p+n*ao_dist*.02, d, ao_dist)
            if h[0] is not None: hit+=1-h[3]/ao_dist*.6
        ao=1-.8*hit/len(dirs)
        cv=0
        for e in v.link_edges:
            d=e.other_vert(v).co-p
            if d.length>1e-6: cv-=n.dot(d.normalized())
        cv=cv/max(1,len(v.link_edges)); wear=max(0,min(1,(cv-.12)*2.5))
        g=fbm(p/ao_dist,1.3); fine=noise.noise(p/ao_dist*7)
        c=V((1,1,1))
        if k=='stone':
            c*=1+.35*g+.18*fine; c=c.lerp(V((1.5,1.5,1.45)),wear*.5)
            h=p.z-z0
            moss=max(0,min(1,(1-h/ground)*1.1+.55*g))if h<ground*1.5 else 0
            moss=max(moss,max(0,n.z-.35)*up_moss*(.8+1.8*g))
            c=c.lerp(V((.42,.60,.24)),max(0,min(.9,moss)))
            st=noise.noise(V((p.x*9/max(ao_dist*3,.5),p.y*9/max(ao_dist*3,.5),p.z*.7)))
            if st>.1 and abs(n.z)<.5: c*=1-min(.45,(st-.1)*1.3)
        elif k=='bark':
            c*=1+.5*g+.3*fine
            c=c.lerp(V((.7,1.25,.45)),max(0,min(.8,(1-p.z/1.6)*.7+.5*g if p.z<1.8 else n.z*.4*g)))
            c=c.lerp(V((1.7,1.7,1.7)),max(0,p.z/7-.45)*.6)
        elif k=='wood': c*=1+.3*noise.noise(V((p.x*40,p.y*40,p.z*4))/max(1,ao_dist*8))+.2*g; c+=V((.35,.3,.25))*wear
        elif k=='iron': c=c.lerp(V((2.1,.95,.45)),max(0,min(.85,.35+g*1.3+fine*.5))); c+=V((.7,.7,.7))*wear
        elif k=='metal': c=V((1,1,1))*(.92+.12*g); c=c.lerp(V((.45,.42,.38)),max(0,min(.6,(1-ao)*1.0+max(0,g)*.12))); c+=V((.15,.15,.15))*wear
        elif k=='cloth': c*=.95+.2*g; c=c.lerp(V((.35,.36,.30)),max(0,min(.85,(1-(p.z-z0)/(H*.5))*.8+.3*g))); c+=V((.2,.2,.2))*wear
        elif k=='bone': c*=1+.2*g; c=c.lerp(V((.5,.36,.2)),max(0,min(.8,(1-ao)*1.3+.4*g)))
        a=ao**1.25 if k!='metal' else ao**.7
        at.data[v.index].color=(*[max(0,min(1,x*a*(.8 if k in('stone','bark','iron')else 1))) for x in c],1)
    bm.free()
def finish(name, objs=None, ground=.35, ao=.3, sharp=35, up_moss=.5, norm=False, target_h=None):
    objs=objs or PARTS; o=join(list(objs)); o.name=name; o.data.name=name
    if norm or target_h:
        c=[v.co for v in o.data.vertices]; lo=V([min(p[i] for p in c) for i in range(3)]); hi=V([max(p[i] for p in c) for i in range(3)])
        k=(target_h or 1)/(hi.z-lo.z)
        if norm: o.data.transform(S(k,k,k)@T(*(-(lo+hi)/2)))
        else: o.data.transform(S(k,k,k)@T(0,0,-lo.z))
    o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(sharp))
    paint(o,ground,ao,up_moss); return o
def export(name):
    tmp=os.path.join(OUT,'.'+name+'.tmp.glb')
    kw=dict(filepath=tmp,export_format='GLB',export_yup=True,export_apply=True,export_animations=False,export_cameras=False,export_lights=False,export_texcoords=False)
    props=bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    if 'export_vertex_color' in props: kw['export_vertex_color']='ACTIVE'
    if 'export_active_vertex_color_when_no_material' in props: kw['export_active_vertex_color_when_no_material']=True
    bpy.ops.export_scene.gltf(**kw); os.replace(tmp,os.path.join(OUT,name+'.glb'))

# ---------- graves
def ledge(w,d,h,z=0,mx=None): return box(w,d,h,'stone',(mx or M())@T(0,0,z+h/2))
def grave_cross():
    ledge(.78,.5,.2); ledge(.6,.36,.18,.18); ledge(.46,.26,.12,.35)
    fl=lambda s:[(-.085*s,0)]
    c=1.18; a=.09
    def arm(ang,L):
        poly([(-a,.0),(a,.0),(a*.85,L*.55),(a*1.7,L*.86),(a*.9,L*.93),(0,L),(-a*.9,L*.93),(-a*1.7,L*.86),(-a*.85,L*.55)],.15,'stone',T(0,0,c)@R(ang,'Y'))
    arm(0,.48);arm(pi/2,.4);arm(-pi/2,.4)
    poly([(-.125,.4),(.125,.4),(.085,1.2),(-.085,1.2)],.16,'stone')
    torus(.26,.045,'stone',T(0,0,c)@R(pi/2,'X'),seg=28,sides=6)
    ball(.085,'stone',T(0,-.06,c)@S(1,.7,1))
    stoneify(0,.016,2100,.011,6)
    text('AT REST',.07,0,-.137,.385); 
    warp(PARTS[0],lambda p:p); finish_lean(3,-2)
    finish('grave_cross')
def project():
    """press inscriptions onto the weathered stone surface"""
    st=[o for o in PARTS if o.data.materials[0].name in('stone','marble')]
    trees=[]
    for o in st:
        bm=bmesh.new(); bm.from_mesh(o.data); trees.append(BVHTree.FromBMesh(bm)); bm.free()
    for o in PARTS:
        if o.data.materials[0].name!='carve' or len(o.data.vertices)==12: continue
        for v in o.data.vertices:
            hs=[h[0].y for h in (t.ray_cast(V((v.co.x,-2,v.co.z)),V((0,1,0))) for t in trees) if h[0] is not None]
            if hs: v.co.y=min(hs)-.0035
def finish_lean(ry,rx):
    project()
    m=R(math.radians(ry),'Y')@R(math.radians(rx),'X')
    for o in PARTS: o.data.transform(m)
def inscription(y,z,w,top='SACRED',name='',lines=4):
    text(top,.085,0,y,z)
    if name: text(name,.06,0,y,z-.11)
    rnd=random.Random(len(top)+lines)
    for i in range(lines):
        ww=w*(.95-.3*rnd.random()); zz=z-.18-i*.062
        x=-ww/2
        while x<ww/2-.02:
            L=min(rnd.uniform(.03,.1),ww/2-x); poly([(x,zz),(x+L,zz),(x+L,zz+.011),(x,zz+.011)],.001,'carve',T(0,y)); x+=L+.018
def grave_round():
    w=.36; pts=[(-w,0),(w,0),(w,.78)]
    pts+=[(w-.05,.80)]+[(cos(a/10*pi)*.31,.82+sin(a/10*pi)*.31) for a in range(11)]+[(-w+.05,.80),(-w,.78)]
    poly(pts,.15,'stone'); 
    ledge(.9,.36,.13)
    # raised border + winged skull (death's head)
    tube([(-.3,-.08,.2),(-.3,-.08,.76)]+[(-cos(a/12*pi)*.255,-.08,.82+sin(a/12*pi)*.255) for a in range(13)]+[(.3,-.08,.76),(.3,-.08,.2)],.02,'stone',6)
    ball(.075,'stone',T(0,-.075,.90)@S(1,.6,1.1)); box(.075,.07,.07,'stone',T(0,-.085,.82))
    for s in(-1,1):
        for i in range(4): tube([(s*.06,-.08,.88-.012*i),(s*.14,-.085,.93-i*.035),(s*(.215-i*.02),-.075,.885-i*.03)],[.022,.024,.008],'stone',6)
    stoneify(0,.0125,2050,.006,7)
    for s in(-1,1): ball(.019,'carve',T(s*.028,-.122,.905)@S(1,.5,1.2),1)
    inscription(-.088,.62,.46,'HERE LIES','',4); finish_lean(-4,3); finish('grave_round')
def grave_slab():
    w=.37;pts=[(-w,0),(w,0),(w*.98,1.05),(w*.75,1.10),(w*.6,1.2),(w*.3,1.245),(0,1.34),(-w*.3,1.245),(-w*.6,1.2),(-w*.75,1.10),(-w*.98,1.05)]
    hole=arch(0,.24,.54,.92)
    poly(pts,.10,'stone',T(0,.03)); poly(pts,.05,'stone',T(0,-.035),holes=[hole]); ledge(.92,.38,.12)
    torus(.055,.014,'stone',T(0,-.06,1.21)@R(pi/2,'X'),12,6)
    stoneify(0,.0125,2000,.0055,6)
    inscription(-.028,.80,.42,'IN MEMORY','OF',6); finish_lean(5,-5); finish('grave_slab')
def grave_obelisk():
    ledge(.95,.95,.22);ledge(.76,.76,.2,.21);ledge(.56,.56,.5,.4);ledge(.68,.68,.09,.86);ledge(.6,.6,.06,.94)
    box(.44,.44,1.5,'stone',T(0,0,1.73),taper=.66); box(.29,.29,.2,'stone',T(0,0,2.57),taper=.04)
    lathe([(0,.0),(.1,.02),(.12,.09),(.06,.13),(.0,.14)],'stone',12,T(0,-.17,1.95)@R(pi/2,'X')@S(1,1,.5))
    for a in range(4):
        poly(arch(0,.0,.34,.38),.05,'stone',R(a*pi/2,'Z')@T(0,-.27,.44))
    stoneify(0,.022,2100,.012,4)
    text('REQUIESCAT',.052,0,-.315,.62); text('1861',.06,0,-.315,.54)
    finish_lean(2.5,1.5); finish('grave_obelisk',ground=.6)
def grave_broken():
    w=.38;poly([(-w,0),(w,0),(w,.42),(.27,.47),(.2,.60),(.08,.56),(-.05,.72),(-.2,.76),(-.28,.93),(-w,.97)],.15,'stone'); ledge(.92,.36,.14)
    stoneify(0,.014,1200,.008,7,chip=1.6)
    inscription(-.09,.38,.5,'ALAS','',1); finish_lean(-6,-4)
    n=len(PARTS)
    poly([(-w,.0),(-.25,-.03),(-.12,-.22),(.05,-.2),(.12,-.35),(.3,-.42),(w,-.5),(w,.1),(.3,.3),(.15,.4),(0,.43),(-.15,.4),(-.3,.3),(-w,.1)],.14,'stone',T(.32,-.42,.09)@R(.5,'Z')@R(-1.42,'X')@R(.2,'Y'))
    stoneify(n,.014,900,.008,7,chip=1.6)
    n=len(PARTS); box(.16,.13,.12,'stone',T(-.35,-.34,.05)@R(.6,'Z')); box(.1,.1,.09,'stone',T(-.18,-.45,.03)@R(1.1,'X')); stoneify(n,.016,250,.012,9)
    finish('grave_broken')

# ---------- draped figures
def interp(keys,z):
    if z>=keys[0][0]: return keys[0][1:]
    for a,b in zip(keys,keys[1:]):
        if z>=b[0]:
            t=(z-b[0])/(a[0]-b[0]); t=t*t*(3-2*t)*.5+t*.5
            return [q+(p-q)*t for p,q in zip(a[1:],b[1:])]
    return keys[-1][1:]
def g2(x,z,cx,cz,sx,sz): return math.exp(-((x-cx)/sx)**2-((z-cz)/sz)**2)
#      z     rx    ry    cy    fold
BODY=[(1.76,.004,.004,-.045,0),(1.745,.04,.05,-.045,0),(1.71,.07,.088,-.05,0),(1.65,.088,.112,-.06,.001),(1.57,.09,.116,-.07,.003),(1.50,.082,.108,-.07,.007),
 (1.44,.088,.10,-.055,.012),(1.39,.125,.105,-.035,.014),(1.33,.19,.12,-.02,.013),(1.25,.225,.135,-.01,.014),(1.0,.215,.15,0,.02),(.7,.24,.19,0,.032),(.35,.31,.26,.01,.05),(0,.40,.36,.02,.075)]
def fold(a,z,sd=0):
    q=a+.25*sin(z*3.1+sd)+.12*sin(a*2+z*5)
    f=sin(q*9+sd)+.6*sin(q*15+2+sd*2)+.35*sin(q*23+z*4)
    return (abs(f)**.8)*(1 if f>0 else -.8)
def drape(nu,nv,mt,z1,z0,face=True,sd=0,sc=1,off=0):
    def f(u,v):
        # denser sampling at head
        z=(z1+(1.40-z1)*(v/.5)**1.1 if v<.5 else 1.40+(z0-1.40)*((v-.5)/.5)**1.25); a=(u-.25)*tau-.45*sin((u-.0)*tau)*max(0,min(1,(z-1.3)/.2))   # u=0 front (-Y)
        rx,ry,cy,fo=interp(BODY,z); r=1
        x=cos(a)*(rx+off); y=sin(a)*(ry+off); fd=fold(a,z,sd)*fo
        ln=math.hypot(cos(a),sin(a)); x+=cos(a)*fd; y+=sin(a)*fd
        if z<.08: x*=1+.25*(.08-z); y*=1+.25*(.08-z)
        if face and sin(a)<-.1 and z>1.4:
            d=0
            for s in(-1,1): d+=.042*g2(x,z,s*.035,1.630,.021,.018)+.017*g2(x,z,s*.050,1.562,.020,.032)
            d+=.036*g2(x,z,0,1.538,.017,.026); d-=.024*g2(x,z,0,1.600,.011,.026)
            d-=.010*g2(x,z,0,1.505,.03,.014); d-=.007*(g2(x,z,.036,1.665,.03,.009)+g2(x,z,-.036,1.665,.03,.009))
            y+=d
            y-=.004*sin(x*90)*max(0,(1.56-z)/.12)
        return V((x,y,z))*sc
    return grid(nu,nv,f,mt)
def hand(w,sgn,d,mt,sc=1,curl=.5):
    """w wrist pos, fingers along d (blender -Y ish), palm down"""
    m=T(*w)@aim(d)@R(sgn*.35,'Z')
    def P(x,y,z): return (m@V((x*sgn*sc,y*sc,z*sc)))
    tube([P(0,0,-.10),P(0,0,-.02),P(0,.002,.03),P(0,.003,.07),P(0,.0,.095)],[.019*sc,.018*sc,.03*sc,.037*sc,.03*sc],mt,8,flat=.45)
    for i,(x,L) in enumerate(((-.028,.095),(-.010,.115),(.010,.108),(.027,.085))):
        sp=x*.55; c=curl*(1+.25*i)
        p=[(x,0,.08),(x+sp*.5,-.004,.08+L*.42),(x+sp*.9,-.004-L*.18*c,.08+L*.74),(x+sp*1.1,-.004-L*.5*c,.08+L*1.02),(x+sp*1.15,-.004-L*.68*c,.08+L*1.14)]
        tube([P(*q) for q in p],[.0092*sc,.0085*sc,.0082*sc,.006*sc,.002*sc],mt,6)
    p=[(-.024,-.004,.02),(-.052,-.012,.055),(-.064,-.022,.09),(-.066,-.034,.118)]
    tube([P(*q) for q in p],[.012*sc,.010*sc,.008*sc,.0025*sc],mt,6)
def sleeve(sh,el,wr,mt,hang=.16,n=11,sides=14,sd=0):
    sh,el,wr=V(sh),V(el),V(wr); bm=bmesh.new(); rows=[]
    for i in range(n+1):
        t=i/n; p=sh.lerp(el,t).lerp(el.lerp(wr,t),t); dr=(el.lerp(wr,t)-sh.lerp(el,t)).normalized()
        side=dr.cross(V((0,0,1))).normalized(); up=side.cross(dr)
        r=(.05+.045*min(1,t*3.5))-.05*t+.008*sin(t*9+sd); h=hang*t**1.6
        row=[]
        for k in range(sides):
            a=k/sides*tau; c,s=cos(a),sin(a)
            q=p+side*c*r*(1+.12*sin(a*3+t*7+sd))+up*s*r
            if s<0: q+=V((0,0,-1))*h*(-s)**1.3 ; q+=side*(-c*r*.35*(-s))+ side*.020*sin(t*19+sd+s*2)*(-s)**.7
            if i==n and s<0: q+=dr*.03*sin(a*7)
            row.append(bm.verts.new(q))
        rows.append(row)
    for i in range(n):
        for k in range(sides): k2=(k+1)%sides; bm.faces.new((rows[i][k],rows[i][k2],rows[i+1][k2],rows[i+1][k]))
    row=[bm.verts.new(v.co.lerp(wr-(wr-el).normalized()*.05,.75)) for v in rows[-1]]
    for k in range(sides): k2=(k+1)%sides; bm.faces.new((rows[-1][k],rows[-1][k2],row[k2],row[k]))
    bm.faces.new(row); return add_bm(bm,mt)
def hood(nu,nv,mt,sd=3):
    """outer mantle: over the head, open at the front, falling past the shoulders"""
    def f(u,v):
        z=1.79-(1.79-.86)*v**1.25; w=min(1,max(0,(1.755-z)/.09))**.7
        op=.62*w+.25*max(0,1.35-z)+.05*sin(z*13)*w     # half opening angle at front
        a=-pi/2+op+(tau-2*op)*u
        rx,ry,cy,fo=interp(BODY,z-.022); e=.022*min(1,(1.79-z)/.03)+.012*(1.79-z); fd=fold(a,z,sd)*(fo*1.5+.002); e+=.035*max(0,min(1,(1.36-z)/.14))
        edge=max(0,1-min(u,1-u)*nu/2.5)
        x=cos(a)*(rx+e)+cos(a)*fd; y=cy+sin(a)*(ry+e)+sin(a)*fd-edge*.035*w
        x*=1-edge*.05
        zz=z-(.05*sin(a*5)+.03*sin(a*11+1))*max(0,(v-.8)/.2)
        return V((x,y,zz))
    o=grid(nu,nv,f,mt,closeu=False); return o
def caller():
    drape(72,45,'cloth',1.759,0)
    hood(44,20,'cloth')
    for s in(-1,1):
        w=(s*.17,-.47,1.17+s*.05)
        sleeve((s*.10,.02,1.25),(s*.31,-.17,1.05),w,'cloth',.26,sd=s)
        hand(w,s,(-s*.12,-1,.22+s*.06),'skin',1.12,.6)
    # shroud binding cord
    o=finish('caller',ao=.16,sharp=70); at=o.data.color_attributes['Color']
    for v,c in zip(o.data.vertices,at.data):   # shadowed hollows beneath the veil
        x,y,z=v.co
        if y<-.1 and z>1.45 and abs(x)<.09:
            k=max(g2(x,z,.035,1.63,.022,.019),g2(x,z,-.035,1.63,.022,.019),g2(x,z,0,1.538,.018,.027),.35*g2(x,z,.05,1.56,.02,.03),.35*g2(x,z,-.05,1.56,.02,.03))
            c.color=(*[q*(1-.86*k) for q in c.color[:3]],1)
def grave_angel():
    ledge(.95,.8,.2);ledge(.76,.62,.38,.18);ledge(.86,.7,.08,.54)
    drape(40,40,'stone',1.759,0,True,1,.80); PARTS[-1].data.transform(T(0,0,.6))
    for s in(-1,1):
        tube([(s*.15,.0,1.62),(s*.19,-.10,1.42),(s*.10,-.20,1.47),(s*.02,-.20,1.60)],[.07,.065,.05,.03],'stone',8)
        tube([(s*.02,-.2,1.58),(s*.012,-.215,1.70)],[.028,.012],'stone',6)
        for i in range(9):
            t=i/8; root=V((s*(.07+.10*t),.14,1.62+.10*t)); tip=V((s*(.24+.36*t**.8),.26-.04*t,1.0+1.02*t**1.5))
            mid=root.lerp(tip,.5)+V((s*.16*t+.02*s,.05,.16*t+.02))
            tube([root,mid,mid.lerp(tip,.6)+V((s*.03,0,0)),tip],[.05,.058,.05,.012],'stone',6,flat=.5)
        tube([(s*.05,.13,1.55),(s*.17,.17,1.80),(s*.36,.21,2.02),(s*.55,.21,2.06)],[.05,.055,.05,.03],'stone',6)
    stoneify(0,.0165,2500,.006,6,'marble',.5)
    text('SHE SLEEPS',.075,0,-.322,.36); finish_lean(-2,1); finish('grave_angel',ground=.6,ao=.25,sharp=60)

# ---------- trees
def tree(name,seed,H,lean,spread):
    rnd=random.Random(seed)
    SEG=(11,6,4,3,2);SID=(11,7,5,4,3)
    def br(p,d,L,r,lv):
        n=SEG[lv]; pts=[p.copy()];rs=[r]; st=L/n; dirs=[d.copy()]
        for i in range(n):
            j=(.13,.36,.42,.45,.4)[lv]
            d=(d+V((rnd.uniform(-j,j),rnd.uniform(-j,j),rnd.uniform(-j,j)+(.06 if lv<3 else -.05)))).normalized()
            p=p+d*st; pts.append(p.copy()); dirs.append(d.copy()); rs.append(max(.0065,r*(1-(.86 if lv==0 else .82)*((i+1)/n)**(1.3 if lv==0 else 1))))
        if lv==0:
            a0=rnd.random()*6
            tube(pts,rs,'bark',SID[lv],wob=lambda t,u:1+max(0,.22-t)*4.2*(.45+.55*sin(u*tau*4+a0))+.16*sin(u*tau*3+t*9)+.1*noise.noise(V((t*16,u*5,seed))))
        else: tube(pts,rs,'bark',SID[lv])
        if lv==4: return
        k=(6,3,3,2)[lv]
        for c in range(k):
            t=(.38+.6*(c+rnd.random()*.6)/k) if lv==0 else .3+.68*(c+rnd.random()*.7)/k
            i=min(n,max(1,round(t*n))); az=(c*2.4+rnd.random()*.8+seed)
            o=dirs[i].orthogonal().normalized(); o.rotate(M.Rotation(az,3,dirs[i])); 
            cd=(dirs[i]*(.55 if lv else .5)+o*spread+V((0,0,.12))).normalized()
            br(pts[i],cd,L*(rnd.uniform(.42,.6) if lv==0 else rnd.uniform(.5,.72)),rs[i]*rnd.uniform(.55,.72),lv+1)
    br(V((0,0,-.1)),V((lean,.05,1)).normalized(),H*.72,.27,0)
    for i in range(6):
        a=i*tau/6+rnd.random()*.6; L=rnd.uniform(.5,.95)
        tube([(0,0,.3),(cos(a)*.24,sin(a)*.24,.14),(cos(a+.2)*L*.65,sin(a+.2)*L*.65,.03),(cos(a+.1)*L,sin(a+.1)*L,-.08)],[.12,.11,.06,.02],'bark',6)
    finish(name,ao=.5,sharp=60,target_h=None)
    o=PARTS[0]; z=max(v.co.z for v in o.data.vertices); k=H/z; o.data.transform(S(k,k,k))
def tree_a(): tree('tree_a',11,6.6,.18,.85)
def tree_b(): tree('tree_b',29,5.4,-.38,1.15)

# ---------- fence / lychgate / chapel
def spear(x,h,r=.011,mt='iron',y=0):
    tube([(x,y,0),(x,y,h-.1)],r,mt,6)
    lathe([(0,0),(.02,.005),(.022,.02),(.012,.03),(.028,.055),(.02,.09),(.0,.16)],mt,6,T(x,y,h-.12)@S(1,.6,1))
def scroll(cx,cz,r,mt,s=1,turns=1.4,th=.008,y=0):
    n=20;tube([(cx+s*cos(i/n*turns*tau)*r*(1-.8*i/n),y,cz+sin(i/n*turns*tau)*r*(1-.8*i/n)) for i in range(n+1)],th,mt,4)
def fence():
    for i in range(12):
        x=-1.1+i*.2; a=len(PARTS); spear(x,1.32 if i%2 else 1.18)
        if i in(3,8): 
            for o in PARTS[a:]: o.data.transform(T(x,0,.2)@R((.13 if i==3 else -.09),'Y')@R(.07,'X')@T(-x,0,-.2))
    for z in(.2,.86,1.02): box(2.4,.022,.035,'iron',T(0,0,z),.004)
    for i in range(11): torus(.066,.007,'iron',T(-1.0+i*.2,0,.94)@R(pi/2,'X'),12,4)
    for i in range(5):
        for s in(-1,1): scroll(-.8+i*.4+s*.045,.3,.045,'iron',s,1.2,.006)
    for x in(-1.2,1.2):
        box(.06,.06,1.42,'iron',T(x,0,.71),.008); lathe([(0,0),(.05,0),(.055,.02),(.025,.04),(.045,.08),(.045,.11),(.015,.15),(0,.2)],'iron',10,T(x,0,1.42)); box(.24,.24,.16,'stone',T(x,0,.06),.025,1,1)
    for o in PARTS: warp(o,lambda p:V((p.x,p.y+.03*sin(p.x*1.9)*p.z,p.z-.025*cos(p.x*1.4)*min(1,p.z))))
    finish('fence',ao=.12,ground=.25)
def lychgate():
    n=len(PARTS)
    for s in(-1,1): box(.5,1.7,.7,'stone',T(s*1.2,0,.33),.03); box(.6,1.8,.12,'stone',T(s*1.2,0,.73),.03)
    stoneify(n,.045,1700,.022,3)
    for s in(-1,1):
        for y in(-.65,.65):
            box(.17,.17,1.75,'timber',T(s*1.2,y,1.6),.018); 
            tube([(s*1.18,y,1.75),(s*.95,y,2.05),(s*.55,y,2.36)],.06,'timber',4,phase=pi/4)
        box(.16,2.1,.18,'timber',T(s*1.2,0,2.5),.015)
    for y in(-.65,.65):
        box(2.9,.17,.2,'timber',T(0,y,2.45),.018); box(.13,.13,.9,'timber',T(0,y,2.95),.015)
        for s in(-1,1): box(.13,.12,1.95,'timber',T(s*.72,y,2.92)@R(-s*.93,'Y'),.01)
    poly([(-.42,0),(.42,0),(.36,.1),(.18,.12),(0,.34),(-.18,.12),(-.36,.1)],.05,'timber',T(0,-.77,2.56))
    rnd=random.Random(4)
    for s in(-1,1):   # slate courses
        for r in range(7):
            for c in range(9):
                if rnd.random()<.06: continue
                t=r/6.6; x=s*(1.72-1.66*t); z=2.36+1.26*t+.05; y=-1.12+c*.27+(.13 if r%2 else 0)
                if y>1.15: continue
                box(.40,.25,.028,'slate',T(x,y+rnd.uniform(-.01,.01),z)@R(s*.65+rnd.uniform(-.05,.05),'Y')@R(rnd.uniform(-.06,.06),'Z'))
    tube([(0,-1.2,3.68),(0,-.4,3.66),(0,.4,3.65),(0,1.2,3.69)],.07,'slate',6)
    box(.05,.05,.42,'iron',T(0,-1.18,3.9)); box(.26,.05,.05,'iron',T(0,-1.18,3.96))
    # half-open gates
    for s,an in((-1,.95),(1,-.35)):
        a=len(PARTS)
        for i in range(6): box(.09,.03,1.0+.12*sin(i/5*pi),'timber',T(.1+i*.16,0,.68+.06*sin(i/5*pi)),.006)
        box(.95,.05,.09,'timber',T(.5,.03,.35)); box(.95,.05,.09,'timber',T(.5,.03,.98)); box(1.1,.04,.08,'timber',T(.5,.03,.66)@R(-.58,'Y'))
        for o in PARTS[a:]: o.data.transform(T(s*.95,-.3,0)@S(-s,1,1)@R(an if s<0 else -an,'Z')); o.data.flip_normals() if s>0 else 0
    finish('lychgate',ground=.6,ao=.5,up_moss=.6)
def jag(x0,x1,z0,z1,n,amp,rnd):
    return [(x0+(x1-x0)*i/n+rnd.uniform(-.1,.1)*(0<i<n), z0+(z1-z0)*i/n+(rnd.uniform(-amp,amp) if 0<i<n else 0)) for i in range(n+1)]
def chapel():
    rnd=random.Random(8); g=1.75; W=3.6; L0,L1=-5,6
    def buttress(x,y,h,ang,w=.6):
        m=T(x,y,0)@R(ang,'Z')
        poly([(0,0),(1.3,0),(1.15,h*.42),(.75,h*.5),(.7,h*.84),(0,h)],w,'stone',m,grid_s=g)
        box(.1,w+.1,.1,'stone',m@T(1.18,0,h*.42)); 
    # front gable
    win=arch(0,3.5,1.9,3.5); door=arch(0,0,1.7,2.7)
    poly([(-W,0),(W,0),(W,5.4),(.35,9.3),(-.35,9.3),(-W,5.4)],.6,'stone',T(0,L0),[win,door],grid_s=g)
    poly(arch(0,3.6,1.8,3.35),.06,'window',T(0,L0+.05))
    def molding(cx,z0,w,h,y,r,mx=M()): tube(arch_line(cx,z0,w,h,y),r,'stone_d',5,mx)
    molding(0,3.5,2.05,3.6,L0-.32,.12); molding(0,0,1.9,2.85,L0-.32,.15); molding(0,0,1.45,2.5,L0-.05,.1)
    for x in(-.3,.3): tube([(x,L0-.02,3.5),(x,L0-.02,5.6)],.055,'stone_d',5)
    for x in(-.6,0,.6): tube(arch_line(x,3.5,.6,2.2,L0-.02,4)[1:],.05,'stone_d',5)
    torus(.42,.055,'stone_d',T(0,L0-.02,6.08)@R(pi/2,'X'),14,5)
    for k in range(4): torus(.17,.035,'stone_d',T(cos(k*pi/2)*.2,L0-.02,6.08+sin(k*pi/2)*.2)@R(pi/2,'X'),8,4)
    for z in(4.1,4.7,5.3): tube([(-.92,L0-.01,z),(.92,L0-.01,z)],.018,'iron',4)
    for s in(-1,1):   # doors, one ajar
        poly([(p[0],p[1]) for p in arch(0,0,1.7,2.7) if p[0]*s>=-.01],.08,'timber',T(0,L0+.1) if s<0 else T(.85,L0+.1)@R(-.8,'Z')@T(-.85))
    for s in(-1,1): tube([(s*W,L0-.1,5.45),(s*.3,L0-.1,9.4)],.2,'stone_d',4,phase=pi/4)
    box(.16,.2,1.2,'stone_d',T(0,L0,10.0),.02); box(.75,.2,.16,'stone_d',T(0,L0,10.15),.02); torus(.24,.05,'stone_d',T(0,L0,10.15)@R(pi/2,'X'),12,4)
    box(7.5,.75,.18,'stone_d',T(0,L0,3.05)); box(7.5,.9,.5,'stone_d',T(0,L0,.2)) if False else None
    # side walls (local x runs along world y)
    Rz=lambda x:T(x,0,0)@R(pi/2,'Z')
    wins=[arch(y,1.7,1.0,2.9) for y in(-3.2,-.8,1.6,4.2)]
    poly([(L0,0),(L1,0)]+jag(L1,L0,4.6,5.4,9,.12,rnd),.55,'stone',Rz(W),wins,grid_s=g)
    top=[(L1,2.6),(5.2,3.0),(4.7,1.5),(3.6,1.3),(3.0,2.2),(2.5,4.6),(1.6,5.3),(L0,5.4)]
    poly([(L0,0),(L1,0)]+top,.55,'stone',Rz(-W),wins[:3],grid_s=g)
    for x,ws in((W,(-3.2,-.8,1.6,4.2)),(-W,(-3.2,-.8,1.6))):
        s=1 if x>0 else -1
        for y in ws:
            molding(y,1.7,1.12,3.0,-s*.3,.08,Rz(x)); tube([(x,y,1.7),(x,y,4.4)],.05,'stone_d',4)
    for y in(-4.6,-2,.4,2.9,5.6): buttress(W+.2,y,4.9,0)
    for y in(.4,2.9): buttress(-W-.2,y,4.4 if y<1 else 2.4,pi)
    buttress(W-.2,L0-.2,5,-pi/2)
    # broken back wall with great empty window
    poly([(-W,0),(W,0),(W,4.8),(2.6,5.7),(2.2,7.0),(1.5,6.9),(1.35,7.6),(1.28,6.6),(1.25,2.2),(-1.25,2.2),(-1.25,5),(-1.6,5.6),(-1.9,4.5),(-2.6,4.2),(-3.0,2.8),(-W,2.7)],.55,'stone',T(0,L1),grid_s=g)
    tube([(.42,L1,2.2),(.42,L1,4.4)],.08,'stone_d',5); tube([(-.42,L1,2.2),(-.42,L1,3.3)],.08,'stone_d',5)
    # rafters and a remaining strip of slates
    for i,y in enumerate((-4.2,-3,-1.8,-.6,.6,1.8,3.1,4.4)):
        for s in(-1,1):
            k=(1,1,1,1,.9,.55,1,.35)[i] if s>0 else (1,1,.95,.6,.45,0,.3,0)[i]
            if k: tube([(s*W,y,5.3),(s*W*(1-k),y+.05*i*(1-k),5.3+3.6*k)],.1,'timber',4,phase=pi/4)
    tube([(0,L0,8.95),(0,-1.5,8.9),(0,1.0,8.75)],.12,'timber',4)
    for s,y1 in((1,-.4),(-1,-2.3)):
        for r in range(8):
            t=r/8; y0=L0+.2; n=6
            for c in range(n):
                if rnd.random()<.07+.22*(c>3): continue
                ln=(y1-y0)/n; box(.62,ln*.97,.06,'slate',T(s*(W+.15-(W)*t-.2),y0+(c+.5)*ln,5.36+3.6*t+.1)@R(s*.79+rnd.uniform(-.04,.04),'Y'))
    # tower
    tx,ty,h=-5.35,-3.6,1.75
    tops=[[(h,12.2),(1.3,12.9),(.9,12.1),(.3,12.8),(-.4,11.7),(-1.1,12.6),(-h,13.6)],
          [(h,13.6),(1.2,14.0),(.6,13.2),(.2,13.6),(-.5,12.3),(-1.2,11.2),(-h,10.6)],
          [(h,10.6),(1.2,9.9),(.5,8.4),(-.2,8.8),(-.8,7.6),(-1.4,8.8),(-h,9.2)],
          [(h,9.2),(1.1,10.1),(.6,9.8),(-.1,10.9),(-.8,11.0),(-1.3,12.0),(-h,12.2)]]
    for k,tp in enumerate(tops):    # k=0 front, then clockwise seen from above
        m=T(tx,ty)@R(-k*pi/2,'Z')
        hs=[arch(-.62,8.2 if k<2 else 5.4,.75,2.4),arch(.62,8.2 if k<2 else 5.4,.75,2.4)] if k!=2 else []
        if k<2 or k==3: hs+=[arch(0,4.6 if k<2 else 2,.5,1.7)]
        poly([(-h,0),(h,0)]+tp,.5,'stone',m@T(0,-h+.25),hs,grid_s=g)
        for z in(3.05,7.5): box(2*h+.3,.3,.2,'stone_d',m@T(0,-h,z))
        for q in hs[:2]:
            if k<2: molding((q[0][0]+q[1][0])/2,q[0][1],.88,2.5,-h-.02,.08,m)
        zmax=(13.3,10.4,9.0,12.0)[k]    # quoins at the left corner of each face
        for i in range(int(zmax/.55)): box(.62 if i%2 else .42,.62 if not i%2 else .42,.46,'stone_d',m@T(-h+.14,-h+.14,.3+i*.55))
    buttress(tx-h,ty-h+.35,8.2,pi,.65); buttress(tx-h+.35,ty-h,8.2,-pi/2,.65); buttress(tx+h-.35,ty-h,7,-pi/2,.65)
    lathe([(0,0),(.22,.02),(.3,.0),(.42,.0),(.36,.12),(.28,.5),(.2,.6),(0,.64)],'bronze',12,T(tx,ty,9.3)); tube([(tx-1.6,ty,10),(tx+1.6,ty,10)],.1,'timber',4)
    for i in range(46):  # rubble
        side=rnd.random(); q=rnd.uniform(.18,.6)
        if side<.5: x,y=rnd.gauss(-W-.3,.8),rnd.gauss(4.2,1.1)
        elif side<.8: x,y=rnd.gauss(tx-.2,1.6),rnd.gauss(ty+h+1.0,.7)
        else: x,y=rnd.uniform(-7.5,5.5),L0-rnd.uniform(.9,2.4); 
        if side>=.8: q*=.55
        if side>=.8 and abs(x)<1.3: x+=3
        box(q*1.3,q,q*.75,'stone',T(x,y,q*.22)@R(rnd.random()*6,'Z')@R(rnd.uniform(-.5,.5),'X'),q*.12 if q>.36 else 0)
    for i in range(3): box(2.6-.4*i,.5,.16,'stone_d',T(0,L0-.95+.3*i,.08+.14*i),.03)
    for o in PARTS:
        if o.data.materials[0].name in('stone','stone_d'):
            warp(o,lambda p:p+V((noise.noise(p*.9),noise.noise(p*.9+V((9,0,0))),noise.noise(p*.9+V((0,9,0)))))*.07)
    finish('chapel',ground=1.6,ao=2.2,up_moss=.5)
    PARTS[0].data.transform(T(1.7,0,0))

# ---------- gear
def lantern():
    b='brass'
    lathe([(0,0),(.082,0),(.088,.008),(.085,.02),(.07,.028),(.072,.045),(.055,.055),(.03,.06),(0,.06)],b,24)
    lathe([(.0,.058),(.028,.058),(.03,.075),(.012,.085),(0,.086)],b,12)
    lathe([(.052,.06),(.066,.09),(.07,.14),(.062,.20),(.05,.225)],'glass',20)
    lathe([(0,.085),(.011,.092),(.0155,.108),(.012,.13),(.005,.152),(0,.168)],'flame',10)
    lathe([(.056,.222),(.076,.222),(.078,.232),(.06,.24),(.052,.262),(.036,.275),(.036,.30),(.05,.305),(.05,.315),(.02,.332),(.012,.345),(0,.345)],b,24)
    for i in range(12): ball(.0055,'black',R(i*tau/12,'Z')@T(.037,0,.288),1)
    for i in range(4):
        a=i*tau/4+pi/4; c,s=cos(a),sin(a); tube([(c*.074,s*.074,.03),(c*.084,s*.084,.09),(c*.086,s*.086,.16),(c*.073,s*.073,.228)],.0042,b,6)
    for z,r in((.10,.0795),(.175,.080)): torus(r+.004,.0028,b,T(0,0,z),28,5)
    tube([(.079*cos(t),0,.24+.155*sin(t)) if True else 0 for t in [pi*i/16 for i in range(17)]],.004,'iron',6)
    tube([(-.03,0,.395),(-.012,0,.397),(.012,0,.397),(.03,0,.395)],[.007,.0095,.0095,.007],'walnut',8)
    for s in(-1,1): ball(.008,b,T(s*.079,0,.24),1)
    finish('lantern',ao=.05,sharp=40)
def detector():
    tip=V((0,1.02,-.86)); a=V((0,.05,-.03)); d=(tip-a).normalized()
    m0=T(*a)@aim(d)
    L=(tip-a).length
    lathe([(0,-.32),(.013,-.32),(.0135,-.02),(.0165,-.015),(.0165,.02),(.0125,.03),(.0125,.55),(.017,.555),(.018,.575),(.017,.595),(.0105,.60),(.0105,L-.05),(.016,L-.045),(.016,L-.02),(.008,L)],'brass',14,m0)
    # turned walnut pistol grip + forearm cradle
    tube([(0,.055,-.03),(0,.03,-.045),(0,.012,-.085),(0,-.006,-.125),(0,-.018,-.15)],[.019,.021,.0185,.021,.016],'walnut',12,flat=1.25)
    lathe([(0,0),(.018,0),(.02,.005),(.015,.012),(0,.014)],'brass',12,T(0,-.018,-.150)@R(pi+.3,'X'))
    e=m0@V((0,0,-.30))
    grid(12,5,lambda u,v:V((cos(pi*(1+u))*.055,e.y+.02+(v-.5)*.10,e.z+.055+sin(pi*(1+u))*.05)),'walnut',closeu=False)
    for q in(-.045,.045): tube([(cos(pi*(1+u/10))*.056,e.y+.02+q,e.z+.055+sin(pi*(1+u/10))*.051) for u in range(11)],.003,'brass',5)
    # gauge box: tilted dial facing the player (toward -Y and up)
    mg=T(0,.135,-.028)@R(.75,'X')
    lathe([(0,-.022),(.03,-.022),(.043,-.012),(.044,.006),(.047,.008),(.047,.014),(.041,.016),(.040,.010),(0,.010)],'brass',26,mg)
    lathe([(0,.0112),(.0395,.0112)],'ivory',24,mg)
    for i in range(9):
        q=(i-4)*.27; box(.0016,.007 if i%2 else .010,.0008,'black',mg@R(-q,'Z')@T(0,.032,.0120))
    box(.0018,.036,.0014,'wire',mg@R(-.35,'Z')@T(0,.013,.0132)); ball(.004,'brass',mg@T(0,0,.0135),1)
    for q in(-1,1): lathe([(0,0),(.008,0),(.0085,.012),(.006,.015),(0,.015)],'brass',10,m0@T(q*.018,0,.21)@R(q*pi/2,'Y'))
    lathe([(.0135,.13),(.021,.13),(.021,.17),(.0135,.17)],'walnut',14,m0@T(0,0,.12))
    # cloth wrapped wire spiralling down the shaft
    n=70; tube([m0@V((cos(i/n*tau*7)*.0185,sin(i/n*tau*7)*.0185,.33+(L-.38)*i/n)) for i in range(n+1)],.0032,'wire',5)
    tube([m0@V((.0185,0,.33)),(.05,.21,-.10),(.055,.17,-.085),(.03,.145,-.05)],.0035,'wire',5)
    main=list(PARTS); obj=finish('detector',main,ao=.04,sharp=40)
    PARTS.clear()
    # coil, built around its own origin
    torus(.15,.0105,'walnut',seg=40,sides=8,flat=1.1)
    nT=30; seg=nT*7
    tube([((.15+cos(i/seg*tau*nT)*.0135)*cos(i/seg*tau),(.15+cos(i/seg*tau*nT)*.0135)*sin(i/seg*tau),sin(i/seg*tau*nT)*.0145) for i in range(seg)],.0046,'copper',4,closed=True)
    torus(.118,.0035,'copper',T(0,0,.004),32,6); torus(.182,.0045,'brass',seg=40,sides=6)
    for i in range(6):
        q=i*tau/6; tube([(cos(q)*.025,sin(q)*.025,.004),(cos(q)*.09,sin(q)*.09,.001),(cos(q)*.182,sin(q)*.182,0)],[.0055,.0038,.0055],'brass',6)
    lathe([(0,-.014),(.022,-.014),(.03,-.004),(.03,.006),(.018,.014),(.016,.03),(.01,.036),(0,.037)],'brass',18)
    c=finish('coil',list(PARTS),ao=.04,sharp=40)
    c.location=tip+V((0,.012,-.03)); c.parent=obj
def trowel():
    # points +Y (three -Z), origin at handle
    lathe([(0,-.065),(.012,-.064),(.0165,-.055),(.0155,-.03),(.0125,.0),(.015,.035),(.0135,.052),(.010,.056),(0,.057)],'walnut',14,R(-pi/2,'X'))
    lathe([(.0,.05),(.0125,.05),(.0125,.066),(.008,.07),(0,.07)],'brass',12,R(-pi/2,'X'))
    tube([(0,.06,0),(0,.085,0),(0,.10,-.012),(0,.118,-.022),(0,.14,-.022)],[.006,.006,.006,.0065,.004],'steel',8)
    ol=[(0,.12),(.028,.128),(.042,.145),(.040,.19),(.026,.245),(.008,.285),(0,.29)]; ol=ol+[(-x,y) for x,y in ol[-2:0:-1]]
    o=poly(ol,.0034,'steel',grid_s=.018); o.data.transform(R(-pi/2,'X')); warp(o,lambda p:V((p.x,-p.y if p.y<0 else p.y,(p.z if abs(p.z)<.01 else 0)-.026+5*p.x*p.x)))
    finish('trowel',ao=.03)

# ---------- items
def shell(rx,rz,d,mt,mx,front=True):
    n=36;prof=[(0,d),(.55,d*.92),(.8,d*.65),(.95,d*.25),(1,0),(1.03,-.01),(1,-.02),(.9,-.02),(.87,.012),(.0,.018)]
    def f(u,v):
        r,y=prof[round(v*9)]; return V((cos(u*tau)*r*rx,y,sin(u*tau)*r*rz))
    grid(n,9,f,mt,mx=mx)
    tube([(cos(i/n*tau)*rx*.985,-.018,sin(i/n*tau)*rz*.985) for i in range(n)],.014,mt,6,mx,closed=True)
    m=44; [ball(.0085,mt,mx@T(cos(i/m*tau)*rx*.915,-.022,sin(i/m*tau)*rz*.915),1) for i in range(m)] if front else 0
def item_locket():
    s='silver'; rx,rz=.21,.28
    mL=T(-.005,0,0)@R(.5,'Z')@T(-rx-.02,0,0); mR=T(.005,0,0)@R(-.5,'Z')@T(rx+.02,0,0)
    shell(rx,rz,.075,s,mL); shell(rx,rz,.075,s,mR)
    ov=lambda r:[(cos(i/28*tau)*rx*r,sin(i/28*tau)*rz*r) for i in range(28)]
    poly(ov(.80),.006,'black',mL@T(0,-.004)); poly(ov(.80),.006,'ivory',mR@T(0,-.004))
    # cameo profile in the left half
    cam=[(-.055,-.14),(.075,-.15),(.05,-.085),(.022,-.055),(.03,-.03),(.062,-.028),(.066,-.008),(.058,.002),(.070,.012),(.064,.028),(.088,.042),(.072,.075),(.070,.105),(.045,.145),(.0,.165),(-.05,.155),(-.085,.125),(-.115,.115),(-.125,.08),(-.10,.055),(-.075,.05),(-.062,.0),(-.045,-.05),(-.06,-.09),(-.10,-.125)]
    poly(cam,.022,'ivory',mL@T(.0,-.015),bev=.005)
    # lock of hair and engraved words in the right half
    for k in range(5): tube([(-.06+.03*k*.6+.045*sin(t*5+k*.35),-.016-.004*sin(t*9+k),-.02+.17*t) for t in [i/12 for i in range(13)]],.0065,'walnut',5,mR)
    torus(.022,.007,s,mR@T(-.015,-.018,.055)@S(1.6,1,1),12,5)
    a=len(PARTS); text('ever',.075,0,-.010,-.115); text('thine',.075,0,-.010,-.175)
    for o in PARTS[a:]: o.data.transform(mR)
    for z in(-.09,-.045,0,.045,.09): lathe([(0,-.02),(.017,-.02),(.019,-.016),(.019,.016),(.017,.02),(0,.02)],s,10,T(0,.004,z))
    ball(.022,s,T(0,.004,.118)); ball(.022,s,T(0,.004,-.118))
    top=mL@V((0,0,rz)); torus(.028,.008,s,T(*top)@T(0,0,.022)@R(pi/2,'X'),14,6)
    p0=V(top)+V((0,0,.06)); ctrl=[p0,p0+V((.02,.0,.16)),V((.0,.02,.50)),V((.24,.03,.55)),V((.42,.02,.40)),V((.50,-.02,.12)),V((.53,-.05,-.12))]
    def bz(t):
        q=ctrl[:]
        while len(q)>1: q=[a.lerp(b,t) for a,b in zip(q,q[1:])]
        return q[0]
    pts=[bz(i/200) for i in range(201)]; acc=0; cn=[(pts[0],pts[1]-pts[0])]
    for a_,b_ in zip(pts,pts[1:]):
        acc+=(b_-a_).length
        if acc>.044: cn.append((b_,b_-a_)); acc=0
    for i,(p,d) in enumerate(cn): torus(.021,.0058,s,T(*p)@aim(d)@R(i%2*pi/2+.3,'Z')@R(pi/2,'X')@S(.72,1.45,1),10,5)
    finish('item_locket',norm=True,ao=.10,sharp=45)
def item_nail():
    n=26;pts=[];rs=[]
    for i in range(n+1):
        t=i/n; b=.10*sin(t*2.2)+.17*max(0,t-.55)**1.5*2.2
        pts.append((b-.08,.02*sin(t*5),.42-t*.95)); rs.append(.056*(1-t)**.75+.007)
    o=tube(pts,rs,'rust',8,phase=pi/8,wob=lambda t,u:(1.0+.05*noise.noise(V((t*22,u*4,1)))))
    # square the section
    bm=bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.subdivide_edges(bm,edges=bm.edges[:],cuts=1,use_grid_fill=True); bm.to_mesh(o.data); bm.free()
    def sq(p):
        t=max(0,min(1,(.42-p.z)/.95)); i=min(n-1,int(t*n)); c=V(pts[i]).lerp(V(pts[i+1]),t*n-i); d=p-c
        r=math.hypot(d.x,d.y); m=max(abs(d.x),abs(d.y),1e-6); k=(r/m)*.94
        q=c+V((d.x*k,d.y*k,d.z)); return q+V((noise.noise(q*28),noise.noise(q*28+V((5,0,0))),0))*.006
    warp(o,sq)
    # rose head: hand hammered facets
    h=ball(.135,'rust',T(-.08,0,.455)@R(.12,'Y')@S(1,1,.42),3)
    fac=[V((cos(a),sin(a),.95)).normalized() for a in(.4,1.7,2.9,4.1,5.4)]+[V((0,0,1))]
    def ham(p):
        q=p-V((-.08,0,.455))
        for f in fac:
            e=q.dot(f)-.052
            if e>0: q-=f*e
        if q.z<-.02: q.z=-.02
        return q+V((-.08,0,.455))+V((1,1,1))*.005*noise.noise(p*24)
    warp(h,ham)
    finish('item_nail',norm=True,ao=.12,sharp=28)
def item_ring():
    g='gold'; R0=.33
    def band(u,v):
        a=u*tau; b=v*tau; up=max(0,sin(a))**3
        w=.055+.055*up; t=.028+.016*up; rr=R0+cos(b)*t*(1+.12*cos(b*2)); y=sin(b)*w
        if cos(b)>.3: rr+=.0055*sin(a*36+ y*60)*(1-up)*(cos(b)-.3)   # rope engraving
        return V((cos(a)*rr,y,sin(a)*rr))
    grid(108,14,band,g,mx=T(0,0,-.13)) ; 
    bm=bmesh.new(); bm.from_mesh(PARTS[-1].data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(PARTS[-1].data); bm.free()
    m=T(0,0,.205)@R(.42,'X')
    lathe([(.0,-.03),(.07,-.03),(.10,.0),(.135,.03),(.15,.055),(.142,.066),(.125,.06),(.10,.02),(0,.0)],g,32,m)
    for i in range(24): ball(.0115,g,m@R(i*tau/24,'Z')@T(.150,0,.052),1)
    # brilliant cut gem
    k=8;bm=bmesh.new()
    def rg(r,z,o,n=k): return [bm.verts.new((cos((i+o)/n*tau)*r,sin((i+o)/n*tau)*r,z)) for i in range(n)]
    tb=rg(.072,.128,0);st=rg(.104,.106,.5);gi=rg(.128,.072,0,16);gl=rg(.128,.062,0,16);cu=bm.verts.new((0,0,-.02))
    bm.faces.new(tb)
    for i in range(k):
        j=(i+1)%k; bm.faces.new((tb[i],st[i],tb[j])); bm.faces.new((tb[i],gi[2*i],st[i])) ; bm.faces.new((st[i],gi[(2*i+2)%16],tb[j]))
        bm.faces.new((st[i],gi[2*i],gi[2*i+1])); bm.faces.new((st[i],gi[2*i+1],gi[(2*i+2)%16]))
    for i in range(16): j=(i+1)%16; bm.faces.new((gi[i],gl[i],gl[j],gi[j])); bm.faces.new((gl[i],cu,gl[j]))
    add_bm(bm,'gem',m)
    for i in range(8):
        a=(i+.5)*tau/8; c,s=cos(a),sin(a); tube([(c*.13,s*.13,.03),(c*.142,s*.142,.07),(c*.128,s*.128,.094),(c*.108,s*.108,.103)],[.014,.013,.012,.008],g,6,m)
    for s in(-1,1):   # leafed shoulders
        for j in(-1,0,1): tube([(s*.29,j*.03,.09),(s*.235,j*.055,.16),(s*.16,j*.075,.205)],[.012,.02,.007],g,6)
        ball(.024,'gem',T(s*.262,-.055,.10)@S(1,.6,1.2),1); ball(.024,'gem',T(s*.262,.055,.10)@S(1,.6,1.2),1)
    finish('item_ring',norm=True,ao=.09,sharp=30)
def item_bell():
    b='bronze'
    lathe([(0,.40),(.05,.40),(.09,.392),(.125,.365),(.142,.32),(.15,.26),(.153,.25),(.161,.245),(.161,.232),(.156,.227),(.168,.15),(.186,.09),(.190,.088),(.199,.082),(.201,.070),(.196,.062),(.212,.03),(.24,-.005),(.262,-.022),(.264,-.036),(.255,-.043),(.238,-.036),(.20,.02),(.165,.12),(.14,.28),(.10,.35),(0,.37)],b,48)
    for z,r,k in((.19,.1635,36),(.043,.209,44)):
        for i in range(k): ball(.0075,b,R(i*tau/k,'Z')@T(r,0,z),1)
    for i in range(12):   # engraved lancet frieze
        tube([(x,-.0+0,z) for x,z in((-.030,.105),(-.028,.135),(0,.172),(.028,.135),(.030,.105))],.0035,b,4,R(i*tau/12,'Z')@T(0,-.177,0)@T(0,0,.138)@R(-.24,'X')@T(0,0,-.138))
    lathe([(0,.385),(.05,.40),(.052,.415),(.03,.425),(.034,.44),(.05,.45),(.05,.46),(.03,.468),(.0,.47)],b,24)
    lathe([(0,.465),(.026,.466),(.036,.48),(.030,.498),(.028,.505),(.045,.55),(.053,.60),(.047,.65),(.032,.69),(.030,.70),(.041,.71),(.041,.722),(.030,.73),(.036,.745),(.047,.77),(.044,.80),(.025,.82),(0,.825)],'walnut',24)
    lathe([(.031,.692),(.036,.694),(.036,.70),(.031,.702)],b,20)
    lathe([(0,.82),(.014,.82),(.016,.832),(.008,.842),(0,.843)],b,12)
    tube([(0,0,.36),(.03,0,.1),(.045,0,.0)],.01,'iron',6); ball(.042,'iron',T(.05,0,-.045),2)
    for o in PARTS: o.data.transform(R(.14,'Y'))
    finish('item_bell',norm=True,ao=.10,sharp=32)
def item_thimble():
    prof=lambda t:(.30+.075*(1-t)**1.0, -.38+.72*t)
    nu,nv=120,30
    def f(u,v):
        i=round(u*nu);j=round(v*nv); r,z=prof(v); a=u*tau
        if v>.84: q=(v-.84)/.16; r,z=prof(.84); r=r*cos(q*pi/2*.93); z=z+.17*sin(q*pi/2)
        jj=j//2
        if j%2==1 and j>6 and j<nv-1 and (i+(jj%2)*2)%4==0: r-=.022; z-=.012 if v>.84 else 0
        return V((cos(a)*r,sin(a)*r,z))
    grid(nu,nv,f,'silver'); lathe([(0,.392),(.05,.391)],'silver',12)
    lathe([(.375,-.37),(.39,-.375),(.405,-.39),(.405,-.405),(.39,-.418),(.36,-.418),(.345,-.40),(.335,-.3),(.27,.28),(.15,.345),(0,.355)],'silver',40)
    lathe([(.362,-.235),(.374,-.232),(.374,-.222),(.36,-.219)],'silver',40)
    for i in range(20):  # scroll border
        tube([(x,0,z) for x,z in((-.045,-.325),(-.02,-.28),(.012,-.285),(.02,-.315),(.0,-.33),(.045,-.325))],.0055,'silver',4,R(i*tau/20,'Z')@T(0,-.372,0)@T(0,0,-.3)@R(-.1,'X')@T(0,0,.3))
    for o in PARTS: o.data.transform(R(.22,'Y')@R(.18,'X'))
    finish('item_thimble',norm=True,ao=.07,sharp=50)
def item_key():
    r='rust'
    lathe([(0,-.52),(.03,-.52),(.036,-.505),(.036,.02),(.05,.025),(.056,.04),(.05,.055),(.038,.06),(.038,.075),(.062,.085),(.068,.105),(.062,.125),(.04,.135),(.036,.16),(.05,.175),(.05,.195),(.03,.21),(0,.21)],r,16)
    for a in(0,pi/2,pi,-pi/2):   # quatrefoil bow
        m=T(0,0,.345)@R(a,'Y')@T(0,0,.088); torus(.082,.021,r,m@R(pi/2,'X'),24,8); ball(.030,r,m@T(0,0,.105),2) if a!=pi else 0
    torus(.050,.016,r,T(0,0,.345)@R(pi/2,'X'),18,8)
    poly([(x*.035,z*.035) for x,z in((0,1),(.25,.25),(1,0),(.25,-.25),(0,-1),(-.25,-.25),(-1,0),(-.25,.25))],.03,r,T(0,0,.345))
    for a in range(4): m=T(0,0,.345)@R(a*pi/2+pi/4,'Y'); tube([m@V((0,0,.05)),m@V((0,0,.15)),m@V((0,0,.19))],[.014,.018,.004],r,6)
    # bit with wards and skull-ish keyhole
    poly([(.02,-.47),(.09,-.47),(.09,-.43),(.12,-.43),(.12,-.47),(.225,-.47),(.225,-.385),(.165,-.385),(.165,-.355),(.225,-.355),(.225,-.27),(.12,-.27),(.12,-.31),(.09,-.31),(.09,-.27),(.02,-.27)],.05,r,holes=[[(.06,-.385),(.12,-.385),(.12,-.355),(.06,-.355)]],bev=.006)
    poly([(-.02,-.42),(-.085,-.42),(-.085,-.38),(-.055,-.37),(-.085,-.36),(-.085,-.32),(-.02,-.32)][::-1],.045,r,bev=.006)
    for z in(-.12,-.16,-.20): torus(.037,.007,r,T(0,0,z),16,6)
    for o in PARTS:
        bm=bmesh.new(); bm.from_mesh(o.data); bm.to_mesh(o.data); bm.free(); warp(o,lambda p:p+V((noise.noise(p*22),noise.noise(p*22+V((7,0,0))),0))*.004)
    finish('item_key',norm=True,ao=.09,sharp=35)
def item_tooth():
    # mandible: horseshoe, chin toward -Y, rami rising at the back
    def ctr(s):  # s -1..1
        a=s*1.18; q=(abs(sin(a))**2.5+abs(cos(a))**2.5)**(-.4); return V((.37*sin(a)*(1+.10*abs(s))*q,-.42*cos(a)*q,0))
    N=56
    def f(u,v):
        s=(v*2-1); t=abs(s); body=min(1,t/.80)
        if t<.8: c=ctr(s/.8)
        else: c=ctr(1 if s>0 else -1)+V((.06*(1 if s>0 else -1)*(t-.8)/.2,.24*(t-.8)/.2+.0,0))
        q=max(0,(t-.70)/.30); q=q*q*(3-2*q)
        hi=.085+.40*q; lo=-.115+.03*body-.02*math.exp(-(t/.16)**2)+.17*q**2
        th=.062-.018*q+.014*math.exp(-(t/.25)**2)
        if t>.93: hi+=.05*cos((t-.93)/.07*pi*2)-.03; th*=1.15
        e=1e-3; c2=ctr(min(.999,max(-.999,s/.8+.02))); c1=ctr(min(.999,max(-.999,s/.8-.02))); tg=(c2-c1); tg=tg.normalized() if tg.length>1e-6 else V((0,1,0))
        nr=V((tg.y,-tg.x,0)); a=u*tau
        zc=(hi+lo)/2; zh=(hi-lo)/2
        ca,sa=cos(a),sin(a); k=(abs(ca)**3+abs(sa)**3)**(-1/3)
        chin=.022*math.exp(-(t/.22)**2)*max(0,-sa)*max(0,ca)
        p=c+nr*(ca*k*th+chin)+V((0,0,zc+sa*k*zh))
        return p+nr*.008*noise.noise(p*9)
    grid(16,N,f,'bone',capv=True)
    for s in(-1,1): ball(.018,'carve',T(*(ctr(s*.42)+V((s*.035,-.055,-.02))))@S(1,.6,1),1)
    gaps={-5}
    for i in range(-7,8):
        if i==0 or i in gaps: continue
        t=(abs(i)-.5)/7.2*.92; s=t if i>0 else -t; c=ctr(s); a=s*1.18; k=abs(i)
        w,d,h=((.056,.048,.115),(.058,.05,.11),(.062,.058,.125),(.066,.068,.095),(.068,.072,.09),(.092,.088,.082),(.09,.086,.076))[k-1]
        mt='gold' if i==3 else 'enamel'
        m=T(c.x,c.y,.075+h*.42)@R(a,'Z')@R(random.uniform(-.07,.07),'Y')@R(random.uniform(-.06,.06),'X')
        def tf(u,v,w=w,d=d,h=h,k=k):
            an=u*tau; ca,sa=cos(an),sin(an); q=(abs(ca)**4+abs(sa)**4)**(-.25)
            z=(v-.45)*h*1.25; r=(.78+.32*sin(min(1,v*1.15)*pi*.62)) if v<.88 else 1.0-(v-.88)*3.2
            if v==1: r=.0
            dd=d*(1 if k>3 else max(.45,1.15-.7*v)); cusp=(.010*cos(an*4+pi) if k>3 and .75<v<1 else 0)-(.016 if k>3 and v==1 else 0)
            return V((ca*q*w*.5*r,sa*q*dd*.5*r,z+cusp))
        grid(12,8,tf,mt,mx=m)
    for o in PARTS: o.data.transform(R(.18,'X')@R(.25,'Z'))
    finish('item_tooth',ao=.10,sharp=55,norm=True)
    # wider than tall: fit the largest side to ~1.15
    o=PARTS[0]; d=max(o.dimensions); k=1.15/d; bpy.context.view_layer.update(); xs=[v.co.x for v in o.data.vertices]; k=1.15/(max(xs)-min(xs)); o.data.transform(S(k,k,k))

def item_gravetone():
    ms='moonsilver'; zc=-.05; H=.67; Rr=.2
    def prong(s): return V((Rr+.25*s*s-.33*s**3,0,zc+H*s))
    def hw(s): return .054-.026*s
    pts=[(prong(1-i/18),hw(1-i/18)) for i in range(18)]
    pts+=[(V((Rr*cos(a),0,zc-Rr*sin(a))),.054+.012*sin(a)) for a in (pi*i/20 for i in range(21))]
    pts+=[(V((-q.x,0,q.z)),w) for q,w in ((prong(i/18),hw(i/18)) for i in range(1,19))]
    tip=prong(1)+V((-.012,0,.035)); pts=[(tip,.010)]+pts+[(V((-tip.x,0,tip.z)),.010)]
    bm=bmesh.new(); rows=[]
    for i,(p,w) in enumerate(pts):
        t=(pts[min(i+1,len(pts)-1)][0]-pts[max(i-1,0)][0]).normalized(); n=V((t.z,0,-t.x)); c=w*.68
        rows.append([bm.verts.new(p+n*a+V((0,b,0))) for a,b in((w,c),(c,w),(-c,w),(-w,c),(-w,-c),(-c,-w),(c,-w),(w,-c))])
    for A,B in zip(rows,rows[1:]):
        for k in range(8): bm.faces.new((A[k],A[(k+1)%8],B[(k+1)%8],B[k]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1]); add_bm(bm,ms)
    # runes: a stave with alternating slanted strokes, front and back
    for sx in(-1,1):
        for fy in(-1,1):
            for i in range(8):
                s=.07+i*.115; p=prong(s); w=hw(s); d=prong(s+.02)-prong(s-.02); lean=math.atan2(d.x,d.z)*sx
                m=T(p.x*sx,fy*w,p.z)@R(lean,'Y')
                box(.011,.010,.052,'rune',m)
                for j in((1,-1),(1,),(-1,),(1,1))[i%4]:
                    z=.012*(1 if j>0 else -1); box(w*.85,.010,.010,'rune',m@T(0,0,z)@R(.6*j*sx,'Y'))
    # iron rivets round the yoke
    for a in(.35,.85,pi/2,pi-.85,pi-.35):
        for fy in(-1,1): ball(.019,'iron',T(Rr*cos(a),fy*(.054+.012*sin(a)),zc-Rr*sin(a))@S(1,.7,1),2)
    # stem: collars and pointed finial
    lathe([(0,-.285),(.07,-.285),(.078,-.295),(.078,-.31),(.066,-.32),(.044,-.328),(.040,-.345),(.040,-.43),(.05,-.44),(0,-.44)],ms,24)
    lathe([(.040,-.342),(.056,-.348),(.062,-.36),(.056,-.372),(.040,-.378)],'gold',24)
    lathe([(.040,-.395),(.054,-.400),(.058,-.41),(.054,-.42),(.040,-.425)],'bronze',24)
    lathe([(0,-.43),(.06,-.434),(.07,-.446),(.07,-.458),(.058,-.468),(0,-.47)],'gold',24)
    lathe([(0,-.465),(.036,-.468),(.034,-.485),(.055,-.505),(.056,-.525),(.040,-.56),(.018,-.605),(0,-.645)],ms,8)
    # floating crystal
    lathe([(0,.03),(.085,.17),(.085,.23),(0,.40)],'gem_moon',6,R(.3,'Z'))
    # interlocked orbit rings
    torus(.36,.017,'gold',T(0,.03,.17)@R(.42,'Y')@R(.30,'X'),56,8)
    torus(.36,.017,'bronze',T(0,-.03,.17)@R(-.42,'Y')@R(.30,'X'),56,8)
    finish('item_gravetone',ao=.08,sharp=30)

NAMES='item_gravetone item_locket item_nail item_ring item_bell item_thimble item_key item_tooth detector lantern trowel caller grave_cross grave_round grave_slab grave_obelisk grave_angel grave_broken tree_a tree_b fence lychgate chapel'.split()
def main():
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for n in args or NAMES:
        try:
            bpy.ops.object.select_all(action='DESELECT')
            for o in list(bpy.data.objects): bpy.data.objects.remove(o)
            PARTS.clear(); random.seed(7); globals()[n](); export(n)
            tr=0;zz=[]
            for o in bpy.data.objects:
                o.data.calc_loop_triangles(); tr+=len(o.data.loop_triangles); zz+=[(o.matrix_world@v.co) for v in o.data.vertices]
            print('OK %-14s tris %6d  size'%(n,tr),' '.join('%.2f..%.2f'%(min(p[i] for p in zz),max(p[i] for p in zz)) for i in range(3)),flush=True)
        except Exception: print('FAIL',n); traceback.print_exc()
if __name__=='__main__': main()
