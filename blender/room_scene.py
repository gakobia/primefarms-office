# Personal room geometry for build_office.py (exec'd there with --scene room).
# Mirrors the "personal room" branch of app.js (three.js coords: x right, y up, z toward viewer).
ROOM_H = 3.4
RM = dict(
    wall=mat('#e6dccb', 0.85), wall2=mat('#ddd2c0', 0.85), wood=mat('#c39a6b', 0.45), dark=mat('#4a3526', 0.5),
    chair=mat('#8a6040', 0.5), shelf=mat('#7a5638', 0.6), shelf2=mat('#5e412a', 0.6), frame=mat('#6b4a32', 0.5),
    curtain=mat('#c79f78', 0.95), window=mat('#ffffff', 0.4), sky=mat('#bfe0f2', 0.3, emit='#cfe8f7', emit_str=2.2),
    sofa=mat('#b9876a', 0.9), sofa2=mat('#a87458', 0.9), arm=mat('#2f6953', 0.85), rug=mat('#7c8a6a', 0.95),
    bean=mat('#c8102e', 0.75), lampshade=mat('#f3e6cc', 0.7, emit='#ffd9a0', emit_str=3.0), black=mat('#2a2a2a', 0.4),
    pot=mat('#c9b8a3', 0.7), leaf=mat('#3d7f45', 0.55), leaf2=mat('#2e6b3a', 0.55), laptop=mat('#2c2f34', 0.35, 0.6),
    screen=mat('#0d0f12', 0.15), deskchair=mat('#2d2d30', 0.5),
)

def wood_floor_room():
    m = bpy.data.materials.new('room_floor'); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']; p.inputs['Roughness'].default_value = 0.5
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.6, 7.0, 1.0)
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 6.0; nz.inputs['Detail'].default_value = 6.0
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = hexrgb('#8c6440'); ramp.color_ramp.elements[1].color = hexrgb('#ab815a')
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], nz.inputs['Vector'])
    nt.links.new(nz.outputs['Fac'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], p.inputs['Base Color'])
    return m

box(10.5, 0.5, 12.5, M['slab'], 0, -0.33, 0, bevel=0.02)
box(10.5, 0.08, 12.5, M['rim'], 0, -0.06, 0, bevel=0.005)
box(10.2, 0.06, 12.2, wood_floor_room(), 0, -0.01, 0, bevel=0.003, name='floor')
box(10.4, ROOM_H, 0.22, RM['wall'], 0, ROOM_H / 2, -6.15, bevel=0.01)
box(0.22, ROOM_H, 12.4, RM['wall2'], 5.15, ROOM_H / 2, 0, bevel=0.01)
box(10.4, 0.12, 0.24, M['skirt'], 0, 0.06, -6.0)
for wz in (-3.0, 2.2):
    box(0.08, 1.75, 1.95, RM['window'], 5.03, 1.95, wz, bevel=0.01)
    box(0.02, 1.6, 1.8, RM['sky'], 4.985, 1.95, wz, bevel=0)
    box(0.02, 0.04, 1.8, RM['window'], 4.98, 1.95, wz, bevel=0)
    box(0.02, 1.6, 0.04, RM['window'], 4.98, 1.95, wz, bevel=0)
    box(0.06, 2.3, 0.35, RM['curtain'], 4.95, 1.85, wz - 1.2, bevel=0.03)
    box(0.06, 2.3, 0.35, RM['curtain'], 4.95, 1.85, wz + 1.2, bevel=0.03)
    WL = bpy.data.lights.new('win', 'AREA'); WL.energy = 260; WL.size = 1.7; WL.color = (0.85, 0.92, 1.0)
    wo = bpy.data.objects.new('win', WL); col.objects.link(wo); wo.location = B(4.9, 1.95, wz)
    wo.rotation_euler = (0, math.pi / 2, 0)    # area light faces -X (into the room)

# vision board frame + dark surface (live canvas is drawn by the page)
BW = 4.8; BH = 4.8 * 820 / 1600
box(BW + 0.2, BH + 0.2, 0.08, RM['frame'], -1.7, 1.95, -5.97, bevel=0.01)
box(BW, BH, 0.01, M['screen'], -1.7, 1.95, -5.925, bevel=0)

# bookshelf
x0, z0 = 2.9, -5.75
box(2.2, 2.6, 0.04, RM['shelf2'], x0, 1.3, z0 - 0.19, bevel=0)          # back panel
box(0.06, 2.6, 0.42, RM['shelf'], x0 - 1.07, 1.3, z0, bevel=0.01)
box(0.06, 2.6, 0.42, RM['shelf'], x0 + 1.07, 1.3, z0, bevel=0.01)
box(2.2, 0.06, 0.42, RM['shelf'], x0, 2.6, z0, bevel=0.01)
cols = ['#b5523b', '#2f6953', '#d9a441', '#3f5f8a', '#8a5a9a', '#e8e1d2', '#1e453e']
for sh in range(4):
    y = 0.35 + sh * 0.6
    box(2.05, 0.04, 0.38, RM['shelf2'], x0, y, z0 + 0.03, bevel=0)
    bx = x0 - 0.95
    for k in range(9):
        w = 0.12 + ((k * 7 + sh * 3) % 4) * 0.03; h = 0.36 + ((k * 5 + sh) % 3) * 0.05
        if bx + w > x0 + 0.95: break
        box(w, h, 0.28, mat(cols[(k + sh * 2) % len(cols)], 0.7), bx + w / 2, y + 0.02 + h / 2, z0 + 0.06, bevel=0.005)
        bx += w + 0.015

# round study table + chairs + laptops
TCX, TCZ = 0.0, -1.9
cyl(1.05, 1.05, 0.06, RM['wood'], TCX, 0.75, TCZ, seg=64)
cyl(0.09, 0.09, 0.72, RM['dark'], TCX, 0.36, TCZ, seg=16)
cyl(0.45, 0.45, 0.04, RM['dark'], TCX, 0.02, TCZ, seg=32)
cyl(0.0, 0.3, 0.3, RM['black'], TCX, 2.95, TCZ, caps=False, name='lamp')
cyl(0.012, 0.012, 0.5, RM['black'], TCX, 3.35, TCZ, seg=8)
L = bpy.data.lights.new('pend', 'SPOT'); L.energy = 320; L.color = (1.0, 0.78, 0.55)
L.spot_size = math.radians(120); L.spot_blend = 0.6; L.shadow_soft_size = 0.15
lo = bpy.data.objects.new('pend', L); col.objects.link(lo); lo.location = B(TCX, 2.82, TCZ)

def laptop(lx, lz, ry):
    lap = empty('lap', loc=(lx, 0.79, lz), ry=ry)
    box(0.5, 0.025, 0.34, RM['laptop'], 0, 0, 0, parent=lap, bevel=0.008)
    lid = empty('lid', parent=lap, loc=(0, 0.01, -0.17), rx=-0.25)
    box(0.5, 0.32, 0.02, RM['laptop'], 0, 0.16, 0, parent=lid, bevel=0.006)
    box(0.44, 0.26, 0.004, RM['screen'], 0, 0.16, 0.012, parent=lid, bevel=0)

for a in (math.pi, math.pi - 1.25, math.pi + 1.25, 0.0):
    sa, ca = math.sin(a), math.cos(a)
    ch = empty('chair', loc=(TCX + 1.4 * sa, 0, TCZ + 1.4 * ca), ry=a)
    box(0.5, 0.06, 0.5, RM['chair'], 0, 0.44, 0, parent=ch, bevel=0.015)
    box(0.5, 0.5, 0.06, RM['chair'], 0, 0.72, 0.24, parent=ch, bevel=0.015)
    for px, pz in ((-0.21, -0.21), (0.21, -0.21), (-0.21, 0.21), (0.21, 0.21)):
        box(0.05, 0.44, 0.05, RM['dark'], px, 0.22, pz, parent=ch, bevel=0)
    laptop(TCX + 0.55 * sa, TCZ + 0.55 * ca, a)

# desk by the window
box(0.8, 0.06, 1.7, RM['wood'], 4.45, 0.75, -3.0, bevel=0.01)
for px, pz in ((4.1, -3.8), (4.1, -2.2), (4.8, -3.8), (4.8, -2.2)):
    box(0.06, 0.72, 0.06, RM['dark'], px, 0.36, pz, bevel=0)
dc = empty('dchair', loc=(3.55, 0, -3.0))
box(0.5, 0.06, 0.5, RM['deskchair'], 0, 0.44, 0, parent=dc, bevel=0.02)
box(0.06, 0.55, 0.5, RM['deskchair'], -0.24, 0.74, 0, parent=dc, bevel=0.02)
cyl(0.03, 0.03, 0.42, RM['black'], 0, 0.21, 0, parent=dc, seg=8)
laptop(4.35, -3.0, -math.pi / 2)
box(0.18, 0.28, 0.18, mat('#e8e1d2', 0.6), 4.6, 0.92, -3.65, bevel=0.02)   # mug / pen pot

# lounge
cyl(2.2, 2.2, 0.02, RM['rug'], 0.9, 0.025, 3.9, seg=72, name='rug')
sofa = empty('sofa', loc=(2.85, 0, 4.0))
box(0.95, 0.4, 2.8, RM['sofa'], 0, 0.25, 0, parent=sofa, bevel=0.06)
box(0.3, 0.7, 2.8, RM['sofa2'], 0.38, 0.55, 0, parent=sofa, bevel=0.08)
box(0.95, 0.5, 0.22, RM['sofa2'], 0, 0.35, -1.45, parent=sofa, bevel=0.08)
box(0.95, 0.5, 0.22, RM['sofa2'], 0, 0.35, 1.45, parent=sofa, bevel=0.08)
for cz in (-0.7, 0.7):
    box(0.18, 0.4, 0.6, mat('#c8102e' if cz < 0 else '#f3efe6', 0.9), 0.18, 0.62, cz, parent=sofa, bevel=0.07)
arm = empty('arm', loc=(-1.3, 0, 3.4), ry=math.pi / 2)
box(0.9, 0.42, 0.85, RM['arm'], 0, 0.24, 0, parent=arm, bevel=0.06)
box(0.9, 0.75, 0.2, RM['arm'], 0, 0.55, -0.4, parent=arm, bevel=0.06)
box(0.16, 0.55, 0.85, RM['arm'], -0.45, 0.32, 0, parent=arm, bevel=0.05)
box(0.16, 0.55, 0.85, RM['arm'], 0.45, 0.32, 0, parent=arm, bevel=0.05)
cyl(0.03, 0.03, 1.6, RM['black'], -1.5, 0.8, 2.5, seg=8)
cyl(0.18, 0.26, 0.3, RM['lampshade'], -1.5, 1.65, 2.5, caps=False)
cyl(0.22, 0.22, 0.03, RM['black'], -1.5, 0.015, 2.5)
FL = bpy.data.lights.new('floorlamp', 'POINT'); FL.energy = 120; FL.color = (1.0, 0.8, 0.55); FL.shadow_soft_size = 0.15
fo = bpy.data.objects.new('floorlamp', FL); col.objects.link(fo); fo.location = B(-1.5, 1.6, 2.5)
cyl(0.3, 0.3, 0.04, RM['wood'], 0.9, 0.42, 4.0, seg=40)
cyl(0.04, 0.04, 0.4, RM['dark'], 0.9, 0.2, 4.0, seg=10)
box(0.22, 0.05, 0.16, mat('#b5523b', 0.6), 0.95, 0.465, 4.0, bevel=0.005)    # book on the table
bean = sphere(0.5, RM['bean'], 0.7, 0.27, 5.6, name='bean'); bean.scale = (1, 1, 0.55)

def plant_r(x, z, s):
    cyl(0.28 * s, 0.22 * s, 0.5 * s, RM['pot'], x, 0.25 * s, z)
    for i, (px, py, pz, r) in enumerate([(0, 1.0, 0, 0.36), (0.2, 0.85, 0.12, 0.28), (-0.18, 0.88, -0.1, 0.3), (0.04, 1.25, -0.05, 0.25)]):
        ico(r * s, RM['leaf'] if i % 2 == 0 else RM['leaf2'], x + px * s, py * s, z + pz * s)
plant_r(-4.4, -5.4, 1.1); plant_r(4.4, -0.4, 0.9); plant_r(4.4, 5.4, 1.1); plant_r(-4.4, 5.3, 0.9)

# ---- Liverpool / football corner (original art, no club crests)
ART = os.path.join(HERE, 'art')
def frame_poster(fname, z, w=0.88, h=1.32, y=1.9):
    box(0.05, h + 0.08, w + 0.08, mat('#1b1b1b', 0.4), 5.02, y, z, bevel=0.005)
    img_plane(os.path.join(ART, fname), w, h, 4.99, y, z, rx=math.pi / 2, ry=-math.pi / 2, rough=0.5, name='poster')
frame_poster('poster-liverpool.png', -0.4)
frame_poster('poster-anfield.png', 4.25)
frame_poster('poster-pitch.png', 5.35)
img_plane(os.path.join(ART, 'scarf.png'), 2.3, 0.28, 3.06, 0.84, 4.0, rx=math.pi / 2, ry=-math.pi / 2, rough=0.9, name='scarf')
ballm = img_mat(os.path.join(ART, 'football.png'), 0.35)
me = bpy.data.meshes.new('ball'); bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.22)
uvl = bm.loops.layers.uv.new()
for f in bm.faces:
    for l in f.loops:
        c = l.vert.co.normalized()
        l[uvl].uv = ((math.atan2(c.y, c.x) / (2 * math.pi)) % 1.0, 1.0 - math.acos(max(-1, min(1, c.z))) / math.pi)
bm.to_mesh(me); bm.free()
link('ball', me, ballm, None, (-0.25, 0.24, 4.95), smooth=True)

# ---- Gerrard poster (back wall, between the vision board and the bookshelf)
box(0.93, 1.39, 0.05, mat('#1b1b1b', 0.4), 1.25, 1.9, -6.01, bevel=0.005)
_gp = os.path.join(HERE, 'art_private', 'poster-gerrard-photo.jpg')   # Gio's own photo, kept out of the repo
img_plane(_gp if os.path.exists(_gp) else os.path.join(ART, 'poster-gerrard.png'), 0.85, 1.275, 1.25, 1.9, -5.982, rough=0.5, name='poster-gerrard')

# ---- record player corner: cabinet + turntable + crate of vinyls (decor only)
walnut = mat('#6e4b30', 0.45)
box(1.5, 0.58, 0.48, walnut, -3.4, 0.35, 1.6, bevel=0.015)
for px in (-4.08, -2.72):
    for pz in (1.42, 1.78):
        cyl(0.025, 0.02, 0.06, RM['black'], px, 0.03, pz, seg=8)
box(0.02, 0.4, 0.005, mat('#c9a27e', 0.4), -3.4, 0.36, 1.843, bevel=0)          # door gap
tt = empty('turntable', loc=(-3.75, 0.64, 1.6))
box(0.56, 0.1, 0.42, mat('#2a2522', 0.35), 0, 0.05, 0, parent=tt, bevel=0.01)
cyl(0.17, 0.17, 0.02, mat('#0e0e10', 0.25), -0.06, 0.11, 0, parent=tt, seg=48)
cyl(0.055, 0.055, 0.022, mat('#c8102e', 0.5), -0.06, 0.112, 0, parent=tt, seg=24)
cyl(0.008, 0.008, 0.03, mat('#d8d8d8', 0.2, 0.8), -0.06, 0.125, 0, parent=tt, seg=8)
cyl(0.025, 0.025, 0.06, mat('#d8d8d8', 0.2, 0.8), 0.19, 0.13, -0.13, parent=tt, seg=12)
arm = empty('arm', parent=tt, loc=(0.19, 0.16, -0.13), ry=0.55)
box(0.012, 0.012, 0.3, mat('#d8d8d8', 0.2, 0.8), 0, 0, 0.15, parent=arm, bevel=0)
cyl(0.05, 0.05, 0.05, mat('#7a7a7a', 0.4, 0.6), -2.95, 0.665, 1.5, seg=16)        # small speaker
box(0.22, 0.32, 0.2, mat('#2a2522', 0.5), -2.95, 0.80, 1.6, bevel=0.01)
cyl(0.06, 0.06, 0.01, mat('#4a4a4a', 0.6), -2.95, 0.84, 1.701, seg=20).rotation_euler = (math.pi / 2, 0, 0)
crate = empty('crate', loc=(-2.25, 0, 1.75))
box(0.46, 0.34, 0.03, walnut, 0, 0.17, -0.2, parent=crate, bevel=0.005)
box(0.46, 0.34, 0.03, walnut, 0, 0.17, 0.2, parent=crate, bevel=0.005)
box(0.03, 0.34, 0.4, walnut, -0.22, 0.17, 0, parent=crate, bevel=0.005)
box(0.03, 0.34, 0.4, walnut, 0.22, 0.17, 0, parent=crate, bevel=0.005)
box(0.46, 0.03, 0.4, walnut, 0, 0.015, 0, parent=crate, bevel=0.005)
for i in range(5):
    sl = empty('sleeve', parent=crate, loc=(-0.15 + i * 0.075, 0.2, 0), rx=0.0, ry=math.pi / 2)
    sl.rotation_euler = (math.pi / 2, -0.12 + i * 0.05, math.pi / 2)
    img_plane(os.path.join(ART, 'sleeve-%d.png' % i), 0.32, 0.32, 0, 0, 0, rx=0, ry=0, rough=0.7, name='sleeve').parent = sl
