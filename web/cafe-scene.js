/* カフェの店構えと店舗網の絵。
 *
 * 絵そのものは tools/cafe-art（Blender）で描いて web/cafe/ に置いた画像で、
 * ここは「どれを、どこへ、どの順で重ねるか」と「動き」だけを受け持つ。
 *
 *   店の絵（shop-NN）＋ 買った設備（props-光）＋ 人（people-光）＋ 車（cars-光）＋ 湯気・花火・コイン
 *
 * すべて同じカメラ（等角の正投影）で描いてあるので、地面の座標 (x, y) から
 * 画面の位置を project() で求めれば、店の絵の上へずれずに重なる。
 * 座標の決まり: 店の敷地は一辺12（-6..6）。(+x, -y) の角が画面の手前。
 */
(function () {
  'use strict';

  var ART = window.CAFE_ART || { v: 0, props: {} };
  var W = 1920;
  var H = 1080;
  var CAM = { ortho: 27, elev: Math.PI / 6, x: 0.3, y: -0.3, z: 2.4 };
  var K = W / CAM.ortho;
  var MAX_LEVEL = 16;
  var DOOR = [1.45, -1.45];

  /** 絵の置き場所。中身を差し替えたら版（v）が変わり、古い控えは使われない。 */
  function src(name) { return 'cafe/' + name + '.webp?v=' + ART.v; }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function project(x, y, z) {
    var dx = x - CAM.x;
    var dy = y - CAM.y;
    var dz = (z || 0) - CAM.z;
    return [
      W / 2 + K * (dx + dy) / Math.SQRT2,
      H / 2 - K * (Math.sin(CAM.elev) * (dy - dx) / Math.SQRT2 + Math.cos(CAM.elev) * dz)
    ];
  }

  /** 店のランクで変わる光。小物・人・車も同じ光で描いた組を使う。 */
  function lightOf(level) {
    return level <= 5 ? 'day' : level <= 7 ? 'dusk' : level <= 11 ? 'night' : 'space';
  }

  // ------------------------------------------------------------ 設備 → 小物

  /* 系統ごとの [そのランクで加わる, 小物, 代わりに片付ける小物]。
     買うたびに店先が賑やかになり、上のランクでは同じ場所の物が立派になる。 */
  var TRACKS = {
    sales: [[1, 'mat'], [2, 'signboard'], [4, 'banners'], [7, 'monument'], [10, 'globe', 'monument'], [12, 'goldcup', 'globe']],
    cups: [[1, 'mugs'], [3, 'brew', 'mugs'], [5, 'roaster'], [7, 'scooter'], [8, 'robot'], [11, 'lab', 'roaster'], [14, 'sunball', 'lab']],
    chapter: [[1, 'table1'], [3, 'pastry'], [5, 'parasol1'], [8, 'parasol2'], [9, 'balloons'], [11, 'stall'], [12, 'parasol3']],
    tips: [[1, 'tipjar'], [4, 'cakes', 'tipjar'], [7, 'viprope', 'mat'], [9, 'sofa'], [12, 'trophy', 'cakes'], [14, 'throne', 'trophy']],
    review: [[1, 'bench'], [3, 'shelfcase', 'bench'], [7, 'bell'], [9, 'clock', 'bell'], [12, 'bookstack', 'clock'], [15, 'memory', 'bookstack']],
    auto: [[1, 'vending'], [5, 'kiosk', 'vending'], [8, 'server', 'kiosk']],
    interior: [[1, 'pots'], [2, 'planters'], [3, 'hedge'], [4, 'lights'], [5, 'lamps'], [6, 'topiary'], [7, 'arch'], [8, 'cats']]
  };
  /* 描いた場所から地面の上をずらす量。絵を描き直さずに置き場所を変えられる。 */
  var MOVE = { lab: [-1.9, 0], sunball: [-1.9, 0] };
  /* 歩道に置く物。敷地の中の物より必ず手前に来る。 */
  var ON_WALK = { scooter: true, banners: true };
  var FIREWORK_TIER = 13;

  function tiersOf(view) {
    var t = view.tiers || {};
    return {
      sales: t.sales || 0, cups: t.cups || 0, chapter: t.chapter || 0,
      tips: t.tips || 0, review: t.review || 0, auto: t.auto || 0, interior: view.interior || 0
    };
  }

  /** いま店先に並ぶ小物の名前。 */
  function propsFor(view) {
    var tiers = tiersOf(view);
    var shown = {};
    Object.keys(TRACKS).forEach(function (track) {
      TRACKS[track].forEach(function (step) {
        if (tiers[track] >= step[0]) { shown[step[1]] = true; }
      });
    });
    Object.keys(TRACKS).forEach(function (track) {
      TRACKS[track].forEach(function (step) {
        if (step[2] && shown[step[1]]) { delete shown[step[2]]; }
      });
    });
    return Object.keys(shown);
  }

  // ---------------------------------------------------------------- 画像

  var images = {};
  /** 画像を読み込む。読み終えたら done を呼ぶ（読めなくても絵が1つ欠けるだけにする）。 */
  function load(name, done) {
    var entry = images[name];
    if (!entry) {
      entry = images[name] = { img: new Image(), ready: false, wait: [] };
      entry.img.onload = function () {
        entry.ready = true;
        entry.wait.splice(0).forEach(function (fn) { fn(); });
      };
      entry.img.onerror = function () { entry.wait.length = 0; };
      entry.img.src = src(name);
    }
    if (done) {
      if (entry.ready) { done(); } else { entry.wait.push(done); }
    }
    return entry;
  }
  function pic(name) {
    var entry = images[name];
    return entry && entry.ready ? entry.img : null;
  }

  // ---------------------------------------------------------------- 舞台

  var stage = null;   // { canvas, ctx, view, ... } 画面に1つだけ

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* 湯気の出どころ [x, y, z, 大きさ]。店のカップや煙突の口。 */
  var STEAM = {
    1: [[-0.9, 0.35, 2.0, 0.6]],
    2: [[-0.3, 0.3, 5.05, 1]],
    3: [[-2.7, 2.6, 5.7, 1.1]],
    4: [[1.35, -1.35, 5.75, 1.3], [-4.2, 0.6, 6.0, 0.9]],
    5: [[1.35, -1.35, 7.9, 1.3], [-4.3, 4.3, 9.0, 1.3], [-3.2, 4.4, 8.5, 1]],
    6: [[1.35, -1.35, 7.9, 1.2]],
    7: [],
    8: [[1.45, -1.45, 5.0, 1.2]],
    9: [],
    10: [],
    11: [[-1.35, 1.35, 8.9, 0.9]],
    12: [],
    13: [[-5.4, 5.4, 0.5, 1.6]],
    14: [],
    15: [],
    16: [[-1.3, 1.3, 9.0, 1.4]]
  };

  var TALL = { 5: 1, 6: 1, 7: 1, 9: 1, 10: 1, 11: 1, 13: 1, 14: 1, 15: 1, 16: 1 };

  function newStage(node) {
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    canvas.className = 'cafe-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    node.innerHTML = '';
    node.appendChild(canvas);
    var s = {
      node: node, canvas: canvas, ctx: canvas.getContext('2d'),
      view: null, props: [], born: {}, walkers: [], cars: [], fx: [], coins: [],
      shop: '', old: '', fade: 1, visible: true, running: false,
      last: 0, clock: 0, nextWalker: 0, nextCar: 0, nextFirework: 2, nextStar: 3, puff: 0
    };
    if (window.IntersectionObserver) {
      s.watch = new IntersectionObserver(function (entries) {
        s.visible = entries[entries.length - 1].isIntersecting;
        if (s.visible) { wake(); }
      });
      s.watch.observe(canvas);
    }
    return s;
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { wake(); }
  });

  /** 動かし始める。画面の外・別のタブ・別の画面では止まり、戻ったときにまた呼ばれる。 */
  function wake() {
    if (!stage || stage.running) { return; }
    if (reducedMotion()) { draw(); return; }
    stage.running = true;
    stage.last = 0;
    window.requestAnimationFrame(tick);
  }

  function tick(now) {
    var s = stage;
    if (!s) { return; }
    if (document.hidden || !s.visible || !s.canvas.isConnected) {
      s.running = false;
      return;
    }
    window.requestAnimationFrame(tick);
    // 30コマで足りる動きなので、描く回数を半分にして電池を使わない
    if (s.last && now - s.last < 30) { return; }
    var dt = s.last ? Math.min(0.1, (now - s.last) / 1000) : 0.03;
    s.last = now;
    s.clock += dt;
    step(s, dt);
    draw();
  }

  // -------------------------------------------------------------- 人と車

  var DIR = { '+x': 0, '+y': 1, '-x': 2, '-y': 3, 'in': 4, 'out': 5 };
  var WALK_FRAMES = 8;
  var STRIDE = 1.15;     // 1周（8コマ）で進む距離

  function facing(dx, dy) {
    if (dx < -0.01 && dy > 0.01) { return DIR['in']; }
    if (dx > 0.01 && dy < -0.01) { return DIR.out; }
    if (Math.abs(dx) >= Math.abs(dy)) { return dx > 0 ? DIR['+x'] : DIR['-x']; }
    return dy > 0 ? DIR['+y'] : DIR['-y'];
  }

  /** 折れ線をたどる動き。 */
  function mover(path, speed) {
    return { path: path, seg: 0, at: 0, dist: 0, speed: speed, x: path[0][0], y: path[0][1], dir: 0, done: false };
  }
  function advance(m, dt) {
    var left = m.speed * dt;
    m.dist += left;
    while (left > 0) {
      var a = m.path[m.seg];
      var b = m.path[m.seg + 1];
      if (!b) { m.done = true; return; }
      var dx = b[0] - a[0];
      var dy = b[1] - a[1];
      var len = Math.sqrt(dx * dx + dy * dy);
      m.dir = facing(dx, dy);
      if (m.at + left < len) {
        m.at += left;
        left = 0;
      } else {
        left -= len - m.at;
        m.at = 0;
        m.seg++;
        if (!m.path[m.seg + 1]) { m.x = b[0]; m.y = b[1]; m.done = true; return; }
        continue;
      }
      m.x = a[0] + dx * m.at / len;
      m.y = a[1] + dy * m.at / len;
    }
  }
  function lengthOf(path) {
    var sum = 0;
    for (var i = 1; i < path.length; i++) {
      sum += Math.sqrt(Math.pow(path[i][0] - path[i - 1][0], 2) + Math.pow(path[i][1] - path[i - 1][1], 2));
    }
    return sum;
  }

  function streetPath(space, lane) {
    var r = space ? 7.05 + lane * 0.35 : 7.3 + lane * 0.4;
    var end = space ? 6.6 : 14.5;
    var path = space
      ? [[-end, -r], [13.5 - r, -r], [r, r - 13.5], [r, end]]
      : [[-end, -r], [r, -r], [r, end]];
    return lane ? path.reverse() : path;
  }

  /** 店へ入るお客さん（帰りは同じ道を戻る）。 */
  function guestPath(space, back) {
    var r = space ? 6.6 : 7.3;
    var start = space ? 6.6 : 14.5;
    var left = Math.random() < 0.5;
    var path = [left ? [-start, -r] : [r, start], [r, -r], [DOOR[0] + 0.55, DOOR[1] - 0.55]];
    return back ? path.reverse() : path;
  }

  function crowdSize(view) {
    var t = tiersOf(view);
    // 宇宙の足場は街の歩道より狭いので、少なめに抑える
    return clamp(Math.round(2 + view.level * 0.45 + (t.sales + t.chapter) * 0.12), 2, lightOf(view.level) === 'space' ? 8 : 12);
  }

  function spawnWalker(s, scatter) {
    var space = lightOf(s.view.level) === 'space';
    var guest = Math.random() < 0.4;
    var back = guest && Math.random() < 0.5;
    var m = mover(guest ? guestPath(space, back) : streetPath(space, Math.random() < 0.5 ? 0 : 1), rnd(0.95, 1.3));
    m.kind = Math.floor(Math.random() * (space ? 4 : 8));
    m.total = lengthOf(m.path);
    m.fadeIn = space || back;
    m.fadeOut = space || (guest && !back);
    if (scatter) { advance(m, Math.random() * m.total * 0.9 / m.speed); }
    s.walkers.push(m);
  }

  /** 車は通りごとに時間をずらして流す。交差点で重ならないようにするため。 */
  function spawnCar(s) {
    var space = lightOf(s.view.level) === 'space';
    var phase = s.clock % 24;
    var road = phase < 8 ? 0 : phase >= 12 && phase < 20 ? 1 : -1;
    if (road < 0) { return; }
    var near = Math.random() < 0.5;
    var a = space ? 11.4 : near ? 11.75 : 9.3;
    var far = 19;
    var path = road === 0
      ? (near ? [[far, -a], [-far, -a]] : [[-far, -a], [far, -a]])
      : (near ? [[a, far], [a, -far]] : [[a, -far], [a, far]]);
    if (s.cars.some(function (c) { return c.road === road && c.near === near && c.dist < 6; })) { return; }
    var m = mover(path, space ? rnd(3.2, 4.2) : rnd(4.2, 4.8));
    m.road = road;
    m.near = near;
    m.kind = Math.floor(Math.random() * (space ? 3 : 5));
    m.wave = Math.random() * 6;
    s.cars.push(m);
  }

  // -------------------------------------------------------------- 時間を進める

  function step(s, dt) {
    var view = s.view;
    var space = lightOf(view.level) === 'space';
    s.fade = Math.min(1, s.fade + dt / 0.9);

    s.walkers.forEach(function (m) { advance(m, dt); });
    s.walkers = s.walkers.filter(function (m) { return !m.done; });
    s.nextWalker -= dt;
    if (s.nextWalker <= 0) {
      if (s.walkers.length < crowdSize(view)) { spawnWalker(s, false); }
      s.nextWalker = rnd(0.7, 2.2);
    }

    s.cars.forEach(function (m) { advance(m, dt); });
    s.cars = s.cars.filter(function (m) { return !m.done; });
    s.nextCar -= dt;
    if (s.nextCar <= 0) {
      // 小さな村は車もまばら。街が大きくなるほど交通量が増える
      if (s.cars.length < (view.level <= 3 ? 1 : view.level <= 7 ? 3 : 4)) { spawnCar(s); }
      s.nextCar = rnd(1.4, 3.6) * (view.level <= 3 ? 2 : 1);
    }

    // 湯気
    s.puff -= dt;
    if (s.puff <= 0) {
      s.puff = 0.28;
      (STEAM[view.level] || []).forEach(function (p) {
        var at = project(p[0], p[1], p[2]);
        s.fx.push({
          kind: 'puff', x: at[0] + rnd(-6, 6) * p[3], y: at[1], vx: rnd(3, 11), vy: -rnd(20, 30) * p[3],
          size: 10 * p[3], grow: 13 * p[3], life: 0, max: rnd(2, 2.8), alpha: space || view.level > 5 ? 0.2 : 0.34
        });
      });
      // 花びら（春の村と、桜の街）
      if ((view.level <= 3 || view.level === 10) && Math.random() < 0.3) {
        s.fx.push({
          kind: 'petal', x: rnd(200, W), y: rnd(-20, 300), vx: -rnd(18, 42), vy: rnd(24, 44),
          size: rnd(4, 7), spin: rnd(0, 6), life: 0, max: 11, alpha: view.level === 10 ? 0.6 : 0.85
        });
      }
      // 宇宙と殿堂のきらめき
      if (space && Math.random() < 0.4) {
        s.fx.push({
          kind: 'glint', x: rnd(60, W - 60), y: rnd(30, 460), vx: 0, vy: 0, size: rnd(5, 13),
          life: 0, max: rnd(0.8, 1.6), alpha: 0.8, color: view.level === 16 ? '255,226,150' : '215,232,255'
        });
      }
    }
    // 流れ星
    if (space) {
      s.nextStar -= dt;
      if (s.nextStar <= 0) {
        s.nextStar = rnd(5, 12);
        s.fx.push({ kind: 'meteor', x: rnd(500, W + 200), y: rnd(-40, 220), vx: -900, vy: 380, life: 0, max: 0.9, alpha: 1 });
      }
    }
    // 花火（イベント設備の後半）
    if (tiersOf(view).chapter >= FIREWORK_TIER) {
      s.nextFirework -= dt;
      if (s.nextFirework <= 0) {
        s.nextFirework = rnd(1.6, 3.6);
        burst(s, rnd(180, W - 180), rnd(80, 280), rnd(120, 220), 44);
      }
    }

    s.fx.forEach(function (p) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') { p.vx *= 1 - 1.7 * dt; p.vy = p.vy * (1 - 1.7 * dt) + 60 * dt; }
      if (p.kind === 'petal') { p.x += Math.sin(p.life * 2 + p.spin) * 14 * dt; }
      if (p.grow) { p.size += p.grow * dt; }
    });
    s.fx = s.fx.filter(function (p) { return p.life < p.max; });

    s.coins.forEach(function (c) { c.life += dt; });
    s.coins = s.coins.filter(function (c) { return c.life < c.wait + 1.9; });
  }

  var SPARKS = ['255,206,110', '255,130,120', '130,225,255', '190,150,255', '150,255,190'];
  function burst(s, x, y, speed, count) {
    var color = SPARKS[Math.floor(Math.random() * SPARKS.length)];
    for (var i = 0; i < count; i++) {
      var a = i / count * Math.PI * 2;
      var v = speed * (i % 3 === 0 ? 0.55 : 1) * rnd(0.9, 1.1);
      s.fx.push({
        kind: 'spark', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        size: rnd(2.2, 3.6), life: 0, max: rnd(1.1, 1.7), alpha: 1, color: i % 5 === 0 ? '255,250,230' : color
      });
    }
  }

  // ------------------------------------------------------------------ 描く

  function sprite(ctx, sheet, col, row, cw, ch, fx, fy, at, alpha) {
    var img = pic(sheet);
    if (!img || alpha <= 0) { return; }
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, col * cw, row * ch, cw, ch, Math.round((at[0] - fx) * 2) / 2, Math.round((at[1] - fy) * 2) / 2, cw, ch);
    ctx.globalAlpha = 1;
  }

  function drawWalker(ctx, m, light) {
    var a = 1;
    if (m.fadeIn) { a = Math.min(a, m.dist / 0.8); }
    if (m.fadeOut) { a = Math.min(a, (m.total - m.dist) / 0.8); }
    var frame = Math.floor(m.dist / STRIDE * WALK_FRAMES) % WALK_FRAMES;
    var n = (m.kind * 6 + m.dir) * WALK_FRAMES + frame;
    sprite(ctx, 'people-' + light, n % 16, Math.floor(n / 16), 132, 132, 44, 112, project(m.x, m.y, 0.05), clamp(a, 0, 1));
  }

  function drawCar(ctx, m, light, clock) {
    var at = project(m.x, m.y, 0);
    if (light === 'space') { at[1] += Math.sin(clock * 1.6 + m.wave) * 7 - 44; }
    var a = light === 'space' ? clamp(Math.min(m.dist, 38 - m.dist) / 2, 0, 1) : 1;
    sprite(ctx, 'cars-' + light, m.dir, m.kind, 320, 250, 130, 165, at, a);
  }

  /** 光と湯気の柔らかい粒。毎回グラデーションを作らず、1枚を使い回す。 */
  var dots = {};
  function dot(color) {
    if (!dots[color]) {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var x = c.getContext('2d');
      var g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(' + color + ',1)');
      g.addColorStop(0.35, 'rgba(' + color + ',.5)');
      g.addColorStop(1, 'rgba(' + color + ',0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 64, 64);
      dots[color] = c;
    }
    return dots[color];
  }

  function drawFx(ctx, p) {
    var t = p.life / p.max;
    var a = p.alpha * Math.min(1, p.life * 3) * (1 - t);
    ctx.globalAlpha = clamp(a, 0, 1);
    if (p.kind === 'puff') {
      ctx.drawImage(dot('255,252,246'), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    } else if (p.kind === 'petal') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin + p.life * 1.4);
      ctx.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(p.life * 2.2)));
      ctx.fillStyle = '#f9b8cb';
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 1.55);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'meteor') {
      var g = ctx.createLinearGradient(p.x, p.y, p.x + 190, p.y - 80);
      g.addColorStop(0, 'rgba(255,255,255,.95)');
      g.addColorStop(1, 'rgba(170,210,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 190, p.y - 80);
      ctx.stroke();
    } else if (p.kind === 'glint') {
      var r = p.size * Math.sin(Math.PI * t) * 1.6;
      ctx.globalAlpha = p.alpha * Math.sin(Math.PI * t);
      ctx.drawImage(dot(p.color), p.x - r, p.y - r, r * 2, r * 2);
      ctx.fillStyle = 'rgba(' + p.color + ',.9)';
      ctx.fillRect(p.x - r * 1.5, p.y - 0.7, r * 3, 1.4);
      ctx.fillRect(p.x - 0.7, p.y - r * 1.5, 1.4, r * 3);
    } else {
      ctx.drawImage(dot(p.color), p.x - p.size * 3, p.y - p.size * 3, p.size * 6, p.size * 6);
      ctx.fillStyle = 'rgb(' + p.color + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 0.7 * (1 - t * 0.5), 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawProp(ctx, s, name, light) {
    var box = (ART.props[light] || {})[name];
    var img = pic('props-' + light);
    if (!box || !img) { return; }
    var x = box[2];
    var y = box[3];
    var move = MOVE[name];
    if (move) {
      var a = project(0, 0);
      var b = project(move[0], move[1]);
      x += Math.round(b[0] - a[0]);
      y += Math.round(b[1] - a[1]);
    }
    var age = s.born[name] == null ? 9 : s.clock - s.born[name];
    if (age < 0) { return; }
    if (age < 0.7) {   // 新しく買った物は弾んで現れる
      var t = age / 0.7;
      var k = 1 + Math.pow(2, -9 * t) * Math.sin((t * 9 - 0.75) * 2.1) * 0.8;
      var cx = x + box[4] * 0.35;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 5);
      ctx.translate(cx, y + box[5]);
      ctx.scale(k, k);
      ctx.translate(-cx, -(y + box[5]));
      ctx.drawImage(img, box[0], box[1], box[4], box[5], x, y, box[4], box[5]);
      ctx.restore();
      return;
    }
    ctx.drawImage(img, box[0], box[1], box[4], box[5], x, y, box[4], box[5]);
  }

  function draw() {
    var s = stage;
    if (!s || !s.view) { return; }
    var ctx = s.ctx;
    var light = lightOf(s.view.level);
    var shop = pic(s.shop);
    if (!shop) { return; }
    var old = s.fade < 1 && pic(s.old);
    ctx.globalAlpha = 1;
    if (old) {
      ctx.drawImage(old, 0, 0, W, H);
      ctx.globalAlpha = s.fade;
    }
    ctx.drawImage(shop, 0, 0, W, H);
    ctx.globalAlpha = 1;

    // 敷地の中: 奥から手前へ。店へ入るお客さんも小物の間を通る
    var guests = s.walkers.filter(function (m) { return Math.abs(m.x) < 6.5 && Math.abs(m.y) < 6.5; });
    var street = s.walkers.filter(function (m) { return guests.indexOf(m) < 0; });
    var list = s.props.filter(function (n) { return !ON_WALK[n]; }).map(function (n) {
      var box = (ART.props[light] || {})[n] || [0, 0, 0, 0, 0, 0, 0];
      return { y: box[6], draw: function () { drawProp(ctx, s, n, light); } };
    }).concat(guests.map(function (m) {
      return { y: project(m.x, m.y)[1], draw: function () { drawWalker(ctx, m, light); } };
    }));
    list.sort(function (a, b) { return a.y - b.y; });
    list.forEach(function (o) { o.draw(); });
    s.props.filter(function (n) { return ON_WALK[n]; }).forEach(function (n) { drawProp(ctx, s, n, light); });

    var byDepth = function (a, b) { return (a.x - a.y) - (b.x - b.y); };
    street.sort(byDepth).forEach(function (m) { drawWalker(ctx, m, light); });
    s.cars.sort(byDepth).forEach(function (m) { drawCar(ctx, m, light, s.clock); });

    if (light !== 'day') { ctx.globalCompositeOperation = 'lighter'; }
    s.fx.forEach(function (p) { if (p.kind !== 'petal') { drawFx(ctx, p); } });
    ctx.globalCompositeOperation = 'source-over';
    s.fx.forEach(function (p) { if (p.kind === 'petal') { drawFx(ctx, p); } });
    if (old) {   // 新しい店が建つ瞬間の光
      ctx.globalAlpha = Math.sin(Math.PI * s.fade) * 0.75;
      ctx.drawImage(dot('255,240,200'), -200, -500, W + 400, H + 900);
      ctx.globalAlpha = 1;
    }
    drawCoins(ctx, s);
  }

  function drawCoins(ctx, s) {
    var img = pic('coin');
    s.coins.forEach(function (c) {
      var t = (c.life - c.wait) / 1.9;
      if (t < 0) { return; }
      var y = c.y - 150 * (1 - Math.pow(1 - t, 2.4));
      ctx.globalAlpha = clamp(t < 0.1 ? t * 10 : (1 - t) * 3, 0, 1);
      if (c.text) {
        ctx.font = '800 46px "Avenir Next", "Hiragino Sans", "Noto Sans JP", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 11;
        ctx.strokeStyle = 'rgba(58,30,10,.88)';
        ctx.strokeText(c.text, c.x, y);
        ctx.fillStyle = '#ffe08a';
        ctx.fillText(c.text, c.x, y);
      } else if (img) {
        var f = Math.floor(c.life * 13 + c.turn) % 8;
        ctx.drawImage(img, f * 96, 0, 96, 96, c.x - c.size / 2, y - c.size / 2, c.size, c.size);
      }
      ctx.globalAlpha = 1;
    });
  }

  // ------------------------------------------------------------ 外から使う口

  function signature(view) {
    return JSON.stringify([view.level, view.interior || 0, propsFor(view).sort(), tiersOf(view).chapter >= FIREWORK_TIER]);
  }

  /**
   * 店の絵を更新する。見た目が変わったときだけ true を返す。
   * 自動売上のたびに呼ばれるので、同じ店なら動いている人や車をそのまま続ける。
   */
  function render(node, view) {
    var level = clamp(Math.round(view.level) || 1, 1, MAX_LEVEL);
    view = { level: level, interior: view.interior || 0, tiers: tiersOf(view), from: view.from };
    if (!stage || stage.node !== node) {
      if (stage && stage.watch) { stage.watch.disconnect(); }
      stage = newStage(node);
    }
    var s = stage;
    var sig = signature(view);
    if (s.sig === sig) { wake(); return false; }
    var first = !s.view;
    var before = first ? (view.from && view.from < level ? { level: view.from } : null) : s.view;
    var light = lightOf(level);
    s.sig = sig;

    var names = propsFor(view);
    var fresh = first ? [] : names.filter(function (n) { return s.props.indexOf(n) < 0; });
    s.props = names;
    s.view = view;
    s.shop = 'shop-' + two(level);
    // 器が絵より横長だと上下が切れる。背の高い店は塔やドームの先を残し、下の車道から切る
    s.canvas.style.objectPosition = '50% ' + (TALL[level] ? 6 : 42) + '%';
    if (before && before.level !== level) {
      s.old = 'shop-' + two(before.level);
      s.fade = 0;
      if (first) { load(s.old); }
    }
    if (first || (before && lightOf(before.level) !== light)) {
      s.walkers = [];
      s.cars = [];
      s.fx = [];
      for (var i = crowdSize(view); i > 0; i--) { spawnWalker(s, true); }
    }
    load('coin');
    load(s.shop, function () {
      if (stage !== s) { return; }
      node.classList.add('ready');
      if (before && before.level !== level) {
        s.fade = 0;
        if (!reducedMotion()) {
          for (var b = 0; b < 5; b++) { burst(s, rnd(400, W - 400), rnd(160, 460), rnd(160, 300), 40); }
        } else { s.fade = 1; }
      }
      wake();
    });
    ['props-', 'people-', 'cars-'].forEach(function (kind) {
      load(kind + light, function () {
        if (stage !== s) { return; }
        if (kind === 'props-' && fresh.length && !reducedMotion()) {
          fresh.forEach(function (n, k) {
            s.born[n] = s.clock + 0.15 + k * 0.12;
            var box = (ART.props[light] || {})[n];
            if (box) { burst(s, box[2] + box[4] * 0.35, box[3] + box[5] * 0.5, 130, 16); }
          });
        }
        wake();
      });
    });
    wake();
    return true;
  }

  /** 自動売上が入ったときだけ呼ばれる。店先からコインが浮かぶ。 */
  function earn(label) {
    var s = stage;
    if (!s || !s.view || reducedMotion()) { return; }
    var at = project(DOOR[0], DOOR[1], 2.6);
    var n = clamp(3 + Math.floor(s.view.level / 3), 3, 8);
    for (var i = 0; i < n; i++) {
      s.coins.push({ x: at[0] + rnd(-150, 150), y: at[1] + rnd(-20, 60), size: rnd(46, 66), turn: rnd(0, 8), life: 0, wait: i * 0.07 });
    }
    if (label) { s.coins.push({ x: at[0], y: at[1] - 50, text: label, life: 0, wait: 0.1 }); }
    wake();
  }

  /** 店舗数 → 星の絵。1, 2, 4, … 2048 の12枚。 */
  function networkStage(count) {
    return clamp(Math.floor(Math.log(Math.max(1, count)) / Math.LN2 + 1e-9), 0, 11);
  }
  function networkMap(view) {
    return '<img class="csn-img' + (view.locked ? ' locked' : '') + '" src="' + src('network-' + two(networkStage(view.storeCount || 1)))
      + '" width="960" height="600" alt="" decoding="sync">';
  }

  /** 店だけを切り抜いた小さな絵の置き場所。 */
  function thumb(level) { return src('thumb-' + two(clamp(level, 1, MAX_LEVEL))); }

  window.CafeScene = {
    render: render,
    earn: earn,
    networkMap: networkMap,
    thumb: thumb,
    maxLevel: MAX_LEVEL,
    // 検査用（tools/check-cafe-scene.js）
    propsFor: propsFor,
    lightOf: lightOf,
    networkStage: networkStage,
    project: project,
    tracks: TRACKS
  };
})();
