"""未踏の星（ランク17〜）の地面・空・植物と、開拓カフェ。

宇宙の店（12〜16）は浮島の上だが、ここは星の地面に建つ。平行投影では地平線が出ないので、
敷地の奥から先の地面を丸く下げて丘の稜線を作り、その向こうへ朝焼けの空（sky）を敷く。
手前の2辺は街の店と同じ位置を土の道が通るので、人も車も街の店と同じ道順で動ける。
"""
import numpy as np

import kit
import stage
from kit import *  # noqa: F401,F403
from building import *  # noqa: F401,F403

MINT = ('#5fae86', '#7cc79a', '#4a9478', '#a3dcae')
CORAL = ('#f08a7a', '#ffb09a', '#d96a72', '#ffd0b8')
LILAC = ('#b79be8', '#d6c2f7', '#9678cf', '#efe2ff')
TURF = ('#8fd67c', '#aee68c', '#74c27a', '#caf0a0')
GOLD_ = '#e2b04a'
FLAT, FALL = 8.6, .034         # ここまでは平ら、そこから先の下がり方


def ground(x, y):
    """奥の地面の高さ。手前は街の店と同じく平ら。"""
    d = np.hypot(np.minimum(x, 0) if np.ndim(x) else min(x, 0), np.maximum(y, 0) if np.ndim(y) else max(y, 0))
    d = np.maximum(d, (np.asarray(y) - np.asarray(x)) / math.sqrt(2))
    return .05 - FALL * np.clip(d - FLAT, 0, None) ** 2


def at(x, y):
    return T((x, y, float(ground(x, y))))


def bend(o):
    """平らに敷いた物（芝など）を、地面の丸みに沿わせる。"""
    me = o.data
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', v)
    v = v.reshape(-1, 3)
    v[:, 2] += ground(v[:, 0], v[:, 1]) - .05
    me.vertices.foreach_set('co', v.ravel())
    me.update()


def sky(w=stage.W, h=stage.H):
    """朝焼けの空。低い所ほど明るく、上にはまだ星が残る。"""
    from PIL import Image, ImageFilter
    rs = np.random.RandomState(17)
    y, x = np.mgrid[0:1:h * 1j, 0:1:w * 1j].astype(np.float32)
    stops = ((0, '#6f8fd0'), (.09, '#a3a6dc'), (.17, '#e3b3cf'), (.24, '#ffb59a'), (.32, '#ffc583'), (.42, '#ffdf9c'), (1, '#ffdf9c'))
    img = np.stack([np.interp(y + .05 * (x - .32) ** 2, [s[0] for s in stops], [int(s[1][i:i + 2], 16) for s in stops]) for i in (1, 3, 5)], 2)
    img += (np.exp(-(((x - .178) / .17) ** 2 + ((y - .25) / .17) ** 2)) * 40)[:, :, None] * np.array((1, .6, .2))

    def fbm(gx, gy):
        a = np.zeros((h, w), np.float32)
        for o in range(5):
            g = (rs.rand(gy * 2 ** o + 2, gx * 2 ** o + 2) * 255).astype(np.uint8)
            a += np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC)).astype(np.float32) / 255 / 2 ** o
        return (a - a.min()) / (a.max() - a.min())
    cloud = np.clip((fbm(3, 16) - .52) * 3.2, 0, 1) * np.clip((y - .03) / .12, 0, 1)
    img += (np.array((255, 196, 176)) - img) * (cloud * .62)[:, :, None]
    d = np.hypot((x - .178) * w / h, y - .248)                   # 稜線から昇りかけの太陽
    img += (np.array((255, 250, 226)) - img) * np.clip((.062 - d) * h / 3, 0, 1)[:, :, None]
    img += (np.exp(-d / .05) * 60)[:, :, None] * np.array((1, .7, .3))
    st = np.zeros((h, w), np.float32)
    for _ in range(200):
        px, py = rs.randint(2, w - 2), int(rs.rand() ** 1.6 * h * .3) + 2
        st[py:py + 2, px:px + 2] += (rs.rand() ** 3 * 220 + 40) * max(0, 1 - py / h / .24)
    st += np.asarray(Image.fromarray(np.clip(st, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32) * 2
    return Image.fromarray(np.clip(img + st[:, :, None], 0, 255).astype(np.uint8))


# ------------------------------------------------------------------ 見たことのない植物

def spiral(M, s=1.0, col='#4fa38a', glow=2.0):
    """渦巻きの先に実が光る、大きなシダ。"""
    N = M @ S(s) @ R(random.uniform(0, 360))
    for k in range(3):
        L = N @ R(k * 120 + random.uniform(-15, 15))
        hgt = (2.3, 1.7, 1.3)[k]
        pts = [(.1 + .12 * i / 8, 0, hgt * i / 8) for i in range(9)]
        cx, r0 = pts[-1][0] + .42, .42
        for i in range(1, 22):
            a = math.pi - i * .42
            r = r0 * (1 - i / 25)
            pts.append((cx + r * math.cos(a), 0, hgt + r * math.sin(a)))
        tube(pts, .055, mat(col, .5, coat=.3), L)
        ball(L @ T(pts[-1]), .13, mat('#ffe08a', .4, emit=glow), 2)
        for i in range(2, 8):
            for q in (-1, 1):
                ball(L @ T(pts[i]) @ R(q * 62, 'Z') @ T((.24, 0, .04)), .24, mat('#7cc79a' if i % 2 else '#5fae86', .55), 2, (1, .32, .12))


def parasol_tree(M, s=1.0, palette=CORAL, trunk='#8a6a78'):
    """平たい傘を重ねた木。"""
    N = M @ S(s) @ R(random.uniform(0, 360))
    tr = wood(trunk, 'z', .7)
    lathe(N, [(.3, 0), (.17, .25), (.12, 1.2), (.09, 2.9)], tr, 12)
    for z, r, x in ((1.55, .72, .35), (2.25, .98, -.2), (3.0, .7, .05)):
        L = N @ T((x, 0, z))
        tube([(-x, 0, -.5), (0, 0, 0)], .05, tr, L)
        blobs = [((math.cos(a) * r * .62, math.sin(a) * r * .62, 0), r * .42) for a in [i * 6.283 / 7 for i in range(7)]] + [((0, 0, .1), r * .6)]
        o = link(bpy.data.objects.new('lf', leaves(blobs, palette, .06, 240, ('parasol', palette, r))), L @ Matrix.Diagonal((1, 1, .5, 1)))
        ball(L @ Matrix.Diagonal((1, 1, .3, 1)), r * .84, mat(palette[2], .9), 3)


def bulb(M, s=1.0, col='#b79be8', glow=1.6):
    """つぼみの中が光る草。"""
    N = M @ S(s)
    for k in range(random.choice((3, 4))):
        a, h = k * 100 + random.uniform(0, 40), random.uniform(.45, 1.0)
        L = N @ R(a) @ T((.2, 0, 0)) @ R(random.uniform(6, 20), 'Y')
        tube([(0, 0, 0), (.02, 0, h)], .025, mat('#5fae86', .6), L)
        lathe(L @ T((.02, 0, h)), [(0, -.02), (.12, .06), (.15, .17), (.09, .28), (.03, .34), (0, .35)], mat(col, .4, emit=glow, coat=.4), 14)
    for k in range(5):
        ball(N @ R(k * 72) @ T((.24, 0, .06)) @ R(-24, 'Y'), .26, mat('#5fae86', .6), 2, (1, .36, .1))


def boulder(M, r, col='#8f86a0'):
    from mathutils import noise
    o = ball(M @ Matrix.Diagonal((1.2, .95, .75, 1)), r, mat(col, .9, var=.15, scale=3, bump=.5), 3)
    q = random.uniform(0, 50)
    for v in o.data.vertices:
        v.co *= 1 + .28 * noise.noise(v.co / r * 1.1 + Vector((q, 0, 0)))


# ------------------------------------------------------------------ できはじめの町

def cabin(M, roof, wallc='#d9b184', g=1, s=.72):
    """板張りの小さな家。"""
    N = M @ S(s)
    w = mat(wallc, .8)
    box(N, (0, 0, .95), (3.0, 2.6, 1.9), w, .03)
    boxes([((0, -1.32, .2 + i * .24), (3.02, .03, .03)) for i in range(8)] + [((1.52, 0, .2 + i * .24), (.03, 2.62, .03)) for i in range(8)], mat('#a87f56', .8), N, 0)
    gable(N, 3.0, 2.6, 1.9, 1.15, roof, .3, w, '#f3e6cd')
    for x in (-.85, .85):
        box(N, (x, -1.33, 1.05), (.7, .06, .75), mat('#f3e6cd', .7), .02)
        box(N, (x, -1.37, 1.05), (.54, .04, .6), mat('#ffcf8c', .4, emit=1.0 * g), 0)
    box(N, (1.53, -.3, .8), (.06, .8, 1.5), mat('#8a4b32', .6), .02)
    box(N, (1.55, .75, 1.1), (.05, .55, .6), mat('#ffcf8c', .4, emit=1.0 * g), 0)


def pod_house(M, c, g=1, s=.8):
    """船から下ろした、まるい居住カプセル。"""
    N = M @ S(s)
    w = mat('#eef0f2', .35, .05, coat=.3)
    cyl(N, 1.35, 0, .25, mat('#8b939d', .5, .5), 40)
    lathe(N, [(1.25, .25), (1.3, .9), (1.05, 1.6), (.55, 2.0), (0, 2.12)], w, 40)
    ring(N @ T((0, 0, .95)), 1.3, .06, mat(c, .4), 48)
    box(N, (1.2, -.05, .85), (.3, .75, 1.25), mat(c, .5), .05)
    for a in (-8, 24, 56):
        W = N @ R(a) @ T((0, -1.22, 1.2)) @ R(74, 'X')
        ring(W, .25, .05, mat('#9aa3ad', .35, .7), 24)
        cyl(W, .24, -.05, .03, mat('#ffcf8c', .3, emit=1.0 * g), 24)


def windmill(M, s=1.0):
    N = M @ S(s)
    w = wood('#c99a62', 'z', .7)
    for sx in (-1, 1):
        for sy in (-1, 1):
            tube([(sx * .55, sy * .55, 0), (sx * .14, sy * .14, 3.6)], .06, w, N)
    for z in (1.0, 2.0, 2.9):
        r = .55 - .41 * z / 3.6
        tube([(-r, -r, z), (r, -r, z), (r, r, z), (-r, r, z)], .04, w, N, True)
    F = N @ T((0, 0, 3.7)) @ R(28) @ T((0, -.25, 0)) @ R(90, 'X')
    cyl(F, .17, -.5, .12, mat('#8a4b32', .5), 20)
    for i in range(8):
        box(F @ R(i * 45 + 10), (0, .82, .05), (.36, 1.15, .03), mat('#f6ead2' if i % 2 else '#e8743b', .6), .01)


def crops(x0, x1, y0, rows, step=.8):
    """コーヒーの苗の畑。"""
    soil = mat('#8a5f48', .95, var=.2, scale=3, bump=.4)
    for r in range(rows):
        y = y0 + r * step
        n = int((x1 - x0) / .5)
        for i in range(n):
            x = x0 + (i + .5) * (x1 - x0) / n
            ball(at(x, y) @ T((0, 0, -.03)), .34, soil, 2, (1, .8, .42))
            bush(at(x, y) @ T((0, 0, .08)), .19 + .03 * random.random(), FRESH if r % 2 else GREEN, ['#e9463a'] if random.random() < .5 else None)


def world(g):
    """地面・道・植物・町。"""
    import shops
    n = 120
    xs, ys = np.linspace(-34, 26, n), np.linspace(-26, 34, n)
    X, Y = np.meshgrid(xs, ys)
    # 敷石（上面 .07）と道に隙間なく付くよう、手前は街の芝と同じ高さ
    Z = ground(X, Y) - .02
    obj(np.c_[X.ravel(), Y.ravel(), Z.ravel()], [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(n - 1) for i in range(n - 1)], mat('#86bf6c', .95, var=.2, scale=1.0), smooth=True)
    dirt = mat('#d9c09a', .95, var=.16, scale=1.4, bump=.3)
    stage.slab(-40, 7.7, -12.6, -8.3, .062, dirt, 0)
    stage.slab(8.3, 12.6, -12.6, 14, .064, dirt, 0)
    ruts = mat('#c2a47c', .95, var=.2, scale=3)
    for q in (-11.6, -10.9, -9.9, -9.2):
        stage.slab(-40, 12.2, q - .13, q + .13, .068, ruts, 0)
        stage.slab(-q - .13, -q + .13, -12.2, 14, .070, ruts, 0)
    # 道の縁の石と、踏み固めた歩道（街の歩道と同じ所）
    it = []
    for i in range(70):
        for a, b in ((-30 + i * .55, -8.0), (8.0, -7.6 + i * .32), (-30 + i * .62, -12.95), (12.95, -12.6 + i * .4)):
            it.append(((a + random.uniform(-.1, .1), b + random.uniform(-.1, .1), .09), (random.uniform(.2, .42), random.uniform(.18, .34), random.uniform(.1, .2)), R(random.uniform(0, 180))))
    boxes(it, mat('#b6a8b4', .9, var=.14, scale=5, bump=.3), I, .05, .14)
    stage.pavers(-16, 7.6, -7.6, -6.2, .072, .28, 1.3, '#c89468', jit=.14, gap=.03)
    stage.pavers(6.2, 7.6, -6.2, 9, .072, 1.3, .28, '#c89468', jit=.14, gap=.03)
    wd = lambda x, y: ((np.abs(x + 2) < 0) | ((y > -13) & (y < -7.6)) | ((x > 7.6) & (x < 13)) | ((np.abs(y + 6.9) < .75) & (x > -16) & (x < 7.7)) | ((np.abs(x - 6.9) < .75) & (y < 9)) | ((np.abs(x) < 6.1) & (np.abs(y) < 6.1)))
    obs = set(bpy.context.scene.objects)
    for a in ((-24, -6.1, -7.6, 22), (-6.1, 14, 6.1, 26), (-22, 7, -21, -13), (13, 24, -9, 14), (-20, 24, -24, -13)):
        grass(*a, .05, 62, TURF, hole=wd, h=(.08, .2))
    for o in set(bpy.context.scene.objects) - obs:
        bend(o)
    # 町。put は画面での (右, 奥) で置き場所を決める
    put = lambda q, d: at((q - d) / math.sqrt(2), (q + d) / math.sqrt(2))
    cabin(put(-9.0, 7.3) @ R(4), '#c9604a', '#dcb78c', g)
    pod_house(put(-5.9, 10.4) @ R(10), '#e8743b', g)
    cabin(put(-5.0, 14.6) @ R(8), '#8a6fb0', '#d9b184', g, .66)
    windmill(put(4.0, 13.0), .9)
    cabin(put(6.7, 9.6) @ R(-4), '#4f8f92', '#e6cba2', g)
    pod_house(put(9.6, 6.0) @ R(-6), '#4fa3d9', g)
    shops.rocket(put(11.0, 10.4) @ R(20), 1.2)
    crops(-17, -8.6, -5.2, 3)
    # 植物
    for q, d, s, c in ((-7.2, 14.6, .8, LILAC), (-4.5, 6.6, .9, CORAL), (11.4, 3.4, .95, CORAL), (12.4, -8.8, 1.05, LILAC), (-12.9, 7.8, .9, CORAL), (-12.6, -5.2, .95, LILAC), (-13.0, 14, .8, LILAC)):
        parasol_tree(put(q, d), s, c)
    for q, d, s in ((-8.2, 1.7, .78), (6.3, 4.6, .9), (-7.6, 9.4, .8), (8.1, -12.3, .85), (-13.3, -7.6, .8), (4.3, 9.6, .7), (13, 7.4, .8)):
        spiral(put(q, d), s, glow=.8 * g)
    for q, d, s in ((-10.9, 10.2, .9), (-6.6, 3.0, .9), (-3.2, 8.6, .8), (7.5, 2.4, .9), (4.6, 7.4, .9), (9.9, -10.3, .9), (-11.9, -9.5, 1.0), (-7.0, 5.9, .8), (11.5, -6.2, 1.0)):
        bulb(put(q, d), s, random.choice(('#b79be8', '#f08ab0', '#7ad8e0')), .35 * g)
    for q, d, r in ((-6.0, 4.7, .4), (8.5, 1.6, .5), (7.0, 6.6, .45), (11.0, -10.1, .6), (-10.7, -7.0, .5), (-2.4, 12.4, .5)):
        boulder(put(q, d), r)
    flowers([(random.uniform(-9, -6.3), random.uniform(-5.5, 7), .06) for _ in range(50)] + [(random.uniform(-6, 5.8), random.uniform(6.3, 8.6), .06) for _ in range(50)] + [(random.uniform(13.3, 16), random.uniform(-6, 8), .06) for _ in range(40)] + [(random.uniform(-12, 4), random.uniform(-16, -13.4), .06) for _ in range(40)], ('#ffffff', '#ffc2d8', '#ffe08a', '#c9b2ff'))


def surroundings(g):
    world(g)
    stage.lot('stone', '#d8cdb8')
    stage.planet((8.3, 5.7), 1.25, 'gas')
    stage.planet((-1.9, 7.0), .36, 'moon')
    return sky()


# ------------------------------------------------------------------ 開拓カフェ

def shop(g):
    """未踏の星の1軒目。乗ってきた船の部品と、この星の木と石で建てた店。屋根は草、上の温室でコーヒーの木が育つ。"""
    import shops
    P = Plan(-5.0, 2.3, -2.3, 5.0, 1.7)
    H = 3.15
    LA = 5.0 + 2.3 - 1.7
    st = mat('#a79bb0', .9, var=.12, scale=5, bump=.3)
    wm = mat('#c98d58', .75)
    prism(P.poly(.14), 0, .22, st)
    hs = shops.even(LA, 2, 2.05, .8, 1.75, .35)
    A, B, C = storey(P, 0, H, hs, hs, wm, g, '#f0dcb8', 3, pattern=('board', '#d9a06a', .7, H), hb=[(1.7 * .707, .1, 1.35, 2.3)], fl=['#ffc2d8', '#fff', '#c9b2ff'], inn=17)
    beam = wood('#8a5636', 'z')
    for M, L in (A, C):
        wall(M @ T((0, -.001, 0)), L, .7, [], st, pattern=('stone', '#b8acbf', .2, .7))
        boxes([((x, -.07, H / 2), (.26, .18, H)) for x in (.12, L / 2, L - .12)], beam, M, .03)
        wall_lamp(M, L / 2, 2.1, 2.4 * g)
    boxes([((x, -.06, H / 2), (.24, .16, H)) for x in (.1, B[1] - .1)], beam, B[0], .03)
    door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.35, 2.3, '#2f8f86', double=True, frame='#8a5636')
    shops.steps(B, '#b8acbf')
    # 帆布のひさし。船の帆を切って使っている
    for M, L in (A, C):
        awning(M, L / 2 - .1, 2.98, L - .7, .95, .42, '#e8743b', '#fdf1da')
    # 草の屋根
    prism(P.poly(.3), H, H + .3, wood('#8a5636', 'x'), I, .04)
    prism(P.poly(.16), H + .28, H + .42, mat('#86bf6c', .95, var=.2), I, .03)
    inn = np.array([(a, b) for a, b in P.poly(.1)])
    grass(-5.05, 2.35, -2.35, 5.05, H + .42, 130, TURF, hole=lambda x, y: (x - y > 4.6 - 1.7 + .1) | (np.hypot(x + 1.35, y - 1.35) < 2.4), h=(.09, .2))
    flowers([(x, y, H + .42) for x, y in [(random.uniform(-4.9, 2.2), random.uniform(-2.2, 4.9)) for _ in range(90)] if x - y < 2.8 and math.hypot(x + 1.35, y - 1.35) > 2.5], ('#ffffff', '#ffc2d8', '#ffe08a', '#c9b2ff'))
    sign(B[0] @ T((0, -.34, 0)), B[1], H + .62, .56, '#fff2d4', .8 * g, plate='#6b4329', w=2.5)
    # 温室。船の窓だったドームの中で、最初のコーヒーの木が育つ
    M = T((-1.35, 1.35, H + .42))
    w = mat('#eef0f2', .35, .05, coat=.3)
    cyl(M, 2.35, 0, .55, w, 64)
    ring(M @ T((0, 0, .3)), 2.36, .06, mat('#e8743b', .4), 64)
    cyl(M, 2.1, .5, .6, mat('#b98a66', .95, var=.2, bump=.4), 48)
    N = M @ T((0, 0, .58))
    tree(N, .82, FRESH)
    for i in range(34):
        a, z = random.uniform(0, 6.283), random.uniform(1.5, 2.5)
        ball(N @ T((math.cos(a) * .72, math.sin(a) * .72, z)), .075, mat('#e9463a', .35, coat=.5), 2)
    for i in range(8):
        bush(N @ R(i * 45 + 10) @ T((1.5, 0, 0)), .28, FRESH, ['#e9463a', '#fff'])
    shops.dome(N, 2.25, '#e8fbff', '#e6e9ec', 12, 1.28)
    lamp((-.1, .1, H + 2.6), '#ffe6bd', 240, .6)
    lamp((-1.35, 1.35, H + 3.9), '#ffdca0', 200, .6)
    cup(M @ T((1.5, -1.5, .0)) @ T((.55, -.55, 0)) @ R(20), .8)
    # 船から下ろした貯水タンクと、屋上の風見・旗・太陽電池
    K = T((-4.1, 4.1, H - .3))
    for a in range(4):
        tube([(.5 * math.cos(a * 1.571 + .785), .5 * math.sin(a * 1.571 + .785), 0), (.42 * math.cos(a * 1.571 + .785), .42 * math.sin(a * 1.571 + .785), 1.5)], .05, mat('#8b939d', .4, .7), K)
    lathe(K, [(0, 1.45), (.62, 1.45), (.74, 1.8), (.76, 2.05), (.74, 2.3), (.62, 2.7), (0, 2.7)], wood('#b9794a', 'z', .6), 32)
    for z, q in ((1.56, .67), (1.85, .755), (2.28, .755), (2.6, .67)):
        ring(K @ T((0, 0, z)), q, .035, mat('#8b939d', .35, .9), 40)
    lathe(K, [(.74, 2.7), (.1, 3.15), (0, 3.15)], mat('#2f8f86', .5, coat=.3), 24)
    flag(K @ T((0, 0, 3.12)), 1.0, '#2f8f86', '#fdf1da')
    for p, a in (((1.25, 4.0), 0), ((-4.05, -1.2), 0)):
        W = T((*p, H + .42)) @ R(a)
        tube([(0, 0, 0), (0, 0, .6)], .05, mat('#8b939d', .4, .7), W)
        V = W @ T((0, 0, .72)) @ R(45) @ R(32, 'X')
        box(V, (0, 0, 0), (1.5, .95, .05), mat('#23408c', .15, .4, coat=1, var=0), .01)
        boxes([((-.75 + i * .375, 0, .03), (.025, .95, .02)) for i in range(5)] + [((0, q, .03), (1.5, .025, .02)) for q in (-.47, 0, .47)], mat('#e6e9ec', .3, .8), V, 0)


# ------------------------------------------------------------------ 工事中（着工してから開店まで）

def scaffold(M, L, h, out=.75, lift=1.35):
    """壁に沿った足場。M は壁の座標系（手前が -y）。"""
    p, w = mat('#c9ced4', .35, .8), wood('#d3a672', 'x', .5)
    k = max(2, round(L / 1.6))
    xs = [.15 + i * (L - .3) / k for i in range(k + 1)]
    for x in xs:
        for y in (-.35, -out - .35):
            tube([(x, y, 0), (x, y, h + .75)], .035, p, M, res=1)
    for z in [lift * (i + 1) for i in range(int(h / lift))] + [h + .7]:
        for y in (-.35, -out - .35):
            tube([(xs[0] - .15, y, z), (xs[-1] + .15, y, z)], .028, p, M, res=1)
    for i in range(int(h / lift)):
        boxes([(((xs[0] + xs[-1]) / 2, -.35 - out * (q + .5) / 3, lift * (i + 1) + .05), (L, out / 3 - .03, .05)) for q in range(3)], w, M, .008, .14)
    for i in range(k):          # 筋交い
        a, b = (xs[i], xs[i + 1]) if i % 2 else (xs[i + 1], xs[i])
        tube([(a, -out - .37, .05), (b, -out - .37, lift * int(h / lift))], .02, p, M, res=1)


def lumber(M, n=3, L=2.6, col='#d9a873'):
    """積んだ角材。"""
    boxes([((0, -.3 + i * .2, .16 + j * .19), (L - .2 * (j % 2), .17, .16)) for j in range(n) for i in range(4 - (j == n - 1))], wood(col, 'x', .5), M, .012, .18)
    boxes([((s * L * .32, 0, .04), (.12, .8, .08)) for s in (-1, 1)], wood('#8a5636', 'y'), M, .01)


def builder(M, i, **k):
    """黄色いヘルメットの大工さん。"""
    from people import person
    person(M, **{**dict(shirt=('#e8743b', '#2f8f86', '#4f6fb0', '#d9a441')[i % 4], pants='#4a5570', hair='#3a2720', style='short', skin=('#eebc92', '#c98d62', '#f3c9a4')[i % 3], top='shirt'), **k})
    hy = mat('#f6c340', .35, coat=.5)
    H = M @ T((0, -.01, 1.66))
    lathe(H, [(0, .2), (.1, .18), (.17, .1), (.2, 0), (.24, -.015), (.24, -.03), (0, -.03)], hy, 24)


def site(k, g):
    """工事の3つの段階。1: 土台と資材、2: 骨組み、3: 壁が付き、屋根と温室を仕上げている所。"""
    import shops
    from interiors import sack
    P = Plan(-5.0, 2.3, -2.3, 5.0, 1.7)
    H = 3.15
    LA = 5.0 + 2.3 - 1.7
    st, dirt = mat('#a79bb0', .9, var=.12, scale=5, bump=.3), mat('#b98a66', .95, var=.2, bump=.4)
    bm, bx = wood('#c98d58', 'z', .5), wood('#c98d58', 'x', .5)
    prism(P.poly(.14), 0, .22, st)
    prism(P.poly(-.25), .2, .25, wood('#d9b184', 'x', .7) if k > 1 else dirt)
    A, B, C = P.faces(.22)
    if k == 1:                  # 柱の位置に、杭と水糸だけ
        for M, L in (A, B, C):
            for x in (.1, L / 2, L - .1):
                box(M, (x, .12, .22), (.3, .3, .44), st, .03)
                box(M, (x, .12, .75), (.1, .1, .7), bm, .01)
            tube([(.1, .12, 1.0), (L - .1, .12, 1.0)], .012, mat('#e8743b', .6, emit=.3), M, res=1)
        for i, (x, y) in enumerate(((-4.6, 4.6), (-4.6, 1.2), (-4.6, -1.9), (1.9, 4.6), (-1.35, 4.6))):
            box(T((x, y, .22)), (0, 0, .22), (.3, .3, .44), st, .03)
            box(T((x, y, .22)), (0, 0, .9), (.16, .16, 1.0), bm, .012)
    if k == 2:                  # 柱と梁。屋根の垂木を半分まで渡した所
        posts = [(M, x) for M, L in (A, C) for x in (.15, L * .36, L * .68, L - .15)] + [(B[0], .15), (B[0], B[1] - .15)]
        for M, x in posts:
            box(M, (x, .12, H / 2), (.2, .2, H), bm, .02)
        for M, L in (A, B, C):
            boxes([((L / 2, .12, H - .1), (L, .22, .24)), ((L / 2, .12, .1), (L, .18, .16))], bx, M, .015)
            if L > 3:
                for a, b in ((.15, L * .36), (L - .15, L * .68)):
                    tube([(a, .12, .25), (b, .12, H - .25)], .05, bm, M, res=1)
                box(M, (L * .52, .12, 1.0), (L * .34, .12, .12), bx, .01)
        for x, y in ((-4.8, 4.8), (-4.8, 1.3), (2.1, 4.8), (-1.35, 4.8), (-1.35, 1.35)):
            box(T((x, y, .22)), (0, 0, H / 2), (.2, .2, H), bm, .02)
        boxes([((-4.8, 1.25, .22 + H - .1), (.2, 7.1, .22)), ((-1.35, 4.8, .22 + H - .1), (7.1, .2, .22)), ((-1.35, 1.35, .22 + H - .1), (7.0, .18, .2))], bx, I, .015)
        for i in range(9):
            x = -4.5 + i * .72
            y0 = max(-2.2, x - 2.75)
            box(I, (x, (y0 + 4.8) / 2, .22 + H + .08), (.1, 4.8 - y0, .16), bm, .01)
        boxes([((-4.3 + .24 * j, 3.4, .22 + H + .19), (.22, 2.9, .05)) for j in range(9)], wood('#e0b680', 'y', .5), I, .006, .15)
    if k == 3:
        hs = shops.even(LA, 2, 2.05, .8, 1.75, .35)
        A, B, C = storey(P, 0, H, hs, hs, mat('#c98d58', .75), g, '#f0dcb8', 3, pattern=('board', '#d9a06a', .7, H), hb=[(1.7 * .707, .1, 1.35, 2.3)], inn=17)
        beam = wood('#8a5636', 'z')
        for M, L in (A, C):
            wall(M @ T((0, -.001, 0)), L, .7, [], st, pattern=('stone', '#b8acbf', .2, .7))
            boxes([((x, -.07, H / 2), (.26, .18, H)) for x in (.12, L / 2, L - .12)], beam, M, .03)
        boxes([((x, -.06, H / 2), (.24, .16, H)) for x in (.1, B[1] - .1)], beam, B[0], .03)
        door(B[0] @ T((0, 0, .08)), B[1] / 2, 1.35, 2.3, '#2f8f86', double=True, frame='#8a5636')
        shops.steps(B, '#b8acbf')
        prism(P.poly(.3), H, H + .3, wood('#8a5636', 'x'), I, .04)
        prism(P.poly(.16), H + .28, H + .42, dirt, I, .03)
        grass(-5.05, .6, 1.2, 5.05, H + .42, 130, TURF, hole=lambda x, y: np.hypot(x + 1.35, y - 1.35) < 2.4, h=(.09, .2))      # 草は奥から半分まで
        M = T((-1.35, 1.35, H + .42))
        cyl(M, 2.35, 0, .55, mat('#eef0f2', .35, .05, coat=.3), 64)
        ring(M @ T((0, 0, .3)), 2.36, .06, mat('#e8743b', .4), 64)
        cyl(M, 2.1, .5, .6, dirt, 48)
        N = M @ T((0, 0, .58))
        fr = mat('#e6e9ec', .3, .6)
        for i in range(12):     # ガラスをはめる前の、温室の骨
            a = math.radians(i * 30)
            tube([(2.25 * math.cos(q) * math.cos(a), 2.25 * math.cos(q) * math.sin(a), 2.25 * 1.28 * math.sin(q)) for q in (math.radians(b) for b in range(0, 91 if i % 3 else 62, 10))], .045, fr, N)
        for q in (22, 48):
            b = math.radians(q)
            ring(N @ T((0, 0, 2.88 * math.sin(b))), 2.25 * math.cos(b), .035, fr, 60)
        tree(N, .5, FRESH)
        for p, c in (((-3.4, -1.5), '#86bf6c'), ((-2.5, -1.6), '#9bcf7c')):       # 巻いた芝
            cyl(T((*p, H + .62)) @ R(30) @ R(90, 'X'), .2, -.45, .45, mat(c, .95, var=.25, scale=20), 20)
        builder(T((.7, 3.7, H + .42)) @ R(-60), 3)
    if k > 1:
        for M, L in (A, C):
            scaffold(M @ T((0, 0, -.22 if k == 2 else 0)), L if k == 2 else L * .5, H)
        builder(A[0] @ T((1.1, -.75, 1.42)) @ R(150 if k == 2 else 180), 1)
        if k == 2:
            builder(C[0] @ T((2.9, -.75, 2.75)) @ R(170), 2)
            builder(T((-.2, .6, .25)) @ R(40), 3)
    # 資材と大工さん。店の前の石畳に置く
    lumber(at(-3.9, -4.6) @ R(8), 4 - k if k < 3 else 1)
    if k < 3:
        lumber(at(4.9, 1.6) @ R(82), 3)
        for i in range(3):
            sack(at(3.5 + .5 * (i % 2), -2.4 - .45 * i), .34)
    W = at(-.9, -5.1)           # 予告の看板
    for s in (-1, 1):
        box(W, (s * .62, 0, .55), (.08, .08, 1.1), bm, .01)
    box(W, (0, -.05, .98), (1.75, .06, .82), wood('#6b4329', 'x'), .02)
    text(W @ T((0, -.09, 1.1)), 'Java Café', .32, mat('#fff2d4', .5, emit=.5), .006)
    text(W @ T((0, -.09, .76)), 'Coming soon', .2, mat('#ffd98a', .5, emit=.5), .004)
    for x, y in ((1.2, -5.6), (2.3, -5.4), (5.6, -1.0), (5.5, -2.2)):       # 三角の目印
        Q = at(x, y)
        box(Q, (0, 0, .03), (.34, .34, .05), mat('#e8743b', .5), .01)
        lathe(Q, [(.13, .05), (.09, .2)], mat('#e8743b', .5), 20)
        lathe(Q, [(.09, .2), (.065, .31)], mat('#fff', .5), 20)
        lathe(Q, [(.065, .31), (.03, .46), (0, .47)], mat('#e8743b', .5), 20)
    D = at(3.3, -4.1) @ R(38)   # 図面をひろげた作業台
    for s in (-1, 1):
        for q in (-1, 1):
            tube([(s * .55, q * .3, 0), (s * .5, 0, .78)], .03, bm, D, res=1)
    box(D, (0, 0, .8), (1.5, .8, .05), wood('#e0b680', 'x', .5), .01)
    box(D, (0, 0, .832), (1.0, .6, .008), mat('#3f6fb0', .7), 0)
    boxes([((0, s * .2, .839), (.7, .012, .004)) for s in (-1, 0, 1)] + [((q * .35, 0, .839), (.012, .4, .004)) for q in (-1, 0, 1)], mat('#dfeaff', .7, emit=.3), D, 0)
    builder(at(2.5, -3.9) @ R(70), 0)
    builder(at(-2.5, -5.2) @ R(160) if k < 3 else at(-2.6, -4.9) @ R(20), 2)
    lamp((-1.35, 1.35, 2.2), '#ffdca0', 160 if k < 3 else 60, .6)
