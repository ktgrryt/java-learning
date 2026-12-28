"""客が入れ替わる席へ、家具や設備をよけて歩ける道を引く（render.py paths）。

間取り（interiors.FREE）と、置かれうる設備・飾りの全部を床の升目に落とし、注文台 → 椅子の横 と
椅子の横 → 出口へ向かう列 の道を探す。人の絵は6方向しかないので、道は縦・横と、入口に向かう斜めだけで引く。
すでにある人の流れに逆らう道は避ける（すれ違い待ちが減る）。
"""
import heapq
import math

import numpy as np

STEP = .1
LIM = 6.0
N = int(round(2 * LIM / STEP)) + 1
BODY = .27              # 歩く人の半径
MOVES = ((1, 0), (0, 1), (-1, 0), (0, -1), (1, -1), (-1, 1))
LANE = .6               # cafe-scene.js の LANE


def cell(v):
    return int(round((v + LIM) / STEP))


def place(i):
    return round(i * STEP - LIM, 2)


def shadow(objects, low, high):
    """物が床から low〜high の高さでふさいでいる升目。"""
    out = np.zeros((N, N), bool)
    for o in objects:
        if o.type not in ('MESH', 'CURVE', 'FONT'):
            continue
        me = o.to_mesh()
        n = len(me.vertices)
        if n and len(me.polygons):
            v = np.empty(n * 3, np.float32)
            me.vertices.foreach_get('co', v)
            M = np.array(o.matrix_world, np.float32)
            v = v.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
            loop = np.empty(len(me.loops), np.int32)
            me.loops.foreach_get('vertex_index', loop)
            at = np.empty(len(me.polygons), np.int32)
            me.polygons.foreach_get('loop_start', at)
            q = v[loop]
            lo, hi = np.minimum.reduceat(q, at), np.maximum.reduceat(q, at)
            ok = (hi[:, 2] > low) & (lo[:, 2] < high) & (hi[:, 0] > -LIM) & (hi[:, 1] > -LIM) & (lo[:, 0] < LIM) & (lo[:, 1] < LIM)
            a = np.clip(np.rint((lo[ok, :2] + LIM) / STEP), 0, N - 1).astype(int)
            b = np.clip(np.rint((hi[ok, :2] + LIM) / STEP), 0, N - 1).astype(int)
            for x0, y0, x1, y1 in np.unique(np.hstack([a, b]), axis=0):
                out[x0:x1 + 1, y0:y1 + 1] = True
        o.to_mesh_clear()
    return out


def moved(mask, dx, dy):
    """升目を (dx, dy) だけずらす。"""
    out = np.zeros_like(mask)
    i, j = np.nonzero(mask)
    i, j = i + int(round(dx / STEP)), j + int(round(dy / STEP))
    ok = (i >= 0) & (j >= 0) & (i < N) & (j < N)
    out[i[ok], j[ok]] = True
    return out


def distance(mask):
    """いちばん近いふさがった升目までの距離（.9 まで）。"""
    r = 9
    d = np.full((N, N), .9)
    for i in range(-r, r + 1):
        for j in range(-r, r + 1):
            q = STEP * math.hypot(i, j)
            if q < .9:
                m = moved(mask, i * STEP, j * STEP)
                d[m] = np.minimum(d[m], q)
    return d


def smooth(way):
    """歩き出しの、升目に合わせただけの小さな曲がりを消す。"""
    while len(way) > 2 and math.dist(way[0], way[1]) < .2:
        (x0, y0), (x1, y1), (x2, y2) = way[:3]
        if y1 == y2:
            y2 = y0
        elif x1 == x2:
            x2 = x0
        way = [way[0], (x2, y2)] + way[3:]
    return way


class Floor:
    """1軒の床。blocked は家具と設備、counter は注文する所。"""

    def __init__(self, blocked, counter, lane):
        self.far = distance(blocked)
        self.counter = counter
        self.flow = []          # すでにある人の流れ（始点, 終点）
        x, y = counter
        self.go((x, -LANE - x), (x, y))
        self.go((5.2, -LANE - 5.2), (x, -LANE - x))
        self.go((lane, y), (lane, LANE - lane))
        self.go((lane, LANE - lane), (5.2, LANE - 5.2))
        self.lane = lane
        self.against = {}

    def go(self, a, b):
        self.flow.append((a, b))
        self.against = {}

    def cost(self, i, j, k):
        """升目 (i, j) へ向き k で入る重さ。"""
        key = (i, j, k)
        if key not in self.against:
            x, y = place(i), place(j)
            dx, dy = MOVES[k]
            n = math.hypot(dx, dy)
            c = max(0, .5 - self.far[i, j]) * 3
            for (ax, ay), (bx, by) in self.flow:
                ux, uy = bx - ax, by - ay
                l = math.hypot(ux, uy)
                if not l:
                    continue
                t = ((x - ax) * ux + (y - ay) * uy) / l
                if -.4 < t < l + .4:
                    off = abs((x - ax) * uy - (y - ay) * ux) / l
                    way = (dx * ux + dy * uy) / l / n
                    if off < .7:
                        c += 3 if way < -.5 else (.8 if way < .5 else (.5 if off > .15 else 0))
            if abs(x - self.counter[0]) < .5 and self.counter[1] - 2 < y < self.counter[1] - .3:
                c += 3          # 順番を待つ人が立つ所
            self.against[key] = c
        return self.against[key]

    def path(self, start, goals, free=()):
        """start から goals（升目の集まり）のどれかまで。free は、家具に寄ってもよい升目。戻り値は曲がり角の並び。"""
        s = (cell(start[0]), cell(start[1]), -1)
        q, best, prev = [(0, s)], {s: 0}, {}
        while q:
            d, u = heapq.heappop(q)
            if d > best[u]:
                continue
            if u[2] == 'end':
                out = [prev[u]]
                while out[-1] in prev:
                    out.append(prev[out[-1]])
                pts = [(place(i), place(j)) for i, j, _ in reversed(out)]
                pts[0] = tuple(start)
                keep = [p for n, p in enumerate(pts) if n in (0, len(pts) - 1) or out[-1 - n][2] != out[-2 - n][2]]
                return smooth(keep)
            if (u[0], u[1]) in goals and u != s:
                w, c = (u[0], u[1], 'end'), d + goals[(u[0], u[1])]
                if c < best.get(w, 1e9):
                    best[w], prev[w] = c, u
                    heapq.heappush(q, (c, w))
            for k, (dx, dy) in enumerate(MOVES):
                i, j = u[0] + dx, u[1] + dy
                if not (0 <= i < N and 0 <= j < N) or (self.far[i, j] < BODY and (i, j) not in free):
                    continue
                l = STEP * math.hypot(dx, dy)
                w = (i, j, k)
                c = d + l * (1 + self.cost(i, j, k)) + (.7 if u[2] not in (-1, k) else 0)
                if c < best.get(w, 1e9):
                    best[w] = c
                    prev[w] = u
                    heapq.heappush(q, (c, w))
        return None

    def seat(self, x, y, turn, stand):
        """椅子（座る人の足元 x, y と向き）への道と、そこからの道。引けないときは None。"""
        a = math.radians(turn)
        spots = {}
        if stand:
            spots[(cell(x), cell(y))] = 0
        else:
            for i in range(-10, 11):
                for j in range(-10, 11):
                    u, v = cell(x) + i, cell(y) + j
                    if not (0 <= u < N and 0 <= v < N) or self.far[u, v] < .2:
                        continue
                    dx, dy = place(u) - x, place(v) - y
                    side, back = dx * math.cos(a) + dy * math.sin(a), -dx * math.sin(a) + dy * math.cos(a)
                    if .4 <= abs(side) <= .8 and -.25 <= back <= .45:     # 椅子の横か、斜め後ろ
                        spots[(u, v)] = (abs(side) - .5) ** 2 * 4 + abs(back - .1)
        if not spots:
            return None
        come = self.path(self.counter, spots, spots)
        if not come:
            return None
        spot = come[-1]
        at = (cell(spot[0]), cell(spot[1]))
        lane = {(cell(q), cell(LANE - q)): 0 for q in np.arange(self.lane, 4.7, STEP)}
        leave = self.path(spot, lane, {at})
        if not leave:
            return None
        for way in (come, leave):
            for p, q in zip(way, way[1:]):
                self.go(p, q)
        return [list(p) for p in come[1:]], [list(p) for p in leave[1:]]
