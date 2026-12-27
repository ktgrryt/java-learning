/* カフェの店構えと店舗網の絵。
 *
 * 絵そのものは tools/cafe-art（Blender）で描いて web/cafe/ に置いた画像で、
 * ここは「どれを、どこへ、どの順で重ねるか」と「動き」だけを受け持つ。
 *
 *   店の絵（外 shop-NN・中 room-NN。行き来の間は両方を重ねる）＋ 買った設備（props-光）＋ 買った飾り（decor-光）＋ 店内の家具（front-NN。設備や人の手前にも来る）＋ 人（people-光）＋ 車（cars-光）＋ 湯気・花火・コイン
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

  /**
   * 外観の絵 → 店内の絵の、画面での移り方 [倍率, 横, 縦]。
   * 店内は家具と人が並べるよう、街ごと同じ倍率で大きく描いてある（tools/cafe-art/render.py の nearer）。
   * 近づくときに同じだけ大きくすれば、建物と街の大きさの比が外と中で変わらない。
   */
  function entry(level) {
    var e = (ART.enter || {})[level] || [1, 0, 0];
    var from = project(0, 0, 0);
    var to = project(e[1], e[2], 0);
    return [e[0], to[0] - e[0] * from[0], to[1] - e[0] * from[1]];
  }

  /** 店のランクで変わる光。小物・人・車も同じ光で描いた組を使う。 */
  function lightOf(level) {
    return level <= 5 ? 'day' : level <= 7 ? 'dusk' : level <= 11 ? 'night' : 'space';
  }

  // ------------------------------------------------------------ 設備 → 小物

  /* 店内の設備。1系統に1か所だけ置き場所があり、いまのランクの1点が前の品に代わって立つ。
     全部を並べるとごちゃついて、1点ごとの違いが見えなくなるため。並びはランク1〜16で、
     置き場所と大きさは絵を描く側（tools/cafe-art/render.py の GEAR と SPOTS）が決める。 */
  var TRACKS = {
    sales: 'mat menuboard grindstand espressobar roaster pos cupstatue flagroaster airboard globe holosign goldcup cloudtower orrery hourglass altar'.split(' '),
    cups: 'mugs handmill brew barseats kitchen mobile delivery robot smartkitchen lab orbitroaster planetbrew cluster sunball singularity omega'.split(' '),
    chapter: 'stampdesk dripstand pastry livestage longtable beancrates packline catering festbar ferris summit roundtable galaxybar musicbox portal genesis'.split(' '),
    tips: 'tipjar cookies latte cakes flight school vipseat concierge sofa champagne chest trophy oracle starbar wisdom throne'.split(' '),
    review: 'refill memoboard shelfcase herbs siphon journal bell archive clock library bookcase memroaster neural corridor memory immortal'.split(' '),
    auto: 'warmpot selfbar kiosk brewline checkout server forecast control vending autocafe grid aicore cloudcore dronedock quantum eternalai'.split(' ')
  };
  /* 店の外の飾り。設備が増えるごとに花や街灯が加わり、外の絵（トップページ）に出る。 */
  var INTERIOR = ['pots', 'planters', 'hedge', 'lights', 'lamps', 'topiary', 'arch', 'cats'];
  /* スペシャルアイテムのid → 品の絵。店内には置かず、アイテム画面のコレクション棚に並べる
     （全25種を店の絵へ足すとごちゃついて、設備で店が育つ様子が見えなくなるため）。 */
  var ITEM_PROPS = {
    persistence_dripper: 'drip_statue', first_try_tamper: 'tamper', golden_bean: 'stampbook', lucky_coin: 'luckycoin',
    attendance_calendar: 'madeleine', quiz_crown: 'megaphone', rush_bell: 'rushbell', review_chain_blend: 'boostblend',
    food_truck: 'truck', fortune_cat: 'holecake', fever_bell: 'mapboard', vip_guest_card: 'invitation', java_relic: 'toolbox',
    espresso_synergy: 'droplet', golden_lucky_coin: 'goldencoin', quiz_festival_pass: 'notebook', lifelong_trophy: 'lifetrophy',
    part_java_se: 'ooroaster', part_advanced_java: 'pipeline', part_practical_java: 'threads', part_jakarta_ee: 'hq',
    part_professional_java: 'triblend', part_production_java: 'ctltower', part_sdlc: 'blueprint', part_business_capstone: 'crown'
  };
  var FIREWORK_TIER = 13;

  function tiersOf(view) {
    var t = view.tiers || {};
    return {
      sales: t.sales || 0, cups: t.cups || 0, chapter: t.chapter || 0,
      tips: t.tips || 0, review: t.review || 0, auto: t.auto || 0, interior: view.interior || 0
    };
  }

  /** いま並ぶ物の名前。店の中には設備、外には花や街灯が出る。買った飾りは、置いた側だけに出る（屋台は全部が両方に出る）。 */
  function propsFor(view) {
    var tiers = tiersOf(view);
    var outside = INTERIOR.slice(0, tiers.interior).concat(view.decor || []);
    if (!view.inside && !openAir(view.level)) { return outside; }
    var gear = Object.keys(TRACKS).map(function (track) {
      return TRACKS[track][Math.min(tiers[track], MAX_LEVEL) - 1];
    }).filter(Boolean).concat(view.decorInside || []);
    // 屋台には自前の柵があるので、生垣は植えない（席と重なる）
    return openAir(view.level) ? outside.filter(function (name) { return name !== 'hedge'; }).concat(gear) : gear;
  }

  /**
   * 壁の無い店（ランク1の屋台）か。外から見た姿が店のすべてなので、外観と客席で同じ1枚の絵を使い、
   * 設備も飾りも両方に出す。客席を見るときは、同じ場面に近づくだけにする。
   */
  function openAir(level) { return level === 1; }
  var NEAR = { k: 1.4, x: 960, y: 560 };   // 屋台に近づく倍率と、そのとき動かない1点（敷地の真ん中）

  var TRACK_OF = {};
  Object.keys(TRACKS).forEach(function (track) { TRACKS[track].forEach(function (name) { TRACK_OF[name] = track; }); });
  /* 入口の敷物だけは、間取りが変わっても入口にある（render.py の AWAY）。 */
  delete TRACK_OF.mat;
  /** 間取りごとの設備の置き場所。絵のシートの位置から [横, 縦] にどれだけ動かすか。 */
  function shiftOf(name, level) {
    var spots = (ART.spots || {})[level] || {};
    return spots[name] || spots[TRACK_OF[name]] || [0, 0];
  }

  /** 店内の家具の絵。設備や人と奥行き順に重ねるため、背景とは別に1つずつ切り出してある。 */
  function furniture(level) { return (ART.fronts || {})[level] || []; }

  /** 背景の絵。外は店構え、中は同じ場所で屋根と手前の壁を外した店内。屋台は1枚だけ。 */
  function backdrop(level, inside) { return (inside && !openAir(level) ? 'room-' : 'shop-') + two(level); }

  /** その品の絵の名前。track は設備の系統（店内に置かれる物と同じ）か 'item'。まだ絵が無ければ null。 */
  function propOf(track, item) {
    if (track === 'item') { return ITEM_PROPS[item.id] || null; }
    return (TRACKS[track] || [])[item.tier - 1] || null;
  }

  var ICON_COLS = 8;
  /** 買い物の画面に出す品の絵（店内に置かれる物と同じ形）。絵が無ければ空文字を返す。 */
  function icon(name) {
    var sheet = (ART.decorIcons || []).indexOf(name) >= 0 ? 'decor-icons' : 'icons';
    var icons = (sheet === 'icons' ? ART.icons : ART.decorIcons) || [];
    var at = icons.indexOf(name);
    if (at < 0) { return ''; }
    var rows = Math.ceil(icons.length / ICON_COLS);
    return '<i class="cafe-icon" aria-hidden="true" style="background-image:url(' + src(sheet) + ');background-size:'
      + ICON_COLS * 100 + '% ' + rows * 100 + '%;background-position:' + (at % ICON_COLS) / (ICON_COLS - 1) * 100 + '% '
      + (rows > 1 ? Math.floor(at / ICON_COLS) / (rows - 1) * 100 : 0) + '%"></i>';
  }

  // ---------------------------------------------------------------- 画像

  var images = {};
  /** 画像を読み込む。読み終えたら done を呼ぶ（読めなくても絵が1つ欠けるだけにする）。 */
  function load(name, done) {
    var entry = images[name];
    if (!entry) {
      entry = images[name] = { img: new Image(), ready: false, failed: false, wait: [] };
      entry.img.onload = function () {
        entry.ready = true;
        entry.wait.splice(0).forEach(function (fn) { fn(); });
      };
      entry.img.onerror = function () { entry.failed = true; entry.wait.length = 0; };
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
  /** 読み終わったか（読めなかったものも、もう待たない）。 */
  function settled(name) {
    var entry = images[name];
    return !!entry && (entry.ready || entry.failed);
  }

  // ---------------------------------------------------------------- 舞台

  var stage = null;   // { canvas, ctx, view, ... } 画面に1つだけ

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* 湯気の出どころ [x, y, z, 大きさ]。店のカップや煙突の口。 */
  var STEAM = {
    1: [[-0.7, 2.7, 2.0, 0.6]],
    2: [[-1.2, 1.2, 5.6, 1]],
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

  var STEAM_INSIDE = [[1.1, 5.2, 1.95, 0.6]];   // カウンターのエスプレッソマシン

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
      view: null, props: [], born: {}, births: [], zoom: null, walkers: [], guests: [], cars: [], fx: [], coins: [],
      // mix: 0 = 外から見た店、1 = 店内。cam: どこまで近づいたか（0 = 外、1 = 店内）とその速さ。walk: 出入りの途中
      mix: 0, cam: { at: 0, v: 0 }, walk: null, layer: null,
      oldLevel: 0, fade: 1, visible: true, running: false,
      last: 0, clock: 0, nextWalker: 0, nextGuest: 0, nextCar: 0, nextFirework: 2, nextStar: 3, puff: 0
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
  function doorPath(level) {
    var space = lightOf(level) === 'space';
    var r = space ? 6.6 : 7.3;
    var start = space ? 6.6 : 14.5;
    return [Math.random() < 0.5 ? [-start, -r] : [r, start], [r, -r]]
      .concat(openAir(level) ? [[0.7, -0.7], [0.1, 1.4]] : [[DOOR[0] + 0.55, DOOR[1] - 0.55]]);   // 屋台は荷車の前まで
  }
  /** 店内のお客さんは、入口から注文台の前まで歩く。 */
  function counterPath() { return [[7.2, -7.2], [1.6, -1.6], [1.6, 1.8]]; }

  /** 外を歩く人の数。店内の絵には、これとは別に queueSize 人までいる。 */
  function crowdSize(view) {
    var t = tiersOf(view);
    // 宇宙の足場は街の歩道より狭いので、少なめに抑える
    return clamp(Math.round(2 + view.level * 0.45 + (t.sales + t.chapter) * 0.12), 2, lightOf(view.level) === 'space' ? 8 : 12);
  }
  function queueSize(view) { return clamp(Math.round(crowdSize(view) * 0.6), 1, 6); }

  function walker(path, space, back, scatter) {
    var m = mover(back ? path.reverse() : path, rnd(0.95, 1.3));
    m.kind = Math.floor(Math.random() * (space ? 4 : 8));
    m.total = lengthOf(m.path);
    if (scatter) { advance(m, Math.random() * m.total * 0.9 / m.speed); }
    return m;
  }
  function spawnWalker(s, scatter) {
    var space = lightOf(s.view.level) === 'space';
    var guest = Math.random() < 0.4;
    var back = Math.random() < 0.5;
    var m = walker(guest ? doorPath(s.view.level) : streetPath(space, back ? 0 : 1), space, guest && back, scatter);
    m.guest = guest;
    m.fadeIn = space || (guest && back);
    m.fadeOut = space || (guest && !back);
    s.walkers.push(m);
  }
  /** 店内の絵に出る人。お客さんのほかに、店のすぐ前の広場を通る人もいる。 */
  function spawnGuest(s, scatter) {
    var passing = Math.random() < 0.45;
    var path = passing ? [[-7.6, -7.3], [7.3, -7.3], [7.3, 7.6]] : counterPath();
    var m = walker(path, lightOf(s.view.level) === 'space', Math.random() < 0.5, scatter);
    m.fadeIn = m.fadeOut = true;
    s.guests.push(m);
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
    walkThrough(s, dt);
    var inside = s.mix > 0.5 && !openAir(view.level);      // 湯気や花びらは、いま濃く見えている側に合わせる
    s.fade = Math.min(1, s.fade + dt / 0.9);
    if (s.zoom) {
      s.zoom.t += dt;
      if (s.zoom.t > s.zoom.end) { endZoom(s); }
    }
    s.births = s.births.filter(function (b) {
      if (s.clock < b.at) { return true; }
      var box = placed(b.name, lightOf(view.level), view.level);
      if (box) { burst(s, box.x + box.w * 0.35, box.y + box.h * 0.5, 130, b.big ? 30 : 16); }
      return false;
    });

    s.walkers.forEach(function (m) { advance(m, dt); });
    s.walkers = s.walkers.filter(function (m) { return !m.done; });
    s.nextWalker -= dt;
    if (s.nextWalker <= 0) {
      if (s.walkers.length < crowdSize(view)) { spawnWalker(s, false); }
      s.nextWalker = rnd(0.7, 2.2);
    }

    s.guests.forEach(function (m) { advance(m, dt); });
    s.guests = s.guests.filter(function (m) { return !m.done; });
    s.nextGuest -= dt;
    if (s.nextGuest <= 0) {
      if (s.guests.length < queueSize(view)) { spawnGuest(s, false); }
      s.nextGuest = rnd(1.6, 4.5);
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
      (inside ? STEAM_INSIDE : STEAM[view.level] || []).forEach(function (p) {
        var at = project(p[0], p[1], p[2]);
        s.fx.push({
          kind: 'puff', x: at[0] + rnd(-6, 6) * p[3], y: at[1], vx: rnd(3, 11), vy: -rnd(20, 30) * p[3],
          size: 10 * p[3], grow: 13 * p[3], life: 0, max: rnd(2, 2.8), alpha: space || view.level > 5 ? 0.2 : 0.34
        });
      });
      // 花びら（春の村と、桜の街）
      if (!inside && (view.level <= 3 || view.level === 10) && Math.random() < 0.3) {
        s.fx.push({
          kind: 'petal', x: rnd(200, W), y: rnd(-20, 300), vx: -rnd(18, 42), vy: rnd(24, 44),
          size: rnd(4, 7), spin: rnd(0, 6), life: 0, max: 11, alpha: view.level === 10 ? 0.6 : 0.85
        });
      }
      // 宇宙と殿堂のきらめき
      if (space && !inside && Math.random() < 0.4) {
        s.fx.push({
          kind: 'glint', x: rnd(60, W - 60), y: rnd(30, 460), vx: 0, vy: 0, size: rnd(5, 13),
          life: 0, max: rnd(0.8, 1.6), alpha: 0.8, color: view.level === 16 ? '255,226,150' : '215,232,255'
        });
      }
    }
    // 流れ星
    if (space && !inside) {
      s.nextStar -= dt;
      if (s.nextStar <= 0) {
        s.nextStar = rnd(5, 12);
        s.fx.push({ kind: 'meteor', x: rnd(500, W + 200), y: rnd(-40, 220), vx: -900, vy: 380, life: 0, max: 0.9, alpha: 1 });
      }
    }
    // 花火（イベント設備の後半）
    if (!inside && tiersOf(view).chapter >= FIREWORK_TIER) {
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

  /** 買った物を見せている間は、その前を横切る人と車を薄くする。 */
  function clearView(at, reach) {
    var focus = stage.zoom;
    if (!focus) { return 1; }
    var d = Math.sqrt(Math.pow(at[0] - focus.x, 2) + Math.pow(at[1] - focus.y, 2)) - focus.size * 0.5 - reach;
    return clamp(0.12 + d / 70, 0.12, 1);
  }

  function drawWalker(ctx, m, light) {
    var at = project(m.x, m.y, 0.05);
    var a = clearView([at[0], at[1] - 45], 30);
    if (m.fadeIn) { a = Math.min(a, m.dist / 0.8); }
    if (m.fadeOut) { a = Math.min(a, (m.total - m.dist) / 0.8); }
    var frame = Math.floor(m.dist / STRIDE * WALK_FRAMES) % WALK_FRAMES;
    var n = (m.kind * 6 + m.dir) * WALK_FRAMES + frame;
    sprite(ctx, 'people-' + light, n % 16, Math.floor(n / 16), 132, 132, 44, 112, at, clamp(a, 0, 1));
  }

  function drawCar(ctx, m, light, clock) {
    var at = project(m.x, m.y, 0);
    if (light === 'space') { at[1] += Math.sin(clock * 1.6 + m.wave) * 7 - 44; }
    var a = light === 'space' ? clamp(Math.min(m.dist, 38 - m.dist) / 2, 0, 1) : 1;
    a = Math.min(a, clearView([at[0], at[1] - 40], 100));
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

  /** 小物の、シート上の切り出し位置と舞台での位置。level は店のランク。 */
  function placed(name, light, level) {
    var sheet = 'props-';
    var box = (ART.props[light] || {})[name];
    if (!box) {
      sheet = 'decor-';
      box = ((ART.decor || {})[light] || {})[name];
    }
    if (!box) { return null; }
    var by = shiftOf(name, level);
    return { sheet: sheet + light, sx: box[0], sy: box[1], x: box[2] + by[0], y: box[3] + by[1], w: box[4], h: box[5], depth: box[6] + by[1] };
  }

  function drawProp(ctx, s, name, light) {
    var box = placed(name, light, s.view.level);
    var img = box && pic(box.sheet);
    if (!img) { return; }
    var x = box.x;
    var y = box.y;
    var age = s.born[name] == null ? 9 : s.clock - s.born[name];
    if (age < 0) { return; }
    if (age < 0.7) {   // 新しく買った物は弾んで現れる
      var t = age / 0.7;
      var k = 1 + Math.pow(2, -9 * t) * Math.sin((t * 9 - 0.75) * 2.1) * 0.8;
      var cx = x + box.w * 0.35;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 5);
      ctx.translate(cx, y + box.h);
      ctx.scale(k, k);
      ctx.translate(-cx, -(y + box.h));
      ctx.drawImage(img, box.sx, box.sy, box.w, box.h, x, y, box.w, box.h);
      ctx.restore();
      return;
    }
    ctx.drawImage(img, box.sx, box.sy, box.w, box.h, x, y, box.w, box.h);
  }

  /** 外か店内のどちらか一方を、奥から手前へ描く。 */
  function drawSide(ctx, s, inside) {
    var light = lightOf(s.view.level);
    var open = openAir(s.view.level);
    inside = inside && !open;
    var shop = pic(backdrop(s.view.level, inside));
    if (!shop) { return false; }
    var old = s.fade < 1 && s.oldLevel && pic(backdrop(s.oldLevel, inside));
    ctx.globalAlpha = 1;
    if (old) {
      ctx.drawImage(old, 0, 0, W, H);
      ctx.globalAlpha = s.fade;
    }
    ctx.drawImage(shop, 0, 0, W, H);
    ctx.globalAlpha = 1;

    // 敷地の中: 奥から手前へ。お客さんも小物の間を通る
    var out = s.walkers.filter(function (m) { return m.guest && Math.abs(m.x) < 6.5 && Math.abs(m.y) < 6.5; });
    var street = s.walkers.filter(function (m) { return out.indexOf(m) < 0; });
    var depth = function (n) { return (placed(n, light, s.view.level) || { depth: 0 }).depth; };
    var names = open || inside === s.view.inside ? s.props
      : propsFor({ level: s.view.level, inside: inside, interior: s.view.interior, tiers: s.view.tiers, decor: s.view.decor, decorInside: s.view.decorInside });
    var list = names.map(function (n) {
      return { y: depth(n), draw: function () { drawProp(ctx, s, n, light); } };
    }).concat((inside ? s.guests : out).map(function (m) {
      return { y: project(m.x, m.y)[1], draw: function () { drawWalker(ctx, m, light); } };
    }));
    var tables = (inside || open) && pic('front-' + two(s.view.level));
    if (tables) {
      furniture(s.view.level).forEach(function (f) {
        list.push({ y: f[6], draw: function () {
          ctx.globalAlpha = s.fade;
          ctx.drawImage(tables, f[0], f[1], f[4], f[5], f[2], f[3], f[4], f[5]);
          ctx.globalAlpha = 1;
        } });
      });
    }
    list.sort(function (a, b) { return a.y - b.y; });
    list.forEach(function (o) { o.draw(); });

    // 店内から見える外の車は、街と同じだけ大きくして、外観で見ていた所にそのまま続ける。
    // 通行人は店内の人と並んで見えるので大きくせず、広場を歩く人（s.guests）に代わる
    var near = entry(s.view.level);
    ctx.save();
    if (inside) {
      ctx.transform(near[0], 0, 0, near[0], near[1], near[2]);
      if (near[0] > 1) { street = []; }
    }
    var byDepth = function (a, b) { return (a.x - a.y) - (b.x - b.y); };
    street.sort(byDepth).forEach(function (m) { drawWalker(ctx, m, light); });
    s.cars.sort(byDepth).forEach(function (m) { drawCar(ctx, m, light, s.clock); });
    ctx.restore();
    return true;
  }

  /** 近づき具合に合わせて、外か店内の絵の座標を画面へ移す。 */
  function approach(ctx, s, inside) {
    var e = entry(s.view.level);
    var c = s.cam.at;
    var k;
    var x = W / 2;
    var y = H * 0.55;
    if (e[0] > 1) {
      // 外は1倍から e[0] 倍へ。店内の絵はその同じ動きの続きで、着いたときにちょうど1倍になる
      k = Math.pow(e[0], inside ? c - 1 : c);
      x = e[1] / (1 - e[0]);     // どちらの絵でも動かない1点
      y = e[2] / (1 - e[0]);
    } else {
      k = Math.pow(NEAR.k, c);
      x = NEAR.x;
      y = NEAR.y;
    }
    ctx.transform(k, 0, 0, k, x * (1 - k), y * (1 - k));
  }

  function draw() {
    var s = stage;
    if (!s || !s.view) { return; }
    var ctx = s.ctx;
    var light = lightOf(s.view.level);
    ctx.globalAlpha = 1;
    ctx.save();
    zoomIn(ctx, s);
    if (openAir(s.view.level)) { approach(ctx, s); }     // 屋台は1枚の絵に近づくだけ。着いたあとも近いまま
    // 出入りの途中は、外と店内を同じカメラで描いて重ねる。屋根と手前の壁が溶けるように見える
    var both = s.walk && !openAir(s.view.level);
    if (!(both ? drawBoth(ctx, s) : drawSide(ctx, s, s.mix > 0))) { ctx.restore(); return; }
    if (both) { approach(ctx, s, s.mix > 0.5); }

    if (light !== 'day') { ctx.globalCompositeOperation = 'lighter'; }
    s.fx.forEach(function (p) { if (p.kind !== 'petal') { drawFx(ctx, p); } });
    ctx.globalCompositeOperation = 'source-over';
    s.fx.forEach(function (p) { if (p.kind === 'petal') { drawFx(ctx, p); } });
    if (s.fade < 1 && s.opening) {   // 新しい店が建つ瞬間の光
      ctx.globalAlpha = Math.sin(Math.PI * s.fade) * 0.75;
      ctx.drawImage(dot('255,240,200'), -200, -500, W + 400, H + 900);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    if (!s.zoom) { drawCoins(ctx, s); }
  }

  /** 絵の四辺を、幅 rim だけ透けさせる。 */
  function feather(ctx, rim) {
    ctx.globalCompositeOperation = 'destination-out';
    [[0, 0, 1, 0], [W, 0, -1, 0], [0, 0, 0, 1], [0, H, 0, -1]].forEach(function (e) {
      var g = ctx.createLinearGradient(e[0], e[1], e[0] + e[2] * rim, e[1] + e[3] * rim);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.35, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  /** 近づきながら、外の絵の上に店内を mix の濃さで重ねる。まだ何も描けないときは false。 */
  function drawBoth(ctx, s) {
    ctx.save();
    approach(ctx, s, false);
    var drawn = drawSide(ctx, s, false);
    ctx.restore();
    if (s.mix <= 0 || !pic(backdrop(s.view.level, true))) { return drawn; }
    if (!s.layer) {
      s.layer = document.createElement('canvas');
      s.layer.width = W;
      s.layer.height = H;
    }
    var over = s.layer.getContext('2d');
    over.clearRect(0, 0, W, H);
    over.save();
    approach(over, s, true);
    drawSide(over, s, true);
    over.restore();
    // 着く前の店内の絵は画面より少し小さい。四角い縁が見えないよう、まわりを外の絵へなじませる
    var rim = 900 * (1 - s.cam.at);
    if (rim > 1 && entry(s.view.level)[0] > 1) { feather(over, rim); }
    ctx.globalAlpha = ease(s.mix);
    ctx.drawImage(s.layer, 0, 0);
    ctx.globalAlpha = 1;
    return true;
  }

  // ------------------------------------------------------------ 外と店内の行き来

  var WALK_FADE = 1.4;     // 屋根が溶ける（閉じる）秒数
  var WALK_PACE = 2;       // 近づく速さ。大きいほど速い

  /**
   * 外と店内の間を歩いて移る。店へまっすぐ近づき、着く手前で屋根が溶ける。出るときはその逆。
   * 途中で行き先が変わっても、いまの近さと濃さからそのまま続ける。
   */
  function walkThrough(s, dt) {
    var w = s.walk;
    if (!w) { return; }
    // 移る先の絵が届くまでは、歩き出さずに待つ
    if (!settled(backdrop(s.view.level, true)) || !settled(backdrop(s.view.level, false))) { return; }
    w.t += dt;
    if (w.t < w.hold) { return; }
    var to = s.view.inside ? 1 : 0;
    if (to || s.mix < 0.5) {     // 揺り戻しの出ないばね。出だしも止まり際も滑らかになる
      s.cam.v += (WALK_PACE * WALK_PACE * (to - s.cam.at) - 2 * WALK_PACE * s.cam.v) * dt;
      s.cam.at += s.cam.v * dt;
    }
    if (!to || s.cam.at > 0.8) {
      var was = s.mix > 0.5;
      s.mix = to ? Math.min(1, s.mix + dt / WALK_FADE) : Math.max(0, s.mix - dt / WALK_FADE);
      if (was !== s.mix > 0.5) {
        if (!openAir(s.view.level)) { s.fx = []; }
        if (s.onSide) { s.onSide(!!to); }
      }
    }
    if (s.mix === to && Math.abs(s.cam.at - to) < 0.001) { arrive(s); }
  }
  /** 行き先に着いた状態にする（途中で買い物をしたときなど、歩くのを省くときにも使う）。 */
  function arrive(s) {
    s.walk = null;
    s.mix = s.view.inside ? 1 : 0;
    s.cam = { at: s.mix, v: 0 };
    if (s.onSide) { s.onSide(!!s.mix); }
  }

  // ------------------------------------------------------- 買った物を見せる

  var ZOOM_IN = 0.55;
  var ZOOM_OUT = 0.7;
  function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  /** 影は右奥へ長く伸びるので、絵の枠の中心ではなく物そのものの中心へ寄る。 */
  function focusOf(name, light, level) {
    var box = placed(name, light, level);
    if (!box) { return null; }
    return { x: box.x + box.w * 0.4, y: box.y + box.h * 0.5, size: Math.max(box.w * 0.62, box.h) };
  }

  /** 屋台に近づいているとき、絵の上の点が画面のどこに見えるか。 */
  function onScreen(s, at) {
    var k = openAir(s.view.level) ? Math.pow(NEAR.k, s.cam.at) : 1;
    return [NEAR.x + (at[0] - NEAR.x) * k, NEAR.y + (at[1] - NEAR.y) * k];
  }

  /** 店の絵を、買った物へ寄せて戻す。 */
  function zoomIn(ctx, s) {
    var z = s.zoom;
    if (!z) { return; }
    var k = 1 + (z.k - 1) * Math.min(ease(z.t / ZOOM_IN), ease((z.end - z.t) / ZOOM_OUT));
    var x = clamp(z.x - W / (2 * k), 0, W - W / k);
    var y = clamp(z.y - H / (2 * k), 0, H - H / k);
    ctx.scale(k, k);
    ctx.translate(-x, -y);
  }
  function endZoom(s) {
    s.zoom = null;
    s.node.classList.remove('zooming');
  }

  /**
   * 買ったばかりの物へ寄って見せる。render のすぐ後に呼ぶ。
   * 見せる物が店内に無いとき（まだ絵が無い設備など）は何もせず false を返す。
   */
  function spotlight(name) {
    var s = stage;
    if (!s || !s.view || !name || s.props.indexOf(name) < 0) { return false; }
    var focus = focusOf(name, lightOf(s.view.level), s.view.level);
    if (!focus) { return false; }
    arrive(s);
    if (openAir(s.view.level)) {     // 近づいた分だけ、画面での位置と大きさが変わっている
      var near = onScreen(s, [focus.x, focus.y]);
      focus = { x: near[0], y: near[1], size: focus.size * Math.pow(NEAR.k, s.cam.at) };
    }
    endZoom(s);
    if (!reducedMotion()) {
      s.born[name] = s.clock + 0.5;
      s.births = s.births.filter(function (b) { return b.name !== name; });
      s.births.push({ name: name, at: s.born[name], big: true });
      s.zoom = { x: focus.x, y: focus.y, size: focus.size, k: clamp(H * 0.42 / focus.size, 1.3, 2.3), t: 0, end: 3.4 };
      s.node.classList.add('zooming');
    }
    wake();
    return true;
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
    return JSON.stringify([!!view.inside, view.level, view.interior || 0, propsFor(view).sort(), view.decor, view.decorInside, tiersOf(view).chapter >= FIREWORK_TIER]);
  }

  /**
   * 店の絵を更新する。見た目が変わったときだけ true を返す。
   * view.inside なら店内、無ければ外観。view.walk を付けると、前に見ていた側から歩いて移る
   * （秒数を入れると、歩き出す前にその間だけ立ち止まって見せる）。無ければその場で切り替わる。
   * view.onSide は、見えている側が外と店内で入れ替わったときに呼ぶ（引数は店内なら true）。
   * 自動売上のたびに呼ばれるので、同じ店なら動いている人や車をそのまま続ける。
   */
  function render(node, view) {
    var walk = view.walk;
    var onSide = view.onSide;
    var level = clamp(Math.round(view.level) || 1, 1, MAX_LEVEL);
    view = { level: level, interior: view.interior || 0, tiers: tiersOf(view), decor: view.decor || [], decorInside: view.decorInside || [], from: view.from, inside: !!view.inside };
    if (!stage || stage.node !== node) {
      if (stage && stage.watch) { stage.watch.disconnect(); }
      stage = newStage(node);
    }
    var s = stage;
    var sig = signature(view);
    if (onSide || !view.inside) { s.onSide = onSide; }
    if (s.sig === sig) { wake(); return false; }
    var first = !s.view;
    var before = first ? (view.from && view.from < level ? { level: view.from, inside: view.inside } : null) : s.view;
    var light = lightOf(level);
    var turned = !first && before.inside !== view.inside;
    var opening = !!before && before.level !== level;
    s.opening = opening || (s.opening && s.fade < 1);
    s.sig = sig;

    var names = propsFor(view);
    // 外から中へ移ったときの設備は、買ったばかりではないので弾ませない
    var fresh = first || turned ? [] : names.filter(function (n) { return s.props.indexOf(n) < 0; });
    s.props = names;
    s.view = view;
    if (turned) { endZoom(s); }
    if (turned && walk != null && !reducedMotion()) {
      s.walk = { t: 0, hold: s.walk ? 0 : walk };
    } else if (first || turned) {
      arrive(s);
      s.fx = [];
    }
    // 器が絵と違う縦横比だと端が切れる。店が中央に入るようにする
    s.canvas.style.objectPosition = '50% 46%';
    if (opening) {
      s.oldLevel = before.level;
      s.fade = 0;
      if (first) { load(backdrop(before.level, view.inside)); }
    }
    if (first || (before && lightOf(before.level) !== light)) {
      s.walkers = [];
      s.guests = [];
      s.cars = [];
      s.fx = [];
      for (var i = crowdSize(view); i > 0; i--) { spawnWalker(s, true); }
      for (i = queueSize(view); i > 0; i--) { spawnGuest(s, true); }
    }
    load('coin');
    if (furniture(level).length && (view.inside || s.walk || openAir(level))) { load('front-' + two(level), wake); }
    if (s.walk) { load(backdrop(level, !view.inside), shown); }
    load(backdrop(level, view.inside), function () {
      shown();
      if (stage === s && opening) {
        s.fade = 0;
        if (!reducedMotion()) {
          for (var b = 0; b < 5; b++) { burst(s, rnd(400, W - 400), rnd(160, 460), rnd(160, 300), 40); }
        }
        if (reducedMotion()) { s.fade = 1; }
      }
    });
    ['props-', 'people-', 'cars-'].concat(view.decor.length + view.decorInside.length ? ['decor-'] : []).forEach(function (kind) {
      load(kind + light, function () {
        if (stage !== s) { return; }
        if (!reducedMotion()) {
          fresh.filter(function (n) { return (placed(n, light, level) || {}).sheet === kind + light; }).forEach(function (n, k) {
            s.born[n] = s.clock + 0.15 + k * 0.12;
            s.births.push({ name: n, at: s.born[n] });
          });
        }
        wake();
      });
    });
    wake();
    return true;

    function shown() {
      if (stage !== s) { return; }
      node.classList.add('ready');
      wake();
    }
  }

  /** 自動売上が入ったときだけ呼ばれる。店内ではレジから、外では入口からコインが浮かぶ。 */
  function earn(label) {
    var s = stage;
    if (!s || !s.view || reducedMotion()) { return; }
    var at = openAir(s.view.level) ? onScreen(s, project(-0.7, 2.7, 1.9))
      : s.mix > 0.5 ? project(2.5, 3.1, 1.6) : project(DOOR[0], DOOR[1], 2.6);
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

  /** 店の絵の置き場所。 */
  function picture(level, inside) { return src(backdrop(clamp(level, 1, MAX_LEVEL), inside)); }

  window.CafeScene = {
    picture: picture,
    render: render,
    earn: earn,
    spotlight: spotlight,
    propOf: propOf,
    icon: icon,
    networkMap: networkMap,
    thumb: thumb,
    maxLevel: MAX_LEVEL,
    // 検査用（tools/check-cafe-scene.js）
    propsFor: propsFor,
    placed: placed,
    lightOf: lightOf,
    networkStage: networkStage,
    project: project,
    entry: entry,
    tracks: TRACKS,
    itemProps: ITEM_PROPS, interior: INTERIOR, placed: placed
  };
})();
