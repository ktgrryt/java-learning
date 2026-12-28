"""人と宇宙飛行士。店内に座る人・店員・街を歩く人のすべてをここで作る。

体は「輪切りの楕円をつないだ1枚の皮」（loft / limb）で作る。筒を継ぎ足すと関節に段が付き、
まわりの家具や店より安っぽく見えるため。向きは -y が正面。身長はおよそ1.7。
"""
import math
import random

import kit
from kit import I, R, S, T, Matrix, Vector, ball, box, cyl, mat, obj, ring, tube

FRAMES = 12                 # 歩きの1周のコマ数。画面側の WALK_FRAMES と同じ
STEP, STANCE = .66, .6      # 足が地面に着いている間に体が進む距離と、その間の長さ（1周 = 1）
STRIDE = STEP / STANCE      # 1周で進む距離。画面側の STRIDE と同じ（違うと足が滑って見える）


# ---------------------------------------------------------------- 基本形

def _skin(rings, m, M, caps=True):
    """同じ頂点数の輪をつないだ皮。両端は平らに閉じる（丸い端は、すぼまる輪で作る）。"""
    n = len(rings[0])
    v = [p for q in rings for p in q]
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(rings) - 1) for i in range(n)]
    if caps:
        f += [tuple(reversed(range(n))), tuple(range(len(v) - n, len(v)))]
    return obj(v, f, m, M, smooth=True)


def _spline(keys, n):
    """数の並び（タプル）の間を滑らかにつなぐ（Catmull-Rom）。"""
    out = []
    for i in range(len(keys) - 1):
        a, b, c, d = keys[max(0, i - 1)], keys[i], keys[i + 1], keys[min(len(keys) - 1, i + 2)]
        for k in range(n):
            t = k / n
            out.append(tuple(.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3) for p, q, r, s in zip(a, b, c, d)))
    return out + [tuple(keys[-1])]


def loft(M, keys, m, seg=28, wave=None, caps=True):
    """縦に積む楕円。keys = [(z, 幅, 奥行き[, 前後のずれ])] を下から上へ。wave(角度, 進み) で縁を波打たせる。"""
    keys = [(*k, 0) if len(k) == 3 else k for k in keys]
    rs = _spline(keys, 5)
    out = []
    for j, (z, a, b, y) in enumerate(rs):
        q = []
        for i in range(seg):
            t = 2 * math.pi * i / seg
            c, s = math.cos(t), math.sin(t)
            e = 1 / (abs(c) ** 2.5 + abs(s) ** 2.5) ** .4        # 楕円より少し角ばらせると、服の厚みに見える
            w = wave(t, j / (len(rs) - 1)) if wave else 1
            q.append((a * c * e * w, y + b * s * e * w, z))
        out.append(q)
    return _skin(out, m, M, caps)


def limb(M, pts, rad, m, seg=16, n=6):
    """曲がる手足。pts は関節、rad はそこでの太さ。1枚の皮なので、曲げても継ぎ目が出ない。"""
    P = _spline([(*p, r) for p, r in zip(pts, rad)], n)
    C = [Vector(p[:3]) for p in P]
    r = [p[3] for p in P]
    d0, d1 = (C[1] - C[0]).normalized(), (C[-1] - C[-2]).normalized()
    # 両端を丸くすぼめる
    C = [C[0] - d0 * r[0] * k for k in (.95, .7, .35)] + C + [C[-1] + d1 * r[-1] * k for k in (.35, .7, .95)]
    r = [r[0] * k for k in (.3, .72, .94)] + r + [r[-1] * k for k in (.94, .72, .3)]
    up = Vector((1, 0, 0))
    out = []
    for i, c in enumerate(C):
        d = (C[min(i + 1, len(C) - 1)] - C[max(i - 1, 0)]).normalized()
        u = (up - d * up.dot(d)).normalized()
        w = d.cross(u)
        out.append([tuple(c + (u * math.cos(t) + w * math.sin(t)) * r[i]) for t in (2 * math.pi * k / seg for k in range(seg))])
    return _skin(out, m, M)


def _shade(col, k):
    """服の折り返しや裾に使う、少し濃い（薄い）同じ色。"""
    c = [int(col.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    return '#' + ''.join('%02x' % max(0, min(255, round(v * k))) for v in c)


# ---------------------------------------------------------------- 歩き方

def _foot(q):
    """1周の中の位置 q → 足首の (前後, 高さ) とつま先の傾き。着いている間は地面と同じ速さで後ろへ流れる。"""
    q %= 1
    if q < STANCE:
        u = q / STANCE
        up = max(0, (u - .62) / .38)
        return -STEP / 2 + STEP * u, .085 + .075 * up * up, 16 * max(0, 1 - u / .22) - 38 * up * up
    w = (q - STANCE) / (1 - STANCE)
    e = w * w * (3 - 2 * w)
    return STEP / 2 - STEP * e, .16 * (1 - w) + .1 * w + .055 * math.sin(math.pi * w), -38 * (1 - w) ** 1.5 + 16 * w ** 2


def _knee(hip, foot, a, b):
    """腿の長さ a、すねの長さ b のとき、前（-y）へ曲がるひざの位置。足が届かなければまっすぐ伸ばす。"""
    d = foot - hip
    n = min(d.length, (a + b) * .999)
    d.normalize()
    k = (a * a - b * b + n * n) / (2 * n)
    front = Vector((0, -1, 0))
    side = (front - d * front.dot(d)).normalized()
    return hip + d * k + side * math.sqrt(max(0, a * a - k * k)), hip + d * n


def _legs(N, phase, sit, w=.082, hip=.755, a=.345, b=.335):
    """両足ぶんの (股, ひざ, 足首, つま先の傾き, 左右)。"""
    for side in (-1, 1):
        h = Vector((side * w, 0, hip))
        if sit:                     # sit が 1 より小さいときは、腰を下ろす途中（立ち姿との間）
            f = Vector((side * w * 1.25, .012 * side, .085))
            up = (h, *_knee(h, f, a, b))
            on = (h, Vector((side * w * 1.15, -.36, hip + .012)), Vector((side * w * 1.1, -.4, hip - .325)))
            yield *(p.lerp(q, sit) for p, q in zip(up, on)), 0, side
        elif phase is None:         # 立ち姿は、足を少し開いて片ひざをゆるめる
            f = Vector((side * w * 1.25, .012 * side, .085))
            yield h, *_knee(h, f, a, b), 0, side
        else:
            y, z, tilt = _foot(phase + (0 if side > 0 else .5))
            yield h, *_knee(h, Vector((side * w * .85, y, z)), a, b), tilt, side


def _swing(phase, side):
    """腕の振り。同じ側の足と逆に動く（-1..1、正で前）。"""
    return 0 if phase is None else math.cos(2 * math.pi * (phase + (0 if side < 0 else .5)))


# ---------------------------------------------------------------- 髪と顔

def _hair(H, style, m):
    """頭を包む髪。向き（正面 0）ごとに毛先の高さを決めて、1枚の厚い皮にする。"""
    Rr = .2
    side, back = dict(short=(-.055, -.105), bob=(-.17, -.18), long=(-.2, -.37), pony=(-.05, -.1), bun=(-.05, -.09)).get(style, (-.055, -.105))
    nt, nz = 72, 22

    def end(t):
        q = abs(t) / math.pi                                   # 0 = 正面、1 = 真後ろ
        fringe = .088 - .05 * math.sin((t + .5) * .9) + .013 * abs(math.sin(t * 4.5 + .6))      # 斜めに流した前髪
        k = max(0, min(1, (q - .3) / .075))
        k = k * k * (3 - 2 * k)
        g = max(0, min(1, (q - .42) / .4))
        low = side + (back - side) * g + .012 * abs(math.sin(t * 6.5))
        return fringe * (1 - k) + low * k

    v, f = [], []
    for i in range(nt):
        t = 2 * math.pi * i / nt - math.pi
        e = end(t)
        for j in range(nz + 1):
            u = j / nz
            a = u * math.pi / 2 if e < 0 else u * math.acos(max(-1, min(1, e / Rr)))
            z = Rr * math.cos(a)
            r = Rr * math.sin(a)
            if e < 0:       # 頭の丸みから、毛先へまっすぐ垂らす
                arc = Rr * math.pi / 2
                s = u * (arc - e)
                if s <= arc:
                    z, r = Rr * math.cos(s / Rr), Rr * math.sin(s / Rr)
                else:
                    w = (s - arc) / max(.02, -e)
                    z, r = -(s - arc), Rr * (1 - (.13 if style in ('bob', 'long') else .2) * w * w)
            r *= 1 + .034 * math.sin(t * 9 + 1.3 * math.sin(t * 2)) * min(1, u * 1.6)      # 毛束のうねり
            v.append((r * math.sin(t) * .985, -r * math.cos(t) * (.99 if abs(t) < 1.4 else 1.04), z * 1.04 + .012))
    for i in range(nt):
        for j in range(nz):
            a, b = i * (nz + 1) + j, (i + 1) % nt * (nz + 1) + j
            f.append((a, a + 1, b + 1, b))
    o = obj(v, f, m, H, smooth=True)
    s = o.modifiers.new('s', 'SOLIDIFY')
    s.thickness, s.offset = .022, -1
    if style == 'pony':
        ball(H @ T((0, .195, .07)), .045, m, 2)
        limb(H, [(0, .2, .07), (.0, .29, .03), (.01, .3, -.1), (.02, .27, -.22)], [.04, .062, .056, .022], m, 12)
    if style == 'bun':
        ball(H @ T((0, .08, .225)), .088, m, 3, (1, 1, .88))
        ring(H @ T((0, .07, .17)) @ R(-18, 'X'), .062, .016, mat('#c9543c', .8), 20)


def _face(H, skin, hair):
    sk, dark = mat(skin, .5, var=.015, ao=.3), mat('#2a1b17', .2, var=0, ao=0, coat=.6)
    ball(H, .178, sk, 4, (.98, .95, 1.0))
    ball(H @ T((0, -.05, -.075)), .13, sk, 3, (1.05, .9, .82))         # ほおとあご
    ball(H @ T((0, -.176, -.028)), .021, sk, 2, (1, .9, .85))
    blush, lip, brow = mat(_mix(skin, '#e8705c', .42), .6, var=0, ao=0), mat(_mix(skin, '#8a2f28', .7), .5, var=0, ao=0), mat(_shade(hair, .8), .7, var=0, ao=0)
    for s in (-1, 1):
        ball(H @ T((s * .176, .012, -.02)), .036, sk, 2, (.6, 1, 1.15))
        ball(H @ T((s * .066, -.158, .012)), .0235, dark, 3, (.82, .5, 1.35))
        ball(H @ T((s * .066 + .007, -.1695, .024)), .0062, mat('#ffffff', .3, emit=.9), 1)
        ball(H @ T((s * .105, -.133, -.043)), .031, blush, 2, (1, .5, .68))
        tube([(s * .044, -.17, .077), (s * .068, -.167, .077), (s * .094, -.154, .063)], .0052, brow, H, res=1)
    tube([(-.026, -.172, -.071), (0, -.176, -.079), (.026, -.172, -.071)], .0055, lip, H, res=1)


def _mix(a, b, k):
    p, q = ([int(c.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)] for c in (a, b))
    return '#' + ''.join('%02x' % round(x + (y - x) * k) for x, y in zip(p, q))


def _hat(H, hat, style):
    hm, band = mat(hat, .85, var=.06, scale=9), mat(_shade(hat, .78), .85, var=.06)
    if style == 'beanie':
        rib = lambda t, q: 1 + .018 * math.sin(t * 22)
        loft(H, [(.055, .2, .205, .01), (.13, .195, .2, .012), (.2, .145, .15, .015), (.238, .06, .06, .015), (.245, .01, .01, .015)], hm, 88, rib)
        loft(H, [(.052, .2, .206, .01), (.062, .212, .218, .01), (.105, .212, .218, .01), (.12, .2, .206, .01)], band, 88, rib)
        ball(H @ T((0, .015, .265)), .05, band, 3)
        return
    H = H @ T((0, 0, .012))
    loft(H, [(.062, .204, .21, .01), (.12, .2, .205, .01), (.19, .152, .157, .012), (.233, .06, .06, .012), (.241, .01, .01, .012)], hm, 40)
    loft(H, [(.058, .204, .21, .01), (.063, .209, .215, .01), (.09, .209, .215, .01), (.095, .204, .21, .01)], band, 40)
    ball(H @ T((0, -.185, .082)) @ R(-4, 'X'), .118, band, 3, (1, .8, .1))
    ball(H @ T((0, .012, .243)), .015, band, 2)


# ---------------------------------------------------------------- 人

# 胴の輪郭（下から）。前掛けや上着は、これより少しだけ外側に作る
BODY = [(.70, .13, .104), (.735, .160, .126), (.80, .161, .126), (.92, .151, .115), (1.06, .167, .12), (1.165, .172, .115), (1.225, .135, .098), (1.262, .078, .074), (1.28, .056, .058)]


def _at(z, grow=0):
    """高さ z での胴の (幅, 奥行き)。"""
    for (a, w, d), (b, w2, d2) in zip(BODY, BODY[1:]):
        if a <= z <= b:
            t = (z - a) / (b - a)
            return w + (w2 - w) * t + grow, d + (d2 - d) * t + grow
    return BODY[0][1] + grow, BODY[0][2] + grow


def _panel(N, rows, m, t=.012):
    """胴の前側に沿う布。rows = [(z, 広がる角度, 体からの浮き)]。"""
    v, f, n = [], [], 18
    for z, a, g in rows:
        w, d = _at(max(.735, z), g)
        for i in range(n + 1):
            q = math.radians(-90 + a * (2 * i / n - 1))
            c, s = math.cos(q), math.sin(q)
            e = 1 / (abs(c) ** 2.5 + abs(s) ** 2.5) ** .4
            v.append((w * c * e, d * s * e, z))
    for j in range(len(rows) - 1):
        for i in range(n):
            a = j * (n + 1) + i
            f.append((a, a + 1, a + n + 2, a + n + 1))
    o = obj(v, f, m, N, smooth=True)
    s = o.modifiers.new('s', 'SOLIDIFY')
    s.thickness, s.offset = t, 1
    return o


def _torso(N, top, shirt, inner):
    m, d = mat(shirt, .82, var=.06, scale=9), mat(_shade(shirt, .8), .85, var=.06, scale=9)
    loft(N, BODY, m, 32)
    band = lambda z0, z1, g, c: loft(N, [(z0, *_at(z0, g * .3)), (z0 + .008, *_at(z0, g)), (z1 - .008, *_at(z1, g)), (z1, *_at(z1, g * .3))], c, 32)
    if top in ('knit', 'hoodie', 'stripe'):
        band(.735, .785, .009, d)
    if top == 'stripe':
        w = mat('#fbf3e2', .85, var=.04)
        for z in (.83, .915, 1.0, 1.085):
            band(z, z + .04, .004, w)
    if top in ('knit', 'stripe'):
        ring(N @ T((0, -.004, 1.262)) @ R(8, 'X'), .068, .019, d, 24)
    if top == 'hoodie':
        limb(N, [(-.1, -.055, 1.235), (-.115, .05, 1.255), (0, .115, 1.225), (.115, .05, 1.255), (.1, -.055, 1.235)], [.034, .045, .066, .045, .034], d, 12)
        _panel(N, [(.80, 42, .003), (.815, 46, .012), (.89, 36, .012), (.905, 32, .003)], d)
        for s in (-1, 1):
            tube([(s * .035, -.108, 1.21), (s * .038, -.128, 1.14), (s * .036, -.133, 1.08)], .0065, mat('#fbf3e2', .7), N, res=1)
    if top in ('jacket', 'shirt'):
        c = mat(inner if top == 'jacket' else _shade(shirt, 1.06), .8, var=.04)
        if top == 'jacket':
            _panel(N, [(.725, 17, .004), (.95, 17, .004), (1.15, 24, .004), (1.235, 34, .004)], c, .004)
            for s in (-1, 1):       # 前立て
                pts = [(s * math.sin(math.radians(a)) * _at(z, .01)[0], -_at(z, .01)[1] * 1.03 * math.cos(math.radians(a * .55)), z) for z, a in ((.735, 20), (.95, 21), (1.15, 30), (1.225, 44))]
                tube(pts, .013, d, N, res=2)
            band(.728, .755, .008, d)
        else:
            for i in range(4):
                ball(N @ T((0, -_at(.8 + i * .1)[1] * 1.04, .82 + i * .1)), .009, mat('#fbf3e2', .4), 1)
        for s in (-1, 1):           # 襟
            limb(N, [(s * .012, -.102, 1.215), (s * .062, -.085, 1.262), (s * .078, .01, 1.285), (s * .03, .075, 1.29)], [.016, .027, .027, .022], d if top == 'jacket' else c, 10, 4)


def _apron(N, col):
    a, d = mat(col, .8, var=.05), mat(_shade(col, .78), .8, var=.05)
    _panel(N, [(.5, 74, .036), (.62, 78, .026), (.76, 84, .012), (.9, 86, .01), (.96, 64, .01), (1.12, 48, .01)], a, .013)
    _panel(N, [(.885, 100, .016), (.92, 100, .016)], d, .009)
    _panel(N, [(.68, 34, .032), (.8, 32, .026)], d, .008)
    for s in (-1, 1):
        w, dp = _at(1.12, .014)
        tube([(s * w * .7, -dp * .84, 1.11), (s * .088, -.088, 1.222), (s * .066, .0, 1.287), (0, .068, 1.29)], .012, d, N, res=2)
        limb(N, [(0, .135, .905), (s * .05, .16, .93), (s * .075, .155, .89), (s * .015, .14, .895)], [.012, .018, .018, .01], d, 8, 3)
        tube([(0, .135, .9), (s * .03, .15, .82), (s * .045, .148, .75)], .011, d, N, res=1)
    ring(N @ T((0, .002, .902)) @ Matrix.Diagonal((1.0, .76, 1, 1)), .163, .013, d, 32)


DRAWN = []      # 描いた人 (置いた所, 大きさ, 腰の下ろし具合, 店の人か, 服の色, 髪型)。render.folk() が読む


def person(M, shirt='#d9694f', pants='#46506b', hair='#3a2720', skin='#eebc92', shoes='#4a3426', phase=None,
           style='short', apron=None, bag=None, hat=None, skirt=None, scarf=None, sit=False, cupheld=False, s=1.0, top=None, inner='#fbf3e2', cap='cap'):
    """phase（0〜1）を渡すと歩く姿勢になる。top は上着の仕立て: knit / hoodie / jacket / shirt / stripe。
    sit は腰の下ろし具合（0〜1）。"""
    DRAWN.append((M.copy(), s, sit, bool(apron), shirt, style))
    keep = random.getstate()        # 人を描いても、店の中の乱数の並び（棚の品など）を変えない
    skin = {'#eebc92': '#e9ac7c', '#f3c9a4': '#f0ba90', '#c98d62': '#bd7c4f', '#a86f48': '#96603c'}.get(skin, skin)      # 日なたで白く飛ばない濃さ
    hair = {'#b06a34': '#80431f', '#a5672f': '#774222', '#6b3f22': '#5a321c'}.get(hair, hair)      # 茶色の髪も、日なたで橙に見えない濃さ
    top = top or ('shirt' if apron else 'knit')
    walk = phase is not None and not sit
    N = M @ S(s)
    B = N
    if walk:                        # 体は、足が交わるときに高く、開いたときに低い
        B = N @ T((0, 0, -.012 - .016 * math.cos(4 * math.pi * (phase - .03)))) @ R(2.5 * math.sin(2 * math.pi * phase)) @ R(2.5, 'X')
    pm, sm, cuff = mat(pants, .85, var=.07, scale=9), mat(shirt, .82, var=.06, scale=9), mat(_shade(shirt, .8), .85, var=.06, scale=9)
    sk, so, sole = mat(skin, .5, var=.015, ao=.3), mat(shoes, .5, var=.04, coat=.2), mat('#f3eadb', .6, var=.02)
    hem = mat(_shade(pants, .82), .85, var=.06)

    dz = 0 if not walk else -.012 - .016 * math.cos(4 * math.pi * (phase - .03))
    for h, k, f, tilt, side in _legs(N, phase if walk else None, sit, hip=.755 if not walk else .752 + dz):
        limb(N, [h - Vector((0, 0, .015)), h.lerp(k, .5), k, k.lerp(f, .5), f + (h - f).normalized() * .02], [.078, .083, .068, .062, .058], pm)
        d = (k - f).normalized()
        limb(N, [f + d * .015, f + d * .05], [.0635, .0625], hem, 16, 2)
        F = N @ T(f) @ R(-tilt, 'X') @ R(side * 7)
        limb(F, [(0, .035, -.028), (0, -.03, -.022), (0, -.1, -.04)], [.05, .056, .046], so, 14, 4)
        cyl(F @ T((0, -.034, -.069)) @ Matrix.Diagonal((.5, 1.0, 1, 1)), .117, -.012, .012, sole, 28)

    if skirt and sit:               # 座ると、スカートはひざまでをくるむ
        k = mat(skirt, .85, var=.06)
        ends = [(h, h.lerp(q, .97)) for h, q, *_ in _legs(N, None, sit)]
        for p, q in ends:
            limb(N, [p + Vector((0, .03, .01)), p.lerp(q, .5), q], [.108, .106, .098], k, 20)
        (a, b), (c, d) = ends
        limb(N, [a.lerp(c, .5), b.lerp(d, .5)], [.1, .085], k, 20)
    elif skirt:
        k = mat(skirt, .85, var=.06)
        pleat = lambda t, q: 1 + .035 * math.sin(t * 11) * (1 - q)
        sw = .02 * math.sin(4 * math.pi * phase) if walk else 0
        loft(B, [(.47, .24, .285 if walk else .225, sw), (.6, .218, .262 if walk else .2, sw * .6), (.76, .178, .15), (.9, .156, .118), (.915, .15, .112)], k, 66, pleat)
        loft(B, [(.875, .158, .12), (.88, .164, .126), (.915, .163, .125), (.92, .155, .118)], mat(_shade(skirt, .78), .8), 32)
    _torso(B, top, shirt, inner)
    if apron:
        _apron(B, apron)

    for side in (-1, 1):
        q = _swing(phase if walk else None, side)
        A = Vector((side * .158, .0, 1.178))
        if cupheld and side > 0:            # カップを胸の前に
            E, W = Vector((.222, -.02, .955)), Vector((.165, -.215, 1.035))
        elif sit:                           # 手はひざの上か、テーブルのふち
            E, W = Vector((side * .215, -.07 * sit, .95)), Vector((side * (.215 - .075 * sit), -.055 - .2 * sit, .725 + .16 * sit))
        else:
            a, b = math.radians(25 * q), math.radians(25 * q + (16 + 16 * max(0, q) if walk else 13))
            E = A + Vector((side * .056, -math.sin(a) * .245, -math.cos(a) * .245))
            W = E + Vector((side * .008, -math.sin(b) * .225, -math.cos(b) * .225))
        limb(B, [A, A.lerp(E, .5) + Vector((side * .008, 0, 0)), E, E.lerp(W, .55), W], [.066, .062, .053, .048, .045], sm, 14)
        d = (W - E).normalized()
        limb(B, [W - d * .012, W + d * .018], [.0495, .048], cuff, 14, 2)
        ball(B @ T(W + d * .065), .047, sk, 3, (.86, .98, 1.1))
        if cupheld and side > 0:
            C = B @ T(W + d * .06 + Vector((-.012, -.05, -.05)))
            cyl(C, .034, 0, .115, mat('#fbf4e6', .45), 20, .044)
            cyl(C, .0405, .035, .08, mat('#b07a4c', .7), 20, .0425)
            cyl(C, .047, .113, .128, mat('#5b3a28', .4), 20)
        if bag and bag != 'pack' and side < 0:
            G = B @ T(W + d * .075)
            bm = mat(bag, .6, var=.06, coat=.15)
            box(G, (0, 0, -.2), (.085, .235, .19), bm, .03)
            box(G, (0, 0, -.135), (.094, .243, .07), mat(_shade(bag, .8), .6, var=.05), .025)
            ball(G @ T((-.05, 0, -.17)), .014, mat('#e2b04a', .3, .8), 2)
            tube([(0, -.07, -.11), (0, -.055, -.015), (0, 0, .012), (0, .055, -.015), (0, .07, -.11)], .0105, mat(_shade(bag, .62), .6), G, res=2)

    if bag == 'pack':
        c = mat('#c98a3c', .8, var=.07)
        e = mat('#8f5a26', .8, var=.06)
        box(B, (0, .185, 1.03), (.245, .135, .335), c, .055)
        box(B, (0, .255, .955), (.18, .06, .14), e, .025)
        box(B, (0, .2, 1.155), (.25, .15, .1), e, .045)
        for q in (-1, 1):
            tube([(q * .085, .12, 1.17), (q * .098, .03, 1.243), (q * .1, -.075, 1.19), (q * .118, -.112, 1.06), (q * .148, -.02, .92), (q * .1, .12, .91)], .0165, e, B, res=2)

    limb(B, [(0, .0, 1.25), (0, -.004, 1.36)], [.053, .054], sk, 14, 3)
    if scarf:
        k = mat(scarf, .9, var=.08, scale=14)
        ring(B @ T((0, -.004, 1.288)) @ R(6, 'X') @ Matrix.Diagonal((1, .95, 1, 1)), .083, .04, k, 28)
        limb(B, [(.045, -.105, 1.275), (.06, -.142, 1.17), (.058, -.15, 1.06)], [.035, .038, .034], k, 10, 4)
    H = B @ T((0, -.012, 1.5)) @ (R(-2.5, 'X') if walk else R(5 * sit, 'X'))
    _face(H, skin, hair)
    _hair(H, style, mat(hair, .42, var=.16, scale=16, coat=.15))
    if hat:
        _hat(H, hat, cap)
    random.setstate(keep)


# ---------------------------------------------------------------- 宇宙飛行士

def astronaut(M, accent='#e8743b', phase=None, s=1.0, sit=False, cupheld=False):
    keep = random.getstate()
    N = M @ S(s)
    dz = 0 if phase is None else .012 - .018 * math.cos(4 * math.pi * (phase - .03))
    B = N if phase is None else N @ T((0, 0, dz)) @ R(3 * math.sin(2 * math.pi * phase))
    w, g, dk = mat('#efece4', .5, var=.03), mat('#a4adb8', .42, var=.03, coat=.2), mat('#4a5361', .5)
    a = mat(accent, .42, var=.03, coat=.3)
    for h, k, f, tilt, side in _legs(N, phase, sit, .098, .70 + dz, .32, .3):
        limb(N, [h + Vector((0, 0, .02)), h.lerp(k, .5), k, k.lerp(f, .55), f + Vector((0, 0, .03))], [.122, .118, .096, .1, .092], w, 18)
        d = (h - k).normalized()
        limb(N, [k - d * .012, k + d * .012], [.107, .107], g, 18, 2)               # ひざの蛇腹
        limb(N, [k + d * .125 - d * .012, k + d * .125 + d * .012], [.1215, .1215], a, 18, 2)
        F = N @ T(f) @ R(-tilt, 'X') @ R(side * 6)
        limb(F, [(0, .03, -.005), (0, -.03, -.002), (0, -.105, -.028)], [.076, .082, .062], g, 16, 4)
        cyl(F @ T((0, -.032, -.066)) @ Matrix.Diagonal((.58, 1.0, 1, 1)), .148, -.018, .018, dk, 28)
    loft(B, [(.6, .13, .11), (.64, .185, .145), (.74, .2, .155), (.9, .2, .158), (1.06, .212, .165), (1.15, .19, .15), (1.215, .13, .12), (1.23, .1, .1)], w, 36)
    loft(B, [(.735, .2, .156), (.742, .213, .167), (.782, .213, .167), (.79, .2, .156)], a, 36)
    box(B, (0, -.158, .97), (.19, .07, .14), g, .022)                                 # 胸の操作盤
    box(B, (0, -.192, .99), (.14, .012, .05), mat('#1f2c3c', .2), .004)
    for i, c in enumerate(('#e85d4a', '#58c98b', '#f2c14e')):
        ball(B @ T((-.05 + i * .05, -.194, .93)), .015, mat(c, .4, emit=1.2), 2)
    box(B, (0, .215, .97), (.3, .19, .42), g, .06)                                    # 背中の生命維持装置
    box(B, (0, .305, 1.03), (.2, .03, .2), w, .012)
    box(B, (0, .315, .87), (.14, .03, .05), a, .01)
    for q in (-1, 1):
        cyl(B @ T((q * .085, .24, 1.12)), .04, 0, .1, w, 18)
        tube([(q * .1, .2, 1.13), (q * .2, .08, 1.17), (q * .16, -.1, 1.07), (q * .08, -.16, 1.0)], .017, dk, B, res=2)
        t = _swing(phase, q)
        A = Vector((q * .195, 0, 1.115))
        r1, r2 = math.radians(26 * t), math.radians(26 * t + 20)
        E = A + Vector((q * .085, -math.sin(r1) * .225, -math.cos(r1) * .225))
        W = E + Vector((q * .01, -math.sin(r2) * .195, -math.cos(r2) * .195))
        if cupheld and q > 0:       # カップを胸の前に
            E, W = Vector((.29, -.05, .915)), Vector((.2, -.25, .985))
        elif sit:                   # 手はひざの上へ
            E, W = E.lerp(Vector((q * .285, -.06, .9)), sit), W.lerp(Vector((q * .17, -.26, .84)), sit)
        limb(B, [A, A.lerp(E, .5) + Vector((q * .01, 0, 0)), E, E.lerp(W, .5), W], [.092, .092, .074, .078, .068], w, 16)
        d = (W - E).normalized()
        limb(B, [E - d * .01, E + d * .01], [.084, .084], g, 16, 2)
        limb(B, [W - d * .01, W + d * .02], [.077, .077], a, 16, 2)
        ball(B @ T(W + d * .078), .068, dk, 3, (.88, 1, 1.08))
        if cupheld and q > 0:
            C = B @ T(W + d * .08 + Vector((-.02, -.06, -.05)))
            cyl(C, .038, 0, .125, mat('#fbf4e6', .45), 20, .048)
            cyl(C, .0445, .038, .087, mat('#b07a4c', .7), 20, .0465)
            cyl(C, .051, .123, .139, mat('#5b3a28', .4), 20)
        u = (A - E).normalized()
        limb(B, [A - u * .085, A - u * .062], [.0965, .0965], a, 16, 2)
    ring(B @ T((0, 0, 1.222)), .148, .032, a, 40)
    H = B @ T((0, 0, 1.405))
    ball(H, .232, w, 4, (1, 1, .98))
    ball(H @ T((0, -.062, .004)), .19, mat('#d9a441', .25, .6, var=0, ao=0, coat=1), 4, (1.03, 1.0, .82))      # 面の縁
    ball(H @ T((0, -.08, .004)), .182, mat('#1c3a66', .05, .35, var=0, ao=0, coat=1), 4, (.98, .97, .77))
    ball(H @ T((-.075, -.232, .066)), .034, mat('#dff1ff', .1, emit=.9), 2, (1.3, .35, .6))                    # 面の照り
    for q in (-1, 1):
        cyl(H @ T((q * .218, .01, 0)) @ R(q * 90, 'Y'), .062, -.01, .034, g, 22)
        cyl(H @ T((q * .218, .01, 0)) @ R(q * 90, 'Y'), .034, .03, .044, a, 18)
    tube([(.14, .06, .17), (.155, .07, .285)], .008, dk, H, res=1)
    ball(H @ T((.156, .071, .295)), .02, mat(accent, .4, emit=1.5), 2)
    random.setstate(keep)
