"""カフェのジオラマを組む部品（素材・基本形・建具・植物・人・車・街並み）。

座標は1単位がおよそ1m。カメラは (+x, -y) の角を正面に見る等角で、
画面の左に見える壁が -y 面、右に見える壁が +x 面になる。
"""
import math
import os
import random

import bpy  # bmesh は bpy を読み込むまで存在しない
import bmesh
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, 'fonts', 'Pacifico-Regular.ttf')

T = Matrix.Translation
I = Matrix.Identity(4)
_mats = {}
_leafmesh = {}
_col = None


def R(deg, axis='Z'):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def S(k):
    return Matrix.Scale(k, 4)


def reset(seed=7):
    global _col
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    _leafmesh.clear()
    _col = bpy.context.scene.collection
    random.seed(seed)
    np.random.seed(seed)


def link(o, M=I):
    _col.objects.link(o)
    o.matrix_world = M
    return o


# ------------------------------------------------------------------ 素材

def rgb(h):
    h = h.lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)


def mat(col, rough=.6, metal=0, emit=0, var=.05, scale=3, bump=0, kind=None, ao=.45, coat=0):
    """色むら・すき間の汚れ・部品ごとの明暗差（属性 v）を持つ標準の素材。

    kind: 'grain-x' などは木目、'plaster' は塗り壁、'asphalt' は舗装。
    """
    key = (col, rough, metal, emit, var, scale, bump, kind, ao, coat)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(col)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Base Color'].default_value = rgb(col)
    if emit:
        b.inputs['Emission Color'].default_value = rgb(col)
        b.inputs['Emission Strength'].default_value = emit
        _mats[key] = m
        return m
    geo = n.new('ShaderNodeNewGeometry')
    tc = n.new('ShaderNodeTexCoord')
    src = geo.outputs['Position']
    if kind and kind.startswith('grain'):
        mp = n.new('ShaderNodeMapping')
        k = {'x': (1.2, 16, 16), 'y': (16, 1.2, 16), 'z': (16, 16, 1.2)}[kind[-1]]
        mp.inputs['Scale'].default_value = k
        l.new(tc.outputs['Object'], mp.inputs['Vector'])
        src = mp.outputs[0]
    nz = n.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 1 if kind and kind.startswith('grain') else scale
    nz.inputs['Detail'].default_value = 7
    nz.inputs['Roughness'].default_value = .62
    l.new(src, nz.inputs['Vector'])
    mr = n.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = .3, .7
    mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = 1 - var, 1 + var
    l.new(nz.outputs[0], mr.inputs['Value'])
    at = n.new('ShaderNodeAttribute')
    at.attribute_name = 'v'
    ad = n.new('ShaderNodeMath')
    l.new(mr.outputs[0], ad.inputs[0])
    l.new(at.outputs['Fac'], ad.inputs[1])
    hsv = n.new('ShaderNodeHueSaturation')
    hsv.inputs['Color'].default_value = rgb(col)
    l.new(ad.outputs[0], hsv.inputs['Value'])
    out = hsv.outputs[0]
    if ao:
        an = n.new('ShaderNodeAmbientOcclusion')
        an.samples = 4
        an.inputs['Distance'].default_value = .35
        mx = n.new('ShaderNodeMixRGB')
        mx.blend_type = 'MULTIPLY'
        mx.inputs[0].default_value = ao
        l.new(out, mx.inputs[1])
        l.new(an.outputs['AO'], mx.inputs[2])
        out = mx.outputs[0]
    l.new(out, b.inputs['Base Color'])
    if kind == 'plaster':
        bump = bump or .25
    if kind == 'asphalt':
        bump = bump or .35
        nz.inputs['Detail'].default_value = 12
        nz.inputs['Roughness'].default_value = .8
    if kind and kind.startswith('grain'):
        bump = bump or .12
    if bump:
        bp = n.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = .03
        l.new(nz.outputs[0], bp.inputs['Height'])
        l.new(bp.outputs[0], b.inputs['Normal'])
        rr = n.new('ShaderNodeMapRange')
        rr.inputs['To Min'].default_value = max(0, rough - .15)
        rr.inputs['To Max'].default_value = min(1, rough + .15)
        l.new(nz.outputs[0], rr.inputs['Value'])
        l.new(rr.outputs[0], b.inputs['Roughness'])
    _mats[key] = m
    return m


def lit(col='#ffae58', e=1.0):
    """窓あかり。部屋ごとに明るさを変える（属性 v を発光へ掛ける）。"""
    key = ('lit', col, e)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new('lit')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = rgb('#3a2c22')
    b.inputs['Roughness'].default_value = .12
    b.inputs['Emission Color'].default_value = rgb(col)
    at, ma = n.new('ShaderNodeAttribute'), n.new('ShaderNodeMath')
    at.attribute_name = 'v'
    ma.operation = 'MULTIPLY_ADD'
    ma.inputs[1].default_value = ma.inputs[2].default_value = e
    l.new(at.outputs['Fac'], ma.inputs[0])
    l.new(ma.outputs[0], b.inputs['Emission Strength'])
    _mats[key] = m
    return m


def wood(col='#94603a', axis='x', rough=.5):
    return mat(col, rough, var=.24, kind='grain-' + axis)


def vcol(name='leaf', rough=.55, trans=.25):
    """頂点色（属性 Col）をそのまま使う素材。葉と芝に使う。"""
    key = ('vcol', name, rough, trans)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = .25
    a = n.new('ShaderNodeAttribute')
    a.attribute_name = 'Col'
    l.new(a.outputs['Color'], b.inputs['Base Color'])
    if trans:
        t = n.new('ShaderNodeBsdfTranslucent')
        l.new(a.outputs['Color'], t.inputs[0])
        mx = n.new('ShaderNodeMixShader')
        mx.inputs[0].default_value = trans
        l.new(b.outputs[0], mx.inputs[1])
        l.new(t.outputs[0], mx.inputs[2])
        l.new(mx.outputs[0], n['Material Output'].inputs[0])
    _mats[key] = m
    return m


def glass(tint='#dff1ef', refl=1.45):
    key = ('glass', tint, refl)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new('glass')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    o = n.new('ShaderNodeOutputMaterial')
    mx = n.new('ShaderNodeMixShader')
    t = n.new('ShaderNodeBsdfTransparent')
    g = n.new('ShaderNodeBsdfGlossy')
    f = n.new('ShaderNodeFresnel')
    t.inputs[0].default_value = rgb(tint)
    g.inputs['Roughness'].default_value = .04
    f.inputs[0].default_value = refl
    # 裏から入る光は全反射させない（板の裏面で真っ黒になる）
    ge, ml = n.new('ShaderNodeNewGeometry'), n.new('ShaderNodeMath')
    ml.operation = 'MULTIPLY_ADD'
    inv = n.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1
    l.new(ge.outputs['Backfacing'], inv.inputs[1])
    l.new(f.outputs[0], ml.inputs[0])
    l.new(inv.outputs[0], ml.inputs[1])
    ml.inputs[2].default_value = 0
    l.new(ml.outputs[0], mx.inputs[0])
    l.new(t.outputs[0], mx.inputs[1])
    l.new(g.outputs[0], mx.inputs[2])
    l.new(mx.outputs[0], o.inputs[0])
    _mats[key] = m
    return m


# ---------------------------------------------------------------- 基本形

def _attr(me, vals):
    a = me.attributes.new('v', 'FLOAT', 'FACE')
    a.data.foreach_set('value', vals)


def obj(verts, faces, m, M=I, bevel=0, smooth=False, seg=2, v=None):
    me = bpy.data.meshes.new('o')
    me.from_pydata([tuple(p) for p in verts], [], faces)
    me.update(calc_edges=True)
    me.materials.append(m)
    if v is not None:
        _attr(me, [v] * len(faces) if isinstance(v, (int, float)) else v)
    o = link(bpy.data.objects.new('o', me), M)
    if smooth or bevel:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if bevel:
        bv = o.modifiers.new('b', 'BEVEL')
        bv.width, bv.segments, bv.limit_method, bv.harden_normals = bevel, seg, 'ANGLE', True
    elif smooth:
        me.set_sharp_from_angle(angle=math.radians(40))
    return o


_BV = np.array([(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]) / 2
_BF = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def boxes(items, m, M=I, bevel=.015, jitter=.1):
    """箱をまとめて1つの形にする。items = [(中心, 寸法[, 傾き行列])]。1個ずつ明るさが少し違う。"""
    vs, fs, sh = [], [], []
    for it in items:
        c, s = it[0], it[1]
        p = _BV * np.array(s)
        if len(it) > 2 and it[2] is not None:
            p = p @ np.array(it[2].to_3x3()).T
        k = len(vs)
        vs += [tuple(q) for q in p + np.array(c)]
        fs += [tuple(k + i for i in f) for f in _BF]
        sh += [random.uniform(-jitter, jitter)] * 6
    if not vs:
        return None
    return obj(vs, fs, m, M, bevel, v=sh)


def box(M, c, s, m, bevel=.025):
    return boxes([(c, s)], m, M, min(bevel, min(s) * .42), 0)


def prism(pts, z0, z1, m, M=I, bevel=.03):
    n = len(pts)
    v = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    f = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    f += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return obj(v, f, m, M, bevel)


def lathe(M, prof, m, seg=32, ang=360):
    v, f = [], []
    full = ang == 360
    cols = seg if full else seg + 1
    for r, z in prof:
        for i in range(cols):
            a = math.radians(ang) * i / seg
            v.append((r * math.cos(a), r * math.sin(a), z))
    for j in range(len(prof) - 1):
        for i in range(seg):
            a, b = j * cols + i, j * cols + (i + 1) % cols
            f.append((a, b, b + cols, a + cols))
    return obj(v, f, m, M, 0, True)


def cyl(M, r, z0, z1, m, seg=24, r2=None):
    r2 = r if r2 is None else r2
    e = min(.02, r * .25, abs(z1 - z0) * .3)
    return lathe(M, [(0, z0), (r - e, z0), (r, z0 + e), (r2, z1 - e), (max(0, r2 - e), z1), (0, z1)], m, seg)


def ball(M, r, m, sub=3, sq=(1, 1, 1)):
    me = bpy.data.meshes.new('b')
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts:
        v.co = Vector((v.co.x * sq[0], v.co.y * sq[1], v.co.z * sq[2]))
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return link(bpy.data.objects.new('b', me), M)


def tube(pts, r, m, M=I, cyclic=False, res=3):
    c = bpy.data.curves.new('t', 'CURVE')
    c.dimensions = '3D'
    c.bevel_depth, c.bevel_resolution, c.use_fill_caps = r, res, True
    s = c.splines.new('POLY')
    s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts):
        p.co = (*q, 1)
    s.use_cyclic_u = cyclic
    s.use_smooth = True
    c.materials.append(m)
    return link(bpy.data.objects.new('t', c), M)


def ring(M, r, t, m, n=48):
    return tube([(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0) for i in range(n)], t, m, M, True)


def text(M, s, size, m, depth=.03, spacing=1.0):
    """壁に沿って立てた文字（M の xz 面、手前が -y）。"""
    c = bpy.data.curves.new('tx', 'FONT')
    c.body, c.size, c.extrude = s, size, depth
    c.bevel_depth = min(.008, size * .014)      # 小さな文字を同じ太さで縁取ると、線どうしがくっついて読めなくなる
    c.space_character = spacing
    c.align_x, c.align_y = 'CENTER', 'CENTER'
    c.font = bpy.data.fonts.load(FONT, check_existing=True)
    c.materials.append(m)
    return link(bpy.data.objects.new('tx', c), M @ R(90, 'X'))


def lamp(p, col, power, size=.4, kind='POINT', rot=None, shape=None):
    d = bpy.data.lights.new('l', kind)
    d.color, d.energy = rgb(col)[:3], power
    if kind == 'AREA':
        d.size = size
        if shape:
            d.shape, d.size_y = 'RECTANGLE', shape
    else:
        d.shadow_soft_size = size
    o = link(bpy.data.objects.new('l', d), T(p) @ (rot or I))
    o.visible_camera = False
    return o


# ------------------------------------------------------------------ 植物

def _set_col(me, cols):
    a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', np.c_[cols, np.ones(len(cols))].ravel())


def _mix(palette, n):
    p = np.array([rgb(c)[:3] for c in palette])
    i = np.random.randint(0, len(p), n)
    return p[i] * np.random.uniform(.8, 1.18, (n, 1))


def leaves(blobs, palette, size=.085, dens=230, key=None):
    """葉を1枚ずつ、かたまり（blobs = [(中心, 半径)]）の表面近くへ植える。法線は外向きにして柔らかく見せる。"""
    if key and key in _leafmesh:
        return _leafmesh[key]
    P, N, C = [], [], []
    for c, r in blobs:
        n = int(dens * 4 * math.pi * r * r)
        d = np.random.normal(size=(n, 3))
        d /= np.linalg.norm(d, axis=1)[:, None]
        rr = r * np.random.uniform(.72, 1.06, (n, 1)) ** .8
        bumpy = 1 + .1 * np.sin(d[:, :1] * 9 + c[0] * 5) * np.sin(d[:, 1:2] * 8) + .08 * np.sin(d[:, 2:] * 11)
        p = np.array(c) + d * rr * bumpy
        shade = np.clip(.62 + .38 * (d[:, 2:] * .6 + (rr / r) * .75), .4, 1.15)
        P.append(p)
        N.append(d)
        C.append(_mix(palette, n) * shade)
    P, N, C = map(np.concatenate, (P, N, C))
    n = len(P)
    t = np.cross(N + np.random.normal(scale=.55, size=(n, 3)), np.random.normal(size=(n, 3)))
    t /= np.linalg.norm(t, axis=1)[:, None]
    q = np.cross(N + np.random.normal(scale=.55, size=(n, 3)), t)
    q /= np.linalg.norm(q, axis=1)[:, None]
    s = size * np.random.uniform(.7, 1.3, (n, 1))
    V = np.stack([P - t * s, P - q * s * .55, P + t * s, P + q * s * .55], 1).reshape(-1, 3)
    me = bpy.data.meshes.new('leaf')
    me.vertices.add(n * 4)
    me.vertices.foreach_set('co', V.ravel())
    me.loops.add(n * 4)
    me.loops.foreach_set('vertex_index', np.arange(n * 4))
    me.polygons.add(n)
    me.polygons.foreach_set('loop_start', np.arange(n) * 4)
    me.update(calc_edges=True)
    _set_col(me, np.repeat(C, 4, 0))
    me.polygons.foreach_set('use_smooth', [True] * n)
    up = N + np.array((0, 0, .35))
    up /= np.linalg.norm(up, axis=1)[:, None]
    me.normals_split_custom_set_from_vertices(np.repeat(up, 4, 0))
    me.materials.append(vcol('leaf', .5, .22))
    if key:
        _leafmesh[key] = me
    return me


GREEN = ('#7da047', '#92b354', '#668b3c', '#a5bf62')
FRESH = ('#9dbb52', '#b4cc68', '#86a846', '#c6d678')
DEEP = ('#4f7a45', '#5f8c4d', '#3f6839', '#79a05a')
SAKURA = ('#f3b6c6', '#f9d2dc', '#e896ae', '#ffe6ec')
AUTUMN = ('#d98a35', '#e8a94a', '#c26a2c', '#eec065')
TEAL = ('#3fa39a', '#5cc4b4', '#2f817f', '#8adccb')
VIOLET = ('#a98be0', '#c6aef2', '#8a68c8', '#e2d4ff')
GOLD = ('#e8c35a', '#f5dc86', '#cfa03c', '#fff0b8')


def tree(M, s=1.0, palette=GREEN, trunk='#7c5a3e'):
    tr = wood(trunk, 'z', .85)
    N = M @ S(s) @ R(random.uniform(0, 360))
    lathe(N, [(.27, 0), (.17, .16), (.13, .7), (.1, 1.5), (.05, 2.2)], tr, 12)
    for a in (20, 140, 255):
        x, y = math.cos(math.radians(a)), math.sin(math.radians(a))
        tube([(0, 0, .95), (x * .28, y * .28, 1.4), (x * .5, y * .5, 1.8)], .045, tr, N)
    blobs = [((0, 0, 2.55), .74), ((.52, .12, 2.12), .52), ((-.48, .3, 2.1), .54), ((.05, -.52, 2.05), .54),
             ((-.32, -.34, 2.62), .46), ((.32, .42, 2.62), .46), ((.02, .05, 3.08), .42)]
    me = leaves(blobs, palette, .075, 260, ('tree', palette))
    link(bpy.data.objects.new('lf', me), N)
    core = mat('#4a5c2c' if palette in (GREEN, FRESH, DEEP) else palette[2], .9)
    for c, r in blobs:
        ball(N @ T(c), r * .78, core, 2)


def pine(M, s=1.0, palette=DEEP):
    N = M @ S(s) @ R(random.uniform(0, 360))
    cyl(N, .13, 0, .8, wood('#6d4c34', 'z', .85), 10)
    blobs = []
    for z, r in ((.95, .72), (1.35, .6), (1.75, .5), (2.15, .38), (2.5, .27), (2.8, .16)):
        k = max(3, int(r * 9))
        for i in range(k):
            a = 2 * math.pi * i / k + z
            blobs.append(((math.cos(a) * r * .62, math.sin(a) * r * .62, z), r * .42))
        blobs.append(((0, 0, z + .1), r * .55))
    link(bpy.data.objects.new('lf', leaves(blobs, palette, .06, 230, ('pine', palette))), N)


def bush(M, r=.4, palette=GREEN, flower=None):
    N = M @ S(r / .4) @ R(random.uniform(0, 360))
    blobs = [((0, 0, .26), .3), ((.2, .06, .2), .23), ((-.18, .12, .2), .23), ((.02, -.2, .19), .22)]
    link(bpy.data.objects.new('lf', leaves(blobs, palette, .042, 620, ('bush', palette))), N)
    ball(N @ T((0, 0, .2)), .26, mat('#465a2c', .9), 2)
    if flower:
        flowers([(random.gauss(0, .16), random.gauss(0, .16), 0) for _ in range(16)], flower, N, dome=True)


def flowers(pts, palette, M=I, dome=False, size=.045):
    for c in palette:
        me_items = []
        for x, y, z in pts:
            if random.random() > 1 / len(palette):
                continue
            h = (.5 - 1.1 * (x * x + y * y)) if dome else z + random.uniform(.12, .2)
            me_items.append((x, y, h))
        for p in me_items:
            k = random.uniform(.8, 1.2) * size
            N = M @ T(p) @ R(random.uniform(0, 90)) @ R(random.uniform(-20, 20), 'X')
            for i in range(5):
                a = i * 72
                ball(N @ R(a) @ T((k * .75, 0, 0)), k * .62, mat(c, .55, var=0, ao=0), 1, (1, .8, .35))
            ball(N @ T((0, 0, k * .2)), k * .42, mat('#ffd24a', .5, var=0, ao=0), 1)


def grass(x0, x1, y0, y1, z=.05, dens=95, palette=('#93b257', '#a9c069', '#7f9f49', '#b9c97c'), hole=None, h=(.07, .17)):
    """芝。葉を1本ずつ立て、低い周波の色むらで単調さを消す。hole(x, y) が真の場所には植えない。"""
    n = int((x1 - x0) * (y1 - y0) * dens)
    if n <= 0:
        return
    x, y = np.random.uniform(x0, x1, n), np.random.uniform(y0, y1, n)
    if hole:
        keep = ~hole(x, y)
        x, y = x[keep], y[keep]
        n = len(x)
    big = .5 + .5 * np.sin(x * .7 + np.sin(y * .5) * 1.7) * np.sin(y * .62 + np.cos(x * .4))
    ht = np.random.uniform(*h, n) * (.75 + .5 * big)
    a = np.random.uniform(0, 6.283, n)
    w = .018
    dx, dy = np.cos(a) * w, np.sin(a) * w
    lx, ly = np.random.normal(0, .035, n), np.random.normal(0, .035, n)
    zz = np.full(n, z)
    V = np.stack([np.c_[x - dx, y - dy, zz], np.c_[x + dx, y + dy, zz], np.c_[x + lx, y + ly, zz + ht]], 1).reshape(-1, 3)
    C = _mix(palette, n) * (.84 + .3 * big[:, None])
    me = bpy.data.meshes.new('grass')
    me.vertices.add(n * 3)
    me.vertices.foreach_set('co', V.ravel())
    me.loops.add(n * 3)
    me.loops.foreach_set('vertex_index', np.arange(n * 3))
    me.polygons.add(n)
    me.polygons.foreach_set('loop_start', np.arange(n) * 3)
    me.update(calc_edges=True)
    cc = np.repeat(C, 3, 0)
    cc[0::3] *= .62
    cc[1::3] *= .62
    _set_col(me, cc)
    me.polygons.foreach_set('use_smooth', [True] * n)
    nn = np.tile(np.array((0, 0, 1.0)), (n * 3, 1))
    me.normals_split_custom_set_from_vertices(nn)
    me.materials.append(vcol('grass', .7, .15))
    link(bpy.data.objects.new('gr', me))


def pot(M, s=1.0, flower=None, palette=GREEN, col='#bf6b45', topiary=False):
    N = M @ S(s)
    lathe(N, [(0, 0), (.19, 0), (.2, .02), (.27, .34), (.31, .35), (.32, .44), (.28, .45), (.26, .39), (0, .38)], mat(col, .75, var=.12, scale=7), 28)
    if topiary:
        cyl(N, .03, .35, .8, wood('#7c5a3e', 'z'), 8)
        for z, r in ((.72, .27), (1.12, .2)):
            link(bpy.data.objects.new('lf', leaves([((0, 0, 0), r)], palette, .036, 900)), N @ T((0, 0, z)))
            ball(N @ T((0, 0, z)), r * .8, mat('#465a2c', .9), 2)
    else:
        bush(N @ T((0, 0, .33)), .37, palette, flower)


# ------------------------------------------------------------------ 建具

def wallM(p0, p1, z=0):
    """壁の座標系。原点は外から見て左下、+x が右、-y が手前、+z が上。"""
    d = Vector((p1[0] - p0[0], p1[1] - p0[1]))
    return T((p0[0], p0[1], z)) @ Matrix.Rotation(math.atan2(d.y, d.x), 4, 'Z'), d.length


def wall(M, L, H, holes, m, t=.22, pattern=None):
    """穴（x中心, z下端, 幅, 高さ）を開けた壁。pattern='brick'/'board'/'panel' は表面を実際に積む。"""
    xs = sorted({0, L, *[h[0] - h[2] / 2 for h in holes], *[h[0] + h[2] / 2 for h in holes]})
    zs = sorted({0, H, *[h[1] for h in holes], *[h[1] + h[3] for h in holes]})
    inside = lambda x, z: any(abs(x - h[0]) < h[2] / 2 and h[1] < z < h[1] + h[3] for h in holes)
    it = []
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(zs, zs[1:]):
            if not inside((a + b) / 2, (c + d) / 2):
                it.append((((a + b) / 2, t / 2, (c + d) / 2), (b - a, t, d - c)))
    boxes(it, m, M, 0, 0)
    if pattern:
        kind, col, z0, z1 = pattern
        bw, bh, gap, dep = {'brick': (.34, .125, .018, .035), 'board': (2.4, .19, .012, .05), 'stone': (.62, .3, .02, .05), 'vboard': (.2, 9, .012, .05)}[kind]
        it = []
        z, r = z0, 0
        while z < z1 - .02:
            hh = min(bh, z1 - z)
            x = -(bw / 2 if r % 2 and kind != 'vboard' else 0) - (random.uniform(0, 1) if kind == 'board' else 0)
            while x < L:
                a, b = max(0, x), min(L, x + bw)
                segs = [(a, b)]
                for h in holes:
                    if h[1] < z + hh / 2 < h[1] + h[3] or (kind == 'vboard' and h[1] < z1 and h[1] + h[3] > z0):
                        n = []
                        for p, q in segs:
                            u, w = h[0] - h[2] / 2, h[0] + h[2] / 2
                            if q <= u or p >= w:
                                n.append((p, q))
                            else:
                                n += [(p, u)] if p < u else []
                                n += [(w, q)] if q > w else []
                        segs = n
                for p, q in segs:
                    if q - p > .03:
                        it.append((((p + q) / 2, -dep / 2, z + hh / 2), (q - p - gap, dep, hh - gap)))
                x += bw
            z += bh
            r += 1
        pm = mat(col, .82, var=.14, scale=9, bump=.3) if kind in ('brick', 'stone') else wood(col, 'z' if kind == 'vboard' else 'x', .6)
        boxes(it, pm, M, .008, .13)


def window(M, x, z, w, h, frame='#5c3b27', panes=2, bar=True, sill=True, box_flowers=None, curtain=None, gl=None):
    """開口に入れる窓。z は下端。"""
    fr = wood(frame, 'x', .45)
    fz = wood(frame, 'z', .45)
    N = M @ T((x, 0, z))
    f = .075
    boxes([((0, -.02, f / 2), (w + .06, .2, f)), ((0, -.02, h - f / 2), (w + .06, .2, f))], fr, N)
    boxes([((s * (w / 2 - f / 2), -.02, h / 2), (f, .2, h)) for s in (-1, 1)]
          + [((-w / 2 + w * i / panes, .02, h / 2), (.05, .1, h)) for i in range(1, panes)], fz, N)
    if bar:
        boxes([((0, .02, h * .7), (w, .08, .045))], fr, N)
    box(N, (0, .05, h / 2), (w - .05, .012, h - .05), gl or glass(), 0)
    if sill:
        box(N, (0, -.13, -.05), (w + .26, .3, .09), fr)
    if curtain:
        cm = mat(curtain, .9, var=.05)
        for s in (-1, 1):
            pts = [(s * (w / 2 - .06 - j * w * .028), .16 + (.03 if j % 2 else -.02)) for j in range(9)]
            v = [(px, py, .06) for px, py in pts] + [(px, py, h - .05) for px, py in pts]
            obj(v, [(j, j + 1, j + 10, j + 9) for j in range(8)], cm, N, 0, True)
    if box_flowers:
        box(N, (0, -.3, -.02), (w * .92, .26, .22), wood('#7a4e33', 'x'))
        k = max(2, int(w / .34))
        for i in range(k):
            bush(N @ T((-w * .4 + .8 * w * i / (k - 1), -.3, .05)), .2, GREEN, box_flowers)


def door(M, x, w=1.15, h=2.2, col='#3d6f66', glow=.9, frame='#50331f', double=False, arch=False):
    N = M @ T((x, 0, 0))
    d, dz = mat(col, .38, var=.06, coat=.3), wood(frame, 'z', .45)
    boxes([((s * (w / 2 + .08), -.03, h / 2 + .04), (.16, .3, h + .08)) for s in (-1, 1)] + [((0, -.03, h + .1), (w + .4, .34, .2))], dz, N)
    leafs = ((-w / 4, w / 2), (w / 4, w / 2)) if double else ((0, w),)
    for cx, ww in leafs:
        L = N @ T((cx, 0, 0))
        st = .13
        boxes([((s * (ww / 2 - st / 2), .02, h / 2), (st, .09, h)) for s in (-1, 1)]
              + [((0, .02, st), (ww, .09, st * 2)), ((0, .02, h - st / 2), (ww, .09, st)), ((0, .02, h * .4), (ww, .09, st))], d, L)
        box(L, (0, .04, h * .23), (ww - .2, .05, h * .24), d)
        boxes([((0, .02, h * .68), (.04, .06, h * .5)), ((0, .02, h * .7), (ww - .2, .06, .04))], d, L, .005)
        box(L, (0, .05, h * .68), (ww - .22, .012, h * .5), glass('#ffe9c4'), 0)
    hx = .06 if double else w / 2 - .1
    tube([(hx, -.1, h * .4), (hx, -.14, h * .44), (hx, -.14, h * .55), (hx, -.1, h * .59)], .018, mat('#e2b04a', .22, 1), N)


def awning(M, x, z, w, out=.95, drop=.5, c1='#c9543c', c2='#fbeed6', stripe=.3, scallop=True):
    """布の日よけ。縞ごとに少したわませ、裾は半円に落とす。"""
    n = max(3, int(round(w / stripe)))
    n += 1 - n % 2
    st = w / n
    N = M @ T((x - w / 2, 0, z))
    metal = mat('#4a423c', .4, .7)
    for i in range(n):
        m = mat(c1 if i % 2 == 0 else c2, .85, var=.07, scale=5)
        a = i * st
        v, f = [], []
        K = 5
        for k in range(K + 1):
            q = k / K
            sag = -.045 * math.sin(math.pi * q)
            for j in range(3):
                u = a + st * j / 2
                v.append((u, -out * q, -drop * q + sag - (.012 if j == 1 else 0)))
        for k in range(K):
            for j in range(2):
                p = k * 3 + j
                f.append((p, p + 3, p + 4, p + 1))
        o = obj(v, f, m, N, 0, True)
        o.modifiers.new('s', 'SOLIDIFY').thickness = .02
        k = 9
        pts = [(a, -drop)]
        for j in range(k + 1):
            t = math.pi * j / k
            pts.append((a + st / 2 - math.cos(t) * st / 2, -drop - .12 - (math.sin(t) * .1 if scallop else 0)))
        pts.append((a + st, -drop))
        q = len(pts)
        o = obj([(px, -out, pz) for px, pz in pts], [tuple(range(q))], m, N)
        o.modifiers.new('s', 'SOLIDIFY').thickness = .02
    tube([(0, -out, -drop), (w, -out, -drop)], .022, metal, N)
    for s in (.06, w - .06):
        tube([(s, 0, -drop - .1), (s, -out, -drop - .02)], .018, metal, N)


def cup(M, s=1.0, body='#fbf4e6', coffee='#3d1e10', saucer=True, metal=0, latte=True, seg=36):
    N = M @ S(s)
    b = mat(body, .16 if not metal else .22, metal, var=.01, ao=.2, coat=.5)
    lathe(N, [(0, .07), (.26, .07), (.28, .05), (.32, .05), (.34, .1), (.46, .26), (.55, .5), (.59, .78), (.575, .8), (.55, .78), (.5, .5), (.42, .28), (.3, .14), (0, .13)], b, seg)
    lathe(N, [(0, .69), (.54, .69), (.555, .7)], mat(coffee, .1, var=0, ao=0), seg)
    if latte:
        lt = mat('#d9a56c', .3, var=0, ao=0)
        for px, py, r in ((-.09, .04, .13), (.09, .04, .13), (0, -.08, .13)):
            ball(N @ T((px, py, .69)), r, lt, 2, (1, 1, .06))
    pts = [(.5 + .3 * math.sin(math.pi * i / 12) ** .75, 0, .22 + .44 * i / 12) for i in range(13)]
    tube(pts, .055, b, N)
    if saucer:
        lathe(N, [(0, .02), (.3, .02), (.62, .07), (.86, .15), (.88, .17), (.85, .18), (.6, .1), (.3, .05), (0, .05)], b, seg)


def wall_lamp(M, x, z, glow=2.5, style='#2f2a28'):
    N = M @ T((x, 0, z))
    b = mat(style, .4, .7)
    box(N, (0, -.03, 0), (.12, .06, .26), b)
    tube([(0, -.05, .05), (0, -.2, .2), (0, -.3, .16)], .018, b, N)
    lathe(N @ T((0, -.3, 0)), [(.02, .17), (.11, .1), (.12, .08)], b, 16)
    ball(N @ T((0, -.3, .02)), .075, mat('#ffcf87', .4, emit=glow), 2)


def lantern(M, s=1.0, col='#e0503a', glow=2.0):
    N = M @ S(s)
    k = mat('#2a2220', .5)
    lathe(N, [(.08, -.22), (.17, -.15), (.2, 0), (.17, .15), (.08, .22)], mat(col, .6, emit=glow), 20)
    cyl(N, .09, .2, .26, k, 14)
    cyl(N, .09, -.26, -.2, k, 14)
    tube([(0, 0, -.26), (0, 0, -.42)], .012, mat('#e2b04a', .5), N)


def string_lights(pts, n=9, sag=.35, glow=4, cols=('#ffd48a',), wire='#2b2522'):
    """2点ずつを結ぶ電球の紐。"""
    for a, b in zip(pts, pts[1:]):
        a, b = Vector(a), Vector(b)
        P = [a.lerp(b, i / 24) - Vector((0, 0, sag * math.sin(math.pi * i / 24))) for i in range(25)]
        tube(P, .012, mat(wire, .6), res=1)
        for i in range(1, n):
            p = a.lerp(b, i / n) - Vector((0, 0, sag * math.sin(math.pi * i / n) + .07))
            cyl(T(p), .022, .02, .07, mat(wire, .6), 8)
            ball(T(p), .05, mat(cols[i % len(cols)], .4, emit=glow), 2)


def shingles(M, w, slope, col, tw=.3, th=.26, var=.2):
    """M の xy 面（+y が上り）へ瓦を1枚ずつ重ねる。"""
    it = []
    for r in range(int(math.ceil(slope / th))):
        y = r * th
        off = tw / 2 if r % 2 else 0
        x = -w / 2 - off
        while x < w / 2:
            a, b = max(-w / 2, x), min(w / 2, x + tw)
            if b - a > .04:
                it.append((((a + b) / 2, y + th * .55, .035), (b - a - .012, min(th * 1.25, slope - y + .02), .045), R(5, 'X')))
            x += tw
    boxes(it, mat(col, .75, var=.12, scale=8, bump=.2), M, .012, var)


def gable(M, w, d, z, rise, col, ov=.35, wallm=None, trim='#f3e8d4'):
    """切妻屋根。棟は x 方向。"""
    half = d / 2 + ov
    sl = math.hypot(half, rise + ov * rise / (d / 2))
    ang = math.degrees(math.atan2(rise, d / 2))
    zt = z + rise
    if wallm:
        for s in (-1, 1):
            x = s * (w / 2 - .11)
            obj([(x - .1, -d / 2, z), (x - .1, d / 2, z), (x - .1, 0, zt), (x + .1, -d / 2, z), (x + .1, d / 2, z), (x + .1, 0, zt)],
                [(0, 2, 1), (3, 4, 5), (0, 3, 5, 2), (1, 2, 5, 4), (0, 1, 4, 3)], wallm, M)
    base = wood('#6b4a35', 'x', .7)
    for s in (0, 180):
        N = M @ R(s) @ T((0, -half, z - ov * rise / (d / 2))) @ R(ang, 'X')
        box(N, (0, sl / 2, .02), (w + ov * 2, sl, .07), base, .01)
        shingles(N @ T((0, 0, .06)), w + ov * 2, sl, col)
        for q in (-1, 1):
            box(N, (q * (w / 2 + ov), sl / 2, .05), (.09, sl + .04, .16), wood(trim, 'y', .6))
    box(M, (0, 0, zt + .1), (w + ov * 2 + .06, .22, .1), mat(col, .7))


def hip(M, w, d, z, rise, col, ov=.4, top=0.0, seg=.26):
    """寄棟（top>0 なら上を平らに残す）。段ごとに瓦を回す。"""
    W, D = w / 2 + ov, d / 2 + ov
    n = max(3, int(math.hypot(rise, min(W, D)) / seg))
    it = []
    k = min(W, D) - top
    for r in range(n):
        q = r / n
        a, b, zz = W - k * q, D - k * q, z + rise * q
        a2 = k / n
        for s in (-1, 1):
            c = max(1, int(2 * a / .3))
            for i in range(c):
                it.append(((-a + (i + .5) * 2 * a / c, s * (b - a2 * .4), zz + .05), (2 * a / c - .015, a2 * 1.35, .06), R(-s * math.degrees(math.atan2(rise, k)) * -.92 if s < 0 else -math.degrees(math.atan2(rise, k)) * .92, 'X')))
            c = max(1, int(2 * b / .3))
            for i in range(c):
                it.append(((s * (a - a2 * .4), -b + (i + .5) * 2 * b / c, zz + .05), (a2 * 1.35, 2 * b / c - .015, .06), R(s * math.degrees(math.atan2(rise, k)) * .92, 'Y')))
    boxes(it, mat(col, .7, var=.12, scale=8), M, .01, .17)
    e = .06
    v = [(-W + e, -D + e, z), (W - e, -D + e, z), (W - e, D - e, z), (-W + e, D - e, z)]
    v += [(sx * (W - k), sy * (D - k), z + rise) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    obj(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat(col, .8), M)


def cornice(poly_at, z, col='#efe2c8', dentil=True, h=.36, out=.2, edges=None):
    """軒蛇腹。poly_at(d) は外周を d だけ広げた多角形を返す。"""
    m = mat(col, .7, var=.05)
    prism(poly_at(out * .35), z, z + h * .35, m)
    prism(poly_at(out * .65), z + h * .35, z + h * .7, m)
    prism(poly_at(out), z + h * .7, z + h, m)
    if dentil and edges:
        for M, L in edges:
            n = int(L / .26)
            boxes([(((i + .5) * L / n, -out * .55, z + h * .2), (.12, .12, .13)) for i in range(n)], m, M, .01, .04)


# -------------------------------------------------------------- 家具・小物

def chair(M, col='#8a5b3a'):
    w, z = wood(col, 'x'), wood(col, 'z')
    it = [((sx * .17, sy * .17, .22), (.045, .045, .44), R(sx * 4, 'Y')) for sx in (-1, 1) for sy in (-1, 1)]
    it += [((sx * .17, .2, .67), (.045, .045, .5), R(-7, 'X')) for sx in (-1, 1)]
    boxes(it, z, M, .01)
    boxes([((0, -.09, .455), (.42, .12, .04)), ((0, .03, .455), (.42, .11, .04)), ((0, .15, .455), (.42, .11, .04)),
           ((0, .215, .66), (.36, .03, .07)), ((0, .23, .8), (.38, .03, .1))], w, M, .012)


def parasol(M, c1, c2, r=1.25, h=2.5):
    cyl(M, .035, 0, h, wood('#c79a68', 'z'), 12)
    cyl(M, .24, 0, .08, mat('#6d6a66', .8), 20)
    n = 12
    for i in range(n):
        m = mat(c1 if i % 2 == 0 else c2, .85, var=.06)
        v, f = [], []
        K, J = 6, 4
        for k in range(K + 1):
            q = k / K
            for j in range(J + 1):
                a = 2 * math.pi * (i + j / J) / n
                bow = 1 - .035 * math.sin(math.pi * j / J) * q
                v.append((r * q * bow * math.cos(a), r * q * bow * math.sin(a), h - .5 * q ** 1.55 + .012 * math.sin(math.pi * j / J) * q * -3))
        for k in range(K):
            for j in range(J):
                p = k * (J + 1) + j
                f.append((p, p + J + 1, p + J + 2, p + 1))
        b = len(v)
        for j in range(J + 1):
            a = 2 * math.pi * (i + j / J) / n
            bow = 1 - .035 * math.sin(math.pi * j / J)
            v.append((r * bow * math.cos(a), r * bow * math.sin(a), h - .5 - .14 - .05 * math.sin(math.pi * j / J)))
        for j in range(J):
            f.append((K * (J + 1) + j, b + j, b + j + 1, K * (J + 1) + j + 1))
        obj(v, f, m, M, 0, True).modifiers.new('s', 'SOLIDIFY').thickness = .015
    ball(M @ T((0, 0, h + .04)), .05, mat('#e2b04a', .3, 1), 2)


def table(M, shade=None, chairs=2, col='#9a683f', square=False):
    k = mat('#35302d', .45, .6)
    cyl(M, .035, 0, .7, k, 12)
    lathe(M, [(0, 0), (.26, 0), (.27, .03), (.06, .07), (0, .07)], k, 24)
    if square:
        boxes([((0, -.36 + i * .18, .73), (.94, .17, .045)) for i in range(5)], wood(col, 'x'), M, .012)
    else:
        lathe(M, [(0, .7), (.5, .7), (.53, .715), (.53, .745), (.5, .76), (0, .76)], wood(col, 'x', .4), 36)
    for i in range(chairs):
        chair(M @ R(100 + i * 360 / chairs + random.uniform(-10, 10)) @ T((0, .72, 0)))
    cup(M @ T((.2, -.16, .76)) @ R(40), .15, seg=20)
    cup(M @ T((-.22, .12, .76)) @ R(190), .15, seg=20)
    lathe(M @ T((.02, .28, .76)), [(0, 0), (.09, .0), (.11, .02), (0, .02)], mat('#fff', .3), 20)
    ball(M @ T((.02, .28, .8)), .055, mat('#c98a45', .6), 2, (1.4, .8, .7))
    if shade:
        parasol(M, *shade)


def fence(p, q, z=.07, col='#a97b52', h=.66):
    M, l = wallM(p, q, z)
    n = int(l / .19)
    boxes([((i * l / n, 0, h / 2 + random.uniform(-.01, .01)), (.13, .035, h)) for i in range(n + 1)], wood(col, 'z', .7), M, .014, .14)
    boxes([((l / 2, .035, .18), (l, .035, .07)), ((l / 2, .035, h - .16), (l, .035, .07))], wood(col, 'x', .7), M, .01)
    k = max(1, round(l / 1.6))
    boxes([((i * l / k, .05, h / 2 + .05), (.1, .1, h + .1)) for i in range(k + 1)], wood('#8d6340', 'z', .7), M, .015)


def aboard(M, title='Coffee'):
    """A型の立て看板。2枚の板が上でつながり、足もとで前後に開く。"""
    w, a, foot = wood('#9a683f', 'z'), 14, .27
    gd = mat('#c9a25a', .4, .8)
    for s in (-1, 1):
        N = M @ T((0, s * foot, 0)) @ R(s * a, 'X')
        boxes([((q * .35, 0, .54), (.075, .05, 1.08)) for q in (-1, 1)], w, N)
        boxes([((0, 0, 1.04), (.77, .05, .08)), ((0, 0, .2), (.77, .05, .08))], wood('#9a683f', 'x'), N)
        box(N, (0, 0, .62), (.64, .03, .78), mat('#2d3a36', .85, var=.12, scale=12), .003)
    for q in (-1, 1):       # 上の蝶番と、開きすぎを止める鎖
        box(M, (q * .22, 0, 1.05), (.1, .1, .03), gd, .008)
        tube([(q * .35, -.17, .4), (q * .35, 0, .36), (q * .35, .17, .4)], .009, gd, M)
    N = M @ T((0, -foot, 0)) @ R(-a, 'X')
    chalk = mat('#fff6e2', .8, var=0, ao=0)
    text(N @ T((0, -.02, .86)), title, .22, chalk, .002)
    prism([(-.13, .12), (.13, .12), (.1, -.03), (.06, -.08), (-.06, -.08), (-.1, -.03)], 0, .006, chalk, N @ T((-.02, -.016, .5)) @ R(90, 'X'), 0)
    tube([(.1, -.02, .59), (.18, -.02, .59), (.19, -.02, .52), (.08, -.02, .47)], .012, chalk, N)
    for i in (-1, 0, 1):    # 湯気
        tube([(-.02 + i * .07, -.02, .64), (.0 + i * .07, -.02, .67), (-.03 + i * .07, -.02, .7)], .007, chalk, N)
    boxes([((0, -.018, .35 - i * .06), (.42 - i * .12, .006, .02)) for i in range(2)], mat('#f2c879', .8), N, 0)


def bench(M, col='#9a683f'):
    boxes([((0, -.18 + i * .13, .44), (1.5, .11, .045)) for i in range(4)] + [((0, .27, .62 + i * .14), (1.5, .035, .11), R(-10, 'X')) for i in range(3)], wood(col, 'x'), M, .015)
    k = mat('#35302d', .45, .7)
    for s in (-1, 1):
        tube([(s * .6, -.2, 0), (s * .6, -.2, .42), (s * .6, .24, .42), (s * .6, .32, .95)], .025, k, M)
        tube([(s * .6, .22, .42), (s * .6, .26, 0)], .025, k, M)


def streetlamp(M, glow=3, h=3.1, col='#2e3634'):
    k = mat(col, .45, .6)
    lathe(M, [(0, 0), (.17, 0), (.17, .1), (.1, .2), (.07, .5), (.045, .6), (.04, h), (0, h)], k, 16)
    N = M @ T((0, 0, h))
    lathe(N, [(.0, 0), (.13, 0), (.14, .05), (0, .05)], k, 6)
    lathe(N, [(.2, .36), (.21, .4), (.06, .55), (.02, .64), (0, .64)], k, 6)
    for i in range(6):
        tube([(.125, 0, .04), (.19, 0, .38)], .011, k, N @ R(i * 60))
    lathe(N, [(0, .06), (.105, .06), (.165, .36), (0, .36)], mat('#ffd694', .4, emit=glow), 6)


def shelf_goods(N, w, rows, dep=.24, gap=.42, col='#8a5b3a'):
    """棚と、その上のカップ・瓶・袋・焼き菓子。店内と屋外の両方で使う。"""
    boxes([((0, 0, r * gap), (w, dep, .04)) for r in range(rows)], wood(col, 'x'), N, .008)
    for r in range(rows):
        x = -w / 2 + .12
        while x < w / 2 - .08:
            q = random.random()
            P = N @ T((x, random.uniform(-.03, .03), r * gap + .02))
            if q < .3:
                cyl(P, .055, 0, .12, mat(random.choice(['#fbf4e6', '#d9604a', '#4f9c94', '#ecb04f']), .25), 14, .07)
            elif q < .55:
                lathe(P, [(0, 0), (.06, 0), (.065, .16), (.03, .22), (.03, .27), (0, .27)], mat(random.choice(['#5d7a4c', '#a0522f', '#3d6a80', '#c79a55']), .15, coat=.5), 14)
            elif q < .75:
                box(P, (0, 0, .13), (.13, .1, .26), mat(random.choice(['#c9a071', '#7a4a2c', '#e4d3b3', '#46524e']), .8), .02)
            else:
                ball(P @ T((0, 0, .06)), .075, mat(random.choice(['#c98a45', '#b56b30', '#e0ac66']), .6), 2, (1.2, 1, .7))
            x += random.uniform(.15, .22)


def espresso(M, s=1.0, body='#c8553d'):
    N = M @ S(s)
    c, ch = mat(body, .2, coat=.6), mat('#d9d6d0', .18, 1)
    box(N, (0, 0, .3), (.9, .5, .34), c, .06)
    box(N, (0, 0, .05), (.94, .56, .1), ch, .03)
    box(N, (0, .02, .5), (.86, .44, .05), ch, .02)
    for x in (-.24, .24):
        cyl(N @ T((x, -.27, .22)), .07, 0, .07, ch, 16)
        tube([(x, -.3, .24), (x, -.5, .2)], .022, mat('#2b2522', .5), N)
        cup(N @ T((x, -.27, .1)), .1, saucer=False, seg=14)
    for i in range(5):
        cyl(N @ T((-.32 + i * .16, 0, .52)), .055, 0, .1, mat('#fbf4e6', .25), 12, .065)
    ball(N @ T((0, 0, .62)), .06, mat('#e2b04a', .2, 1), 2)


# ---------------------------------------------------------------- 人と乗り物

def person(M, shirt='#d9694f', pants='#46506b', hair='#3a2720', skin='#eebc92', shoes='#4a3426', phase=None,
           style='short', apron=None, bag=None, hat=None, skirt=None, scarf=None, sit=False, cupheld=False, s=1.0):
    """頭を少し大きくした人形。phase を渡すと歩く姿勢（1周 = 2π）になる。"""
    N = M @ S(s)
    sk, sh, pa, hr = mat(skin, .55, var=.02), mat(shirt, .85, var=.06, scale=8), mat(pants, .85, var=.06, scale=8), mat(hair, .6, var=.12, scale=14)
    so = mat(shoes, .5)
    walk = phase is not None
    p = phase or 0
    bob = .025 * abs(math.cos(p)) if walk else 0
    N = N @ T((0, 0, bob))
    for side in (-1, 1):
        sw = math.sin(p + (0 if side > 0 else math.pi)) if walk else 0
        lift = max(0, math.cos(p + (0 if side > 0 else math.pi))) if walk else 0
        hip_ = N @ T((side * .088, 0, .78)) @ R(sw * 27 if not sit else -85, 'X')
        lathe(hip_, [(0, .03), (.09, .02), (.095, -.1), (.075, -.38), (0, -.4)], pa, 14)
        knee = hip_ @ T((0, 0, -.37)) @ R((lift * 38 if not sit else 80), 'X')
        lathe(knee, [(0, .03), (.075, .01), (.07, -.15), (.06, -.34), (0, -.35)], pa, 14)
        ball(knee @ T((0, -.05, -.385)), .1, so, 2, (.72, 1.35, .5))
        arm = N @ T((side * .205, 0, 1.2)) @ R(side * -7, 'Y') @ R(-sw * 26 if not (cupheld and side > 0) else -38, 'X')
        lathe(arm, [(0, .05), (.066, .02), (.06, -.2), (.052, -.27), (0, -.28)], sh, 12)
        fore = arm @ T((0, 0, -.26)) @ R(-14 if not (cupheld and side > 0) else -60, 'X')
        lathe(fore, [(0, .02), (.052, 0), (.046, -.2), (0, -.21)], sh, 12)
        ball(fore @ T((0, 0, -.25)), .052, sk, 2, (.9, .9, 1.15))
        if cupheld and side > 0:
            cyl(fore @ T((0, -.03, -.3)) @ R(98, 'X'), .04, -.06, .08, mat('#fbf4e6', .4), 12, .05)
    lathe(N, [(0, .72), (.15, .72), (.165, .8), (.15, .95), (.175, 1.12), (.15, 1.24), (.07, 1.29), (0, 1.3)], sh, 20).scale = (s, s * .78, s)
    if skirt:
        lathe(N, [(.14, .98), (.18, .8), (.27, .52), (.26, .5), (.0, .7)], mat(skirt, .85, var=.06), 20)
    if apron:
        am = mat(apron, .8, var=.05)
        lathe(N @ R(200), [(.172, .5), (.18, .8), (.165, .95), (.168, 1.13)], am, 12, 140)
    cyl(N, .052, 1.27, 1.37, sk, 12)
    if scarf:
        ring(N @ T((0, 0, 1.31)), .085, .045, mat(scarf, .9), 20)
    H = N @ T((0, -.01, 1.5))
    ball(H, .165, sk, 3, (.94, .97, 1.08))
    ball(H @ T((0, -.165, -.02)), .022, sk, 2)
    for side in (-1, 1):
        ball(H @ T((side * .062, -.148, .012)), .017, mat('#2b1d18', .25, var=0, ao=0), 2, (1, .6, 1.3))
        ball(H @ T((side * .155, 0, -.01)), .032, sk, 2)
    def cap(rr, cut_y, cut_z, off=(0, .02, .025)):
        o = ball(H @ T(off), rr, hr, 4, (1, 1.02, 1.05))
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co.y < cut_y and v.co.z < cut_z + .3 * abs(v.co.x)) or v.co.z < -rr * .62], context='VERTS')
        bm.to_mesh(o.data)
        bm.free()
        o.modifiers.new('s', 'SOLIDIFY').thickness = .02
    cap(.182, -.045, .06)
    if style in ('bob', 'long'):
        lo = -.16 if style == 'bob' else -.34
        lathe(H @ R(-20), [(.178, .06), (.192, -.05), (.185, lo), (.15, lo - .02)], hr, 24, 220)
    if style == 'pony':
        ball(H @ T((0, .22, .02)) @ R(25, 'X'), .075, hr, 2, (.8, .8, 1.9))
    if style == 'bun':
        ball(H @ T((0, .11, .2)), .085, hr, 2)
    if hat:
        hm = mat(hat, .85, var=.05)
        lathe(H @ T((0, .01, .05)), [(.19, .0), (.19, .05), (.17, .12), (.1, .17), (0, .18)], hm, 20)
        ball(H @ T((0, -.17, .055)), .13, hm, 2, (.95, .8, .13))
    if bag == 'pack':
        box(N, (0, .19, 1.03), (.26, .15, .36), mat('#c98a3c', .8, var=.08), .05)
    elif bag:
        b = N @ T((-.25, 0, .72))
        box(b, (0, 0, -.02), (.09, .22, .22), mat(bag, .8, var=.06), .02)
        tube([(0, -.07, .08), (0, -.05, .2), (0, .05, .2), (0, .07, .08)], .01, mat('#4a3426', .6), b)


def astronaut(M, accent='#e8743b', phase=None, s=1.0):
    N = M @ S(s)
    w, g = mat('#f1efe9', .5, var=.03), mat('#9aa3ad', .5)
    a = mat(accent, .5)
    p = phase or 0
    N = N @ T((0, 0, .05 * abs(math.cos(p)) if phase is not None else 0))
    for side in (-1, 1):
        sw = math.sin(p + (0 if side > 0 else math.pi)) if phase is not None else 0
        L = N @ T((side * .11, 0, .68)) @ R(sw * 26, 'X')
        lathe(L, [(0, .04), (.12, .02), (.125, -.2), (.1, -.24), (.12, -.28), (.115, -.5), (0, -.52)], w, 16)
        ring(L @ T((0, 0, -.25)), .11, .02, a, 20)
        ball(L @ T((0, -.05, -.56)), .13, g, 2, (.85, 1.3, .6))
        A = N @ T((side * .24, 0, 1.12)) @ R(side * -12, 'Y') @ R(-sw * 26, 'X')
        lathe(A, [(0, .06), (.095, .03), (.09, -.2), (.075, -.24), (.09, -.28), (.08, -.44), (0, -.46)], w, 14)
        ball(A @ T((0, 0, -.5)), .078, a, 2)
    lathe(N, [(0, .62), (.19, .62), (.21, .75), (.22, 1.0), (.19, 1.18), (0, 1.24)], w, 22)
    box(N, (0, -.2, .95), (.2, .08, .15), g, .03)
    for i, c in enumerate(('#e85d4a', '#58c98b', '#f2c14e')):
        ball(N @ T((-.055 + i * .055, -.245, .97)), .018, mat(c, .4, emit=1), 1)
    box(N, (0, .23, .98), (.32, .2, .46), g, .06)
    H = N @ T((0, 0, 1.4))
    ball(H, .245, w, 3)
    ball(H @ T((0, -.075, .0)), .2, mat('#2b4a78', .06, .5, coat=1, ao=0), 3, (.98, .95, .82))
    ring(H @ T((0, 0, -.2)), .16, .03, a, 24)


def _profile(M, side, width, m, bevel=.09, taper=.0):
    n = len(side)
    v = [(x, -width / 2 + taper * max(0, z - .6), z) for x, z in side] + [(x, width / 2 - taper * max(0, z - .6), z) for x, z in side]
    f = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))] + [((i + 1) % n, i, n + i, n + (i + 1) % n) for i in range(n)]
    return obj(v, f, m, M, bevel, seg=4)


def car(M, col='#e3a53c', roof=None, kind='mini', glow=1.0):
    """+x が前。丸みのある小型車か、配達用のバン。"""
    b, rf = mat(col, .22, var=.01, coat=.8), mat(roof or col, .22, var=.01, coat=.8)
    k, ch = mat('#1f1e22', .7), mat('#e6e3dc', .15, 1)
    gl = mat('#26343c', .06, var=0, ao=0, coat=1)
    if kind == 'mini':
        _profile(M, [(-1.42, .34), (-1.5, .62), (-1.4, .86), (.55, .9), (1.3, .8), (1.5, .6), (1.46, .34)], 1.34, b, .13)
        _profile(M, [(-1.22, .84), (-1.0, 1.38), (-.75, 1.46), (.2, 1.46), (.45, 1.36), (.86, .84)], 1.2, rf, .1, .22)
        _profile(M, [(-1.06, .9), (-.93, 1.27), (-.42, 1.33), (-.42, .9)], 1.245, gl, .03, .22)
        _profile(M, [(-.34, .9), (-.34, 1.33), (.18, 1.33), (.38, 1.24), (.6, .9)], 1.245, gl, .03, .22)
        _profile(M, [(.42, 1.32), (.885, .86), (.86, .84), (.38, 1.3)], .98, gl, .02, .1)
        _profile(M, [(-1.255, .86), (-1.03, 1.35), (-1.0, 1.33), (-1.2, .86)], .96, gl, .02, .1)
        L, hz = 1.5, .62
    else:
        _profile(M, [(-1.7, .34), (-1.75, .7), (-1.72, 1.75), (-1.55, 1.9), (.7, 1.9), (1.0, 1.75), (1.35, 1.05), (1.72, .9), (1.76, .34)], 1.5, b, .13)
        _profile(M, [(.2, 1.08), (.2, 1.62), (.82, 1.62), (1.1, 1.08)], 1.54, gl, .03)
        _profile(M, [(.99, 1.68), (1.37, 1.06), (1.34, 1.04), (.95, 1.68)], 1.24, gl, .02)
        for side in (-1, 1):
            N = M @ (T((-.75, -.765, 1.15)) if side < 0 else T((-.75, .765, 1.15)) @ R(180))
            text(N, 'Java Café', .36, mat('#fff6e2', .5, var=0, ao=0), .004)
        box(M, (-.02, 0, .62), (3.4, 1.53, .1), mat('#fff6e2', .4), .02)
        L, hz = 1.76, .68
    for x in (-.88, .9) if kind == 'mini' else (-1.05, 1.1):
        for y in (-1, 1):
            W = M @ T((x, y * (.6 if kind == 'mini' else .68), .3)) @ R(90, 'X')
            lathe(W, [(0, -.1), (.24, -.1), (.3, -.07), (.3, .07), (.24, .1), (0, .1)], k, 28)
            lathe(W, [(0, -.115), (.17, -.115), (.19, -.1)], ch, 24)
            lathe(W, [(.19, .1), (.17, .115), (0, .115)], ch, 24)
    for y in (-1, 1):
        yy = y * (.44 if kind == 'mini' else .5)
        ball(M @ T((L - .05, yy, hz + .05)), .125, ch, 2, (.6, 1, 1))
        ball(M @ T((L - .01, yy, hz + .05)), .1, mat('#fff2cc', .2, emit=.6 + glow), 2, (.5, 1, 1))
        box(M, (-L - .0, yy, hz + .05), (.05, .2, .13), mat('#d23a2c', .25, emit=.3 + glow * .3), .02)
    box(M, (L + .0, 0, .4), (.09, 1.2, .11), ch, .04)
    box(M, (-L - .0, 0, .4), (.09, 1.2, .11), ch, .04)
    box(M, (L + .02, 0, .52), (.03, .34, .11), mat('#fff', .5), .01)


def pod(M, col='#e8743b', glow=3.0):
    """宇宙の街を行き交う小型艇。+x が前。"""
    b, w = mat(col, .2, coat=.8, var=.01), mat('#f1efe9', .25, coat=.6, var=.01)
    N = M @ T((0, 0, 1.0))
    ball(N, .8, w, 4, (1.7, .95, .72))
    ball(N @ T((0, 0, -.1)), .8, b, 4, (1.72, 1.0, .62))
    ball(N @ T((.28, 0, .24)), .62, mat('#1d2a3c', .05, var=0, ao=0, coat=1), 4, (1.25, .86, .72))
    for s in (-1, 1):
        obj([(-.2, 0, 0), (-1.05, .75 * s, .02), (-1.35, .75 * s, .02), (-1.0, 0, 0), (-.2, 0, .07), (-1.05, .75 * s, .06), (-1.35, .75 * s, .06), (-1.0, 0, .07)],
            [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], b, N @ T((0, .5 * s, -.05)), .02)
        lathe(N @ T((-1.05, s * .5, .05)) @ R(-90, 'Y'), [(.14, -.1), (.2, .1), (.17, .28), (.12, .28), (.0, .2)], mat('#8b939d', .3, .8), 24)
        cyl(N @ T((-1.05, s * .5, .05)) @ R(-90, 'Y'), .12, .2, .3, mat('#7ae8ff', .4, emit=glow * 2), 20)
        ball(N @ T((1.18, s * .34, -.12)), .09, mat('#fff2cc', .2, emit=glow * 1.5), 2)
    obj([(-.6, -.03, .5), (-1.2, -.03, 1.05), (-1.4, -.03, 1.05), (-1.15, -.03, .4), (-.6, .03, .5), (-1.2, .03, 1.05), (-1.4, .03, 1.05), (-1.15, .03, .4)],
        [(0, 1, 2, 3), (7, 6, 5, 4), (4, 5, 1, 0), (5, 6, 2, 1), (6, 7, 3, 2), (7, 4, 0, 3)], b, N, .02)
    cyl(N @ T((-.2, -.79, .0)) @ R(90, 'X'), .24, -.03, .03, mat('#fff6e2', .4), 28)
    cyl(N @ T((-.2, .79, .0)) @ R(90, 'X'), .24, -.03, .03, mat('#fff6e2', .4), 28)


def bicycle(M, col='#3f8a83'):
    k, c = mat('#26231f', .6), mat(col, .3, coat=.5)
    for x in (-.5, .5):
        W = M @ T((x, 0, .34)) @ R(90, 'X')
        ring(W, .32, .025, k, 32)
        tube([p for i in range(12) for p in ((0, 0, 0), (.31 * math.cos(i * .524), .31 * math.sin(i * .524), 0))], .004, mat('#cfcac0', .3, 1), W, res=1)
    for p in ([(-.5, 0, .34), (-.12, 0, .32), (.36, 0, .74), (-.2, 0, .74), (-.5, 0, .34)], [(-.12, 0, .32), (-.24, 0, .86)], [(.5, 0, .34), (.34, 0, .92)]):
        tube(p, .022, c, M)
    box(M, (-.25, 0, .9), (.24, .13, .05), wood('#6b4228', 'x'), .02)
    tube([(.3, -.24, .95), (.36, 0, .95), (.3, .24, .95)], .016, k, M)
    box(M, (.56, 0, .76), (.26, .3, .2), wood('#b98a58', 'x', .8), .03)
    for i in range(3):
        bush(M @ T((.5 + i * .06, -.08 + i * .08, .82)), .13, GREEN, ['#f4a3b4', '#ffe08a'])


# -------------------------------------------------------------------- 街並み

def house(M, wc='#ecd6b0', rc='#b7583f', w=4.2, d=3.8, h=2.6, rise=1.7, glow=.8, chim=True, door_c='#8a4b32', siding='board', shutters='#6d8a7c'):
    wm = mat(wc, .85, var=.06, kind='plaster')
    fr = wallM((-w / 2, -d / 2), (w / 2, -d / 2))
    sd = wallM((w / 2, -d / 2), (w / 2, d / 2))
    pat = (siding, wc, .3, h) if siding else None
    ho = [(w * .24, 1.0, .95, 1.1), (w * .72, 0, .95, 1.95)]
    wall(M @ fr[0], w, h, ho, wm, pattern=pat)
    h2 = [(d * .28, 1.0, .85, 1.1), (d * .72, 1.0, .85, 1.1)]
    wall(M @ sd[0], d, h, h2, wm, pattern=pat)
    box(M, (0, 0, h / 2), (w - .6, d - .6, h), mat('#ffc987', .9, emit=glow * .5), 0)
    box(M, (0, 0, .14), (w + .12, d + .12, .3), mat('#a79f92', .9, var=.1, scale=8, bump=.3))
    for A, L, hs in ((M @ fr[0], w, ho[:1]), (M @ sd[0], d, h2)):
        for x, z, ww, hh in hs:
            window(A, x, z, ww, hh, '#f3ead8', 2, True, True, ['#e9796a', '#ffe08a'] if random.random() < .5 else None, '#f6ead2')
            for s in (-1, 1):
                boxes([((x + s * (ww / 2 + .19), -.07, z + .12 + i * .1), (.28, .03, .085), R(18, 'X')) for i in range(int(hh / .1) - 1)], mat(shutters, .7), A, .004)
    door(M @ fr[0], w * .72, .95, 1.95, door_c, frame='#f3ead8')
    boxes([((w * .72, -.55, .1), (1.5, .9, .2)), ((w * .72, -1.1, .05), (1.5, .3, .1))], mat('#b9b0a2', .9, var=.08), M @ fr[0])
    gable(M, w, d, h, rise, rc, wallm=wm)
    if chim:
        C = M @ T((-w * .22, d * .16, h + rise * .3))
        it = [((x, y, z * .13), (.24, .24, .12)) for z in range(12) for x in (-.13, .13) for y in (-.13, .13)]
        boxes(it, mat('#b0634a', .85, var=.12), C, .01, .15)
        box(C, (0, 0, 1.6), (.66, .66, .1), mat('#8d8577', .85))


def block(M, w, d, h, col, glow=.8, p_lit=.5, floor=1.25, style='punched', shop=None, trim='#efe6d5', roofc='#8b857c', gcol='#2b3a44', neon=None):
    """街の中高層。窓は1つずつ奥まらせ、一部だけ灯りを点ける。"""
    wm = mat(col, .8, var=.06, kind='plaster')
    box(M, (0, 0, h / 2), (w, d, h), wm, .04)
    on, off = lit('#ffae58', .3 + glow * (.12 if style == 'glass' else .2)), mat(gcol, .08, var=0, ao=0, coat=1)
    tr = mat(trim, .7)
    faces = ((M @ T((0, -d / 2, 0)), w), (M @ T((w / 2, 0, 0)) @ R(90), d))
    base = 1.7 if shop else .5
    for F, L in faces:
        a, b, t = [], [], []
        if style == 'glass':
            n, z = max(2, int(L / .62)), base
            while z < h - .4:
                for i in range(n):
                    (a if random.random() < p_lit else b).append(((-L / 2 + (i + .5) * L / n, -.02, z + .5), (L / n - .07, .05, .92)))
                z += 1.0
            boxes([((-L / 2 + i * L / n, -.06, (base + h) / 2), (.06, .1, h - base)) for i in range(n + 1)], tr, F, .01)
        else:
            n, z = max(2, int(L / 1.15)), base + .25
            while z < h - .8:
                for i in range(n):
                    x = -L / 2 + (i + .5) * L / n
                    (a if random.random() < p_lit else b).append(((x, -.005, z + .4), (.56, .04, .8)))
                    t += [((x, -.07, z - .04), (.74, .16, .07)), ((x, -.04, z + .84), (.7, .1, .09)), ((x - .31, -.03, z + .4), (.06, .08, .84)), ((x + .31, -.03, z + .4), (.06, .08, .84)), ((x, -.03, z + .4), (.035, .06, .8))]
                z += floor
        boxes(a, on, F, 0, .85)
        boxes(b, off, F, 0, 0)
        boxes(t, tr, F, .01, .04)
        if shop:
            boxes([((-L / 2 + .35 + (i + .5) * (L - .7) / 6, -.03, .8), ((L - .7) / 6, .06, 1.15)) for i in range(6)], lit('#ffae58', .3 + glow * .1), F, 0, .5)
            k = int(L / .9)
            boxes([((-L / 2 + .3 + i * (L - .6) / k, -.07, .8), (.08, .1, 1.3)) for i in range(k + 1)] + [((0, -.07, 1.52), (L - .4, .14, .28)), ((0, -.07, .13), (L - .4, .12, .26))], wood(shop[1], 'z'), F, .015)
            awning(F, 0, 1.42, L - .8, .7, .32, shop[0], '#fbf0dc', .34)
        if neon:
            boxes([((0, -.06, h - .25), (L, .05, .06)), ((-L / 2 + .06, -.06, h / 2 + base / 2), (.05, .05, h - base))], mat(neon, .4, emit=5), F, 0, 0)
    e = .14
    boxes([((0, 0, h + .07), (w + e * 2, d + e * 2, .16))], tr, M, .03)
    boxes([((0, s * (d / 2 - .04), h + .3), (w + .1, .16, .34)) for s in (-1, 1)] + [((s * (w / 2 - .04), 0, h + .3), (.16, d + .1, .34)) for s in (-1, 1)], tr, M, .03)
    box(M, (0, 0, h + .16), (w - .2, d - .2, .06), mat(roofc, .9, var=.12, scale=4), 0)
    k = mat('#b9b6af', .55, .4)
    for _ in range(max(1, int(w * d / 12))):
        P = M @ T((random.uniform(-w * .3, w * .3), random.uniform(-d * .3, d * .3), h + .2))
        if random.random() < .6:
            box(P, (0, 0, .25), (.8, .6, .5), k, .04)
            cyl(P @ T((0, 0, .5)), .2, 0, .05, mat('#4b4846', .5, .5), 16)
        else:
            cyl(P @ T((0, 0, .35)), .4, 0, .85, wood('#8a6242', 'z', .8), 20)
            lathe(P @ T((0, 0, 1.2)), [(.46, 0), (0, .35)], mat('#6d5a4c', .7), 20)
            for x in (-.25, .25):
                for y in (-.25, .25):
                    box(P, (x, y, .18), (.05, .05, .36), mat('#4b4846', .5, .5))
