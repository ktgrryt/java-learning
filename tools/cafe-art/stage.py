"""撮影（カメラ・光・書き出し）と、敷地・道路・周りの街並み。

全ランクと小物・人は同じカメラで撮る。アプリ側（web/cafe-scene.js の project）も
同じ式で世界座標を画像の座標へ直すので、CAM を変えたら両方を直すこと。
"""
import math
import random

import bpy
import numpy as np
from mathutils import Vector

import kit
from kit import *  # noqa: F401,F403

W, H = 1920, 1080
CAM = dict(ortho=27.0, elev=30.0, center=(.3, -.3, 2.4))
LIGHTS = {
    # 太陽の色・強さ・向き、空の色・強さ、窓あかりの強さ、露出
    'day':   dict(sun='#ffe6bd', e=6.2, rot=(47, 0, -22), sky='#a9cdf5', s=1.2, glow=1.0, exp=.22),
    'dusk':  dict(sun='#ff9d5c', e=3.6, rot=(66, 0, -38), sky='#9a8fd0', s=.72, glow=2.6, exp=.1),
    'night': dict(sun='#8fa8ff', e=.75, rot=(48, 0, -30), sky='#4252a4', s=.85, glow=4.2, exp=.35),
    'space': dict(sun='#ffe8d0', e=3.4, rot=(54, 0, -34), sky='#5a5fc0', s=.7, glow=3.4, exp=.1),
}


def camera(ortho=None, center=None):
    s = bpy.context.scene
    c = bpy.data.cameras.new('c')
    c.type, c.clip_end = 'ORTHO', 400
    c.sensor_fit = 'HORIZONTAL'
    c.ortho_scale = ortho or CAM['ortho']
    o = link(bpy.data.objects.new('c', c))
    s.camera = o
    e = math.radians(CAM['elev'])
    d = Vector((math.cos(e) / math.sqrt(2), -math.cos(e) / math.sqrt(2), math.sin(e)))
    o.location = Vector(center or CAM['center']) + d * 90
    o.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    return o


def project(x, y, z=0):
    k = W / CAM['ortho']
    e = math.radians(CAM['elev'])
    cx, cy, cz = CAM['center']
    dx, dy, dz = x - cx, y - cy, z - cz
    return W / 2 + k * (dx + dy) / math.sqrt(2), H / 2 - k * (math.sin(e) * (dy - dx) / math.sqrt(2) + math.cos(e) * dz)


def lights(kind):
    p = LIGHTS[kind]
    s = bpy.context.scene
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value, bg.inputs[1].default_value = rgb(p['sky']), p['s']
    d = bpy.data.lights.new('sun', 'SUN')
    d.color, d.energy, d.angle = rgb(p['sun'])[:3], p['e'], math.radians(3)
    link(bpy.data.objects.new('sun', d), R(p['rot'][2]) @ R(p['rot'][0], 'X'))
    # 右の壁が沈まないよう、右手前から弱い返しを足す
    f = bpy.data.lights.new('fill', 'SUN')
    f.color, f.energy, f.angle = rgb('#ffd9b0' if kind != 'night' else '#7c8cff')[:3], p['e'] * .22, math.radians(40)
    link(bpy.data.objects.new('fill', f), R(68) @ R(58, 'X'))
    s.view_settings.exposure = p['exp']
    return p


def config(samples=64, scale=1.0, transparent=False, res=None):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = .02
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.max_bounces, s.cycles.diffuse_bounces, s.cycles.glossy_bounces = 6, 3, 2
    s.cycles.transparent_max_bounces = 12
    s.cycles.sample_clamp_indirect = 4
    s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.resolution_x, s.render.resolution_y = res or (W, H)
    s.render.resolution_percentage = int(scale * 100)
    s.render.film_transparent = transparent
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.render.use_persistent_data = False


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ------------------------------------------------------------------ 敷地と道路

def slab(x0, x1, y0, y1, z, m, b=.03, t=.6):
    box(I, ((x0 + x1) / 2, (y0 + y1) / 2, z - t / 2), (x1 - x0, y1 - y0, t), m, b)


def pavers(x0, x1, y0, y1, z, sx, sy, col, gap=.02, jit=.09, brickwise=False, skip=None, b=.012, bed='#8d8273', lip=0):
    """敷石を1枚ずつ置く。bed は目地の色、lip は下地を縁から引っこめる幅。"""
    slab(x0 + lip, x1 - lip, y0 + lip, y1 - lip, z - .03, mat(bed, .95), 0)
    it = []
    nx, ny = int(round((x1 - x0) / sx)), int(round((y1 - y0) / sy))
    sy = (y1 - y0) / ny         # 割り切れない幅は1枚ずつ広げて埋める。余らせると、端に下地の帯が残る
    for j in range(ny):
        off = sx / 2 if brickwise and j % 2 else 0
        for i in range(nx + (1 if off else 0)):
            a, c = max(x0, x0 + i * sx - off), min(x1, x0 + (i + 1) * sx - off)
            if c - a < .08:
                continue
            if x1 - c < .08:            # 端に残る細い1枚は、手前の1枚に足す。抜くと縁がぎざぎざになる
                c = x1
            x, y = (a + c) / 2, y0 + (j + .5) * sy
            if skip and skip(x, y):
                continue
            it.append(((x, y, z - .04 + random.uniform(-.004, .004)), (c - a - gap, sy - gap, .08)))
    boxes(it, mat(col, .82, var=.09, scale=2.2, bump=.18), I, b, jit)


def crossing(cx, cy, horizontal):
    wh = mat('#efeade', .8, var=.1, scale=6)
    it = []
    for i in range(7):
        q = -2.1 + i * .7
        it.append(((cx, cy + q, -.137), (1.7, .4, .012)) if horizontal else ((cx + q, cy, -.137), (.4, 1.7, .012)))
    boxes(it, wh, I, 0, .05)


def roads(night=False):
    """角地。手前の2辺が車道で、角に横断歩道がある。"""
    slab(-40, 40, -40, 40, -.14, mat('#75726f', .92, var=.12, scale=1.1, kind='asphalt', ao=.25), 0)
    slab(-40, 40, -13.1, -7.9, -.138, mat('#6c6a69', .92, var=.14, scale=2.2, kind='asphalt', ao=.25), 0)
    walk = '#cfc5b2'
    pavers(-30, 7.7, -7.7, -6.1, .0, .8, .8, walk)
    pavers(6.1, 7.7, -6.1, 26, .0, .8, .8, walk)
    pavers(-30, 6.2, -15, -13.35, .0, .8, .8, walk)
    pavers(13.35, 15, -6.2, 26, .0, .8, .8, walk)
    pavers(13.35, 15.8, -15.8, -13.35, .0, .8, .8, walk)
    curb = mat('#a8a092', .85, var=.08, scale=6)
    boxes([((-30 + i * 1.2, -7.82, -.05), (1.18, .2, .2)) for i in range(31)] + [((-30 + i * 1.2, -13.22, -.05), (1.18, .2, .2)) for i in range(30)], curb, I, .03)
    boxes([((7.82, -7.2 + i * 1.2, -.05), (.2, 1.18, .2)) for i in range(28)] + [((13.22, -6 + i * 1.2, -.05), (.2, 1.18, .2)) for i in range(27)], curb, I, .03)
    dash = mat('#efe9d8', .8, var=.12, scale=5)
    boxes([((-28 + i * 2.3, -10.5, -.137), (1.15, .12, .012)) for i in range(14)], dash, I, 0, .05)
    boxes([((10.5, -4.2 + i * 2.3, -.137), (.12, 1.15, .012)) for i in range(13)], dash, I, 0, .05)
    crossing(5.6, -10.5, True)
    crossing(10.5, -5.6, False)
    iron = mat('#4a4744', .6, .5)
    for x, y in ((-3.5, -9.2), (9.2, 4.5)):
        cyl(T((x, y, -.14)), .36, 0, .012, iron, 28)
        ring(T((x, y, -.126)), .27, .012, iron, 28)
    for x in (-6.4, 1.8):
        boxes([((x + i * .1, -8.05, -.137), (.05, .26, .01)) for i in range(7)], iron, I, 0)


def lot(kind='tiles', col=None, **k):
    """店の敷地（一辺12）。上に小物を並べるので、手前のL字は平らに空けておく。"""
    if kind == 'grass':
        slab(-6.1, 6.1, -6.1, 6.1, .05, mat('#8a9a55', .95, var=.2, scale=1.2))
        path = lambda x, y: (np.abs(x + y) < 1.15 + .2 * np.sin(x * 3)) & (x > -.2)
        it = []
        for i in range(11):   # 角から店先への飛び石
            for q in (-1, 0, 1):
                if q and random.random() < .25:
                    continue
                t = .3 + i * .54 + (.27 if q else 0)
                if t < 5.85:
                    it.append(((t + q * .36, -t + q * .36, .06), (random.uniform(.44, .52), random.uniform(.44, .52), .05), R(random.uniform(-14, 14))))
        if col != 'plain':
            boxes(it, mat('#cdbfa6', .9, var=.12, scale=5, bump=.3), I, .03, .1)
        hole = path if col != 'plain' else lambda x, y: (x > -4.9) & (y < 4.9)
        grass(-6.1, 6.1, -6.1, 6.1, .05, 90, hole=hole)
        flowers([(random.uniform(-5.8, 5.8), random.choice([random.uniform(2.5, 5.8), random.uniform(-5.8, -3)]), .06) for _ in range(46)], ('#ffffff', '#ffd95e', '#f49ab0'))
        return
    pavers(-6.1, 6.1, -6.1, 6.1, .07, *{'tiles': (.44, .44), 'brick': (.5, .25), 'stone': (.9, .6), 'deck': (1.6, .22)}[kind],
           col or '#c8a585', brickwise=kind != 'tiles', jit=.12, **k)


def verge(hole=None):
    """店の裏手に広がる芝生。"""
    soil = mat('#8a9a55', .95, var=.2, scale=1.2)
    slab(-30, -6.1, -6.1, 26, .05, soil)
    slab(-6.1, 6.1, 6.1, 26, .05, soil)
    slab(-30, 6.2, -26, -15, .05, soil)
    slab(15, 26, -6.2, 26, .05, soil)
    slab(15.8, 26, -26, -15.8, .05, soil)
    for a in ((-19, -6.1, -6.1, 12), (-9, 6.1, 6.1, 18), (-13, 6, -19, -15), (15, 19, -6, 12)):
        grass(*a, dens=80, hole=hole)


def back_village():
    house(T((-11.4, -1.9, .05)), '#ead9bb', '#a9563f')
    house(T((-12.6, 6.6, .05)), '#d6dfd6', '#5b7580', shutters='#b5694f')
    house(T((-4.6, 13.4, .05)), '#ecd0ae', '#7d8a55', shutters='#7a5a6c')
    house(T((2.6, 12.2, .05)), '#e6e1d3', '#8f5b6e', shutters='#50757a')
    for p, s, g in (((-7.6, 2.6), 1.15, GREEN), ((-8.4, -4.9), .85, FRESH), ((-7.8, 9.2), 1.3, DEEP), ((-1.2, 8.6), 1.1, FRESH), ((5, 8.3), 1.0, SAKURA), ((5.2, 15.5), 1.2, GREEN), ((16.6, 1.8), 1.05, GREEN), ((-9.8, -16.3), .9, GREEN), ((-3.6, -16.8), 1, SAKURA), ((17, 8), 1.1, FRESH)):
        tree(T((*p, .05)), s, g)
    for _ in range(22):
        x, y = random.choice([(random.uniform(-16, -7), random.uniform(-5.4, 9)), (random.uniform(-6, 5.4), random.uniform(7, 11))])
        bush(T((x, y, .04)), random.uniform(.22, .42), random.choice([GREEN, FRESH, DEEP]), random.choice([None, ['#fff', '#ffd95e'], ['#f49ab0', '#fff'], ['#b79be8', '#fff']]))
    fence((-15, -5.8), (-7.2, -5.8), .05, '#e9e0cf', .6)
    fence((5.8, 9.5), (5.8, 16), .05, '#e9e0cf', .6)


def back_town(glow, dusk=False):
    """石畳の商店街。2〜4階建てが並ぶ。"""
    o = dict(glow=glow, p_lit=.7 if dusk else .18)
    block(T((-10.6, -2.4, .05)), 5.6, 6.6, 5.4, '#d9b48f', shop=('#5f8f86', '#5c3b27'), **o)
    block(T((-11.4, 5.4, .05)), 6.4, 6.6, 7.2, '#b9836a', shop=('#d9a24a', '#4a3a30'), **o)
    block(T((-4.8, 11.2, .05)), 6.2, 6.4, 5.8, '#e3d5bb', shop=('#b5563f', '#5c3b27'), **o)
    block(T((2.4, 11.4, .05)), 6.4, 6.4, 5.0, '#a9b7ad', shop=('#7f6a9a', '#3f4a48'), **o)
    block(T((2.6, 18.6, .05)), 6.2, 6.6, 6.4, '#cf9f80', shop=('#5f8f86', '#5c3b27'), **o)
    block(T((-18, -2.6, .05)), 6, 6.4, 6.4, '#cbb9a2', shop=('#b5563f', '#5c3b27'), **o)
    for p, k, g in (((-6.9, 6.8), 1.0, GREEN), ((-1, 7.4), .95, FRESH), ((5.4, 7.4), .85, SAKURA), ((16.6, 1.8), 1.0, GREEN), ((-9.6, -16.2), .9, FRESH), ((-3.4, -16.5), .95, SAKURA), ((17, 8), 1.05, GREEN), ((-7.1, -5.5), .75, FRESH)):
        tree(T((*p, .05)), k, g)
    for x in (-13, -5.6, 2):
        bush(T((x, -15.9, .04)), .4, GREEN, ['#f49ab0', '#fff'])


def back_city(glow, pal=('#c9b49a', '#a98a74', '#d8ccb8', '#8f9ba3', '#b99a86', '#9aa79c'), lit=.6, style='punched', hs=(7.5, 10, 8.5, 7, 11, 9), neon=None, gcol='#2b3a44', trees=GREEN):
    """中高層の街。neon を渡すと夜の副都心になる。"""
    pos = ((-11.2, -2.4, 6.4, 6.6), (-11.8, 5.6, 7.0, 7.2), (-4.9, 11.8, 6.4, 7.2), (2.4, 11.6, 6.6, 6.6), (2.6, 19.4, 6.4, 7.2), (-19, -2.4, 6.6, 6.6))
    aw = ('#5f8f86', '#d9a24a', '#b5563f', '#7f6a9a', '#5f8f86', '#b5563f')
    for i, (x, y, w, d) in enumerate(pos):
        st = style if style != 'mix' else ('glass' if i % 2 else 'punched')
        block(T((x, y, .05)), w, d, hs[i], pal[i], glow=glow, p_lit=lit * (.45 if st == 'glass' else 1), style=st, shop=(aw[i], '#3f3330'), gcol=gcol, neon=neon[i % len(neon)] if neon else None, trim='#e4dccb' if not neon else '#59616c')
    for p, k in (((-7.0, 7.4), 1.0), ((-1, 7.4), .95), ((5.4, 7.4), .85), ((16.6, 1.8), 1.0), ((-9.6, -16.2), .9), ((-3.4, -16.5), .95), ((17, 8), 1.05), ((-7.1, -5.4), .75)):
        tree(T((*p, .05)), k, trees)


def street_props(glow, trees=True):
    for x, y in ((-7.4, -6.35), (6.35, 7.6), (-15, -6.35)):
        streetlamp(T((x, y, 0)), glow * 1.4)
    k = mat('#37504a', .5, .3)
    P = T((6.35, 6.5, 0))
    with touch('bin'):
        cyl(P, .24, 0, .75, k, 20)
        lathe(P, [(.26, .75), (.22, .9), (0, .94)], k, 20)
    P = T((-6.6, -6.4, 0))
    r = mat('#c9482f', .3, coat=.6)
    with touch('hydrant'):
        cyl(P, .16, .0, .16, r, 18)
        lathe(P, [(.12, .1), (.12, .5), (.15, .52), (.14, .62), (0, .72)], r, 18)
        for a in (0, 180):
            cyl(P @ T((0, 0, .38)) @ R(a) @ R(90, 'Y'), .05, .1, .19, r, 12)


# ------------------------------------------------------------------ 宇宙の足場

EDGE = 7.7


def _oct(r, c):
    return [(-r + c, -r), (r - c, -r), (r, -r + c), (r, r - c), (r - c, r), (-r + c, r), (-r, r - c), (-r, -r + c)]


def deck(top='#cfd3d8', panel='#e3e6e9', edge='#6fe3ff', under='metal', glow=3.4, c=1.6):
    """宙に浮く敷地。under: metal=宇宙基地 / rock=浮島 / marble=神殿の基壇。"""
    r = EDGE
    k = mat(top, .45, .25, var=.06, scale=4)
    prism(_oct(r, c), -.5, .0, k, I, .05)
    it = []
    n = 16
    st = 2 * r / n
    for i in range(n):
        for j in range(n):
            x, y = -r + (i + .5) * st, -r + (j + .5) * st
            if abs(x) + abs(y) > 2 * r - c - .5 or (abs(x) < 6 and abs(y) < 6):
                continue
            it.append(((x, y, .0), (st - .03, st - .03, .06)))
    boxes(it, mat(panel, .5, .1, var=.05, scale=3), I, .015, .07)
    p = _oct(r + .03, c)
    tube([(x, y, -.12) for x, y in p], .05, mat(edge, .4, emit=glow * .75), I, True)
    if under == 'metal':
        prism(_oct(r - .5, c), -1.0, -.5, mat('#7d848e', .5, .5), I, .05)
        prism(_oct(r - 1.8, c), -1.8, -1.0, mat('#5b626d', .5, .5), I, .05)
        items = []
        for i in range(9):
            q = -r + 1.6 + i * (2 * r - 3.2) / 8
            items += [((q, -r + .42, -.76), (.7, .3, .34)), ((r - .42, q, -.76), (.3, .7, .34))]
        boxes(items, mat('#a9b0b9', .45, .5), I, .04)
        boxes([((-r + 2.0 + i * 1.7, -r + .24, -.76), (.5, .05, .1)) for i in range(7)] + [((r - .24, -r + 2.4 + i * 1.7, -.76), (.05, .5, .1)) for i in range(7)], mat(edge, .4, emit=glow * .8), I, 0, 0)
    elif under == 'marble':
        m = mat('#efe6d6', .35, var=.08, scale=2, coat=.3)
        gd = mat('#e2b04a', .25, 1)
        prism(_oct(r - .35, c), -.95, -.5, m, I, .05)
        prism(_oct(r - .3, c), -1.03, -.95, gd, I, .02)
        prism(_oct(r - 1.0, c), -1.7, -1.03, m, I, .05)
    if under in ('rock', 'marble'):
        rock('#7b6f86' if under == 'rock' else '#cfc4d6', r - (.25 if under == 'rock' else 1.2), -.35 if under == 'rock' else -1.6, 6)


def rock(col, r, z, depth, M=I, n=52, rings=14):
    """下へすぼまる岩の塊。"""
    from mathutils import noise
    v, f = [], []
    for j in range(rings + 1):
        q = j / rings
        rr = r * (1 - q) ** .75 * (1.05 if j else 1)
        for i in range(n):
            a = 2 * math.pi * i / n
            sq = 1 / max(abs(math.cos(a)), abs(math.sin(a)))
            sq = min(sq, 1.3) if q < .5 else 1
            p = Vector((math.cos(a) * rr * sq, math.sin(a) * rr * sq, z - q * depth))
            d = noise.noise(p * .55) * 1.1 + noise.noise(p * 1.6) * .5
            if j:
                p += Vector((math.cos(a), math.sin(a), 0)) * d * (.4 + q) + Vector((0, 0, noise.noise(p * .8) * .5))
            v.append(p)
    for j in range(rings):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            f.append((a, a + n, b + n, b))
    o = obj(v, f, mat(col, .9, var=.2, scale=1.5, bump=.6), M)
    return o


def space_back(seed, cols=('#0b1030', '#3b2a78', '#1f6f8f'), stars=900, w=W, h=H):
    """星と星雲の背景。雑音を重ねて作るので素材画像は要らない。"""
    from PIL import Image, ImageFilter
    rs = np.random.RandomState(seed)

    def fbm(oct_, base):
        a = np.zeros((h, w), np.float32)
        for o in range(oct_):
            n = base * 2 ** o
            g = (rs.rand(int(n * h / w) + 2, n + 2) * 255).astype(np.uint8)
            a += np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC)).astype(np.float32) / 255 / 2 ** o
        return (a - a.min()) / (a.max() - a.min())
    base, c1, c2 = [np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], np.float32) for c in cols]
    n1, n2, n3 = fbm(6, 3), fbm(6, 4), fbm(5, 6)
    ridge = 1 - np.abs(n1 - .5) * 2
    img = base + (c1 - base) * (np.clip(ridge - .35, 0, 1) * 1.5 * n3)[:, :, None] + (c2 - base) * (np.clip(n2 - .52, 0, 1) * 2.0 * ridge)[:, :, None]
    img += (np.clip(ridge * n3 - .52, 0, 1) * 170)[:, :, None] * np.array((1, .82, .9))
    st = np.zeros((h, w, 3), np.float32)
    for i in range(stars):
        x, y = rs.randint(2, w - 2), rs.randint(2, h - 2)
        b = rs.rand() ** 4 * 230 + 40
        t = np.array(((1, .9, .8), (.85, .92, 1), (1, 1, 1))[rs.randint(3)]) * b
        st[y, x] += t
        if b > 150:
            st[y - 1:y + 2, x - 1:x + 2] += t * .45
    sb = np.asarray(Image.fromarray(np.clip(st, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32) * 3
    return Image.fromarray(np.clip(img + st + sb, 0, 255).astype(np.uint8))


@touch('planet')
def planet(p, r, kind='earth', tilt=20):
    """背景の惑星。並行投影なので奥へ置いても大きさは変わらない。p は画面上の (右, 上) の位置。"""
    e = math.radians(CAM['elev'])
    right, up = Vector((1, 1, 0)) / math.sqrt(2), Vector((-math.sin(e) / math.sqrt(2), math.sin(e) / math.sqrt(2), math.cos(e)))
    back = -Vector((math.cos(e) / math.sqrt(2), -math.cos(e) / math.sqrt(2), math.sin(e)))
    M = T(Vector(CAM['center']) + right * p[0] + up * p[1] + back * (60 + r)) @ R(tilt, 'Y') @ R(40, 'X')
    m = bpy.data.materials.new('planet')
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    tc = n.new('ShaderNodeTexCoord')

    def noise(scale, detail=9, dist=0.0, sq=None):
        z = n.new('ShaderNodeTexNoise')
        z.inputs['Scale'].default_value, z.inputs['Detail'].default_value, z.inputs['Distortion'].default_value = scale, detail, dist
        if sq:
            mp = n.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = sq
            l.new(tc.outputs['Object'], mp.inputs[0])
            l.new(mp.outputs[0], z.inputs['Vector'])
        else:
            l.new(tc.outputs['Object'], z.inputs['Vector'])
        return z.outputs[0]

    def ramp(src, stops):
        c = n.new('ShaderNodeValToRGB')
        el = c.color_ramp.elements
        while len(el) < len(stops):
            el.new(.5)
        for q, (pos, col) in zip(el, stops):
            q.position, q.color = pos, rgb(col)
        l.new(src, c.inputs[0])
        return c.outputs[0]
    if kind == 'earth':
        land = ramp(noise(1.6 / r * 1.4), ((.0, '#0f3f86'), (.49, '#2673b8'), (.515, '#d8c58c'), (.54, '#5c8f4a'), (.66, '#8a7a4e')))
        cl = ramp(noise(3.2 / r * 1.4, 12, .8), ((.5, '#000'), (.64, '#fff')))
        mx = n.new('ShaderNodeMixRGB')
        l.new(cl, mx.inputs[0])
        l.new(land, mx.inputs[1])
        mx.inputs[2].default_value = (1, 1, 1, 1)
        l.new(mx.outputs[0], b.inputs['Base Color'])
        rim = '#6fb8ff'
    else:
        pal = {'mars': ('#7a3420', '#b5573a', '#e09a6c'), 'gas': ('#8a5a9a', '#e3b38f', '#f6e3c4'), 'ice': ('#3a6f9f', '#8cc8e0', '#eafcff'), 'moon': ('#7a7c86', '#a9abb3', '#d5d6da'), 'gold': ('#8a5a1e', '#e2b04a', '#fff0b8')}[kind]
        src = noise(2.2 / r * 1.3, 8, 1.2, (.35, .35, 3.2) if kind == 'gas' else None)
        l.new(ramp(src, ((.35, pal[0]), (.5, pal[1]), (.65, pal[2]))), b.inputs['Base Color'])
        rim = pal[2]
    b.inputs['Roughness'].default_value = .85
    lw = n.new('ShaderNodeLayerWeight')
    lw.inputs[0].default_value = .22
    b.inputs['Emission Color'].default_value = rgb(rim)
    l.new(lw.outputs['Facing'], b.inputs['Emission Strength'])
    ball(M, r, m, 6)
    if kind == 'gas':
        rm = mat('#e9cfa8', .8, emit=.5)
        for a, t_ in ((1.45, .05), (1.6, .09), (1.78, .06)):
            lathe(M @ R(64, 'X'), [(r * a, 0), (r * (a + t_), .001)], rm, 96)


# -------------------------------------------------------------------- 仕上げ

def tone(im, light):
    """色の仕上げ。店の絵と、上へ重ねる小物・人で同じものを通す（混ぜても色が揃う）。"""
    from PIL import Image, ImageEnhance
    al = im.getchannel('A') if im.mode == 'RGBA' else None
    c = np.asarray(im.convert('RGB')).astype(np.float32) / 255
    k2 = .5 if light == 'day' else .28
    c = c * (1 - k2) + (c * c * (3 - 2 * c)) * k2      # ゆるいS字で締める
    im = ImageEnhance.Color(Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8))).enhance(1.2)
    if al:
        im.putalpha(al)
    return im


def catcher(z, light='day', shadows=True):
    """影だけを受ける床。shadows=False なら影は写さず、床からの照り返しだけを残す。すぐ下に、カメラには映らない本物の地面を敷く
    （無いと下からも空の光が当たり、店の絵より色が浅くなる）。"""
    col = {'day': '#c8a585', 'dusk': '#cdbb9f', 'night': '#9a9cac', 'space': '#a9acc0'}[light]
    for dz, shadow in ((0, True), (-.02, False))[0 if shadows else 1:]:
        me = bpy.data.meshes.new('floor')
        me.from_pydata([(-60, -60, z + dz), (60, -60, z + dz), (60, 60, z + dz), (-60, 60, z + dz)], [], [(0, 1, 2, 3)])
        o = link(bpy.data.objects.new('floor', me))
        if shadow:
            o.is_shadow_catcher = True
        else:
            me.materials.append(mat(col, .9, var=0, ao=0))
            o.visible_camera = False
    # つやのある面には、本来は空より暗い街並みが映り込む
    n, l = bpy.context.scene.world.node_tree.nodes, bpy.context.scene.world.node_tree.links
    lp, mr = n.new('ShaderNodeLightPath'), n.new('ShaderNodeMapRange')
    st = n['Background'].inputs[1]
    mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = st.default_value, st.default_value * .3
    l.new(lp.outputs['Is Glossy Ray'], mr.inputs['Value'])
    l.new(mr.outputs[0], st)


def shadow_dir(light):
    """高さ1の点の影が落ちる (x, y)。"""
    t, z = math.radians(LIGHTS[light]['rot'][0]), math.radians(LIGHTS[light]['rot'][2])
    return -math.sin(z) * math.tan(t), math.cos(z) * math.tan(t)


def layer(im, light, k=1.0):
    """上へ重ねる絵の仕上げ。ごく薄い影を消して四角い縁を残さず、夜は灯りをにじませる。"""
    from PIL import Image, ImageFilter
    im = tone(im.convert('RGBA'), light)
    p = np.asarray(im).astype(np.float32) / 255
    c, al = p[:, :, :3], p[:, :, 3:]
    t = np.clip((al - .03) / .14, 0, 1)
    al = al * t * t * (3 - 2 * t)
    sh = np.clip(1 - c.max(2, keepdims=True) / .06, 0, 1)      # 影だけの所: 店の絵の影に濃さと色を揃える
    al = al * (1 - .34 * sh)
    c = c + sh * np.array({'day': (.13, .12, .2), 'dusk': (.16, .08, .2), 'night': (.03, .04, .12), 'space': (.05, .05, .14)}[light], np.float32)
    if light != 'day':
        pm = c * al
        lum = pm.max(2, keepdims=True)
        hi = Image.fromarray((np.clip((lum - .78) / .2, 0, 1) * pm * 255).astype(np.uint8))
        g = sum(np.asarray(hi.filter(ImageFilter.GaussianBlur(r * k))).astype(np.float32) / 255 * w for r, w in ((5, .5), (16, .55)))
        pm = pm + g * (1 - pm)
        al = np.clip(np.maximum(al, al + g.max(2, keepdims=True) * (1 - al)), 1e-4, 1)
        c = np.clip(pm / al, 0, 1)
    return Image.fromarray((np.concatenate([c, al], 2) * 255 + .5).astype(np.uint8))


def spill(light):
    """店先のこぼれ灯。店を描かない小物・人の絵にも同じ灯を当てる。"""
    if light in ('night', 'dusk'):
        for x, y in ((-3, -3.2), (3.2, 3), (2.6, -2.6)):
            lamp((x, y, 2.6), '#ffb060', 90 if light == 'night' else 45, .5)


def finish(src, dst, back=None, tilt=True, quality=84, light='day', part=0):
    """光のにじみ・奥と手前のぼけ・周辺減光を足して WebP にする。画面の一部だけを描いた絵なら、part にその細かさを渡す（ぼけと周辺減光は、画面の端にしか掛からないので省く）。"""
    from PIL import Image, ImageFilter
    im = Image.open(src).convert('RGBA')
    w, h = im.size
    if back is not None:
        b = back.resize((w, h), Image.LANCZOS).convert('RGBA')
        b.alpha_composite(im)
        im = b
    im = im.convert('RGB')
    k = part or w / 1920
    a = np.asarray(im).astype(np.float32) / 255
    lum = a.max(2, keepdims=True)
    hi = Image.fromarray((np.clip((lum - (.86 if light == 'day' else .7)) / .3, 0, 1) * a * 255).astype(np.uint8))
    g = {'day': .16, 'dusk': .4, 'night': .55, 'space': .45}[light]
    glow = np.asarray(hi.filter(ImageFilter.GaussianBlur(10 * k))).astype(np.float32) / 255 * g + np.asarray(hi.filter(ImageFilter.GaussianBlur(38 * k))).astype(np.float32) / 255 * g
    a = 1 - (1 - a) * (1 - np.clip(glow, 0, 1))
    if tilt and not part:
        im2 = Image.fromarray((a * 255).astype(np.uint8))
        yy = np.linspace(0, 1, h)[:, None]
        for lo, r in ((.17, 2.2), (.08, 4.5)):
            m = np.clip((lo - yy) / .1, 0, 1) + np.clip((yy - (1 - lo * .55)) / .07, 0, 1)
            m = np.repeat(np.clip(m, 0, 1), w, 1)
            im2 = Image.composite(im2.filter(ImageFilter.GaussianBlur(r * k)), im2, Image.fromarray((m * 255).astype(np.uint8)))
        a = np.asarray(im2).astype(np.float32) / 255
    y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]
    v = 1 - .2 * np.clip((x * x * .8 + y * y * .7) - .55, 0, 1)[:, :, None]
    im = Image.fromarray((np.clip(a if part else a * v, 0, 1) * 255).astype(np.uint8))
    im = tone(im, light)
    im = im.filter(ImageFilter.UnsharpMask(1.2, 60, 2))
    im.save(dst, quality=quality, method=6)
