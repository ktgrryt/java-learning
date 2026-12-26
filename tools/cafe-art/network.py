"""店舗網の絵。小さな星に1軒の店から始まり、店が増えるほど星が大きく、賑やかになる。

絵は店舗数 1, 2, 4, … 2048 の12枚（network-00 〜 network-11）。星の大きさは変えず、
店や木のほうを小さくすることで「星が育った」ように見せる。
"""
import math
import random

from mathutils import noise

import kit
import stage
from kit import *  # noqa: F401,F403

R0 = 3.6
UP = Vector((0, 0, 1))
ROOFS = ('#c9543c', '#2f7f78', '#d9962f', '#7a5aa0', '#3f6fa8')
VIEW = Vector((math.cos(math.radians(30)) / math.sqrt(2), -math.cos(math.radians(30)) / math.sqrt(2), .5))


def height(d, off):
    p = d * 1.15 + off
    return noise.noise(p) * .75 + noise.noise(p * 2.1) * .35 + noise.noise(p * 4.5) * .14


def stand(d, r):
    """球面の点 d に立つ座標系（z が外向き、-y が見る側）。"""
    z = d.normalized()
    x = VIEW.cross(z)
    x = -(x.normalized() if x.length > .05 else Vector((1, 1, 0)).normalized())
    y = z.cross(x)
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = z * r
    return M


def shoplet(M, s, i, glow, big=False):
    N = M @ S(s)
    c = ROOFS[i % len(ROOFS)]
    box(N, (0, 0, .45), (1.0, .9, 1.0), mat('#f6e9d2', .8), .03)
    for a in (0, 90, -90):
        W = N @ R(a)
        o = .46 if a == 0 else .51
        box(W, (0, -o, .42), (.66, .03, .5), mat('#ffc56a', .4, emit=glow), 0)
        boxes([((q, -o - .015, .42), (.05, .03, .54)) for q in (-.34, 0, .34)], wood('#6b4329', 'z'), W, 0)
        for q in range(5):
            box(W, (-.4 + q * .2, -o - .13, .8), (.2, .3, .05), mat(c if q % 2 == 0 else '#fdf4e0', .8), 0)
    hip(N, 1.0, .9, .92, .6, c, .12, .02, .1)
    cup(N @ T((0, 0, 1.5)), .5 if big else .42, seg=20)


def globe(n, a, level):
    kit.reset(40 + level)
    random.seed(5)
    lt = 'space'
    stage.config(a.samples, a.scale, True, (960, 600))
    stage.camera(17.2, (0, 0, 1.0))
    stage.lights(lt)
    kit.bpy.context.scene.view_settings.exposure = .4
    off = Vector((3.1, .4, 7.7))
    sea = mat('#2f86c4', .12, var=.12, scale=.6, ao=0, coat=.8)
    ball(I, R0, sea, 6)
    spread = .016 * level      # 店が増えるほど陸も広がる
    amp = .5 / (1 + level * .12)
    for col, lift, th in (('#ecd9a4', .035, -.03), ('#79b552', .1, .03)):
        o = ball(I, R0, mat(col, .9, var=.16, scale=1.6, ao=.4), 6)
        for v in o.data.vertices:
            d = v.co.normalized()
            h = height(d, off) - th + spread
            v.co = d * (R0 + (min(h * amp, .16) + (lift if h > 0 else 0) if h > -.05 else -.15))
    # 店を立てる場所: 見えている側の陸地
    focus = (VIEW * .22 + UP * 1.2).normalized()
    s = max(.27, 1.5 / n ** .31)
    want = min(n, 260)
    pts, gap = [], s * 1.35 / R0
    N = 5200
    cand = []
    for i in range(N):
        z = 1 - 2 * (i + .5) / N
        q = i * 2.39996
        r = math.sqrt(1 - z * z)
        d = Vector((r * math.cos(q), r * math.sin(q), z))
        if d.dot(VIEW) > .12 and height(d, off) + spread > .1:
            cand.append(d)
    cand.sort(key=lambda d: -d.dot(focus) + random.random() * (.0 if n < 3 else .75 if n < 200 else 1.8))
    for d in cand:
        if len(pts) >= want:
            break
        if all((d - p).length > gap for p in pts):
            pts.append(d)
    lit = 1.4
    for i, d in enumerate(pts):
        shoplet(stand(d, R0 + .12), s * (1.15 if i == 0 else 1), i, lit, i == 0)
    # 木: 店の間を埋める
    ts = max(.09, .4 * s)
    k = 0
    random.shuffle(cand)
    for d in cand:
        if k >= 26 + 12 * level:
            break
        if d.dot(focus) > -.25 and all((d - p).length > gap * .6 for p in pts):
            M = stand(d, R0 + .1)
            (pine if k % 3 == 0 else tree)(M, ts * random.uniform(.8, 1.1), *(() if k % 3 == 0 else ((GREEN, FRESH, SAKURA, GREEN)[k % 4],)))
            k += 1
    # 雲
    cl = mat('#ffffff', .95, var=0, ao=0, emit=.12)
    for i in range(5):
        d = (VIEW * .5 + Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-.7, .9)))).normalized()
        M = stand(d, R0 + 1.15 + .2 * (i % 2)) @ S(.62 if level < 4 else .45)
        for q, r in ((-.55, .3), (-.15, .45), (.32, .38), (.68, .24)):
            ball(M @ T((q, .1 * math.sin(q * 9), r * .4)), r, cl, 3, (1, .8, .62))
    # 店どうしを結ぶ光の弧
    gold = mat('#ffd98a', .4, emit=2.6)
    want = 0 if n < 4 else 2 + level
    for i, a_ in enumerate(pts):
        if want <= 0:
            break
        far = [b for b in pts[:i] if .55 < (a_ - b).length < 1.15]
        if not far or i % 2:
            continue
        b_ = far[i * 7 % len(far)]
        arc = []
        for t in range(25):
            t /= 24
            arc.append(a_.lerp(b_, t).normalized() * (R0 + .2 + s * .5 + math.sin(math.pi * t) * (a_ - b_).length * .2 * R0))
        tube(arc, .014, gold, res=1)
        want -= 1
    if level >= 7:      # 星を回る軌道と衛星店
        for q in range(min(3, level - 6)):
            M = R(45) @ R((24, -20, 4)[q], 'Y') @ R((10, 14, -16)[q], 'X')
            ring(M, R0 + .95 + q * .22, .014, mat(('#7ae0ff', '#ffb3e6', '#ffd98a', '#a9c4ff', '#9affd8')[q], .4, emit=3.4), 128)
            W = M @ R(200 + q * 63) @ T((R0 + .95 + q * .22, 0, 0))
            p = W.translation
            kit.pod(T(p) @ R(40 * q) @ S(.24), ROOFS[q], 3)
    p = '%s/net-%02d.png' % (a.work, level)
    stage.render(p)
    cols = (('#0d1440', '#2f4f9a', '#7a5ab0') if level < 5 else ('#0b0f34', '#3a3a9a', '#b05a9a') if level < 9 else ('#120c34', '#6a3a9a', '#e0a060'))
    back = stage.space_back(60 + level // 5, cols, 420, 960, 600)
    stage.finish(p, '%s/network-%02d.webp' % (a.out, level), back, False, 84, 'space')
