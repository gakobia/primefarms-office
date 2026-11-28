# Primefarms HQ - Blender scene builder + renderer.
# Mirrors the layout in app.js (three.js coords: x right, y up, z toward viewer).
# Usage:
#   blender -b -P build_office.py -- --out ../img/office.webp --size 2400 --samples 128
# Writes the background render (transparent film + shadow catcher) and office.blend.
import bpy, bmesh, math, sys, os
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default):
    return argv[argv.index(name) + 1] if name in argv else default
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, arg('--out', '../img/office.webp')))
SIZE = int(arg('--size', '2400'))
SAMPLES = int(arg('--samples', '128'))

# ---- camera (keep in sync with app.js VIEW) ----
SCENE = arg('--scene', 'office')
VIEW = dict(az=-0.55, pol=0.97, target=(0.4, 1.6, -0.2), scale=22.0, dist=40.0)
if SCENE == 'room':
    VIEW = dict(az=-0.55, pol=0.97, target=(0.3, 1.4, -0.3), scale=17.0, dist=40.0)

def B(x, y, z):            # three.js -> blender coords
    return Vector((x, -z, y))

# ---------------------------------------------------------------- reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection

# ---------------------------------------------------------------- materials
_mats = {}
def hexrgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c] + [1.0]

def mat(color, rough=0.6, metal=0.0, emit=None, emit_str=0.0, transmission=0.0, coat=0.0, name=None):
    key = (color, rough, metal, emit, emit_str, transmission, coat)
    if key in _mats: return _mats[key]
    m = bpy.data.materials.new(name or ('m_' + color.lstrip('#')))
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = hexrgb(color)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if transmission:
        p.inputs['Transmission Weight'].default_value = transmission
        p.inputs['IOR'].default_value = 1.45
    if coat:
        p.inputs['Coat Weight'].default_value = coat
    if emit:
        p.inputs['Emission Color'].default_value = hexrgb(emit)
        p.inputs['Emission Strength'].default_value = emit_str
    _mats[key] = m
    return m

def wood_mat():
    m = bpy.data.materials.new('floor_wood'); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    p.inputs['Roughness'].default_value = 0.45
    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.6, 7.0, 1.0)
    wave = nt.nodes.new('ShaderNodeTexNoise'); wave.inputs['Scale'].default_value = 6.0; wave.inputs['Detail'].default_value = 6.0
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = hexrgb('#a9845a'); ramp.color_ramp.elements[1].color = hexrgb('#c29e74')
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], wave.inputs['Vector'])
    nt.links.new(wave.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], p.inputs['Base Color'])
    return m

# ---------------------------------------------------------------- objects
def link(name, me, material, parent=None, loc=(0, 0, 0), rx=0.0, ry=0.0, bevel=0.0, smooth=False):
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    if material: me.materials.append(material)
    if parent: ob.parent = parent
    ob.location = B(*loc)
    ob.rotation_euler = (rx, 0.0, ry)      # three rotX -> X, three rotY -> Z
    if smooth:
        for poly in me.polygons: poly.use_smooth = True
    if bevel:
        bv = ob.modifiers.new('bevel', 'BEVEL'); bv.width = bevel; bv.segments = 2; bv.limit_method = 'ANGLE'
        ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
        for poly in me.polygons: poly.use_smooth = True
    return ob

def empty(name, parent=None, loc=(0, 0, 0), rx=0.0, ry=0.0):
    ob = bpy.data.objects.new(name, None)
    col.objects.link(ob)
    if parent: ob.parent = parent
    ob.location = B(*loc); ob.rotation_euler = (rx, 0.0, ry)
    return ob

def box(w, h, d, material, x, y, z, parent=None, bevel=0.015, name='box'):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h))
    bm.to_mesh(me); bm.free()
    return link(name, me, material, parent, (x, y, z), bevel=bevel)

def cyl(rt, rb, h, material, x, y, z, parent=None, seg=32, caps=True, name='cyl'):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=rb, radius2=rt, depth=h)
    bm.to_mesh(me); bm.free()
    ob = link(name, me, material, parent, (x, y, z))
    for poly in me.polygons: poly.use_smooth = abs(poly.normal.z) < 0.5
    return ob

def ico(r, material, x, y, z, sub=1, name='ico'):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    bm.to_mesh(me); bm.free()
    return link(name, me, material, None, (x, y, z))

def sphere(r, material, x, y, z, name='sph'):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=r)
    bm.to_mesh(me); bm.free()
    return link(name, me, material, None, (x, y, z), smooth=True)

BRAND = os.path.abspath(os.path.join(HERE, '..', 'assets', 'brand'))
def img_mat(rel, rough=0.6, alpha=False):
    m = bpy.data.materials.new('img_' + os.path.basename(rel)); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(os.path.join(BRAND, rel))
    nt.links.new(tex.outputs['Color'], p.inputs['Base Color'])
    if alpha:
        nt.links.new(tex.outputs['Alpha'], p.inputs['Alpha'])
        try: m.blend_method = 'HASHED'
        except Exception: pass
    p.inputs['Roughness'].default_value = rough
    return m

def img_plane(rel, w, h, x, y, z, rx=math.pi / 2, ry=0.0, rough=0.6, alpha=False, name='img'):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new(); bm.loops.layers.uv.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5, calc_uvs=True)
    for v in bm.verts: v.co = Vector((v.co.x * w, v.co.y * h, 0))
    bm.to_mesh(me); bm.free()
    return link(name, me, img_mat(rel, rough, alpha), None, (x, y, z), rx=rx, ry=ry)

# ---- palette
M = dict(
    slab=mat('#f2f2f2', 0.7), rim=mat('#3a3a3a', 0.5), wall=mat('#ddd2c3', 0.85), skirt=mat('#d6ccbf', 0.7),
    black=mat('#151515', 0.35), navy=mat('#1b2a6e', 0.12, coat=0.6), table=mat('#f5f2ed', 0.3, coat=0.3),
    pouf=mat('#e3e0db', 0.9), laptop=mat('#2c2f34', 0.35, 0.6), screen=mat('#0d0f12', 0.15),
    counter=mat('#f4f4f2', 0.35), countertop=mat('#e6dccd', 0.4), rug=mat('#4a4541', 0.95),
    sofa=mat('#d8d6d1', 0.9), sofa2=mat('#cdcbc6', 0.9), leather=mat('#1c1c1e', 0.4),
    ctable=mat('#dccdb7', 0.45), pot=mat('#8e9aa5', 0.7), trunk=mat('#5b4632', 0.8),
    leaf=mat('#2e6b3a', 0.55), leaf2=mat('#3d7f45', 0.55), radiator=mat('#4a4f57', 0.4, 0.5),
    wb=mat('#fbfbfb', 0.25), wbframe=mat('#a2a8ae', 0.3, 0.7), tvframe=mat('#0c0c0c', 0.3),
    glass=mat('#e8f2f6', 0.02, transmission=1.0), glow=mat('#ffffff', 0.5, emit='#ffffff', emit_str=4.0),
    bulb=mat('#ffe2b0', 0.5, emit='#ffd9a0', emit_str=30.0),
)

if SCENE == 'room':
    exec(open(os.path.join(HERE, 'room_scene.py'), encoding='utf-8').read())
else:
    ROOM_H = 3.6
    # slab + floor + walls
    box(12.5, 0.5, 16.5, M['slab'], 0, -0.33, 0, bevel=0.02)
    box(12.5, 0.08, 16.5, M['rim'], 0, -0.06, 0, bevel=0.005)
    box(12.2, 0.06, 16.2, wood_mat(), 0, -0.01, 0, bevel=0.003, name='floor')
    box(12.4, ROOM_H, 0.22, M['wall'], 0, ROOM_H / 2, -8.15, bevel=0.01)
    box(12.4, 0.14, 0.24, M['skirt'], 0, 0.07, -8.0)

    # glass wall
    gz = -8.0
    while gz <= 8.01:
        box(0.14, ROOM_H, 0.12, M['black'], 6.12, ROOM_H / 2, gz, bevel=0.01)
        if gz < 8:
            box(0.05, ROOM_H - 0.2, 1.88, M['navy'], 6.12, ROOM_H / 2, gz + 1, bevel=0.0)
        gz += 2.0
    box(0.16, 0.12, 16.2, M['black'], 6.12, ROOM_H, 0)
    box(0.16, 0.12, 16.2, M['black'], 6.12, 0.06, 0)

    # radiator
    rx = -5.5
    while rx <= -4.7:
        box(0.1, 1.6, 0.1, M['radiator'], rx, 1.25, -7.95, bevel=0.02); rx += 0.16

    # brand posters + "Primefarms | HQ" sign on the back wall
    for px, rel in ((-3.95, 'posters/poster-irrigation-2x3.jpg'), (-2.75, 'posters/poster-automation-2x3.jpg'), (-1.55, 'posters/poster-fertigation-2x3.jpg')):
        box(1.03, 1.505, 0.05, mat('#1E453E', 0.5), px, 1.7, -8.01, bevel=0.008)
        img_plane(rel, 0.95, 1.425, px, 1.7, -7.983, name='poster')
    box(2.68, 0.73, 0.06, mat('#1E453E', 0.45), -2.75, 3.0, -8.01, bevel=0.01)
    img_plane('wall/sign-primefarms-hq-4x1.png', 2.6, 0.65, -2.75, 3.0, -7.978, rough=0.4, name='hqsign')

    # status TV (the live board is drawn by the web page on top)
    BOARD_W = 6.2; BOARD_H = 6.2 * 820 / 1600
    box(BOARD_W + 0.18, BOARD_H + 0.18, 0.1, M['tvframe'], 2.55, 2.05, -7.96, bevel=0.01)
    box(BOARD_W, BOARD_H, 0.01, M['screen'], 2.55, 2.05, -7.905, bevel=0)

    # tables, lamps, poufs, laptops
    TABLES = [-2.7, 1.5]
    SEAT_Z = [-6.2, -4.2, -2.2, -0.2]
    for tx in TABLES:
        box(1.5, 0.07, 8.4, M['table'], tx, 0.76, -3.2, bevel=0.02)
        for lz in (-7.1, 0.7):
            for lx in (-0.6, 0.6):
                box(0.06, 0.74, 0.06, M['black'], tx + lx, 0.37, lz, bevel=0.01)
        for pz in (-5.2, -1.2):
            cyl(0.0, 0.22, 0.26, M['black'], tx, 3.05, pz, caps=False, name='lamp')
            cyl(0.012, 0.012, 0.6, M['black'], tx, 3.48, pz, seg=8, name='wire')
            sphere(0.07, M['bulb'], tx, 2.93, pz, name='bulb')
            L = bpy.data.lights.new('pend', 'SPOT'); L.energy = 260; L.color = (1.0, 0.78, 0.55)
            L.spot_size = math.radians(110); L.spot_blend = 0.6; L.shadow_soft_size = 0.12
            lo = bpy.data.objects.new('pend', L); col.objects.link(lo); lo.location = B(tx, 2.9, pz)
            lo.rotation_euler = (0, 0, 0)       # spot points down (-Z) by default
            P = bpy.data.lights.new('fill', 'POINT'); P.energy = 25; P.color = (1.0, 0.8, 0.6); P.shadow_soft_size = 0.1
            po = bpy.data.objects.new('fill', P); col.objects.link(po); po.location = B(tx, 3.12, pz)

    for s in (1, -1):
        for tx in TABLES:
            for z in SEAT_Z:
                sx = tx + s * 1.02
                cyl(0.27, 0.29, 0.42, M['pouf'], sx, 0.21, z, name='pouf')
                lap = empty('lap', loc=(tx + s * 0.36, 0.81, z), ry=s * math.pi / 2)
                box(0.52, 0.025, 0.36, M['laptop'], 0, 0, 0, parent=lap, bevel=0.008)
                lid = empty('lid', parent=lap, loc=(0, 0.01, -0.18), rx=-0.25)
                box(0.52, 0.34, 0.02, M['laptop'], 0, 0.17, 0, parent=lid, bevel=0.006)
                box(0.46, 0.28, 0.004, M['screen'], 0, 0.17, 0.012, parent=lid, bevel=0)

    # kitchen counter + stools
    box(0.95, 0.95, 4.4, M['counter'], 5.35, 0.475, 1.4, bevel=0.02)
    box(1.05, 0.06, 4.5, M['countertop'], 5.35, 0.98, 1.4, bevel=0.01)
    box(0.3, 0.3, 0.3, M['black'], 5.35, 1.16, -0.4, bevel=0.03)
    box(0.03, 0.8, 4.3, mat('#1E453E', 0.4), 4.865, 0.5, 1.4, bevel=0.005)
    img_plane('wall/wall-logo-ka-white-transparent-4096.png', 2.4, 0.6, 4.845, 0.52, 1.4, ry=-math.pi / 2, rough=0.35, alpha=True, name='counterlogo')
    box(0.22, 0.14, 0.04, mat('#f2f2f2', 0.3), 5.35, 1.03, 3.0, bevel=0.01)
    for z in (-0.1, 1.4, 2.9):
        cyl(0.2, 0.2, 0.06, M['leather'], 4.45, 0.72, z)
        cyl(0.03, 0.03, 0.7, M['black'], 4.45, 0.36, z, seg=10)
        cyl(0.16, 0.16, 0.02, M['black'], 4.45, 0.02, z)

    # lounge
    me = bpy.data.meshes.new('rug'); bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=96, radius=2.5)
    uv = bm.loops.layers.uv.new()
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (l.vert.co.x / 5.0 + 0.5, l.vert.co.y / 5.0 + 0.5)
    bm.to_mesh(me); bm.free()
    rug_m = img_mat('pattern/pattern-topo.png', 0.95)
    link('rug', me, rug_m, None, (0.9, 0.037, 5.4))
    cyl(2.5, 2.5, 0.025, mat('#1a3b35', 0.9), 0.9, 0.02, 5.4, seg=96, name='rugedge')
    sofa = empty('sofa', loc=(3.0, 0, 5.4))
    box(1.0, 0.4, 3.2, M['sofa'], 0, 0.3, 0, parent=sofa, bevel=0.06)
    box(0.3, 0.75, 3.2, M['sofa2'], 0.4, 0.55, 0, parent=sofa, bevel=0.08)
    box(1.0, 0.55, 0.25, M['sofa2'], 0, 0.38, -1.65, parent=sofa, bevel=0.08)
    box(1.0, 0.55, 0.25, M['sofa2'], 0, 0.38, 1.65, parent=sofa, bevel=0.08)
    for cz in (-0.8, 0.0, 0.8):
        box(0.18, 0.42, 0.62, mat('#bfbcb6', 0.9), 0.2, 0.68, cz, parent=sofa, bevel=0.07)
    def armchair(x, z, rot):
        g = empty('arm', loc=(x, 0, z), ry=rot)
        box(0.95, 0.42, 0.9, M['leather'], 0, 0.26, 0, parent=g, bevel=0.06)
        box(0.95, 0.7, 0.22, M['leather'], 0, 0.55, -0.42, parent=g, bevel=0.06)
        box(0.18, 0.55, 0.9, M['leather'], -0.47, 0.34, 0, parent=g, bevel=0.05)
        box(0.18, 0.55, 0.9, M['leather'], 0.47, 0.34, 0, parent=g, bevel=0.05)
    armchair(-0.7, 4.6, math.pi / 2)
    armchair(0.4, 7.2, math.pi)
    cyl(0.6, 0.6, 0.05, M['ctable'], 1.0, 0.5, 5.4, seg=48)
    cyl(0.06, 0.06, 0.48, M['black'], 1.0, 0.25, 5.4, seg=12)
    box(0.25, 0.04, 0.18, mat('#6a8fb3', 0.5), 1.1, 0.545, 5.3, bevel=0.005)

    # plants
    def plant(x, z, s=1.0):
        cyl(0.32 * s, 0.26 * s, 0.6 * s, M['pot'], x, 0.3 * s, z)
        cyl(0.025, 0.025, 0.8 * s, M['trunk'], x, 0.9 * s, z, seg=6)
        blobs = [(0, 1.5, 0, 0.42), (0.25, 1.3, 0.15, 0.32), (-0.22, 1.32, -0.12, 0.34), (0.05, 1.78, -0.08, 0.3),
                 (0.18, 1.62, -0.2, 0.26), (-0.15, 1.6, 0.2, 0.27)]
        for i, (px, py, pz, r) in enumerate(blobs):
            ico(r * s, M['leaf'] if i % 2 == 0 else M['leaf2'], x + px * s, py * s, z + pz * s)
    plant(-5.3, -7.3); plant(5.3, -7.2); plant(5.2, 4.3, 1.15); plant(-5.3, 7.2, 0.9)

    # glass display case
    case = empty('case', loc=(5.0, 0, 7.1))
    box(1.3, 0.12, 1.3, M['black'], 0, 0.06, 0, parent=case, bevel=0.01)
    box(1.2, 0.04, 1.2, M['glow'], 0, 0.14, 0, parent=case, bevel=0)
    for px, pz in ((-0.6, -0.6), (0.6, -0.6), (-0.6, 0.6), (0.6, 0.6)):
        box(0.05, 2.0, 0.05, M['black'], px, 1.08, pz, parent=case, bevel=0)
    box(1.3, 0.1, 1.3, M['black'], 0, 2.1, 0, parent=case, bevel=0.01)
    box(1.18, 1.9, 1.18, M['glass'], 0, 1.1, 0, parent=case, bevel=0)
    GL = bpy.data.lights.new('caseglow', 'POINT'); GL.energy = 30; GL.shadow_soft_size = 0.3
    go = bpy.data.objects.new('caseglow', GL); col.objects.link(go); go.location = B(5.0, 0.6, 7.1)

# ---------------------------------------------------------------- lights + world
sun_d = bpy.data.lights.new('sun', 'SUN'); sun_d.energy = 1.6; sun_d.angle = math.radians(6)
sun_d.color = (1.0, 0.95, 0.88)
sun = bpy.data.objects.new('sun', sun_d); col.objects.link(sun)
sun.rotation_euler = (-B(-7, 16, 9)).normalized().to_track_quat('-Z', 'Y').to_euler()

world = bpy.data.worlds.new('world'); scene.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.92, 0.93, 0.95, 1); bg.inputs['Strength'].default_value = 0.45

# ---------------------------------------------------------------- camera
az, pol = VIEW['az'], VIEW['pol']
t = Vector(VIEW['target'])
d = Vector((math.sin(pol) * math.sin(az), math.cos(pol), math.sin(pol) * math.cos(az)))
cam_pos = t + d * VIEW['dist']
cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = VIEW['scale']; cd.clip_end = 200
cam = bpy.data.objects.new('cam', cd); col.objects.link(cam)
cam.location = B(*cam_pos)
cam.rotation_euler = (B(*t) - B(*cam_pos)).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam

# ---------------------------------------------------------------- render
r = scene.render
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = SAMPLES
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.02
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
r.film_transparent = True
r.resolution_x = SIZE; r.resolution_y = SIZE; r.resolution_percentage = 100
try:
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
except Exception:
    pass
ext = os.path.splitext(OUT)[1].lower()
r.image_settings.file_format = 'WEBP' if ext == '.webp' else 'PNG'
r.image_settings.color_mode = 'RGBA'
if ext == '.webp':
    r.image_settings.quality = 88
r.filepath = OUT
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, SCENE + '.blend'))
bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
