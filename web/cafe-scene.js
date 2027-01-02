/* カフェの店構えと店舗網の絵。
 *
 * 絵そのものは tools/cafe-art（Blender）で描いて web/cafe/ に置いた画像で、
 * ここは「どれを、どこへ、どの順で重ねるか」と「動き」だけを受け持つ。
 *
 *   店の絵（外 shop-NN・中 room-NN。行き来の間は両方を重ねる）＋ 買った設備（props-光）＋ 買った飾り（decor-光）＋ 店内の家具（front-NN。設備や人の手前にも来る）＋ 人（people-光。影は shades-光）＋ 車（cars-光）＋ 湯気・花火・コイン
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
  var MAX_LEVEL = 17;        // 店構えのランク
  var MAX_TIER = 16;         // 設備のランク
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
    return level <= 5 ? 'day' : level <= 7 ? 'dusk' : level <= 11 ? 'night' : level <= 16 ? 'space' : 'dusk';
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
  /* 店の人が一緒に描かれている設備（tools/cafe-art で staff() を呼ぶもの）。人は押しても動かさないので、これも揺らさない。 */
  var STAFFED = ['festbar', 'summit', 'concierge', 'galaxybar'];
  /* 店の外の飾り。設備が増えるごとに花や街灯が加わり、外の絵（トップページ）に出る。 */
  var INTERIOR = ['pots', 'planters', 'hedge', 'lights', 'lamps', 'topiary', 'arch', 'cats'];
  /* スペシャルアイテムのid → 品の絵。床には置かず、店に1つあるコレクション棚に並べる
     （全30種を店じゅうへ散らすとごちゃついて、設備で店が育つ様子が見えなくなるため）。
     棚は店の絵に描いてあり（tools/cafe-art/showcase.py）、買った品だけをここで自分の升に重ねる。 */
  var ITEM_PROPS = {
    persistence_dripper: 'drip_statue', first_try_tamper: 'tamper', golden_bean: 'stampbook', lucky_coin: 'luckycoin',
    attendance_calendar: 'madeleine', quiz_crown: 'megaphone', rush_bell: 'rushbell', review_chain_blend: 'boostblend',
    food_truck: 'truck', fortune_cat: 'holecake', fever_bell: 'mapboard', vip_guest_card: 'invitation', java_relic: 'toolbox',
    espresso_synergy: 'droplet', gossip_pigeon: 'pigeon', golden_lucky_coin: 'goldencoin', quiz_festival_pass: 'notebook', lifelong_trophy: 'lifetrophy', branch_lantern: 'chochin', crescendo_podium: 'conductor',
    part_java_se: 'ooroaster', part_advanced_java: 'pipeline', part_practical_java: 'threads', part_jakarta_ee: 'hq',
    part_professional_java: 'triblend', part_production_java: 'ctltower', part_sdlc: 'blueprint', part_business_capstone: 'appshield', meister_crown: 'crown', thanks_letter: 'thanks'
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
      return TRACKS[track][Math.min(tiers[track], MAX_TIER) - 1];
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

  /** 間取りごとの設備の置き場所。絵のシートの位置から [横, 縦] にどれだけ動かすか。 */
  function shiftOf(name, level) {
    return ((ART.spots || {})[level] || {})[name] || [0, 0];
  }

  /** 店内の家具の絵。設備や人と奥行き順に重ねるため、背景とは別に1つずつ切り出してある。 */
  function furniture(level) { return (ART.fronts || {})[level] || []; }
  /** 客が入れ替わる席。まだ用意していない店では空で、席の客は店の絵に描いてあるまま。 */
  function seatsOf(level, inside) { return (inside || openAir(level)) && (ART.seats || {})[level] || []; }

  /** 背景の絵。外は店構え、中は同じ場所で屋根と手前の壁を外した店内。屋台は1枚だけ。 */
  function backdrop(level, inside) { return (inside && !openAir(level) ? 'room-' : 'shop-') + two(level); }

  /** その品の絵の名前。track は設備の系統（店内に置かれる物と同じ）か 'item'。まだ絵が無ければ null。 */
  function propOf(track, item) {
    if (track === 'item') { return ITEM_PROPS[item.id] || null; }
    return (TRACKS[track] || [])[item.tier - 1] || null;
  }

  /** 棚に並ぶ品の名前。 */
  function goodsFor(view) {
    return (view.items || []).map(function (id) { return ITEM_PROPS[id]; }).filter(Boolean);
  }
  /** 棚の品の、シート（goods-光.webp）上の切り出し位置と舞台での位置。 */
  function shelved(name, light, level) {
    var g = ((ART.goods || {})[light] || {})[name];
    var foot = (ART.shelves || {})[level];
    return g && foot ? { sx: g[0], sy: g[1], x: foot[0] + g[2], y: foot[1] + g[3], w: g[4], h: g[5] } : null;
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
  var arrivals = 0;       // 届いた（読めないと分かった）絵の数。増えたら、画面の全体を描き直す
  /** 画像を読み込む。読み終えたら done を呼ぶ（読めなくても絵が1つ欠けるだけにする）。 */
  function load(name, done) {
    var entry = images[name];
    if (!entry) {
      entry = images[name] = { img: new Image(), ready: false, failed: false, wait: [] };
      var arrived = function () {
        entry.ready = true;
        arrivals++;
        entry.wait.splice(0).forEach(function (fn) { fn(); });
      };
      var asImage = function () {
        entry.img.onload = function () {
          // 画面を止めないよう、裏で展開してから使う
          if (UNPACKED.test(name) && window.createImageBitmap) {
            window.createImageBitmap(entry.img).then(function (whole) { entry.img = whole; arrived(); }, arrived);
          } else if (entry.img.decode) { entry.img.decode().then(arrived, arrived); } else { arrived(); }
        };
        entry.img.onerror = function () { entry.failed = true; arrivals++; entry.wait.length = 0; };
        entry.img.src = src(name);
      };
      if (STRIPS[name.split('-')[0]] && window.createImageBitmap && window.fetch) { slice(name, entry, arrived, asImage); } else { asImage(); }
    }
    if (done) {
      if (entry.ready) { done(); } else { entry.wait.push(done); }
    }
    return entry;
  }
  /* 同じ絵を縦横2倍の細かさで描いた組（web/cafe/2x）。寄ったときや細かい画面でも粗く見えないよう、
     まず普通の絵で店を出し、届いたものから差し替える。小物は1品ずつの絵なので、並んでいる物だけを読む。 */
  var FINE = '2x/';
  /* 大きな絵は、展開した姿のまま持っておく。Image のままだと、ブラウザの控えからあふれるたびに、描くときに画面を止めて展開し直してしまう
     （店内へ入った瞬間に0.3秒ほど引っかかっていた）。そのぶんメモリを使うので、いまの店で使わない絵は手放す（release）。 */
  var UNPACKED = /^(2x\/|shelf-|goods-)/;
  /** 細かい絵と棚の寄り絵のうち、wanted に無いものを手放す。また要るときは、load が取り寄せ直す。 */
  function release(wanted) {
    Object.keys(images).forEach(function (name) {
      var entry = images[name];
      if ((name.indexOf(FINE) && name.indexOf('shelf-')) || wanted.indexOf(name) >= 0 || !entry.ready) { return; }
      delete images[name];
      if (entry.img.close) { entry.img.close(); }
    });
  }
  /** 細かい絵が届いていれば { img, k: 2 }、まだなら普通の絵を { img, k: 1 } で返す。 */
  function best(name) {
    var img = pic(FINE + name);
    if (img) { return { img: img, k: 2 }; }
    img = pic(name);
    return img && { img: img, k: 1 };
  }
  function pic(name) {
    var entry = images[name];
    return entry && entry.ready ? entry.img : null;
  }
  /* 人の絵は、向きごとの細い帯に切っておく。1コマで使うのは1人につき1帯なので、画面へ運ぶ量がわずかで済む
     （大きな1枚のまま使うと、1人ぶんを描くだけでも丸ごと運ばれ、人が増えるほど画面がカクつく）。 */
  var STRIPS = { people: 204, carry: 204, sitters: 204 };
  /** 届いた中身を裏で1度だけ展開し、帯に切る。Image から直に切ると、1帯ごとに画面を止めて展開し直してしまう。 */
  function slice(name, entry, done, asImage) {
    var tall = STRIPS[name.split('-')[0]];
    window.fetch(src(name)).then(function (res) {
      if (!res.ok) { throw new Error(res.status); }
      return res.blob();
    }).then(function (blob) { return window.createImageBitmap(blob); }).then(function (whole) {
      var jobs = [];
      for (var y = 0; y < whole.height; y += tall) { jobs.push(window.createImageBitmap(whole, 0, y, whole.width, tall)); }
      return Promise.all(jobs).then(function (strips) {
        whole.close();      // 元の1枚は、もう要らない
        entry.strips = strips;
      });
    }).then(done, asImage);
  }
  /** 絵のうち、上から row 段目（1段は tall 画素）。{ img, y: その段の始まり }。まだなら null。 */
  function strip(name, row, tall) {
    var entry = images[name];
    if (!entry || !entry.ready) { return null; }
    return entry.strips ? { img: entry.strips[row], y: 0 } : { img: entry.img, y: row * tall };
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
    2: [[-0.9, 0.9, 6.1, 1]],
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
    16: [[-1.3, 1.3, 9.0, 1.4]],
    17: [[1.35, -1.35, 4.9, 1.2]]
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
      // density: 舞台の1に何画素を使っているか。want は次に描くときの値。描くのが間に合わない機械では heavy になり1へ戻す
      density: 1, want: 1, heavy: false, late: 0,
      view: null, props: [], born: {}, births: [], zoom: null, crowd: null, cast: 0, cars: [], fx: [], coins: [],
      // mix: 0 = 外から見た店、1 = 店内。cam: どこまで近づいたか（0 = 外、1 = 店内）とその速さ。walk: 出入りの途中
      mix: 0, cam: { at: 0, v: 0 }, walk: null, layer: null,
      // free: スクロールで外と店内の間を動かしている間。goal は cam が向かう先（途中で止めれば、そこに留まる）
      free: false, goal: 0,
      // 見る人が寄せた拡大。aim が向かう先、held がそこへ寄っていく途中の姿。lens は、棚へ寄るぶんも合わせて実際に映す範囲
      lens: fullLens(), held: fullLens(), aim: fullLens(),
      // shelf: 棚を見せているか。near: 棚へどこまで寄ったか（0 = 寄っていない、1 = 棚が画面いっぱい）とその速さ。
      // goods: 棚の品。room: 画面のうち札やボタンに隠れない範囲を返す関数。onShelf / onGood: 棚・棚の品を押されたとき
      shelf: false, near: { at: 0, v: 0 }, goods: [], room: null, onShelf: null, onGood: null,
      oldLevel: 0, fade: 1, visible: true, running: false,
      // jolts: 押されて揺れている品 → 揺れ始めた時刻（左右に分かれた飾りは、押された側の「名前/番号」にも）。says: 出ている吹き出し。talk: セリフを決める関数（カフェ画面だけが渡す）
      jolts: {}, says: [], talk: null, nextTalk: 4,
      last: 0, clock: 0, nextCar: 0, nextFirework: 2, nextStar: 3, puff: 0,
      // drawn: 前の1コマで、どこに何を描いたか（movers）。動いた所だけを描き直すため。null なら、次は全体を描く
      drawn: null
    };
    canvas.addEventListener('contextrestored', function () { s.drawn = null; wake(); });      // GPUの都合で絵が消えたとき
    if (window.ResizeObserver) { new ResizeObserver(function () { fit(s); }).observe(canvas); }
    if (window.IntersectionObserver) {
      s.watch = new IntersectionObserver(function (entries) {
        s.visible = entries[entries.length - 1].isIntersecting;
        if (s.visible) { wake(); }
      });
      s.watch.observe(canvas);
    }
    return s;
  }

  /** 描く細かさを、画面に映る大きさ（ディスプレイの画素）へ合わせる。1倍より粗く、2倍より細かくはしない。 */
  function fit(s) {
    var box = s.canvas.getBoundingClientRect();
    if (!box.width) { return; }
    var shown = Math.max(box.width / W, box.height / H) * (window.devicePixelRatio || 1);
    s.want = clamp(Math.ceil(shown * 4) / 4, 1, s.heavy ? 1 : 2);
    wake();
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
    stage.drawn = null;
    window.requestAnimationFrame(tick);
  }

  function tick(now) {
    var s = stage;
    if (!s) { return; }
    if (document.hidden || !s.visible || !s.canvas.isConnected) {
      s.running = false;
      if (!s.canvas.isConnected) { stills = null; }
      return;
    }
    window.requestAnimationFrame(tick);
    // 人や車は30コマで足りるので、描く回数を半分にして電池を使わない。視点が動いている間だけは全部描く
    if (s.last && now - s.last < 30 && !moving(s)) { return; }
    var dt = s.last ? Math.min(0.1, (now - s.last) / 1000) : 0.03;
    if (!s.heavy) {            // 描くのが追いつかない機械では、細かさを落として影も簡単にする
      s.late = dt > (moving(s) ? 0.034 : 0.05) ? s.late + 1 : 0;
      if (s.late > 12) { s.heavy = true; s.want = 1; }
    }
    s.last = now;
    s.clock += dt;
    step(s, dt);
    draw();
  }

  // -------------------------------------------------------------- 人と車

  var DIR = { '+x': 0, '+y': 1, '-x': 2, '-y': 3, 'in': 4, 'out': 5 };
  var WALK_FRAMES = 12;  // この次の1コマは立ち止まった姿
  var STRIDE = 1.1;      // 1周（12コマ）で進む距離。絵の歩幅（tools/cafe-art/people.py）と違うと足が滑る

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
  // ------------------------------------------------------------------ 人の流れ

  /* 人は、何もない所で現れたり消えたりしない。出入りするのは次の3つだけ（薄くして消すこともしない）。
       ・画面の外（街の歩道の先）
       ・店の扉（開いてから通り、入った人は閉まった扉の向こうに隠れる）
       ・宇宙の足場の両端に立つ転送ゲート（光の膜の向こうに隠れる）
     外観と店内は、同じ1組の人たちを別の絵の上で見ているだけ（fromStreet）。どこで切り替えても、いる人は変わらない。
     体が重ならないよう、向きごとに道を分けて左側を歩く。道どうしが近づく所（survey が割り出す）は
     信号の無い交差点と同じで、先に入った人が抜けるまで、あとの人が手前で待つ。
     tools/check-cafe-scene.js が全ランクを動かして、この2つを確かめている。 */

  var LANE = 0.6;         // 店先の道で、入る列と出る列を中心からずらす量（x + y の値）
  var GATE = 4.7;         // 転送ゲートの位置（足場の角から見た道のり。左右とも同じ）
  var DOORSTEP = 2.9;     // 外観の絵での、扉の位置の x - y（render.py の DOORS と同じ面）
  var SILL = 5.2;         // 店内の絵での、入口の境目

  /** x + y = c の斜めの道の上で、x - y = t になる点。t が小さいほど店に近い。 */
  function slant(c, t) { return [(c + t) / 2, (c - t) / 2]; }

  /**
   * その店の道。屋台は外の1枚の絵、ほかは店内の絵の座標で、歩道・入口・店内をひと続きに通す。
   *   pass: 通り過ぎる人の道、visit: お客さんの道（来る向きと帰る向きの組み合わせを全部並べる）。
   *   どれも {path, stop, lock, hall} で、stop は立ち止まって注文する場所（path の何番目の点か）と向き、
   *   lock はその区間（path の何番目から何番目まで）に1人しか入れないこと、hall は店内にいる区間を表す。
   */
  function roads(level) {
    var space = lightOf(level) === 'space';
    var open = openAir(level);
    var near = space ? 6.3 : 6.8;        // 店側を歩く人（画面の左から右へ）
    var far = space ? 7.05 : 7.55;       // 車道側を歩く人（右から左へ）
    var gate = space ? { x: -GATE, y: GATE, r: (near + far) / 2 } : null;
    var from = space ? GATE + 0.9 : 17;
    var to = space ? GATE + 0.9 : 15.5;
    var cut = space ? 13.4 : 2 * far;    // 足場は角が落ちているので、車道側の道も角を落とす
    var left = [-from, -near];
    var right = [far, to];
    var corner = [slant(0, cut)];
    if (cut < 2 * far) { corner = [[far, far - cut], [cut - far, -far]]; }
    // 店の前の道へ入るまで（左から・右から）と、道を出てから（右へ・左へ）
    var come = [[left, [near - LANE, -near]], cut < 2 * far ? [right, corner[0], slant(-LANE, cut)] : [right, corner[0], [far - LANE, -far]]];
    var leave = [[[near, LANE - near], [near, to]], cut < 2 * far ? [slant(LANE, cut), corner[1], [-from, -far]] : [[far, LANE - far], corner[0], [-from, -far]]];
    var pass = [[left, [near, -near], [near, to]], [right].concat(corner, [[-from, -far]])];
    var big = 1;
    if (!open) {      // 歩道の道は外観の絵の座標で決めてあるので、街を大きく描いてある店内の絵へ移し、入口につなぐ
      var e = (ART.enter || {})[level] || [1, 0, 0];
      var move = function (p) { return [e[0] * p[0] + e[1], e[0] * p[1] + e[2]]; };
      pass = pass.map(function (w) { return w.map(move); });
      // 入口の手前で曲げると、出る人とすれ違えずに外で待つことになる。歩道から入口までは、まっすぐ結ぶ
      come = come.map(function (w) { return w.map(move).concat([[SILL, -LANE - SILL]]); });
      leave = leave.map(function (w) { return [[SILL + LANE, -SILL]].concat(w.map(move)); });
      if (gate) { gate = { x: e[0] * gate.x + e[1], y: e[0] * gate.y + e[2], r: e[0] * gate.r + e[1] }; }
      big = e[0] * OUTSIDE;
    }
    var road = { gate: gate, big: big, pass: pass.map(function (w) { return { path: w }; }), visit: [] };
    var toCounter = open ? [[-0.35, 0.35 - LANE], [-0.35, 1.45]] : [[1.3, -LANE - 1.3], [1.3, 1.95]];
    var back = open ? [[0.45, 1.45], [0.45, LANE - 0.45]] : [[2.15, 1.95], [2.15, LANE - 2.15]];
    // 来た道 → 注文する所 → 帰り道
    come.forEach(function (c) {
      leave.forEach(function (l) {
        var way = c.concat(toCounter);
        road.visit.push({ path: way.concat(back, l), stop: way.length - 1, dir: DIR['+y'], hall: [c.length - 1, way.length + back.length],
          lock: { key: 'counter', from: way.length - 1, to: way.length } });
      });
    });
    // 席を利用する人の道。注文した所から椅子の横まで（come）と、椅子の横から外まで（leave）
    road.seats = seatsOf(level, true).map(function (q) {
      var spot = q[10][q[10].length - 1];
      return {
        come: come.map(function (c) {
          var way = c.concat(toCounter);
          return { path: way.concat(q[10]), stop: way.length - 1, hall: [c.length - 1, way.length + q[10].length - 1], dir: DIR['+y'], lock: { key: 'counter', from: way.length - 1, to: way.length } };
        }),
        leave: leave.map(function (l) { return { path: [spot].concat(q[11], l), hall: [0, q[11].length + 1] }; })
      };
    });
    survey(road.seats.reduce(function (all, q) { return all.concat(q.come, q.leave); }, road.pass.concat(road.visit)), open ? 1 : big);
    return road;
  }

  var PACE = 0.2;         // 道を調べる細かさ

  /** 画面で見た2人の間隔。奥行きは縮んで見えるぶん軽く数える。体の幅がおよそ0.5。 */
  function gapOf(ax, ay, bx, by) {
    var across = (ax - bx + ay - by) / Math.SQRT2;
    var deep = (ax - bx - ay + by) / Math.SQRT2;
    return Math.sqrt(across * across + 0.36 * deep * deep);
  }
  /** その2か所に同時に人がいると、体が重なって見えるか。同じ列の前後は、間を空けて付いていくので数えない。
      big は体の大きさ。歩道は外観の絵でも見るので、店内の絵の座標ではそのぶん広く空ける。
      spare は、道を調べるときの余裕（待っている所が、ほかの人の道にぎりぎりかかって固まらないように）。 */
  function clash(a, b, spare) {
    var along = a.hx * b.hx + a.hy * b.hy;
    if (along > 0.95 && Math.abs((b.x - a.x) * a.hy - (b.y - a.y) * a.hx) < 0.05) { return false; }
    return gapOf(a.x, a.y, b.x, b.y) < ((along < -0.95 ? 0.5 : 0.72) + (spare || 0)) * (a.big + b.big) / 2;
  }
  /** 道ごとに、ほかの道と近づく区間（junctions: [始まり, 終わり] の道のり）を割り出す。 */
  function survey(ways, big) {
    ways.forEach(function (w) {
      w.big = big;
      w.marks = milestones(w.path);
      w.total = w.marks[w.marks.length - 1];
      w.inner = w.hall ? [w.marks[w.hall[0]], w.marks[w.hall[1]]] : null;
      w.dots = [];
      for (var d = 0, seg = 0; d <= w.total; d += PACE) {
        var at = placeOn(w, d, seg);
        seg = at.seg;
        w.dots.push(at);
      }
    });
    // 近くの点だけを比べられるよう、升目に分けておく（全部を総当たりにすると、開くときに秒単位で固まる）
    var BIN = 1.4 * big;       // clash が届く距離（0.76 ÷ 0.6）より広く
    var bins = {};
    function bin(x, y) { return Math.floor(x / BIN) * 1000 + Math.floor(y / BIN); }
    ways.forEach(function (w) {
      w.dots.forEach(function (p, i) {
        var here = bins[bin(p.x, p.y)] = bins[bin(p.x, p.y)] || [];
        // 何本もの道が同じ所を通るので、ほぼ同じ点は1つにまとめる（shared は、2本以上の道の点）
        for (var j = 0; j < here.length; j++) {
          var q = here[j].p;
          if (here[j].way !== w && Math.abs(q.x - p.x) + Math.abs(q.y - p.y) < 0.06 && q.hx * p.hx + q.hy * p.hy > 0.999) { here[j].shared = true; p.same = q; return; }
        }
        here.push({ way: w, i: i, p: p, shared: false });
      });
    });
    function near(w, p, i) {
      for (var dx = -BIN; dx <= BIN; dx += BIN) {
        for (var dy = -BIN; dy <= BIN; dy += BIN) {
          var here = bins[bin(p.x + dx, p.y + dy)] || [];
          for (var j = 0; j < here.length; j++) {
            // 同じ道の、角の手前と先は数えない（自分とはぶつからない）
            if ((here[j].shared || here[j].way !== w || Math.abs(i - here[j].i) * PACE > 2.4 * p.big) && clash(p, here[j].p, 0.04)) { return true; }
          }
        }
      }
      return false;
    }
    ways.forEach(function (w) {
      w.junctions = [];
      w.dots.forEach(function (p, i) {
        var one = p.same || p;      // 何本もの道が通る同じ所は、1度調べれば足りる
        if (one.busy === undefined) { one.busy = near(w, p, i); }
        if (!one.busy) { return; }
        var last = w.junctions[w.junctions.length - 1];
        // 間が短くて立って待てないときは、1つにつなげる
        if (last && i * PACE - last[1] < 1.6 * p.big) { last[1] = i * PACE; } else { w.junctions.push([i * PACE, i * PACE]); }
      });
    });
  }

  /** 席に着いていない人の数。view.bustle があれば、見た目ではなくその育ち具合で決める。 */
  function crowdSize(view) {
    var t = view.bustle || tiersOf(view);
    // 宇宙の足場は街の歩道より狭いので、少なめに抑える
    return clamp(Math.round(4 + (view.bustle || view).level * 0.45 + (t.sales + t.chapter) * 0.12), 4, lightOf(view.level) === 'space' ? 8 : 12);
  }

  /** 折れ線の、各点までの道のり。 */
  function milestones(path) {
    var sum = 0;
    return path.map(function (p, i) {
      if (i) { sum += Math.sqrt(Math.pow(p[0] - path[i - 1][0], 2) + Math.pow(p[1] - path[i - 1][1], 2)); }
      return sum;
    });
  }
  /** 道のり d の場所と向き。seg は、分かっていれば今の区間（探す手間を省く）。 */
  function placeOn(way, d, seg) {
    var i = seg || 0;
    while (i < way.path.length - 2 && way.marks[i + 1] <= d) { i++; }
    while (i > 0 && way.marks[i] > d) { i--; }
    var a = way.path[i];
    var b = way.path[i + 1];
    var len = way.marks[i + 1] - way.marks[i];
    var t = clamp((d - way.marks[i]) / len, 0, 1);
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, hx: (b[0] - a[0]) / len, hy: (b[1] - a[1]) / len, seg: i,
      big: way.inner && d >= way.inner[0] && d <= way.inner[1] ? 1 : way.big };
  }
  function settle(m) {
    var at = placeOn(m.way, m.dist, m.seg);
    m.x = at.x;
    m.y = at.y;
    m.hx = at.hx;
    m.hy = at.hy;
    m.seg = at.seg;
    m.big = at.big;
    if (!m.ordering) { m.dir = facing(at.hx, at.hy); }
  }

  /**
   * 店と、その前の歩道にいる人たち。描くこととは切り離してあるので、画面が無くても動かせる。
   * 始めから人がいるように、しばらく歩かせてから渡す。
   * watched: 店内を見ているか（会計を数える所が変わる）。tall: 歩道の人が、店内の人の何倍に見えているか。見た目に合わせて歩幅と速さも変える。
   */
  var ways = {};            // ランク → 道。調べるのに時間がかかるので、1度だけ
  function newCrowd(level, size) {
    var road = ways[level] || (ways[level] = roads(level));
    var c = { level: level, inside: !openAir(level), watched: true, tall: 1, size: size, road: road, people: [], held: {}, door: 0, next: 0, id: 0, clock: 0, sales: -9 };
    c.seats = road.seats.map(function (way, i) { return { way: way, by: null, art: seatsOf(level, true)[i] }; });
    // 開いたときから、6割ほどの席が埋まっている
    var kinds = shuffled(kindsOf(level));
    shuffled(c.seats).slice(0, Math.round(c.seats.length * 0.6)).forEach(function (seat, i) {
      var way = seat.way.come[0];
      var m = { id: ++c.id, way: way, seg: 0, dist: way.total, claim: 0, step: 0, v: 0, speed: rnd(0.95, 1.25), kind: kinds[i % kinds.length],
        visitor: true, wait: 0, still: 9, x: 0, y: 0, hx: 0, hy: 0, dir: 0, big: 1, seat: seat, sit: { phase: 'on', t: 0, left: stay(c, 5) } };
      settle(m);
      seat.by = m;
      c.people.push(m);
    });
    for (var i = 0; i < 350; i++) { stepCrowd(c, 0.2); }
    return c;
  }

  /** 人の見た目の番号。宇宙では4色の宇宙服。 */
  function kindsOf(level) { return lightOf(level) === 'space' ? [0, 1, 2, 3] : [0, 1, 2, 3, 4, 5, 6, 7]; }
  function shuffled(list) {
    return list.map(function (v) { return [Math.random(), v]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (p) { return p[1]; });
  }

  // ---- 席の客

  /** 席にいる秒数。席の少ない店では、入れ替わりが見えるよう短くする。 */
  function stay(c, from) {
    var k = clamp(c.seats.length / 6, 0.3, 1);
    return rnd(from === undefined ? 100 * k : from, 300 * k);
  }
  var LOWER = 0.9;             // 椅子の前に立ってから腰を下ろすまでの秒数（立つときも同じ）
  var KNEES = 0.13;            // 腰を下ろす前に立つ所は、座る所よりこれだけ机に近い
  /**
   * 椅子の横から、椅子の前までの足どり（[x, y] の並び）。椅子の横から座る所へまっすぐ寄せると、
   * 足を動かさずに横滑りして見える。人の絵は縦・横・入口向きの斜めだけなので、縦と横に分けて歩く。
   */
  function footwork(m) {
    if (m.sit.path) { return m.sit.path; }
    var q = m.seat.art;
    if (q[13]) { return (m.sit.path = [[q[7], q[8]]]); }       // 立ち席は、道の終わりがそのまま立つ所
    var x = q[7] + Math.sin(q[9] * Math.PI / 4) * KNEES;
    var y = q[8] - Math.cos(q[9] * Math.PI / 4) * KNEES;
    var away = function (p) { return Math.abs(p[0] - q[7]) + Math.abs(p[1] - q[8]); };
    var turn = away([m.x, y]) > away([x, m.y]) ? [m.x, y] : [x, m.y];      // 椅子をよけるほうの角を通る
    var small = Math.min(Math.abs(m.x - x), Math.abs(m.y - y)) < 0.12;     // わずかなずれのために向きを変えない
    m.sit.path = small ? [[m.x, m.y], [x, y]] : [[m.x, m.y], turn, [x, y]];
    return m.sit.path;
  }
  /** 椅子の横から前まで歩く秒数と、腰を下ろし終えるまでの秒数。 */
  function stepIn(m) {
    var marks = milestones(footwork(m));
    return marks[marks.length - 1] / m.speed;
  }
  function toSit(m) { return stepIn(m) + LOWER; }
  var SEAT_SHARE = 0.75;       // 店内へ来た人のうち、席を使う人の割合（空きがあるとき）。席が2つしかない屋台では全員

  var PATIENCE = 4;            // 席を立つのをこれより長く待たされている人がいる間は、新しい客を呼ばない（秒）

  /** 席に着いている人は、通り道をふさがない。 */
  function resting(m) { return !!m.sit && m.sit.phase === 'on'; }
  function afoot(c) { return c.people.filter(function (m) { return !resting(m); }); }

  /** 椅子の横に立つ → 座る → 立つ。その間、道の上での居場所は椅子の横のまま。 */
  function stepSeat(c, m, dt) {
    var sit = m.sit;
    m.v = 0;
    m.still += dt;
    m.ordering = false;
    if (sit.phase === 'on') {
      sit.left -= dt;
      if (sit.left > 0) { return; }
      var ways = m.seat.way.leave;
      var next = { id: m.id, way: ways[Math.floor(Math.random() * ways.length)], dist: 0, claim: 0, still: 0, x: m.x, y: m.y, hx: m.hx, hy: m.hy, big: 1 };
      var zone = next.way.junctions[0];
      var near = c.people.some(function (o) { return o !== m && !resting(o) && gapOf(o.x, o.y, m.x, m.y) < 0.9; });
      if (near || !mayEnter(c, next, zone, m)) {     // 通る人が済んでから立つ
        sit.held = (sit.held || 0) + 0.5;
        sit.left = 0.5;
        return;
      }
      m.way = next.way;
      m.cup = false;
      m.dist = m.seg = 0;
      m.claim = zone ? zone[1] : 0;
      sit.phase = 'up';
      sit.path = null;
      sit.t = toSit(m);
      return;
    }
    sit.t += sit.phase === 'down' ? dt : -dt;
    if (sit.phase === 'down' && sit.t >= toSit(m)) {
      sit.phase = 'on';
      sit.left = stay(c);
    } else if (sit.phase === 'up' && sit.t <= 0) {
      m.sit = null;
      m.seat.by = null;
      m.seat = null;
      settle(m);
    }
  }

  function join(c) {
    var road = c.road;
    var visitors = afoot(c).filter(function (m) { return m.visitor; }).length;
    var visitor = visitors < 6 && Math.random() < (visitors < 3 ? 0.85 : 0.6);
    var ways = visitor ? road.visit : road.pass;
    var way = ways[Math.floor(Math.random() * ways.length)];
    var seat = null;
    var open = c.seats.filter(function (q) { return !q.by; });
    if (visitor && open.length > 1 && (c.seats.length < 3 || Math.random() < SEAT_SHARE)) {      // いつも1席は空けておく
      seat = open[Math.floor(Math.random() * open.length)];
      way = seat.way.come[Math.floor(Math.random() * seat.way.come.length)];
    }
    if (visitor && c.people.some(function (m) { return resting(m) && m.sit.held > PATIENCE; })) { return; }
    // 並ぶ人が歩道まであふれないよう、店へ向かう人は一度に3人まで
    if (way.lock && c.people.filter(function (m) { return m.lock && !m.lock.past; }).length > 2) { return; }
    var start = way.path[0];
    var crowded = c.people.some(function (m) { return Math.abs(m.x - start[0]) + Math.abs(m.y - start[1]) < 2.6 * way.big; });
    if (crowded) { return; }
    // いま歩いている人と、なるべく違う見た目の人を出す
    var used = kindsOf(c.level).map(function () { return 0; });
    c.people.forEach(function (m) { used[m.kind]++; });
    var least = Math.min.apply(null, used);
    var free = used.map(function (n, i) { return n === least ? i : -1; }).filter(function (i) { return i >= 0; });
    var kind = free[Math.floor(Math.random() * free.length)];
    var m = {
      id: ++c.id, way: way, seg: 0, dist: 0, claim: 0, step: 0, v: 0, speed: rnd(0.95, 1.25), kind: kind,
      visitor: visitor, wait: 0, still: 0, x: 0, y: 0, hx: 0, hy: 0, dir: 0, big: 1,
      cup: !visitor && Math.random() < 0.25      // 通りすがりにも、カップを持った人が何人か
    };
    if (way.stop) { m.stop = { at: way.marks[way.stop], dir: way.dir, time: rnd(2.6, 4.6) }; }
    if (way.lock) {
      m.lock = { key: way.lock.key, from: way.marks[way.lock.from], to: way.marks[way.lock.to] };
      if (way.lock.from === way.stop) { m.lock.from -= 0.05; }
    }
    settle(m);
    if (seat) {
      m.seat = seat;
      seat.by = m;
    }
    c.people.push(m);
  }

  /** 相手がいま居る所と、通り抜けると決めた先。交差点の外にいれば、居る所だけ。 */
  function claimed(m) {
    var out = [m];
    for (var i = Math.ceil(m.dist / PACE); i * PACE <= m.claim; i++) { out.push(m.way.dots[i]); }
    return out;
  }
  /** 道の区間 zone を、抜けるまで誰とも重ならずに歩けるか。長く待っている人がいれば譲る。 */
  function mayEnter(c, m, zone, self) {
    if (!zone) { return true; }
    var mine = m.way.dots.slice(Math.floor(m.dist / PACE), Math.ceil(zone[1] / PACE) + 1);
    var x1 = 1e9;
    var y1 = 1e9;
    var x2 = -1e9;
    var y2 = -1e9;
    mine.forEach(function (p) {
      var reach = 1.4 * m.way.big;
      x1 = Math.min(x1, p.x - reach);
      y1 = Math.min(y1, p.y - reach);
      x2 = Math.max(x2, p.x + reach);
      y2 = Math.max(y2, p.y + reach);
    });
    return c.people.every(function (o) {
      if (o === m || o === self || resting(o)) { return true; }
      var theirs = claimed(o);
      // 注文の順番が先頭でない人は、まだ動けないので譲る相手に入れない（先頭の人と譲り合って固まる）
      if (o.queued && o.still > m.still + 1.5 && !(o.lock && !o.lock.past && inLine(c, o).length)) { theirs = theirs.concat(o.way.dots.slice(Math.floor(o.queued[0] / PACE), Math.ceil(o.queued[1] / PACE) + 1)); }
      // 離れている人が大半なので、区間のまわりに居ない点は先に外す
      return !theirs.some(function (b) {
        return b.x > x1 && b.x < x2 && b.y > y1 && b.y < y2 && mine.some(function (a) { return clash(a, b); });
      });
    });
  }
  var LINE = 1.03;        // 注文の列の間隔（画面で見た間隔。tooClose で止まる 1 より広く）
  /** 自分より前で、注文の順番を待っている人。line は、注文する所から何歩ぶん手前に立つか（並んでいなければ 0）。 */
  function inLine(c, m) {
    return c.people.filter(function (o) { return o !== m && o.line && o.stop && o.stop.at - o.dist < m.stop.at - m.dist; });
  }
  /**
   * 前の人の注文が済むまで、店に入って列に並ぶ。空いている一番前の場所まで進み、前が空けば詰める。
   * 並んで立つ所が、先に並んだ人のこのあと通る道にかかると互いに動けなくなるので、そこは選ばない。
   */
  function lineUp(c, m, goal) {
    var first = inLine(c, m);
    var last = first.reduce(function (n, o) { return o.line > n.line ? o : n; }, { line: 0, way: m.way, stop: m.stop });
    var tail = last.way.dots[Math.round((last.stop.at - last.line) / PACE)];
    for (var back = last.line + 1; back < m.stop.at - m.way.inner[0] - 0.4; back += 0.2) {
      var spot = m.stop.at - back;
      if (spot <= Math.max(m.claim, m.dist)) { return; }
      var here = m.way.dots[Math.round(spot / PACE)];
      if (gapOf(here.x, here.y, tail.x, tail.y) < LINE) { continue; }
      // 席のすぐ脇に立つと、座る人・立つ人と重なる（外からは人が大きめに見えるので、そのぶんも空ける）
      if (c.seats.some(function (q) {
        var end = q.way.come[0].path[q.way.come[0].path.length - 1];
        return gapOf(here.x, here.y, end[0], end[1]) < 0.8;
      })) { continue; }
      var blocks = first.some(function (o) {
        return o.way.dots.slice(Math.floor(o.dist / PACE), Math.ceil(o.goal / PACE) + 1).some(function (p) { return clash(p, here, 0.1); });
      });
      if (!blocks && mayEnter(c, m, [0, spot])) {
        m.claim = spot;
        m.line = back;
        m.goal = goal;      // 並んだあと、ひと続きに通り抜ける所の終わり
        return;
      }
    }
  }
  /** 同じ列の前の人に近づきすぎているか。 */
  function tooClose(c, m) {
    var here = m.way.dots.slice(Math.floor(m.dist / PACE) + 1, Math.floor(m.dist / PACE) + 1 + Math.ceil(10 * m.big));
    return c.people.some(function (o) {
      return o !== m && !resting(o) && gapOf(m.x, m.y, o.x, o.y) < (m.big + o.big) / 2
        && here.some(function (p) { return Math.abs(p.x - o.x) + Math.abs(p.y - o.y) < 0.24; });
    });
  }

  // ---- 外観から見た同じ人たち

  /** 店の正面、入口へ続くまっすぐな道の上にいるか。 */
  function onAxis(m) { return !!m.way.inner && Math.abs(m.x + m.y) < LANE + 0.5; }
  /** 外観の絵での x - y。DOORSTEP より小さければ扉の奥。 */
  function fromDoor(c, m) {
    var e = ART.enter[c.level];
    return (m.x - m.y - e[1] + e[2]) / e[0];
  }
  /** 外観の絵にも出る所（歩道か、入口のあたり）にいるか。 */
  function outdoors(m) { return !m.sit && (m.big !== 1 || (onAxis(m) && m.x - m.y > SILL)); }
  /** 歩道の人は、大きく見えるぶん速く歩く。店内の絵の外にいる間も、来るのが遅くならないよう同じだけ急ぐ。 */
  function paceOf(c, m) {
    if (!outdoors(m)) { return 1; }
    return m.big !== 1 && Math.max(Math.abs(m.x), Math.abs(m.y)) > 17 ? Math.max(c.tall, m.way.big) : c.tall;
  }
  /** 店内の絵の座標で動いている人たちを、外観の絵の座標に置き直したもの。店の奥にいる人は扉に隠れて見えない。 */
  function fromStreet(c) {
    if (openAir(c.level)) { return c; }
    var e = ART.enter[c.level];
    var gate = c.road.gate;
    return {
      level: c.level, inside: false, door: c.door, seats: [],
      road: { door: true, gate: gate && { x: (gate.x - e[1]) / e[0], y: (gate.y - e[2]) / e[0], r: (gate.r - e[1]) / e[0] } },
      people: c.people.filter(function (m) {
        // 扉のすぐ奥の席に着く人・立つ人は、開いた扉から見えている。急に消えたり出たりしないよう、薄くしていく（fade）
        var seated = m.sit && !resting(m) && c.door > 0 && onAxis(m) && fromDoor(c, m) < DOORSTEP;
        return (outdoors(m) || seated) && (m.big !== 1 || fromDoor(c, m) > 1);
      }).map(function (m) {
        var p = Object.create(m);
        p.x = (m.x - e[1]) / e[0];
        p.y = (m.y - e[2]) / e[0];
        p.small = true;
        p.stairs = onAxis(m);
        p.fade = m.sit ? 1 - clamp(m.sit.t / toSit(m), 0, 1) : 1;
        return p;
      })
    };
  }

  function stepCrowd(c, dt) {
    c.clock += dt;
    c.sold = null;           // この1コマで会計を数える人（店内を見ているなら注文台を離れた人、外からなら扉を出てきた人）
    c.people.forEach(function (m) {
      if (m.sit) { stepSeat(c, m, dt); return; }
      var pace = paceOf(c, m);
      var go = m.speed * pace;
      m.ordering = false;
      if (m.wait > 0) {
        m.wait -= dt;
        m.ordering = !!m.stop && m.stop.done;
        if (m.ordering && m.wait <= 0.5) { m.cup = true; }      // 注文した物を受け取ってから歩き出す
        if (m.wait <= 0 && m.ordering) { m.due = true; }
        go = 0;
      } else if (tooClose(c, m)) { go = 0; }
      // 歩き出しと止まり際を滑らかにする
      m.v = go > m.v ? Math.min(go, m.v + 4 * pace * dt) : Math.max(go, m.v - 7 * pace * dt);
      var to = m.dist + m.v * dt;
      // 道が近づく区間へは、抜けるまで誰とも重ならないと分かってから入る
      var zone = m.way.junctions.filter(function (z) { return z[1] > m.claim; })[0];
      m.queued = null;
      if (zone && m.v && to >= zone[0] - 0.3) {
        var order = !!m.lock && !m.lock.past && zone[1] > m.stop.at;      // 注文しに行くところ
        if (!(order && inLine(c, m).length) && mayEnter(c, m, zone)) {
          m.claim = zone[1];
          m.line = 0;
        } else {
          m.queued = zone;
          if (order) { lineUp(c, m, zone[1]); }
          to = Math.max(m.dist, Math.min(to, m.line ? m.claim : zone[0] - PACE));
          m.v = Math.min(m.v, (to - m.dist) / dt);
        }
      }
      var lock = m.lock;
      if (lock && !lock.past && to >= lock.from) {
        if (c.held[lock.key] && c.held[lock.key] !== m) {      // 前の人が終わるまで、手前で待つ
          to = Math.max(m.dist, Math.min(to, lock.from - 0.9));
          m.v = Math.min(m.v, (to - m.dist) / dt);
        } else {
          c.held[lock.key] = m;
          lock.past = true;
        }
      } else if (lock && !lock.past && to >= lock.from - 0.9 && c.held[lock.key] && c.held[lock.key] !== m) {
        to = m.dist;
        m.v = 0;
      }
      if (m.stop && !m.stop.done && to >= m.stop.at) {
        to = m.stop.at;
        m.stop.done = true;
        m.wait = m.stop.time;
        m.dir = m.stop.dir;
        m.ordering = true;
        m.v = 0;
      }
      to = Math.min(to, m.way.total);      // 道の終わりを越えると、店内の席にいるのに歩道にいることになる
      m.step += (to - m.dist) / (outdoors(m) ? c.tall : 1);
      m.still = to - m.dist > 0.1 * dt ? 0 : m.still + dt;
      m.dist = to;
      settle(m);
      if (m.dist >= m.way.total) {
        if (m.seat) {
          m.sit = { phase: 'down', t: 0, left: 0 };
          if (lock && c.held[lock.key] === m) { c.held[lock.key] = null; }      // 注文台のすぐ横の席でも、次の人へ順番を渡す
          m.lock = m.stop = null;
          lock = null;
        } else { m.done = true; }
      }
      if (lock && c.held[lock.key] === m && (m.dist > lock.to || m.done)) { c.held[lock.key] = null; }
    });
    // 会計は、サーバが受け付ける2秒より詰めない
    if (c.clock - c.sales > 2.1) {
      c.sold = c.people.filter(function (m) { return m.due && (c.watched || (outdoors(m) && DOORSTEP + 0.4 < fromDoor(c, m))); })[0] || null;
      if (c.sold) {
        c.sold.due = false;
        c.sales = c.clock;
      }
    }
    // 外観の扉: 人が前に来たら開き、通り終えたら閉まる。閉まり切るまでは、入った人がまだ中に見えている
    if (!openAir(c.level)) {
      var open = c.people.some(function (m) {
        if (!onAxis(m) || m.sit) { return false; }
        var t = fromDoor(c, m);
        return m.hx > m.hy ? t > 1.7 && t < DOORSTEP + 0.9 : t > DOORSTEP - 1 && t < DOORSTEP + 1.7;
      });
      c.door = clamp(c.door + (open ? dt : -dt) / 0.4, 0, 1);
    }
    c.people = c.people.filter(function (m) { return !m.done; });
    c.next -= dt;
    if (c.next <= 0) {
      if (afoot(c).length < c.size) { join(c); }
      c.next = rnd(0.7, 2.2);
    }
  }

  var carCount = 0;      // 車の番号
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
    m.no = ++carCount;
    s.cars.push(m);
  }

  // -------------------------------------------------------------- 時間を進める

  function step(s, dt) {
    var view = s.view;
    var space = lightOf(view.level) === 'space';
    walkThrough(s, dt);
    glide(s, dt);
    followLens(s, dt);
    nearShelf(s, dt);
    var inside = s.mix > 0.5 && !openAir(view.level);      // 湯気や花びらは、いま濃く見えている側に合わせる
    s.fade = Math.min(1, s.fade + dt / 0.9);
    if (s.zoom) {
      s.zoom.t += dt;
      if (s.zoom.t > s.zoom.end) { endZoom(s); }
    }
    s.births = s.births.filter(function (b) {
      if (s.clock < b.at) { return true; }
      var good = shelved(b.name, lightOf(view.level), view.level);
      if (good && b.good) { burst(s, good.x + good.w * 0.45, good.y + good.h * 0.5, 30, 22, true); return false; }
      var box = placed(b.name, lightOf(view.level), view.level);
      if (box) { burst(s, box.x + box.w * 0.35, box.y + box.h * 0.5, 130, b.big ? 30 : 16); }
      return false;
    });

    var crowd = s.crowd;
    crowd.watched = openAir(view.level) || s.mix > 0.5;
    crowd.tall = openAir(view.level) ? 1 : statureAt(s) * entry(view.level)[0];
    stepCrowd(crowd, dt);
    if (crowd.sold && s.onSale) {
      var buyer = crowd.sold;
      s.onSale(crowd.watched ? [buyer.x, buyer.y] : fromStreet({ level: view.level, door: 0, road: crowd.road, people: [buyer] }).people.map(function (p) { return [p.x, p.y]; })[0]);
    }
    s.cast = castReady(s) ? Math.min(1, s.cast + dt / 0.5) : 0;
    chatter(s, dt);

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
      if (p.life < 0) { return; }      // 少し遅れて出てくる粒
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') { p.vx *= 1 - 1.7 * dt; p.vy = p.vy * (1 - 1.7 * dt) + (p.tiny ? 12 : 60) * dt; }
      if (p.kind === 'drop') { p.vy += 620 * dt; }
      if (p.kind === 'petal') { p.x += Math.sin(p.life * 2 + p.spin) * 14 * dt; }
      if (p.grow) { p.size += p.grow * dt; }
    });
    s.fx = s.fx.filter(function (p) { return p.life < p.max; });

    s.coins.forEach(function (c) { c.life += dt; });
    s.coins = s.coins.filter(function (c) { return c.life < c.wait + 1.9; });
  }

  var SPARKS = ['255,206,110', '255,130,120', '130,225,255', '190,150,255', '150,255,190'];
  /** 光の粒を散らす。tiny は、棚に寄って見ているときの小さな粒。 */
  function burst(s, x, y, speed, count, tiny) {
    var color = SPARKS[Math.floor(Math.random() * SPARKS.length)];
    for (var i = 0; i < count; i++) {
      var a = i / count * Math.PI * 2;
      var v = speed * (i % 3 === 0 ? 0.55 : 1) * rnd(0.9, 1.1);
      s.fx.push({
        kind: 'spark', x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        size: rnd(2.2, 3.6) * (tiny ? 0.24 : 1), tiny: !!tiny, life: 0, max: rnd(1.1, 1.7), alpha: 1, color: i % 5 === 0 ? '255,250,230' : color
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

  /* 人の絵のシート。1行に歩き12コマ＋立ち姿が並び、向きの数だけ行がある。
     数字は render.py の CELL・SCELL と同じ [幅, 高さ, 足元x, 足元y, シートの細かさ]。 */
  var BODY = [84, 136, 42, 116, 1.5];
  var SHADE = [200, 72, 36, 52, 0.75];
  /** その人の、いまの向きとコマの絵が、シートのどこにあるか。 */
  function poseCell(m, box) {
    var frame = m.still > 0.12 ? WALK_FRAMES : Math.floor(m.step / STRIDE * WALK_FRAMES) % WALK_FRAMES;
    var alone = box === BODY;      // 体は1人1枚。影は1枚に全員が、横に2人ずつ並ぶ
    return [((alone ? 0 : m.kind % 2 * (WALK_FRAMES + 1)) + frame) * box[0] * box[4], ((alone ? 0 : Math.floor(m.kind / 2) * 6) + m.dir) * box[1] * box[4]];
  }
  var presence = 1;     // 人の濃さ。絵が届いてから、全員をいっしょに現す（1人ずつ急に出ると、何もない所から湧いたように見える）
  /** 人を描くのに要る絵が、全部そろったか。 */
  function castNames(level) {
    var light = lightOf(level);
    return [].concat.apply(['shades-' + light], ['people-', 'carry-'].concat(seatsOf(level, true).length ? ['sitters-'] : []).map(function (kind) {
      return kindsOf(level).map(function (k) { return kind + light + '-' + k; });
    }));
  }
  function castReady(s) { return s.cast >= 1 || castNames(s.view.level).every(settled); }

  /* 店内は家具と人が並ぶよう、外観の1.6〜1.9倍の広さに描いてある（render.py の nearer）。外の人も同じ大きさで描くと、
     店に対する人の大きさが外と中で食い違う。そこで外の人は少し小さく描き、店へ近づくにつれて、
     店内の絵に出る人と同じ見え方へ寄せていく（近づくと絵ごと大きくなるので、そのぶん縮める）。 */
  var OUTSIDE = 0.85;
  var stature = 1;      // いま描いている、外の人の倍率
  function statureAt(s) {
    return OUTSIDE * Math.pow(1 / (entry(s.view.level)[0] * OUTSIDE), clamp(s.cam.at / ROOF_OPENS, 0, 1));
  }
  function drawPose(ctx, sheet, box, m, light, depth) {
    var cell = poseCell(m, box);
    var tall = box[1] * box[4];
    var cut = strip(sheet + light + '-' + m.kind, cell[1] / tall, tall);
    if (!cut) { return; }
    var at = project(m.x, m.y, heightAt(m));
    var alpha = clearView([at[0], at[1] - 45], 30) * presence * (m.fade === undefined ? 1 : m.fade);
    if (alpha <= 0) { return; }
    var k = m.small ? stature : 1;
    var mark = seen[m.id] = { x: at[0], y: at[1], k: k, tall: 104, depth: depth === undefined ? at[1] : depth };
    mark.ink = { img: cut.img, sx: cell[0], sy: cut.y, w: box[0] * box[4], h: tall, x: at[0] - box[2] * k, y: at[1] - box[3] * k, k: box[4] / k };
    ctx.globalAlpha = alpha;
    ctx.drawImage(cut.img, cell[0], cut.y, box[0] * box[4], tall, at[0] - box[2] * k, at[1] - box[3] * k, box[0] * k, box[1] * k);
    ctx.globalAlpha = 1;
  }
  // ------------------------------------------------------------ 物の形に沿って曲がる影

  /* 人の影のシートは「平らな地面に落ちた形」。柵や街灯に当たった所は、地面と同じ形のままだと貼り付けたように見える。
     背景の絵には、画素ごとの高さと日の当たり方を描いた絵（relief-…。render.py の relief）が対になっている。
     カメラは正投影で日光は平行なので、高さ h の点に届くはずの光が地面に着く場所は、画面では h に比例してずれるだけになる。
     そこで、出したい画素ごとに h だけずらした所の平らな影を読めば、柵では折れて立ち上がり、街灯では幹を上る。 */
  var SUNS = { day: [47, -22], dusk: [66, -38], night: [48, -30], space: [54, -34] };   // stage.py の LIGHTS の rot と同じ
  var LEVEL = 70;            // 高さの絵の1目盛りは 1/70（render.py の RISE）
  var RISE = 1.7;            // 人の影が上る高さの上限（人の背の高さ）
  /* 影のシートと、品の絵に一緒に描いてある影の色 [赤, 緑, 青]。 */
  var DARK = { day: [34, 31, 51], dusk: [41, 21, 50], night: [8, 10, 30], space: [13, 13, 35] };
  /* 日なたと比べた、背景の絵に描き込まれた影の明るさ [赤, 緑, 青]（%）。ランク1〜17の順で、家具や座っている客の影を実際に測った値。
     影のシートを DARK の色のまま重ねると、木の床では家具の影が茶色いのに、歩く人の影だけ青い灰色になる（2026-12・利用者の指摘）。
     そこで、下の色を残したまま暗くする重ね方（multiply）にして、濃さと色をこの値へ合わせる。店の床・街・光を描き直したら測り直す。
       floor: 店内の床、street: 店内の絵の外の地面、outside: 外観の絵の地面（宇宙の外観は比べる影が無いので street と同じ）。
     夜は月あかりが灯りに負けて影がほとんど出ない。街の夜の値は建物の陰で、人の影とは比べられないので、床に合わせてある。 */
  var TONES = {
    floor: [[68, 67, 66], [93, 84, 75], [91, 80, 64], [91, 74, 54], [86, 68, 46], [89, 88, 87], [86, 78, 49], [88, 85, 79],
      [88, 85, 87], [90, 86, 80], [84, 77, 79], [76, 79, 90], [83, 64, 51], [65, 56, 73], [55, 49, 71], [86, 67, 66], [89, 80, 66]],
    street: [[68, 67, 66], [80, 79, 78], [80, 73, 70], [80, 73, 69], [80, 70, 65], [80, 80, 89], [81, 81, 91], [85, 85, 87],
      [85, 85, 87], [85, 85, 87], [85, 85, 87], [50, 52, 80], [58, 41, 53], [34, 35, 67], [32, 37, 64], [70, 62, 73], [80, 80, 88]],
    outside: [[68, 67, 66], [68, 67, 66], [69, 67, 67], [69, 68, 67], [69, 67, 67], [50, 53, 61], [52, 55, 64], [85, 85, 87],
      [85, 85, 87], [85, 85, 87], [85, 85, 87], [50, 52, 80], [58, 41, 53], [34, 35, 67], [32, 37, 64], [70, 62, 73], [77, 76, 86]]
  };
  var DEEP = 1 / 0.66;       // シートの影は、いちばん濃い所（足元）でも 0.66 までしか無い（stage.py の layer）。1 まで使えるように濃くする
  var CORE = { day: 0.36, dusk: 0.3, night: 0.1, space: 0.43 };      // 影の芯の、シートでの濃さ。夜は高さの絵の日光の強さ（0.27）を掛けたあと
  /** multiply で重ねる影の色。影の芯で、ちょうど TONES の明るさになる。 */
  function toneOf(level, place) {
    return TONES[place][level - 1].map(function (v) {
      return Math.round(255 * clamp(1 - (1 - v / 100) / (CORE[lightOf(level)] * DEEP), 0, 1));
    });
  }
  /** 影を敷く。絵の色は toneOf。 */
  function layShade(ctx, img, alpha, sw, sh, x, y, w, h, still) {
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'multiply';
    if (still) { lay(ctx, still, img, 0, 0, sw, sh, x, y, w, h); } else { ctx.drawImage(img, 0, 0, sw, sh, x, y, w, h); }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
  var cast = {};
  /** 高さ1の点の影が落ちる向き。sx, sy は世界の座標、vx, vy は、高さ1の画素に落ちる影を平らな影のどこから取るかの、画面でのずれ。 */
  function castOf(light) {
    if (!cast[light]) {
      var tilt = Math.tan(SUNS[light][0] * Math.PI / 180);
      var turn = SUNS[light][1] * Math.PI / 180;
      var sx = -Math.sin(turn) * tilt;
      var sy = Math.cos(turn) * tilt;
      cast[light] = { sx: sx, sy: sy, vx: K * (sx + sy) / Math.SQRT2, vy: K * (Math.cos(CAM.elev) - Math.sin(CAM.elev) * (sy - sx) / Math.SQRT2) };
    }
    return cast[light];
  }
  /** 高さの絵の値を、足元からの高さに直す。歩道・縁石・敷石くらいの段差（lo〜hi）は0とみなし、その先はなめらかにつなぐ。 */
  function riseOf(red, foot, lo, hi) {
    var rise = red ? red / LEVEL - 0.2 - foot : 0;      // 0.2 は render.py が足した分
    return rise < lo ? rise - lo : rise < hi ? 0 : rise < hi + 0.2 ? (rise - hi) * (1 + hi * 5) : rise;
  }
  var pixels = {};
  var readAt = -1;        // 最後に画素を読み出したコマ（stage.clock）
  /** 絵の画素。絵が届いたら1度だけ読み出す。読めなければ null。1枚に数十ミリ秒かかるので、1コマに1枚だけ。残りは次のコマで読む。 */
  function pixelsOf(name) {
    if (pixels[name] !== undefined) { return pixels[name]; }
    var img = pic(name);
    if (!img) { return null; }
    if (readAt === stage.clock && !reducedMotion()) {
      arrivals++;
      return null;
    }
    readAt = stage.clock;
    var c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    // 高さの絵は1枚8MBほどになる。店を着せ替えても増え続けないよう、いまの店の外と中だけを持つ
    if (name.indexOf('relief-') === 0) {
      Object.keys(pixels).forEach(function (old) { if (old.indexOf('relief-') === 0 && old.slice(-2) !== name.slice(-2)) { delete pixels[old]; grounds = {}; } });
    }
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    try { pixels[name] = g.getImageData(0, 0, c.width, c.height); } catch (e) { pixels[name] = null; }
    return pixels[name];
  }

  /* 物も日陰も無い平らな所では、曲げても同じ形になる。先に升目ごとに調べておき、その場所では計算を省く。 */
  var PATCH = 24;
  function rough(land, left, top, w, h) {
    var cols = Math.ceil(W / PATCH);
    if (!land.rough) {
      land.rough = new Uint8Array(cols * Math.ceil(H / PATCH));
      for (var y = 0; y < H; y += 2) {
        for (var x = 0; x < W; x += 2) {
          var q = (y * W + x) * 4;
          // 敷石の目地のような細い筋は数えない
          if (land.data[q] > 32 || land.data[q + 1] < 200) { land.rough[(y / PATCH | 0) * cols + (x / PATCH | 0)]++; }
        }
      }
    }
    for (var j = top / PATCH | 0; j <= (top + h - 1) / PATCH | 0; j++) {
      for (var i = left / PATCH | 0; i <= (left + w - 1) / PATCH | 0; i++) {
        if (land.rough[j * cols + i] > 14) { return true; }
      }
    }
    return false;
  }

  function sheetOf(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c.getContext('2d', { willReadFrequently: true });
  }

  /**
   * 影を受ける地面。背景の高さの絵に、いま置いてある設備と飾りを重ねたもの。品の影で日陰になった所も書き込むので、
   * 日傘の影に人の影が重なっても、二重に暗くはならない。props は、品ごとの影の直し方（bendProp）。
   */
  var grounds = {};
  function groundOf(s, inside, names, light) {
    var name = 'relief-' + backdrop(s.view.level, inside);
    var base = pixelsOf(name);
    if (!base) { return null; }
    var here = names.map(function (n) { return { name: n, box: placed(n, light, s.view.level) }; }).filter(function (o) { return o.box; });
    // 届いた絵から順に作ると何度も作り直すことになる。そろうまでは、品の無い地面で描く
    if (!here.every(function (o) { return settled('relief-' + o.box.sheet) && settled(o.box.sheet); })) { here = []; }
    here = here.filter(function (o) { return pic('relief-' + o.box.sheet) && pic(o.box.sheet); });
    var key = name + here.map(function (o) { return o.name; }).join();
    var land = grounds[inside];
    if (land && land.key === key) { return prepare(land); }
    land = grounds[inside] = { key: key, data: base.data, props: {}, todo: [] };
    if (!here.length) { return land; }
    land.data = new Uint8ClampedArray(base.data);
    here.sort(function (a, b) { return a.box.depth - b.box.depth; });
    here.forEach(function (o) { land.todo.push(function () {
      var box = o.box;
      var take = function (sheet) {
        var g = sheetOf(box.w, box.h);
        g.drawImage(pic(sheet), box.sx, box.sy, box.w, box.h, 0, 0, box.w, box.h);
        return g.getImageData(0, 0, box.w, box.h).data;
      };
      o.shape = take('relief-' + box.sheet);
      o.look = take(box.sheet);
      // 店内の品は床の高さで描いてある。屋台では地面に置くので、そのぶん低い
      var indoor = inside || (INTERIOR.indexOf(o.name) < 0 && (s.view.decor || []).indexOf(o.name) < 0);
      o.foot = inside ? 0.16 : indoor ? 0.06 : 0.075;
      o.down = indoor && !inside ? 0.1 : 0;
      o.tone = toneOf(s.view.level, !inside ? 'outside' : INTERIOR.indexOf(o.name) < 0 && (s.view.decor || []).indexOf(o.name) < 0 ? 'floor' : 'street');
      for (var j = 0; j < box.h; j++) {
        for (var i = 0; i < box.w; i++) {
          var q = (j * box.w + i) * 4;
          var x = box.x + i;
          var y = box.y + j;
          if (!o.shape[q] || x < 0 || y < 0 || x >= W || y >= H) { continue; }
          var to = (y * W + x) * 4;
          var solid = o.shape[q] > 1;
          land.data[to] = solid ? o.shape[q] - o.down * LEVEL : 0;
          land.data[to + 1] = solid ? o.shape[q + 1] : 0;
        }
      }
    }); });
    here.forEach(function (o) {
      var work = null;
      land.todo.push(function (due) {
        work = work || bendProp(land.data, base.data, o, light);
        if (!work.step(due)) { return true; }      // 大きな品は、続きを次のコマで
        land.props[o.name] = work.end();
      });
    });
    return prepare(land);
  }
  /** 地面の準備を進める。全部で0.1秒ほどかかるので、画面が引っかからないよう1コマに少しずつ片づける。 */
  function prepare(land) {
    if (!land.todo.length) { return land; }
    var from = performance.now();
    var due = reducedMotion() ? Infinity : from + 5;
    do { if (!land.todo[0](due)) { land.todo.shift(); } } while (land.todo.length && performance.now() < due);
    land.rough = null;
    if (land.todo.length) { wake(); }
    return land;
  }

  /**
   * 品の絵には、平らな床に落ちた影が一緒に描いてある。壁や棚など平らでない所と、もう日陰の所では、その影を絵から抜き（cut）、
   * 物の形に沿わせた影（bent）を代わりに敷く。曲げなくてよい影も、背景の影と色が揃うように、絵から抜いて bent へ移す。
   * step(締め切り) で計算を進め、終われば true。end() が結果で、直す所が無ければ null。
   */
  function bendProp(map, base, o, light) {
    var box = o.box;
    var bw = box.w;
    var bh = box.h;
    var to = castOf(light);
    var full = 0;
    for (var n = 2; n < o.shape.length; n += 4) { full = Math.max(full, o.shape[n]); }
    var none = { step: function () { return true; }, end: function () { return null; } };
    if (!full) { return none; }
    var tall = 2.6;          // 影が上る高さの上限。その上の看板は自分で光っているので、手前でだんだん消す
    var left = Math.max(0, box.x - Math.ceil(to.vx * tall));
    var top = Math.max(0, box.y - Math.ceil(to.vy * tall));
    var w = Math.min(W, box.x + bw) - left;
    var h = Math.min(H, box.y + bh) - top;
    if (w <= 0 || h <= 0) { return none; }
    var bent = new ImageData(w, h);
    var cut = new ImageData(bw, bh);
    var color = o.tone;
    var any = 0;
    var rises = [];
    for (n = 0; n < 256; n++) { rises.push(riseOf(n, o.foot, -0.12, 0.09)); }
    var body = function (x, y) { return x >= 0 && y >= 0 && x < bw && y < bh ? o.shape[(y * bw + x) * 4] : 0; };
    var shade = function (x, y) { return x >= 0 && y >= 0 && x < bw && y < bh ? o.shape[(y * bw + x) * 4 + 2] : 0; };
    /** この画素（高さ rise）と日を結ぶ線の上で、品がこの画素より低い所にしか無いなら、画素は品より日の側にある。 */
    var sunward = function (x, y, rise) {
      var low = false;
      for (var t = 0; t < tall; t += 0.05) {
        var red = body(Math.round(x + (rise - t) * to.vx), Math.round(y + (rise - t) * to.vy));
        if (red > 1 && Math.abs(red / LEVEL - 0.2 - o.foot - t) < 0.1) {
          if (t > rise - 0.12) { return false; }
          low = true;
        }
      }
      return low;
    };
    var line = function (j) {
      for (var i = 0; i < w; i++) {
        var x = left + i - box.x;
        var y = top + j - box.y;
        var q = ((top + j) * W + left + i) * 4;
        var lit = map[q + 1];
        var rise = rises[map[q]];
        var was = shade(x, y);
        var now = 0;
        if (!was && (!rise || !lit)) { continue; }      // ほとんどの画素はここで済む
        if (body(x, y)) {
          // 品がクリックで宙に浮いたとき、下の影に体の形の穴が見えないよう、
          // 品に隠れた床の影も relief の青チャンネル（was）から bent へ描いておく。
          // 品の絵（cut）は削らず、背景の高さ・日なたは品を載せる前の base を見る。
          var bLit = base[q + 1];
          var bRise = rises[base[q]];
          var bNow = 0;
          if (bRise && bLit) {
            var bu = x + bRise * to.vx;
            var bv = y + bRise * to.vy;
            if (bu >= -1 && bv >= -1 && bu <= bw && bv <= bh) {
              var bu0 = Math.floor(bu);
              var bv0 = Math.floor(bv);
              bu -= bu0;
              bv -= bv0;
              bNow = (shade(bu0, bv0) * (1 - bu) + shade(bu0 + 1, bv0) * bu) * (1 - bv)
                + (shade(bu0, bv0 + 1) * (1 - bu) + shade(bu0 + 1, bv0 + 1) * bu) * bv;
              bNow *= clamp((tall - bRise) / 0.5, 0, 1);
              if (bNow > 1 && bRise > 0.1 && sunward(x, y, bRise)) { bNow = 0; }
            }
          } else if (bLit) {
            bNow = was;
          }
          if (bNow > 1) {
            var bp = (j * w + i) * 4;
            bent.data[bp] = color[0];
            bent.data[bp + 1] = color[1];
            bent.data[bp + 2] = color[2];
            bent.data[bp + 3] = bNow * bLit / 255 * DEEP;
          }
          continue;
        }
        if (rise && lit) {
          var u = x + rise * to.vx;
          var v = y + rise * to.vy;
          if (!was && (u < -1 || v < -1 || u > bw || v > bh)) { continue; }
          var u0 = Math.floor(u);
          var v0 = Math.floor(v);
          u -= u0;
          v -= v0;
          now = (shade(u0, v0) * (1 - u) + shade(u0 + 1, v0) * u) * (1 - v) + (shade(u0, v0 + 1) * (1 - u) + shade(u0 + 1, v0 + 1) * u) * v;
          now *= clamp((tall - rise) / 0.5, 0, 1);
          if (now > 1 && rise > 0.1 && sunward(x, y, rise)) { now = 0; }
          if (now) {
            var p = (j * w + i) * 4;
            bent.data[p] = color[0];
            bent.data[p + 1] = color[1];
            bent.data[p + 2] = color[2];
            bent.data[p + 3] = now * lit / 255 * DEEP;
            any += now * lit / 255;
          }
        } else if (lit) {
          now = was;
        }
        var gone = rise ? was : was * (1 - lit / 255);
        // 体の輪郭は半透明なので、すぐ隣の画素までは絵を削らない
        if (gone > 2 && !body(x - 1, y) && !body(x + 1, y) && !body(x, y - 1) && !body(x, y + 1)) {
          var a = (y * bw + x) * 4;
          var glow = clamp((Math.max(o.look[a], o.look[a + 1], o.look[a + 2]) - 90) / 60, 0, 1);     // 灯りのにじみは残す
          cut.data[a + 3] = Math.min(255, gone / Math.max(1, o.look[a + 3]) * 255) * (1 - glow);
          any += gone;
        }
        if (now) { map[q + 1] = lit * (1 - Math.min(1, now / full)); }
      }
    };
    // 物のまわりの薄い影が、絵の端で四角く切れている品がある。端での濃さのぶんを、端へ向けて引いていく。濃い影には触らない
    var rim = 26;
    var alone = function (x, y) { return !body(x, y) && !body(x - 1, y) && !body(x + 1, y) && !body(x, y - 1) && !body(x, y + 1); };
    var fadeFrom = function (x, y, dx, dy) {
      var edge = o.look[(y * bw + x) * 4 + 3];
      if (edge < 9 || edge > 45) { return; }
      for (var d = 0; d < rim; d++, x += dx, y += dy) {
        if (x < 0 || y < 0 || x >= bw || y >= bh || !alone(x, y)) { return; }
        var at = (y * bw + x) * 4 + 3;
        cut.data[at] = Math.min(255, cut.data[at] + edge * (1 - d / rim) / Math.max(1, o.look[at]) * 255);
        any += 5;
      }
    };
    /** 絵に残っている影を bent へ移す。影の色をした画素だけを見るので、灯りや薄い布はそのまま残る。 */
    var move = function (y) {
      var row = y + box.y - top;
      if (row < 0 || row >= h) { return; }
      for (var x = Math.max(0, left - box.x); x < bw && x + box.x - left < w; x++) {
        var a = (y * bw + x) * 4;
        var rest = o.look[a + 3] * (1 - cut.data[a + 3] / 255);
        if (rest < 1 || body(x, y)) { continue; }
        var off = Math.max(Math.abs(o.look[a] - DARK[light][0]), Math.abs(o.look[a + 1] - DARK[light][1]), Math.abs(o.look[a + 2] - DARK[light][2]));
        var part = clamp((44 - off) / 20, 0, 1);
        var p = (row * w + x + box.x - left) * 4;
        if (part) {
          bent.data[p] = color[0];
          bent.data[p + 1] = color[1];
          bent.data[p + 2] = color[2];
          bent.data[p + 3] += rest * part * DEEP;
          cut.data[a + 3] += (255 - cut.data[a + 3]) * part;
          any += rest * part;
        }
        // 体のきわの半透明画素（葉や鉢の縁）は影色から外れて part が小さくなるため、
        // 跳ねたときに縁取り状の隙間が出ないよう、床が日なたなら relief の影で下限を補う。
        if (part < 1) {
          var q = ((box.y + y) * W + box.x + x) * 4;
          var bLit = base[q + 1];
          var was = shade(x, y);
          if (was > 1 && bLit && !rises[base[q]]) {
            var fill = was * bLit / 255 * DEEP;
            if (bent.data[p + 3] < fill) {
              bent.data[p] = color[0];
              bent.data[p + 1] = color[1];
              bent.data[p + 2] = color[2];
              bent.data[p + 3] = fill;
            }
          }
        }
      }
    };
    var j = 0;
    return { step: function (due) {
      while (j < h + bh) {
        if (j === h) {
          for (n = 0; n < bh; n++) { fadeFrom(0, n, 1, 0); fadeFrom(bw - 1, n, -1, 0); }
          for (n = 0; n < bw; n++) { fadeFrom(n, 0, 0, 1); fadeFrom(n, bh - 1, 0, -1); }
        }
        if (j < h) { line(j); } else { move(j - h); }
        j++;
        if (j % 8 === 0 && performance.now() >= due) { break; }
      }
      return j >= h + bh;
    }, end: function () {
      if (any < 400) { return null; }
      var under = sheetOf(w, h);
      under.putImageData(bent, 0, 0);
      var hole = sheetOf(bw, bh);
      hole.putImageData(cut, 0, 0);
      return { left: left, top: top, bent: under.canvas, hole: hole.canvas };
    } };
  }
  /** 品の絵から、直した分の平らな影を抜いたもの。細かい絵が届いたら作り直す。 */
  function trimmed(fix, img, box, k) {
    if (fix.from !== img) {
      var g = document.createElement('canvas').getContext('2d');
      g.canvas.width = box.w * k;
      g.canvas.height = box.h * k;
      g.drawImage(img, box.sx, box.sy, box.w * k, box.h * k, 0, 0, box.w * k, box.h * k);
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(fix.hole, 0, 0, box.w * k, box.h * k);
      fix.from = img;
      fix.cut = g.canvas;
    }
    return fix.cut;
  }

  /** 影の絵の1コマのうち、影が描いてある範囲 [左, 上, 右, 下]。1度調べたら覚えておく。 */
  function inkOf(flat, cell, box) {
    var key = cell.join();
    var all = flat.ink || (flat.ink = {});
    if (all[key]) { return all[key]; }
    var w = box[0] * box[4];
    var h = box[1] * box[4];
    var b = [w, h, 0, 0];
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (flat.data[((cell[1] + y) * flat.width + cell[0] + x) * 4 + 3] > 2) {
          b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
        }
      }
    }
    if (b[2] < b[0]) { b = [0, 0, 0, 0]; }
    all[key] = [(b[0] - 1) / box[4], (b[1] - 1) / box[4], (b[2] + 2) / box[4], (b[3] + 2) / box[4]];
    return all[key];
  }

  var bent = {};             // 曲げた影を1つずつ作る下書き。細かさごとに1枚
  /**
   * 動く物の影を、地面と物の形に沿わせて描く。what は
   * { id: 影の主（movers の名前）, sheet: 影の絵, box: [幅, 高さ, 足元x, 足元y, 細かさ], cell: 絵の中の位置, at: 画面での足元, foot: 足元の地面の高さ, scale: 倍率,
   *   tone: 影の色（toneOf）, alpha, near: 日陰でも暗いままにする足元の半径, step: 何画素ごとに計算するか, band: 平らとみなす段差, reach: 足元より日の側へ伸びる幅 }。
   * まだ描けないときは false。
   */
  function drawBentShade(ctx, what, light, land) {
    var flat = land && !stage.heavy && pixelsOf(what.sheet);     // 描くのが間に合わない機械では、平らな影のまま
    if (!flat) { return false; }
    if (what.alpha <= 0) { return true; }
    var at = what.at;
    var box = what.box;
    var big = what.scale || 1;
    var step = what.step || 1;
    var band = what.band || 0.06;
    var reach = what.reach || 0;
    var sin = Math.sin(CAM.elev);
    var cos = Math.cos(CAM.elev);
    var to = castOf(light);
    var ink = inkOf(flat, what.cell, box);       // 影のある範囲だけを計算する
    var left = Math.max(0, Math.floor(at[0] + (ink[0] - box[2]) * big - Math.max(0, to.vx) * 0.1));
    var top = Math.max(0, Math.floor(at[1] + (ink[1] - box[3]) * big - Math.max(0, to.vy) * RISE));
    var w = Math.ceil((Math.min(W, Math.ceil(at[0] + (ink[2] - box[2]) * big)) - left) / step);
    var h = Math.ceil((Math.min(H, Math.ceil(at[1] + (ink[3] - box[3]) * big)) - top) / step);
    if (w <= 0 || h <= 0) { return true; }
    // 落ち着いている間は、影の主ごとに下書きを分けて取っておく。立ち止まっている人や、分けて描き直す所にまたがる影を、計算し直さずに済む
    var mine = stills && (stills.shades[what.id] || (stills.shades[what.id] = {}));
    var same = mine && [what.sheet, what.cell, at, what.foot, big, land.todo.length].join();      // 地面の準備（prepare）が進んだら、計算し直す
    if (mine && mine.same === same && mine.land === land) {
      if (!mine.flat) { layShade(ctx, mine.pad.canvas, what.alpha, w, h, left, top, w * step, h * step); }
      return !mine.flat;
    }
    if (mine) { mine.same = same; mine.land = land; mine.flat = false; }
    if (step === 1 && !rough(land, left, top, w, h)) {
      if (mine) { mine.flat = true; }
      return false;
    }
    var pad = mine ? mine.pad : bent[step];
    if (!pad || pad.canvas.width <= w || pad.canvas.height <= h) {
      // 大きめに取ると、画面へ写すたびに余りまで運ぶことになる
      pad = sheetOf(Math.max(w + 1, pad ? pad.canvas.width : 0), Math.max(h + 1, pad ? pad.canvas.height : 0));
      pad.sheet = pad.createImageData(pad.canvas.width, pad.canvas.height);
      if (mine) { mine.pad = pad; } else { bent[step] = pad; }
    }
    var out = pad.sheet;
    var wide = out.width;
    out.data.fill(0, 0, wide * (h + 1) * 4);      // 1画素だけ外も消す。拡大して敷くとき、前に描いた影の残りが縁ににじまないように
    var fine = box[4] / big;
    var u1 = Math.max(0, ink[0] * box[4]);
    var v1 = Math.max(0, ink[1] * box[4]);
    var u2 = Math.min(box[0], ink[2]) * box[4] - 1;
    var v2 = Math.min(box[1], ink[3]) * box[4] - 1;
    var rises = [];
    for (var n = 0; n < 256; n++) { rises.push(riseOf(n, what.foot, -band * 1.5, band)); }
    var src = flat.data;
    var map = land.data;
    var color = what.tone;
    for (var j = 0; j < h; j++) {
      var y = top + j * step;
      var row = (y * W + left) * 4;
      if (y >= H) { break; }
      for (var i = 0; i < w; i++, row += 4 * step) {
        var x = left + i * step;
        if (x >= W) { break; }
        var lit = map[row + 1];
        // 段差くらいでは、影の向きを変えない（人の足元の高さも、段差までは追っていない）
        var rise = rises[map[row]];
        if (rise > RISE) { continue; }
        var u = (x + rise * to.vx - at[0]) * fine + box[2] * box[4];
        var v = (y + rise * to.vy - at[1]) * fine + box[3] * box[4];
        if (u < u1 || v < v1 || u >= u2 || v >= v2) { continue; }      // ほとんどの画素はここで済む
        if (rise < 0.12 && lit < 255) {     // 日陰にいても、足元のすぐまわりだけは暗い
          var dx = x - at[0];
          var dy = (y - at[1]) * 2;
          var near = 1 - Math.sqrt(dx * dx + dy * dy) / what.near;
          if (near > 0) { lit += (255 - lit) * near; }
        }
        if (!lit) { continue; }
        if (rise > 0.1) {     // 影の主より日の側にある物には、影は落ちない
          var across = (x - at[0]) / K;
          var along = ((at[1] - y) / K - cos * rise) / sin;
          if ((across - along) * to.sx + (across + along) * to.sy < -reach) { continue; }
        }
        // 影のシートは画面より粗いので、隣の画素となめらかにつなぐ
        var u0 = u | 0;
        var v0 = v | 0;
        var a = u - u0;
        var b = v - v0;
        var q = ((what.cell[1] + v0) * flat.width + what.cell[0] + u0) * 4;
        var q2 = q + flat.width * 4;
        var dark = (src[q + 3] * (1 - a) + src[q + 7] * a) * (1 - b) + (src[q2 + 3] * (1 - a) + src[q2 + 7] * a) * b;
        if (dark < 1) { continue; }
        var p = (j * wide + i) * 4;
        out.data[p] = color[0];
        out.data[p + 1] = color[1];
        out.data[p + 2] = color[2];
        out.data[p + 3] = dark * lit / 255 * DEEP;
      }
    }
    pad.putImageData(out, 0, 0, 0, 0, w + 1, h + 1);
    layShade(ctx, pad.canvas, what.alpha, w, h, left, top, w * step, h * step);
    return true;
  }

  var tinted = {};
  var tints = 0;
  /** 影の絵の1コマを、重ねる色に塗り直したもの。同じコマを何度も使うので覚えておき、増えすぎたら作り直す。 */
  function tintOf(what, img) {
    var key = [what.sheet, what.cell, what.tone].join();
    if (tinted[key]) { return tinted[key]; }
    if (++tints > 400) { tinted = {}; tints = 1; }
    var g = document.createElement('canvas').getContext('2d');
    var w = g.canvas.width = what.box[0] * what.box[4];
    var h = g.canvas.height = what.box[1] * what.box[4];
    g.drawImage(img, what.cell[0], what.cell[1], w, h, 0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = DEEP - 1;
    g.drawImage(img, what.cell[0], what.cell[1], w, h, 0, 0, w, h);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = 'rgb(' + what.tone.join() + ')';
    g.fillRect(0, 0, w, h);
    return (tinted[key] = g.canvas);
  }
  /** 影を地面に敷く。曲げなくてよい所では、平らな影の絵をそのまま使う。 */
  function drawShade(ctx, what, light, land) {
    var img = pic(what.sheet);
    if (drawBentShade(ctx, what, light, land) || !img || what.alpha <= 0) { return; }
    var box = what.box;
    var k = what.scale;
    var flat = tintOf(what, img);
    layShade(ctx, flat, what.alpha, flat.width, flat.height, what.at[0] - box[2] * k, what.at[1] - box[3] * k, box[0] * k, box[1] * k);
  }

  /** 人の影。 */
  function shadeOf(m, light, crowd) {
    var inside = crowd.inside;
    var at = project(m.x, m.y, heightAt(m));
    var room = inside && Math.abs(m.x) < 5.65 && Math.abs(m.y) < 5.65;      // 店内の床は、外の地面より少し高い
    return { id: 's' + m.id, sheet: 'shades-' + light, box: SHADE, cell: poseCell(m, SHADE), at: at, foot: room ? 0.16 : heightAt(m), near: 30, scale: m.small ? stature : 1,
      tone: toneOf(crowd.level, !inside ? 'outside' : room ? 'floor' : 'street'),
      alpha: clearView([at[0], at[1] - 45], 30) * presence };
  }

  /** 足元の高さ。扉の前の石段を上る。 */
  function heightAt(m) {
    return m.stairs ? 0.06 + 0.12 * clamp((DOORSTEP + 1.75 - (m.x - m.y)) / 0.5, 0, 1) : 0.06;
  }

  /* 席の客のシート（tools/cafe-art/render.py の sitters）。1人2行、1行に椅子の向き4つ。向きごとに、
     カップを持って立つ → 腰を下ろす途中2つ → 座る → 手ぶらで立つ途中2つ → 立つ の7コマ。 */
  var SIT_FRAMES = 7;

  /** 腰を下ろす・立つ途中の人と、座っている人。家具 → 人 → 人より手前の家具（seats-NN）の順に重ねる。 */
  function addSitter(list, ctx, crowd, m, light, land) {
    var seat = m.seat.art;
    var w = BODY[0] * BODY[4];
    var h = BODY[1] * BODY[4];
    var cut = strip('sitters-' + light + '-' + m.kind, seat[9] > 3 ? 1 : 0, h);
    if (!cut) { return; }
    var path = footwork(m);
    var last = path[path.length - 1];
    var front = furniture(crowd.level)[seat[6]];
    var walked = m.sit.phase === 'on' || seat[13] ? 9 : m.sit.t * m.speed;
    var marks = milestones(path);
    if (walked < marks[marks.length - 1]) {      // 椅子の前まで歩く・椅子の前から離れる
      stepAside(list, ctx, crowd, m, { path: path, marks: marks }, walked, front, light, land);
      return;
    }
    // 椅子の前で机のほうへ向き直り、その場で腰を下ろす
    var q = m.sit.phase === 'on' ? 1 : seat[13] ? 0 : clamp((m.sit.t - stepIn(m)) / LOWER * 1.2 - 0.2, 0, 1);
    var frame = q <= 0 || seat[13] ? 0 : q < 0.4 ? 1 : q < 0.8 ? 2 : 3;
    if (m.sit.phase === 'up' && frame < 3) { frame = 6 - frame; }        // 飲み終えて立つときは、カップを持っていない
    var go = seat[13] ? 1 : ease(q);
    var at = project(last[0] + (seat[7] - last[0]) * go, last[1] + (seat[8] - last[1]) * go, 0.06 + (0.1 + seat[12]) * go);
    var on = !seat[13];
    var alpha = presence;
    if (q < 0.5 || seat[13]) {               // 腰を下ろすと、影は椅子や机の陰に入る
      list.push({ y: at[1] - 30, draw: function () {
        if (spared('b' + m.id)) { return; }
        var what = shadeOf(m, light, crowd);
        what.at = at;
        what.alpha *= seat[13] ? 1 : 1 - q * 2;
        drawShade(ctx, what, light, land);
      } });
    }
    var depth = on ? front[6] + 0.01 + (at[1] - front[6]) * 1e-4 : at[1];
    list.push({ y: depth, draw: function () {
      if (spared('b' + m.id)) { return; }
      var ink = { img: cut.img, sx: (seat[9] % 4 * SIT_FRAMES + frame) * w, sy: cut.y, w: w, h: h, x: at[0] - BODY[2], y: at[1] - BODY[3], k: BODY[4] };
      ctx.globalAlpha = alpha;
      seen[m.id] = { x: at[0], y: at[1], k: 1, tall: on ? 104 - 14 * q : 104, depth: depth, ink: ink };
      ctx.drawImage(ink.img, ink.sx, ink.sy, w, h, ink.x, ink.y, BODY[0], BODY[1]);
      if (on) { drawNearSide(ctx, crowd.level, seat); }
      ctx.globalAlpha = 1;
    } });
  }

  /** 机や椅子のうち、その席の人より手前にある所を重ね直す。 */
  function drawNearSide(ctx, level, seat) {
    var over = best('seats-' + two(level));
    if (over) { lay(ctx, 'seat ' + seat[0] + ' ' + seat[1], over.img, seat[0] * over.k, seat[1] * over.k, seat[4] * over.k, seat[5] * over.k, seat[2], seat[3], seat[4], seat[5]); }
  }

  /** 椅子の横と前の間を歩く人。椅子の前へ回り込んだら、家具 → 人 → 人より手前の家具の順に重ねる。 */
  function stepAside(list, ctx, crowd, m, way, walked, front, light, land) {
    var back = m.sit.phase === 'up';
    var at = placeOn(way, walked);
    var p = Object.create(m);
    p.x = at.x;
    p.y = at.y;
    p.still = 0;
    p.step = m.step + (back ? way.marks[way.marks.length - 1] - walked : walked);
    p.dir = back ? facing(-at.hx, -at.hy) : facing(at.hx, at.hy);
    var y = project(p.x, p.y)[1];
    var end = way.path[way.path.length - 1];
    var between = Math.abs(end[0] - p.x) + Math.abs(end[1] - p.y) < 0.3;      // 机と椅子の間に入ったか
    if (between) { y = front[6] + 0.005; }
    list.push({ y: project(p.x, p.y)[1] - 30, draw: function () { if (!spared('b' + m.id)) { drawShade(ctx, shadeOf(p, light, crowd), light, land); } } });
    list.push({ y: y, draw: function () {
      if (spared('b' + m.id)) { return; }
      drawPose(ctx, bodySheet(m, light), BODY, p, light, y);
      if (between) { drawNearSide(ctx, crowd.level, m.seat.art); }
    } });
  }

  /** 人と影を、奥行きの順の並びへ足す。影は体より少し奥に敷き、隣の人の体の上へはかからないようにする。 */
  function addPeople(list, ctx, crowd, light, land) {
    var gate = crowd.road.gate;
    crowd.people.forEach(function (m) {
      // 外観では、席に着く人・立つ人も扉の向こうにいるので、drawDoor が描く
      if (m.sit && (crowd.inside || openAir(crowd.level))) { addSitter(list, ctx, crowd, m, light, land); return; }
      if (indoors(crowd, m)) { return; }      // 扉の向こうの人は drawDoor が描く
      var y = project(m.x, m.y)[1];
      var edge = null;                        // ゲートの膜より向こうにいる部分は見えない
      if (gate && m.y < -m.x && m.x < gate.x + 1) { edge = [project(gate.x, m.y)[0], W * 2]; }
      if (gate && m.y > -m.x && m.y > gate.y - 1) { edge = [-W, project(m.x, gate.y)[0]]; }
      function paint(sheet, box) {
        if (spared((box === SHADE ? 's' : 'b') + m.id)) { return; }
        var pose = function () {
          if (box === SHADE) { drawShade(ctx, shadeOf(m, light, crowd), light, land); } else { drawPose(ctx, sheet, box, m, light); }
        };
        if (!edge) { pose(); return; }
        ctx.save();
        ctx.beginPath();
        ctx.rect(edge[0], -H, edge[1] - edge[0], H * 3);
        ctx.clip();
        pose();
        ctx.restore();
        if (box === BODY && seen[m.id]) { seen[m.id].edge = edge; }
      }
      list.push({ y: y - 30, draw: function () { paint('shades-', SHADE); } });
      list.push({ y: y, draw: function () { paint(bodySheet(m, light), BODY); } });
    });
  }
  /** 買ったカップを持っている人は別のシート。まだ届いていなければ、手ぶらの絵で代える。 */
  function bodySheet(m, light) { return m.cup && strip('carry-' + light + '-' + m.kind, 0, 0) ? 'carry-' : 'people-'; }
  /** 外観の絵で、扉の奥にいるか。歩道の端のほうも x - y は小さいので、店の正面の道にいる人だけを見る。 */
  function indoors(crowd, m) { return !!crowd.road.door && m.stairs && m.x - m.y < DOORSTEP + 0.1; }

  /**
   * 店の扉。閉まっている間は店の絵のまま。開くときは、板を外した入口の絵（door-NN の上半分。奥に本物の店内が見える）を置き、
   * 出入りする人と、ガラスの透けた板（下半分）を重ねる。板だけが奥へ回り、ガラス越しの店内は動かない。
   * 屋根の先など扉の手前にある物は入口の絵から抜いてあるので、その上には何も描かれない。
   */
  var hall = null;       // 入口を組み立てる下書き
  function drawDoor(ctx, crowd, light, level, open) {
    var d = (ART.doors || {})[level];
    var img = d && open > 0 && pic('door-' + two(level));
    if (!img || spared('door')) { return; }
    var k = img.width / d[7];
    hall = hall || document.createElement('canvas').getContext('2d');
    var g = hall;
    g.canvas.width = img.width;       // 大きさを入れ直すと、前に描いたものは消える
    g.canvas.height = d[8] * k;
    g.drawImage(img, 0, 0, img.width, d[8] * k, 0, 0, img.width, d[8] * k);
    g.globalCompositeOperation = 'source-atop';      // このあとは、入口の中だけに描く
    g.setTransform(k, 0, 0, k, -d[5] * k, -d[6] * k);
    var shown = presence;
    presence *= clamp(open * 2.5, 0, 1);      // 閉まる間際はガラスの奥へ紛れさせ、閉まったとたんに消えて見えないようにする
    crowd.people.forEach(function (m) {
      if (!indoors(crowd, m)) { return; }
      drawPose(g, bodySheet(m, light), BODY, m, light, 0);
      if (seen[m.id]) { seen[m.id].edge = [d[0], d[2] - d[0]]; }      // 見えるのは扉の枠の中だけ
    });
    presence = shown;
    var turn = ease(open) * 1.42;       // 開ききっても板の厚みが少し見える角度
    var leaf = (d[2] - d[0]) / d[4];
    for (var i = 0; i < d[4]; i++) {
      var way = i ? -1 : 1;
      g.save();
      // 蝶番の側を軸に、横は縮み、奥へ行くほど上へずれる
      g.transform(Math.cos(turn), -way * Math.sin(turn) * 0.5, 0, 1, i ? d[2] : d[0], d[6]);
      g.globalAlpha = 1;
      if (g.filter !== undefined) { g.filter = 'brightness(' + (1 - 0.3 * open) + ')'; }      // 開くほど、板は日陰になる
      g.drawImage(img, ((i ? d[2] - leaf : d[0]) - d[5]) * k, d[8] * k, leaf * k, d[8] * k, i ? -leaf : 0, 0, leaf, d[8]);
      g.restore();
    }
    ctx.drawImage(g.canvas, d[5], d[6], d[7], d[8]);
  }

  /** 転送ゲート。near は店内の絵で街を大きくする倍率（entry）。人が通ると膜が明るくなる。 */
  var GATE_BOX = [220, 250, 110, 194];
  function gatesOf(crowd) {
    var gate = crowd.road.gate;
    return !gate ? [] : [[gate.x, -gate.r], [gate.r, gate.y]].map(function (p) {
      return { p: p, at: project(p[0], p[1]), k: crowd.inside ? entry(crowd.level)[0] : 1 };
    });
  }
  function addGates(list, ctx, crowd, clock) {
    gatesOf(crowd).forEach(function (g, i) {
      var p = g.p;
      var at = g.at;
      var k = g.k;
      list.push({ y: at[1] - 24 * k, draw: function () {
        var img = pic('gate-space');
        if (!img || spared('gate' + i)) { return; }
        ctx.drawImage(img, i * GATE_BOX[0], 0, GATE_BOX[0], GATE_BOX[1], at[0] - GATE_BOX[2] * k, at[1] - GATE_BOX[3] * k, GATE_BOX[0] * k, GATE_BOX[1] * k);
        var close = crowd.people.reduce(function (n, m) { return Math.max(n, 1 - Math.abs(m.x - p[0]) - Math.abs(m.y - p[1]) * 0.5); }, 0);
        var glow = 90 * k;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.16 + 0.06 * Math.sin(clock * 1.8 + i * 2) + 0.4 * close;
        ctx.drawImage(dot('110,215,255'), at[0] - glow, at[1] - 80 * k - glow, glow * 2, glow * 2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      } });
    });
  }

  /** 車の足元。宇宙では、ふわふわ浮いている。 */
  function carAt(m, light, clock) {
    var at = project(m.x, m.y, 0);
    if (light === 'space') { at[1] += Math.sin(clock * 1.6 + m.wave) * 7 - 44; }
    return at;
  }
  function drawCar(ctx, m, light, clock) {
    if (spared('car' + m.no)) { return; }
    var at = carAt(m, light, clock);
    var a = light === 'space' ? clamp(Math.min(m.dist, 38 - m.dist) / 2, 0, 1) : 1;
    a = Math.min(a, clearView([at[0], at[1] - 40], 100));
    m.spot = at.slice();      // 押された所を見分けるため。m.at は道をどこまで進んだか（mover）なので、使わない
    at[1] -= hop(m) * 0.8;
    sprite(ctx, 'cars-' + light, m.dir, m.kind, 320, 250, 130, 165, at, a);
    var img = pic('cars-' + light);
    m.ink = img && { img: img, sx: m.dir * 320, sy: m.kind * 250, w: 320, h: 250, x: at[0] - 130, y: at[1] - 165, k: 1 };      // 押された所を見分けるため
  }

  /** 車の影。人や物の下に敷くので、車体より先に描く。near は、店内の絵で街を大きくする倍率とずれ（entry）。 */
  var CARSHADE = [480, 260, 130, 185, 0.5];
  function drawCarShade(ctx, m, light, land, near, tone) {
    if (spared('under' + m.no)) { return; }
    var on = project(m.x, m.y, 0);
    var at = [on[0] * near[0] + near[1], on[1] * near[0] + near[2]];
    var sheet = 'carshades-' + light;
    var fine = CARSHADE[4];
    var what = { id: 'under' + m.no, sheet: sheet, box: CARSHADE, cell: [m.dir * CARSHADE[0] * fine, m.kind * CARSHADE[1] * fine], at: at, foot: -0.14 * near[0],     // 車道は歩道より低い
      tone: tone, scale: near[0], near: 105 * near[0], step: 2, band: 0.03, reach: 1.2 * near[0], alpha: clearView([on[0], on[1] - 40], 100) };
    drawShade(ctx, what, light, land);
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
    if (p.life < 0) { return; }
    var t = p.life / p.max;
    var far = p.tiny ? 1 : 1 - closeness(stage);      // 棚へ寄っている間は、手前の湯気や花びらを消す
    if (far <= 0) { return; }
    var a = p.alpha * Math.min(1, p.life * 3) * (1 - t) * far;
    ctx.globalAlpha = clamp(a, 0, 1);
    if (p.kind === 'puff') {
      ctx.drawImage(dot('255,252,246'), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    } else if (p.kind === 'petal') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin + p.life * 1.4);
      ctx.scale(1, 0.45 + 0.4 * Math.abs(Math.sin(p.life * 2.2)));
      ctx.fillStyle = p.color || '#f9b8cb';
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 1.55);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'drop') {
      ctx.globalAlpha = Math.min(1, (1 - t) * 3) * far;
      ctx.lineCap = 'round';
      [['rgba(74,150,205,.75)', p.size * 1.6], ['rgba(232,247,255,.95)', p.size * 0.8]].forEach(function (c) {      // 明るい地面の上でも水に見えるよう、縁を濃くする
        ctx.strokeStyle = c[0];
        ctx.lineWidth = c[1];
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.022, p.y - p.vy * 0.022);
        ctx.stroke();
      });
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
      ctx.globalAlpha = p.alpha * Math.sin(Math.PI * t) * far;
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

  function drawProp(ctx, s, name, light, fix) {
    var box = placed(name, light, s.view.level);
    var veil = box ? 1 - closeness(s) * beforeShelf(s, box) : 0;      // 棚へ寄っている間は、棚の前の物を消す
    if (veil <= 0) { return; }
    var img = pic(FINE + box.sheet + '-' + name);
    if (img) { box.sx = box.sy = 0; }
    var k = img ? 2 : 1;
    img = img || pic(box.sheet);
    if (!img) { return; }
    var x = box.x;
    var y = box.y;
    var age = s.born[name] == null ? 9 : s.clock - s.born[name];
    if (age < 0) { return; }
    if (fix) {
      layShade(ctx, fix.bent, clamp(age / 0.7, 0, 1) * veil, fix.bent.width, fix.bent.height, fix.left, fix.top, fix.bent.width, fix.bent.height, 'bent ' + name);
      img = trimmed(fix, img, box, k);
      box.sx = box.sy = 0;
    }
    ctx.globalAlpha = veil;
    if (jolting(s, name)) {      // 左右に分かれた飾りは、押された側だけを揺らす
      partsOf(s, name).forEach(function (p) {
        ctx.save();
        if (jolting(s, p.key)) { jolt(ctx, s, p, box); }
        ctx.drawImage(img, box.sx + p.from * k, box.sy, (p.to - p.from) * k, box.h * k, x + p.from, y, p.to - p.from, box.h);
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      return;
    }
    if (age < 0.7) {   // 新しく買った物は弾んで現れる
      ctx.save();
      popIn(ctx, age / 0.7, x + box.w * 0.35, y + box.h);
      ctx.drawImage(img, box.sx, box.sy, box.w * k, box.h * k, x, y, box.w, box.h);
      ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }
    lay(ctx, name, img, box.sx, box.sy, box.w * k, box.h * k, x, y, box.w, box.h);
    ctx.globalAlpha = 1;
  }
  /** 足元 (x, y) を軸に、弾みながら現れる。t は 0〜1。 */
  function popIn(ctx, t, x, y) {
    var swell = 1 + Math.pow(2, -9 * t) * Math.sin((t * 9 - 0.75) * 2.1) * 0.8;
    ctx.globalAlpha *= Math.min(1, t * 5);
    ctx.translate(x, y);
    ctx.scale(swell, swell);
    ctx.translate(-x, -y);
  }

  // ---------------------------------------------------------------- 棚

  var CLOSE = 5;           // shelf-NN と goods-光 の細かさ。舞台の1に、この画素数（render.py の CLOSE）
  var EDGE = [60, 40];     // 寄り絵の、棚の左右と上下に付いている余白（render.py の shelf_box）

  /** 棚の寄り絵が、いまどれだけ見えているか（0〜1）。寄り終わる少し前に、普通の絵から入れ替わる。 */
  function closeness(s) { return s ? ease((s.near.at - 0.3) / 0.5) : 0; }
  /** その物の絵が、棚の寄り絵の範囲に掛かっているか。 */
  function beforeShelf(s, box) {
    var b = (ART.shelves || {})[s.view.level];
    return b && box.x < b[3] + b[5] && box.x + box.w > b[3] && box.y < b[4] + b[6] && box.y + box.h > b[4] ? 1 : 0;
  }

  /* 品の絵は、寄っても粗くないように5倍で描いてある。店全体を見るときにそのまま縮めるとちらつくので、
     半分ずつ縮めた組を1度だけ作り、映す大きさに近いものを使う。 */
  var smaller = {};
  function goodsSheet(light, fine) {
    var name = 'goods-' + light;
    var img = pic(name);
    if (!img) { return null; }
    if (!smaller[name]) {
      smaller[name] = [{ img: img, k: CLOSE }];
      for (var i = 1; i < 3; i++) {
        var from = smaller[name][i - 1];
        var c = document.createElement('canvas');
        c.width = Math.ceil(from.img.width / 2);
        c.height = Math.ceil(from.img.height / 2);
        c.getContext('2d').drawImage(from.img, 0, 0, from.img.width / 2, from.img.height / 2);
        smaller[name].push({ img: c, k: from.k / 2 });
      }
    }
    var fit = smaller[name].filter(function (o) { return o.k >= fine; });
    return fit[fit.length - 1] || smaller[name][0];
  }
  /** 棚の品を、自分の升に並べる。 */
  function drawGoods(ctx, s, light, alpha) {
    var sheet = s.goods.length && goodsSheet(light, s.density / s.lens.w);
    if (!sheet) { return; }
    var k = sheet.k;
    s.goods.forEach(function (name) {
      var g = shelved(name, light, s.view.level);
      var age = s.born[name] == null ? 9 : s.clock - s.born[name];
      if (!g || age < 0) { return; }
      ctx.save();
      ctx.globalAlpha = alpha;
      if (age < 0.7) { popIn(ctx, age / 0.7, g.x + g.w * 0.45, g.y + g.h * 0.9); }
      if (jolting(s, name)) { sway(ctx, s, name, g.x + g.w * 0.42, g.y + g.h * 0.88, 3, 0.13); }
      lay(ctx, 'good ' + name, sheet.img, g.sx * k / CLOSE, g.sy * k / CLOSE, g.w * k, g.h * k, g.x, g.y, g.w, g.h);
      ctx.restore();
    });
  }
  /** 棚へ寄ったときの細かい絵。まわりの店へなじむよう、四方の縁を透けさせておく。 */
  var closeUp = { level: 0, img: null };
  function closeArt(level) {
    if (closeUp.level === level) { return closeUp.img; }
    var img = pic('shelf-' + two(level));
    if (!img) { return null; }
    var c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    var g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    [[0, 0, 1, 0], [c.width, 0, -1, 0], [0, 0, 0, 1], [0, c.height, 0, -1]].forEach(function (e) {
      var band = (e[2] ? EDGE[0] : EDGE[1]) * CLOSE * 0.8;
      var fill = g.createLinearGradient(e[0], e[1], e[0] + e[2] * band, e[1] + e[3] * band);
      fill.addColorStop(0, 'rgba(0,0,0,1)');
      fill.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fill;
      g.fillRect(0, 0, c.width, c.height);
    });
    closeUp = { level: level, img: c };
    return c;
  }
  function drawClose(ctx, s, light) {
    var a = closeness(s);
    var b = (ART.shelves || {})[s.view.level];
    var img = a > 0 && b && closeArt(s.view.level);
    if (!img) { return; }
    ctx.globalAlpha = a;
    lay(ctx, 'close', img, 0, 0, img.width, img.height, b[3], b[4], b[5], b[6]);
    ctx.globalAlpha = 1;
    drawGoods(ctx, s, light, a);
  }

  /** 棚を見せる（やめる）。棚へ寄っている間は、見る人の手では視点を動かさない。room は、画面のうち空いている範囲を返す関数。 */
  function shelf(on, room) {
    var s = stage;
    if (!s || !s.view) { return false; }
    on = !!on && !!(ART.shelves || {})[s.view.level];
    s.room = room || s.room;
    if (on === s.shelf) { return on; }
    s.shelf = on;
    hushAll(s);
    s.node.classList.remove('on-thing');
    s.node.classList.toggle('closer', !on && s.aim.w < 1);
    if (on) { load('shelf-' + two(s.view.level), wake); }
    if (reducedMotion()) { s.near = { at: on ? 1 : 0, v: 0 }; }
    wake();
    return on;
  }
  var NEARING = 6;         // 棚へ寄る速さ
  function shelfGoal(s) { return s.shelf && (s.mix > 0.5 || openAir(s.view.level)) ? 1 : 0; }      // 外を見ていたら、店内が見えてから寄る
  function nearShelf(s, dt) {
    var n = s.near;
    var goal = shelfGoal(s);
    n.v += (NEARING * NEARING * (goal - n.at) - 2 * NEARING * n.v) * dt;
    n.at = clamp(n.at + n.v * dt, 0, 1);
    if (Math.abs(goal - n.at) < 0.001 && Math.abs(n.v) < 0.02) { s.near = { at: goal, v: 0 }; }
  }
  /** 棚がちょうど収まる範囲。器の形（パネルを開いた残り）に合わせて決める。 */
  function shelfLens(s) {
    var b = ART.shelves[s.view.level];
    var a = approachOf(s, !openAir(s.view.level));
    var box = s.canvas.getBoundingClientRect();
    var k = Math.max(box.width / W, box.height / H) || 1;
    var free = (s.room && s.room()) || box;
    var w = (b[5] - EDGE[0] * 2) * a.k;
    var h = (b[6] - EDGE[1] * 2) * a.k;
    var wide = clamp(k / Math.min(free.width * 0.92 / w, free.height * 0.94 / h), 1 / 9, 1);
    var at = [free.left + free.width / 2, free.top + free.height / 2];
    return {
      w: wide,
      x: clamp(a.x + (b[3] + b[5] / 2 - a.x) * a.k - (at[0] - box.left - (box.width - W * k) * 0.5) / k * wide, 0, W - W * wide),
      y: clamp(a.y + (b[4] + b[6] / 2 - a.y) * a.k - (at[1] - box.top - (box.height - H * k) * 0.46) / k * wide, 0, H - H * wide)
    };
  }
  /** いま実際に映す範囲。見る人が寄せた姿から棚までを、同じ割合で大きくなるようにつなぐ。 */
  function eye(s) {
    if (s.near.at <= 0) { return s.held; }
    var from = s.held;
    var to = shelfLens(s);
    var w = from.w * Math.pow(to.w / from.w, s.near.at);
    var f = Math.abs(from.w - to.w) < 0.001 ? s.near.at : (from.w - w) / (from.w - to.w);
    return { w: w, x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f };
  }

  /** 絵の上の点にある、棚の品。いちばん近いものを選ぶ。 */
  function goodAt(s, at, slack) {
    var found = null;
    var best = 1;
    s.goods.forEach(function (name) {
      var g = shelved(name, lightOf(s.view.level), s.view.level);
      if (!g) { return; }
      var d = Math.max(Math.abs(at.x - g.x - g.w * 0.42) / (g.w / 2 + slack), Math.abs(at.y - g.y - g.h / 2) / (g.h / 2 + slack));
      if (d < best) { best = d; found = name; }
    });
    return found;
  }
  /** 店の中の棚。押すとアイテムの画面を開けるよう、切り抜いてある家具の絵で当たりを見る。 */
  function onShelf(s, at) {
    var b = (ART.shelves || {})[s.view.level];
    var img = b && pic('front-' + two(s.view.level));
    return !!img && furniture(s.view.level).some(function (f) {
      return f[6] === b[2] && f[2] < b[0] && f[2] + f[4] > b[0]
        && inked({ img: img, sx: f[0], sy: f[1], w: f[4], h: f[5], x: f[2], y: f[3], k: 1 }, at.x, at.y, GRACE);
    });
  }

  /* 店が落ち着いている間（calm）に使う、動かない絵の控え。画面の画素にぴったりの大きさで1度だけ描いておき、あとはそのまま写す。
     大きな絵を毎回縮めずに済むうえ、絵の一部だけを描き直しても、画素が1つも変わらない（縮めながら描くと、切り抜き方で色がわずかに変わる）。 */
  var stills = null;      // { stamp, kept: 絵の名前 → { from: 元の絵, img, x, y }, shades: 曲げた影の下書き（drawBentShade） }。視点が動いている間は null
  /** 動かない絵を描く。name は、同じ姿の間で重ならない名前。あとは drawImage と同じ。 */
  function lay(ctx, name, img, sx, sy, sw, sh, x, y, w, h) {
    if (!stills) { ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h); return; }
    var kept = stills.kept[name];
    if (!kept || kept.from !== img) {
      var at = ctx.getTransform();
      var left = Math.max(0, Math.floor(x * at.a + at.e) - 1);
      var top = Math.max(0, Math.floor(y * at.d + at.f) - 1);
      var wide = Math.min(ctx.canvas.width, Math.ceil((x + w) * at.a + at.e) + 1) - left;
      var high = Math.min(ctx.canvas.height, Math.ceil((y + h) * at.d + at.f) + 1) - top;
      kept = stills.kept[name] = { from: img, img: null, x: left, y: top };
      if (wide > 0 && high > 0) {
        var g = document.createElement('canvas').getContext('2d');
        g.canvas.width = wide;
        g.canvas.height = high;
        g.setTransform(at.a, 0, 0, at.d, at.e - left, at.f - top);
        g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
        kept.img = g.canvas;
      }
    }
    if (!kept.img) { return; }      // 画面の外
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(kept.img, kept.x, kept.y);
    ctx.restore();
  }

  /** 外か店内のどちらか一方を、奥から手前へ描く。 */
  function drawSide(ctx, s, inside, trim) {
    var light = lightOf(s.view.level);
    var open = openAir(s.view.level);
    inside = inside && !open;
    var shop = best(backdrop(s.view.level, inside));
    if (!shop) { return false; }
    var old = s.fade < 1 && s.oldLevel && pic(backdrop(s.oldLevel, inside));
    ctx.globalAlpha = 1;
    if (old) {
      ctx.drawImage(old, 0, 0, W, H);
      ctx.globalAlpha = s.fade;
    }
    lay(ctx, 'shop', shop.img, 0, 0, shop.img.width, shop.img.height, 0, 0, W, H);
    ctx.globalAlpha = 1;
    if (s.fade >= 1) { drawTouched(ctx, s, inside, shop); }
    if (trim) { trim(); }     // 背景だけを整える。人や物はこのあと、薄くせずに描く

    var crowd = inside ? s.crowd : fromStreet(s.crowd);
    presence = (reducedMotion() ? 1 : s.cast) * (inside || open ? 1 - closeness(s) : 1);
    seen = sightings[inside ? 1 : 0] = patch ? sightings[inside ? 1 : 0] : {};      // 描き直さない人は、前に描いた所のまま
    if (!inside && !open) { stature = statureAt(s); }
    // 奥から手前へ。人も小物の間を通る
    var depth = function (n) { return (placed(n, light, s.view.level) || { depth: 0 }).depth; };
    var names = open || inside === s.view.inside ? s.props
      : propsFor({ level: s.view.level, inside: inside, interior: s.view.interior, tiers: s.view.tiers, decor: s.view.decor, decorInside: s.view.decorInside });
    var land = groundOf(s, inside, names, light);
    if (!inside) { drawDoor(ctx, crowd, light, s.view.level, Math.max(crowd.door, knocked(s))); }
    var near = entry(s.view.level);
    var tone = toneOf(s.view.level, inside ? 'street' : 'outside');
    if (light !== 'space') { s.cars.forEach(function (m) { drawCarShade(ctx, m, light, land, inside ? near : [1, 0, 0], tone); }); }
    var list = names.map(function (n) {
      return { y: depth(n), draw: function () { drawProp(ctx, s, n, light, land && land.props[n]); } };
    });
    addPeople(list, ctx, crowd, light, land);
    addGates(list, ctx, crowd, s.clock);
    var tables = (inside || open) && best('front-' + two(s.view.level));
    if (tables) {
      furniture(s.view.level).forEach(function (f, i) {
        list.push({ y: f[6], draw: function () {
          ctx.globalAlpha = s.fade;
          lay(ctx, 'front ' + i, tables.img, f[0] * tables.k, f[1] * tables.k, f[4] * tables.k, f[5] * tables.k, f[2], f[3], f[4], f[5]);
          ctx.globalAlpha = 1;
        } });
      });
    }
    var stand = (inside || open) && (ART.shelves || {})[s.view.level];
    if (stand) { list.push({ y: stand[2] + 0.5, draw: function () { drawGoods(ctx, s, light, s.fade); } }); }
    list.sort(function (a, b) { return a.y - b.y; });
    list.forEach(function (o) { o.draw(); });

    // 店内から見える外の車は、街と同じだけ大きくして、外観で見ていた所にそのまま続ける。
    // 人は店内の人と並んで見えるので大きくしない
    ctx.save();
    if (inside) { ctx.transform(near[0], 0, 0, near[0], near[1], near[2]); }
    var byDepth = function (a, b) { return (a.x - a.y) - (b.x - b.y); };
    s.cars.sort(byDepth).forEach(function (m) { drawCar(ctx, m, light, s.clock); });
    ctx.restore();
    if (stand) { drawClose(ctx, s, light); }
    return true;
  }

  /** 近づき具合に合わせて、外か店内の絵の座標を画面へ移す。 */
  function approach(ctx, s, inside) {
    var a = approachOf(s, inside);
    ctx.transform(a.k, 0, 0, a.k, a.x * (1 - a.k), a.y * (1 - a.k));
  }
  /** 外から店内まで近づくと、街が何倍に見えるか。 */
  function nearness(level) { return entry(level)[0] > 1 ? entry(level)[0] : NEAR.k; }
  /** 近づいた倍率 k と、そのとき動かない1点。 */
  function approachOf(s, inside) {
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
    return { k: k, x: x, y: y };
  }

  function draw() {
    var s = stage;
    if (!s || !s.view) { return; }
    var ctx = s.ctx;
    if (s.density !== s.want) {
      s.density = s.want;
      s.canvas.width = W * s.density;
      s.canvas.height = H * s.density;
      s.layer = null;
    }
    s.lens = eye(s);
    var now = calm(s) ? { stamp: stampOf(s), spots: movers(s) } : null;
    var parts = now && s.drawn && s.drawn.stamp === now.stamp ? changes(s, s.drawn.spots, now.spots) : null;
    stills = !now ? null : stills && stills.stamp === now.stamp ? stills : { stamp: now.stamp, kept: {}, shades: {} };
    s.partial = parts ? parts.length : -1;
    if (parts) {
      forget(s, now.spots);
      parts.forEach(function (box) {
        patch = { box: box, spots: now.spots };
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.save();
        ctx.beginPath();
        ctx.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
        ctx.clip();
        paint(ctx, s);
        ctx.restore();
      });
      patch = null;
    } else if (!paint(ctx, s)) { now = null; }
    var land = grounds[s.mix > 0 && !openAir(s.view.level)];
    s.drawn = land && land.todo.length ? null : now;      // 影の準備が進んでいる間は、品の影が変わっていく
    placeSays(s);
  }

  /** いまの姿を、奥から手前へ描く。まだ描けないときは false。 */
  function paint(ctx, s) {
    var light = lightOf(s.view.level);
    ctx.setTransform(s.density, 0, 0, s.density, 0, 0);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.scale(1 / s.lens.w, 1 / s.lens.w);
    ctx.translate(-s.lens.x, -s.lens.y);
    zoomIn(ctx, s);
    if (openAir(s.view.level)) { approach(ctx, s); }     // 屋台は1枚の絵に近づくだけ。着いたあとも近いまま
    // 出入りの途中は、外と店内を同じカメラで描いて重ねる。屋根と手前の壁が溶けるように見える
    var both = (s.walk || s.free) && !openAir(s.view.level);
    if (!(both ? drawBoth(ctx, s) : drawSide(ctx, s, s.mix > 0))) { ctx.restore(); return false; }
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
    return true;
  }

  // ------------------------------------------------------------ 動いた所だけを描き直す

  /* 1コマごとに変わるのは、歩く人・車・湯気などのまわりだけで、画面のほとんどは前のコマと同じになる。
     そこで、店が落ち着いている間（calm）は、動いた物の前の場所といまの場所だけを切り抜いて、その中を奥から手前へ描き直す。
     切り抜きの中では全部を同じ手順で重ねるので、できる絵は全体を描いたときと変わらない（tools/check_cafe_ui.js が比べている）。
     動く物を足したら、movers にも足す。忘れると、動いた跡が画面に残る。 */
  var patch = null;       // いま描き直している所。{ box: canvas の画素で [左, 上, 右, 下], spots: 動く物のある所 }。全体を描くときは null
  /** 描き直している所に掛からないので、描かなくてよいか。画面の外の物は、居場所の控え（seen）のために描いたことにする。 */
  function spared(id) {
    var spot = patch && patch.spots[id];
    return !!spot && !!spot.box && !(spot.box[0] < patch.box[2] && spot.box[2] > patch.box[0] && spot.box[1] < patch.box[3] && spot.box[3] > patch.box[1]);
  }
  /** 視点も品も止まっていて、動くのが movers の物だけか。 */
  function calm(s) {
    var waiting = s.walk && s.walk.t < s.walk.hold && !s.mix && !s.cam.at;      // 店の前で、歩き出すのを待っている
    if (reducedMotion() || s.zoom || s.walk && !waiting || s.free || s.near.at !== shelfGoal(s)
      || s.held.w !== s.aim.w || s.held.x !== s.aim.x || s.held.y !== s.aim.y
      || s.fade < 1 || s.births.length || s.mix % 1) { return false; }
    return Object.keys(s.born).every(function (name) { return s.clock - s.born[name] >= 0.7; })
      && Object.keys(s.jolts).every(function (key) {      // 描き込まれた物（名前に # が付く）は、品より長く動く。扉は movers が見る
        return /#door$/.test(key) || s.clock - s.jolts[key] >= (key.indexOf('#') < 0 ? JOLT : 2.2);
      });
  }
  /** これが変わったら、動いた所だけでは足りない。 */
  function stampOf(s) {
    return [s.sig, arrivals, s.density, s.heavy, s.lens.w, s.lens.x, s.lens.y, s.cam.at, s.mix, s.near.at].join();
  }

  /** 動く物ごとに、いまの姿（key。前と同じなら描き直さなくてよい）と、絵と影の収まる範囲（canvas の画素）。 */
  function movers(s) {
    var level = s.view.level;
    var light = lightOf(level);
    var open = openAir(level);
    var inside = s.mix > 0 && !open;
    var crowd = inside || open ? s.crowd : fromStreet(s.crowd);
    var veil = s.cast * (inside || open ? 1 - closeness(s) : 1);
    var near = inside ? entry(level) : [1, 0, 0];
    var a = open ? approachOf(s, false) : { k: 1, x: 0, y: 0 };
    var out = {};
    if (!inside && !open) { stature = statureAt(s); }

    function put(id, key, x, y, w, h, k) {
      var l = Math.max(0, Math.floor(x * k) - 2);
      var t = Math.max(0, Math.floor(y * k) - 2);
      var r = Math.min(s.canvas.width, Math.ceil((x + w) * k) + 2);
      var b = Math.min(s.canvas.height, Math.ceil((y + h) * k) + 2);
      out[id] = { key: key, box: l < r && t < b ? [l, t, r, b] : null };
    }
    /** 絵の座標の範囲 [左, 上, 右, 下] を足す。 */
    function add(id, key, b) {
      var x = a.x + (b[0] - a.x) * a.k - s.lens.x;
      var y = a.y + (b[1] - a.y) * a.k - s.lens.y;
      put(id, key, x, y, (b[2] - b[0]) * a.k, (b[3] - b[1]) * a.k, s.density / s.lens.w);
    }
    function around(at, box, k) { return [at[0] - box[2] * k, at[1] - box[3] * k, at[0] + (box[0] - box[2]) * k, at[1] + (box[1] - box[3]) * k]; }
    /** 影は、高い物の上では上へずれる（drawBentShade）。 */
    function shadow(at, box, k) {
      var b = around(at, box, k);
      var to = castOf(light);
      return [b[0] - Math.max(0, to.vx) * 0.1 - 2, b[1] - Math.max(0, to.vy) * RISE - 2, b[2] + 2, b[3] + 2];
    }
    function join(p, q) { return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; }

    crowd.people.forEach(function (m) {
      var key = [m.x, m.y, poseCell(m, BODY), !!m.cup, m.fade, veil].join();
      if (m.sit && (inside || open)) {      // 席の客は、手前に重ね直す机や椅子（drawNearSide）も一緒に
        var q = m.seat.art;
        var all = [q[2], q[3], q[2] + q[4], q[3] + q[5]];
        footwork(m).concat([[m.x, m.y], [q[7], q[8]]]).forEach(function (p) {
          [0, 0.2 + q[12]].forEach(function (z) {
            var at = project(p[0], p[1], z);
            all = join(join(all, around(at, BODY, 1)), shadow(at, SHADE, 1));
          });
        });
        add('b' + m.id, resting(m) ? 'on' + key : s.clock, all);
        return;
      }
      if (indoors(crowd, m)) { return; }      // 扉の奥の人は、扉と一緒に描く
      var at = project(m.x, m.y, heightAt(m));
      var k = m.small ? stature : 1;
      add('b' + m.id, key, around(at, BODY, k));
      add('s' + m.id, key, shadow(at, SHADE, k));
    });
    s.cars.forEach(function (m) {
      var key = [m.dist, hop(m), light === 'space' && s.clock].join();
      var on = project(m.x, m.y, 0);
      var at = carAt(m, light, s.clock);
      at[1] -= hop(m) * 0.8;
      var b = around(at, [320, 250, 130, 165], 1);
      add('car' + m.no, key, [b[0] * near[0] + near[1], b[1] * near[0] + near[2], b[2] * near[0] + near[1], b[3] * near[0] + near[2]]);
      if (light !== 'space') { add('under' + m.no, key, shadow([on[0] * near[0] + near[1], on[1] * near[0] + near[2]], CARSHADE, near[0])); }
    });
    gatesOf(crowd).forEach(function (g, i) {
      var b = around(g.at, GATE_BOX, g.k);
      var glow = 90 * g.k;
      add('gate' + i, s.clock, join(b, [g.at[0] - glow, g.at[1] - 80 * g.k - glow, g.at[0] + glow, g.at[1] - 80 * g.k + glow]));
    });
    var d = !inside && (ART.doors || {})[level];
    if (d && Math.max(crowd.door, knocked(s)) > 0) { add('door', s.clock, [d[5], d[6], d[5] + d[7], d[6] + d[8]]); }
    s.fx.forEach(function (p, i) {
      if (p.life < 0) { return; }
      var r = p.size * 3;
      add('fx' + i, s.clock, p.kind === 'meteor' ? [p.x - 4, p.y - 84, p.x + 194, p.y + 4]
        : p.kind === 'drop' ? join([p.x - r, p.y - r, p.x + r, p.y + r], [p.x - p.vx * 0.022 - r, p.y - p.vy * 0.022 - r, p.x - p.vx * 0.022 + r, p.y - p.vy * 0.022 + r])
          : [p.x - r, p.y - r, p.x + r, p.y + r]);
    });
    s.coins.forEach(function (c, i) {       // コインは、視点に関わらず画面の同じ大きさで出る
      var wide = c.text ? c.text.length * 26 + 40 : c.size / 2;
      put('coin' + i, s.clock, c.x - wide, c.y - 220, wide * 2, 260, s.density);
    });
    return out;
  }

  /** 前のコマから変わった範囲。近い物どうしはまとめる。広すぎて、全体を描くほうが早ければ null。 */
  function changes(s, before, now) {
    var out = [];
    function size(b) { return (b[2] - b[0]) * (b[3] - b[1]); }
    function both(p, q) { return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; }
    function take(b) {
      for (var i = 0; i < out.length; i++) {
        var all = both(out[i], b);
        if (size(all) < (size(out[i]) + size(b)) * 1.15) {
          b = all;
          out.splice(i, 1);
          i = -1;
        }
      }
      out.push(b);
    }
    function moved(from, to) {
      Object.keys(from).forEach(function (id) {
        if (from[id].box && !(to[id] && to[id].key === from[id].key)) { take(from[id].box); }
      });
    }
    moved(before, now);
    moved(now, before);
    while (out.length > 6) {       // 分けすぎると、そのたびに重ね直す手間のほうが大きくなる
      var best = null;
      for (var i = 0; i < out.length; i++) {
        for (var j = i + 1; j < out.length; j++) {
          var extra = size(both(out[i], out[j])) - size(out[i]) - size(out[j]);
          if (!best || extra < best.extra) { best = { extra: extra, i: i, j: j }; }
        }
      }
      var pair = [out[best.i], out.splice(best.j, 1)[0]];
      out.splice(best.i, 1);
      take(both(pair[0], pair[1]));
    }
    return out.reduce(function (sum, b) { return sum + size(b); }, 0) < s.canvas.width * s.canvas.height * 0.7 ? out : null;
  }
  /** もう見えていない人の居場所を、控えから消す。扉の奥の人は、扉を描くときに控え直す。 */
  function forget(s, spots) {
    var here = sightings[s.mix > 0 && !openAir(s.view.level) ? 1 : 0];
    Object.keys(here).forEach(function (id) { if (!spots['b' + id]) { delete here[id]; } });
    Object.keys(stills.shades).forEach(function (id) { if (!spots[id] && !spots['b' + id.slice(1)]) { delete stills.shades[id]; } });
  }

  /** 画面の x0..x1 に描いた絵の左右と、下端 y1 を、内側へ幅 band だけ透けさせる。 */
  function feather(ctx, x0, x1, y1, band) {
    ctx.globalCompositeOperation = 'destination-out';
    [[x0, 0, 1, 0], [x1, 0, -1, 0], [0, y1, 0, -1]].forEach(function (e) {
      var g = ctx.createLinearGradient(e[0], e[1], e[0] + e[2] * band, e[1] + e[3] * band);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    });
    ctx.globalCompositeOperation = 'source-over';
  }

  /** 近づきながら、外の絵の上に店内を mix の濃さで重ねる。まだ何も描けないときは false。 */
  function drawBoth(ctx, s) {
    var ready = !!pic(backdrop(s.view.level, true));
    var a = approachOf(s, true);
    var left = a.x * (1 - a.k);      // 店内の絵の左端と下端、なじませる縁の幅
    var foot = a.y * (1 - a.k) + H * a.k;
    var band = 130 * Math.min(1, (1 - s.cam.at) * 6) + 1;
    ctx.save();
    if (ready && s.mix >= 1 && a.k < 1) {      // 屋根が溶けきったら、外の絵が見えるのは店内の絵の縁だけ
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(left + band + 2, -2, W * a.k - band * 2 - 4, foot - band);
      ctx.clip('evenodd');
    }
    approach(ctx, s, false);
    var drawn = drawSide(ctx, s, false);
    ctx.restore();
    if (s.mix <= 0 || !ready) { return drawn; }
    if (!s.layer) {
      s.layer = document.createElement('canvas');
      s.layer.width = s.canvas.width;
      s.layer.height = s.canvas.height;
    }
    var over = s.layer.getContext('2d');
    over.setTransform(s.density, 0, 0, s.density, 0, 0);
    over.clearRect(0, 0, W, H);
    over.save();
    approach(over, s, true);
    drawSide(over, s, true, a.k < 1 && function () {
      // 上の余りに外の絵を見せると、外したはずの屋根や塔が浮いて残る。店内の絵を上下に折り返して埋める
      over.save();
      over.scale(1, -1);
      over.drawImage(best(backdrop(s.view.level, true)).img, 0, -1, W, H);
      over.restore();
      // 着く前の店内の絵は画面より少し小さい。四角い縁が見えないよう、左右と下を外の絵へなじませる
      over.save();
      over.setTransform(s.density, 0, 0, s.density, 0, 0);
      feather(over, left, left + W * a.k, foot, band);
      over.restore();
    });
    over.restore();
    ctx.globalAlpha = ease(s.mix);
    ctx.drawImage(s.layer, 0, 0, W, H);
    ctx.globalAlpha = 1;
    return true;
  }

  // ------------------------------------------------------------ 外と店内の行き来

  /* 近づく速さ（大きいほど速い）と、屋根が溶ける（閉じる）秒数。
     カフェに入ったときはゆっくり歩いて入る。ボタンで切り替えたときは、待たせないよう足早に。 */
  var STROLL = { pace: 2, fade: 1.4 };
  var BRISK = { pace: 5, fade: 0.5 };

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
    if (s.mix === 0 && s.view.inside) { warmRoom(s); }
    if (w.t < w.hold) { return; }
    var to = s.view.inside ? 1 : 0;
    if (to || s.mix < 0.5) {     // 揺り戻しの出ないばね。出だしも止まり際も滑らかになる
      s.cam.v += (w.gait.pace * w.gait.pace * (to - s.cam.at) - 2 * w.gait.pace * s.cam.v) * dt;
      s.cam.at += s.cam.v * dt;
    }
    if (!to || s.cam.at > 0.8) {
      var was = s.mix > 0.5;
      s.mix = to ? Math.min(1, s.mix + dt / w.gait.fade) : Math.max(0, s.mix - dt / w.gait.fade);
      if (was !== s.mix > 0.5) {
        if (!openAir(s.view.level)) { s.fx = []; }
        if (s.onSide) { s.onSide(!!to); }
      }
    }
    if (s.mix === to && Math.abs(s.cam.at - to) < 0.001) { arrive(s); }
  }
  /** 店内を描く準備を、屋根を外す前に1コマに1つずつ済ませる。初めて描くコマに全部を任せると、そこで引っかかる。 */
  function warmRoom(s) {
    var light = lightOf(s.view.level);
    var relief = 'relief-' + backdrop(s.view.level, true);
    var outside = grounds[false];
    if (openAir(s.view.level) || outside && outside.todo.length) { return; }
    if (pixels[relief] === undefined) { pixelsOf(relief); return; }
    if (s.goods.length && pic('goods-' + light) && !smaller['goods-' + light]) { goodsSheet(light, 1); return; }
    groundOf(s, true, s.props, light);
  }
  /** 行き先に着いた状態にする（途中で買い物をしたときなど、歩くのを省くときにも使う）。 */
  function arrive(s) {
    s.walk = null;
    s.free = false;
    s.mix = s.view.inside ? 1 : 0;
    s.cam = { at: s.mix, v: 0 };
    s.goal = s.mix;
    if (s.onSide) { s.onSide(!!s.mix); }
  }

  /* 近づく途中のここを越えたら屋根を外し、これより離れたら閉じる。行きと帰りで少しずらし、境目でちらつかせない。 */
  var ROOF_OPENS = 0.8;
  var ROOF_CLOSES = 0.7;
  var ROOF_FADE = 0.35;    // 屋根が溶ける（閉じる）秒数
  var FOLLOW = 16;         // 視点が手の動きを追う速さ。大きいほどぴったり付く

  /**
   * スクロールやピンチで、外 → 店内 → 店内のアップを1本の道のように進む（amount は倍率の対数。負なら離れる）。
   * どこで手を止めても、その近さに留まる。大きくなる割合は端から端まで同じなので、境目で速さが変わらない。
   */
  function travel(amount, clientX, clientY) {
    var s = stage;
    if (!s || !s.view || s.zoom || s.shelf || !amount) { return; }
    var reach = Math.log(nearness(s.view.level));
    if (s.walk) {            // 歩いている途中なら、いまの所から引き継ぐ
      s.walk = null;
      s.cam.v = 0;
      s.goal = clamp(s.cam.at, 0, 1);
      s.free = true;
    }
    if (amount < 0 && s.aim.w < 1) {     // 離れるときは、まず店内の全体が見えるところまで戻る
      var back = Math.min(-amount, -Math.log(s.aim.w));
      magnify(Math.exp(-back), clientX, clientY);
      amount += back;
    }
    var goal = clamp(s.goal + amount / reach, 0, 1);
    var rest = amount - (goal - s.goal) * reach;
    if (goal !== s.goal) {
      s.goal = goal;
      s.free = true;
    }
    if (rest > 0.0001 && goal === 1) { magnify(Math.exp(rest), clientX, clientY); }
    if (!s.free) { return; }
    [true, false].forEach(function (inside) { load(backdrop(s.view.level, inside), wake); });
    if (furniture(s.view.level).length) { load('front-' + two(s.view.level), wake); }
    if (seatsOf(s.view.level, true).length) {
      load('seats-' + two(s.view.level), wake);
    }
    var inside = s.goal > (s.view.inside ? ROOF_CLOSES : ROOF_OPENS);
    if (inside !== s.view.inside) {      // 見ている側が変わった。絵は途切れさせず、使う側にだけ知らせる
      s.view = Object.assign({}, s.view, { inside: inside });
      s.props = propsFor(s.view);
      s.sig = signature(s.view);
      hushAll(s);
    }
    if (reducedMotion()) {
      s.cam.at = s.goal;
      s.mix = inside ? 1 : 0;
      s.free = s.goal !== s.mix;
    }
    if (s.onSide) { s.onSide(inside); }
    wake();
  }

  /** 視点を、スクロールで決めた近さへ寄せる。屋根は、越えた側へ短く溶かす（途中で止めても半透明のまま残さない）。 */
  function glide(s, dt) {
    if (!s.free) { return; }
    var rest = s.goal - s.cam.at;
    s.cam.at = Math.abs(rest) < 0.0005 ? s.goal : s.cam.at + rest * (1 - Math.exp(-dt * FOLLOW));
    var to = s.view.inside ? 1 : 0;
    var was = s.mix > 0.5;
    if (settled(backdrop(s.view.level, true)) && settled(backdrop(s.view.level, false))) {
      s.mix = to ? Math.min(1, s.mix + dt / ROOF_FADE) : Math.max(0, s.mix - dt / ROOF_FADE);
    }
    if (was !== s.mix > 0.5 && !openAir(s.view.level)) { s.fx = []; }
    if (s.mix === to && s.cam.at === to) { s.free = false; }
  }

  /** 視点が動いている最中か。 */
  function moving(s) {
    return !!(s.walk || s.zoom) || s.near.at !== shelfGoal(s) || s.held.w !== s.aim.w || s.held.x !== s.aim.x || s.held.y !== s.aim.y
      || (s.free && (s.cam.at !== s.goal || s.mix !== (s.view.inside ? 1 : 0)));
  }

  // ------------------------------------------------------- 見る人が寄せる・動かす

  var LENS_MAX = 2.2;      // これより寄ると絵の粗さが見える

  /**
   * 店の絵のうち、画面に出す範囲。w は全体に対する幅の割合（1 = 等倍）、x と y は左上の点。
   * 3つを同じ割合で動かすと、寄る途中も指した所が画面の同じ場所にとどまる。
   */
  function fullLens() { return { w: 1, x: 0, y: 0 }; }
  function followLens(s, dt) {
    var k = 1 - Math.exp(-dt * FOLLOW);
    ['w', 'x', 'y'].forEach(function (key) {
      var rest = s.aim[key] - s.held[key];
      s.held[key] = Math.abs(rest) < (key === 'w' ? 0.0005 : 0.05) ? s.aim[key] : s.held[key] + rest * k;
    });
  }
  function setAim(s, aim) {
    s.aim = aim;
    s.node.classList.toggle('closer', aim.w < 1 && !s.shelf);     // つかんで動かせる印
  }
  function aimAt(s, w, x, y) {
    w = clamp(w, 1 / LENS_MAX, 1);
    setAim(s, { w: w, x: clamp(x, 0, W - W * w), y: clamp(y, 0, H - H * w) });
    if (reducedMotion()) { s.held = s.aim; }
    wake();
  }
  /** 画面の1点が、描く面のどこか。器に合わせて端が切れているぶん（object-fit: cover）を戻す。 */
  function onCanvas(s, clientX, clientY) {
    var box = s.canvas.getBoundingClientRect();
    var k = Math.max(box.width / W, box.height / H) || 1;
    return { k: k, x: (clientX - box.left - (box.width - W * k) * 0.5) / k, y: (clientY - box.top - (box.height - H * k) * 0.46) / k };
  }

  /** いま向かっている拡大の倍率。 */
  function magnification() { return stage ? 1 / stage.aim.w : 1; }
  /** 指した所を動かさずに、factor 倍だけ寄る（1より小さければ離れる）。買った物を見せている間は何もしない。 */
  function magnify(factor, clientX, clientY) {
    var s = stage;
    if (!s || !s.view || s.zoom || s.shelf) { return magnification(); }
    var at = onCanvas(s, clientX, clientY);
    var w = clamp(s.aim.w / factor, 1 / LENS_MAX, 1);
    aimAt(s, w, s.aim.x + at.x * (s.aim.w - w), s.aim.y + at.y * (s.aim.w - w));
    return magnification();
  }
  /** 寄っているときに、見ている所をずらす。 */
  function pan(dx, dy) {
    var s = stage;
    if (!s || !s.view || s.zoom || s.shelf || s.aim.w >= 1) { return; }
    var k = onCanvas(s, 0, 0).k;
    aimAt(s, s.aim.w, s.aim.x - dx / k * s.aim.w, s.aim.y - dy / k * s.aim.w);
  }
  /** 見ている側（外か店内）の、全体が見えるところまで戻す。 */
  function widen() {
    if (!stage || !stage.view) { return; }
    stage.goal = stage.view.inside ? 1 : 0;
    aimAt(stage, 1, 0, 0);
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

  /** 店へ近づいているとき、いま見えている側の絵の上の点が、画面のどこに見えるか。 */
  function onScreen(s, at) {
    var a = approachOf(s, s.mix > 0.5);
    return [a.x + (at[0] - a.x) * a.k, a.y + (at[1] - a.y) * a.k];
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
    setAim(s, fullLens());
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

  // ------------------------------------------------------- 押すと揺れる・喋る

  /* 絵の中の物は押すと動き、人は喋る。設備と飾りはゴトゴト揺れ、車は小さく跳ねる。店の絵に描き込まれた木や街灯なども応える（touched）。
     人は動かさない。絵に描き込まれた人は動かせず、歩いている人だけが動くと不揃いになるため（店の人が描かれた設備 STAFFED も同じ）。
     押さなくても、たまに誰かが喋る。何を喋るかはここでは決めず、カフェ画面が渡した talk に聞く（web/cafe-talk.js）。 */
  var seen = {};                 // いま描いている側での、人の足元の位置と大きさ（人の番号 → { x, y, k, tall }）。押された人を選ぶため、
                                 // 重ねた順（depth）・描いた絵（ink）・見えている横の範囲（edge = [左, 幅]。端まで見えるなら無し）も添える
  var sightings = [{}, {}];      // それを外（0）と店内（1）で分けて持つ。押された所に誰がいるかは、最後に描いた位置で決める
  var JOLT = 0.85;               // 揺れている秒数
  var HOP = 0.38;                // 車が跳ねている秒数

  function hop(m) {
    var t = m.hop == null || !stage ? 1 : (stage.clock - m.hop) / HOP;
    return t >= 0 && t < 1 ? Math.sin(Math.PI * t) * 13 : 0;
  }
  function jolting(s, name) { return s.jolts[name] != null && s.clock - s.jolts[name] < JOLT; }
  /** 品の足元を軸に、左右へ傾けながら小さく跳ねさせる。背の高い品は、てっぺんが大きく振れすぎないよう角度を抑える。 */
  function jolt(ctx, s, b, box) {
    sway(ctx, s, b.key, box.x + b.x + b.w / 2, box.y + b.y + b.h, 8, Math.min(0.07, 9 / b.h));
  }
  function sway(ctx, s, name, x, y, high, tilt) {
    var t = s.clock - s.jolts[name];
    var power = Math.pow(1 - t / JOLT, 1.4);
    ctx.translate(x, y - Math.abs(Math.sin(t * 19)) * high * power);
    ctx.rotate(Math.sin(t * 38) * tilt * power);
    ctx.translate(-x, -y);
  }

  var bodies = {};
  /** 品の絵のうち、影を除いた体の範囲と形。形は画素ごとの高さの絵（relief）から取り、まだ無ければ絵の濃い所で代える。 */
  function bodyOf(name, s) {
    var box = placed(name, lightOf(s.view.level), s.view.level);
    if (!box) { return null; }
    var relief = pic('relief-' + box.sheet);
    var img = relief || pic(box.sheet);
    if (!img) { return null; }
    var key = box.sheet + name + !!relief;
    if (bodies[key]) { return bodies[key]; }
    var g = sheetOf(box.w, box.h);
    g.drawImage(img, box.sx, box.sy, box.w, box.h, 0, 0, box.w, box.h);
    var data = g.getImageData(0, 0, box.w, box.h).data;
    var solid = new Uint8Array(box.w * box.h);
    var left = box.w;
    var right = 0;
    for (var i = 0; i < solid.length; i++) {
      if (relief ? !data[i * 4] : data[i * 4 + 3] < 200) { continue; }
      solid[i] = 1;
      var x = i % box.w;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    if (right < left) { return null; }
    return (bodies[key] = { solid: solid, wide: box.w, high: box.h, parts: split(name, solid, data, box.w, left, right) });
  }

  /* 左右の鉢のように、離れて立つ物が1枚の絵に入っている飾りがある。物の無い縦の帯がこの幅より広ければ、そこで別の物に分ける。 */
  var APART = 40;
  /** 1枚の絵の中の、離れて立つ物ごとの範囲。{ key（揺れの印）, from・to（絵を切る左右の端）, x・y・w・h（影を除いた体） }。 */
  function split(name, solid, data, wide, left, right) {
    var high = solid.length / wide;
    var each = function (x, see) { for (var y = 0; y < high; y++) { see(y * wide + x, y); } };
    var parts = [];
    var part = null;
    for (var x = left; x <= right; x++) {
      var top = high;
      var bottom = -1;
      each(x, function (i, y) { if (solid[i]) { top = Math.min(top, y); bottom = y; } });
      if (bottom < 0) { continue; }
      if (!part || x - part.x - part.w > APART) {
        part = { from: 0, to: wide, x: x, y: top, w: 0, h: 0, low: bottom };
        parts.push(part);
      }
      part.w = x - part.x + 1;
      part.y = Math.min(part.y, top);
      part.low = Math.max(part.low, bottom);
      part.h = part.low - part.y + 1;
    }
    parts.forEach(function (p, i) {
      p.key = parts.length > 1 ? name + '/' + i : name;
      if (!i) { return; }
      var least = Infinity;      // 影をなるべく切らないよう、間のいちばん薄い所で切る
      for (var x = parts[i - 1].x + parts[i - 1].w; x < p.x; x++) {
        var ink = 0;
        each(x, function (at) { ink += data[at * 4 + 3]; });
        if (ink <= least) { least = ink; p.from = parts[i - 1].to = x; }
      }
    });
    return parts;
  }
  /** 品を、離れて立つ物ごとに分けたもの。まだ形が分からなければ、全体で1つ。 */
  function partsOf(s, name) {
    var body = bodyOf(name, s);
    if (body) { return body.parts; }
    var box = placed(name, lightOf(s.view.level), s.view.level);
    return [{ key: name, from: 0, to: box.w, x: box.w * 0.2, y: 0, w: box.w * 0.45, h: box.h }];
  }
  /** 絵の上の点にいちばん近い、離れて立つ物の印。 */
  function partAt(s, name, at) {
    var x = at.x - placed(name, lightOf(s.view.level), s.view.level).x;
    var off = function (p) { return Math.max(p.x - x, x - p.x - p.w, 0); };
    return partsOf(s, name).reduce(function (a, b) { return off(b) < off(a) ? b : a; }).key;
  }
  /** 絵の上の点 at が、品の体に当たっているか。小さな品も押せるよう、slack だけ外れていても当たりにする。 */
  function onProp(s, name, at, slack) {
    var box = placed(name, lightOf(s.view.level), s.view.level);
    if (!box || at[0] < box.x - slack || at[1] < box.y - slack || at[0] > box.x + box.w + slack || at[1] > box.y + box.h + slack) { return false; }
    var body = bodyOf(name, s);
    return !!body && [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].some(function (d) {
      var x = Math.round(at[0] - box.x + d[0] * slack);
      var y = Math.round(at[1] - box.y + d[1] * slack);
      return x >= 0 && y >= 0 && x < body.wide && y < body.high && body.solid[y * body.wide + x];
    });
  }

  /** いま見えている側。屋台は、近づいていても外の1枚。 */
  function sideOf(s) { return s.mix > 0.5 && !openAir(s.view.level) ? 1 : 0; }
  /** 絵に描き込まれていて動かない人。side は外なら 0、店内なら 1。 */
  function painted(s, side) { return (ART.folk || {})[backdrop(s.view.level, !!side)] || []; }
  /** 動いている人の見た目（セリフを選ぶ印。web/cafe-talk.js の CAST）。 */
  function lookOf(s, m) { return (lightOf(s.view.level) === 'space' ? 's' : 'p') + m.kind; }
  /** 見えている側の人たち。{ key, look（誰か）, x, y, k, tall, m（動く人だけ） }。絵に描き込まれた動かない人も入る。 */
  function folkIn(s) {
    var side = sideOf(s);
    var now = sightings[side];
    var out = s.cast < 0.5 && !reducedMotion() ? [] : s.crowd.people.filter(function (m) { return now[m.id]; }).map(function (m) {
      return Object.assign({ key: 'm' + m.id, m: m, look: lookOf(s, m) }, now[m.id]);
    });
    if (s.fade < 1) { return out; }
    painted(s, side).forEach(function (p, i) {
      var piece = (side || openAir(s.view.level)) && pieceOf(s.view.level, p) || { depth: 0 };      // 外の絵に描き込まれた人は、動くものの後ろ
      var k = side ? 1 : Math.min(1, (p[2] - p[1]) / 77);      // 外観の窓の奥の人は、店内より小さく描いてある
      out.push({ key: 'f' + side + '-' + i, x: p[0], y: p[2], k: k, tall: (p[2] - p[1]) / k + 12, look: p[3], still: true, depth: piece.depth, piece: piece.ink });
    });
    return out;
  }
  /** 絵の上の点から画面の点へ（canvas の座標）。 */
  function toStage(s, x, y) {
    var at = onScreen(s, [x, y]);
    return [(at[0] - s.lens.x) / s.lens.w, (at[1] - s.lens.y) / s.lens.w];
  }
  /** 押された画面の点が、絵の上のどこか。reach は、指でも押せるように画面での 1px が絵のいくつぶんか。 */
  function fromStage(s, clientX, clientY) {
    var at = onCanvas(s, clientX, clientY);
    var a = approachOf(s, s.mix > 0.5);
    return { x: a.x + (at.x * s.lens.w + s.lens.x - a.x) / a.k, y: a.y + (at.y * s.lens.w + s.lens.y - a.y) / a.k, reach: s.lens.w / at.k / a.k };
  }
  var probe = null;
  var GRACE = 2;       // 足の間や腕の脇のわずかなすき間も、その人のうちに数える幅
  /** 絵の上の点が、描いた絵（ink）の色の付いた所に当たっているか。grace だけ外れていても当たりにする。 */
  function inked(ink, x, y, grace) {
    var u = (x - grace - ink.x) * ink.k;
    var v = (y - grace - ink.y) * ink.k;
    var span = (grace * 2 + 1) * ink.k;
    if (u + span <= 0 || v + span <= 0 || u >= ink.w || v >= ink.h) { return false; }
    // 隣のコマの人を拾わないよう、自分のコマの中だけを写す
    var l = Math.max(0, Math.floor(u));
    var t = Math.max(0, Math.floor(v));
    var w = Math.min(ink.w, Math.ceil(u + span)) - l;
    var h = Math.min(ink.h, Math.ceil(v + span)) - t;
    probe = probe || sheetOf(24, 24);
    probe.clearRect(0, 0, 24, 24);
    probe.drawImage(ink.img, ink.sx + l, ink.sy + t, w, h, 0, 0, w, h);
    var data = probe.getImageData(0, 0, w, h).data;
    for (var i = 3; i < data.length; i += 4) { if (data[i] > 128) { return true; } }
    return false;
  }

  /** 描き込まれた人の体が入っている家具（席や売り場）。人はその家具といっしょに重なる。{ depth, ink }。無ければ null。 */
  var layers = {};
  function pieceOf(level, p) {
    var img = pic('front-' + two(level));
    var key = level + ':' + p[0] + ',' + p[1];
    if (!img || layers[key] !== undefined) { return layers[key] || null; }
    var most = 0;
    var found = null;
    furniture(level).forEach(function (f) {
      var ink = { img: img, sx: f[0], sy: f[1], w: f[4], h: f[5], x: f[2], y: f[3], k: 1 };
      var n = [14, 26, 38].filter(function (down) { return inked(ink, p[0], p[1] + down, 0); }).length;      // 頭と胸
      if (n && (n > most || (n === most && f[6] > found.depth))) { most = n; found = { depth: f[6], ink: ink }; }
    });
    layers[key] = found;
    return found;
  }

  /** その点に、この人の体が描いてあるか。 */
  function onBody(s, p, x, y) {
    if (p.edge && (x < p.edge[0] || x > p.edge[0] + p.edge[1])) { return false; }
    if (p.ink) { return inked(p.ink, x, y, GRACE); }
    // 店の絵に描き込まれた人には1人ぶんの絵が無いので、頭と体のおおよその形で代える
    var head = p.y - (p.tall - 12) * p.k;
    var on = y < head + 12 * p.k ? Math.hypot(x - p.x, y - head) <= 16 * p.k : y <= p.y && Math.abs(x - p.x) <= 18 * p.k;
    return on && (!p.piece || inked(p.piece, x, y, GRACE));
  }

  // ---- 店の絵に描き込まれた木・街灯など

  /* 店の絵は1枚なので、押された物の所だけを切り抜き（形は touch-…。render.py の touch）、元の絵の上に少しずらして重ねる。
     元の姿は下に残るので、動いても後ろに穴が開かない。葉のように輪郭の細かい物は、これで揺れて見える。
     硬い物は二重に見えるので、大きくはずらさず、光や水や湯気で応える。 */
  var STIR = { tree: 1.5, bush: 1.1, lamp: 1.6, hydrant: 1.5, bin: 0.7, planet: 1.8, crystal: 1.8, cup: 2.2, door: 1.7 };      // 動いている秒数
  var spotted = {};       // 背景の絵 → その中の押せる物

  /** 背景 name に描き込まれた、押すと動く物。形の絵がまだ届いていなければ空。 */
  function spotsOf(s, side) {
    var name = backdrop(s.view.level, !!side);
    var rows = (ART.touch || {})[name] || [];
    var img = pic('touch-' + name);
    var out = spotted[name];
    if (!out && (img || !rows.length)) {
      Object.keys(spotted).forEach(function (old) { if (old.slice(-2) !== name.slice(-2)) { delete spotted[old]; cuts = {}; } });      // 前の店の切り抜きは、もう使わない
      out = spotted[name] = rows.map(function (r, i) { return spot(img, name + '#' + i, r); });
      var d = !side && (ART.doors || {})[s.view.level];
      if (d) { out.push({ key: name + '#door', kind: 'door', x: d[0], y: d[1], w: d[2] - d[0], h: d[3] - d[1], core: function () { return [(d[0] + d[2]) / 2, (d[1] + d[3]) / 2]; } }); }
    }
    return out || [];
  }
  function spot(img, key, r) {
    var o = { key: key, kind: r[0], x: r[3], y: r[4], w: r[5], h: r[6] };
    var shape = null;
    /** 見えている所（seen）と、手前の物に隠れている所（hidden）の形。使うときに初めて作る。 */
    o.shape = function () {
      if (shape) { return shape; }
      var g = sheetOf(o.w, o.h);
      g.drawImage(img, r[1], r[2], o.w, o.h, 0, 0, o.w, o.h);
      var from = g.getImageData(0, 0, o.w, o.h).data;
      shape = { on: [] };
      ['seen', 'hidden'].forEach(function (part, c) {
        var to = sheetOf(o.w, o.h);
        var data = to.createImageData(o.w, o.h);
        for (var i = 0; i < from.length; i += 4) {
          if (from[i + c] > 127) {
            data.data[i + 3] = 255;
            if (!c) { shape.on.push(i / 4); }
          }
        }
        to.putImageData(data, 0, 0);
        shape[part] = to.canvas;
      });
      return shape;
    };
    /** 見えている所のうち、上から share（0〜1）の割合にある1点。 */
    o.point = function (share) {
      var on = o.shape().on;
      var i = on[Math.min(on.length - 1, Math.floor(on.length * share))];
      return [o.x + i % o.w, o.y + Math.floor(i / o.w)];
    };
    o.core = function () { return o.point(0.5); };
    return o;
  }
  /** 絵の上の点にある、描き込まれた物。slack だけ外れた所まで見る。小さい物を先に選ぶ。 */
  function spotAt(s, side, at, slack) {
    var found = null;
    spotsOf(s, side).forEach(function (o) {
      if (at.x < o.x - slack || at.y < o.y - slack || at.x > o.x + o.w + slack || at.y > o.y + o.h + slack) { return; }
      if (found && found.w * found.h <= o.w * o.h) { return; }
      if (o.kind === 'door' || inked({ img: o.shape().seen, sx: 0, sy: 0, w: o.w, h: o.h, x: o.x, y: o.y, k: 1 }, at.x, at.y, Math.min(11, Math.max(1, slack)))) { found = o; }
    });
    return found;
  }
  function stirring(s, o) { return s.jolts[o.key] != null && s.clock - s.jolts[o.key] < STIR[o.kind]; }
  /** いま、押されて扉がどれだけ開いているか（0〜1）。 */
  function knocked(s) {
    var at = s.jolts[backdrop(s.view.level, false) + '#door'];
    var t = at == null ? 1 : (s.clock - at) / STIR.door;
    return t < 1 ? clamp(Math.min(t * 5, (1 - t) * 4), 0, 1) : 0;
  }

  /** 描き込まれた物が押されたとき。葉・水・湯気などは、ここで1度に散らす。 */
  function touched(s, o) {
    if (stirring(s, o)) { return; }
    s.jolts[o.key] = s.clock;
    var i;
    var p;
    if (o.kind === 'tree' || o.kind === 'bush') {
      var cut = cutOut(o, best(backdrop(s.view.level, !!sideOf(s))));
      var n = o.kind === 'tree' ? clamp(Math.round(o.h / 14), 6, 18) : 4;
      for (i = 0; i < n; i++) {
        p = o.point(rnd(0.02, 0.6));
        var c = cut.art.getContext('2d').getImageData((p[0] - o.x) * cut.k, (p[1] - o.y) * cut.k, 1, 1).data;      // 葉の色は、押された木の絵から取る（桜なら花びら、金の木なら金の葉）
        var lift = function (v) { return Math.min(255, Math.round(v * 1.15 + 14)); };
        s.fx.push({
          kind: 'petal', x: p[0], y: p[1], vx: rnd(-26, 26), vy: rnd(18, 52), size: clamp(o.h / 45, 2, 5) * rnd(0.8, 1.2), spin: rnd(0, 6),
          life: 0, max: o.kind === 'tree' ? rnd(1.6, 3.2) : rnd(0.8, 1.3), alpha: 1, color: 'rgb(' + lift(c[0]) + ',' + lift(c[1]) + ',' + lift(c[2]) + ')'
        });
      }
    } else if (o.kind === 'hydrant') {
      for (i = 0; i < 70; i++) {
        s.fx.push({
          kind: 'drop', x: o.x + o.w / 2 + rnd(-2, 2), y: o.y + 16, vx: rnd(-58, 58), vy: -rnd(230, 350), size: rnd(1.8, 3.4), life: -i * 0.012, max: rnd(0.8, 1.05), alpha: 1
        });
      }
    } else if (o.kind === 'cup') {
      for (i = 0; i < 9; i++) {
        s.fx.push({
          kind: 'puff', x: o.x + o.w * rnd(0.35, 0.65), y: o.y + o.h * 0.3, vx: rnd(-8, 12), vy: -rnd(26, 46), size: o.w * 0.12, grow: o.w * 0.12, life: -i * 0.09, max: rnd(1.5, 2.1), alpha: 0.95
        });
      }
    } else if (o.kind === 'planet') {
      for (i = 0; i < 3; i++) {
        s.fx.push({ kind: 'meteor', x: clamp(o.x + o.w / 2 + rnd(150, 520), 300, W + 100), y: o.y + rnd(-90, 120), vx: -900, vy: 380, life: -i * 0.22, max: 0.9, alpha: 1 });
      }
    } else if (o.kind === 'crystal') {
      for (i = 0; i < 8; i++) {
        p = o.point(rnd(0, 1));
        s.fx.push({ kind: 'glint', x: p[0], y: p[1], vx: 0, vy: 0, size: rnd(5, 11), life: -i * 0.13, max: rnd(0.5, 0.9), alpha: 0.9, color: '215,232,255' });
      }
    }
  }

  var cuts = {};        // 切り抜いた絵。{ key: { k, art, puffs } }。押された物の分だけ作り、動き終えたら捨てる
  /** 押された物の切り抜き。木と茂みは、柔らかい縁のかたまり（puffs）にも分けておく。 */
  function cutOut(o, shop) {
    var cut = cuts[o.key];
    if (cut && cut.k === shop.k) { return cut; }
    var clipped = function (paint) {
      var g = sheetOf(o.w * shop.k, o.h * shop.k);
      paint(g);
      return g.canvas;
    };
    var art = clipped(function (g) {
      g.drawImage(shop.img, o.x * shop.k, o.y * shop.k, o.w * shop.k, o.h * shop.k, 0, 0, o.w * shop.k, o.h * shop.k);
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(o.shape().seen, 0, 0, o.w * shop.k, o.h * shop.k);
    });
    cut = cuts[o.key] = { k: shop.k, art: art, puffs: [], layer: sheetOf(o.w * shop.k, o.h * shop.k) };
    if (o.kind === 'tree' || o.kind === 'bush') {
      var r = Math.max(12, Math.min(o.w, o.h) * 0.24);
      for (var y = r * 0.7, row = 0; y < o.h * (o.kind === 'tree' ? 0.72 : 1); y += r * 0.95, row++) {      // 木の下のほうは幹なので、分けない
        for (var x = r * (row % 2 ? 0.6 : 1.1); x < o.w; x += r * 1.1) {
          cut.puffs.push({ x: x, y: y, r: r, turn: rnd(0, 6), pace: rnd(0.85, 1.2) });
        }
      }
      cut.puffs.forEach(function (p) {
        var g = sheetOf(p.r * 2 * shop.k, p.r * 2 * shop.k);
        g.drawImage(art, (p.r - p.x) * shop.k, (p.r - p.y) * shop.k);
        g.globalCompositeOperation = 'destination-in';
        var soft = g.createRadialGradient(p.r * shop.k, p.r * shop.k, p.r * shop.k * 0.45, p.r * shop.k, p.r * shop.k, p.r * shop.k);
        soft.addColorStop(0, 'rgba(0,0,0,1)');
        soft.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = soft;
        g.fillRect(0, 0, p.r * 2 * shop.k, p.r * 2 * shop.k);
        p.img = g.canvas;
      });
    }
    return cut;
  }

  /** 押されて動いている、描き込まれた物を、店の絵のすぐ上に重ねる。 */
  function drawTouched(ctx, s, inside, shop) {
    spotsOf(s, inside ? 1 : 0).forEach(function (o) {
      if (o.kind === 'door' || s.jolts[o.key] == null) { return; }
      var t = (s.clock - s.jolts[o.key]) / STIR[o.kind];
      if (t >= 1) { delete cuts[o.key]; delete s.jolts[o.key]; return; }
      if (o.kind === 'hydrant' || o.kind === 'cup') { return; }      // 水と湯気だけで応える
      var cut = cutOut(o, shop);
      if (o.kind === 'lamp' || o.kind === 'planet' || o.kind === 'crystal') {
        // 光る物は、自分の絵を明るく重ねる。街灯は2度またたき、ほかはゆっくり明るくなって戻る
        var glow = o.kind === 'lamp' ? Math.pow(Math.sin(Math.PI * t * 2), 2) * (1 - t * 0.4) : Math.sin(Math.PI * t);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = glow * ({ planet: 0.2, crystal: 0.32 }[o.kind] || 0.65);
        if (o.kind !== 'lamp') {
          ctx.drawImage(cut.art, o.x, o.y, o.w, o.h);
        } else {
          var top = o.point(0);
          var wide = o.h * 0.42;
          ctx.drawImage(dot('255,214,140'), top[0] - wide, top[1] + o.h * 0.09 - wide, wide * 2, wide * 2);
          ctx.drawImage(dot('255,240,205'), top[0] - wide / 3, top[1] + o.h * 0.09 - wide / 3, wide / 1.5, wide / 1.5);
        }
        ctx.restore();
        return;
      }
      var g = cut.layer;
      var power = Math.pow(1 - t, 1.3) * Math.min(1, t * 12);
      var clock = s.clock - s.jolts[o.key];
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, g.canvas.width, g.canvas.height);
      // 根元を動かさず、上へ行くほど大きく傾ける
      var lean = Math.sin(clock * (o.kind === 'bin' ? 44 : 17)) * power * (o.kind === 'bin' ? 0.05 : 0.026);
      g.setTransform(1, 0, -lean, 1, lean * o.h * cut.k, 0);
      g.drawImage(cut.art, 0, 0);
      cut.puffs.forEach(function (p) {      // 葉のかたまりは、てんでに揺れる
        var far = Math.min(7, p.r * 0.17) * power * cut.k;
        g.drawImage(p.img, (p.x - p.r) * cut.k + Math.sin(clock * 27 * p.pace + p.turn) * far, (p.y - p.r) * cut.k + Math.cos(clock * 23 * p.pace + p.turn * 2) * far * 0.7);
      });
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'destination-out';      // 手前の物に隠れている所へは、はみ出さない
      g.drawImage(o.shape().hidden, 0, 0, g.canvas.width, g.canvas.height);
      ctx.drawImage(g.canvas, o.x, o.y, o.w, o.h);
    });
  }

  /** その点にある物か人。{ person } / { prop } / { car } / { shelf } / { spot }（絵に描き込まれた物）/ { good }（棚へ寄っている間は、棚の品だけ）。何も無ければ null。重なっていれば、手前に描いてあるものを選ぶ。 */
  function under(s, clientX, clientY, slack) {
    var at = fromStage(s, clientX, clientY);
    var near = (slack || 4) * at.reach;
    if (s.shelf) {
      var good = goodAt(s, at, near);
      return good ? { good: good } : null;
    }
    var side = sideOf(s);
    var e = side ? entry(s.view.level) : [1, 0, 0];
    // 車は、人や物より後に描いてある
    var driven = s.cars.filter(function (m) { return m.ink && inked(m.ink, (at.x - e[1]) / e[0], (at.y - e[2]) / e[0], 0); }).pop();
    if (driven) { return { car: driven }; }
    var person = null;
    var folk = folkIn(s);
    folk.forEach(function (p) {
      if ((!person || p.depth > person.depth || (p.depth === person.depth && p.y > person.y)) && onBody(s, p, at.x, at.y)) { person = p; }
    });
    var best = 1;
    if (!person) {         // 体から少し外れていたら、いちばん近い人
      folk.forEach(function (p) {
        var dx = Math.abs(at.x - p.x) / Math.max(19 * p.k, 8 * at.reach + near);
        var top = p.y - p.tall * p.k;
        var dy = Math.max(0, top - at.y, at.y - p.y) / (near + 3);
        var d = Math.max(dx, dy);
        if (d < best) { best = d; person = p; }
      });
    }
    var names = side === (s.view.inside ? 1 : 0) || openAir(s.view.level) ? s.props : [];
    var light = lightOf(s.view.level);
    /** いちばん手前の品。slack だけ外れた所まで見る。 */
    function foremost(slack) {
      var top = null;
      names.forEach(function (name) {
        var depth = (placed(name, light, s.view.level) || {}).depth;
        if ((!top || depth > top.depth) && onProp(s, name, [at.x, at.y], slack)) { top = { name: name, depth: depth }; }
      });
      return top;
    }
    var prop = foremost(0);
    if (s.onShelf && (side || openAir(s.view.level)) && onShelf(s, at)) {
      var stand = ART.shelves[s.view.level][2];
      if (!(prop && prop.depth > stand) && !(person && person.depth > stand)) { return { shelf: true }; }
    }
    if (person && !(prop && prop.depth > person.depth)) { return { person: person }; }      // 品の陰にいる人より、手前の品が先
    if (prop) { return { prop: prop.name, part: partAt(s, prop.name, at) }; }
    var spot = spotAt(s, side, at, 0);       // 絵に描き込まれた木など。ぴったり当たっていれば、少し外れた品や車より先
    if (spot) { return { spot: spot }; }
    prop = foremost(near);
    if (prop) { return { prop: prop.name, part: partAt(s, prop.name, at) }; }
    var car = s.cars.filter(function (m) {
      if (!m.spot) { return false; }
      var dx = (at.x - m.spot[0] * e[0] - e[1]) / (105 * e[0]);
      var dy = (at.y - (m.spot[1] - 40) * e[0] - e[2]) / (78 * e[0]);
      return dx * dx + dy * dy < 1;
    }).pop();
    if (car) { return { car: car }; }
    spot = spotAt(s, side, at, near);
    return spot && { spot: spot };
  }

  /** 押しても何も起きない所（何も無いか、店の人が描かれた設備。動きを控える設定なら、動くだけの物も）。 */
  function silent(hit) { return !hit || STAFFED.indexOf(hit.prop) >= 0 || !!hit.spot && reducedMotion(); }
  /** 押された所の物を動かす。人なら、動かさずに必ず喋らせる。何かあれば true。 */
  function poke(clientX, clientY, slack) {
    var s = stage;
    if (!s || !s.view || s.zoom || s.walk) { return false; }
    var hit = under(s, clientX, clientY, slack);
    if (silent(hit)) { return false; }
    if (hit.shelf) {
      s.onShelf();
      return true;
    }
    if (hit.good) {
      if (!reducedMotion() && !jolting(s, hit.good)) { s.jolts[hit.good] = s.clock; }
      var about = s.onGood && s.onGood(Object.keys(ITEM_PROPS).filter(function (id) { return ITEM_PROPS[id] === hit.good; })[0]);
      if (about) {
        hushAll(s);
        say(s, { key: 'g' + hit.good }, about);
      }
    } else if (hit.prop) {
      if (!reducedMotion() && !jolting(s, hit.part)) { s.jolts[hit.part] = s.jolts[hit.prop] = s.clock; }      // 分かれていない品では、どちらも同じ印
    } else if (hit.spot) {
      touched(s, hit.spot);
    } else if (hit.car) {
      hit.car.hop = s.clock;
    } else {
      speak(s, hit.person);
    }
    wake();
    return true;
  }
  /** その点に、押すと動く物があるか（マウスの形を変えるため）。 */
  function touchable(clientX, clientY) {
    var s = stage;
    var yes = !!s && !!s.view && !s.zoom && !s.walk && !silent(under(s, clientX, clientY));
    if (s) { s.node.classList.toggle('on-thing', yes); }
    return yes;
  }

  /** セリフを選ぶ手がかり。その人がいま何をしているところか。 */
  function doingOf(s, p) {
    var m = p.m;
    if (p.look[0] === 'b') { return 'staff'; }
    if (!m) { return sideOf(s) || openAir(s.view.level) ? 'seated' : 'inside'; }
    if (m.sit) { return m.sit.phase === 'on' ? 'seated' : m.sit.phase === 'up' ? 'leaving' : 'found'; }
    if (!m.visitor) { return 'passing'; }
    if (m.ordering) { return 'ordering'; }
    if (m.stop && !m.stop.done) { return m.line ? 'queued' : outdoors(m) ? 'coming' : 'choosing'; }
    return m.cup && m.seat ? 'served' : 'leaving';
  }
  function speak(s, p) {
    // いま店のまわりにいる人。別の人が言ったことを、また言わせないために渡す。番号は店が替わると使い回すので、見た目も添えて1人ずつ見分ける
    var here = s.crowd.people.map(function (m) { return { key: 'm' + m.id, look: lookOf(s, m) }; });
    (openAir(s.view.level) ? [0] : [0, 1]).forEach(function (side) { painted(s, side).forEach(function (o, i) { here.push({ key: 'f' + side + '-' + i, look: o[3] }); }); });
    var text = s.talk && s.talk({ key: p.key + p.look, look: p.look, doing: doingOf(s, p), space: lightOf(s.view.level) === 'space', level: s.view.level,
      here: here.map(function (o) { return o.key + o.look; }), alike: here.filter(function (o) { return o.look === p.look; }).length });
    if (text) { say(s, p, text); }
  }
  /** 吹き出しを出す。文字がはっきり読めるよう、絵には描かず上に重ねる。同じ人・重なる所の前の吹き出しは消す。 */
  function say(s, who, text) {
    var at = whereIs(s, who);
    if (!at) { return; }
    s.says.slice().forEach(function (o) {
      var was = o.who.key === who.key ? at : whereIs(s, o.who);
      if (!was || Math.abs(was[0] - at[0]) < 380 && Math.abs(was[1] - at[1]) < 170) { hush(s, o); }
    });
    var el = document.createElement('div');
    el.className = 'cafe-say';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = text;
    s.node.appendChild(el);
    // 折り返すと、枠は1行ぶんの幅のまま右が余る。文字の幅に合わせて縮める（出だしの動きで縮んでいるぶんは割り戻す）
    var words = document.createRange();
    words.selectNodeContents(el);
    var full = el.offsetWidth;
    var pad = window.getComputedStyle(el);
    el.style.width = Math.min(full, Math.ceil(words.getBoundingClientRect().width * full / el.getBoundingClientRect().width
      + parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight)) + 1) + 'px';
    var one = { who: who, el: el, w: el.offsetWidth, h: el.offsetHeight };
    s.says.push(one);
    window.setTimeout(function () { hush(s, one); }, clamp(1900 + text.length * 95, 1800, 6500));
    placeSays(s);
  }
  function hush(s, one) {
    var i = s.says.indexOf(one);
    if (i < 0) { return; }
    s.says.splice(i, 1);
    if (one.el.parentNode) { one.el.parentNode.removeChild(one.el); }
  }
  function hushAll(s) { s.says.slice().forEach(function (one) { hush(s, one); }); }
  /** 喋っている人の頭の上（canvas の座標）。もう見えない所にいれば null。 */
  function whereIs(s, who) {
    if (who.key[0] === 'g') {      // 棚の品
      var g = s.shelf && s.near.at > 0.5 && shelved(who.key.slice(1), lightOf(s.view.level), s.view.level);
      return g ? toStage(s, g.x + g.w * 0.42, g.y).concat(toStage(s, g.x, g.y + g.h)[1]) : null;      // 3つ目は品の下端
    }
    var now = folkIn(s).filter(function (p) { return p.key === who.key; })[0];
    return now ? toStage(s, now.x, now.y - (now.tall + 6) * now.k) : null;
  }
  /** 吹き出しを、喋っている人に付いて動かす。画面の端では、尾だけを人へ向けて枠の中に収める。 */
  function placeSays(s) {
    if (!s.says.length) { return; }
    var box = s.canvas.getBoundingClientRect();
    var origin = onCanvas(s, box.left, box.top);
    s.says.slice().forEach(function (one) {
      var at = s.zoom ? null : whereIs(s, one.who);
      var x = at && (at[0] - origin.x) * origin.k;
      var y = at && (at[1] - origin.y) * origin.k;
      if (!at || x < 0 || y < 0 || x > box.width || y > box.height + 60) { hush(s, one); return; }
      var left = clamp(x - one.w / 2, 8, Math.max(8, box.width - one.w - 8));
      var top = Math.max(8, y - one.h - 9);
      // 棚の品は、上の札に隠れるほど高い所にあれば、下から吹き出す
      var under = at.length > 2 && s.room && y - one.h - 9 < s.room().top - box.top;
      if (under) { top = (at[2] - origin.y) * origin.k + 7; }
      one.el.classList.toggle('under', !!under);
      one.el.style.transform = 'translate(' + left.toFixed(1) + 'px,' + top.toFixed(1) + 'px)';
      one.el.style.setProperty('--tail', clamp(x - left, 14, one.w - 14).toFixed(1) + 'px');
    });
  }
  /** 押さなくても、たまに誰かが喋る。一度に喋るのは2人まで。 */
  function chatter(s, dt) {
    if (!s.talk || s.zoom || s.shelf || moving(s)) { return; }
    s.nextTalk -= dt;
    if (s.nextTalk > 0) { return; }
    s.nextTalk = rnd(5, 11);
    if (s.says.length > 1) { return; }
    var box = s.canvas.getBoundingClientRect();
    var from = onCanvas(s, box.left, box.top);
    var to = onCanvas(s, box.right, box.bottom);
    var others = s.says.map(function (one) { return whereIs(s, one.who); }).filter(Boolean);
    var free = folkIn(s).filter(function (p) {      // 画面に入っていて、いま喋っている人から離れている人
      var at = toStage(s, p.x, p.y - p.tall * p.k);
      return at[0] > from.x + 60 && at[0] < to.x - 60 && at[1] > from.y + 90 && at[1] < to.y - 90
        && others.every(function (o) { return Math.abs(o[0] - at[0]) > 420 || Math.abs(o[1] - at[1]) > 200; });
    });
    if (free.length) { speak(s, free[Math.floor(Math.random() * free.length)]); }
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
    return JSON.stringify([!!view.inside, view.level, view.interior || 0, propsFor(view).sort(), view.items, view.decor, view.decorInside, tiersOf(view).chapter >= FIREWORK_TIER, crowdSize(view)]);
  }

  /**
   * 店の絵を更新する。見た目が変わったときだけ true を返す。
   * view.inside なら店内、無ければ外観。view.walk を付けると、前に見ていた側から歩いて移る
   * （秒数を入れると、歩き出す前にその間だけ立ち止まって見せる）。無ければその場で切り替わる。
   * view.onSide は、見えている側が外と店内で入れ替わったときに呼ぶ（引数は店内なら true）。
   * view.onSale は、見えている側でお客さんが1人買い終えるたびに呼ぶ（引数は、その人の立っている所）。
   * view.talk は、人が喋るたびに呼ぶ（引数は、その人がいま何をしているところか。返した文を吹き出しに出す）。
   * view.items は、棚に並べるスペシャルアイテムのid。view.onShelf は、店の中の棚が押されたときに呼ぶ。
   * view.onGood は、寄って見ている棚の品が押されたときに呼ぶ（引数はアイテムのid。返した文を吹き出しに出す）。
   * view.opened は、新しい店の開店を祝うとき。見た目を選び直しただけのときは付けず、静かに入れ替える。
   * 自動売上のたびに呼ばれるので、同じ店なら動いている人や車をそのまま続ける。
   */
  function render(node, view) {
    var walk = view.walk;
    var onSide = view.onSide;
    var onSale = view.onSale;
    var talk = view.talk;
    var touch = { onShelf: view.onShelf || null, onGood: view.onGood || null };
    var opened = !!view.opened;
    var level = clamp(Math.round(view.level) || 1, 1, MAX_LEVEL);
    view = { level: level, interior: view.interior || 0, tiers: tiersOf(view), bustle: view.bustle, decor: view.decor || [], decorInside: view.decorInside || [], items: view.items || [], from: view.from, inside: !!view.inside };
    if (!stage || stage.node !== node) {
      var last = stage;
      if (last && last.watch) { last.watch.disconnect(); }
      stage = newStage(node);
      if (last && last.view && last.view.level === level) { stage.crowd = last.crowd; stage.cast = last.cast; }      // 置き場所が変わっても、いた人はそのまま
    }
    var s = stage;
    var sig = signature(view);
    if (onSide || !view.inside) {
      s.onSide = onSide;
      s.onSale = onSale;
      if (s.talk && !talk) { s.node.classList.remove('on-thing'); hushAll(s); }      // カフェ画面を離れたら黙る
      s.talk = talk || null;
      Object.assign(s, touch);
    }
    if (!onSide && (s.free || s.shelf || s.near.at)) {     // カフェ画面を離れたら、途中で止めていた視点も、棚へ寄っていた視点も元へ戻す
      arrive(s);
      s.shelf = false;
      s.near = { at: 0, v: 0 };
      setAim(s, fullLens());
      s.held = fullLens();
    }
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
    var goods = goodsFor(view);
    var gained = first || turned ? [] : goods.filter(function (n) { return s.goods.indexOf(n) < 0; });
    s.props = names;
    s.goods = goods;
    s.view = view;
    if (turned || opening) { hushAll(s); }
    if (turned) { endZoom(s); setAim(s, fullLens()); }
    if (turned && walk != null && !reducedMotion()) {
      s.walk = { t: 0, hold: s.walk ? 0 : walk, gait: walk ? STROLL : s.walk ? s.walk.gait : BRISK };
      s.free = false;
    } else if (first || turned) {
      arrive(s);
      s.held = fullLens();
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
      s.cars = [];
      s.fx = [];
    }
    if (!s.crowd || opening) {      // 店が変わると道も変わるので、歩く人を入れ替える（建て替えの光に紛れる）
      s.crowd = newCrowd(level, crowdSize(view));
      s.cast = 0;
    }
    s.crowd.size = crowdSize(view);
    load('coin');
    if (furniture(level).length && (view.inside || s.walk || openAir(level))) { load('front-' + two(level), wake); }
    if (seatsOf(level, view.inside || s.walk).length) {
      load('seats-' + two(level), wake);
    }
    castNames(level).forEach(function (name) { load(name, wake); });
    if (s.walk) { load(backdrop(level, !view.inside), shown); }
    load(backdrop(level, view.inside), function () {
      shown();
      if (stage === s && opening) {
        s.fade = 0;
        if (opened && !reducedMotion()) {
          for (var b = 0; b < 5; b++) { burst(s, rnd(400, W - 400), rnd(160, 460), rnd(160, 300), 40); }
        }
        if (reducedMotion()) { s.fade = 1; }
      }
    });
    if ((ART.doors || {})[level] && (!view.inside || s.walk)) { load('door-' + two(level), wake); }
    if (light === 'space') { load('gate-space', wake); }
    ['props-', 'cars-'].concat(light === 'space' ? [] : ['carshades-'], view.decor.length + view.decorInside.length ? ['decor-'] : []).forEach(function (kind) {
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
    if (goods.length) {
      load('goods-' + light, function () {
        if (stage !== s) { return; }
        if (!reducedMotion()) {
          gained.forEach(function (n, k) {      // 買った品が、棚の自分の升に現れる
            s.born[n] = s.clock + 0.3 + k * 0.12;
            s.births.push({ name: n, at: s.born[n], good: true });
          });
        }
        wake();
      });
    }
    wake();
    return true;

    function shown() {
      if (stage !== s) { return; }
      node.classList.add('ready');
      wake();
      if (onSide) { refine(s); }     // トップページの小さな絵では、細かい絵は要らない
    }
  }

  /** 外と店内の、いま並んでいる物の細かい絵を取り寄せる。 */
  function refine(s) {
    var light = lightOf(s.view.level);
    var fine = [FINE + 'front-' + two(s.view.level)];
    [s.view.inside, !s.view.inside].forEach(function (inside) {
      fine.push(FINE + backdrop(s.view.level, inside));
      propsFor(Object.assign({}, s.view, { inside: inside })).forEach(function (name) {
        var box = placed(name, light, s.view.level);
        if (box) { fine.push(FINE + box.sheet + '-' + name); }
      });
    });
    if (seatsOf(s.view.level, true).length) { fine.push(FINE + 'seats-' + two(s.view.level)); }
    if (s.onShelf) { fine.push('shelf-' + two(s.view.level)); }      // 棚へ寄ったとき、待たせずに見せる
    release(fine);
    fine.forEach(function (name) { load(name, wake); });
    ['props-', 'decor-'].forEach(function (kind) {
      if (kind === 'props-' || s.view.decor.length + s.view.decorInside.length) { load('relief-' + kind + light, wake); }
    });
    [false, true].forEach(function (inside) {
      var name = backdrop(s.view.level, inside);
      if ((ART.touch || {})[name]) { load('touch-' + name, wake); }
      if ((ART.reliefs || []).indexOf(name) >= 0) { load('relief-' + name, wake); }
    });
  }

  /**
   * 売上が入ったときだけ呼ばれる。自動売上は1分ごとにまとめて、店内ではレジから、外では入口からコインが浮かぶ。
   * お客さんの会計は spot（買った人の立っている所）を渡し、その人の頭の上に1枚だけ出す。
   */
  function earn(label, spot) {
    var s = stage;
    if (!s || !s.view || reducedMotion()) { return; }
    var at = onScreen(s, spot ? project(spot[0], spot[1], 2.4) : openAir(s.view.level) ? project(-0.7, 2.7, 1.9)
      : s.mix > 0.5 ? project(2.5, 3.1, 1.6) : project(DOOR[0], DOOR[1], 2.6));
    at = [(at[0] - s.lens.x) / s.lens.w, (at[1] - s.lens.y) / s.lens.w];
    if (spot) {
      s.coins.push({ x: at[0], y: at[1], size: 52, turn: rnd(0, 8), life: 0, wait: 0 });
      if (label) { s.coins.push({ x: at[0], y: at[1] - 42, text: label, life: 0, wait: 0 }); }
      wake();
      return;
    }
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

  /** 工事中の店の絵。step は1から、進むほど形になっていく。 */
  function site(level, step) { return src('site-' + two(level) + '-' + step); }

  /** 店の絵の置き場所。 */
  function picture(level, inside) { return src(backdrop(clamp(level, 1, MAX_LEVEL), inside)); }

  window.CafeScene = {
    picture: picture,
    render: render,
    earn: earn,
    still: reducedMotion,      // 「視差効果を減らす」で、お客さんが動かない静止画になっているか
    spotlight: spotlight,
    shelf: shelf,              // 棚へ寄って見せる（やめる）
    magnification: magnification,
    travel: travel,
    depth: function () { return stage ? stage.goal + Math.log(magnification()) : 0; },
    pan: pan,
    widen: widen,
    poke: poke,                // 押された所の物を動かす・人を喋らせる
    touchable: touchable,
    propOf: propOf,
    icon: icon,
    networkMap: networkMap,
    thumb: thumb,
    site: site,
    maxLevel: MAX_LEVEL,
    // 検査用（tools/check-cafe-scene.js）
    redraw: function () {          // いまの姿のまま、全体を描き直す。その前に何か所を描き直していたかを返す（-1 は全体）
      var was = stage.partial;
      stage.drawn = null;
      stills = null;
      draw();
      return was;
    },
    propsFor: propsFor,
    goodsFor: goodsFor,
    shelved: shelved,
    shelfView: function () {        // 棚へどこまで寄ったか・棚の範囲と並んでいる品の位置（画面の座標）
      var s = stage;
      var b = s && s.view && (ART.shelves || {})[s.view.level];
      if (!b) { return null; }
      var box = s.canvas.getBoundingClientRect();
      var from = onCanvas(s, box.left, box.top);
      var on = function (x, y) {
        var at = toStage(s, x, y);
        return [box.left + (at[0] - from.x) * from.k, box.top + (at[1] - from.y) * from.k];
      };
      return {
        near: s.near.at, from: on(b[3] + EDGE[0], b[4] + EDGE[1]), to: on(b[3] + b[5] - EDGE[0], b[4] + b[6] - EDGE[1]), foot: on(b[0], b[1]),
        close: !!pic('shelf-' + two(s.view.level)),
        goods: s.goods.map(function (name) {
          var g = shelved(name, lightOf(s.view.level), s.view.level);
          var at = on(g.x + g.w * 0.42, g.y + g.h / 2);
          return { name: name, x: at[0], y: at[1], shaking: jolting(s, name), born: s.born[name] != null };
        })
      };
    },
    placed: placed,
    lightOf: lightOf,
    networkStage: networkStage,
    project: project,
    entry: entry,
    crowd: newCrowd,
    stepCrowd: stepCrowd,
    fromStreet: fromStreet,
    indoors: indoors,
    folk: function () {        // いま見えている人と、押す所（画面の座標）
      var s = stage;
      if (!s || !s.view) { return []; }
      var box = s.canvas.getBoundingClientRect();
      var from = onCanvas(s, box.left, box.top);
      return folkIn(s).map(function (p) {
        var at = toStage(s, p.x, p.y - p.tall * p.k * 0.6);
        return { key: p.key, look: p.look, doing: doingOf(s, p), x: box.left + (at[0] - from.x) * from.k, y: box.top + (at[1] - from.y) * from.k };
      });
    },
    at: function (x, y) {      // その点を押すと誰（何）が答えるか
      var hit = stage && stage.view ? under(stage, x, y) : null;
      return !hit ? null : hit.person ? hit.person.key : hit.prop || hit.good || (hit.spot ? hit.spot.key : hit.shelf ? 'shelf' : 'car');
    },
    walkers: function () { return stage ? stage.crowd.people : []; },      // 動く人（folk の key は 'm' + id）
    cars: function () { return stage ? stage.cars.map(function (m) { return { way: m.dist, x: m.x, y: m.y }; }) : []; },       // 走っている車
    gear: function () {        // いま並んでいる品（左右に分かれた飾りは、1つずつ）と、押す所（画面の座標）、揺れているか
      var s = stage;
      if (!s || !s.view) { return []; }
      var box = s.canvas.getBoundingClientRect();
      var from = onCanvas(s, box.left, box.top);
      return [].concat.apply([], s.props.map(function (name) {
        var spot = placed(name, lightOf(s.view.level), s.view.level);
        var body = spot && bodyOf(name, s);
        return !body ? [] : body.parts.map(function (p) {
          var on = body.solid.indexOf(1, Math.round(p.y + p.h / 2) * body.wide + p.x);
          while (body.solid[on + 1] && on % body.wide < p.x + p.w / 2) { on++; }
          var at = toStage(s, spot.x + on % body.wide, spot.y + Math.floor(on / body.wide));
          return { name: name, key: p.key, shaking: jolting(s, p.key), x: box.left + (at[0] - from.x) * from.k, y: box.top + (at[1] - from.y) * from.k };
        });
      }));
    },
    spots: function () {       // 絵に描き込まれた、押すと動く物と、押す所（画面の座標）、いま動いているか
      var s = stage;
      if (!s || !s.view) { return []; }
      var box = s.canvas.getBoundingClientRect();
      var from = onCanvas(s, box.left, box.top);
      return spotsOf(s, sideOf(s)).map(function (o) {
        var p = o.core();
        var at = p && toStage(s, p[0], p[1]);
        return at && { key: o.key, kind: o.kind, moving: stirring(s, o), x: box.left + (at[0] - from.x) * from.k, y: box.top + (at[1] - from.y) * from.k };
      }).filter(Boolean);
    },
    castNames: castNames,
    gapOf: gapOf,
    tracks: TRACKS,
    itemProps: ITEM_PROPS, interior: INTERIOR, staffed: STAFFED, stir: STIR
  };
})();
