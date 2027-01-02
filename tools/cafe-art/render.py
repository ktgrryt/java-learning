"""書き出しの入口。使い方は README.md を参照。"""
import argparse
import json
import math
import os
import random
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import building  # noqa: E402
import decor  # noqa: E402
import grand  # noqa: E402,F401  props.SETS へランク6〜16の設備を足す
import indoor  # noqa: E402,F401  屋外の物を室内向けに作り直した設備
import interiors  # noqa: E402
import kit  # noqa: E402
import network  # noqa: E402
import people  # noqa: E402
import props  # noqa: E402
import rooms  # noqa: E402
import shops  # noqa: E402
import frontier  # noqa: E402
import showcase  # noqa: E402
import specials  # noqa: E402
import stage  # noqa: E402
import stall  # noqa: E402
from kit import T, R  # noqa: E402

# ランク → 光。小物（props）も同じ区分の光で描き、アプリ側もこの対応を使う
LIGHT = {**{i: 'day' for i in range(1, 6)}, 6: 'dusk', 7: 'dusk', **{i: 'night' for i in range(8, 12)}, **{i: 'space' for i in range(12, 17)}, 17: 'dusk'}


def crop(a):
    if a.crop:
        r = kit.bpy.context.scene.render
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_y, r.border_max_x, r.border_min_y = a.crop[0], 1 - a.crop[1], a.crop[2], 1 - a.crop[3]


def surroundings(n, g):
    """店のまわり。戻り値は宇宙のときの背景画像。"""
    s = stage
    if n <= 11:
        s.roads()
        s.lot('grass' if n <= 2 else 'tiles' if n <= 5 else 'stone', {2: 'plain', 6: '#cdbb9f', 7: '#c9b8a4', 8: '#8b939b', 9: '#b9bfca', 10: '#a89a94', 11: '#8f88a0'}.get(n))
        s.verge()
        if n <= 3:
            s.back_village()
        elif n <= 5:
            s.back_town(g)
        elif n == 6:
            s.back_town(g, True)
        elif n == 7:
            s.back_city(g, lit=.55)
        elif n == 8:
            s.back_city(g * .8, ('#39454f', '#2f3a48', '#43505a', '#36424f', '#2f3a48', '#39454f'), .42, 'mix', (9, 14, 12, 10, 15, 12), ('#5ff0d8', '#4aa8ff'), '#16242c', TEALISH)
        elif n == 9:
            s.back_city(g * .8, ('#5d6a86', '#4d5a78', '#6a7692', '#56627e', '#4d5a78', '#5d6a86'), .5, 'mix', (8, 12, 10, 9, 13, 10), None, '#1a2640')
        elif n == 10:
            s.back_city(g * .8, ('#6a4f6e', '#54486e', '#7a5a68', '#5d4c70', '#54486e', '#6a4f6e'), .5, 'mix', (8, 12, 10, 9, 13, 10), ('#ff8a5a', '#ff5a9a', '#ffd05a'), '#241d38', kit.SAKURA)
        else:
            s.back_city(g * .8, ('#3f3560', '#332c52', '#4a3d6a', '#3a315a', '#332c52', '#3f3560'), .42, 'glass', (10, 15, 13, 11, 16, 13), ('#ff6ad5', '#7ab8ff', '#a97aff'), '#1a1630', kit.VIOLET)
        s.street_props(g)
        return None
    if n == 12:
        s.deck()
        s.lot('stone', '#c3c9d0', bed='#8b9199', lip=.02)
        s.planet((-13.5, -14.5), 13.5, 'earth')
        s.planet((11.2, 5.6), 1.0, 'moon')
        return s.space_back(3, ('#070b22', '#1f3a78', '#2a6f9f'))
    if n == 13:
        s.deck('#b5704f', '#c98563', '#ffb06a', 'rock')
        s.lot('stone', '#c99a7d', bed='#8d6a55', lip=.02)
        s.planet((11.0, 5.0), 1.9, 'ice')
        s.planet((-11.8, 6.3), .8, 'moon')
        rk = kit.mat('#a85a3c', .9, var=.2, scale=2, bump=.6)
        for x, y, r in ((-7, -2.6, .5), (-6.9, 3.6, .7), (3.9, 7.0, .6), (6.9, 5.2, .45), (-1, 7.1, .5)):
            o = kit.ball(T((x, y, 0)), r, rk, 2, (1.2, .9, .8))
        return s.space_back(5, ('#1c0d1e', '#7a2f3a', '#d0784a'))
    if n == 14:
        s.deck('#5a5290', '#7068a8', '#b08aff', 'rock')
        s.lot('stone', '#8f88bd', bed='#5f5990', lip=.02)
        s.planet((11.0, 4.6), 1.7, 'gas')
        return s.space_back(9, ('#0f0a2e', '#6a2f9a', '#2f7fc0'), 1200)
    if n == 15:
        s.deck('#46587a', '#5d7096', '#5af0e0', 'rock')
        s.lot('stone', '#8793a8', bed='#5a6478', lip=.02)
        s.planet((-11.4, 5.2), 1.3, 'gold')
        return s.space_back(12, ('#061a2a', '#1f6f7f', '#8a6a3a'), 1000)
    if n == 17:
        return frontier.surroundings(g)
    s.deck('#efe6d6', '#f7f0e2', '#ffd98a', 'marble')
    s.lot('stone', '#eadfc9', bed='#b5a98f', lip=.02)
    s.planet((11.4, 5.2), 1.2, 'gold')
    return s.space_back(21, ('#241648', '#8a4f9e', '#f0b060'), 1500)


TEALISH = kit.TEAL


def one_shop(n, a):
    kit.reset(n * 11)
    lt = LIGHT[n]
    stage.config(a.samples, a.scale, transparent=n >= 12)
    stage.camera()
    g = stage.lights(lt)['glow']
    back = surroundings(n, g)
    getattr(shops, 'shop%d' % n)(g)
    stage.spill(lt)
    props.LIGHT = lt
    for k in a.put.split(','):   # 確認用: 小物をその場に置いて一緒に描く
        if k:
            (decor.ITEMS.get(k) or props.SETS[k])[0](g)
    crop(a)
    if a.what == 'relief':
        return relief('shop-%02d' % n, a)
    if a.what == 'folk':
        return folk('shop-%02d' % n)
    if a.what == 'touch':
        return touch('shop-%02d' % n, a)
    if a.what == 'doorway':
        return doorway(n, a)
    if a.what == 'seats':
        return covers(n, a, os.path.join(a.out, 'shop-%02d.webp' % n))
    if a.what == 'shelf':
        shelf_close(n)
        p = os.path.join(a.work, 'shelf-%02d.png' % n)
        stage.render(p)
        return stage.finish(p, os.path.join(a.out, 'shelf-%02d.webp' % n), light=lt, part=CLOSE)
    p = os.path.join(a.work, 'shop-%02d.png' % n)
    stage.render(p)
    dst = os.path.join(a.out, 'shop-%02d.webp' % n)
    stage.finish(p, dst, back, tilt=n <= 11, light=lt)
    if n == 1 and not a.put:        # 屋台は外から見た絵に設備も並ぶので、ここで荷車と席を切り出す
        fronts(n, a, dst)
        covers(n, a, dst)


RISE = 70      # relief の赤の1目盛りは 1/70。車道は敷地より低いので 0.2 足してあり、3.4 の高さまで入る。画面側の LEVEL と同じ値


def shoot(path, build, samples, width):
    """場の全部の物を1つの材質にして、色を変えずに描く。build が None なら材質はそのまま。行は上から下の順で返す。"""
    import numpy as np
    b = kit.bpy
    sc = b.context.scene
    b.context.view_layer.material_override = None
    if build:
        m = b.data.materials.new('relief')
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        t.links.new(build(t), t.nodes.new('ShaderNodeOutputMaterial').inputs[0])
        b.context.view_layer.material_override = m
    sc.cycles.use_denoising = sc.cycles.use_adaptive_sampling = False
    sc.view_settings.view_transform, sc.view_settings.look, sc.view_settings.exposure = 'Raw', 'None', 0
    sc.render.image_settings.color_depth = '16'
    sc.cycles.samples, sc.cycles.filter_width = samples, width
    stage.render(path)
    im = b.data.images.load(path, check_existing=False)
    im.colorspace_settings.name = 'Non-Color'
    w, h = im.size
    v = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(v)
    b.data.images.remove(im)
    os.remove(path)
    return v.reshape(h, w, 4)[::-1]


def height(t):
    pos, sep, up, k, e = (t.nodes.new('ShaderNode' + n) for n in ('NewGeometry', 'SeparateXYZ', 'Math', 'Math', 'Emission'))
    up.operation, up.inputs[1].default_value = 'ADD', .2
    k.operation, k.inputs[1].default_value = 'MULTIPLY', RISE / 255
    # 自分で光る水晶には影を落とさない。細かな面ごとに日なたと日陰が入れ替わり、影が黒い点々に見える
    who, far = t.nodes.new('ShaderNodeObjectInfo'), t.nodes.new('ShaderNodeMath')
    far.operation, far.inputs[1].default_value = 'MULTIPLY_ADD', -999
    t.links.new(pos.outputs['Position'], sep.inputs[0])
    t.links.new(sep.outputs[2], up.inputs[0])
    t.links.new(who.outputs['Object Index'], far.inputs[0])
    t.links.new(up.outputs[0], far.inputs[2])
    t.links.new(far.outputs[0], k.inputs[0])
    t.links.new(k.outputs[0], e.inputs[0])
    return e.outputs[0]


def white(t):
    d = t.nodes.new('ShaderNodeBsdfDiffuse')
    d.inputs[0].default_value = 1, 1, 1, 1
    return d.outputs[0]


def sun_only():
    """日光だけを残す。空と、店や街の灯りは消す。"""
    sc = kit.bpy.context.scene
    n = sc.world.node_tree.nodes['Background']
    for l in list(n.inputs[1].links):
        sc.world.node_tree.links.remove(l)
    n.inputs[1].default_value = 0
    for o in sc.objects:
        if o.type == 'LIGHT':
            o.data.energy = math.pi if o.name == 'sun' else 0
    sc.cycles.max_bounces = 0


def lie(z, sun, lt):
    """高さと日光の絵を、relief の赤と緑の値にする。"""
    import numpy as np
    from PIL import Image, ImageFilter
    # 敷石のすき間の底まで拾うと、そこだけ影がずれて筋になる。2画素より細いすき間は、まわりの高さで埋める
    top = Image.fromarray(np.clip(z * 255 + .5, 0, 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    # 敷石の目地や縁石の角のような細い筋まで日陰に数えると、影に白い線が入る。日向を1画素ぶん広げて埋める
    sun = np.clip(sun / math.cos(math.radians(stage.LIGHTS[lt]['rot'][0])), 0, 1)
    lit = Image.fromarray((sun * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(.6))
    return np.asarray(top), (np.round(np.asarray(lit) / 17) * 17).astype(np.uint8)


def relief(name, a):
    """いま場にある物の、画素ごとの高さ(赤)と日の当たり方(緑)。人の影を物の形に沿って曲げるのに画面が使う。

    赤の目盛りは RISE。日陰と、影が届かないほど高い所は両方 0 にして、ファイルを小さくする。緑は、地面と比べた日光の強さ。
    もう日陰の所や日に背を向けた面では、人の影が重なっても暗くならない。"""
    import numpy as np
    from PIL import Image, ImageFilter
    p = os.path.join(a.work, 'relief-%s.png' % name)
    at = shoot(p, height, 1, .01)          # 縁で高さが混ざらないよう、1画素1点だけを見る
    z, off = at[:, :, 0], (at[:, :, 0] <= 0) & (at[:, :, 3] > .5)          # off は光る水晶と、足場の裏
    sun_only()
    out = np.zeros((*z.shape, 3), np.uint8)
    out[:, :, 0], out[:, :, 1] = lie(z, shoot(p, white, 16, 1.2)[:, :, 0], LIGHT[int(name[-2:])])
    off = np.asarray(Image.fromarray((off * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    out[(out[:, :, 1] == 0) | (out[:, :, 0] > 252) | off] = 0
    Image.fromarray(out).save(os.path.join(a.out, 'relief-%s.webp' % name), lossless=True, quality=100, method=6)


def casts(lt, a):
    """設備と飾りの relief。並びは props・decor のシートと同じ。

    赤と緑は relief と同じで、赤が 0 の所は品が無い所、1 は人の影を受けない所。青は、その品が平らな床に落とす影の濃さ（品に隠れた分も描く）。
    画面はこれを使って、品の影を壁や棚の形に沿って曲げ、もう日陰の所では二重に暗くしない。"""
    import numpy as np
    from PIL import Image, ImageFilter
    gear = [k for t in GEAR.values() for k in t]
    for kind, sets in (('props', {k: props.SETS[k] for k in INTERIOR + gear}), ('decor', decor.ITEMS)):
        at = art(os.path.join(a.out, 'art.js'))[kind][lt]
        look = np.asarray(Image.open(os.path.join(a.out, '%s-%s.webp' % (kind, lt))).convert('RGBA'))
        dst = os.path.join(a.out, 'relief-%s-%s.webp' % (kind, lt))
        only = a.only.split(',') if a.only else None
        sheet = np.asarray(Image.open(dst).convert('RGB')).copy() if only and os.path.exists(dst) else np.zeros((*look.shape[:2], 3), np.uint8)
        props.LIGHT = lt
        seen, blind = [], []
        for k, (fn, base, *floor) in sets.items():
            if only and k not in only:
                continue
            sx, sy, X, Y, w, h, _ = at[k]
            kit.reset(sum(map(ord, k)))
            stage.config(1, 1, True)
            stage.camera()
            fn(stage.lights(lt)['glow'])
            kit.bpy.context.view_layer.update()
            if k in gear:
                stand(k)
                floor = [rooms.Z]
            r = kit.bpy.context.scene.render
            r.use_border = r.use_crop_to_border = True
            r.border_min_x, r.border_max_x = X / stage.W, (X + w) / stage.W
            r.border_min_y, r.border_max_y = 1 - (Y + h) / stage.H, 1 - Y / stage.H
            p = os.path.join(a.work, 'cast-%s-%s.png' % (lt, k))

            def fit(v):      # 端数で1画素大きさが違うことがある
                out = np.zeros((h, w, 4), np.float32)
                v = v[:h, :w]
                out[:v.shape[0], :v.shape[1]] = v
                return out
            z = fit(shoot(p, height, 1, .01))
            sun_only()
            cell = np.zeros((h, w, 3), np.uint8)
            cell[:, :, 0], cell[:, :, 1] = lie(z[:, :, 0], fit(shoot(p, white, 16, 1.2))[:, :, 0], lt)
            body = z[:, :, 3] > .5
            cell[~body] = 0
            cell[body & ((cell[:, :, 1] == 0) | (cell[:, :, 0] > 252) | (cell[:, :, 0] < 2))] = 1, 0, 0
            if floor != [None] and not (lt == 'space' and floor and floor[0] < 0):
                for o in kit.bpy.context.scene.objects:
                    o.visible_camera = False
                stage.catcher(floor[0] if floor else .075, lt)
                sun_only()
                dark = fit(shoot(p, None, 48, 1.5))[:, :, 3]
                # 影の濃さは、描いてある絵の影に合わせる
                now = look[sy:sy + h, sx:sx + w].astype(np.float32)
                near = np.asarray(Image.fromarray((body * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
                deep = (dark > .96) & ~near & (now[:, :, :3].max(2) < 80)
                soft = np.asarray(Image.fromarray((np.clip(dark, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))) / 255
                if deep.sum() > 60:
                    seen.append(float(np.median(now[:, :, 3][deep])))
                    cell[:, :, 2] = np.round(soft * seen[-1] / 6) * 6
                else:
                    blind.append((slice(sy, sy + h), slice(sx, sx + w), soft))
                print('cast', lt, k, round(seen[-1]) if seen else '-', int(deep.sum()), flush=True)
            sheet[sy:sy + h, sx:sx + w] = cell
        for y, x, soft in blind:      # 影が見えていない品は、ほかの品の濃さの真ん中に合わせる
            sheet[y, x, 2] = np.round(soft * float(np.median(seen or [80])) / 6) * 6
        Image.fromarray(sheet).save(dst, lossless=True, quality=100, method=6)


def seats(n, a):
    """店の絵はそのままで、席の切り出し（seats-NN.webp）だけをやり直す。"""
    one_shop(n, a) if n == 1 else one_room(n, a)


FOLK = os.path.join(HERE, 'folk.json')          # folk が書き出す、絵に描き込まれた人


def folk(name):
    """店の絵に描き込まれていて動かない人（店の人・ソファ席の客など）の場所を folk.json へ書く。押すと喋るようにするため。

    1人は、舞台での [頭の x, 頭の y, 足元の y, 誰か]。誰かは、画面側がその人のセリフを選ぶのに使う（web/cafe-talk.js の CAST。who を参照）。物や壁の陰で顔も胸も見えない人は入れない。"""
    kit.bpy.context.view_layer.update()
    sc, deps = kit.bpy.context.scene, kit.bpy.context.evaluated_depsgraph_get()
    toward = sc.camera.matrix_world.to_3x3() @ kit.Vector((0, 0, 1))       # カメラのある向き（正投影なので、どこでも同じ）
    rows = []
    for M, s, sit, staff, shirt, style in people.DRAWN:
        head, big = M @ kit.Vector((0, 0, 1.5 * s)), s * M.to_scale()[0]        # 外観の窓の奥の人は、M ごと縮めてある
        see = 0
        for dx, dz in ((0, 0), (0, .12), (-.08, .05), (.08, .05), (0, -.1), (-.08, -.35), (0, -.35), (.08, -.35)):
            side = sc.camera.matrix_world.to_3x3() @ kit.Vector((dx * big, dz * big, 0))
            at = head + side + toward * .32 * big
            for _ in range(8):          # ガラスは透けて見える
                hit, where, _n, _i, o, _m = sc.ray_cast(deps, at, toward)
                if not hit or not clear(o):
                    break
                at = where + toward * .01
            see += not hit
        if see < 3:
            continue
        x, y = stage.project(*head)
        if 0 < x < stage.W and 0 < y < stage.H:
            rows.append([round(x), round(y), round(stage.project(*(M @ kit.Vector((0, 0, .25 * s if sit else 0))))[1]), who(staff, shirt, style, rows)])
    out = json.load(open(FOLK)) if os.path.exists(FOLK) else {}
    out[name] = rows
    with open(FOLK, 'w') as f:
        f.write('{\n%s\n}\n' % ',\n'.join('  "%s": %s' % (k, json.dumps(out[k])) for k in sorted(out)))
    print('人', name, len(rows), '/', len(people.DRAWN), flush=True)
    people.DRAWN.clear()


TOUCH = os.path.join(HERE, 'touch.json')        # touch が書き出す、押すと動く物の場所
LEAST = 60                                      # 見えている所がこの画素数より狭い物は、押しにくいので入れない


def number(t):
    """物ごとの番号（pass_index の 1/1000）を色にする。"""
    info, k, e = (t.nodes.new('ShaderNode' + n) for n in ('ObjectInfo', 'Math', 'Emission'))
    k.operation, k.inputs[1].default_value = 'DIVIDE', 1000
    t.links.new(info.outputs['Object Index'], k.inputs[0])
    t.links.new(k.outputs[0], e.inputs[0])
    return e.outputs[0]


def touch(name, a):
    """店の絵に描き込まれた木・街灯など（kit.TOUCH）の形を touch-….webp へ切り出し、場所を touch.json へ書く。押すと動くようにするため。

    店の絵は描き直さない。赤は見えている所、緑はその物の形のうち、手前の物に隠れている所。画面は赤の所の絵を写して揺らし、
    緑の所には描かない（葉が、手前にある屋根の上へはみ出さない）。"""
    import numpy as np
    from PIL import Image, ImageDraw
    b = kit.bpy
    sc = b.context.scene
    grouped = {o for g in interiors.GROUPS for o in g[2]} if name == 'shop-01' else set()      # 切り出して重ねる家具の飾りは、店の絵を揺らしても隠れたまま
    items = [(kind, parts) for kind, parts in kit.TOUCH if kind != 'leaf' and not grouped & set(parts)]
    for o in sc.objects:
        o.pass_index = 0
        if clear(o):                # ガラスの向こうの木も押せる
            o.hide_render = True
    for i, (_kind, parts) in enumerate(items):
        for o in parts:
            o.pass_index = i + 1
    sc.render.film_transparent = True
    b.context.view_layer.update()

    v = shoot(os.path.join(a.work, 'touch-%s.png' % name), number, 1, .01)
    ids = np.round(v[:, :, 0] * 1000 * (v[:, :, 3] > .5)).astype(int)
    deps = b.context.evaluated_depsgraph_get()
    flat = np.array([stage.project(*p) for p in ((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1))])      # 正投影なので、4点で決まる
    cells = []
    for i, (kind, parts) in enumerate(items):
        ys, xs = np.nonzero(ids == i + 1)
        if len(xs) < LEAST:
            continue
        x0, y0, x1, y1 = max(0, xs.min() - 12), max(0, ys.min() - 12), min(stage.W, xs.max() + 13), min(stage.H, ys.max() + 13)
        whole = Image.new('L', (int(x1 - x0), int(y1 - y0)))
        pen = ImageDraw.Draw(whole)
        for o in parts:
            e = o.evaluated_get(deps)
            me = e.to_mesh()
            at = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get('co', at)
            at = at.reshape(-1, 3) @ np.array(o.matrix_world)[:3, :3].T + np.array(o.matrix_world)[:3, 3]
            at = flat[0] + at @ (flat[1:] - flat[0]) - (x0, y0)
            for f in me.polygons:
                pen.polygon([tuple(at[j]) for j in f.vertices], fill=255)
            e.to_mesh_clear()
        seen = ids[y0:y1, x0:x1] == i + 1
        cell = np.zeros((*seen.shape, 3), np.uint8)
        cell[:, :, 0], cell[:, :, 1] = seen * 255, (np.asarray(whole) > 0) * ~seen * 255
        cells.append((kind, int(x0), int(y0), cell))
    # 高い物から順に、棚へ並べるように詰める
    x = y = tall = 0
    spots = {}
    for i in sorted(range(len(cells)), key=lambda i: -cells[i][3].shape[0]):
        h, w = cells[i][3].shape[:2]
        if x + w > 1024 and x:
            x, y, tall = 0, y + tall, 0
        spots[i], x, tall = (x, y), x + w, max(tall, h)
    rows = [[kind, *spots[i], X, Y, c.shape[1], c.shape[0]] for i, (kind, X, Y, c) in enumerate(cells)]
    dst = os.path.join(a.out, 'touch-%s.webp' % name)
    if rows:
        sheet = np.zeros((y + tall, max(r[1] + r[5] for r in rows), 3), np.uint8)
        for r, (_k, _x, _y, c) in zip(rows, cells):
            sheet[r[2]:r[2] + r[6], r[1]:r[1] + r[5]] = c
        Image.fromarray(sheet).save(dst, lossless=True, quality=100, method=6)
    elif os.path.exists(dst):
        os.remove(dst)
    with open(os.path.join(a.work, 'touch-%s.json' % name), 'w') as f:       # 何本か同時に動かしても、書き込みがぶつからない
        json.dump(rows, f)
    print('触れる物', name, len(rows), '/', len(items), flush=True)


def touchable(a):
    """押すと動く物の場所。今回切り出していない絵の分は touch.json から引き継ぐ。"""
    out = json.load(open(TOUCH)) if os.path.exists(TOUCH) else {}
    for f in os.listdir(a.work):
        if re.match(r'touch-.*\.json$', f):
            out[f[6:-5]] = json.load(open(os.path.join(a.work, f)))
    with open(TOUCH, 'w') as f:
        f.write('{\n%s\n}\n' % ',\n'.join('  "%s": %s' % (k, json.dumps(out[k])) for k in sorted(out) if out[k]))
    return out


def door_box(n):
    """店の扉の、舞台での [左, 上, 右, 下]。"""
    wide, tall, z, _two = DOORS[n]
    x, y = stage.project(FOOT_[n][1] - shops.CC / 2, FOOT_[n][2] + shops.CC / 2, z)     # 角を落とした面の中央
    k = stage.W / stage.CAM['ortho']
    return x - wide / 2 * k, y - tall * k * math.cos(math.radians(stage.CAM['elev'])), x + wide / 2 * k, y


def doorway_box(n):
    """入口の絵（door-NN.webp）の、舞台での [左, 上, 幅, 高さ]。"""
    b = door_box(n)
    x, y = math.floor(b[0]) - 3, math.floor(b[1]) - 3
    return x, y, math.ceil(b[2]) + 3 - x, math.ceil(b[3]) + 3 - y


def doorway(n, a):
    """扉が開くときの絵。上に「板を外した入口から見える店内」、下に「ガラスの透けた板だけ」を、2倍の細かさで並べる。

    店の絵から扉を切り取って回すと、ガラス越しに見える店内まで板に張り付いて動いてしまう。店内の絵の不透明な所は、
    閉まった扉が見えている範囲。屋根の先のように扉の手前にある物は抜いてあり、開いた扉や人がその上へ出ない。"""
    import numpy as np
    from PIL import Image, ImageDraw
    b, lt = kit.bpy, LIGHT[n]
    sc = b.context.scene
    leaf = [parts for kind, parts in kit.TOUCH if kind == 'leaf'][-1]       # 隣の家の扉は、店より先に作ってある
    X, Y, w, h = doorway_box(n)
    pad = 48                                    # にじみは、まわりの明るさも拾う
    r = sc.render
    r.resolution_percentage = FINE * 100
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x = (X - pad) / stage.W, (X + w + pad) / stage.W
    r.border_min_y, r.border_max_y = 1 - (Y + h + pad) / stage.H, 1 - (Y - pad) / stage.H
    p = os.path.join(a.work, 'door-%02d.png' % n)
    inner = (pad * FINE, pad * FINE, (pad + w) * FINE, (pad + h) * FINE)

    # 板を外した入口。床板の端が見えないよう、敷居を渡す
    low = building.RAISED.get(n, .27) + .012
    at = T((FOOT_[n][1] - shops.CC / 2, FOOT_[n][2] + shops.CC / 2, 0)) @ R(45)
    sill = kit.box(at, (0, .2, low / 2), (DOORS[n][0] + .1, .42, low), kit.wood('#4a3020', 'x'), .01)
    for o in leaf:
        o.hide_render = True
    stage.render(p)
    stage.finish(p, p + '.webp', light=lt, part=FINE, quality=100)
    room = Image.open(p + '.webp').convert('RGB').crop(inner)
    # 板だけ。ほかの物は写さないが、影と照り返しは残す
    sill.hide_render = True
    for o in leaf:
        o.hide_render = clear(o)
    cam = [o for o in sc.objects if o not in leaf and o.visible_camera]
    for o in cam:
        o.visible_camera = False
    r.film_transparent = True
    stage.render(p)
    board = np.asarray(stage.tone(Image.open(p).convert('RGBA'), lt).crop(inner)).astype(np.float32)
    # 閉まった扉が見えている範囲
    for o in cam:
        o.visible_camera = True
    for o in leaf:
        o.hide_render = False
    for o in sc.objects:
        o.pass_index = 1 if o in leaf else 0
    v = shoot(p, number, 16, 1.2)
    seen = Image.fromarray((np.clip(v[:, :, 0] * 1000, 0, 1) * 255).astype(np.uint8)).crop(inner)
    around = seen.point(lambda v: 255 if v > 250 else 0)
    ImageDraw.floodfill(around, (0, 0), 128)
    seen = Image.composite(seen, Image.new('L', seen.size, 255), around.point(lambda v: 255 if v == 128 else 0))      # 外とつながらない所は、板の継ぎ目のすき間なので埋める
    # 板は正面だけを使う（上の面は、回すと形が合わない。段に隠れている下の端も要らない）
    box = [(v - o) * FINE for v, o in zip(door_box(n), (X, Y, X, Y))]
    my, mx = np.mgrid[:h * FINE, :w * FINE] + .5
    tall = np.nonzero((np.asarray(seen) > 128).any(1))[0]
    face = (mx > box[0]) & (mx < box[2]) & (my > max(box[1], tall[0])) & (my < min(box[3], tall[-1] + 1))
    board[~face] = 0
    # ガラス。閉まっているときの店の絵と明るさが揃うよう、色を薄く重ねる
    pane = face & (board[:, :, 3] < 20)
    look = pane & (np.asarray(seen) > 250)
    shut = Image.open(os.path.join(HERE, '..', '..', 'web', 'cafe', '2x', 'shop-%02d.webp' % n)).convert('RGB').crop((X * FINE, Y * FINE, (X + w) * FINE, (Y + h) * FINE))
    was, now = np.median(np.asarray(shut)[look], 0), np.median(np.asarray(room)[look], 0)
    for thick in np.arange(.15, .6, .05):       # なるべく薄い色で
        haze = (was - (1 - thick) * now) / thick
        if haze.min() >= 0 and haze.max() <= 255:
            break
    board[pane] = [*np.clip(haze, 0, 255), thick * 255]
    board = Image.fromarray(board.astype(np.uint8))
    room.putalpha(seen)
    out = Image.new('RGBA', (w * FINE, h * FINE * 2))
    out.paste(room, (0, 0))
    out.paste(board, (0, h * FINE))
    out.save(os.path.join(a.out, 'door-%02d.webp' % n), quality=90, method=6)
    os.remove(p + '.webp')
    print('入口', n, out.size, flush=True)


def who(staff, shirt, style, rows):
    """見た目 → 人の印。b0・b1 は店の人、g0〜g7 は interiors.LOOKS の順の客。外観の窓に見える、どれでもない人は、まだいない番号にする。"""
    if staff:
        return 'b0' if style == 'bun' else 'b1'
    looks = [i for i, (c, _h, st) in enumerate(interiors.LOOKS) if (c, st) == (shirt, style)]
    taken = [q[3] for q in rows]
    return 'g%d' % (looks or [i for i in range(len(interiors.LOOKS)) if 'g%d' % i not in taken])[0]


def clear(o):
    """透けて見える物（ガラスなど）か。"""
    ms = [m.material for m in o.material_slots if m.material]
    return bool(ms) and all('glass' in m.name.lower() for m in ms)


def both(n, a):
    """外観と店内の両方。人（folk）と、押すと動く物（touch）を調べるとき。"""
    one_shop(n, a)
    if n > 1:
        one_room(n, a)


def shelf(n, a):
    """コレクション棚に寄ったときの絵。"""
    a.scale = CLOSE
    one_shop(n, a) if n == 1 else one_room(n, a)


def reliefs(n, a):
    one_shop(n, a)
    if n > 1:
        one_room(n, a)


# 外観の建物の広さ (左の壁x, 右の壁x, 手前の壁y, 奥の壁y)。shops.py の Plan と同じ値
FOOT_ = {2: (-4.1, 2.3, -2.3, 4.1), 3: (-3.9, 2.3, -2.3, 3.9), 4: (-4.9, 2.3, -2.3, 4.9), **{n: (-5.0, 2.3, -2.3, 5.0) for n in (5, 6, 7, 8, 9, 11)},
         10: (-4.7, 2.2, -2.2, 4.7), 12: (-4.4, 2.3, -2.3, 4.4), 13: (-4.4, 2.3, -2.3, 4.4), 14: (-4.6, 2.3, -2.3, 4.6), 15: (-4.8, 2.3, -2.3, 4.8), 16: (-4.9, 2.3, -2.3, 4.9), 17: (-5.0, 2.3, -2.3, 5.0)}
# 扉 (幅, 高さ, 敷居の高さ, 両開きか)。shops.py の door() と同じ値。画面はこの枠の中だけで扉を開け、人を出入りさせる
DOORS = {2: (1.15, 2.15, .1, 0), 3: (1.15, 2.15, .1, 0), 4: (1.2, 2.2, .08, 0), 5: (1.35, 2.3, .08, 1), 6: (1.35, 2.35, .08, 1), 7: (1.35, 2.3, .08, 1), 8: (1.6, 2.6, .06, 1),
         9: (1.45, 2.6, .08, 1), 10: (1.45, 2.4, .08, 1), 11: (1.6, 2.45, .06, 1), 12: (1.4, 2.35, .06, 1), 13: (1.4, 2.3, .06, 1),
         14: (1.4, 2.3, .06, 1), 15: (1.4, 2.3, .06, 1), 16: (1.5, 2.4, .02, 1), 17: (1.35, 2.3, .08, 1)}
ROOM = (-rooms.A - .2, rooms.A, -rooms.A, rooms.A + .2)


def nearer(n):
    """外観の世界 → 店内の世界。(倍率, 移動x, 移動y)。

    家具と人を並べるため、部屋は外観の建物より広く作ってある。街をそのまま描くと、入った途端に
    建物だけが膨らんで見えるので、街のほうを同じ倍率で大きくして、建物の跡へ部屋をぴったり納める。
    画面側も同じ値で近づく（art.js の enter）。"""
    if n == 1:      # 屋台は外も中も同じ1枚（stall.py）
        return 1, 0, 0
    f = FOOT_[n]
    k = (ROOM[1] - ROOM[0]) / (f[1] - f[0])
    return round(k, 4), round(ROOM[1] - k * f[1], 4), round(ROOM[2] - k * f[2], 4)


def bring_nearer(n):
    """いま場にある街を nearer() のとおりに大きくする。"""
    k, x, y = nearer(n)
    M = T((x, y, 0)) @ kit.Matrix.Scale(k, 4)
    for o in kit.bpy.context.scene.objects:
        if o.parent is None and movable(o):
            o.matrix_world = M @ o.matrix_world
            if o.type == 'LIGHT':
                o.data.energy *= k * k
    kit.bpy.context.view_layer.update()


def one_room(n, a):
    """店内。外観と同じ街並み・光の中に、屋根を外した部屋を置く（ランク1の屋台には無い）。"""
    if n == 1:
        sys.exit('ランク1は屋台なので店内の絵はありません。shop 1 を描いてください')
    kit.reset(n * 11)
    lt = LIGHT[n]
    stage.config(a.samples, a.scale, transparent=n >= 12)
    stage.camera()
    g = stage.lights(lt)['glow']
    back = surroundings(n, g)
    if n == 2:      # 敷石は店と一緒に描いているので、店内でも敷く
        shops.ground2()
    bring_nearer(n)
    rooms.room(n, g)
    rooms.lights(lt)
    stage.spill(lt)
    props.LIGHT = lt
    for k in a.put.split(','):   # 確認用: 設備をその場に置いて一緒に描く
        if k:
            old = set(kit.bpy.context.scene.objects)
            (decor.ITEMS.get(k) or props.SETS[k])[0](g)
            kit.bpy.context.view_layer.update()
            if k not in decor.ITEMS:
                stand(k, old, n)
    crop(a)
    if a.what == 'relief':
        return relief('room-%02d' % n, a)
    if a.what == 'folk':
        return folk('room-%02d' % n)
    if a.what == 'touch':
        return touch('room-%02d' % n, a)
    if a.what == 'seats':
        return covers(n, a, os.path.join(a.out, 'room-%02d.webp' % n))
    if a.what == 'shelf':
        shelf_close(n)
        p = os.path.join(a.work, 'shelf-%02d.png' % n)
        stage.render(p)
        return stage.finish(p, os.path.join(a.out, 'shelf-%02d.webp' % n), light=lt, part=CLOSE)
    p = os.path.join(a.work, 'room-%02d.png' % n)
    stage.render(p)
    dst = os.path.join(a.out, 'room-%02d.webp' % n)
    stage.finish(p, dst, back, tilt=n <= 11, light=lt)
    if not a.put:
        fronts(n, a, dst)
        covers(n, a, dst)


def fronts(n, a, src):
    """床に立つ家具を1つずつ切り出す。画面はこれを設備・人と奥行き順に重ねるので、家具が設備の手前にも置ける。

    色は描き上がった店内の絵から取り、形だけをここで描く。位置は work/front-NN.json へ。"""
    from PIL import Image
    sc = kit.bpy.context.scene
    room = Image.open(src).convert('RGBA')
    stage.config(16, a.scale, True)
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    kit.bpy.context.view_layer.update()
    every = [o for o in sc.objects if o.type in ('MESH', 'CURVE', 'FONT')]
    ims, at = [], {}
    for i, (x, y, obs) in enumerate(interiors.GROUPS):
        mine = set(obs)
        for o in every:
            o.hide_render = o not in mine
        P = [stage.project(*(o.matrix_world @ kit.Vector(c))) for o in obs if o.type != 'LIGHT' for c in o.bound_box]
        b = [max(0, math.floor(min(q[0] for q in P)) - 2), max(0, math.floor(min(q[1] for q in P)) - 2),
             min(stage.W, math.ceil(max(q[0] for q in P)) + 2), min(stage.H, math.ceil(max(q[1] for q in P)) + 2)]
        r = sc.render
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = b[0] / stage.W, b[2] / stage.W, 1 - b[3] / stage.H, 1 - b[1] / stage.H
        p = os.path.join(a.work, 'front.%d.png' % os.getpid())
        stage.render(p)
        m = Image.open(p).getchannel('A')
        os.remove(p)
        q = m.point(lambda v: 255 if v > 5 else 0).getbbox()
        if not q:
            continue
        x0, y0 = round(b[0] * a.scale) + q[0], round(b[1] * a.scale) + q[1]
        m = m.crop(q)
        if a.fine:
            now = art(a.now)['fronts'][str(n)][i]
            ims.append((now, same_place(room, now[2:6], (m, x0, y0))))
            continue
        im = room.crop((x0, y0, x0 + m.width, y0 + m.height))
        im.putalpha(m)
        k = str(i)
        ims.append((k, im))
        at[k] = [round(x0 / a.scale), round(y0 / a.scale), im.width, im.height, round(stage.project(x, y, 0)[1])]
    if a.fine:      # いまのシートと同じ並びのまま、縦横2倍にする
        im = Image.new('RGBA', (1400 * FINE, max(q[1] + q[5] for q, _ in ims) * FINE))
        for q, c in ims:
            im.paste(c, (q[0] * FINE, q[1] * FINE))
        save_layer(im, os.path.join(a.out, 'front-%02d.webp' % n))
        return
    im, pos = pack(ims, 1400)
    save_layer(im, os.path.join(a.out, 'front-%02d.webp' % n))
    json.dump([[*pos[k], *v] for k, v in at.items()], open(os.path.join(a.work, 'front-%02d.json' % n), 'w'))


def seated(M, kind, k=1.0, cup=True, sp=False):
    """席の客。M は椅子の原点、k は腰の下ろし具合（0 なら立ち姿）。荷物は足元へ下ろし、買ったカップ（cup）を持つ。"""
    if sp:
        return people.astronaut(M @ T((0, -.1 * k, -.22 * k)), SUITS[kind], sit=k, cupheld=cup)
    d = dict(PEOPLE[kind], cupheld=cup)
    if k > .3:
        d['bag'] = None
    people.person(M @ T((0, 0, -.22 * k)), sit=k, **d)


SEATS = os.path.join(HERE, 'seats.json')        # paths が書き出す、客が入れ替わる席と道。ランク → [interiors.FREE の項, …, 行きの道, 帰りの道]


def table_of(n):
    """その店の、道が引けた席。間取りを変えたのに paths をやり直していなければ止める。"""
    rows = json.load(open(SEATS))[str(n)]
    now = [json.loads(json.dumps(q)) for q in interiors.FREE]
    for q in rows:
        assert not now or q[:5] in now, 'ランク%d の席が seats.json と違います。先に render.py paths %d を実行してください' % (n, n)
    return rows


def paths(ns, a):
    """客が入れ替わる席への道を引き直し、seats.json に書く。置かれうる設備と飾りは、全部あるものとしてよける。"""
    import numpy as np
    import walkways
    keep = os.path.join(a.work, 'gear.npz')       # 設備の分は、--keep なら前の回のものを使う
    masks = dict(np.load(keep)) if a.keep and os.path.exists(keep) else {}
    fresh = not masks
    sizes = {}

    def look(key, build, z):
        if not fresh:
            return
        kit.reset(7)
        build()
        kit.bpy.context.view_layer.update()
        masks[key] = masks.get(key, False) | walkways.shadow(kit.bpy.context.scene.objects, z + .12, z + 1.7)
    for k in stands(16):
        def build():
            props.SETS[k][0](1)
            kit.bpy.context.view_layer.update()
            stand(k)
            x, y, _ = extent(kit.bpy.context.scene.objects)
            sizes[k] = round(x[1] - x[0], 2), round(y[1] - y[0], 2)
        look(k, build, rooms.Z)
    if fresh:
        with open(SIZES, 'w') as f:
            f.write('{\n%s\n}\n' % ',\n'.join('  "%s": %s' % (k, json.dumps(v)) for k, v in sizes.items()))
    for k, v in decor.ITEMS.items():
        if v[1] is decor.FLOOR:
            look('floor', lambda: v[0](1), rooms.Z)
        elif v[1] in (decor.SIGN, decor.SEAT, decor.YARD):
            look('yard', lambda: v[0](1), .06)
    for k in INTERIOR:
        if k != 'hedge':
            look('yard', lambda: props.SETS[k][0](1), .06)
    np.savez_compressed(keep, **masks)
    out = json.load(open(SEATS)) if os.path.exists(SEATS) else {}
    for n in ns:
        kit.reset(n * 11)
        g = stage.lights(LIGHT[n])['glow']
        if n == 1:
            shops.shop1(g)
        else:
            rooms.room(n, g)
        kit.bpy.context.view_layer.update()
        z = .06 if n == 1 else rooms.Z
        full = walkways.shadow(kit.bpy.context.scene.objects, z + .12, z + 1.7)
        for t, m in masks.items():
            if t == 'yard':
                full |= m if n == 1 else False
                continue
            if t == 'floor':
                was = decor.FLOOR
                now = interiors.SPOTS[n].get(t, was)
            elif t in stands(n):
                was, now = SPOTS[track(t)], spot(t, n)[0]
            else:
                continue
            full |= walkways.moved(m, now[0] - was[0], now[1] - was[1])
        floor = walkways.Floor(full, (-.35, 1.45) if n == 1 else (1.3, 1.95), .45 if n == 1 else 2.15)
        rows = []
        for (x, y), turn, far, up, stand_ in interiors.FREE:
            q = math.radians(turn)
            way = floor.seat(x - far * math.sin(q), y + far * math.cos(q), turn, stand_)
            print('席', n, (x, y), turn, way or '道が無い', flush=True)
            if way:
                rows.append([[x, y], turn, far, up, stand_, *way])
        out[str(n)] = rows
        if a.put:       # 確認用: ふさがった升目と道
            from PIL import Image
            im = np.full((*full.shape, 3), 255, np.uint8)
            im[full] = 90, 90, 90
            for i, w in enumerate(rows):
                for c, way in ((0, [floor.counter] + w[5]), (2, [w[5][-1]] + w[6])):
                    for p, r_ in zip(way, way[1:]):
                        for f in np.linspace(0, 1, 60):
                            u, v = (walkways.cell(p[j] + (r_[j] - p[j]) * f) for j in (0, 1))
                            im[u, v] = (220, 60, 60) if c == 0 else (60, 60, 220)
            Image.fromarray(im.transpose(1, 0, 2)[::-1]).resize((484, 484), 0).save(os.path.join(a.work, 'paths-%02d.png' % n))
    with open(SEATS, 'w') as f:
        f.write('{\n%s\n}\n' % ',\n'.join('  "%s": [\n%s\n  ]' % (n, ',\n'.join('    ' + json.dumps(q) for q in out[n])) for n in sorted(out, key=int)))


def covers(n, a, src):
    """客が入れ替わる席（interiors.FREE）ごとに、座った人より手前に来る家具（机のふち・椅子の背など）を切り出す。
    画面は 家具 → 座った人 → これ の順に重ねる。色の取り方と --fine の扱いは fronts() と同じ。"""
    from PIL import Image, ImageChops, ImageFilter
    seats, sp = table_of(n), LIGHT[n] == 'space'
    sc = kit.bpy.context.scene
    room = Image.open(src).convert('RGBA')
    bodies = []
    for (x, y), turn, far, up, stand, *_ in seats:
        old = set(sc.objects)
        for kind in range(len(SUITS if sp else PEOPLE)):
            seated(T((x, y, interiors.Z + up)) @ R(turn) @ T((0, far, 0)), kind, 0 if stand else 1, sp=sp)
        bodies.append([o for o in sc.objects if o not in old])
    kit.bpy.context.view_layer.update()
    sc.render.use_border = sc.render.use_crop_to_border = True
    sc.render.film_transparent = True
    every = [o for o in sc.objects if o.type in ('MESH', 'CURVE', 'FONT')]
    p = os.path.join(a.work, 'cover.%d.png' % os.getpid())

    def alpha(b, show, hold):
        for o in every:
            o.hide_render, o.is_holdout = o not in show and o not in hold, o in hold
        r = sc.render
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = b[0] / stage.W, b[2] / stage.W, 1 - b[3] / stage.H, 1 - b[1] / stage.H
        stage.render(p)
        return Image.open(p).getchannel('A')
    ims, at = [], []
    for i, (((x, y), *_), body) in enumerate(zip(seats, bodies)):
        k = next(k for k, g in enumerate(interiors.GROUPS) if g[:2] == (x, y))
        P = [stage.project(*(o.matrix_world @ kit.Vector(c))) for o in body for c in o.bound_box]
        b = [math.floor(min(q[0] for q in P)) - 2, math.floor(min(q[1] for q in P)) - 2, math.ceil(max(q[0] for q in P)) + 2, math.ceil(max(q[1] for q in P)) + 2]
        near = alpha(b, set(interiors.GROUPS[k][2]), set(body))
        m = ImageChops.multiply(near, alpha(b, set(body), set()).point(lambda v: 255 if v > 127 else 2 * v))
        w = 5 if a.fine else 3          # 体の輪郭には、後ろの家具が細い線になって残る。それだけを落とす
        m = ImageChops.darker(m, m.filter(ImageFilter.MinFilter(w)).filter(ImageFilter.MaxFilter(w + 2)))
        # 体の輪郭ちょうどで切ると、画面で重ねたときに体のふちがはみ出して線に見える。手前の家具の分だけ少し外へ広げる
        m = ImageChops.lighter(m, ImageChops.darker(near, m.filter(ImageFilter.MaxFilter(w + 2)).filter(ImageFilter.MaxFilter(w))))
        s = [round(v * a.scale) for v in b]
        im = room.crop((s[0], s[1], s[0] + m.width, s[1] + m.height))
        im.putalpha(m)
        ims.append((str(i), im))
        at.append([*b[:2], round(m.width / a.scale), round(m.height / a.scale), k])
    os.remove(p)
    if a.fine:
        now = art(a.now)['seats'][str(n)]
        out = Image.new('RGBA', (600 * FINE, max(q[1] + q[5] for q in now) * FINE))
        for q, (_, im) in zip(now, ims):
            out.paste(im, (q[0] * FINE, q[1] * FINE))
        save_layer(out, os.path.join(a.out, 'seats-%02d.webp' % n))
        return
    im, pos = pack(ims, 600)
    save_layer(im, os.path.join(a.out, 'seats-%02d.webp' % n))
    json.dump([[*pos[str(i)], *v] for i, v in enumerate(at)], open(os.path.join(a.work, 'seats-%02d.json' % n), 'w'))


FINE = 2        # 寄ったときに使う絵（web/cafe/2x）の細かさ


def same_place(im, box, mask=None):
    """いまの絵の box（舞台での x, y, 幅, 高さ）と同じ範囲を、FINE 倍の絵から切り出す。mask は (形, 左, 上)。"""
    from PIL import Image
    x, y, w, h = (v * FINE for v in box)
    out = im.crop((x, y, x + w, y + h))
    if mask:
        m = Image.new('L', (w, h))
        m.paste(mask[0], (mask[1] - x, mask[2] - y))
        out.putalpha(m)
    return out


def thumb(n, a):
    """歩みの一覧に並べる、店だけを切り抜いた小さな絵。"""
    from PIL import Image
    kit.reset(n * 11)
    stage.config(max(24, a.samples // 2), a.scale, True, (480, 440))
    # 背の高い店は少し引いて、煙突や後光の先まで入れる
    # 屋台は敷地いっぱいに席があるので、柵の端まで入れる
    stage.camera(*((17.2, (-1.0, 1.0, 4.3)) if n in (5, 7, 16) else (17.4, (-.6, 1.5, 2.6)) if n == 1 else (15.5, (-1.0, 1.0, 3.6))))
    g = stage.lights('day' if n <= 11 or n == 17 else 'space')['glow']
    if n == 1:
        g = 1
    # 店から離れて立つ物は枠の端で切れるので、この絵では置かない
    skip = lambda *_, **__: None
    if n == 2:
        shops.pavers = skip
    if n >= 14:
        shops.tree = shops.crystal = stage.streetlamp = skip
    getattr(shops, 'shop%d' % n)(g)
    far_floor()
    p = os.path.join(a.work, 'thumb-%02d.png' % n)
    stage.render(p)
    Image.open(p).save(os.path.join(a.out, 'thumb-%02d.webp' % n), quality=82, method=6)


def site(k, a):
    """ランク17の店を建てている途中の絵（frontier.site の3つの段階）。成長記録のカードに出す。"""
    from PIL import Image
    kit.reset(17 * 11)
    stage.config(a.samples, .8 * a.scale, True)
    stage.camera()
    g = stage.lights('dusk')['glow']
    back = frontier.surroundings(g)
    frontier.site(k, g)
    stage.spill('dusk')
    p = os.path.join(a.work, 'site-17-%d.png' % k)
    stage.render(p)
    stage.finish(p, p[:-3] + 'webp', back, tilt=False, light='dusk')
    im = Image.open(p[:-3] + 'webp').convert('RGB')
    w, h = im.size
    im.crop((int(w * .1), int(h * .05), int(w * .9), int(h * .85))).resize((960, 540), Image.LANCZOS).save(os.path.join(a.out, 'site-17-%d.webp' % k), quality=84, method=6)


def far_floor():
    """入口より手前の床にある飾り（象嵌など）を消す。小さな絵では宙に浮いて見える。"""
    import bpy
    from mathutils import Vector
    bpy.context.view_layer.update()
    for o in [o for o in bpy.data.objects if o.type in ('MESH', 'CURVE')]:
        c = [o.matrix_world @ Vector(q) for q in o.bound_box]
        if max(q.z for q in c) < .4 and min(q.x - q.y for q in c) > 4.5:
            bpy.data.objects.remove(o)


def net(level, a):
    network.globe(2 ** level, a, level)


def save_layer(im, path):
    """透明な絵の保存。見えないほど薄い画素を捨てると、大きさが半分以下になる。"""
    import numpy as np
    from PIL import Image
    p = np.asarray(im.convert('RGBA')).copy()
    p[p[:, :, 3] < 7] = 0
    Image.fromarray(p).save(path, quality=82, method=6, alpha_quality=75)


def save_cast(im, name, lt, a, wide, tall, abreast=1):
    """人の絵を、見た目1つごとに1枚（name-光-番号.webp）へ分けて保存する。wide × tall が1人ぶん、横に abreast 人が並ぶ。

    全員を1枚にすると、1人を描くだけでも展開後64MBの絵が丸ごと要り、画面がカクつく（2026-12・利用者の指摘）。"""
    for k in range(im.width // wide * (im.height // tall)):
        x, y = k % abreast * wide, k // abreast * tall
        save_layer(im.crop((x, y, x + wide, y + tall)), os.path.join(a.out, '%s-%s-%d.webp' % (name, lt, k)))


def fade_right(im, cell, start=88):
    """長い影が升目の右端で四角く切れないよう、端へ向けて薄くする（体は start より左に収まる）。"""
    import numpy as np
    from PIL import Image
    p = np.asarray(im.convert('RGBA')).copy()
    x = np.arange(p.shape[1]) % cell
    k = np.clip((cell - 3 - x) / (cell - 3 - start), 0, 1)
    p[:, :, 3] = (p[:, :, 3] * k[None, :]).astype('uint8')
    return Image.fromarray(p)


def pack(items, width):
    """棚に詰める簡単な並べ方。items: [(名前, 画像)] → (シート, {名前: (x, y)})"""
    from PIL import Image
    items = sorted(items, key=lambda q: -q[1].height)
    x = y = row = 0
    pos = {}
    for k, im in items:
        if x + im.width > width:
            x, y, row = 0, y + row + 2, 0
        pos[k] = (x, y)
        x += im.width + 2
        row = max(row, im.height)
    out = Image.new('RGBA', (width, y + row))
    for k, im in items:
        out.paste(im, pos[k])
    return out, pos


# 店内の設備。1系統に1か所あり、並びはランク1〜16。web/cafe-scene.js の TRACKS と同じ内容にする
GEAR = {k: v.split() for k, v in dict(
    sales='mat menuboard grindstand espressobar roaster pos cupstatue flagroaster airboard globe holosign goldcup cloudtower orrery hourglass altar',
    cups='mugs handmill brew barseats kitchen mobile delivery robot smartkitchen lab orbitroaster planetbrew cluster sunball singularity omega',
    chapter='stampdesk dripstand pastry livestage longtable beancrates packline catering festbar ferris summit roundtable galaxybar musicbox portal genesis',
    tips='tipjar cookies latte cakes flight school vipseat concierge sofa champagne chest trophy oracle starbar wisdom throne',
    review='refill memoboard shelfcase herbs siphon journal bell archive clock library bookcase memroaster neural corridor memory immortal',
    auto='warmpot selfbar kiosk brewline checkout server forecast control vending autocafe grid aicore cloudcore dronedock quantum eternalai').items()}
INTERIOR = 'pots planters hedge lights lamps topiary arch cats'.split()
# 系統 → 絵のシートを描くときの置き場所。店の中での場所は、画面が interiors.place() のぶんだけずらす
SPOTS = dict(review=(-4.3, 3.6), tips=(-3.95, -.1), sales=(-1.75, -3.7), cups=(.0, 2.9), auto=(4.2, 2.9), chapter=(3.7, -1.2))

# 系統 → 品の正面の向き（0 = 手前左の壁、90 = 手前右の壁の方）。店の壁と家具は斜めに見えるので、
# 品も必ず壁と平行に置く。1点だけカメラの方を向けると、そこだけ浮いて見える
FACE = dict(review=90, tips=90, sales=0, cups=0, auto=0, chapter=0, tipjar=0, cookies=0, latte=0, cakes=0)
SIZES = os.path.join(HERE, 'gear.json')      # 設備の幅と奥行き（render.py paths が書く）。寄せて置くのに使う
# 系統の置き場所に立てない品 → 置き場所と奥行きの基準点。入口の敷物は、来た人が上を歩くので奥の物として扱う
AWAY = dict(mat=((3.97, -3.97), (3.2, -3.2)))


def spot(k, n=0):
    """その設備を置く場所と、奥行きの基準点。n はランク（間取りごとに置き場所が違う）。0 は絵のシートの、共通の置き場所。"""
    t = track(k)
    p = interiors.place(n, t, GEAR[t].index(k) + 1, *json.load(open(SIZES))[k]) if n and k not in AWAY else SPOTS[t]
    return AWAY.get(k, (p, p))


def track(k):
    return next(t for t in GEAR if k in GEAR[t])


def stands(n):
    """席への道を引くときによける設備。店のランクまでの品だけを見る（それより上の品も置けるが、道はよけない）。"""
    return [k for t in GEAR.values() for k in t[:n] if k not in AWAY]


def extent(obs):
    """置いた品の [最小, 最大] を x, y, z の順に。"""
    pts = [q for o in obs for q in points(o)]
    return [[f(q[i] for q in pts) for f in (min, max)] for i in range(3)]


def points(o):
    """物の角の座標。"""
    if o.type == 'MESH':
        return [o.matrix_world @ v.co for v in o.data.vertices]
    if o.type in ('CURVE', 'FONT'):
        return [o.matrix_world @ kit.Vector(c) for c in o.bound_box]
    return []


# 人（身長およそ1.65）と並んで不自然にならない大きさ。品は実寸で作ってあるので、変えるものだけ書く
SCALE = dict(mat=1.28, globe=.72, goldcup=.8, hourglass=.85, genesis=.88, orrery=1.25, airboard=1.15, holosign=1.2, pos=1.1, siphon=1.05,
             library=.86, corridor=.92)


def movable(o):
    return o.type != 'CAMERA' and not (o.type == 'LIGHT' and o.data.type == 'SUN')


def stand(k, keep=(), n=0):
    """設備を壁と平行に向け、その系統の置き場所の中央へ移す。絵のシートは共通の置き場所（n=0）で描き、画面側がランクごとにずらす。"""
    obs = [o for o in kit.bpy.context.scene.objects if o not in keep]
    turn = 0 if k in AWAY or not props.TURNS else FACE.get(k, FACE[track(k)]) - props.TURNS[0]
    props.TURNS.clear()
    for o in obs:
        if o.parent is None and movable(o):
            o.matrix_world = R(turn) @ o.matrix_world
    kit.bpy.context.view_layer.update()
    x, y, z = extent(obs)
    size = SCALE.get(k, 1)
    M = T((*spot(k, n)[0], rooms.Z)) @ kit.Matrix.Scale(size, 4) @ T((-sum(x) / 2, -sum(y) / 2, -z[0]))
    for o in obs:
        if o.parent is None and movable(o):
            o.matrix_world = M @ o.matrix_world
    kit.bpy.context.view_layer.update()


def one_prop(lt, a):
    gear = [k for t in GEAR.values() for k in t]
    sheet(lt, a, 'props', {k: props.SETS[k] for k in INTERIOR + gear}, gear)


def one_decor(lt, a):
    """店の飾り（コインで買う物）。"""
    sheet(lt, a, 'decor', decor.ITEMS)


def art(dst):
    """いまの art.js の中身。"""
    if not os.path.exists(dst):
        return {}
    s = re.sub(r'/\*.*?\*/|window.CAFE_ART =|;\s*$', '', open(dst, encoding='utf-8').read(), flags=re.S)
    return json.loads(re.sub(r'^( *)([\w]+):', r'\1"\2":', s, flags=re.M).replace("'", '"'))


def sheet(lt, a, kind, sets, gear=()):
    """小物を1つずつ影つきで描き、1枚にまとめる。位置は work/<kind>-<光>.json へ。"""
    from PIL import Image
    ims, at = [], {}
    only = a.only.split(',') if a.only else None
    if only and not a.fine:        # 描き直さない品は、いまのシートからそのまま切り出す
        now = Image.open(os.path.join(a.out, '%s-%s.webp' % (kind, lt))).convert('RGBA')
        was = art(os.path.join(a.out, 'art.js'))[kind][lt]
    props.LIGHT = lt
    for k, (fn, base, *floor) in sets.items():
        if a.put and k not in a.put.split(','):
            continue
        if only and k not in only:
            if a.fine:
                continue
            b = was[k]
            ims.append((k, now.crop((b[0], b[1], b[0] + b[4], b[1] + b[5]))))
            at[k] = b[2:]
            continue
        p = os.path.join(a.work, 'prop-%s-%s.png' % (lt, k))
        kit.reset(sum(map(ord, k)))
        stage.config(a.samples, a.scale, True)
        stage.camera()
        g = stage.lights(lt)['glow']
        fn(g)
        kit.bpy.context.view_layer.update()
        if k in gear:
            stand(k)
            base, floor = spot(k)[1], [rooms.Z]
        if k in gear or k in decor.INSIDE:
            rooms.lights(lt)
        if a.fine and any(m.name.startswith('glass') and m.users for m in kit.bpy.data.materials):      # 透ける割合は粒を消す処理が効かず、少ない点数では砂のようにざらつく
            kit.bpy.context.scene.cycles.samples = max(a.samples, 96)
        xs, ys = [], []
        sx, sy = stage.shadow_dir(lt)
        for o in kit.bpy.context.scene.objects:
            if o.type in ('MESH', 'CURVE', 'FONT'):
                for c in o.bound_box:
                    v = o.matrix_world @ kit.Vector(c)
                    for q in (v, kit.Vector((v.x + sx * v.z, v.y + sy * v.z, 0))):   # 影の伸びる先も含める
                        X, Y = stage.project(*q)
                        xs.append(X)
                        ys.append(Y)
        if floor != [None] and not (lt == 'space' and floor and floor[0] < 0):      # 壁に掛ける物と足場の外に浮く物は、影を受ける床が無い
            stage.catcher(floor[0] if floor else .075, lt)
        stage.spill(lt)
        pad = 14 if lt == 'day' else 40
        b = [max(0, min(xs) - pad), max(0, min(ys) - pad), min(stage.W, max(xs) + pad), min(stage.H, max(ys) + pad)]
        r = kit.bpy.context.scene.render
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = b[0] / stage.W, b[2] / stage.W, 1 - b[3] / stage.H, 1 - b[1] / stage.H
        if not (a.keep and os.path.exists(p)):
            stage.render(p)
        im = stage.layer(Image.open(p), lt, a.scale)
        if a.fine:      # 1品ずつ別の絵にする。店に並んでいる品だけを読めば済む
            stagewide = Image.new('RGBA', (stage.W * FINE, stage.H * FINE))
            stagewide.paste(im, (math.floor(b[0] * FINE), math.floor(b[1] * FINE)))
            save_layer(same_place(stagewide, art(a.now)[kind][lt][k][2:6]), os.path.join(a.out, '%s-%s-%s.webp' % (kind, lt, k)))
            continue
        n = im.getchannel('A').point(lambda v: 255 if v > 5 else 0).getbbox()
        im = im.crop(n)
        ims.append((k, im))
        X, Y = stage.project(base[0], base[1], 0)
        at[k] = [round(math.floor(b[0]) + n[0] / a.scale), round(math.floor(b[1]) + n[1] / a.scale), im.width, im.height, round(Y)]
    if a.fine:
        return
    im, pos = pack(ims, 2048)
    save_layer(im, os.path.join(a.out, '%s-%s.webp' % (kind, lt)))
    json.dump({k: [*pos[k], *v] for k, v in at.items()}, open(os.path.join(a.work, '%s-%s.json' % (kind, lt)), 'w'))


CLOSE = 5       # コレクション棚へ寄ったときの絵（shelf-NN・goods-光）の細かさ。舞台の1に、この画素数を使う


def foot(n):
    """棚の足元の真ん中の、舞台での位置。"""
    return stage.project(*showcase.SPOT[n])


def frame(b):
    """舞台の [左, 上, 右, 下] だけを描く。"""
    r = kit.bpy.context.scene.render
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = b[0] / stage.W, b[2] / stage.W, 1 - b[3] / stage.H, 1 - b[1] / stage.H


def shelf_box(n):
    """棚に寄ったときの絵の範囲。棚の四方に、まわりの店へなじませる余白を付ける。"""
    x, y, z = showcase.SPOT[n]
    w, d = showcase.W / 2 + .1, showcase.D / 2 + .05
    P = [stage.project(x + i * w, y + j * d, z + k) for i in (-1, 1) for j in (-1, 1) for k in (0, showcase.TOP + .1)]
    return [math.floor(min(p[0] for p in P)) - 60, math.floor(min(p[1] for p in P)) - 40, math.ceil(max(p[0] for p in P)) + 60, math.ceil(max(p[1] for p in P)) + 40]


def shelf_close(n):
    """いま場にある店から、棚のまわりだけを細かく描く。棚の手前に重なる家具や照明は隠す。"""
    b = shelf_box(n)
    core = b[0] + 90, b[1] + 40, b[2] - 90, b[3] - 40        # 端に少し掛かるだけの物は残す（隠すと、余白で半分だけ透けて見える）
    kit.bpy.context.view_layer.update()       # 作ったばかりの物の大きさを、測れるようにする
    here = stage.project(*showcase.SPOT[n][:2])[1]
    for x, y, obs in interiors.GROUPS:
        if (x, y) == showcase.SPOT[n][:2] or stage.project(x, y)[1] <= here:
            continue
        P = [stage.project(*q) for o in obs if o.type != 'LIGHT' for q in points(o)]
        if P and min(p[0] for p in P) < core[2] and max(p[0] for p in P) > core[0] and min(p[1] for p in P) < core[3] and max(p[1] for p in P) > core[1]:
            for o in obs:
                o.hide_render = True
    frame(b)


def goods(lt, a):
    """コレクション棚に並ぶ品。自分の升に立たせて1つずつ、棚に落ちる影ごと描く。位置は棚の足元から測る。"""
    from PIL import Image
    ims, at = [], {}
    only = a.only.split(',') if a.only else None
    if only:        # 描き直さない品は、いまのシートからそのまま切り出す
        now = Image.open(os.path.join(a.out, 'goods-%s.webp' % lt)).convert('RGBA')
        was = art(os.path.join(a.out, 'art.js'))['goods'][lt]
    n = {'day': 4, 'dusk': 7, 'night': 9, 'space': 14}[lt]
    x, y, z = showcase.SPOT[n]
    M, o0 = T((x, y, z)), foot(n)
    for i, k in enumerate(ITEMS):
        if a.put and k not in a.put.split(','):
            continue
        if only and k not in only:
            b = was[k]
            ims.append((k, now.crop((b[0], b[1], b[0] + b[4] * CLOSE, b[1] + b[5] * CLOSE))))
            at[k] = b[2:]
            continue
        p = os.path.join(a.work, 'goods-%s-%s.png' % (lt, k))
        kit.reset(sum(map(ord, k)))
        stage.config(a.samples, CLOSE * a.scale, True)
        stage.camera()
        g = stage.lights(lt)['glow']
        rooms.lights(lt)
        stage.spill(lt)
        props.LIGHT = lt
        showcase.build(M, n, rooms.THEMES[n], g)
        for o in kit.bpy.context.scene.objects:
            if o.type in ('MESH', 'CURVE'):
                if o.name.startswith('led'):
                    o.visible_camera = False
                else:
                    o.is_shadow_catcher = True
        obs = showcase.stock(k, specials.ITEMS[k][0], g, i < showcase.COLS * showcase.ROWS)
        showcase.turn(obs, M @ T(showcase.slot(i)))
        P = [stage.project(*q) for o in obs for q in points(o)]
        b = [math.floor(min(q[0] for q in P)) - 6, math.floor(min(q[1] for q in P)) - 6, math.ceil(max(q[0] for q in P)) + 14, math.ceil(max(q[1] for q in P)) + 6]
        frame(b)
        if not (a.keep and os.path.exists(p)):
            stage.render(p)
        im = stage.layer(Image.open(p), lt, CLOSE * a.scale)
        # 切り出しの端数の丸めで1画素ずれることがある。画面は at の大きさで切り出すので、ぴったりにそろえる
        im = im.crop((0, 0, round((b[2] - b[0]) * CLOSE * a.scale), round((b[3] - b[1]) * CLOSE * a.scale)))
        ims.append((k, im))
        at[k] = [round(b[0] - o0[0], 2), round(b[1] - o0[1], 2), b[2] - b[0], b[3] - b[1]]
    im, pos = pack(ims, 1400)
    save_layer(im, os.path.join(a.out, 'goods-%s.webp' % lt))
    json.dump({k: [*pos[k], *v] for k, v in at.items()}, open(os.path.join(a.work, 'goods-%s.json' % lt), 'w'))


ICON, ICON_COLS = 160, 8
# スペシャルアイテムの品。並びは CafeCatalog と同じで、コレクション棚の左下から上の段へ向かう並びにもなる
ITEMS = ('drip_statue tamper stampbook luckycoin madeleine megaphone rushbell boostblend truck holecake '
         'mapboard invitation toolbox droplet pigeon goldencoin notebook lifetrophy chochin conductor ooroaster pipeline threads hq triblend ctltower blueprint appshield crown thanks').split()
# 買い物の画面に出す品。名前は props.SETS と specials.ITEMS のもの。ここに無い品は、画面では絵文字のまま出る
ICONS = [k for t in GEAR.values() for k in t] + ITEMS


def icons(a):
    """買い物の画面に出す品の絵。店に置く物と同じ形を、1つずつ枠いっぱいに描く。"""
    if 'decor' in a.ids:
        icon_sheet(a, list(decor.ITEMS), decor.ITEMS, 'decor-icons')
    else:
        icon_sheet(a, ICONS, {**specials.ITEMS, **props.SETS}, 'icons')


def icon_sheet(a, names, sets, name):
    import numpy as np
    from PIL import Image
    rows = -(-len(names) // ICON_COLS)
    out = Image.new('RGBA', (ICON * ICON_COLS, ICON * rows))
    only = a.only.split(',') if a.only else None
    if only:
        out.paste(Image.open(os.path.join(a.out, name + '.webp')).convert('RGBA'), (0, 0))
    e, r2 = math.radians(stage.CAM['elev']), math.sqrt(2)
    props.LIGHT = 'day'
    for n, k in enumerate(names):
        if a.put and k not in a.put.split(','):
            continue
        if only and k not in only:
            continue
        fn, base, *floor = sets[k]
        kit.reset(sum(map(ord, k)))
        stage.config(a.samples, 1, True, (ICON, ICON))
        g = stage.lights('day')['glow']
        fn(g)
        kit.bpy.context.view_layer.update()
        us, vs = [], []
        for o in kit.bpy.context.scene.objects:
            if o.type == 'MESH':
                pts = [o.matrix_world @ v.co for v in o.data.vertices]
            elif o.type in ('CURVE', 'FONT'):
                pts = [o.matrix_world @ kit.Vector(c) for c in o.bound_box]
            else:
                continue
            us += [(q.x + q.y) / r2 for q in pts]
            vs += [math.sin(e) * (q.y - q.x) / r2 + math.cos(e) * q.z for q in pts]
        u, v = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2
        stage.camera(max(max(us) - min(us), max(vs) - min(vs)) * 1.13, (u / r2, u / r2, v / math.cos(e)))
        if floor != [None]:
            stage.catcher(floor[0] if floor else .075)
        p = os.path.join(a.work, 'icon-%s.png' % k)
        if not (a.keep and os.path.exists(p)):
            stage.render(p)
        q = np.asarray(stage.layer(Image.open(p), 'day')).astype(np.float32)
        t = np.minimum(np.arange(ICON), np.arange(ICON)[::-1]) / (ICON * .055)      # 影が枠で切れないよう、端だけ薄くする
        t = np.clip(t, 0, 1)
        q[:, :, 3] *= t[None, :] * t[:, None]
        out.paste(Image.fromarray(q.astype(np.uint8)), (n % ICON_COLS * ICON, n // ICON_COLS * ICON))
    save_layer(out, os.path.join(a.out, name + '.webp'))


# ------------------------------------------------------------------ 人・車・コイン

PEOPLE = [
    dict(shirt='#d9694f', pants='#46506b', hair='#3a2720', style='short', bag='pack', top='hoodie'),
    dict(shirt='#f0b94a', pants='#5b6f8f', hair='#6b3f22', style='long', skirt='#3f7f86', bag='#a3522f'),
    dict(shirt='#4f86a8', pants='#c4a878', hair='#20191a', style='short', skin='#c98d62', top='stripe'),
    dict(shirt='#7f8c5a', pants='#5a4038', hair='#b06a34', style='pony', scarf='#c9543c', top='jacket'),
    dict(shirt='#5f9a6a', pants='#3a3f4c', hair='#c99a50', style='bob', bag='pack', skin='#f3c9a4', top='jacket'),
    dict(shirt='#7a6ab0', pants='#2f3442', hair='#1f1a1c', style='bun', skirt='#d98aa0', skin='#a86f48'),
    dict(shirt='#39455f', pants='#6b5a4c', hair='#8d8a88', style='short', hat='#c98a3c', bag='#5a3420', top='jacket'),
    dict(shirt='#e88f9a', pants='#4f6f9a', hair='#4a2c1e', style='bob', hat='#f0d9a8', cap='beanie', s=.82, top='hoodie'),
]
SUITS = ['#e8743b', '#4fa3d9', '#e2b04a', '#d95a8a']
DIRS = (90, 180, 270, 0, 225, 45)      # +x, +y, -x, -y, 店へ入る, 店から出る
POSES = people.FRAMES + 1               # 歩き12コマ ＋ 立ち止まった姿
# 体と影は別のシートにする。体の絵に影を焼き込むと、すれ違う人の体の上へ影がかぶって透けて見える
CELL, FOOT, CK = (84, 136), (42, 116), 1.5      # 体。小さく写るので、画面の1.5倍の細かさで描いておく
SCELL, SFOOT, SK = (200, 72), (36, 52), .75     # 影。右へ長く伸びる。ぼけているので粗くてよい
CARS = [('#d9543c', None, 'mini'), ('#f0b93f', '#fff6e2', 'mini'), ('#3f8f88', '#fff6e2', 'mini'), ('#7a4c30', None, 'van'), ('#e9ecee', None, 'mini')]
CCELL, CFOOT = (320, 250), (130, 165)
VCELL, VFOOT, VK = (480, 260), (130, 185), .5     # 車の影。縁石や街灯に沿って画面が曲げる


def grid(cols, rows, gw, gh, a, lt, put, floor=True, foot=.78, only=None):
    """格子の中心に1つずつ置いて、まとめて1回で描く。only='body' は影を除き、only='shadow' は影だけにする。"""
    from PIL import Image
    k = stage.W / stage.CAM['ortho']
    stage.config(a.samples, a.scale, True, (cols * gw, rows * gh))
    stage.camera(cols * gw / k, (0, 0, 0))
    g = stage.lights(lt)['glow']
    if lt in ('night', 'dusk'):   # 街の灯り
        d = kit.bpy.data.lights.new('warm', 'SUN')
        d.color, d.energy, d.angle = kit.rgb('#ffb877')[:3], 1.0 if lt == 'night' else .5, .6
        kit.link(kit.bpy.data.objects.new('warm', d), R(-60) @ R(50, 'X'))
    e = math.sin(math.radians(stage.CAM['elev']))
    for j in range(rows):
        for i in range(cols):
            u = ((i + .5) * gw - cols * gw / 2) / k * math.sqrt(2)
            v = (rows * gh / 2 - (j + foot) * gh) / k * math.sqrt(2) / e
            put(T(((u - v) / 2, (u + v) / 2, 0)), i, j, g)
    if only == 'shadow':
        for o in kit.bpy.context.scene.objects:
            o.visible_camera = False
    if floor:
        stage.catcher(0, lt, only != 'body')
    p = os.path.join(a.work, 'grid.%d.png' % os.getpid())
    stage.render(p)
    im = stage.layer(Image.open(p), lt, a.scale)
    os.remove(p)
    return im


def walkers(lt, a, only):
    """歩く人のシート（body は手ぶら、carry は買ったカップを持つ姿、shadow は影）。1行に2人ぶん（それぞれ POSES コマ）、1人につき向きの数だけ行がある。"""
    from PIL import Image
    sp = lt == 'space'
    kinds = SUITS if sp else PEOPLE
    cup, body = only == 'carry', only != 'shadow'
    cell, foot, z = (CELL, FOOT, CK) if body else (SCELL, SFOOT, SK)
    gw = cell[0] + 6 if body else {'dusk': 330, 'space': 235}.get(lt, 206)      # 影が長い時間帯は、隣の枠へ入らないよう間を空ける
    gh = cell[1] + (6 if body else 40)
    z *= a.scale
    cw, ch, cols, dirs = round(cell[0] * z), round(cell[1] * z), 2 * POSES, len(DIRS)
    out = Image.new('RGBA', (cols * cw, len(kinds) // 2 * dirs * ch))
    b = argparse.Namespace(**{**vars(a), 'scale': z})
    for k0 in range(0, len(kinds), 2):
        kit.reset(k0)

        def put(M, i, j, g):
            if i >= cols:
                return
            kd, ph = kinds[k0 + i // POSES], i % POSES
            ph = None if ph == people.FRAMES else ph / people.FRAMES
            if sp:
                people.astronaut(M @ R(DIRS[j]), kd, ph, cupheld=cup)
            else:
                people.person(M @ R(DIRS[j]), phase=ph, cupheld=cup, **kd)
        im = grid(cols + (not body), dirs, gw, gh, b, lt, put, only='body' if body else 'shadow')      # 影は右へ伸びるので、右端に1列あけておく
        for j in range(dirs):
            for i in range(cols):
                x, y = round(((i + .5) * gw - foot[0]) * z), round(((j + .78) * gh - foot[1]) * z)
                c = im.crop((x, y, x + cw, y + ch))
                out.paste(c if body else fade_right(c, cw, cw * .5), (i * cw, (k0 // 2 * dirs + j) * ch))
    if body:
        save_cast(out, 'carry' if cup else 'people', lt, a, POSES * cw, dirs * ch, 2)
    else:
        save_layer(out, os.path.join(a.out, 'shades-%s.webp' % lt))


# (腰の下ろし具合, カップ)。買って来て立つ → 腰を下ろす途中 → 座る → 飲み終えて立つ途中 → 立つ
SITS = ((0, 1), (.35, 1), (.7, 1), (1, 1), (.7, 0), (.35, 0), (0, 0))


def sitters(lt, a):
    """席の客のシート。1人につき2行、椅子の向き（45度ずつ、1行に4つ）ごとに SITS のコマが並ぶ。枠は歩く人の体と同じ。"""
    from PIL import Image
    z = CK * a.scale
    sp = lt == 'space'
    kinds = len(SUITS if sp else PEOPLE)
    gw, gh = CELL[0] + 6, CELL[1] + 6
    cw, ch, cols = round(CELL[0] * z), round(CELL[1] * z), 4 * len(SITS)
    out = Image.new('RGBA', (cols * cw, kinds * 2 * ch))
    for kd in range(kinds):
        kit.reset(kd)
        im = grid(cols, 2, gw, gh, argparse.Namespace(**{**vars(a), 'scale': z}), lt,
                  lambda M, i, j, g: seated(M @ R((i // len(SITS) + 4 * j) * 45), kd, *SITS[i % len(SITS)], sp), only='body')
        for j in range(2):
            for i in range(cols):
                x, y = round(((i + .5) * gw - FOOT[0]) * z), round(((j + .78) * gh - FOOT[1]) * z)
                out.paste(im.crop((x, y, x + cw, y + ch)), (i * cw, (kd * 2 + j) * ch))
    save_cast(out, 'sitters', lt, a, cols * cw, 2 * ch)


# 宇宙の足場の両端に立つ転送ゲート。歩いてきた人が光の膜から出入りする（画面側の GATES と同じ場所）
GCELL, GFOOT = (420, 250), (110, 194)
GATES = (-4.7, -6.675), (6.675, 4.7)        # 足場での2つの位置（画面側の gatesOf と同じ）


def gate(M, g):
    """通り道（x 方向）をまたぐ輪。膜の向こう側に人が隠れるので、途中で現れたり消えたりして見えない。"""
    w, k, c = kit.mat('#e9e6df', .3, var=.03, coat=.5), kit.mat('#59626f', .4, .4), kit.mat('#6fe3ff', .4, emit=g * 1.1)
    arch = lambda r, x, n=40: [(x, -r * math.cos(math.pi * i / n), .1 + 1.15 + r * 1.02 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    path = lambda r, x: [(x, -r, .1), (x, -r, .7)] + arch(r, x) + [(x, r, .7), (x, r, .1)]
    kit.tube(path(.98, 0), .115, w, M, res=5)
    for x in (-.1, .1):
        kit.tube(path(.93, x), .03, c, M, res=3)
    for i in range(7):
        t = math.pi * (i + .5) / 7
        kit.box(M @ T((0, -1.03 * math.cos(t), 1.25 + 1.05 * math.sin(t))) @ R(90 - math.degrees(t), 'X'), (0, 0, 0), (.27, .2, .13), k, .03)
    for y in (-.98, .98):
        kit.box(M, (0, y, .13), (.52, .4, .26), k, .05)
        kit.box(M, (0, y, .28), (.4, .3, .06), c, .02)
    kit.prism([(-.5, -.95), (.5, -.95), (.5, .95), (-.5, .95)], 0, .035, k, M, .012)
    for x in (-.44, .44):
        kit.box(M, (x, 0, .037), (.05, 1.7, .01), c, 0)
    # 光の膜。向こうが透けると人の切れ目が見えるので、すりガラスのように塞ぐ
    v = [(0, y * .9, z) for _, y, z in path(.98, 0)]
    kit.obj(v, [tuple(range(len(v)))], kit.mat('#2a86c4', .5, emit=.75), M)


def gates(lt, a):
    """影は体と別に描き、足場の外（宇宙）へ出る分を消してから重ねる。升目の幅で切ると、床の上で影が真っすぐ途切れる。"""
    import numpy as np
    from PIL import Image
    z, gw = a.scale, 880
    ims = []
    for only in ('shadow', 'body'):
        kit.reset(2)
        im = grid(2, 1, gw, 330, a, lt, lambda M, i, j, g: gate(M @ R(90 * i), g), foot=.8, only=only)
        ims.append([im.crop(tuple(round(v * z) for v in (x, y, x + GCELL[0], y + GCELL[1]))) for i in range(2) for x, y in [((i + .5) * gw - GFOOT[0], .8 * 330 - GFOOT[1])]])
    k, e = stage.W / stage.CAM['ortho'] * z, math.sin(math.radians(stage.CAM['elev']))
    out = Image.new('RGBA', (round(2 * GCELL[0] * z), round(GCELL[1] * z)))
    for i, (x, y) in enumerate(GATES):
        p = np.asarray(ims[0][i]).astype(np.float32)
        Y, X = np.mgrid[:p.shape[0], :p.shape[1]]
        u, v = (X + .5 - GFOOT[0] * z) / k * math.sqrt(2), (GFOOT[1] * z - Y - .5) / k * math.sqrt(2) / e
        x, y = x + (u - v) / 2, y + (u + v) / 2
        edge = np.minimum(stage.EDGE - np.maximum(np.abs(x), np.abs(y)), (2 * stage.EDGE - 1.6 - np.abs(x) - np.abs(y)) / math.sqrt(2))      # 足場の縁まで
        p[:, :, 3] *= np.clip(edge * k, 0, 1)
        im = Image.fromarray(p.astype(np.uint8))
        im.alpha_composite(ims[1][i])
        out.paste(im, (round(i * GCELL[0] * z), 0))
    save_layer(out, os.path.join(a.out, 'gate-%s.webp' % lt))


def actors(lt, a):
    """人と車。宇宙では転送ゲートも。人だけ・影だけなどを描き直すときは --only body / carry / shadow / sit / gate / cars。"""
    from PIL import Image
    sp = lt == 'space'
    only = a.only.split(',') if a.only else ('body', 'carry', 'shadow', 'sit', 'gate', 'cars')
    for k in ('body', 'carry', 'shadow'):
        if k in only:
            walkers(lt, a, k)
    if 'sit' in only:
        sitters(lt, a)
    if sp and 'gate' in only:
        gates(lt, a)
    if 'cars' not in only:
        return
    n = 3 if sp else len(CARS)

    def sheet(name, cell, foot, z, cg, only):
        """1行に1台ぶん、4つの向き。"""
        def putc(M, i, j, g):
            N = M @ R((0, 90, 180, 270)[i])
            if sp:
                kit.pod(N, ('#e8743b', '#4fa3d9', '#e2b04a')[j], g)
            else:
                kit.car(N, *CARS[j], glow=0 if lt == 'day' else g)
        kit.reset(1)
        im = grid(4, n, cg, 400, argparse.Namespace(**{**vars(a), 'scale': z}), lt, putc, not sp, .6, only)
        cw, ch = round(cell[0] * z), round(cell[1] * z)
        out = Image.new('RGBA', (4 * cw, n * ch))
        for j in range(n):
            for i in range(4):
                x, y = round(((i + .5) * cg - foot[0]) * z), round(((j + .6) * 400 - foot[1]) * z)
                out.paste(im.crop((x, y, x + cw, y + ch)), (i * cw, j * ch))
        save_layer(out, os.path.join(a.out, '%s-%s.webp' % (name, lt)))
    sheet('cars', CCELL, CFOOT, a.scale, 420, 'body')
    if not sp:
        sheet('carshades', VCELL, VFOOT, a.scale * VK, 700, 'shadow')


def coin(a):
    """回るコイン（8コマ）。"""
    kit.reset(3)

    def put(M, i, j, g):
        gd = kit.mat('#f7c33f', .2, .9, var=0, ao=0, coat=.6)
        dk = kit.mat('#d9942a', .3, .9, var=0, ao=0)
        N = M @ T((0, 0, .5)) @ R(45) @ R(i * 22.5) @ R(90, 'X')
        kit.lathe(N, [(0, -.05), (.4, -.05), (.41, -.08), (.5, -.08), (.52, -.05), (.52, .05), (.5, .08), (.41, .08), (.4, .05), (0, .05)], gd, 56)
        for s in (0, 180):
            Q = N @ R(s, 'Y') @ T((0, 0, .05))
            kit.ball(Q @ R(-28), .27, dk, 3, (.66, 1, .28))
            kit.tube([(.07 * math.sin(t * 1.1), t * .25, .085) for t in (-1, -.6, -.2, .2, .6, 1)], .022, gd, Q @ R(-28))
    im = grid(8, 1, 96, 96, a, 'day', put, False, .85)
    im.save(os.path.join(a.out, 'coin.webp'), quality=90, method=6)


def index(a):
    """小物の切り出し位置と版を web/cafe/art.js へ書き出す。"""
    import hashlib
    h = hashlib.sha1()
    for d in (a.out, os.path.join(a.out, '2x')):
        for f in sorted(os.listdir(d)):
            if f.endswith('.webp'):
                h.update(open(os.path.join(d, f), 'rb').read())
    dst = os.path.join(a.out, 'art.js')
    old = art(dst)

    def rows(kind):
        """今回描いていない光の位置は、前の art.js から引き継ぐ。"""
        at = {}
        for lt in stage.LIGHTS:
            p = os.path.join(a.work, '%s-%s.json' % (kind, lt))
            at[lt] = json.load(open(p)) if os.path.exists(p) else old.get(kind, {}).get(lt, {})
        return ',\n'.join('    %s: {\n%s\n    }' % (lt, ',\n'.join('      %s: %s' % (k, json.dumps(v)) for k, v in t.items())) for lt, t in at.items())
    props_, decor_ = rows('props'), rows('decor')
    # ランク → 系統（か品の名前） → 絵のシートの位置から動かす量
    slots = dict(rug=(decor.RUG, 'striperug persian starrug mosaicfloor'), floor=(decor.FLOOR, 'gramophone aquarium grandpiano bigtree'), mat=(AWAY['mat'][0], 'mat'))
    # 設備は店のランクより先に買えるし、模様替えで前の店にも戻せるので、どの店にも全部の置き場所を書く
    # （ランク2〜4の大きな記念品だけは客席に決まった場所が無く、絵のシートの共通の置き場所に立つ）
    placeable = [k for t in GEAR.values() for k in t if k not in AWAY]
    shift = {}
    for n in range(1, 18):
        o = stage.project(0, 0)
        shift[n] = {}
        for t, was, names, p in ([(t, *slots[t], p) for t, p in interiors.SPOTS[n].items() if t in slots]
                                 + [(k, SPOTS[track(k)], k, spot(k, n)[0]) for k in placeable if spot(k, n)[0]]):
            q = stage.project(p[0] - was[0], p[1] - was[1], stall.GROUND.translation.z if n == 1 else 0)     # 絵は店内の床の高さで描いてある
            shift[n].update({k: [round(v - w) for v, w in zip(q, o)] for k in names.split()})
        up = stage.project(0, 0, interiors.lift(n))
        if up != o:
            shift[n].update({k: [0, round(up[1] - o[1])] for k, v in decor.ITEMS.items() if v[2:] == (None,)})      # 壁に掛ける物
    fronts_ = {}
    for n in range(1, 18):
        p = os.path.join(a.work, 'front-%02d.json' % n)
        fronts_[n] = json.load(open(p)) if os.path.exists(p) else old.get('fronts', {}).get(str(n), [])
    seats_ = {}
    for n in range(1, 18):
        p = os.path.join(a.work, 'seats-%02d.json' % n)
        at = json.load(open(p)) if os.path.exists(p) else [q[:7] for q in old.get('seats', {}).get(str(n), [])]
        rows_ = json.load(open(SEATS)).get(str(n), [])
        assert len(at) == len(rows_), 'ランク%d の seats-%02d.webp が seats.json と合いません。描き直してください' % (n, n)
        seats_[n] = [q + [round(x - far * math.sin(math.radians(turn)), 3), round(y + far * math.cos(math.radians(turn)), 3), round(turn / 45) % 8, come, leave, round(up, 3), int(stand_)]
                     for q, ((x, y), turn, far, up, stand_, come, leave) in zip(at, rows_)]
    shelves = {}
    for n in range(1, 18):
        b = shelf_box(n)
        shelves[n] = [*(round(v, 1) for v in foot(n)), round(stage.project(*showcase.SPOT[n][:2], 0)[1]), b[0], b[1], b[2] - b[0], b[3] - b[1]]
    lines = lambda d: ',\n'.join('    %d: %s' % (k, json.dumps(v)) for k, v in d.items())
    folk_ = ',\n'.join('    "%s": %s' % (k, json.dumps(v)) for k, v in json.load(open(FOLK)).items() if v)
    touch_ = ',\n'.join('    "%s": %s' % (k, json.dumps(v)) for k, v in sorted(touchable(a).items()) if v)
    enter = ',\n'.join('    %d: %s' % (n, json.dumps(nearer(n))) for n in range(1, 18))
    doors = {}
    for n in DOORS:
        doors[n] = [*(round(v, 1) for v in door_box(n)), 2 if DOORS[n][3] else 1, *doorway_box(n)]
    reliefs = sorted(f[7:-5] for f in os.listdir(a.out) if re.match(r'relief-.*\.webp$', f))
    with open(dst, 'w', encoding='utf-8') as f:
        f.write('/* tools/cafe-art/render.py index が書き出す。手で直さない。\n'
                ' * v: 絵の版（中身が変わると変わる）\n'
                ' * props: 光 → 小物 → [シート上の x, y, 舞台での x, y, 幅, 高さ, 奥行きの基準]\n'
                ' * decor: 買って置く飾り。書き方は props と同じ\n'
                ' * enter: ランク → 外観の世界を店内の世界へ移す [倍率, x, y]（render.py の nearer）\n'
                ' * doors: ランク → 店の扉の、舞台での [左, 上, 右, 下, 扉の枚数, 入口の絵 door-NN.webp を置く x, y, 幅, 高さ]（ランク1には無い）\n'
                ' * spots: ランク → 品の名前 → 絵を props・decor の位置から動かす量 [x, y]（間取りごとに置き場所が違う）\n'
                ' * fronts: ランク → 店内の家具 [front-NN.webp 上の x, y, 舞台での x, y, 幅, 高さ, 奥行きの基準]。設備・人と奥行き順に重ねる\n'
                ' * seats: ランク → 客が入れ替わる席 [seats-NN.webp 上の x, y, 舞台での x, y, 幅, 高さ, 家具の番号（fronts の何番目か）,\n'
                ' *        座る場所の x, y（ここからは地面の座標）, 椅子の向き（45度単位）, 注文した所から椅子の横までの道, 椅子の横から帰りの列までの道, 席の高さの差, 立ち席なら 1]\n'
                ' * folk: 背景の絵 → 絵に描き込まれていて動かない人 [頭の x, 頭の y, 足元の y, 誰か（web/cafe-talk.js の CAST。b は店の人、g は客）]\n'
                ' * touch: 背景の絵 → 絵に描き込まれていて、押すと動く物 [種類, touch-….webp 上の x, y, 舞台での x, y, 幅, 高さ]\n'
                ' * reliefs: 画素ごとの高さと日の当たり方の絵（relief-….webp）がある背景。人の影を物の形に沿って曲げるのに使う\n'
                ' * shelves: ランク → コレクション棚 [足元の x, y, 奥行きの基準, 寄ったときの絵 shelf-NN.webp の x, y, 幅, 高さ（どれも舞台での値）]\n'
                ' * goods: 光 → 棚に載る品 → [goods-光.webp 上の x, y, 棚の足元から測った x, y, 幅, 高さ]。絵は舞台の5倍の細かさ\n'
                ' * icons / decorIcons: icons.webp / decor-icons.webp に並ぶ品（左上から横へ8個ずつ） */\n'
                "window.CAFE_ART = {\n  v: '%s',\n  props: {\n%s\n  },\n  decor: {\n%s\n  },\n  enter: {\n%s\n  },\n  doors: {\n%s\n  },\n  spots: {\n%s\n  },\n  fronts: {\n%s\n  },\n  seats: {\n%s\n  },\n  folk: {\n%s\n  },\n  touch: {\n%s\n  },\n  reliefs: %s,\n  shelves: {\n%s\n  },\n  goods: {\n%s\n  },\n  icons: %s,\n  decorIcons: %s\n};\n"
                % (h.hexdigest()[:10], props_, decor_, enter, lines(doors), lines(shift), lines(fronts_), lines(seats_), folk_, touch_, json.dumps(reliefs), lines(shelves), rows('goods'), json.dumps(ICONS), json.dumps(list(decor.ITEMS))))


if __name__ == '__main__':
    q = argparse.ArgumentParser()
    q.add_argument('what', choices=['shop', 'room', 'shelf', 'goods', 'seats', 'relief', 'casts', 'thumb', 'network', 'props', 'decor', 'actors', 'coin', 'icons', 'index', 'paths', 'folk', 'touch', 'doorway', 'site'])
    q.add_argument('ids', nargs='*', help='shop/room/shelf/thumb はランク、goods/props/decor/casts/actors は day dusk night space、icons は空か decor')
    q.add_argument('--crop', type=float, nargs=4, help='確認用: 左 上 右 下（0〜1）だけを描く')
    q.add_argument('--put', default='', help='確認用: 店と一緒に置く小物（カンマ区切り）')
    q.add_argument('--only', default='', help='props/decor/goods/icons: この品だけを描き直し、残りはいまのシートから引き継ぐ（カンマ区切り）')
    q.add_argument('--keep', action='store_true', help='props/icons: work に絵が残っている品は描き直さない')
    q.add_argument('--samples', type=int, default=96)
    q.add_argument('--scale', type=float, default=1.0)
    q.add_argument('--fine', action='store_true', help='shop/room/props/decor: 寄ったときに使う2倍の絵を web/cafe/2x へ描く。位置はいまの art.js に合わせる')
    q.add_argument('--work', default='/tmp/cafe-art')
    q.add_argument('--out', default=os.path.join(HERE, '..', '..', 'web', 'cafe'))
    a = q.parse_args()
    a.now = os.path.join(a.out, 'art.js')
    if a.fine:
        a.scale, a.out, a.work = FINE, os.path.join(a.out, '2x'), os.path.join(a.work, '2x')
    os.makedirs(a.work, exist_ok=True)
    os.makedirs(a.out, exist_ok=True)
    if a.what == 'coin':
        coin(a)
    if a.what == 'icons':
        icons(a)
    if a.what == 'index':
        index(a)
    if a.what == 'paths':
        paths([int(i) for i in a.ids] or range(1, 18), a)
    for i in a.ids if a.what not in ('icons', 'paths') else ():
        dict(shop=one_shop, room=one_room, shelf=shelf, goods=goods, seats=seats, relief=reliefs, folk=both, touch=both, doorway=one_shop, thumb=thumb, site=site, network=net, props=one_prop, decor=one_decor, casts=casts, actors=actors)[a.what](int(i) if i.isdigit() else i, a)
