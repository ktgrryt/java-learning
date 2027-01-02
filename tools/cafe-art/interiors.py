"""ランクごとの間取り。どこに何を置くかと、そのランクだけの見どころ（使うのは rooms.py）。

部屋の広さと入口・注文台の場所は全ランク共通。窓・壁・席の並び・設備の置き場所はここで決める。
SHELL … 壁の高さ・窓・カウンターの仕立て。SPOTS … 客席に置く大きな設備の場所。それ以外の設備は place() が、壁やカウンターに寄せて置く。
床に立つ家具は必ず `with group(x, y):` の中で作る。画面はこの単位で切り出して、設備や人と奥行き順に重ねる。
空けておく所: 入口 → (1.6, -1.6) → (1.6, 1.8) の通り道、飾りを置く decor.RUG・decor.FLOOR のまわり、
左奥の壁の y=3..5（decor.WALL）。
"""
import contextlib
import math
import random

import kit
from furniture import bench_, blend_, chair_, cloth, glow, gold, marble, pendant_, plant_, rug_, table_
from kit import *  # noqa: F401,F403
import people
from people import person

A, Z = 5.65, .16
GROUPS = []             # (手前の基準点 x, y, 物の一覧)。render.fronts() が切り出す
CAST = []               # GROUPS と同じ並びで、その中にいる人が people.DRAWN の何番目から何番目か
LIT = (8, 11, 12, 13)   # 光る縁取りの店

# 客が入れ替わる席。間取りを組むと free() がここへ足す: (家具の基準点, 向き（度）, 基準点から座る所まで, 高さの差, 立ち席か)。
# 向きは45度の倍数（座る人の絵が8方向しかない）。ここへ歩く道は walkways.py が引き、道の無い椅子は空席のままになる
FREE = []


def free(x, y, turn, far, up=0, stand=False):
    assert turn % 45 == 0, '客が入れ替わる席の向きは45度ずつ'
    FREE.append(((x, y), turn % 360, far, up, stand))


@contextlib.contextmanager
def group(x, y):
    """床に立つ家具のひとまとまり。(x, y) は奥行きの基準点。"""
    old, k = set(kit.bpy.context.scene.objects), len(people.DRAWN)
    yield T((x, y, Z))
    GROUPS.append((x, y, [o for o in kit.bpy.context.scene.objects if o not in old]))
    CAST.append((k, len(people.DRAWN)))


# 壁の高さ, 壁の種類, 左奥の窓 (形, [(y, 下端, 幅, 高さ)…]), カウンターの左端, 壁側の仕立て
SHELL = {
    2: (3.05, 'board', 'sash', [(-3.3, 1.05, 1.5, 1.45), (.1, 1.05, 1.5, 1.45)], .3, 'plain'),
    3: (3.4, 'plaster', 'curtain', [(-3.9, 1.0, 1.7, 1.8), (-.9, 1.0, 1.7, 1.8)], -1.1, 'shelves'),
    4: (3.5, 'plaster', 'shop', [(-3.3, .95, 4.1, 2.0), (.6, .95, 1.9, 2.0)], -3.0, 'shelves'),
    5: (3.8, 'brick', 'grid', [(-3.7, .7, 2.6, 2.7), (-.3, .7, 2.6, 2.7)], -3.0, 'pipes'),
    6: (3.5, 'plaster', 'shop', [(-4.4, 1.35, 1.95, 1.4), (-2.1, 1.35, 1.95, 1.4), (.2, 1.35, 1.95, 1.4)], -3.0, 'mirror'),
    7: (4.0, 'plaster', 'arch', [(-4.1, .6, 1.5, 2.9), (-1.75, .6, 1.5, 2.9), (.6, .6, 1.5, 2.9)], -3.0, 'mirror'),
    8: (3.8, 'panel', 'glass', [(-1.7, .3, 7.0, 3.1)], -3.0, 'screens'),
    9: (4.3, 'plaster', 'drape', [(-4.2, .5, 1.3, 2.5), (-2.0, .5, 1.3, 2.5), (.2, .5, 1.3, 2.5)], -3.0, 'mirror'),
    10: (3.6, 'timber', 'shoji', [(-3.9, .5, 2.2, 2.3), (-1.4, .5, 2.2, 2.3), (1.0, .5, 1.9, 2.3)], -3.0, 'drawers'),
    11: (3.9, 'panel', 'slit', [(-4.9 + i * .95, .5, .34, 2.8) for i in range(8)], -3.0, 'screens'),
    12: (4.0, 'panel', 'port', [(-4.0, 1.15, 1.9, 1.9), (-1.4, 1.15, 1.9, 1.9), (1.2, 1.15, 1.9, 1.9)], -3.0, 'screens'),
    13: (4.0, 'plaster', 'arch', [(-3.6, .55, 2.5, 2.8), (-.3, .55, 2.5, 2.8)], -3.0, 'tanks'),
    14: (4.3, 'plaster', 'port', [(-2.0, .65, 3.0, 3.0)], -3.0, 'mirror'),
    15: (4.6, 'plaster', 'port', [(-1.7, 1.9, 2.0, 2.0)], -3.0, 'books'),
    16: (4.7, 'marble', 'stained', [(-4.1, .55, 1.6, 3.4), (-1.7, .55, 1.6, 3.4), (.7, .55, 1.6, 3.4)], -3.0, 'mirror'),
    17: (4.0, 'board', 'arch', [(-3.6, .6, 2.5, 2.7), (-.3, .6, 2.5, 2.7)], -3.0, 'shelves'),
}

# 客席に置く設備の中心。sales・tips は大きな記念品やソファだけで、小さな物は place() がカウンターまわりへ寄せる
SPOTS = {
    # 屋台は荷車と席の間に並べる（stall.py）。敷物とフロアの飾り、入口のマットも、ここだけは場所が違う
    1: dict(review=(-4.9, 3.4), tips=(-3.05, 2.2), sales=(-.65, -2.15), cups=(1.95, 2.3), chapter=(3.65, 2.3), auto=(5.0, 2.3),
            rug=(-1.95, .15), floor=(-4.2, .9), mat=(.1, .1)),
    2: dict(),
    3: dict(),
    4: dict(),
    5: dict(tips=(-3.95, .3), sales=(-1.3, -4.1)),
    6: dict(tips=(-2.3, -.35), sales=(-1.65, -4.0)),
    7: dict(tips=(-3.95, .3), sales=(-1.35, -4.1)),
    8: dict(tips=(-3.6, .5), sales=(-1.4, -4.1)),
    9: dict(tips=(-4.0, .1), sales=(-1.6, -4.1)),
    10: dict(tips=(-2.1, -.35), sales=(-1.65, -4.0)),
    11: dict(tips=(-3.95, .4), sales=(-1.1, -4.1)),
    12: dict(tips=(-2.5, -.4), sales=(-1.5, -4.1)),
    13: dict(tips=(-3.9, .4), sales=(-1.35, -4.1)),
    14: dict(tips=(-4.0, .3), sales=(-1.9, -4.13)),
    15: dict(tips=(-2.42, -.6), sales=(-1.5, -4.13)),
    16: dict(tips=(-3.9, .3), sales=(-2.0, -4.13)),
    17: dict(tips=(-3.9, .4), sales=(-1.35, -4.1)),
}
for _n in range(2, 18):
    SPOTS[_n]['floor'] = (-2.45, 2.35)      # 幅の広い抽出の設備と、グランドピアノの間を空ける


def lift(n):
    """壁の飾りを、絵のシートの高さからどれだけ上へ掛けるか。天井の高い店では、設備の頭より上に出す。"""
    return 0 if n == 1 else round(min(.6, max(0, SHELL[n][0] - 3.4)), 2)


def place(n, track, tier, w, d):
    """設備を置く中心。w, d は品の幅（x）と奥行き（y）。実際のカフェで置く所に、すき間なく寄せる。

    抽出 … 注文台のすぐ左。クイズ接客の小物台 … 注文台のすぐ右。自動営業 … その右どなり。
    看板・グラインダー・エスプレッソマシン・案内板・POSレジ … 注文へ向かう通路の右わき。
    章の設備（スタンプ台・焼き菓子ケースなど）… 入って右の壁ぎわ。入口から来る人に正面を向ける。
    復習 … 左奥の壁に背をつけ、窓と壁の飾り（decor.WALL）の間に立てる。飾りの真下に置くと、背の高い品が飾りを隠す。
    大きな記念品・ソファなど … 客席（SPOTS）。
    """
    at = SPOTS[n].get(track)
    if n == 1:                  # 屋台は、荷車の左右に一列に並べる
        return at
    if track == 'cups':
        return 1.03 - w / 2, 2.9
    if track == 'auto':
        # 手前の壁に寄りすぎると、壁の上に載って見える。幅の広い機械は注文台の内側に置く
        return min(4.03 + w / 2, 5.25 - w / 2), 2.9 if w < 1.25 else 3.4 + d / 2
    if track == 'chapter':
        return 4.95 - w / 2, (.1 if d < 1.6 else .2) - d / 2
    if track == 'review':
        back = -5.25 if n == 15 else -4.95 if d > 2.3 else -5.5     # 作りつけの本棚と、柱の間に入らない品
        # 壁ぎわに鉢やストーブのある店は、そのすぐ先から。幅の広い品は、フロアの飾りの陰に入る手前で止める
        return back + w / 2, min((2.35 if n in (3, 14, 17) else 1.65) + d / 2, 4.5 - d / 2)
    if track == 'tips':
        return (3.49, 2.9) if tier <= 4 else at
    if tier in (2, 3, 4, 6, 9):
        return 3.55, 1.1
    return at


# ------------------------------------------------------------------ 部品

def metal(t, n, e=3):
    """縁取り。光る店は光、ほかは金。"""
    return glow(t, e) if n in LIT else gold()


def slabtop(n, t):
    return (wood(('#a5764a', '#a5683c', '#8a4f2e', '#a5683c')[n - 2], 'x', .4) if n < 6 else marble() if n in (6, 7, 9, 16) else
            mat('#232c33', .08, coat=1, var=.02) if n == 8 else mat('#a8281e', .15, coat=.9, var=.03) if n == 10 else
            mat('#3d2f66', .1, coat=1, var=.05) if n == 11 else mat('#f4f6f8', .2, coat=.6, var=.02) if n == 12 else
            marble('#fbe6d4') if n == 13 else wood('#c08a58', 'x', .35) if n == 17 else mat('#2c2768', .12, coat=1, var=.06) if n == 14 else wood('#5a3524', 'x', .22))


def frameof(n, t):
    return (wood('#6b3f26', 'z') if n < 5 or n == 17 else mat('#2b2a2e', .4, .6) if n in (5, 8) else gold() if n in (6, 7, 9, 14, 16) else
            mat('#241a1a', .2, coat=.8, var=.03) if n == 10 else mat('#c9ccce', .24, .9) if n in (11, 12) else
            mat('#c57f4e', .24, .7) if n == 13 else wood('#4a2c1e', 'z', .3))


LOOKS = (('#d9694f', '#5a3a28', 'bun'), ('#e4b04c', '#3a2720', 'short'), ('#8a6db0', '#a5672f', 'bob'), ('#5f9a72', '#201a1c', 'short'),
         ('#4f86a8', '#6b3f22', 'pony'), ('#f3e9d8', '#8d8a88', 'short'), ('#e88f9a', '#2a1c16', 'long'), ('#46727a', '#b06a34', 'bob'))


def look(i):
    c, h, s = LOOKS[i % len(LOOKS)]
    skin = ('#eebc92', '#f3c9a4', '#c98d62', '#eebc92', '#a86f48')[i % 5]
    return dict(shirt=c, hair=h, style=s, skin=skin, top=('knit', 'hoodie', 'jacket', 'stripe', 'knit', 'shirt', 'knit', 'hoodie')[i % 8])


def sit(M, i, up=0, **k):
    """座る人。M は座面のある椅子の原点。up は座面の高さの差。"""
    person(M @ T((0, -.02, -.22 + up)), sit=True, **{**look(i), **k})


def stand_(M, i, **k):
    person(M, **{**look(i), **k})


def tableset(x, y, n, t, seats, people=(), a=0):
    """丸テーブルと椅子。seats は椅子の向き（度）、people は動かない客 [(何番目の椅子, 見た目)]。ほかの椅子は客が入れ替わる。"""
    for i, q in enumerate(seats):
        if i not in [p[0] for p in people]:
            free(x, y, q, .72)
    with group(x, y) as P:
        table_(P @ R(a), n, t)
        for q in seats:
            chair_(P @ R(q) @ T((0, .76, 0)), n, t)
        for i, c in people:
            sit(P @ R(seats[i]) @ T((0, .74, 0)), c)


def nook(y, n, t, a, b=None):
    """窓ぎわの二人席。壁側は長いす、手前は椅子。a, b は座る人（None は空席）。

    手前の椅子は x = -3.74。背中合わせに置く席は、椅子の後ろを人が通れるよう、椅子の中心を 1.4 以上離す。"""
    with group(-4.5, y) as P:
        bench_(P @ T((-.76, 0, 0)) @ R(90), n, t, 1.25)
        table_(P, n, t)
        chair_(P @ R(-90) @ T((0, .76, 0)), n, t)
        if a is not None:
            sit(P @ T((-.74, 0, 0)) @ R(90), a)
        if b is not None:
            sit(P @ R(-90) @ T((0, .74, 0)), b)


def doorside(n, t, left=(), right=()):
    """入口の両わきの席。人の通り道（入口から斜め奥）は空け、手前の壁（内側の面は A - .2）に椅子が刺さらない所に置く。"""
    tableset(.45, -4.55, n, t, (90, 270), left)
    tableset(2.42, -4.33, n, t, (0, 180), ((1, 7),))
    tableset(4.44, -2.6, n, t, (45, 225), right)
    if not any(i == 1 for i, _ in right):
        FREE.pop()          # 門柱の陰の椅子。横に立つ所が無い


def toptable(M, w, d, n, t, h=.76):
    """四角い机。"""
    fr, m = frameof(n, t), slabtop(n, t)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(M, (sx * (w / 2 - .1), sy * (d / 2 - .1), (h - .05) / 2), (.06, .06, h - .05), fr, .01)
    box(M, (0, 0, h - .1), (w - .14, d - .14, .07), fr, .01)
    box(M, (0, 0, h - .025), (w, d, .055), m, .02)
    if n >= 6:
        boxes([((0, s * d / 2, h - .025), (w, .014, .026)) for s in (-1, 1)] + [((s * w / 2, 0, h - .025), (.014, d, .026)) for s in (-1, 1)], metal(t, n), M, .003)


def cups(M, pts, n, h=.76):
    for i, (x, y) in enumerate(pts):
        cup(M @ T((x, y, h)) @ R(i * 70), .15, '#e2b04a' if n >= 14 else '#fff', metal=1 if n >= 14 else 0, seg=18)


def laptop(M, col='#8fe0ff'):
    k = mat('#c9ccd2', .3, .6)
    box(M, (0, 0, .012), (.34, .24, .02), k, .006)
    B = M @ T((0, .12, .02)) @ R(-16, 'X')
    box(B, (0, 0, .11), (.34, .014, .22), k, .006)
    box(B, (0, -.01, .11), (.31, .004, .19), mat(col, .4, emit=1.2), 0)


def barstool(M, n, t, h=.68):
    fr = frameof(n, t) if n >= 5 else wood('#8a5b3a', 'z')
    if n < 5:
        for a in range(4):
            tube([(.08, 0, h - .03), (.17, 0, 0)], .018, fr, M @ R(a * 90 + 45), res=1)
        ring(M @ T((0, 0, .24)), .145, .012, fr, 20)
    else:
        cyl(M, .19, 0, .025, fr, 26)
        cyl(M, .025, 0, h - .04, fr, 12)
        ring(M @ T((0, 0, .24)), .14, .012, metal(t, n), 26)
    cyl(M, .19, h - .06, h + .02, cloth(t['seat']) if n >= 3 else wood('#b98552', 'x', .4), 26)


def highbar(M, w, n, t, stools, people=(), pc=False):
    """壁ぎわの立ち飲み台と背の高い椅子。奥（+y）が窓側。"""
    h = 1.0
    fr = frameof(n, t)
    boxes([((s * (w / 2 - .08), .05, h / 2), (.07, .4, h)) for s in (-1, 0, 1)], fr, M, .012)
    box(M, (0, 0, h), (w, .52, .06), slabtop(n, t), .02)
    if n >= 6:
        box(M, (0, -.262, h), (w, .014, .03), metal(t, n), .003)
    for i in range(stools):
        x = -w / 2 + (i + .5) * w / stools
        barstool(M @ T((x, -.55, 0)), n, t)
        if pc:
            laptop(M @ T((x, .02, h + .03)), ('#8fe0ff', '#9affd0', '#ffd9a0')[i % 3])
        else:
            cups(M, [(x + .1, -.04)], n, h + .03)
    for i, c in people:
        sit(M @ T((-w / 2 + (i + .5) * w / stools, -.55, 0)) @ R(180), c, .22)


def booth(M, n, t, people=()):
    """向かい合わせのボックス席。奥（+y）が壁側。"""
    for s in (-1, 1):
        B = M @ T((s * .92, 0, 0)) @ R(-90 * s)
        sc = cloth(t['seat'])
        box(B, (0, -.02, .2), (1.35, .5, .36), frameof(n, t) if n < 9 else wood(t['trim'], 'x'), .02)
        box(B, (0, -.03, .44), (1.33, .5, .15), sc, .05)
        box(B, (0, .2, .82), (1.35, .14, .78), sc, .05)
        boxes([((-.44 + i * .22, .115, .86), (.018, .02, .56)) for i in range(5)], cloth(blend_(t['seat'], '#000000', .25)), B, .004)
        box(B, (0, .2, 1.22), (1.38, .17, .05), metal(t, n), .012)
    N = M @ T((0, -.02, 0))
    cyl(N, .06, 0, .7, frameof(n, t), 14)
    cyl(N, .24, 0, .03, frameof(n, t), 26)
    box(N, (0, 0, .735), (.78, 1.2, .05), slabtop(n, t), .03)
    ring_ = [((s * .39, 0, .735), (.014, 1.2, .03)) for s in (-1, 1)] + [((0, s * .6, .735), (.78, .014, .03)) for s in (-1, 1)]
    boxes(ring_, metal(t, n), N, .003)
    cups(N, [(-.2, -.3), (.2, .1)], n)
    for s, y, c in people:
        sit(M @ T((s * .8, y, 0)) @ R(-90 * s), c)


def communal(M, w, n, t, people=(), pc=False):
    """相席の大きな机。両側に腰掛けが並ぶ。people は (側 -1/1, x, 見た目)。"""
    toptable(M, w, .95, n, t)
    k = max(2, round(w / .72))
    for s in (-1, 1):
        for i in range(k):
            chair_(M @ T((-w / 2 + (i + .5) * w / k, s * .72, 0)) @ R(0 if s > 0 else 180), n, t)
    for s, i, c in people:
        x = -w / 2 + (i + .5) * w / k
        sit(M @ T((x, s * .7, 0)) @ R(0 if s > 0 else 180), c)
        if pc:
            laptop(M @ T((x, s * .22, .76)) @ R(0 if s < 0 else 180))
        else:
            cups(M, [(x + .1, s * .25)], n)


def sofa(M, w, n, t, arms=True):
    sc = cloth(t['seat'])
    k = max(1, round(w / .75))
    box(M, (0, 0, .17), (w, .8, .2), frameof(n, t) if n < 9 else gold(), .03)
    for i in range(k):
        x = -w / 2 + (i + .5) * w / k
        box(M, (x, -.06, .36), (w / k - .02, .7, .2), sc, .07)
        box(M, (x, .3, .68), (w / k - .02, .22, .52), sc, .08)
    if arms:
        for s in (-1, 1):
            box(M, (s * (w / 2 + .06), 0, .42), (.18, .82, .5), sc, .08)
    for i, x in enumerate((-w * .32, w * .34)):
        box(M @ T((x, .12, .6)) @ R(-20, 'X') @ R(10 - 20 * i, 'Y'), (0, 0, 0), (.36, .12, .34), cloth(('#e6b04e', '#f0e4cc')[i]), .06)


def lowtable(M, n, t, r=.42):
    cyl(M, r * .55, 0, .03, frameof(n, t), 26)
    cyl(M, .045, 0, .36, frameof(n, t), 14)
    lathe(M, [(0, .36), (r, .36), (r + .01, .385), (r - .01, .41), (0, .41)], slabtop(n, t), 40)
    ring(M @ T((0, 0, .385)), r + .01, .012, metal(t, n), 44)
    cups(M, [(.14, -.12), (-.18, .1)], n, .41)


def column(M, h, n, t, r=.2):
    """柱。大理石に金の台座。"""
    m = marble() if n not in (12, 13) else mat(t['wall'], .3, coat=.5)
    gd = metal(t, n, 2)
    box(M, (0, 0, .1), (r * 3, r * 3, .2), m, .02)
    lathe(M, [(0, .2), (r * 1.4, .2), (r * 1.4, .3), (r * 1.05, .38), (r, .5), (r * .9, h - .45), (r * 1.1, h - .36), (r * 1.4, h - .26), (0, h - .26)], m, 28)
    boxes([((r * .97 * math.cos(a * .5236), r * .97 * math.sin(a * .5236), h / 2), (.03, .03, h - 1.1)) for a in range(12)], mat('#e4dac6' if n not in (12, 13) else t['wall'], .4), M, .008, .02)
    ring(M @ T((0, 0, .42)), r * 1.08, .028, gd, 36)
    ring(M @ T((0, 0, h - .42)), r * 1.08, .028, gd, 36)
    box(M, (0, 0, h - .18), (r * 3.2, r * 3.2, .16), m, .02)


def platform(x0, x1, y0, y1, h, m, edge):
    box(T(((x0 + x1) / 2, (y0 + y1) / 2, Z)), (0, 0, h / 2), (x1 - x0, y1 - y0, h), m, .02)
    boxes([(((x0 + x1) / 2, y0, Z + h - .02), (x1 - x0 + .03, .05, .05)), ((x1, (y0 + y1) / 2, Z + h - .02), (.05, y1 - y0 + .03, .05))], edge, I, .008)


def bunting(p, q, cols, sag=.3, k=11):
    p, q = kit.Vector(p), kit.Vector(q)
    at = lambda u: p.lerp(q, u) - kit.Vector((0, 0, sag * math.sin(math.pi * u)))
    tube([at(i / 24) for i in range(25)], .01, mat('#6b4a32', .8), res=1)
    for i in range(k):
        a, b = at((i + .12) / k), at((i + .88) / k)
        c = (a + b) / 2 - kit.Vector((0, 0, .26))
        obj([a, b, c], [(0, 1, 2)], cloth(cols[i % len(cols)])).modifiers.new('s', 'SOLIDIFY').thickness = .008


def chandelier(M, n, t, g, r=.7, tiers=2, top=1.6):
    """大きなシャンデリア。M は灯の高さの中心。"""
    gd = gold()
    lit = mat('#ffe0b0', .4, emit=4 + 2 * g)
    tube([(0, 0, .3), (0, 0, top)], .018, gd, M)
    lathe(M, [(0, -.2), (.05, -.16), (.1, 0), (.05, .12), (.08, .3), (0, .42)], gd, 22)
    for k in range(tiers):
        q, z, m = r * (1 - .42 * k), .34 * k, 10 - 4 * k
        ring(M @ T((0, 0, z)), q, .02, gd, 60)
        for i in range(m):
            N = M @ R(i * 360 / m) @ T((q, 0, z))
            tube([(-q * .85, 0, .12), (-q * .4, 0, -.05), (0, 0, 0)], .012, gd, N, res=1)
            cyl(N, .018, 0, .1, mat('#fff8ea', .6), 10)
            ball(N @ T((0, 0, .15)), .045, lit, 2, (1, 1, 1.4))
        for i in range(m * 3):       # 垂れるガラスの粒
            N = M @ R(i * 120 / m) @ T((q, 0, z - .07 - .05 * (i % 2)))
            ball(N, .024, glass('#eaf4ff'), 1, (1, 1, 1.8))


SPINES = ('#7a2f3a', '#2f5a6a', '#8a6a2f', '#3f5a3a', '#4a3a6a', '#a5562f', '#d9c79a', '#26323f')


def bookwall(F, x0, x1, z0, rows, gap=.42, dep=.32, col='#5a3a26', glowbar=None):
    """壁いっぱいの本棚。F は壁の座標系。"""
    w = x1 - x0
    H = rows * gap
    wd, wz = wood(col, 'x', .4), wood(col, 'z', .4)
    box(F, ((x0 + x1) / 2, -.03, z0 + H / 2), (w, .05, H), wood(blend_(col, '#000000', .35), 'x', .5), .004)
    boxes([(((x0 + x1) / 2, -dep / 2, z0 + r * gap), (w + .06, dep, .045)) for r in range(rows + 1)], wd, F, .008)
    k = max(1, round(w / 1.05))
    boxes([((x0 + i * w / k, -dep / 2, z0 + H / 2), (.06, dep + .02, H)) for i in range(k + 1)], wz, F, .008)
    it = {c: [] for c in SPINES}
    for r in range(rows):
        for i in range(k):
            a, b = x0 + i * w / k + .05, x0 + (i + 1) * w / k - .06
            while a < b - .05:
                d, h = random.uniform(.035, .075), random.uniform(.24, .34)
                if random.random() < .06:
                    a += .12
                    continue
                it[random.choice(SPINES)].append(((a + d / 2, -dep * .5 - .02, z0 + r * gap + .025 + h / 2), (d - .006, dep * .7, h)))
                a += d
    for c, v in it.items():
        if v:
            boxes(v, mat(c, .7, var=.06), F, .004, .12)
    if glowbar:
        boxes([(((x0 + x1) / 2, -dep - .01, z0 + r * gap - .03), (w, .012, .014)) for r in range(1, rows + 1)], glowbar, F, 0)


def screens(F, pts, t, e=1.1):
    """壁に掛けた画面。pts は (x, z, 幅, 高さ)。"""
    k = mat('#1a1f26', .3, .4)
    for i, (x, z, w, h) in enumerate(pts):
        box(F, (x, -.05, z), (w, .06, h), k, .012)
        box(F, (x, -.085, z), (w - .07, .01, h - .07), mat('#10222e', .25, emit=.12, coat=.5), 0)
        c = mat((t['lamp'], '#ffd27a', '#9affd0')[i % 3], .4, emit=e * 1.6)
        if i % 3 == 1:
            boxes([((x - w * .34 + j * w * .115, -.094, z - h * .32 + (.1 + .08 * ((j * 5) % 7)) * h), (w * .07, .006, (.2 + .16 * ((j * 5) % 7)) * h * .9)) for j in range(7)], c, F, 0)
        else:
            boxes([((x - w * .08 * (j % 2), -.094, z + h * .3 - j * h * .14), (w * (.7 - .2 * (j % 2)), .006, h * .045)) for j in range(5)], c, F, 0)


def flag(F, x, z, cs, w=.5, h=.95):
    """壁から下げた縦長の旗。"""
    tube([(x - w / 2 - .05, -.12, z), (x + w / 2 + .05, -.12, z)], .018, gold(), F)
    for i, c in enumerate(cs):
        box(F, (x - w / 2 + (i + .5) * w / len(cs), -.12, z - h / 2), (w / len(cs), .02, h), cloth(c), .003)
    ball(F @ T((x, -.14, z - h * .5)), .09, gold(), 2, (1, .25, 1))


def paper(M, r, col):
    """開いて吊るした和傘。"""
    pts = [(0, .12), (r * .5, .06), (r, -.1)]
    lathe(M, pts, mat(col, .7, emit=.25), 16).modifiers.new('s', 'SOLIDIFY').thickness = .01
    k = mat('#3a2420', .6)
    for i in range(16):
        tube([(0, 0, .125), (r * .5, 0, .067), (r, 0, -.095)], .008, k, M @ R(i * 22.5), res=1)
    tube([(0, 0, .12), (0, 0, .5)], .01, k, M)


def bamboo(M, k=7, h=2.6):
    lathe(M, [(0, 0), (.42, 0), (.45, .36), (.38, .36), (.36, .3), (0, .3)], mat('#241a1a', .25, coat=.8), 4)
    for i in range(k):
        a, r = i * 2.4, .06 + .035 * i
        P = M @ T((r * math.cos(a), r * math.sin(a), .3)) @ R(random.uniform(-4, 4), 'X') @ R(random.uniform(-4, 4), 'Y')
        hh = h * random.uniform(.7, 1)
        cyl(P, .03, 0, hh, mat('#7f9f49', .4, var=.12), 10)
        boxes([((0, 0, z * .32 + .2), (.072, .072, .014)) for z in range(int(hh / .33))], mat('#b9c97c', .5), P, .004)
        for z in (.55, .75, .95):
            bush(P @ T((random.uniform(-.14, .14), random.uniform(-.14, .14), hh * z)), .15, FRESH)


def crystals(M, col, k=5, s=1.0, e=1.2):
    from shops import crystal
    for i in range(k):
        a, r = i * 2.4, .16 * math.sqrt(i) * s
        crystal(M @ T((r * math.cos(a), r * math.sin(a), 0)) @ R(9 * (i > 0), 'X') @ R(i * 40), (1.15 - .16 * i) * s, .13 * s, col[i % len(col)], e)


def barrel(M, h=.95, r=.34):
    w = wood('#a5683c', 'z', .6)
    lathe(M, [(0, 0), (r * .84, 0), (r, h * .35), (r, h * .65), (r * .84, h), (0, h)], w, 20)
    for z in (.1, .32, .68, .9):
        ring(M @ T((0, 0, h * z)), r * (.9 if z in (.1, .9) else 1.0) + .012, .016, mat('#4a4440', .5, .6), 28)


def sack(M, s=.4):
    ball(M @ T((0, 0, s * .8)), s, mat('#c7ab7f', .95, var=.12, scale=14, bump=.5), 3, (1, .8, 1.05))
    ball(M @ T((0, 0, s * 1.75)), s * .3, mat('#c7ab7f', .95), 2)


def green(M, w, h, t, n, k=4):
    """水耕栽培の棚。k は段の数。"""
    fr = frameof(n, t)
    boxes([((s * w / 2, 0, h / 2), (.06, .4, h)) for s in (-1, 1)], fr, M, .012)
    for r in range(k):
        z = .25 + r * (h - .35) / k
        box(M, (0, 0, z), (w, .42, .1), mat('#eef0f2', .3, coat=.4), .03)
        box(M, (0, 0, z + .42), (w - .1, .3, .02), mat('#ffd9f4', .4, emit=1.6), .004)
        for i in range(int(w / .26)):
            bush(M @ T((-w / 2 + .18 + i * .26, 0, z + .12)), .13, (GREEN, FRESH)[(i + r) % 2], ['#fff', '#f49ab0'] if (i + r) % 4 == 0 else None)


# ------------------------------------------------------------------ ランクごとの部屋
# どれも (n, t, g, BACK, SIDE)。BACK/SIDE は壁の座標系（手前が -y、x は右奥の壁なら世界の x、左奥の壁なら世界の y）

def stand(n, t, g, B, S):
    """2: 街角のスタンド。立ち飲みの樽と木箱だけの、小さな店。"""
    awning(B @ T((3.0, -.1, 0)), 0, 2.72, 5.1, .95, .36, t['lamp'], '#fdf1da', .3)
    for x, y, who, turns in ((-1.0, .35, ((-.62, .1, 1, 100),), (180, 270, 0)), (.7, -4.4, ((-.6, .1, 3, 90),), (0,)), (2.6, -4.7, (), (0,)),
                             (4.7, -2.6, ((-.5, .4, 5, 60),), ()), (-2.5, -1.7, ((-.62, .1, 6, 90),), (270, 0))):
        for q in turns:
            free(x, y, q, .72, stand=True)
        with group(x, y) as P:
            barrel(P)
            lathe(P, [(0, .95), (.46, .95), (.47, .98), (.45, 1.0), (0, 1.0)], wood('#b98552', 'x', .4), 32)
            cups(P, [(.18, -.12), (-.2, .1)], n, 1.0)
            for dx, dy, c, a in who:
                stand_(P @ T((dx, dy, 0)) @ R(a), c)
    with group(-4.9, -3.3) as P:
        bench_(P @ T((-.35, 0, 0)) @ R(90), n, t, 2.0)
    with group(-4.8, -5.0) as P:
        for x, y, z in ((0, 0, 0), (.62, .05, 0), (.25, .02, .46)):
            boxes([((x, y - .22 + j * .44, z + .07 + i * .14), (.56, .025, .12)) for i in range(3) for j in range(2)] + [((x + s * .27, y, z + .07 + i * .14), (.025, .44, .12)) for i in range(3) for s in (-1, 1)], wood('#b48a5c', 'x', .7), P, .004, .2)
        pot(P @ T((.25, 0, .9)), .7, ['#f49ab0', '#fff'])
    with group(4.9, .9) as P:
        sack(P @ T((.1, .3, 0)), .36)
        sack(P @ T((-.1, -.35, 0)), .32)
    bunting((-A + .1, -5.3, 2.95), (-A + .1, 5.4, 2.95), (t['lamp'], t['seat'], '#fdf1da', '#4f8f86'), .25, 20)


def cozy(n, t, g, B, S):
    """3: 薪ストーブのある、こだわりの小さな店。"""
    with group(-4.95, 1.75) as P:       # 薪ストーブと煙突
        k = mat('#2f2b29', .45, .5)
        box(P, (0, 0, .02), (1.0, .95, .05), mat('#8c8378', .85, var=.15), .01)
        for a in range(4):
            box(P @ R(45 + 90 * a) @ T((.28, 0, .14)), (0, 0, 0), (.05, .05, .24), k, .01)
        box(P, (0, 0, .58), (.62, .56, .68), k, .05)
        box(P, (.0, 0, .95), (.7, .64, .06), k, .02)
        F = P @ R(90)
        box(F, (0, -.32, .56), (.4, .02, .34), mat('#ff9a4a', .4, emit=2.4), .01)
        boxes([((x, -.335, .56), (.02, .015, .34)) for x in (-.1, .1)], k, F, .003)
        cyl(P, .08, .95, 3.0, k, 16)
        lathe(P @ T((.12, .05, .98)), [(0, 0), (.13, 0), (.14, .1), (.08, .18), (0, .2)], mat('#c9543c', .3, coat=.5), 20)
    with group(-4.75, 2.45) as P:
        for i in range(9):
            cyl(P @ T((-.2, -.2 + (i % 4) * .15 + (i // 4) * .07, .08 + (i // 4) * .13)) @ R(90, 'Y'), .068, -.22, .22, wood('#a5764a', 'z', .7), 10)
    with group(-4.4, -3.9) as P:
        bench_(P @ T((-.8, 0, 0)) @ R(90), n, t, 2.3)
        table_(P, n, t)
        chair_(P @ R(-90) @ T((0, .76, 0)), n, t)
        sit(P @ T((-.78, .3, 0)) @ R(90), 0)
    tableset(-1.15, .3, n, t, (45, 225))
    tableset(-1.95, -2.0, n, t, (90, 270), ((0, 6),))
    doorside(n, t, (), ((0, 5),))
    for x in (-2.75, -2.1, -1.45):        # 棚とカウンターの間に吊るした鉢
        N = B @ T((x, -.35, 2.6))
        tube([(0, 0, .1), (0, 0, .85)], .008, mat('#6b4a32', .8), N)
        lathe(N, [(0, -.16), (.12, -.14), (.17, .02), (0, .02)], mat('#bf6b45', .8), 18)
        bush(N @ T((0, 0, .02)), .22, FRESH)
    for x, z in ((-2.3, 1.45), (-1.9, 1.95)):
        box(B, (x, -.12, z), (.95, .24, .045), wood('#8a5b3a', 'x'), .01)
        for i in range(5):
            P = B @ T((x - .36 + i * .18, -.12, z + .02))
            cyl(P, .055, 0, .12, mat(('#fbf4e6', '#d9604a', '#4f9c94', '#ecb04f')[i % 4], .25), 14, .07)


def popular(n, t, g, B, S):
    """4: 窓ぎわにカウンター席が並ぶ人気店。"""
    with group(-4.9, -3.4) as P:
        highbar(P @ T((-.45, 0, 0)) @ R(90), 3.9, n, t, 5, ((0, 4), (2, 0), (3, 6)))
    with group(-.95, .45) as P:
        toptable(P, 1.25, 1.25, n, t)
        for i, a in enumerate((0, 90, 180, 270)):
            chair_(P @ R(a) @ T((0, .86, 0)), n, t)
            if i == 1:
                sit(P @ R(a) @ T((0, .84, 0)), 5)
            else:
                free(-.95, .45, a, .82)
        cups(P, [(.3, .3), (-.3, .2), (.3, -.25)], n)
        lathe(P @ T((0, 0, .76)), [(0, 0), (.04, 0), (.055, .06), (.03, .13), (0, .14)], mat('#fbf4e6', .3), 16)
        bush(P @ T((0, 0, .96)), .1, GREEN, ['#ffd95e', '#fff'])
    tableset(-2.35, -1.75, n, t, (90, 270), ((0, 4),))
    doorside(n, t)
    with group(5.05, 1.35) as P:
        highbar(P @ T((.13, 0, 0)) @ R(-90), 1.5, n, t, 2, ())
    for y in (-4.4, -3.0, -1.6):
        pendant_(-4.9, y, 2.45, 3.4, n, t, g)
    bunting((-5.4, 5.45, 3.4), (5.4, 5.45, 3.4), (t['seat'], '#e0a24c', '#fdf1da', '#a4543c'), .3, 22)


def roastery(n, t, g, B, S):
    """5: 焙煎機がまわる大型ロースタリー。"""
    dk, cu = mat('#2b2a2e', .4, .6), mat('#c57f4e', .28, .65)
    with group(-4.0, -4.1) as P:          # 大きな焙煎機
        Q = P @ T((-.3, -.1, 0)) @ R(90)
        boxes([((x, y, .4), (.1, .1, .8)) for x in (-.75, .75) for y in (-.4, .4)], dk, Q, .012)
        box(Q, (0, 0, .82), (1.75, 1.05, .1), dk, .02)
        cyl(Q @ T((0, .5, 1.45)) @ R(90, 'X'), .58, 0, 1.0, mat('#a8472f', .35, coat=.5), 40)
        for y in (.48, -.48):
            ring(Q @ T((0, y, 1.45)) @ R(90, 'X'), .58, .035, cu, 48)
        cyl(Q @ T((0, -.5, 1.45)) @ R(90, 'X'), .36, 0, .05, cu, 36)
        cyl(Q @ T((0, -.56, 1.45)) @ R(90, 'X'), .17, 0, .03, mat('#ffb060', .4, emit=1.6), 28)
        lathe(Q @ T((0, .1, 2.0)), [(0, 0), (.14, 0), (.42, .5), (.44, .56), (0, .52)], cu, 32)
        tube([(.75, .2, 1.5), (1.05, .2, 1.7), (1.05, .2, 3.5)], .13, cu, Q)
        C = P @ T((.95, .1, 0))           # 冷ます皿
        cyl(C, .06, 0, .7, dk, 12)
        lathe(C, [(0, .7), (.62, .7), (.66, .74), (.66, .9), (.62, .9), (.6, .78), (0, .78)], cu, 44)
        cyl(C, .58, .78, .84, mat('#5a2f18', .55, var=.35, scale=30, bump=1), 40)
        box(C, (0, 0, .88), (1.1, .05, .06), dk, .01)
    with group(-3.6, -5.15) as P:
        for i, (x, s) in enumerate(((-1.5, .38), (-.75, .34), (1.35, .4))):
            sack(P @ T((x, .02 * i, 0)), s)
    with group(-1.05, .25) as P:
        communal(P @ R(90), 2.5, n, t, ((-1, 0, 1), (1, 1, 2), (-1, 2, 5), (1, 2, 4)))
    nook(-1.75, n, t, 6, 0)
    tableset(-1.5, -2.1, n, t, (90, 270))
    doorside(n, t)
    with group(4.9, 1.0) as P:
        barrel(P @ T((.15, .35, 0)))
        barrel(P @ T((.1, -.4, 0)))
    for y in (-.6, .25, 1.1):
        pendant_(-1.05, y, 2.35, 3.7, n, t, g)
    for z, r in ((3.45, .09), (3.2, .055)):   # 壁を走る銅の管
        tube([(-5.5, -.16, z), (2.6, -.16, z)], r, cu, S)
        tube([(-5.5, -.16, z), (5.5, -.16, z)], r, cu, B)


def diner(n, t, g, B, S):
    """6: ボックス席が並ぶチェーン店。"""
    for i, y in enumerate((-4.25, -2.05, .25)):
        with group(-4.75, y) as P:
            booth(P @ T((-.05, 0, 0)) @ R(90), n, t, (((-1, 0, 0), (1, 0, 5)), ((1, .1, 2),), ((-1, 0, 7), (1, .1, 4)))[i])
        pendant_(-4.75, y, 2.3, 3.5, n, t, g)
    tableset(-.25, .95, n, t, (45, 225), ((0, 1),))
    tableset(.1, -1.35, n, t, (90, 270))
    doorside(n, t, (), ((0, 5),))
    gd = gold()
    boxes([((-1.4, -.08, 2.98 + .1 * i), (8.2, .03, .045)) for i in range(3)], mat(t['seat'], .4, coat=.4), S, .004)
    for k in (-3.25, -.95, 1.35):
        box(S, (k, -.07, 2.0), (.12, .06, 1.7), gd, .01)
    with group(5.0, .95) as P:          # 自動営業の設備が奥に立つので、手前へ寄せる
        highbar(P @ T((.18, 0, 0)) @ R(-90), 1.4, n, t, 2, ((1, 5),))


def paris(n, t, g, B, S):
    """7: 弧を描く窓とシャンデリアの、世界的なカフェ。"""
    with group(-4.35, -4.05) as P:        # 角のソファ席
        rug_(P @ T((.35, .1, 0)), n, t, size=(2.5, 2.4))
        sofa(P @ T((-.75, .1, 0)) @ R(90), 2.1, n, t)
        sofa(P @ T((.65, -.98, 0)) @ R(180), 1.5, n, t)
        lowtable(P @ T((.35, .1, 0)), n, t)
        sit(P @ T((-.65, .5, -.06)) @ R(90), 0)
        sit(P @ T((.8, -.86, -.06)) @ R(180), 6)
    tableset(-1.15, .35, n, t, (45, 180, 315))
    nook(-1.85, n, t, 5, 4)
    tableset(-1.5, -2.1, n, t, (90, 270), ((0, 7),))
    doorside(n, t)
    for x, y in ((-2.75, 5.25), (5.35, 5.3)):
        column(T((x, y, Z)), 3.95, n, t, .16)
    for y in (-5.25, -2.92, -.58, 1.75):  # 窓のあいだの燭台
        for s in (-1, 1):
            tube([(y, -.08, 2.0), (y + s * .12, -.2, 1.96), (y + s * .12, -.2, 2.1)], .014, gold(), S, res=1)
            ball(S @ T((y + s * .12, -.2, 2.18)), .05, mat('#ffe0b0', .4, emit=5), 2, (1, 1, 1.4))
        box(S, (y, -.06, 2.0), (.1, .04, .4), gold(), .015)
    with group(-1.15, .36):
        chandelier(T((-1.15, .35, 3.15)), n, t, g, .75, 2, 1.0)
    with group(4.94, 1.1) as P:
        plant_(P @ T((0, .5, 0)), 1.2, n)
        plant_(P @ T((0, -.35, 0)), .9, n)


def tech(n, t, g, B, S):
    """8: 開発者が集まる、ガラス張りの店。"""
    with group(-5.0, -3.75) as P:
        highbar(P @ T((-.3, 0, 0)) @ R(90), 3.4, n, t, 4, ((0, 4), (1, 1), (3, 7)), True)
    with group(-1.05, .3) as P:
        communal(P @ R(90), 2.5, n, t, ((-1, 0, 1), (1, 1, 2), (1, 2, 5)), True)
        for i in range(3):
            tube([(-.5, -.8 + i * .8, 2.3), (.5, -.8 + i * .8, 2.3)], .022, glow(t, 4), P)
            tube([(0, -.8 + i * .8, 2.3), (0, -.8 + i * .8, 3.5)], .008, frameof(n, t), P)
    for i, (x, y) in enumerate(((.65, -4.6), (1.6, -3.95), (1.75, -4.95))):
        with group(x, y) as P:            # ビーズクッション
            c = cloth((t['seat'], '#e0a24c', '#5f86c0')[i])
            ball(P @ T((0, 0, .27)), .48, c, 3, (1, 1, .58))
            ball(P @ T((-.12, .12, .45)), .33, c, 3, (1, 1, .85))
            if i != 1:
                sit(P @ T((.04, -.04, -.03)) @ R((60, 0, -60)[i]), (3, 0, 6)[i], cupheld=True)      # 机が無いので、カップは手に持つ
    with group(5.05, 1.35) as P:
        highbar(P @ T((.13, 0, 0)) @ R(-90), 1.6, n, t, 2, ((1, 5),), True)
    tableset(-2.4, -1.85, n, t, (90, 270), ((0, 4),))
    tableset(4.44, -2.6, n, t, (45, 225), ((1, 7),))
    tableset(3.0, -4.9, n, t, (0,))
    for x in (-3.0, -1.0, 1.0):
        box(I, (x, -5.2 + 4.8, Z + .004), (.03, 9.4, .006), glow(t, 1.6), 0)


def union(n, t, g, B, S):
    """9: 各地の旗が下がる、連合のロビー。"""
    for i, y in enumerate((-5.05, -3.1, -.9, 1.3)):
        flag(S, y, 3.95, (('#d9694f', '#f6f3ea'), ('#3f66b8', '#f6f3ea', '#3f66b8'), ('#5f9a72', '#f6f3ea', '#e2b04a'), ('#e2b04a', '#8a3d32'))[i])
    with group(-1.1, .35) as P:           # 丸く囲む長いす。真ん中に木を植える
        sc = cloth(t['seat'])
        gd = gold()
        lathe(P, [(0, 0), (1.05, 0), (1.05, .3), (0, .3)], wood(t['trim'], 'x'), 44)
        ring(P @ T((0, 0, .06)), 1.055, .02, gd, 60)
        lathe(P, [(.5, .3), (1.04, .3), (1.08, .38), (1.04, .47), (.5, .47)], sc, 44)
        lathe(P, [(.42, .4), (.58, .42), (.56, .95), (.48, 1.02), (.4, .98), (0, .95)], sc, 44)
        ring(P @ T((0, 0, 1.0)), .47, .025, gd, 48)
        pot(P @ T((0, 0, .85)), 1.5, None, col='#e2b04a')
        for a, c in ((20, 1), (100, 2), (300, 6)):
            sit(P @ R(a) @ T((0, -.8, 0)), c)
            cup(P @ R(a + 32) @ T((0, -.8, .47)) @ R(40), .17)      # 飲み物は、座面の隣に置く
    with group(-4.4, -4.0) as P:
        rug_(P @ T((.1, 0, 0)), n, t, size=(2.3, 2.6))
        sofa(P @ T((-.7, 0, 0)) @ R(90), 2.2, n, t)
        lowtable(P @ T((.3, 0, 0)), n, t)
        chair_(P @ T((1.1, 0, 0)) @ R(-90), n, t)
        sit(P @ T((-.62, -.4, -.06)) @ R(90), 0)
        sit(P @ T((1.08, 0, 0)) @ R(-90), 5)
    nook(-1.75, n, t, 7, None)
    tableset(-1.5, -2.1, n, t, (90, 270), ((0, 4),))
    doorside(n, t)
    for x, y in ((-5.3, 2.35), (-2.75, 5.25), (5.35, 5.3), (-5.3, -5.3)):
        column(T((x, y, Z)), 4.25, n, t, .17)
    with group(1.6, .3):
        chandelier(T((1.6, .3, 3.5)), n, t, g, .7, 3, .9)
    with group(5.04, 1.2) as P:
        plant_(P, 1.25, n)


def tatami(n, t, g, B, S):
    """10: 障子と小上がりの、和の店。"""
    k_ = mat('#241a1a', .2, coat=.8, var=.03)
    h = .3
    with group(-4.4, -2.0):
        platform(-5.6, -3.65, -5.5, 1.55, h, wood('#5a3420', 'x', .4), k_)
        boxes([((-4.63, -4.62 + i * 1.76, Z + h + .01), (1.86, 1.72, .03)) for i in range(4)], mat('#b9b57a', .9, var=.07, scale=40, bump=.3), I, .004, .05)
        boxes([((-4.63 + s * .93, -1.98, Z + h + .028), (.07, 7.0, .008)) for s in (-1, 1)] + [((-4.63, -5.5 + i * 1.76, Z + h + .028), (1.86, .07, .008)) for i in range(5)], mat('#2f5a3a', .9), I, 0)
        for i, (y, ps) in enumerate(((-4.4, ((-1, 0), (1, 6))), (-2.0, ((-1, 5),)), (.4, ((-1, 4), (1, 2))))):
            P = T((-4.65, y, Z + h + .03))
            for sx in (-1, 1):
                for sy in (-1, 1):
                    box(P, (sx * .3, sy * .42, .14), (.06, .06, .28), k_, .008)
            box(P, (0, 0, .3), (.8, 1.05, .05), mat('#a8281e', .15, coat=.9, var=.03), .015)
            cups(P, [(.15, -.2), (-.15, .2)], n, .325)
            for s in (-1, 1):
                box(P, (0, s * .82, .05), (.55, .5, .1), cloth((t['seat'], '#2f5a6a')[i % 2]), .04)
            for s, c in ps:
                sit(P @ T((0, s * .8, -.36)) @ R(0 if s > 0 else 180), c)
    boxes([((-3.35, -4.0 + i * 3.4, Z + .08), (.45, .9, .16)) for i in range(2)], mat('#8c8a86', .85, var=.15, bump=.3), I, .04)
    tableset(-.25, .95, n, t, (45, 225), ((0, 1),))
    tableset(.1, -1.35, n, t, (90, 270))
    doorside(n, t, (), ((0, 5),))
    with group(-2.95, -4.99) as P:
        bamboo(P)
    with group(5.0, 1.2) as P:            # 石灯籠と松
        st = mat('#9a968e', .9, var=.12, bump=.4)
        lathe(P @ T((0, .45, 0)), [(0, 0), (.28, 0), (.26, .1), (.1, .16), (.1, .62), (.24, .7), (0, .7)], st, 6)
        box(P, (0, .45, .85), (.3, .3, .26), mat('#ffc88a', .5, emit=2), .02)
        boxes([((sx * .16, .45 + sy * .16, .85), (.06, .06, .3)) for sx in (-1, 1) for sy in (-1, 1)], st, P, .008)
        lathe(P @ T((0, .45, 1.0)), [(0, 0), (.42, 0), (.38, .08), (.08, .24), (0, .3)], st, 6)
        pine(P @ T((0, -.45, 0)), .5)
    for i, (x, y, z, r) in enumerate(((.1, -.1, 3.1, .58), (.6, 2.0, 3.4, .5), (1.5, .6, 3.1, .52))):
        with group(x, y):
            paper(T((x, y, z)) @ R(12, 'X'), r, ('#e0503a', '#f2c879', '#f6ead6')[i])
    for y in (-4.4, -2.0, .4):
        with group(-4.65, y):
            lantern(T((-4.65, y, 2.55)), .85, t['lamp'], 2.4)
            tube([(-4.65, y, 2.75), (-4.65, y, 3.5)], .01, k_)


def neon(n, t, g, B, S):
    """11: 音と光のラウンジ。"""
    with group(-4.2, -4.0) as P:          # DJ の台
        platform(-5.55, -3.15, -5.5, -2.7, .22, mat('#1d1828', .3, coat=.6), glow(t, 3))
        Q = P @ T((-.35, 0, .22)) @ R(90)
        box(Q, (0, 0, .5), (1.8, .6, 1.0), mat('#241d3c', .25, coat=.7), .03)
        boxes([((-.8 + i * .16, -.31, .16 + .1 * j), (.11, .015, .06)) for i in range(11) for j in range(1 + (i * 5) % 7)], mat('#5ad0ff', .4, emit=2.6), Q, 0)
        for s in (-1, 1):
            cyl(Q @ T((s * .5, 0, 1.0)), .23, 0, .04, mat('#15121e', .2, coat=1), 32)
            ring(Q @ T((s * .5, 0, 1.045)), .16, .008, glow(t, 3), 32)
            box(Q, (s * 1.15, .1, .75), (.42, .42, 1.5), mat('#15121e', .4), .03)
            for z in (.45, 1.05):
                ring(Q @ T((s * 1.15, -.12, z)) @ R(90, 'X'), .14, .014, mat('#ff7ad9', .4, emit=3), 30)
        stand_(Q @ T((0, .5, 0)), 4)
    with group(-1.05, .35) as P:          # 弧を描くソファ
        sc = cloth(t['seat'])
        lathe(P @ R(20), [(.75, 0), (1.25, 0), (1.27, .06), (1.27, .4), (1.22, .47), (.8, .47), (.75, .42), (.75, 0)], sc, 30, 235)
        lathe(P @ R(20), [(1.12, .4), (1.32, .4), (1.34, .9), (1.24, .95), (1.14, .9), (1.12, .4)], sc, 30, 235)
        tube([(1.28 * math.cos(math.radians(20 + i * 7.83)), 1.28 * math.sin(math.radians(20 + i * 7.83)), .05) for i in range(31)], .018, glow(t, 4), P)
        lowtable(P, n, t, .4)
        for a, c in ((60, 1), (130, 2), (205, 6)):
            sit(P @ R(a) @ T((1.0, 0, 0)) @ R(-90), c)
    for x, y, ps in ((.55, -4.6, ((0, None), (1, None))), (2.4, -4.75, ((0, None),)), (-2.4, -1.95, ((0, 4), (1, None)))):
        with group(x, y) as P:
            cyl(P, .22, 0, .03, frameof(n, t), 26)
            cyl(P, .03, 0, 1.0, frameof(n, t), 12)
            lathe(P, [(0, 1.0), (.36, 1.0), (.37, 1.02), (.35, 1.04), (0, 1.04)], slabtop(n, t), 36)
            ring(P @ T((0, 0, 1.02)), .37, .012, glow(t, 4), 40)
            cups(P, [(.1, -.08)], n, 1.04)
            for i, c in ps:
                barstool(P @ R(90 + 180 * i) @ T((0, .5, 0)), n, t)
                if c is None:
                    free(x, y, 90 + 180 * i, .48, .22)
                else:
                    sit(P @ R(90 + 180 * i) @ T((0, .5, 0)), c, .22)
    nook(-1.6, n, t, 0, 5)
    tableset(4.44, -2.6, n, t, (45, 225), ((1, 2),))
    with group(-1.05, .36):               # ミラーボール
        N = T((-1.05, .35, 3.0))
        o = ball(N, .36, mat('#d8d4ea', .12, 1), 3)
        o.data.polygons.foreach_set('use_smooth', [False] * len(o.data.polygons))
        tube([(0, 0, .3), (0, 0, 1.0)], .012, frameof(n, t), N)
    with group(5.05, 1.35) as P:
        highbar(P @ T((.13, 0, 0)) @ R(-90), 1.6, n, t, 2, ((0, 4),))
    text(B @ T((-3.8, -.12, 3.12)), 'Java', .62, mat('#ff7ad9', .4, emit=2.6), .02)
    for i in range(6):                    # 床の光る升目
        for j in range(2):
            box(I, (-.1 + i * .62, -2.75 + j * .62, Z + .002), (.56, .56, .006), mat(('#5ad0ff', '#ff7ad9', '#a97aff', '#ffd05a')[(i * 3 + j) % 4], .3, emit=.55), 0)


def orbit(n, t, g, B, S):
    """12: カプセル席と水耕栽培の、軌道上の店。"""
    w = mat('#f4f6f8', .25, coat=.5, var=.02)
    for i, y in enumerate((-4.3, -1.95, .4)):      # 壁ぎわのカプセル席
        with group(-4.75, y) as P:
            Q = P @ R(90)
            v, f, q, m = [], [], 26, 10
            for a in range(q + 1):
                for b in range(m + 1):
                    u, h_ = math.pi * a / q, math.pi / 2 * b / m
                    v.append((1.02 * math.cos(u) * math.cos(h_ * .55), -.5 + 1.1 * math.sin(h_), .1 + 1.75 * math.sin(u) * math.cos(h_ * .55)))
            for a in range(q):
                for b in range(m):
                    k = a * (m + 1) + b
                    f.append((k, k + 1, k + m + 2, k + m + 1))
            o = obj(v, f, w, Q, 0, True).modifiers.new('s', 'SOLIDIFY')
            o.thickness = .06
            tube([(1.02 * math.cos(math.pi * a / 24), -.5, .1 + 1.75 * math.sin(math.pi * a / 24)) for a in range(25)], .03, glow(t, 4), Q)
            box(Q, (0, .05, .3), (1.7, .7, .36), cloth(t['seat']), .1)
            box(Q, (0, .34, .7), (1.5, .16, .6), cloth(t['seat']), .07)
            for x, c in (((-.35, 0), (.4, 5)), ((.1, 2),), ((-.3, 7), (.38, 4)))[i]:
                sit(Q @ T((x, -.05, 0)), c)
            D = Q @ T(((.02, -.42, .02)[i], -.98, 0))      # 飲み物を置く小さな机
            cyl(D, .15, 0, .03, frameof(n, t), 26)
            cyl(D, .03, 0, .44, frameof(n, t), 14)
            lathe(D, [(0, .44), (.3, .44), (.31, .465), (.29, .49), (0, .49)], slabtop(n, t), 40)
            ring(D @ T((0, 0, .465)), .31, .01, glow(t, 4), 44)
            cups(D, [(-.13, 0), (.13, .02)] if i != 1 else [(0, 0)], n, .49)
    tableset(-.15, .95, n, t, (45, 225), ((0, 1),))
    tableset(.05, -1.35, n, t, (90, 270))
    doorside(n, t)
    with group(5.05, 1.15) as P:
        green(P @ R(-90), 1.7, 1.1, t, n, 2)        # 奥に立つ自動営業の設備が見える高さまで
    ribs(S, 4.0, n, t, (-5.35, -2.7, -.1, 2.5))
    ribs(B, 4.0, n, t, (-3.12, 5.3))
    with group(-.15, .91):                # 浮かぶ地球
        N = T((-.15, .9, 2.85))
        ball(N, .4, mat('#3f8fbe', .4, emit=.5, var=.5, scale=5), 4)
        for a in (20, -35):
            ring(N @ R(a, 'X'), .58, .012, glow(t, 4), 50)


def ribs(F, h, n, t, xs):
    """壁に沿って天井へ曲がる骨組み。"""
    m = frameof(n, t) if n == 13 else mat('#dfe6ee', .3, .3, coat=.4)
    for x in xs:
        P = [(x, -.08, 0), (x, -.08, h * .72), (x, -.18, h * .86), (x, -.42, h * .97), (x, -.8, h + .08)]
        tube(P, .1, m, F)
        tube([(a, b - .105, c) for a, b, c in P[:4]], .018, glow(t, 3), F)


def planet_(n, t, g, B, S):
    """13: ガラスの温室をかかえた、惑星の拠点。"""
    from shops import dome
    with group(-4.1, -3.9) as P:
        lathe(P, [(0, 0), (1.5, 0), (1.5, .3), (1.38, .34), (0, .34)], mat('#a85a3c', .85, var=.15, scale=3, bump=.4), 44)
        ring(P @ T((0, 0, .3)), 1.5, .04, frameof(n, t), 60)
        for i, (x, y, h) in enumerate(((-.5, .4, 1.1), (.4, .5, .8), (-.1, -.3, 1.25), (.7, -.35, .6), (-.8, -.4, .7), (.2, .9, .6))):
            Q = P @ T((x, y, .34))
            tube([(0, 0, 0), (.05, 0, h * .6), (0, .04, h)], .05, mat('#5f8f7a', .6), Q)
            ball(Q @ T((0, .04, h)), .26, mat(('#e88f9a', '#6fd0b0', '#ffb060')[i % 3], .5, emit=.35), 3, (1, 1, .55))
            bush(Q, .2, TEAL)
        dome(P @ T((0, 0, .34)), 1.4, '#e8fbff', '#c57f4e', 8, 1.25)
    tableset(-1.1, .35, n, t, (45, 180, 315))
    nook(-1.6, n, t, 6, 7)
    tableset(-1.5, -2.1, n, t, (90, 270), ((0, 4),))
    doorside(n, t, (), ((1, 2),))
    ribs(S, 4.0, n, t, (-5.3, -1.95, 1.4))
    ribs(B, 4.0, n, t, (-3.12, 5.3))
    with group(5.01, 1.2) as P:           # 赤い岩と、銅の貯水槽
        # 背の高い水槽は手前に置く。奥へ寄せると、そのすぐ後ろに立つ自動営業の設備を隠す
        W = P @ T((.02, -.62, 0))
        cyl(W, .34, .12, 1.45, mat('#c57f4e', .24, .7), 32)
        ball(W @ T((0, 0, 1.45)), .34, mat('#c57f4e', .24, .7), 3, (1, 1, .6))
        for z in (.4, 1.2):
            ring(W @ T((0, 0, z)), .35, .02, glow(t, 3), 40)
        for x, y, r in ((0, .12, .34), (.2, .52, .22), (-.25, .47, .18)):
            ball(P @ T((x, y, r * .5)), r, mat('#a85a3c', .9, var=.2, scale=3, bump=.6), 2, (1.1, 1, .8))
    with group(-1.1, .36):
        for i, r in enumerate((.62, .44, .26)):
            ring(T((-1.1, .35, 2.75 + .16 * i)) @ R(8 - 8 * i, 'X'), r, .028, glow(t, 4), 56)
        tube([(-1.1, .35, 3.0), (-1.1, .35, 3.9)], .012, frameof(n, t))


def galaxy(n, t, g, B, S):
    """14: 星の輪が頭上を回る、銀河の店。"""
    gd = gold()
    st = mat('#ffe9a8', .4, emit=4)
    with group(-.95, .45) as P:           # 星図を描いた円い壇
        lathe(P, [(0, 0), (1.5, 0), (1.5, .14), (0, .14)], mat('#2c2768', .2, coat=.8, var=.06), 56)
        ring(P @ T((0, 0, .14)), 1.5, .03, gd, 64)
        ring(P @ T((0, 0, .145)), 1.15, .01, gd, 64)
        for i in range(22):
            a, r = i * 2.4, .25 + .055 * i
            ball(P @ T((r * math.cos(a), r * math.sin(a), .145)), .022, st, 1, (1, 1, .4))
        Q = P @ T((0, 0, .14))
        table_(Q, n, t)
        for a, c in ((50, 1), (170, 2), (290, None)):
            chair_(Q @ R(a) @ T((0, .8, 0)), n, t)
            if c:
                sit(Q @ R(a) @ T((0, .78, 0)), c)
    with group(-.95, .46):                # 頭上の天球儀
        N = T((-.95, .45, 3.35))
        ball(N, .22, mat('#ffd27a', .4, emit=3), 3)
        for i, (r, a) in enumerate(((.5, 12), (.78, -16), (1.08, 9))):
            Q = N @ R(a, 'X') @ R(a, 'Y')
            ring(Q, r, .016, gd, 70)
            ball(Q @ R(70 + i * 130) @ T((r, 0, 0)), .1 - .012 * i, mat(('#6fc0e0', '#e88f5a', '#b9a0ff')[i], .4, emit=.5), 3)
        tube([(0, 0, .2), (0, 0, .95)], .012, gd, N)
    with group(-4.5, -4.1) as P:
        sofa(P @ T((-.55, 0, 0)) @ R(90), 2.2, n, t)
        lowtable(P @ T((.45, 0, 0)), n, t)
        sit(P @ T((-.47, .4, -.06)) @ R(90), 0)
        sit(P @ T((-.47, -.4, -.06)) @ R(90), 7)
    nook(-1.75, n, t, 4, 6)
    tableset(-1.5, -2.1, n, t, (90, 270), ((0, 5),))
    doorside(n, t)
    for F, w in ((S, 11.0), (B, 11.0)):     # 壁に散らした金の星
        for i in range(46):
            q = F @ T((-5.4 + (i * 2.39996) % 10.8, -.012, 1.25 + (i * 1.71) % 2.75))
            ball(q, (.018, .03, .045)[i % 3], st if i % 4 else gd, 1, (1, .3, 1))
    cs = ('#b9a0ff', '#7ad0ff', '#ff9ad9')
    for x, y, s in ((-5.1, 1.85, .8), (5.1, 1.2, 1.15)):
        with group(x, y) as P:
            crystals(P, cs, 5, s)


def archive(n, t, g, B, S):
    """15: 天井まで本棚が続く、時空の書庫。"""
    wd = '#5a3a26'
    bookwall(S, -5.5, 2.75, .1, 4, .43, .34, wd)
    for a, b in ((-5.5, -2.85), (-.55, 2.75)):
        bookwall(S, a, b, 1.95, 6, .42, .28, wd)
    gd = gold()
    box(S, (-1.4, -.42, 1.86), (8.4, .84, .09), wood(wd, 'x', .4), .012)       # 中二階の通路と手すり
    boxes([((-5.5 + i * .3, -.8, 2.2), (.025, .025, .62)) for i in range(28)], gd, S, .004)
    box(S, (-1.4, -.8, 2.52), (8.4, .06, .05), wood(wd, 'x', .4), .012)
    stand_(S @ T((1.6, -.45, 1.9)) @ R(160), 5)
    L = S @ T((2.0, -.95, 0)) @ R(-8, 'X')           # はしご
    boxes([((s * .2, 0, 1.0), (.045, .045, 2.1)) for s in (-1, 1)], gd, L, .006)
    boxes([((0, 0, .25 + i * .27), (.4, .035, .035)) for i in range(7)], gd, L, .006)
    C = S @ T((-1.7, -.09, 2.9))                       # 丸窓に重ねた大時計
    ring(C @ R(90, 'X'), 1.0, .07, gd, 64)
    for i in range(12):
        Q = C @ R(i * 30, 'Y')
        box(Q, (0, -.02, .83), (.05, .03, .16 if i % 3 == 0 else .09), gd, .004)
    for a, l, w in ((-40, .5, .06), (75, .72, .04)):
        box(C @ R(a, 'Y'), (0, -.05, l / 2 - .06), (w, .025, l), gd, .006)
    with group(-.55, .5) as P:            # 緑の灯の閲覧机
        communal(P @ R(90), 2.4, n, t, ((-1, 0, 1), (1, 1, 2), (-1, 2, 6)))
        for y in (-.6, .6):
            cyl(P @ T((0, y, .76)), .07, 0, .02, gd, 18)
            cyl(P @ T((0, y, .76)), .012, 0, .26, gd, 8)
            cyl(P @ T((-.0, y, 1.05)) @ R(90, 'X'), .075, -.17, .17, mat('#2f8a5a', .2, emit=1.0, coat=.8), 20)
    with group(-4.2, -4.1) as P:          # 暖炉の前の読書席
        rug_(P @ T((.3, .2, 0)), n, t, size=(2.2, 2.2))
        chair_(P @ T((-.2, .75, 0)) @ R(20), n, t)
        chair_(P @ T((.85, .1, 0)) @ R(-80), n, t)
        lowtable(P @ T((-.1, -.35, 0)), n, t, .36)
        sit(P @ T((-.2, .73, 0)) @ R(20), 0)
        sit(P @ T((.83, .1, 0)) @ R(-80), 7)
    tableset(-4.35, -1.55, n, t, (90, 270), ((0, 4),))
    tableset(-4.35, .55, n, t, (90, 270), ((0, 5),))
    doorside(n, t)
    from shops import globe
    with group(4.92, 1.2) as P:
        globe(P @ T((0, 0, 1.05)), .5)
        for a in range(3):
            tube([(.12, 0, .55), (.42, 0, 0)], .03, wood(wd, 'z'), P @ R(a * 120))
        ring(P @ T((0, 0, .55)), .3, .03, wood(wd, 'x'), 40)


def hall(n, t, g, B, S):
    """16: 噴水と列柱の、永遠の殿堂。噴水は、奥のフロアの飾りと設備が見えるよう低く広く作る。"""
    gd = gold()
    mb = marble()
    c = 1.3                                # 入口から噴水へ延びる絨毯
    M = T((2.6, -2.6, Z)) @ R(45)
    cm = mat(t['rug'], .95, scale=26, bump=.5)
    box(M, (0, -.25, .014), (c, 4.6, .024), cm, .008)
    boxes([((s * (c / 2 - .1), -.25, .028), (.05, 4.6, .006)) for s in (-1, 1)], gd, M, 0)
    with group(-1.0, .5) as P:            # 二段の噴水
        wt = mat('#8fd3e6', .08, coat=1, emit=.35)
        fo = mat('#eefaff', .25, emit=.5)
        lathe(P, [(0, 0), (1.3, 0), (1.33, .08), (1.22, .14), (1.22, .44), (1.33, .5), (1.33, .58), (1.12, .58), (1.12, .24), (0, .24)], mb, 56)
        ring(P @ T((0, 0, .585)), 1.23, .025, gd, 64)
        lathe(P, [(0, .46), (1.12, .46)], wt, 48)
        z, r = .95, .6
        lathe(P, [(0, .24), (.17, .24), (.09, .44), (.12, z - .12), (r * .9, z), (r, z + .09), (r * .88, z + .08), (0, z - .02)], mb, 40)
        lathe(P, [(0, z + .06), (r * .9, z + .06)], wt, 36)
        ring(P @ T((0, 0, z + .09)), r, .016, gd, 48)
        lathe(P, [(0, z), (.06, z + .06), (.05, z + .2), (.11, z + .28), (0, z + .42)], gd, 20)
        for i in range(14):
            q = i * math.pi / 7
            x, y = math.cos(q), math.sin(q)
            tube([(.02 * x, .02 * y, 1.36), (.18 * x, .18 * y, 1.52), (.34 * x, .34 * y, 1.36), (.4 * x, .4 * y, 1.02)], .013, fo, P, res=1)
            tube([(.6 * x, .6 * y, 1.03), (.78 * x, .78 * y, .86), (.84 * x, .84 * y, .47)], .014, fo, P, res=1)
    for i, y in enumerate((-5.35, -2.95, -.55, 1.95)):
        column(T((-5.32, y, Z)), 4.6, n, t, .19)
    for x in (-2.8, 5.35):
        column(T((x, 5.28, Z)), 4.6, n, t, .17)
    with group(-4.3, -4.1) as P:
        rug_(P @ T((.1, 0, 0)), n, t, size=(2.3, 2.6))
        sofa(P @ T((-.5, 0, 0)) @ R(90), 2.1, n, t)
        lowtable(P @ T((.45, 0, 0)), n, t)
        sit(P @ T((-.42, .4, -.06)) @ R(90), 0)
        sit(P @ T((-.42, -.4, -.06)) @ R(90), 6)
    nook(-1.75, n, t, 5, 4)
    tableset(-1.5, -2.1, n, t, (90, 270), ((0, 1),))
    doorside(n, t, (), ((1, 2),))
    with group(4.9, 1.25) as P:            # 金のカップの像
        box(P, (0, 0, .4), (.8, .8, .8), mb, .03)
        box(P, (0, 0, .84), (.94, .94, .1), mb, .03)
        cup(P @ T((0, 0, .9)) @ R(35), .62, '#e2b04a', metal=.5)
        for s in (-1, 1):
            plant_(P @ T((0, s * .85, 0)), .8, n)
    with group(1.6, .3):
        chandelier(T((1.6, .3, 3.75)), n, t, g, .85, 3, .9)
    for y in (-4.12, -1.7, .72):           # 窓の上の金の花綱
        tube([(y - .8, -.1, 4.25), (y - .4, -.14, 4.1), (y, -.14, 4.04), (y + .4, -.14, 4.1), (y + .8, -.1, 4.25)], .035, gd, S)
        ball(S @ T((y, -.14, 4.04)), .09, gd, 2)


def pioneer(n, t, g, B, S):
    """17: 未踏の星の1軒目。温室で育てた木を囲み、船から下ろした荷と望遠鏡が並ぶ開拓小屋。"""
    from frontier import CORAL, LILAC, MINT, bulb, spiral
    with group(-4.1, -3.9) as P:            # この星で根づいた、最初のコーヒーの木
        lathe(P, [(0, 0), (1.42, 0), (1.5, .08), (1.5, .42), (1.4, .46), (0, .46)], wood('#a8703f', 'z', .5), 44)
        for z in (.1, .36):
            ring(P @ T((0, 0, z)), 1.505, .025, mat('#8b939d', .35, .9), 60)
        lathe(P, [(0, .4), (1.38, .47), (0, .49)], mat('#8a5f48', .95, var=.2, scale=4, bump=.5), 40)
        Q = P @ T((-.1, .1, .46))
        tree(Q, .86, FRESH)
        for i in range(44):
            a, z = random.uniform(0, 6.283), random.uniform(1.5, 2.55)
            ball(Q @ T((math.cos(a) * .76, math.sin(a) * .76, z)), .065, mat('#e9463a', .35, coat=.5), 2)
        for a, pal in ((-80, MINT), (-30, LILAC), (-130, CORAL), (20, MINT), (190, LILAC)):
            bush(P @ R(a) @ T((1.08, 0, .46)), .24, pal, ['#fff', '#ffe08a'])
        bulb(P @ R(-56) @ T((1.05, 0, .46)), .62, '#7ad8e0', .6 * g)
    tableset(-1.1, .35, n, t, (45, 180, 315))
    nook(-1.6, n, t, 6, 7)
    tableset(-1.5, -2.1, n, t, (90, 270), ((0, 4),))
    doorside(n, t, (), ((1, 2),))
    with group(5.01, 1.2) as P:             # 船の荷箱と、次の星を探す望遠鏡
        w = wood('#c99a62', 'x', .6)
        for x, y, z, s in ((0, .42, 0, .62), (.02, -.3, 0, .56), (.02, .4, .62, .46)):
            box(P, (x, y, z + s / 2), (s, s, s), w, .02)
            boxes([((x + q * s / 2, y, z + s / 2), (.03, s + .02, .07)) for q in (-1, 1)] + [((x, y + q * s / 2, z + e), (s + .03, .03, .07)) for q in (-1, 1) for e in (.05, s - .05)], wood('#8a5636', 'x', .6), P, .006)
        K = P @ T((.02, -.3, .56))
        k, br = mat('#35302d', .5, .6), mat('#c9904a', .25, .95)
        for a in range(3):
            tube([(0, 0, .42), (.2, 0, 0)], .018, k, K @ R(a * 120 + 20), res=1)
        V = K @ T((0, 0, .46)) @ R(205) @ R(62, 'X')
        cyl(V, .075, -.34, .1, br, 24)
        cyl(V, .1, .06, .42, br, 24)
        for z in (-.34, .08, .42):
            ring(V @ T((0, 0, z)), .1 if z > 0 else .078, .014, mat('#2f8f86', .4), 28)
    for x in (-2.75, -2.1, -1.45):          # 棚とカウンターの間に、この星の草を吊るす
        N = B @ T((x, -.35, 3.0))
        tube([(0, 0, .1), (0, 0, .85)], .008, mat('#6b4a32', .8), N)
        lathe(N, [(0, -.16), (.12, -.14), (.17, .02), (0, .02)], mat('#bf6b45', .8), 18)
        bush(N @ T((0, 0, .02)), .22, (MINT, LILAC, CORAL)[round((x + 2.75) / .65)])
    with group(-5.1, 1.85) as P:
        pot(P, .8, None)
        spiral(P @ T((0, 0, .3)), .62, glow=.6 * g)
    bunting((-5.4, 5.45, 3.85), (5.4, 5.45, 3.85), (t['seat'], '#fdf1da', '#2f8f86', '#ffd48a'), .3, 22)
    bunting((-5.45, -5.3, 3.85), (-5.45, 5.3, 3.85), (t['seat'], '#fdf1da', '#2f8f86', '#ffd48a'), .3, 22)


ROOMS = {2: stand, 3: cozy, 4: popular, 5: roastery, 6: diner, 7: paris, 8: tech, 9: union, 10: tatami, 11: neon, 12: orbit, 13: planet_,
         14: galaxy, 15: archive, 16: hall, 17: pioneer}
