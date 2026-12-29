"""店の建物を組む部品。角を落とした平面・店内・階の積み上げ。"""
import math
import random

import kit
from kit import *  # noqa: F401,F403
from people import person


class Plan:
    """角（カメラ側）を c だけ落とした長方形。c=0 なら普通の長方形。"""

    def __init__(self, x0, x1, y0, y1, c=1.6):
        self.b, self.c = (x0, x1, y0, y1), c

    def poly(self, d=0.0):
        x0, x1, y0, y1 = self.b
        k = math.tan(math.pi / 8)
        if self.c <= 0:
            return [(x0 - d, y0 - d), (x1 + d, y0 - d), (x1 + d, y1 + d), (x0 - d, y1 + d)]
        return [(x0 - d, y0 - d), (x1 - self.c + d * k, y0 - d), (x1 + d, y0 + self.c - d * k), (x1 + d, y1 + d), (x0 - d, y1 + d)]

    def faces(self, z=0.0, d=0.0):
        """(左の壁, 角の壁, 右の壁) を [(行列, 長さ)] で返す。角が無ければ角は None。"""
        p = self.poly(d)
        if self.c <= 0:
            return wallM(p[0], p[1], z), None, wallM(p[1], p[2], z)
        return wallM(p[0], p[1], z), wallM(p[1], p[2], z), wallM(p[2], p[3], z)

    @property
    def mid(self):
        x0, x1, y0, y1 = self.b
        return (x0 + x1) / 2, (y0 + y1) / 2


def interior(plan, z, h, glow, depth=1.15, floor='#d09a68', wallc='#ffe3b8', people=True, shelves=True, warm='#ffc98a', faces=(0, 2)):
    """上の階の窓から見える部屋（1階は inside）。見下ろす角度では手前の床と低い位置しか見えないので、
    棚を低く浅く置き、窓際に人・ペンダントライト・カウンターを寄せてある。"""
    prism(plan.poly(-.2), z - .05, z + .06, wood(floor, 'x'), I, 0)
    prism(plan.poly(-.05), z + h - .08, z + h, mat('#f0dfc0', .9), I, 0)
    prism(plan.poly(-depth), z, z + h, mat(wallc, .85, var=.05, ao=.2), I, 0)
    f, near = plan.faces(z, -depth), plan.faces(z, -.24)
    for k in faces:
        M, L = f[k]
        W, WL = near[k]
        if shelves:
            boxes([((L / 2, -.17, .2), (L * .9, .34, .34))], wood('#a8744a', 'z'), M, .02)
            shelf_goods(M @ T((L / 2, -.17, .4)), L * .9, 4, .3, .38)
        # 窓際のカウンターと、その上の食べ物
        box(W, (WL / 2, .2, .66), (WL * .94, .3, .05), wood('#c08a58', 'x', .3), .012)
        x = WL * .1
        while x < WL * .9:
            q = random.random()
            P = W @ T((x, .2, .69))
            if q < .4:
                cup(P, .15, seg=16)
            elif q < .7:
                lathe(P, [(0, 0), (.13, 0), (.15, .02), (0, .03)], mat('#fff', .3), 18)
                for i in range(3):
                    ball(P @ T((-.06 + i * .06, .02 * i, .07)), .06, mat(random.choice(['#c98a45', '#e6b56a', '#8a4a2a']), .6), 2)
            elif q < .85:
                bush(P, .12)
            x += random.uniform(.35, .6)
        n = max(1, int(WL / 1.3))
        for i in range(n):
            P = W @ T(((i + .5) * WL / n, .42, 1.62))
            tube([(0, 0, .2), (0, 0, h - 1.7)], .012, mat('#2b2522', .5), P)
            lathe(P, [(.17, 0), (.15, .08), (.05, .2), (0, .22)], mat('#c9543c', .4, coat=.4), 20)
            ball(P @ T((0, 0, .02)), .08, mat('#ffd9a0', .4, emit=5 + 2 * glow), 2)
        o = lamp((0, 0, 0), warm, (300 + 40 * glow) * L / 3, L * .9, 'AREA', shape=.7)
        o.matrix_world = W @ T((WL / 2, .5, h - .14))
        if people and WL > 2.4:
            for q in range(int(WL / 1.9)):
                P = W @ T((WL * (.22 + q * 1.75 / WL) + random.uniform(-.15, .15), .62, .06))
                staff = q == 1
                person(P @ R(random.choice([0, 25, -30, 90])), '#fff8ea' if staff else random.choice(['#4f86a8', '#d9694f', '#e4b04c', '#8a6db0', '#5f9a72']),
                       hair=random.choice(['#3a2720', '#a5672f', '#201a1c']), style=random.choice(['short', 'bob', 'bun']), apron='#2f6f64' if staff else None)


SMALL = .7                      # 外観の窓の奥に入れる家具と人の大きさ
RAISED = {9: .33, 16: .31}      # 窓の奥の床の高さ。店の土台の天面（.16〜.24）より上に敷く。土台の高い店だけ別に書く


def carve(obs, cutter, how='DIFFERENCE'):
    """形の引き算（INTERSECT なら重なった所だけを残す）。cutter は描かれない。"""
    cutter.hide_render = cutter.hide_viewport = True
    for o in obs:
        if o.type == 'MESH':
            b = o.modifiers.new('cut', 'BOOLEAN')
            b.object, b.operation, b.solver = cutter, how, 'EXACT'


def inside(n, plan, h, glow, lit, region=None):
    """1階の窓から見える店内。画面で入っていく部屋（rooms.room）そのものを、建物に納まるように縮めて入れる。h は天井、lit は灯りの高さ。

    別に作ると、窓の奥と入った先とで席や人が食い違う。部屋は建物より広く作ってあるので（render.nearer）、置く場所は
    建物の広さに合わせて詰める。家具と人まで同じだけ縮めると外を歩く人の半分ほどになるので、壁にめり込まない範囲で SMALL まで大きくする。
    region は、建物が四角くない店で、物を見せてよい範囲（床から上へ立てた柱。はみ出す所は切り落とす）と、その点が中かを答える関数。"""
    import interiors
    import people
    import rooms
    x0, x1, y0, y1 = plan.b
    side, low = rooms.A + .2, RAISED.get(n, .27)
    u = (x1 - x0) / (rooms.A + side) * .985          # 手前の縁が外壁の面と重なってちらつかないよう、わずかに小さくする
    to = lambda x, y: (x0 + (x + side) * u, y1 - (side - y) * u)
    limit = x1 - y0 - plan.c - .15                   # 角を落とした壁の内側（x - y）
    top = h - .1
    scene = kit.bpy.context.scene
    old, seeds, first = set(scene.objects), (random.getstate(), np.random.get_state()), len(people.DRAWN)
    rooms.room(n, glow, 2 * rooms.A + 2 * side - (limit - x0 + y1) / u)
    random.setstate(seeds[0])                        # 間取りを直しても、外の植え込みなどは変わらない
    np.random.set_state(seeds[1])
    kit.bpy.context.view_layer.update()

    def move(M, k, obs, cast):
        for o in obs:
            if o.type == 'LIGHT':
                o.data.energy *= k * k
            if o.parent is None:
                o.matrix_world = M @ o.matrix_world
        for i in cast:
            people.DRAWN[i] = (M @ people.DRAWN[i][0], *people.DRAWN[i][1:])
    rest, extras, gone = set(scene.objects) - old, set(range(first, len(people.DRAWN))), set()
    for (x, y, obs), (a, b) in zip(interiors.GROUPS, interiors.CAST):
        rest -= set(obs)
        extras -= set(range(a, b))
        X, Y = to(x, y)
        if region and not region[1](X, Y):
            gone |= set(range(a, b))
            for o in obs:
                kit.bpy.data.objects.remove(o)
            continue
        pts = [o.matrix_world @ Vector(c) - Vector((x, y, rooms.Z)) for o in obs if o.type != 'LIGHT' for c in o.bound_box]
        if not pts:         # 小さな絵（render.thumb）で、中身を置かなかった家具
            continue
        far = lambda k: (max(p.x for p in pts) * k + X - x1 + .22, y0 + .22 - Y - min(p.y for p in pts) * k,
                         max(p.x - p.y for p in pts) * k + X - Y - limit, x0 + .08 - X - min(p.x for p in pts) * k, Y + max(p.y for p in pts) * k - y1 + .08)
        k = SMALL
        while k > u and (max(far(k)) > 0 or low + max(p.z for p in pts) * k > top):
            k -= .01
        e, s, corner = (max(0, v) for v in far(k)[:3])          # まだ手前の壁を突き抜ける物は、その分だけ奥へずらす
        c = max(0, corner - e - s) / 2
        move(T((X - e - c, Y + s + c, low)) @ S(k) @ T((-x, -y, -rooms.Z)), k, obs, range(a, b))
    tall = interiors.SHELL[n][0]
    k = min(SMALL, (top - .1 - low) / (tall + .2))
    move(T((*to(0, 0), low)) @ Matrix.Diagonal((u, u, k, 1)) @ T((0, 0, -rooms.Z)), u, rest, extras)
    if gone:
        people.DRAWN[:] = [q for i, q in enumerate(people.DRAWN) if i not in gone]
    if region:
        carve(rest, region[0], 'INTERSECT')
    else:                                            # 部屋の壁の上から天井まで
        z, m = low + tall * k, mat(rooms.THEMES[n]['wall'], .85, var=.05)
        box(I, ((x0 + x1) / 2, y1 - .06, (z + top) / 2), (x1 - x0, .1, top - z), m, 0)
        box(I, (x0 + .06, (y0 + y1) / 2, (z + top) / 2), (.1, y1 - y0, top - z), m, 0)
        prism(plan.poly(-.05), h - .08, h, mat('#f0dfc0', .9), I, 0)
    for W, L in plan.faces(0, -.24)[::2]:
        o = lamp((0, 0, 0), '#ffe0c0', (330 - 35 * glow) * L / 3, L * .9, 'AREA', shape=.7)
        o.matrix_world = W @ T((L / 2, .5, lit))


def storey(P, z, h, ha, hc, wm, g, frame='#5c3b27', panes=2, pattern=None, bar=True, inn='room', curtain=None, fl=None, hb=None, sill=True, trimc=None, gl=None, **kw):
    """1階ぶんの壁・窓・中身。ha / hc は左右の壁の窓 (x, 下端, 幅, 高さ)、hb は角の開口。

    inn は窓の奥。数ならそのランクの店内（inside）、'room' はどの店でもない部屋（店内の絵が無い上の階）、'lit' は灯りだけ、None は何も入れない。"""
    A, B, C = P.faces(z)
    for F, hs in ((A, ha), (C, hc)):
        M, L = F
        wall(M, L, h, hs, wm, pattern=(pattern[0], pattern[1], pattern[2] if len(pattern) > 2 else 0, pattern[3] if len(pattern) > 3 else h) if pattern else None)
        for x, zz, w, hh in hs:
            window(M, x, zz, w, hh, frame, panes, bar, sill, fl, curtain, gl)
            if trimc:
                t = mat(trimc, .7, var=.05)
                boxes([((x, -.06, zz + hh + .1), (w + .34, .16, .2)), ((x - w / 2 - .09, -.05, zz + hh / 2), (.16, .12, hh)), ((x + w / 2 + .09, -.05, zz + hh / 2), (.16, .12, hh))], t, M, .02)
    if B:
        wall(B[0], B[1], h, hb or [], wm, pattern=(pattern[0], pattern[1], pattern[2] if len(pattern) > 2 else 0, pattern[3] if len(pattern) > 3 else h) if pattern else None)
        if hb and not (len(hb) == 1 and hb[0][1] < .3):
            for x, zz, w, hh in hb:
                window(B[0], x, zz, w, hh, frame, 2, bar, sill, fl, curtain, gl)
    if isinstance(inn, int):
        inside(inn, P, z + h, g, z + max(q[1] + q[3] for q in ha) + .12)     # 灯りは、窓の上の飾り板に遮られない高さ
    elif inn == 'room':
        interior(P, z + (.1 if z < .5 else 0), h - .12, g, **kw)
    elif inn == 'lit':
        upper(P, z, h, g)
    return A, B, C


def upper(plan, z, h, glow, col='#ffcf94', depth=.7):
    """上の階の窓の奥。カーテンごしの灯りだけを見せる。"""
    prism(plan.poly(-depth), z, z + h, mat('#f0cf9c', .9, emit=.28 * glow), I, 0)
    prism(plan.poly(-.05), z + h - .08, z + h, mat('#d9c6a8', .9), I, 0)


def cup_sign(M, L, z, s=1.2, plate='#5b3823', glow=0):
    """角の上に載せる大きなカップ。"""
    N = M @ T((L / 2, 0, z))
    boxes([((0, .1, .1), (1.9 * s * .8, .7, .22)), ((0, .1, .26), (1.6 * s * .8, .6, .12))], wood(plate, 'x'), N, .04)
    cup(N @ T((-.06 * s, .1, .3)) @ R(-14), s)


def sign(M, L, z, size, col='#fff2d4', emit=.2, plate=None, w=None, txt='Java Café'):
    if plate:
        w = w or size * 4.4
        box(M, (L / 2, -.07, z), (w, .1, size * 1.45), wood(plate, 'x'), .035)
        rim = mat('#e2b04a', .3, 1)
        boxes([((L / 2, -.125, z + s * size * .66), (w - .1, .02, .025)) for s in (-1, 1)] + [((L / 2 + s * (w / 2 - .05), -.125, z), (.025, .02, size * 1.33)) for s in (-1, 1)], rim, M, .004)
    text(M @ T((L / 2, -.16 if plate else -.08, z - size * .03)), txt, size, mat(col, .5, emit=emit) if emit > .3 else mat(col, .5, var=0, ao=0), .035)


def roof_deck(plan, z, col='#a89f94', plank=None):
    """陸屋根。plank を渡すと板張りの屋上テラスになる。"""
    prism(plan.poly(-.12), z - .1, z + .04, mat(col, .9, var=.12, scale=2.5, bump=.2), I, 0)
    if plank:
        x0, x1, y0, y1 = plan.b
        it = []
        y = y0 + .3
        while y < y1 - .3:
            w = x1 - x0 - .6 - (max(0, plan.c - (y - y0)) if plan.c > 0 else 0)
            it.append(((x0 + .3 + w / 2, y, z + .07), (w, .19, .05)))
            y += .21
        boxes(it, wood(plank, 'x', .6), I, .008, .13)


def parapet(plan, z, h, m, t=.16, cap=None):
    """屋上の立ち上がり。"""
    p, q = plan.poly(0), plan.poly(-t)
    n = len(p)
    v = [(*a, z) for a in p] + [(*a, z + h) for a in p] + [(*a, z) for a in q] + [(*a, z + h) for a in q]
    f = []
    for i in range(n):
        j = (i + 1) % n
        f += [(i, j, n + j, n + i), (n + i, n + j, 3 * n + j, 3 * n + i), (3 * n + i, 3 * n + j, 2 * n + j, 2 * n + i)]
    obj(v, f, m)
    if cap:
        p, q = plan.poly(.06), plan.poly(-t - .06)
        v = [(*a, z + h) for a in p] + [(*a, z + h + .09) for a in p] + [(*a, z + h) for a in q] + [(*a, z + h + .09) for a in q]
        obj(v, f + [(i, 2 * n + i, 2 * n + (i + 1) % n, (i + 1) % n) for i in range(n)], cap)


def rail(plan, z, h=.75, col='#3a3532', d=-.15, gl=None):
    """手すり。gl を渡すとガラスの腰壁にする。"""
    p = plan.poly(d)
    k = mat(col, .4, .6)
    n = len(p)
    for i in range(n):
        a, b = Vector((*p[i], z)), Vector((*p[(i + 1) % n], z))
        M, L = wallM(p[i], p[(i + 1) % n], z)
        tube([(0, 0, h), (L, 0, h)], .03, k, M)
        if gl:
            box(M, (L / 2, 0, h / 2), (L - .1, .02, h - .1), gl, 0)
            c = max(1, int(L / 1.4))
        else:
            tube([(0, 0, .1), (L, 0, .1)], .02, k, M)
            c = max(1, int(L / .2))
        boxes([((j * L / c, 0, h / 2), (.028, .028, h)) for j in range(c + 1)], k, M, 0)


def ac(M, s=1.0):
    k = mat('#c9c6bf', .5, .4)
    box(M, (0, 0, .32 * s), (.95 * s, .75 * s, .64 * s), k, .05)
    cyl(M @ T((0, 0, .64 * s)), .27 * s, 0, .05, mat('#514e4b', .5, .5), 24)
    boxes([((0, -.38 * s, .12 * s + i * .08 * s), (.8 * s, .02, .03)) for i in range(6)], mat('#8f8c86', .5, .5), M, 0)


def chimney(M, h=1.5, s=1.0, col='#a95a40'):
    it = [((x * s, y * s, (r + .5) * .12), (.26 * s, .2 * s, .11)) for r in range(int(h / .12)) for x in (-.14, .14) for y in (-.2, 0, .2)]
    boxes(it, mat(col, .85, var=.12), M, .01, .16)
    box(M, (0, 0, h + .04), (.72 * s, .76 * s, .1), mat('#8d8577', .85), .02)
    cyl(M @ T((0, 0, h + .08)), .15 * s, 0, .22, mat('#8a4a34', .7), 16)


def flag(M, h=1.6, c='#c9543c', c2=None):
    tube([(0, 0, 0), (0, 0, h)], .025, mat('#e2b04a', .3, 1), M)
    v, f = [], []
    for i in range(9):
        x = i * .1
        y = .05 * math.sin(i * 1.1)
        v += [(x, y, h - .02), (x, y, h - .52)]
    for i in range(8):
        f.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    obj(v, f, mat(c, .85, var=.05), M @ R(35), 0, True).modifiers.new('s', 'SOLIDIFY').thickness = .012


def ivy(M, x0, x1, z0, z1, n=14, palette=GREEN):
    """壁を這う蔦。"""
    for _ in range(n):
        x, z = random.uniform(x0, x1), random.uniform(z0, z1)
        bush(M @ T((x, -.05, z)) @ R(80, 'X'), random.uniform(.12, .2), palette)
