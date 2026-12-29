"""ランク1の屋台カフェ。原っぱの荷車と、そのまわりの青空の客席。

屋台には壁も屋根も無いので、外から見た姿がそのまま店のすべてになる。別の絵（店内）は作らず、
画面はこの1枚に近づくだけにする。設備・店内の飾り・外の飾りも、全部がこの1枚に同時に並ぶ。
  後ろ（奥の柵ぞい）: 飾りの棚塀、荷車    荷車の左: 復習・クイズ接客、その手前にフロアの飾り
  荷車の右: 抽出・イベント・自動営業を1列に  手前: 入口のマット
設備と店内の飾りの置き場所は interiors.SPOTS[1]。外の飾りは全ランク共通の場所（decor.py・props.py）を空けてある。
荷車や席は group() で作り、設備や歩く人と奥行き順に重ねる（render.fronts）。
"""
import math
import random

import interiors
import kit
import rooms
import showcase
from building import sign
from furniture import chair_, table_
from interiors import free, group
from kit import *  # noqa: F401,F403
from people import person

DECK, PLANK = '#8a5b3a', '#c79a68'
GROUND = T((0, 0, .06 - rooms.Z))      # group() は店内の床の高さで渡してくるので、地面まで下ろす


def cart(M, g):
    """木の荷車と縞の幌。"""
    w, d = 2.9, 1.5
    for sx in (-1, 1):
        for y in (-d / 2 - .06, d / 2 + .06):
            W = M @ T((sx * .95, y, .46)) @ R(90, 'X')
            ring(W, .42, .045, wood('#5c3b27', 'x'), 40)
            ring(W, .42, .02, mat('#c9a24a', .35, .8), 40)
            cyl(W, .08, -.07, .07, mat('#c9a24a', .35, .8), 16)
            for a in range(8):
                tube([(0, 0, 0), (.4 * math.cos(a * .785), .4 * math.sin(a * .785), 0)], .018, wood(DECK, 'x'), W)
    box(M, (0, 0, .62), (w, d, .1), wood('#6b4329', 'x'))
    boxes([((-w / 2 + .1 + i * .207, -d / 2 + .04, 1.0), (.195, .05, .7)) for i in range(14)] + [((-w / 2 + .1 + i * .207, d / 2 - .04, 1.0), (.195, .05, .7)) for i in range(14)], wood('#4f8f86', 'z'), M, .012, .1)
    boxes([((s * (w / 2 - .04), -d / 2 + .15 + i * .2, 1.0), (.05, .19, .7)) for s in (-1, 1) for i in range(7)], wood('#4f8f86', 'z'), M, .012, .1)
    box(M, (0, -.12, 1.39), (w + .3, d + .35, .08), wood('#b98050', 'x', .35), .02)
    sign(M @ T((-w / 2, -d / 2 - .02, 0)), w, 1.02, .46, plate='#fbeed6', col='#7a3f26', w=1.9)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(M, (sx * (w / 2 - .06), sy * (d / 2 - .02), 2.05), (.075, .075, 1.35), wood(DECK, 'z'))
    # 幌（前後へ流す縞の屋根）
    for s in (0, 180):
        awning(M @ R(s), 0, 3.12, w + .5, d / 2 + .42, .42, '#d2583f', '#fdf1da', .27)
    box(M, (0, 0, 3.13), (w + .5, .08, .08), wood(DECK, 'x'))
    espresso(M @ T((-.75, .1, 1.43)), .85)
    cup(M @ T((.0, -.45, 1.43)), .17, seg=18)
    cup(M @ T((.28, -.4, 1.43)) @ R(60), .17, seg=18)
    lathe(M @ T((1.05, -.25, 1.43)), [(0, 0), (.16, 0), (.18, .3), (.12, .36), (0, .36)], glass(), 20)
    for i in range(7):
        ball(M @ T((1.05 + .07 * math.cos(i * 2.2), -.25 + .07 * math.sin(i * 2.2), 1.5 + i * .025)), .06, mat('#c98a45', .6), 2)
    shelf_goods(M @ T((.62, .25, 1.6)), .8, 2, .2, .34)
    person(M @ T((.1, 1.02, 0)), '#fbf4e6', apron='#2f6f64', hair='#5a3420', style='bun')
    for x in (-1.2, 0, 1.2):
        lantern(M @ T((x, -d / 2 - .3, 2.42)), .55, '#ffb765', 1.6 * g)


def guests(x, y, P, angle, looks=()):
    """木箱のテーブルと丸いす。looks は動かない客で、いなければ客が入れ替わる。"""
    t = rooms.THEMES[1]
    table_(P @ R(angle - 60), 1, t)
    for i in range(2):
        chair_(P @ R(angle + i * 180) @ T((0, .74, 0)), 1, t)
        if i < len(looks):
            c, hr, st = looks[i]
            person(P @ R(angle + i * 180) @ T((0, .72, -.22)), c, hair=hr, style=st, sit=True)
        elif not looks:
            free(x, y, angle + i * 180, .72, GROUND.translation.z)


def screen(F):
    """壁の飾り（decor.WALL）を掛ける板塀。何も掛けていなくても、つる花の棚に見えるようにする。"""
    boxes([((-1.2 + (i + .5) * .24, .03, 1.5), (.225, .045, 2.5)) for i in range(10)], wood(PLANK, 'z', .6), F, .01, .12)
    boxes([((s * 1.24, .06, 1.5), (.12, .12, 3.0)) for s in (-1, 1)] + [((0, .02, z), (2.6, .1, .09)) for z in (.35, 2.8)], wood(DECK, 'x', .6), F, .012)
    for i in range(15):         # 上の横木から両脇へ垂れる花
        x = -1.3 + i * 2.6 / 14
        bush(F @ T((x, -.03, 2.86 + random.uniform(-.04, .06))), random.uniform(.15, .21), (GREEN, FRESH)[i % 2], (['#f49ab0', '#fff'], ['#ffd95e', '#fff'])[i % 2])
    for s in (-1, 1):
        for i in range(7):
            bush(F @ T((s * (1.25 + random.uniform(-.05, .05)), -.04, 2.6 - i * .26)), .17 - i * .012, (GREEN, FRESH)[i % 2], ['#f49ab0', '#fff'])
        box(F, (s * .95, -.2, .16), (.9, .32, .3), wood(DECK, 'x', .6), .01)
        for i in range(4):
            bush(F @ T((s * .95 - .32 + i * .21, -.2, .36)), .15, (GREEN, FRESH)[i % 2], ['#ffd95e', '#fff'])


def stall(g):
    interiors.GROUPS.clear()
    interiors.FREE.clear()
    fence((-6, 6), (5.9, 6), .05, '#c7a47c', .6)
    fence((-6, -2.6), (-6, 6), .05, '#c7a47c', .6)
    P = [(-5.8, -2.5), (-5.8, 1.7), (-5.8, 5.8), (-.4, 5.8), (5.6, 5.8)]
    for x, y in P:
        box(T((x, y, 1.5)), (0, 0, 0), (.09, .09, 3.0), wood(DECK, 'z'))
    string_lights([(x, y, 2.95) for x, y in P], 9, .4, 3)
    screen(T((-rooms.A - .06, 3.95, .05)) @ R(90))
    tree(T((-1.7, 5.3, .05)), .95, SAKURA)
    for x, y, s in ((-3.3, 5.4, 1.1), (5.5, 5.2, 1.0)):
        pot(T((x, y, .05)), s, ['#f49ab0', '#fff', '#ffd95e'])

    with group(-.7, 2.0) as M:
        C = M @ GROUND @ T((0, .8, 0))
        cart(C, g)
        person(C @ T((.3, 1.1, 0)), '#fbf4e6', apron='#2f6f64', hair='#5a3420', style='bun')
    with group(-2.75, 3.3) as M:       # 豆の袋
        for x, y, s in ((0, 0, .46), (-.5, .35, .4)):
            N = M @ GROUND @ T((x, y, 0)) @ R(20)
            ball(N @ T((0, 0, s * .8)), s, mat('#c7ab7f', .95, var=.12, scale=14, bump=.5), 3, (1, .8, 1.05))
            ball(N @ T((0, 0, s * 1.75)), s * .3, mat('#c7ab7f', .95), 2)
    with group(-1.95, .15) as M:
        guests(-1.95, .15, M @ GROUND, 45)
    with group(3.4, 5.0) as M:
        guests(3.4, 5.0, M @ GROUND, 60, (('#d9694f', '#5a3a28', 'bun'),))
        parasol(M @ GROUND @ T((-.55, .6, 0)), '#d2583f', '#fdf1da', 1.25, 2.5)
    with group(-5.25, -3.4) as M:
        bicycle(M @ GROUND @ R(90), '#c9543c')
    with group(*showcase.SPOT[1][:2]) as M:        # コレクション棚
        showcase.build(M @ GROUND, 1, rooms.THEMES[1], g)
