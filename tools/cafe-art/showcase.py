"""コレクション棚。買ったスペシャルアイテムを並べる、店に1つの棚。

棚は店の絵に描き込む（店ごとに素材が違う）。品は specials.ITEMS を棚に載る大きさに縮め、1つずつ別の絵
（goods-<光>.webp）にする。画面は、買った品だけを自分の枠に重ねる。
どの店でも棚の形と向きは同じなので、品の絵は光ごとに1組で足りる。正投影なので、枠の場所が違っても絵は変わらない。

棚は -y（手前左）を向く。カメラは右手前から見下ろすので、右の側板は付けず、背板と左の側板だけで支える。
段の間（GAP）は、奥の品のてっぺんが上の板に隠れない高さ、升の幅（PITCH）は隣の品と重ならない幅にしてある。
"""
import math

import kit
from furniture import glow, gold
from kit import *  # noqa: F401,F403

COLS, ROWS = 5, 5
PITCH, GAP, FOOT = .42, .47, .14       # 升の幅、段の間、いちばん下の板の高さ
W, D = COLS * PITCH + .12, .36
BOARD = .035
TOP = FOOT + ROWS * GAP
ROOM = (.35, .29, .305)                  # 品1つが使ってよい幅・奥行き・高さ
FRONT = .03                              # 品の前の端から、棚板の前の端まで
# 棚の足元の真ん中 (x, y, 床の高さ)。ランク1は屋台の左手前の空き地、ほかは奥の角で壁に背をつける
SPOT = {1: (-3.7, -2.95, .06), **{n: (-4.42, 5.33, .16) for n in range(2, 18)}}
LED = (8, 11, 12, 13)                   # 光る縁取りの店（interiors.LIT と同じ）


def slot(i):
    """i 番目の品の、前の端の真ん中が来る所。棚の座標系で、下の段の左端から始まり、左から右へ、いっぱいになったら1つ上の段へ進む。
    上の段ほど後で手に入る品になり、序盤（下の2段）・中盤（次の2段）・編クリアの記念品（いちばん上の段と天板）が、それぞれ続いて並ぶ。
    最後の5つ（管制塔・設計図・盾・王冠・感謝の手紙）は天板の上に飾る。"""
    if i >= COLS * ROWS:
        return -.37 + (i - COLS * ROWS) * .335, -.165, TOP + .07       # 左端の鉢植えをよけるので、升の幅より詰める
    r, c = divmod(i, COLS)
    return (c - (COLS - 1) / 2) * PITCH + .02, FRONT - D / 2, FOOT + r * GAP


def materials(n, t):
    """(枠と板, 背板, 縁)"""
    back = {8: '#7f95a0', 11: '#8d7fc0', 14: '#8f88d0', 15: '#b9a584'}.get(n) or t['wall']
    if n < 5:
        w = wood(('#8a5b3a', '#94603a', '#7a4a30', '#6b3f26')[n - 1], 'x', .5)
        return w, mat(back, .85, var=.05) if n > 1 else wood('#c79a68', 'z', .6), None
    if n in (5, 8, 11):
        return mat(('#2f2d31', '#26323a', '#2a2348')[(5, 8, 11).index(n)], .35, .4, coat=.3), mat(back, .7, var=.04), glow(t, 3.2) if n > 5 else mat('#c57f4e', .28, .65)
    if n in (12, 13):
        return mat('#eef2f6' if n == 12 else '#c57f4e', .25, .1 if n == 12 else .6, coat=.5), mat(back, .6, var=.03), glow(t, 3.2)
    if n == 10:
        return mat('#5a1f18', .22, coat=.8, var=.05), mat(back, .8, var=.04), gold()
    return wood({6: '#5a3a26', 7: '#5a2f28', 9: '#33406b', 14: '#3b3480', 15: '#4a2c1e', 16: '#6b2a52', 17: '#8a5636'}[n], 'x', .3), mat(back, .75, var=.04), gold()


def build(M, n, t, g=1):
    """棚を建てる。M は足元の真ん中。"""
    fr, bk, ed = materials(n, t)
    y = D / 2
    box(M, (0, y - .015, TOP / 2 + .04), (W, .03, TOP - .02), bk, .004)
    boxes([((0, 0, FOOT + i * GAP - BOARD / 2), (W, D, BOARD)) for i in range(ROWS + 1)], fr, M, .008, .04)
    box(M, (-W / 2 - .02, 0, TOP / 2 + .02), (.045, D + .02, TOP + .04), fr, .01)         # 左の側板
    box(M, (W / 2 + .02, y - .03, TOP / 2 + .02), (.045, .06, TOP + .04), fr, .01)         # 右は奥の柱だけ
    box(M, (W / 2 + .02, -y + .03, FOOT / 2), (.045, .06, FOOT), fr, .008)
    box(M, (0, .03, FOOT / 2 - .03), (W, D - .1, FOOT - .06), fr, .01)                      # 台輪
    box(M, (0, -.01, TOP + .035), (W + .16, D + .1, .07), fr, .018)                         # 天板
    if ed:
        rim = boxes([((0, -y - .003, FOOT + i * GAP - BOARD / 2), (W, .012, .016)) for i in range(ROWS)] + [((0, -y - .06, TOP + .035), (W + .16, .012, .022))], ed, M, .002)
        rim.visible_glossy = False
    if n >= 5:              # 上の板の裏に仕込んだ灯り。夜の店でも品がよく見える
        e = mat('#ffe2b4' if n not in LED else '#e8f4ff', .4, emit=9 if n < 8 else 13)
        for i in range(ROWS):
            o = box(M, (0, -y + .05, FOOT + (i + 1) * GAP - BOARD - .006), (W - .1, .045, .01), e, 0)
            o.name, o.visible_glossy = 'led', False         # つやのある床に、灯りの線だけが映るのを避ける
    pot(M @ T((-W / 2 + .3, .02, TOP + .07)), .42, None, col='#bf6b45' if n < 5 else '#efe9dd' if n < 14 else '#e2b04a')


def stock(k, fn, g, roof=True):
    """品 k を、棚の升に載る大きさで、前の端を原点にそろえて作る。roof は、すぐ上に棚板があるか（天板の上の品には無い）。向きは棚の正面（-y）に合わせ、台座の縁を棚板の縁とそろえる。"""
    import props
    props.TURNS.clear()
    old = set(kit.bpy.context.scene.objects)
    fn(g)
    kit.bpy.context.view_layer.update()
    obs = [o for o in kit.bpy.context.scene.objects if o not in old]
    turn(obs, R(-props.TURNS[0] if props.TURNS else 0))
    props.TURNS.clear()
    x, y, z = size(obs)
    s = min(r / (b - a) for r, (a, b) in zip(ROOM, (x, y, z)))
    if roof:        # 斜め上から見るので、奥にある物ほど上の棚板に隠れやすい。どの点も板の前の端より下に見える大きさまで縮める
        import stage
        up = math.tan(math.radians(stage.CAM['elev'])) / math.sin(math.radians(45))
        s = min(s, (GAP - BOARD - up * FRONT) / max(p[2] - z[0] + up * (p[1] - y[0]) for p in points(obs)))
    turn(obs, kit.Matrix.Scale(s, 4) @ T((-(x[0] + x[1]) / 2, -y[0], -z[0])))
    return obs


def turn(obs, M):
    for o in obs:
        if o.parent is None:
            o.matrix_world = M @ o.matrix_world
            if o.type == 'LIGHT':
                o.data.energy *= M.to_scale()[0] ** 2
    kit.bpy.context.view_layer.update()


def points(obs):
    pts = []
    for o in obs:
        if o.type == 'MESH':
            pts += [o.matrix_world @ v.co for v in o.data.vertices]
        elif o.type in ('CURVE', 'FONT'):
            pts += [o.matrix_world @ kit.Vector(c) for c in o.bound_box]
    return pts


def size(obs):
    pts = points(obs)
    return [(min(p[i] for p in pts), max(p[i] for p in pts)) for i in range(3)]
