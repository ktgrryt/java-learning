"""店内。外観と同じ敷地・同じカメラで、屋根と手前の壁だけを外した姿を描く。

外の絵（shops.py）と街並みごと重なるので、画面では外から中へそのまま入っていける。
奥の右の壁（y=+A）がカウンター、奥の左の壁（x=-A）が窓と席、手前が客席、角が入口。
ここにあるのは床・壁・窓・カウンターと、どのランクにも共通の物だけで、席の並びと見どころは interiors.py が決める。
設備の置き場所（render.spot_of）は空けておき、家具はその間を埋める。
ランク1は屋台なので部屋を作らず、荷車の前の青空席を描く（yard）。
いす・テーブル・照明などの家具は furniture.py にあり、ランクごとに格が上がる。
"""
import math
import random

import kit
from furniture import chair_, glow, gold, marble, pendant_, plant_, rug_, table_
from kit import *  # noqa: F401,F403
from shops import cart

A = 5.65          # 部屋の半分の幅
Z = .16           # 床の高さ
WALL = 3.5
CUT = 2.3         # 入口のために落とす角

# ランク → 部屋の仕立て
KEYS = 'floor fcol wall low trim body top rug seat lamp'.split()
THEMES = {n: dict(zip(KEYS, v)) for n, v in {
    1: ('plank', '#c99c68', '#f2dfba', '#a9744a', '#7a5233', '#8a5b3a', '#d0a06c', '#c9764a', '#c9764a', '#f0c070'),
    2: ('plank', '#c4945e', '#f1e2c4', '#7fa58f', '#6f4a2e', '#4f8f86', '#d3a673', '#e0a24c', '#d9694f', '#e8b04c'),
    3: ('plank', '#b98553', '#f3e6cf', '#5b9790', '#6b4329', '#5b9790', '#d3a673', '#c9543c', '#4f86a8', '#c9543c'),
    4: ('plank', '#b57f4e', '#f4e4cc', '#a4543c', '#5b3823', '#7a4a30', '#cf9c66', '#3d6f66', '#3d6f66', '#3d6f66'),
    5: ('plank', '#a87245', '#e9cdb0', '#8a4a34', '#3a2a22', '#3a3431', '#c08a58', '#a8472f', '#b5653c', '#c9784a'),
    6: ('checker', '#e6d8bd', '#f0e0c0', '#2f4f46', '#6b4a2c', '#2f4f46', '#e8dcc6', '#8c3d32', '#2f6a58', '#e2b04a'),
    7: ('weave', '#a86f44', '#f0dcc4', '#7a2f34', '#5a2f28', '#7a2f34', '#eadfca', '#7a2f34', '#a33d42', '#e2b04a'),
    8: ('slab', '#5c6a72', '#4a5a63', '#2f3c44', '#20282d', '#26323a', '#9fb0b5', '#2f8f88', '#2f8f88', '#5ff0d8'),
    9: ('checker', '#c9d0e2', '#aebbd8', '#2f4f9a', '#33406b', '#2f4f9a', '#dfe4f2', '#2f4f9a', '#3f66b8', '#e2b04a'),
    10: ('plank', '#8a4f34', '#f0dcb8', '#8f2a20', '#5a1f18', '#8f2a20', '#3a2420', '#8f2a20', '#b8402f', '#e0503a'),
    11: ('slab', '#4a3f6a', '#3d3560', '#2a2348', '#1d1828', '#2a2348', '#8c7fc0', '#b04fc0', '#8a5fd0', '#ff7ad9'),
    12: ('slab', '#8e9db4', '#b9c8dc', '#4f86ae', '#6d7c92', '#c3cfde', '#f0f5fa', '#3f8fbe', '#3f8fbe', '#8fe0ff'),
    13: ('slab', '#b06a48', '#dbb79c', '#94482c', '#6f4032', '#c98b68', '#fbe6d4', '#94482c', '#d9764a', '#ffb060'),
    14: ('checker', '#8d84c4', '#4b448c', '#332c6e', '#e2b04a', '#3b3480', '#c9c0ee', '#6a4fc0', '#7a5fd8', '#b9a0ff'),
    15: ('weave', '#7a5236', '#5a6c8c', '#33455f', '#a8743c', '#5a3a26', '#c99a58', '#2f6a78', '#2f6a78', '#ffd07a'),
    16: ('checker', '#d8c8a4', '#e3cfa4', '#7a2f5a', '#d9a441', '#6b2a52', '#f0d9a0', '#7a2f5a', '#8a3a78', '#ffe2a0'),
}.items()}


def floor(t):
    P = [(-A, -A), (A - CUT, -A), (A, -A + CUT), (A, A), (-A, A)]
    prism(P, .02, Z - .03, mat(t['trim'], .6), I, .01)
    c, it, it2 = t['fcol'], [], []
    inside = lambda x, y, m=0: x - y < 2 * A - CUT - m
    if t['floor'] == 'plank':
        w = .34
        for i in range(int(2 * A / w)):
            y, x = -A + w * (i + .5), -A - random.uniform(0, 1.6)
            while x < A:
                l = random.uniform(1.8, 2.8)
                a, b = max(-A, x), min(A, x + l, y + 2 * A - CUT)
                if b - a > .05:
                    it.append((((a + b) / 2, y, Z - .02), (b - a - .012, w - .012, .04)))
                x += l
        boxes(it, wood(c, 'x', .42), I, .005, .13)
        return
    if t['floor'] == 'weave':       # 寄せ木。3枚ずつ向きを変えて敷く
        n = 12
        s = 2 * A / n
        prism([(x * .998, y * .998) for x, y in P], Z - .05, Z - .012, wood(c, 'x', .4), I, 0)
        for i in range(n):
            for j in range(n):
                x, y = -A + s * (i + .5), -A + s * (j + .5)
                if inside(x, y, s):
                    for k in (-1, 0, 1):
                        if (i + j) % 2:
                            it.append(((x, y + k * s / 3, Z - .02), (s - .012, s / 3 - .012, .044)))
                        else:
                            it2.append(((x + k * s / 3, y, Z - .02), (s / 3 - .012, s - .012, .044)))
        boxes(it, wood(c, 'x', .4), I, .004, .12)
        boxes(it2, wood(blend(c, '#2a1810', .16), 'y', .4), I, .004, .12)
        return
    s = .94 if t['floor'] == 'checker' else 1.41
    n = int(round(2 * A / s))
    s = 2 * A / n
    prism([(x * .998, y * .998) for x, y in P], Z - .05, Z - .008, mat(c, .3, coat=.3), I, 0)
    for i in range(n):
        for j in range(n):
            x, y = -A + s * (i + .5), -A + s * (j + .5)
            if inside(x, y, s):
                (it if (i + j) % 2 else it2).append(((x, y, Z - .02), (s - .014, s - .014, .044)))
    boxes(it, mat(c, .25, coat=.35, var=.06), I, .006, .05)
    boxes(it2, mat(blend(c, t['low'], .35) if t['floor'] == 'checker' else c, .25, coat=.35, var=.06), I, .006, .05)


def blend(a, b, k):
    p, q = ([int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in (a, b))
    return '#%02x%02x%02x' % tuple(round(x + (y - x) * k) for x, y in zip(p, q))


def frame(F, x, z, w, h, t, draw):
    box(F, (x, -.03, z), (w, .06, h), wood(t['trim'], 'x'), .012)
    box(F, (x, -.065, z), (w - .12, .02, h - .12), mat(draw, .8, var=.25), 0)


def guests(P, n, t, looks, angle=100):
    """丸テーブルと、向かい合って座るお客さん（屋台の店先で使う）。"""
    table_(P @ R(angle - 60), n, t)
    for i in range(2):
        chair_(P @ R(angle + i * 180) @ T((0, .74, 0)), n, t)
    for i, (c, hr, st) in enumerate(looks):
        person(P @ R(angle + i * 180) @ T((0, .72, -.22)), c, hair=hr, style=st, sit=True)


# ---- 窓。壁に四角い穴を開け、形はその中で作る
def spandrel(F, x, z, w, h, m, kind):
    """四角い穴の角を埋めて、弓形（arch）や丸（port）の窓にする。"""
    r = w / 2
    for sx in (-1, 1):
        for sz in ((1,) if kind == 'arch' else (1, -1)):
            cz = z + h - r if sz > 0 else z + r
            arc = [(x + sx * r * math.sin(math.pi / 2 * i / 12), cz + sz * r * math.cos(math.pi / 2 * i / 12)) for i in range(13)]
            P = [(x + sx * r, cz + sz * r)] + (arc if sx * sz > 0 else arc[::-1])
            k = len(P)
            v = [(a, -.0, c) for a, c in P] + [(a, .22, c) for a, c in P]
            f = [tuple(range(k)), tuple(range(2 * k - 1, k - 1, -1))] + [(i, k + i, k + (i + 1) % k, (i + 1) % k) for i in range(k)]
            o = obj(v, f, m, F)
            o.data.validate()


def opening(F, x, z, w, h, n, t, kind, wl):
    """ランクごとの窓。"""
    from interiors import LIT, SPINES
    gd = metal = gold() if n not in LIT else glow(t, 3)
    pane = glass()
    if kind in ('sash', 'curtain'):
        window(F, x, z, w, h, t['trim'], 2, True, True, ['#f49ab0', '#fff', '#ffd95e'] if n == 2 else None, t['seat'] if kind == 'curtain' else None)
        return
    if kind == 'shop':          # 横に広い飾り窓
        window(F, x, z, w, h, t['trim'], max(2, round(w / .95)), n < 6, True)
        if n == 6:
            box(F, (x, -.09, z + h + .06), (w + .2, .06, .08), gd, .01)
        return
    if kind == 'grid':          # 鉄枠の工場窓
        k = mat('#2b2a2e', .4, .6) if n < 9 else wood(t['trim'], 'z')
        cx, cz = max(2, round(w / .5)), max(3, round(h / .55))
        boxes([((x - w / 2 + i * w / cx, .04, z + h / 2), (.07 if i in (0, cx) else .035, .14, h)) for i in range(cx + 1)]
              + [((x, .04, z + i * h / cz), (w, .14, .07 if i in (0, cz) else .035)) for i in range(cz + 1)], k, F, .004)
        box(F, (x, .08, z + h / 2), (w - .05, .012, h - .05), pane, 0)
        box(F, (x, -.1, z - .05), (w + .2, .24, .08), k, .012)
        return
    if kind == 'glass':         # 床から天井までのガラス張り
        k = mat('#20282d', .35, .6)
        c = max(2, round(w / 1.4))
        boxes([((x - w / 2 + i * w / c, .02, z + h / 2), (.06, .16, h)) for i in range(c + 1)] + [((x, .02, z + q), (w, .16, .06)) for q in (0, h)], k, F, .006)
        box(F, (x, .06, z + h / 2), (w - .05, .012, h - .05), pane, 0)
        boxes([((x, -.07, z + q), (w + .1, .02, .03)) for q in (-.05, h + .05)], glow(t, 3), F, 0)
        return
    if kind == 'slit':          # 細い光の窓
        box(F, (x, .1, z + h / 2), (w, .02, h), mat(('#ff7ad9', '#5ad0ff', '#a97aff')[round(abs(x * 10)) % 3], .4, emit=1.5), 0)
        boxes([((x + s * w / 2, 0, z + h / 2), (.035, .2, h)) for s in (-1, 1)], mat('#1d1828', .3, .5), F, .004)
        return
    if kind == 'shoji':         # 障子
        k = mat('#3a2420', .4, coat=.4)
        box(F, (x, .07, z + h / 2), (w, .02, h), mat('#fbeed2', .8, emit=.75), 0)
        c = max(4, round(w / .3))
        boxes([((x - w / 2 + i * w / c, .03, z + h / 2), (.07 if i in (0, c // 2, c) else .022, .08, h)) for i in range(c + 1)]
              + [((x, .03, z + i * h / 6), (w, .08, .07 if i in (0, 6) else .022)) for i in range(7)], k, F, .003)
        box(F, (x, .03, z + .17), (w, .07, .34), wood('#8a4f34', 'x'), .006)
        return
    if kind == 'drape':         # 背の高い窓と、重いカーテン
        window(F, x, z, w, h, t['trim'], 2, False, True)
        cm = mat(t['seat'], .9, var=.05)
        for s in (-1, 1):
            for i in range(4):
                cyl(F @ T((x + s * (w / 2 - .02 + i * .085), -.12 - .03 * (i % 2), 0)), .055, z - .35, z + h + .1, cm, 10, .05)
            ring(F @ T((x + s * (w / 2 + .1), -.13, z + h * .35)), .2, .018, gd, 20)
        for i in range(5):
            ball(F @ T((x - w / 2 + (i + .5) * w / 5, -.13, z + h + .08)), .2, cm, 2, (1, .5, .85))
        box(F, (x, -.13, z + h + .24), (w + .75, .16, .1), gd, .02)
        return
    # 弓形・丸・ステンドグラス
    spandrel(F, x, z, w, h, wl, 'port' if kind == 'port' else 'arch')
    r = w / 2
    cz = z + h - r
    fr = gd if n in (7, 14, 15, 16) else mat('#c57f4e', .24, .7) if n == 13 else mat('#dfe6ee', .25, .4, coat=.4)
    if kind == 'port':
        ring(F @ T((x, -.03, cz)) @ R(90, 'X'), r + .03, .09 if w > 1.2 else .06, fr, 60)
        cyl(F @ T((x, .1, cz)) @ R(90, 'X'), r, 0, .012, pane, 48)
        if n in (12, 13):
            for i in range(8):
                ball(F @ T((x, -.1, cz)) @ R(i * 45 + 22, 'Y') @ T((r + .03, 0, 0)), .035, metal, 1)
        else:
            for i in range(4):
                box(F @ T((x, .04, cz)) @ R(i * 45, 'Y'), (0, 0, 0), (2 * r, .05, .035), fr, .004)
        return
    path = [(x - r, -.02, z)] + [(x - r * math.cos(math.pi * i / 20), -.02, cz + r * math.sin(math.pi * i / 20)) for i in range(21)] + [(x + r, -.02, z)]
    tube(path, .065, fr, F)
    box(F, (x, -.1, z - .04), (w + .3, .28, .1), fr if n < 16 else gd, .015)
    if kind == 'stained':
        cs = ('#ff9a6a', '#ffd76a', '#7ad0c0', '#8a9aff', '#e07ad0', '#ff7a8a')
        q = {c: [] for c in cs}
        c, rr = 4, round(h / .4)
        for i in range(c):
            for j in range(rr):
                px, pz = x - r + (i + .5) * w / c, z + (j + .5) * h / rr
                if pz > cz and math.hypot(abs(px - x) + w / c / 2, pz - cz) > r * 1.02:
                    continue
                q[cs[(i * 2 + j * 3 + (i * j) % 2) % 6]].append(((px, .08, pz), (w / c - .035, .02, h / rr - .035)))
        for col, v in q.items():
            if v:
                boxes(v, mat(col, .3, emit=1.0), F, .003, .1)
        box(F, (x, .1, z + h / 2 - .1), (w - .02, .012, h - .35), mat('#3a2a1a', .5), 0)
        ring(F @ T((x, .03, cz)) @ R(90, 'X'), r * .5, .03, gd, 40)
        cyl(F @ T((x, .07, cz)) @ R(90, 'X'), r * .48, 0, .02, mat('#ffe2a0', .3, emit=1.6), 36)
        return
    box(F, (x, .1, z + (h - r) / 2), (w - .04, .012, h - r), pane, 0)
    lathe(F @ T((x, .1, cz)) @ R(90, 'X'), [(0, 0), (r, 0)], pane, 40, 180)
    boxes([((x, .05, z + (h - r) / 2), (.045, .08, h - r)), ((x, .05, cz), (w, .08, .05)), ((x, .05, z + (h - r) * .5), (w, .07, .035))], fr, F, .004)
    for a in (45, 90, 135):
        box(F @ T((x, .05, cz)) @ R(-a, 'Y'), (r / 2, 0, 0), (r, .06, .035), fr, .004)


# ---- カウンターの壁側
def backbar(C, W, n, t, kind, H):
    """棚・お品書き・機械。C はカウンター中央の壁の座標系。"""
    from interiors import LIT, bookwall, screens
    gd = gold()
    tr, trz = wood(t['trim'], 'x'), wood(t['trim'], 'z')
    L, Rr = -W * .33, W * .35
    if kind == 'plain':         # 棚1つと手書きの板だけ
        shelf_goods(C @ T((W * .28, -.15, 1.5)), 1.7, 2, .24, .42, '#8a5b3a')
        box(C, (-W * .2, -.05, 1.85), (1.5, .06, .85), trz, .015)
        box(C, (-W * .2, -.085, 1.85), (1.38, .02, .73), mat('#2d3a36', .85), .003)
        text(C @ T((-W * .2, -.1, 2.0)), 'Coffee', .34, mat('#fbf0d8', .8, emit=.4), .002)
        boxes([((-W * .2, -.1, 1.72 - i * .11), (.9 - .2 * i, .006, .03)) for i in range(2)], mat('#fbf0d8', .8, emit=.4), C, 0)
        return
    if kind == 'shelves':
        for x, w in ((L, W * .3), (Rr, W * .26)):
            shelf_goods(C @ T((x, -.17, 1.5)), w, 4, .28, .42, '#8a5b3a')
        boards(C, trz, n)
        return
    if kind == 'pipes':         # 豆の貯蔵筒と銅の管
        cu, dk = mat('#c57f4e', .28, .65), mat('#2b2a2e', .4, .6)
        for i in range(5):
            P = C @ T((-W * .42 + i * .62, -.3, 1.75))
            cyl(P, .22, 0, .95, glass(), 26)
            cyl(P, .2, .02, .3 + .12 * ((i * 3) % 5), mat(('#5a2f18', '#7a4a2c', '#a5714a')[i % 3], .6, var=.35, scale=30, bump=1), 24)
            cyl(P, .235, .93, 1.05, cu, 26)
            lathe(P, [(.03, -.3), (.05, -.2), (.235, 0), (.235, .05), (0, .05)], cu, 26)
            tube([(0, 0, 1.05), (0, 0, 1.55)], .045, cu, P)
        boards(C @ T((.75, 0, 0)), dk, n)
        shelf_goods(C @ T((W * .4, -.17, 1.5)), W * .18, 4, .28, .42, '#3a3431')
        return
    if kind == 'mirror':        # 金の枠の鏡と、灯りの入った酒棚のような飾り棚
        w = W * .56
        x = -W * .2
        ar = n in (7, 14, 16)
        box(C, (x, -.03, 2.05), (w, .04, 1.75), mat('#dfeaf0', .06, .9), .003)
        fr = gd
        for k in range(3):
            q = x - w / 2 + (k + .5) * w / 3
            if ar:
                tube([(q - w / 6 + .06, -.09, 1.2), (q - w / 6 + .06, -.09, 2.5)] + [(q - (w / 6 - .06) * math.cos(math.pi * i / 14), -.09, 2.5 + (w / 6 - .06) * math.sin(math.pi * i / 14)) for i in range(15)] + [(q + w / 6 - .06, -.09, 1.2)], .035, fr, C)
            shelf_goods(C @ T((q, -.16, 1.45)), w / 3 - .16, 3, .24, .42, t['trim'])
            boxes([((q, -.29, 1.42 + r * .42), (w / 3 - .16, .014, .014)) for r in range(3)], mat('#ffd9a0', .4, emit=2.4), C, 0)
        boxes([((x - w / 2 + i * w / 3, -.1, 2.05), (.08, .18, 1.85)) for i in range(4)], fr, C, .012)
        box(C, (x, -.12, 3.02), (w + .25, .28, .12), fr, .02)
        if n >= 9:
            text(C @ T((x, -.16, 3.3)), 'Java Café', .42, gd, .03)
        boards(C @ T((W * .27, 0, 0)), gd, n, 2)
        return
    if kind == 'screens':
        screens(C, [(-W * .36 + i * 1.12, 2.45, 1.0, .72) for i in range(4)] + [(-W * .36, 1.72, 1.0, .5)], t, 1.3)
        for k in range(3):
            box(C, (W * .3, -.16, 1.5 + k * .5), (2.3, .3, .03), glass('#dff6ff'), .004)
            box(C, (W * .3, -.31, 1.5 + k * .5), (2.3, .012, .025), glow(t, 4), 0)
            for i in range(9):
                P = C @ T((W * .3 - 1.0 + i * .25, -.16, 1.52 + k * .5))
                cyl(P, .06, 0, .13 + .1 * ((i + k) % 2), mat(('#eef1f2', t['lamp'], t['seat'])[(i + k) % 3], .25, coat=.4), 14, .05)
        return
    if kind == 'drawers':       # 薬味箪笥とのれん
        wd = mat('#5a2a1c', .35, coat=.4, var=.1)
        w = W * .5
        x = -W * .23
        box(C, (x, -.14, 1.95), (w, .3, 1.5), wd, .012)
        a, b = 10, 5
        boxes([((x - w / 2 + (i + .5) * w / a, -.3, 1.2 + (j + .5) * 1.5 / b), (w / a - .04, .03, 1.5 / b - .04)) for i in range(a) for j in range(b)], mat('#7a3f26', .35, coat=.4, var=.12), C, .006, .1)
        for i in range(a):
            for j in range(b):
                ball(C @ T((x - w / 2 + (i + .5) * w / a, -.325, 1.2 + (j + .5) * 1.5 / b)), .02, gd, 1)
        for i in range(8):      # 棚の上の茶壺
            lathe(C @ T((x - w / 2 + .25 + i * (w - .5) / 7, -.15, 2.7)), [(0, 0), (.09, 0), (.14, .1), (.12, .22), (.06, .26), (.07, .3), (0, .32)], mat(('#3f6a5a', '#a8472f', '#d8c39a', '#2f4a6a')[i % 4], .25, coat=.6), 20)
        boxes([((W * .28 - 1.05 + i * .53, -.42, 2.6), (.5, .02, .75)) for i in range(5)], mat('#8f2a20', .85), C, .004)
        tube([(W * .28 - 1.4, -.42, 3.0), (W * .28 + 1.4, -.42, 3.0)], .025, mat('#241a1a', .3), C)
        text(C @ T((W * .28, -.44, 2.62)), 'Java', .5, mat('#fff3dc', .7, emit=.4), .003)
        shelf_goods(C @ T((W * .28, -.14, 1.45)), 2.4, 2, .24, .42, '#3a2420')
        return
    if kind == 'tanks':         # 銅の蒸留器
        cu = mat('#c57f4e', .22, .75)
        for i, (x, r) in enumerate(((-W * .4, .36), (-W * .27, .3), (-W * .15, .36))):
            P = C @ T((x, -.42, .94))
            lathe(P, [(0, 0), (r * .8, 0), (r, .12), (r, .8), (r * .8, 1.02), (r * .25, 1.2), (.05, 1.55), (0, 1.55)], cu, 36)
            ring(P @ T((0, 0, .12)), r + .005, .016, glow(t, 3), 40)
            cyl(P @ T((0, -r + .02, .5)) @ R(90, 'X'), .1, 0, .04, mat('#ffcf8c', .3, emit=1.4), 24)
            tube([(0, 0, 1.5), (0, .1, 1.9), (.5, .15, 1.95), (.62, .15, 1.6)], .045, cu, P)
        screens(C, [(W * .06, 2.3, 1.25, .8), (W * .2, 2.3, 1.05, .8)], t, 1.2)
        shelf_goods(C @ T((W * .38, -.17, 1.5)), W * .2, 4, .28, .42, '#6f4032')
        return
    if kind == 'books':
        bookwall(C, -W / 2 + .1, -W * .02, 1.35, 7, .42, .28, '#5a3a26')
        bookwall(C, W * .3, W / 2 - .05, 1.35, 7, .42, .28, '#5a3a26')
        boards(C @ T((W * .02, 0, .15)), gd, n)


def boards(C, fr, n, k=3):
    """黒板のお品書き。"""
    for i in range(k):
        x = -.62 + i * 1.02
        box(C, (x, -.05, 2.35), (.96, .06, 1.2), fr, .015)
        box(C, (x, -.085, 2.35), (.84, .02, 1.08), mat('#2d3a36', .85), .003)
        boxes([((x - .06 * (j % 2), -.1, 2.68 - .15 * j), (.5 - .12 * (j % 3), .006, .03)) for j in range(6)], mat('#fbf0d8', .8, emit=.4), C, 0)


def shell(n, g, t):
    """床・壁・窓・入口。戻り値は壁の座標系（右奥, 左奥）。"""
    from interiors import LIT, SHELL
    H, tex, kind, wins, bkind, _, _ = SHELL[n]
    floor(t)
    tr, trz, lo, wl = wood(t['trim'], 'x'), wood(t['trim'], 'z'), mat(t['low'], .6, var=.05), marble(t['wall']) if tex == 'marble' else mat(t['wall'], .85, var=.05)
    gd = gold()
    base = T((0, 0, Z))
    BACK, SIDE = base @ T((0, A, 0)), base @ T((-A, 0, 0)) @ R(90)      # 右奥の壁（-y 向き）・左奥の壁（+x 向き）
    small = {'arch': (.55, 1.2, 2.3), 'stained': (.5, 1.15, 3.1), 'port': (1.2, 1.3, 1.3), 'slit': (.5, .34, 2.8), 'glass': (.3, 1.4, 3.1),
             'shoji': (.5, 1.3, 2.3), 'drape': (.6, 1.0, 2.4), 'grid': (.95, 1.4, 1.9)}.get(bkind, (1.1, 1.25, 1.65))
    for k, F in enumerate((BACK, SIDE)):
        ex = .2 if k == 0 else 0
        ws = wins if k else [(-4.55, *small)] if n > 2 else [(-3.6, 1.05, 1.9, 1.45)]
        skin = ('brick', '#a06a55', 0, H) if tex == 'brick' else ('board', t['wall'], 0, H) if tex == 'board' else None
        wall(F @ T((-A - ex, 0, 0)), 2 * A + ex, H, [(x + A + ex, z, w, h) for x, z, w, h in ws], wl, pattern=skin)
        for x, z, w, h in ws:
            opening(F, x, z, w, h, n, t, kind if k else bkind, wl)
        # 腰壁。床まで届く窓の所は切る
        cuts = sorted((x - w / 2 - .1, x + w / 2 + .1) for x, z, w, h in ws if z < .95)
        a, runs = -A, []
        for p, q in cuts:
            runs.append((a, p))
            a = max(a, q)
        runs.append((a, A))
        if tex in ('plaster', 'marble'):
            for p, q in runs:
                if q - p > .2:
                    box(F, ((p + q) / 2, -.03, .45), (q - p, .05, .9), lo, .01)
                    m = max(1, round((q - p) / .7))
                    boxes([((p + (i + .5) * (q - p) / m, -.065, .46), ((q - p) / m - .16, .03, .62)) for i in range(m)], lo, F, .012)
                    box(F, ((p + q) / 2, -.06, .92), (q - p, .1, .08), gd if n in (7, 9, 14, 16) else tr, .012)
        elif tex == 'panel':    # 金属の板を張った壁
            m = 8
            it = [((-A + (i + .5) * 2 * A / m, -.012, H / 2), (2 * A / m - .03, .02, H - .1)) for i in range(m)]
            if not ws or kind in ('slit', 'port') or k == 0:
                it = [q for q in it if not any(abs(q[0][0] - x) < w / 2 + A / m for x, z, w, h in ws)]
                boxes(it, mat(t['wall'], .35, .2, coat=.3, var=.05), F, .008, .06)
        elif tex == 'timber':   # 柱と貫を見せた壁
            kb = mat('#3a2018', .4, coat=.4, var=.08)
            boxes([((x, -.04, H / 2), (.14, .1, H)) for x in ((-5.5, -2.65, -.15, 2.1, 5.5) if k else (-5.5, -3.4, 5.5))] + [((0, -.04, z), (2 * A, .09, .1)) for z in (.42, 2.95)], kb, F, .008)
        boxes([((0, -.05, .07), (2 * A, .09, .14)), ((0, .08, H + .05), (2 * A + .3, .42, .12)), ((0, -.04, H - .12), (2 * A, .1, .12))], tr, F, .012)
        if n in LIT:            # 壁を走る光の線
            e = mat(t['lamp'], .4, emit=2.6 + g * .5)
            for z in (H - .24, .2):
                box(F, (0, -.1, z), (11.1, .03, .045), e, 0)
        if n in (7, 9, 14, 15, 16):
            boxes([((0, -.09, H - .24), (2 * A, .08, .05)), ((0, .08, H + .13), (2 * A + .3, .3, .05))], gd, F, .01)
    box(T((-A - .1, A + .1, Z)), (0, 0, H + .05), (.52, .52, .13), tr, .012)      # 奥の角
    if n in (7, 9, 14, 15, 16):
        box(T((-A - .1, A + .1, Z)), (0, 0, H + .13), (.42, .42, .06), gd, .01)
    # 手前の壁は腰の高さで切る。角は入口
    for p, q in (((-A, -A), (A - CUT, -A)), ((A, -A + CUT), (A, A))):
        M, L = wallM(p, q, 0)
        box(M, (L / 2, .1, .3), (L, .2, .56), wl, .01)
        box(M, (L / 2, .1, .6), (L + .06, .28, .07), tr, .015)
        if n >= 7:
            box(M, (L / 2, .1, .65), (L + .06, .1, .03), glow(t, 3) if n in LIT else gd, .005)
    for x, y in ((A - CUT, -A + .06), (A - .06, -A + CUT)):
        P = T((x, y, 0))
        if n >= 14:             # 大きな店の門柱
            box(P, (0, 0, .7), (.42, .42, 1.4), marble() if n == 16 else trz, .03)
            box(P, (0, 0, 1.44), (.54, .54, .1), gd, .02)
            ball(P @ T((0, 0, 1.68)), .19, mat('#ffe0b0', .4, emit=2 + g), 3)
        else:
            box(P, (0, 0, .62), (.24, .24, 1.24), trz, .02)
            ball(P @ T((0, 0, 1.36)), .13, mat('#ffe0b0', .4, emit=2 + g), 2)
    E = T((A - CUT / 2, -A + CUT / 2, Z)) @ R(45)
    box(E, (0, -.03, -.03), (CUT * 1.414 - .2, .22, .08), tr, .015)      # 敷居
    rug_(E @ T((0, .75, 0)), n, t, size=(1.9, .95))
    return BACK, SIDE


def room(n, g):
    import interiors
    from interiors import SHELL, group
    interiors.GROUPS.clear()
    t = THEMES[n]
    BACK, SIDE = shell(n, g, t)
    H = SHELL[n][0]
    x0, bar = SHELL[n][5:]
    body, gd = mat(t['body'], .5, var=.06), gold()
    top = mat(t['top'], .25, coat=.4, var=.08) if n < 6 else marble(t['top'])
    base = T((0, 0, Z))
    face = mat(blend(t['body'], '#ffffff', .12), .5)

    # ---- カウンター
    x1 = A - .1
    W = x1 - x0
    C = BACK @ T(((x0 + x1) / 2, 0, 0))
    box(C, (0, -.36, .44), (W, .6, .86), body, .02)
    boxes([((-W / 2 + .4 + i * .8, -.67, .44), (.7, .03, .66)) for i in range(int(W / .8))], face, C, .012)
    box(C, (0, -.37, .9), (W + .04, .68, .07), top, .015)
    trim(C @ T((0, -.71, 0)), W + .04, n, t)
    backbar(C, W, n, t, bar, H)
    ex = 1.1 - (x0 + x1) / 2                # 湯気（cafe-scene.js の STEAM_INSIDE）の出どころ
    espresso(C @ T((ex, -.36, .94)), .95, t['seat'] if n < 14 else '#e2b04a')
    if n >= 5:                              # 繁盛店は2台並べる
        espresso(C @ T((ex + 1.0, -.36, .94)), .95, t['seat'] if n < 14 else '#e2b04a')
    if bar != 'tanks' and n > 2:
        for i in range(5):
            cup(C @ T((-W * .43 + i * .3, -.4, .94)) @ R(i * 50), .15, seg=16)
    for i in range(3):
        lathe(C @ T((W * .5 - 1.1 + i * .34, -.36, .94)), [(0, 0), (.11, 0), (.12, .3), (.08, .36), (0, .37)], mat(('#7a4a2c', '#c79a55', '#5d7a4c')[i], .3, coat=.4), 18)

    # ---- 注文台: 設備（抽出・自動営業）の間に立つ
    with group(2.05, 3.05) as D:
        if n in (12, 13, 14):               # 丸い受付
            lathe(D, [(0, 0), (.8, 0), (.86, .08), (.74, .5), (.86, .84), (.86, .88), (0, .88)], body, 44)
            for z, r in ((.08, .87), (.84, .87)):
                ring(D @ T((0, 0, z)), r, .02, glow(t, 4) if n != 14 else gd, 60)
            lathe(D, [(0, .88), (.95, .88), (.97, .92), (.95, .96), (0, .96)], top, 48)
        else:
            box(D, (0, 0, .44), (1.75, .62, .88), body, .02)
            if n == 2:
                boxes([((0, -.325, .14 + i * .19), (1.77, .03, .17)) for i in range(4)], wood('#b48a5c', 'x', .6), D, .006, .16)
            elif n in (7, 9, 15, 16):       # 鏡板と金の縁
                boxes([((-.56 + i * .56, -.325, .45), (.46, .02, .6)) for i in range(3)], gd, D, .01)
                boxes([((-.56 + i * .56, -.335, .45), (.4, .02, .54)) for i in range(3)], face, D, .01)
            elif n == 10:
                boxes([((-.8 + i * .1, -.33, .45), (.03, .03, .78)) for i in range(17)], mat('#a8281e', .3, coat=.5), D, .004)
            else:
                boxes([((-.72 + i * .36, -.33, .44), (.31, .03, .7)) for i in range(5)], face, D, .012)
            box(D, (0, -.02, .92), (1.92, .8, .08), top, .02)
            trim(D @ T((0, -.42, 0)), 1.92, n, t)
        pastry(D, n, t)
        box(D, (.45, .05, 1.02), (.36, .3, .12), mat('#3a3532', .4), .02)       # レジ
        box(D @ T((.45, .02, 1.22)) @ R(-24, 'X'), (0, 0, 0), (.38, .03, .26), mat('#2b2725', .3), .01)
        cup(D @ T((.02, -.14, .96)), .17, seg=18)
        person(base @ T((2.05, 3.95, 0)) @ R(6), '#fff8ea', hair='#3a2720', style='bun', apron=t['seat'])
    if n > 3:
        with group(-1.3, 4.35) as P:
            person(P @ R(160), '#fff8ea', hair='#a5672f', style='short', apron=t['seat'])
    with group(2.6, 1.95) as P:
        person(P @ R(178), '#4f86a8', hair='#201a1c', style='bob')
    with group(2.05, 3.06):
        pendant_(2.05, 3.0, 2.75, H + .1, n, t, g)

    # ---- 奥の角の鉢と、ランクごとの客席・見どころ
    with group(-A + .5, A - .55) as P:
        plant_(P, 1.25, n)
    interiors.ROOMS[n](n, t, g, BACK, SIDE)


def pastry(D, n, t):
    """焼き菓子。小さな店はガラスのふた、大きな店は段のある飾り棚。"""
    if n < 6:
        lathe(D @ T((-.5, 0, .96)), [(0, 0), (.27, 0), (.29, .02), (0, .03)], mat('#fff', .3), 28)
        for i in range(5):
            ball(D @ T((-.5 + .13 * math.cos(i * 1.26), .13 * math.sin(i * 1.26), 1.04)), .075, mat(('#c98a45', '#e6b56a', '#8a4a2a')[i % 3], .6), 2, (1.2, 1, .8))
        lathe(D @ T((-.5, 0, .98)), [(.27, 0), (.27, .16), (.2, .28), (0, .33)], glass(), 28)
        return
    from interiors import metal
    P = D @ T((-.48, .02, .96))
    m = metal(t, n)
    for z in (0, .24):
        box(P, (0, 0, z + .01), (.7, .42, .02), mat('#fff', .3), .004)
        for i in range(5):
            for y in (-.1, .1):
                cyl(P @ T((-.27 + i * .135, y, z + .02)), .045, 0, .07, mat(('#f49ab0', '#8a4a2a', '#fbf4e6', '#e6b56a', '#a8c86a')[(i + (y > 0) * 2) % 5], .5), 12)
    boxes([((sx * .35, sy * .21, .23), (.018, .018, .48)) for sx in (-1, 1) for sy in (-1, 1)] + [((0, sy * .21, .47), (.72, .018, .018)) for sy in (-1, 1)] + [((sx * .35, 0, .47), (.018, .42, .018)) for sx in (-1, 1)], m, P, .002)
    box(P, (0, 0, .24), (.69, .41, .46), glass(), 0)


# 屋台の店先: 設備を置くすのこ (中心x, y, 幅, 奥行き)。真ん中は render.SPOTS に合わせる
PADS = ((-4.3, 3.6, 1.9, 2.5), (-3.95, -.1, 2.0, 2.4), (-1.75, -3.7, 2.5, 2.0), (0, 2.9, 2.5, 1.9), (4.2, 2.9, 2.2, 1.9), (3.7, -1.2, 2.1, 2.5))


def yard_bare(x, y):
    """すのこの下には芝を植えない（葉が板を突き抜けるため）。"""
    hit = x * 0 > 1
    for px, py, w, d in PADS:
        hit = hit | ((abs(x - px) < w / 2 + .02) & (abs(y - py) < d / 2 + .02))
    return hit


def yard(g):
    """ランク1の店先。屋台に建物は無いので、外観と同じ原っぱで、荷車の前に席と設備を並べる。"""
    t, n = THEMES[1], 1
    base = T((0, 0, .06))
    for px, py, w, d in PADS:
        k = round(w / .24)
        boxes([((px - w / 2 + (i + .5) * w / k, py, Z - .03), (w / k - .03, d, .05)) for i in range(k)], wood('#c79a68', 'y', .6), I, .008, .14)
        boxes([((px, py + s * d * .36, Z - .08), (w - .06, .1, .06)) for s in (-1, 0, 1)], wood('#8a5b3a', 'x', .7), I, .006)
    cart(base @ T((2.05, 4.55, 0)), g)
    person(base @ T((2.5, 2.75, 0)) @ R(178), '#4f86a8', hair='#201a1c', style='bob')
    # 客席: 木箱のテーブルと丸いす。日よけは設備と重ならない所だけに立てる
    guests(base @ T((-1.15, .2, 0)), n, t, (('#e4b04c', '#3a2720', 'short'), ('#8a6db0', '#a5672f', 'bob')), 60)
    guests(base @ T((.95, -3.75, 0)), n, t, (('#5f9a72', '#201a1c', 'short'),), 100)
    guests(base @ T((-4.4, -3.9, 0)), n, t, (('#d9694f', '#5a3a28', 'bun'),), -80)
    parasol(base @ T((-4.95, -4.5, 0)), '#d2583f', '#fdf1da', 1.25, 2.5)
    # 裏手の柵と、電球の紐
    fence((-6, 6), (5.9, 6), .05, '#c7a47c', .6)
    fence((-6, -2.6), (-6, 6), .05, '#c7a47c', .6)
    P = [(-5.75, -2.5), (-5.75, 1.7), (-5.75, 5.75), (-.4, 5.75), (5.6, 5.75)]
    for x, y in P:
        box(T((x, y, 1.5)), (0, 0, 0), (.09, .09, 3.0), wood('#8a5b3a', 'z'))
    string_lights([(x, y, 2.95) for x, y in P], 9, .4, 3)
    # 壁の飾り（decor.WALL）を掛ける板塀
    F = T((-A - .06, 3.95, .05)) @ R(90)
    boxes([((-1.2 + (i + .5) * .24, .03, 1.58), (.225, .045, 2.75)) for i in range(10)], wood('#c79a68', 'z', .6), F, .01, .12)
    boxes([((s * 1.22, .06, 1.6), (.12, .12, 3.2)) for s in (-1, 1)] + [((0, .02, z), (2.5, .1, .09)) for z in (.35, 2.95)], wood('#8a5b3a', 'x', .6), F, .012)
    # 豆の袋と木箱、鉢
    for x, y, s in ((4.55, 4.75, .46), (5.2, 4.5, .4)):
        N = T((x, y, .05)) @ R(20)
        ball(N @ T((0, 0, s * .8)), s, mat('#c7ab7f', .95, var=.12, scale=14, bump=.5), 3, (1, .8, 1.05))
        ball(N @ T((0, 0, s * 1.75)), s * .3, mat('#c7ab7f', .95), 2)
    for x, y, s in ((-2.6, 5.3, 1.1), (5.3, .75, 1.0), (.1, 5.35, .9)):
        pot(T((x, y, .05)), s, ['#f49ab0', '#fff', '#ffd95e'])
    tree(T((-1.3, 5.35, .05)), .95, SAKURA)
    bicycle(T((5.35, -3.5, .06)) @ R(90), '#c9543c')


def trim(M, w, n, t):
    """カウンターの前の縁取りと足かけ。M は天板の前の縁の真下。"""
    if n >= 5:
        box(M, (0, -.004, .9), (w, .014, .03), glow(t, 3.5) if n in (8, 11, 12, 13) else gold(), .003)
    if n >= 7:
        box(M, (0, .06, .06), (w - .1, .03, .08), glow(t, 2) if n in (8, 11, 12, 13) else gold(), .004)


def lights(lt):
    """店内の明かり。部屋と設備は別々に描いて重ねるので、同じ明かりをどちらにも当てる。"""
    k = {'day': .62, 'dusk': .5, 'night': .42, 'space': .3}[lt]
    for x, y, e, s in ((1.6, 3.4, 260, 5), (-3.2, .4, 220, 4), (1.2, -2.2, 200, 5)):
        lamp((x, y, WALL + 1.2), '#ffd2a0', e * k, s, 'AREA')
