#!/usr/bin/env node
/* カフェの絵の素材と、買った設備の並び方を外部ライブラリなしで検査する。
   絵そのものは tools/cafe-art で描いた画像なので、ここでは「欠けていないか」
   「買うたびに店内が変わるか」「重ねる位置が画像と合っているか」を見る。
   ブラウザでの見え方は check-cafe-ui.sh が受け持つ。 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.resolve(__dirname, '..');
var art = path.join(root, 'web/cafe');
var LIGHTS = ['day', 'dusk', 'night', 'space'];

var context = { window: {}, document: { addEventListener: function () {} } };
vm.runInNewContext(fs.readFileSync(path.join(art, 'art.js'), 'utf8'), context);
vm.runInNewContext(fs.readFileSync(path.join(root, 'web/cafe-scene.js'), 'utf8'), context);
var scene = context.window.CafeScene;
var index = context.window.CAFE_ART;

function ok(label, condition) {
  if (!condition) { throw new Error('NG ' + label); }
  console.log('OK  ' + label);
}
function two(n) { return (n < 10 ? '0' : '') + n; }

/** WebPの縦横を頭の数十バイトから読む（VP8 / VP8L / VP8X）。 */
function size(name) {
  var b = fs.readFileSync(path.join(art, name + '.webp'));
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') { throw new Error('WebPではありません: ' + name); }
  var kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') { return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]; }
  if (kind === 'VP8L') {
    var v = b.readUInt32LE(21);
    return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
  }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}
function is(name, w, h) {
  var s = size(name);
  return s[0] === w && s[1] === h;
}

// ---- 素材がそろっていること
// 寄ったときに使う2倍の絵は、普通の絵とまったく同じ範囲でないと、差し替わった瞬間にずれて見える
for (var near = 1; near <= scene.maxLevel; near++) {
  var sheet = size('front-' + two(near));
  ok('ランク' + near + 'の店・店内・家具に、2倍の細かさの絵がある', is('2x/shop-' + two(near), 3840, 2160)
    && (near === 1 || is('2x/room-' + two(near), 3840, 2160)) && is('2x/front-' + two(near), sheet[0] * 2, sheet[1] * 2));
}
// 影を柵や家具の形に沿って曲げるための、画素ごとの高さの絵。元の絵と1画素でもずれると影が物から外れる
ok('すべての外観と店内・設備・飾りに、影を曲げるための高さの絵がある', index.reliefs.length === scene.maxLevel * 2 - 1 + LIGHTS.length * 2
  && index.reliefs.every(function (name) { var s = size(name); return is('relief-' + name, s[0], s[1]); }));
ok('高さの目盛りが、描く側と画面側で同じ', (function () {
  var read = function (file, pattern) { return pattern.exec(fs.readFileSync(path.join(__dirname, file), 'utf8'))[1]; };
  return read('cafe-art/render.py', /^RISE = (\d+)/m) === read('../web/cafe-scene.js', /var LEVEL = (\d+);/);
})());
['props', 'decor'].forEach(function (kind) {
  LIGHTS.forEach(function (light) {
    var all = index[kind][light];
    ok(kind + '（' + light + '）の' + Object.keys(all).length + '品すべてに、2倍の細かさの絵がある', Object.keys(all).every(function (name) {
      return is('2x/' + kind + '-' + light + '-' + name, all[name][4] * 2, all[name][5] * 2);
    }));
  });
});
for (var level = 1; level <= scene.maxLevel; level++) {
  ok('ランク' + level + 'の外観と店内（1920×1080）と一覧用の小さな絵がある',
    is('shop-' + two(level), 1920, 1080) && (level === 1 || is('room-' + two(level), 1920, 1080)) && is('thumb-' + two(level), 480, 440));
}
for (var step = 0; step < 12; step++) {
  ok('店舗網 ' + Math.pow(2, step) + '店の絵がある', is('network-' + two(step), 960, 600));
}
for (var hall = 1; hall <= scene.maxLevel; hall++) {
  var pieces = index.fronts[hall] || [];
  var frame = size('front-' + two(hall));
  ok('ランク' + hall + 'の家具' + pieces.length + '個を切り出した絵があり、シートと舞台の中に収まる', pieces.length >= (hall === 1 ? 4 : 6) && pieces.every(function (f) {
    return f.length === 7 && f.every(isFinite) && f[4] > 0 && f[5] > 0
      && f[0] >= 0 && f[1] >= 0 && f[0] + f[4] <= frame[0] && f[1] + f[5] <= frame[1]
      && f[2] >= 0 && f[3] >= 0 && f[2] + f[4] <= 1920 && f[3] + f[5] <= 1080;
  }));
}
ok('間取りはランクごとに違う（家具の並びが同じ店が無い）', (function () {
  var seen = {};
  for (var n = 1; n <= scene.maxLevel; n++) {
    seen[index.fronts[n].map(function (f) { return f[2] + ',' + f[3]; }).join('|')] = true;
  }
  return Object.keys(seen).length === scene.maxLevel;
})());
ok('コインが8コマ', is('coin', 768, 96));
LIGHTS.forEach(function (light) {
  var space = light === 'space';
  ok(light + 'の人・影・車のシートの大きさが切り出し方と合う',
    Array.from({ length: space ? 4 : 8 }).every(function (_, k) {      // 人は1人1枚（全員を1枚にすると、描くたびに大きな絵が要って重い）
      return is('people-' + light + '-' + k, 126 * 13, 204 * 6) && is('carry-' + light + '-' + k, 126 * 13, 204 * 6) && is('sitters-' + light + '-' + k, 126 * 28, 204 * 2);
    }) && is('shades-' + light, 150 * 26, 54 * (space ? 12 : 24))
      && is('cars-' + light, 320 * 4, 250 * (space ? 3 : 5)) && (space || is('carshades-' + light, 240 * 4, 130 * 5)));
});

for (var cast = 1; cast <= scene.maxLevel; cast++) {
  var needed = scene.castNames(cast);
  ok('ランク' + cast + 'で、人を出す前に影・体・カップ・席の絵を全部読み込む（' + needed.length + '枚）', needed.every(function (name) { return size(name)[0] > 0; })
    && ['shades-', 'people-', 'carry-', 'sitters-'].every(function (kind) { return needed.some(function (name) { return name.indexOf(kind) === 0; }); }));
}
ok('宇宙の転送ゲートの絵がある', is('gate-space', 220 * 2, 250));

// ---- 小物: 系統のどの段階で並ぶ物も、4つの光すべてにあり、シートからはみ出さないこと
var names = {};
var tracks = Object.keys(scene.tracks);
tracks.forEach(function (track) { scene.tracks[track].forEach(function (name) { names[name] = true; }); });
scene.interior.forEach(function (name) { names[name] = true; });
LIGHTS.forEach(function (light) {
  var sheet = size('props-' + light);
  ok(light + 'の小物が全部あり、シートと舞台の中に収まる', Object.keys(names).every(function (name) {
    var b = index.props[light][name];
    return b && b.length === 7 && b.every(isFinite) && b[4] > 0 && b[5] > 0
      && b[0] >= 0 && b[1] >= 0 && b[0] + b[4] <= sheet[0] && b[1] + b[5] <= sheet[1]
      && b[2] >= -2 && b[3] >= -2 && b[2] + b[4] <= 1922 && b[3] + b[5] <= 1082;
  }));
});

/* 小物の絵は「足元の座標」を画像側（Python）が計算して持っている。
   画面側の式（project）とずれると、人だけが店からずれて歩くことになる。 */
ok('画面側の投影が、絵を描いたカメラと一致する',
  Math.abs(scene.project(-1.75, -3.7)[1] - index.props.day.menuboard[6]) <= 1
  && Math.abs(scene.project(4.2, 2.9)[1] - index.props.day.kiosk[6]) <= 1);

// ---- 外から店内へ近づいても、建物の広さが街に対して変わらないこと
/* 店内の絵は、外観と同じ街を nearer() の倍率で大きくして描いてある。画面側が同じ値で近づかないと、
   入った瞬間に建物だけが膨らんで見える（利用者の指摘）。値の写しは art.js の enter が持つ。 */
var renderer = fs.readFileSync(path.join(root, 'tools/cafe-art/render.py'), 'utf8');
ok('店内の街を外観と同じ倍率で大きくして描いている（この検査の前提）', /\n +bring_nearer\(n\)\n +rooms\.room\(n, g\)/.test(renderer));
for (var rank = 1; rank <= scene.maxLevel; rank++) {
  var enter = index.enter[rank];
  var e = scene.entry(rank);
  var here = scene.project(2.3, -2.3, 0);
  var there = scene.project(enter[0] * 2.3 + enter[1], enter[0] * -2.3 + enter[2], 0);
  var still = [e[1] / (1 - e[0]), e[2] / (1 - e[0])];
  ok('ランク' + rank + 'は、外観を' + enter[0] + '倍に近づくと店内の絵にぴったり重なる',
    Math.abs(e[0] * here[0] + e[1] - there[0]) < 0.01 && Math.abs(e[0] * here[1] + e[2] - there[1]) < 0.01
    && (rank === 1 ? enter.join() === '1,0,0'
      : enter[0] > 1.3 && enter[0] < 2.2 && still[0] > 0 && still[0] < 1920 && still[1] > 0 && still[1] < 1080));
}

// ---- 屋台（ランク1）は、外観と客席で配置が変わらないこと
/* 別々の絵だったころは、切り替えた途端に荷車も席も動いて見えた（利用者の指摘）。
   同じ1枚の絵に、同じ物を同じ場所で重ねていれば、食い違いようがない。 */
(function () {
  function stall(inside) {
    return { level: 1, inside: inside, interior: 3, tiers: { sales: 1, cups: 1, chapter: 2, tips: 1, review: 2, auto: 1 },
      decor: ['boardsign', 'woodbench'], decorInside: ['painting', 'striperug'] };
  }
  var out = scene.propsFor(stall(false));
  ok('屋台は外観も客席も同じ1枚の絵で、設備と飾りが両方に同じだけ出る',
    scene.picture(1, true) === scene.picture(1, false) && scene.picture(2, true) !== scene.picture(2, false)
    && !fs.existsSync(path.join(art, 'room-01.webp'))
    && out.join() === scene.propsFor(stall(true)).join()
    && ['mat', 'mugs', 'boardsign', 'painting', 'striperug', 'pots'].every(function (name) { return out.indexOf(name) >= 0; }));
  ok('屋台の敷物とフロアの飾りも、舞台の中に収まる', ['striperug', 'persian', 'starrug', 'gramophone', 'aquarium', 'grandpiano', 'mat'].every(function (name) {
    var b = scene.placed(name, 'day', 1);
    return b.x >= 0 && b.y >= 0 && b.x + b.w <= 1920 && b.y + b.h <= 1080;
  }));
})();

// ---- 買うたびに店内が変わり、店の外も育つこと
function shown(tiers) {   // 店内に立つ設備
  return scene.propsFor({ level: 8, inside: true, interior: 8, tiers: tiers }).slice().sort().join(',');
}
function facade(interior) {   // 店の外の飾り
  return scene.propsFor({ level: 8, interior: interior, tiers: { sales: 16, cups: 16 } }).join(',');
}
ok('何も買っていなければ、店内の設備も外の飾りも無い', shown({}) === '' && facade(0) === '');
scene.interior.forEach(function (name, i) {
  ok('内装 ' + (i + 1) + '段目で店の外に' + name + 'が加わり、設備は外に出ない', facade(i + 1) === scene.interior.slice(0, i + 1).join(','));
});
/* 全部を並べるとごちゃつくので、1系統に出すのはいまのランクの1点だけ。前の品と入れ替わる。 */
function only(track, tier) {
  var tiers = {};
  tiers[track] = tier;
  return shown(tiers);
}
tracks.forEach(function (track) {
  var list = scene.tracks[track];
  ok(track + 'は16ランクすべてで1点だけが立ち、買うたびに入れ替わる',
    list.length === 16 && list.every(function (name, i) { return only(track, i + 1) === name; }));
  // シートの上では系統ごとに1か所。奥行きの基準点が全ランクで同じことで確かめる（入口に敷くマットだけは別）
  ok(track + 'のシートの位置がそろっていて、店の間取りに合わせて動かせる', LIGHTS.every(function (light) {
    return new Set(list.filter(function (name) { return name !== 'mat'; })
      .map(function (name) { return index.props[light][name][6]; })).size === 1;
  }));
  ok(track + 'は小さすぎず大きすぎない（昼の絵で長い辺が120〜420）', list.every(function (name) {
    var b = index.props.day[name];
    return Math.max(b[4], b[5]) >= 120 && Math.max(b[4], b[5]) <= 420;
  }));
});
tracks.forEach(function (track) {
  ok(track + 'は、どのランクの間取りでも舞台の中に立つ', scene.tracks[track].every(function (name) {
    for (var n = 1; n <= scene.maxLevel; n++) {
      var b = scene.placed(name, scene.lightOf(n), n);
      if (b.x < -2 || b.y < -2 || b.x + b.w > 1922 || b.y + b.h > 1082) { return false; }
    }
    return true;
  }));
});
ok('入口の敷物は、間取りが変わっても入口から動かない（入口の無い屋台だけは荷車の前）', (function () {
  if (scene.placed('mat', 'day', 1).y >= index.props.day.mat[3]) { return false; }
  for (var n = 2; n <= 5; n++) {
    if (scene.placed('mat', 'day', n).x !== index.props.day.mat[2] || scene.placed('mat', 'day', n).y !== index.props.day.mat[3]) { return false; }
  }
  return true;
})());
var full = shown({ sales: 16, cups: 16, chapter: 16, tips: 16, review: 16, auto: 16 }).split(',');
ok('最後まで買っても、設備は1系統1点の計6点', full.length === 6 && tracks.length === 6);

// ---- 買った設備そのものが店内に出ること。スペシャルアイテムは床に置かず、店の中の棚に並べる
var catalog = fs.readFileSync(path.join(root, 'src/main/java/jq/progress/CafeCatalog.java'), 'utf8');
function listed(pattern) {
  var found = [];
  var match;
  while ((match = pattern.exec(catalog))) { found.push(match); }
  return found;
}
var gear = listed(/new CafeUpgrade\("\w+", "([^"]+)", "[^"]+",\s*"[^"]*", (?:[\d_]+L|[\d.]+e\d+), (\d+), "(\w+)"/g)
  .map(function (m) { return { name: m[1], tier: Number(m[2]), track: m[3] }; })
  .concat(listed(/new CafeAutomation\("\w+", "([^"]+)", "[^"]+",\s*"[^"]*", (?:[\d_]+L|[\d.]+e\d+), (\d+),/g)
    .map(function (m) { return { name: m[1], tier: Number(m[2]), track: 'auto' }; }));
ok('設備80種と自動営業16種を全部読めた（この検査の前提）', gear.length === 96);
var used = {};
gear.forEach(function (each) {
  var prop = scene.propOf(each.track, { tier: each.tier });
  var tiers = {};
  tiers[each.track] = each.tier;
  ok('「' + each.name + '」を買うと、その物が店内に出て、買い物の画面にも同じ絵が出る（' + prop + '）',
    !!prop && !used[prop] && shown(tiers).split(',').indexOf(prop) >= 0 && /^<i class="cafe-icon"/.test(scene.icon(prop)));
  used[prop] = true;
});
var itemIds = listed(/new CafeItem\("(\w+)", "([^"]+)"/g).map(function (m) { return m[1]; });
ok('スペシャルアイテムを30種とも読めた（この検査の前提）', itemIds.length === 30);
itemIds.forEach(function (id) {
  var prop = scene.propOf('item', { id: id });
  ok('アイテム ' + id + ' の絵があり、持っているときだけ棚に並ぶ（' + prop + '）',
    !!prop && !used[prop] && scene.icon(prop) !== '' && !names[prop]
    && scene.goodsFor({ items: [id] }).join() === prop && scene.goodsFor({ items: [] }).length === 0);
  used[prop] = true;
});
ok('アイテムの絵の対応表に、実在しないアイテムのidが無い',
  Object.keys(scene.itemProps).every(function (id) { return itemIds.indexOf(id) >= 0; }));
// ---- コレクション棚。品の絵は棚の足元から測った所に重ねるので、棚や升とずれると宙に浮いて見える
var goodNames = itemIds.map(function (id) { return scene.itemProps[id]; });
LIGHTS.forEach(function (light) {
  var sheet = size('goods-' + light);
  ok(light + 'の棚の品が30種ともあり、シートに収まる', goodNames.every(function (name) {
    var g = index.goods[light][name];
    return g && g.length === 6 && g.every(isFinite) && g[0] >= 0 && g[1] >= 0 && g[0] + g[4] * 5 <= sheet[0] && g[1] + g[5] * 5 <= sheet[1];
  }));
});
ok('棚の品は、左上から右へ・上の段から下の段へ、アイテムの一覧と同じ順に並ぶ', LIGHTS.every(function (light) {
  return goodNames.slice(0, 25).every(function (name, i) {
    var g = index.goods[light][name];
    var left = i % 5 && index.goods[light][goodNames[i - 1]];
    var above = i >= 5 && index.goods[light][goodNames[i - 5]];
    return (!left || g[2] + g[4] / 2 > left[2] + left[4] / 2) && (!above || g[3] + g[5] / 2 > above[3] + above[5] / 2 + 15);
  });
}));
ok('25個で埋まる棚の、いちばん上の板に、管制塔・設計図・盾・「Javaマイスターの王冠」・「感謝の手紙」が並ぶ', goodNames.slice(25).join() === 'ctltower,blueprint,appshield,crown,thanks' && LIGHTS.every(function (light) {
  var foot = function (name) { var g = index.goods[light][name]; return g[3] + g[5]; };
  // 棚は斜めに見えるので、真下の列（3列目と4列目）の品と比べる
  return [0, 5, 10, 15, 20].every(function (row) { return foot('crown') < foot(goodNames[row + 2]) - 15 && foot('thanks') < foot(goodNames[row + 3]) - 15; })
    && index.goods[light].crown[2] < index.goods[light].thanks[2];
}));
for (var shop = 1; shop <= scene.maxLevel; shop++) {
  var s = index.shelves[shop];
  var piece = index.fronts[shop].filter(function (f) { return f[6] === s[2] && f[2] < s[0] && f[2] + f[4] > s[0]; });
  ok('ランク' + shop + 'の店に棚が1つ立ち、寄ったときの絵があって、30種の品がすべて棚の中に収まる', piece.length === 1
    && Math.abs(size('shelf-' + two(shop))[0] - s[5] * 5) <= 1 && Math.abs(size('shelf-' + two(shop))[1] - s[6] * 5) <= 1 && s[3] >= 0 && s[4] >= 0 && s[3] + s[5] <= 1920 && s[4] + s[6] <= 1080
    && goodNames.every(function (name) {
      var g = scene.shelved(name, scene.lightOf(shop), shop);
      var p = piece[0];
      return g.x >= p[2] - 8 && g.y >= p[3] && g.x + g.w <= p[2] + p[4] + 8 && g.y + g.h <= p[3] + p[5] + 2;
    }));
}
ok('品物の絵のシートが、並びの数と合う', is('icons', 160 * 8, 160 * Math.ceil(index.icons.length / 8)));
ok('品物の絵のシートに、使わない品が混ざっていない', index.icons.every(function (name) { return used[name]; }));
ok('光ごとのシートに、使わない小物が混ざっていない', LIGHTS.every(function (light) {
  return Object.keys(index.props[light]).every(function (name) { return names[name]; });
}));
ok('絵の無い品（後から足した品など）は空で返し、画面が絵文字へ戻せる',
  scene.icon(scene.propOf('sales', { tier: 99 })) === '' && scene.icon(scene.propOf('item', { id: 'no_such_item' })) === '');

// ---- 買って置く飾り: すべてに4つの光の絵があり、置く側（店内か店の外）にだけ出ること
var decor = listed(/new CafeDecor\("(\w+)", "([^"]+)", "[^"]+", "[^"]*", [\d_.e]+L?, "(\w+)"(?:, true)?\)/g)
  .map(function (m) { return { id: m[1], name: m[2], slot: m[3] }; });
var slots = {};
decor.forEach(function (each) { (slots[each.slot] = slots[each.slot] || []).push(each.id); });
var inner = {};
listed(/DECOR_SLOTS\.put\("(\w+)", new DecorSlot\("[^"]+", (true|false)\)/g).forEach(function (m) { inner[m[1]] = m[2] === 'true'; });
ok('飾りを店内3か所・店の外3か所に4種ずつ読めた（この検査の前提）', decor.length === 24
  && Object.keys(inner).filter(function (slot) { return inner[slot]; }).length === 3
  && Object.keys(slots).length === 6 && Object.keys(slots).every(function (slot) { return slot in inner; }) && Object.keys(slots).every(function (slot) { return slots[slot].length === 4; }));
ok('飾りの絵のシートが、並びの数と合う', index.decorIcons.length === decor.length
  && is('decor-icons', 160 * 8, 160 * Math.ceil(decor.length / 8)));
decor.forEach(function (each) {
  var here = inner[each.slot];
  var view = here ? { decorInside: [each.id] } : { decor: [each.id] };
  ok('「' + each.name + '」は' + (here ? '店内' : '店の外') + 'にだけ出て、買い物の画面にも同じ絵が出る',
    scene.propsFor(Object.assign({ level: 4, inside: here }, view)).join() === each.id
    && scene.propsFor(Object.assign({ level: 4, inside: !here }, view)).length === 0
    && !names[each.id] && /decor-icons/.test(scene.icon(each.id)));
});
LIGHTS.forEach(function (light) {
  var sheet = size('decor-' + light);
  ok(light + 'の飾りが全部あり、シートと舞台の中に収まる', Object.keys(index.decor[light]).length === decor.length
    && decor.every(function (each) {
      var b = index.decor[light][each.id];
      return b && b.length === 7 && b[0] + b[4] <= sheet[0] && b[1] + b[5] <= sheet[1]
        && b[2] >= 0 && b[3] >= 0 && b[2] + b[4] <= 1920 && b[3] + b[5] <= 1080;
    }));
});
ok('同じ場所の飾りは同じ所に立つ', Object.keys(slots).every(function (slot) {
  return new Set(slots[slot].map(function (id) { return index.decor.day[id][6]; })).size === 1;
}));

// ---- 歩く人: 体が重ならず、何もない所で現れたり消えたりしないこと（利用者の指摘）
/* 全ランクの外観と店内で、人の流れを実際に動かして見る。乱数は毎回同じ並びにして、
   通ったり落ちたりしないようにする。 */
var dice = 20261227;
vm.runInContext('Math', context).random = function () {
  dice = dice * 16807 % 2147483647;
  return dice / 2147483647;
};
/** 人が出入りしてよい所か: 画面の外・扉の奥（閉まった扉の向こうか、開いた扉から見えない所）・転送ゲートの膜の向こう。 */
function hidden(crowd, m) {
  var at = scene.project(m.x, m.y, 0);
  var gate = crowd.road.gate;
  return m.fade < 0.1 || at[0] < -45 || at[0] > 1965 || at[1] > 1080 + 118
    || (!!crowd.road.door && Math.abs(m.x + m.y) < 1 && m.x - m.y < (crowd.door < 0.2 ? 2.9 : 2.1))
    || (!!gate && (m.x < gate.x - 0.7 || m.y > gate.y + 0.7));
}
for (var store = 1; store <= scene.maxLevel; store++) {
  [false, true].forEach(function (inside) {
    if (inside && store === 1) { return; }      // 屋台は外も中も同じ1枚
    // 同じ1組の人たちを、外観と店内のそれぞれの絵の座標で見る。見ている側に合わせて、歩道の人の速さも変わる
    var crowd = scene.crowd(store, store >= 12 ? 8 : 12);
    crowd.watched = inside || store === 1;
    if (!crowd.watched) { crowd.tall = crowd.road.big; }
    var seen = function () { return inside ? crowd : scene.fromStreet(crowd); };
    var people = function () { return seen().people.map(function (m) { return { id: m.id, x: m.x, y: m.y, sit: m.sit, stairs: m.stairs, fade: m.fade }; }); };
    var closest = 9;
    var popped = 0;
    var jumped = 0;
    var longest = 0;
    var passed = 0;
    var stuck = {};
    var astray = 0;
    var unseen = 0;
    var shut = 0;
    var sales = [];
    var odd = 0;
    for (var time = 0; time < 120; time += 0.05) {
      var before = people();
      scene.stepCrowd(crowd, 0.05);
      if (crowd.sold) { sales.push(time); if (!crowd.sold.visitor) { odd++; } }
      var now = people();
      before.forEach(function (b) {
        var m = now.filter(function (o) { return o.id === b.id; })[0];
        if (!m) { passed++; if (!hidden(seen(), b)) { popped++; } return; }
        if (Math.abs(m.x - b.x) + Math.abs(m.y - b.y) > 0.16) { jumped++; }
      });
      crowd.people.forEach(function (m) {
        stuck[m.id] = m.v < 0.05 && !(m.wait > 0) && !m.sit ? (stuck[m.id] || 0) + 0.05 : 0;
        longest = Math.max(longest, stuck[m.id]);
      });
      if (store > 1 && crowd.people.some(function (m) {
        return m.v < 0.05 && !m.sit && m.lock && !m.lock.past && Math.abs(m.x + m.y) < 2.2 && m.x - m.y > 11.2 && m.x - m.y < 15;
      })) { shut += 0.05; }
      // 外観に出てよいのは、歩道と、扉へ続くまっすぐな道にいる人だけ。そこにいる人は、必ず描かれること（利用者の指摘）
      if (!inside && store > 1) {
        now.forEach(function (m) {
          var front = Math.abs(m.x + m.y) < 1 && m.x - m.y > 0.9;
          var near = Math.abs(m.x + m.y) < 1.4 && m.x - m.y > 2.9;
          if (m.sit ? !scene.indoors(seen(), m) : !(front || near || Math.max(m.x, -m.y) > 5.6)) { astray++; }
          if (scene.indoors(seen(), m) && !(front && m.x - m.y < 3.1)) { unseen++; }
        });
      }
      var afoot = now.filter(function (m) { return !(m.sit && m.sit.phase === 'on'); });      // 席に着いた人は、通り道の外にいる
      afoot.forEach(function (m, i) {
        if (!before.some(function (b) { return b.id === m.id; }) && !hidden(seen(), m)) { popped++; }
        afoot.slice(0, i).forEach(function (o) { closest = Math.min(closest, scene.gapOf(m.x, m.y, o.x, o.y)); });
      });
    }
    ok('ランク' + store + 'の' + (inside ? '店内' : '外') + 'を歩く人は重ならず（最も近くて' + closest.toFixed(2) + '）、途中で現れたり消えたりしない',
      closest >= (inside || store === 1 ? 0.5 : 0.42) && popped === 0 && jumped === 0 && passed > 0);
    if (!inside && store > 1) {
      ok('ランク' + store + 'の外観には、歩道と店の正面にいる人だけが出て、歩いている途中で消えない', astray === 0 && unseen === 0);
    }
    if (store > 1) {
      ok('ランク' + store + 'の' + (inside ? '店内' : '外') + 'で、注文を待つ人は店に入って並ぶ（扉の前に立つのは2分のうち' + shut.toFixed(0) + '秒）', shut < 20);
    }
    // サーバは2秒より速い会計に払わないので、それより詰まるとコインの出ない人ができる
    ok('ランク' + store + 'の' + (inside ? '店内' : '外') + 'の会計は、買いに来た人だけが、2秒以上の間を空けてする（2分で' + sales.length + '人）',
      odd === 0 && sales.every(function (at, i) { return !i || at - sales[i - 1] > 2; }));
    ok('ランク' + store + 'の' + (inside ? '店内' : '外') + 'で、人が待ち合ったまま動けなくならない（最も長い待ちで' + longest.toFixed(0) + '秒）', longest < 45);      // 固まると、待ちが延び続ける
  });
}
// ---- 席の客: 店に来た人がコーヒーを買ってから空いた席に座り、しばらくして帰ること（利用者の要望）
ok('どの店にも、客の入れ替わる席がある', Object.keys(index.seats).length === scene.maxLevel);
Object.keys(index.seats).forEach(function (n) {
  var list = index.seats[n];
  var sheet = size('seats-' + two(n));
  ok('ランク' + n + 'の入れ替わる席' + list.length + 'つの絵があり、席は店の中にあって、椅子の横からすぐ座れる',
    is('2x/seats-' + two(n), sheet[0] * 2, sheet[1] * 2) && list.every(function (q) {
      var spot = q[10][q[10].length - 1];
      return q[0] >= 0 && q[1] >= 0 && q[0] + q[4] <= sheet[0] && q[1] + q[5] <= sheet[1] && q[6] < index.fronts[n].length
        && Math.abs(q[7]) < 5.6 && Math.abs(q[8]) < 5.6 && q[9] >= 0 && q[9] < 8
        && Math.sqrt(Math.pow(spot[0] - q[7], 2) + Math.pow(spot[1] - q[8], 2)) < 0.95;
    }));
  var room = scene.crowd(Number(n), 8);
  var bought = {};
  var dry = 0;
  room.people.forEach(function (m) { bought[m.id] = m.cup; });      // 見始める前に注文を済ませた人
  var sat = 0;
  var left = 0;
  var full = 0;
  var phase = {};
  var busy = 0;
  for (var t = 0; t < 1200; t += 0.1) {
    scene.stepCrowd(room, 0.1);
    room.people.forEach(function (m) {
      var now = m.sit ? m.sit.phase : '';
      if (m.ordering) { bought[m.id] = true; }
      if (now === 'down' && !phase[m.id] && !(bought[m.id] && m.cup)) { dry++; }
      if (now === 'up' && m.cup) { dry++; }
      if (phase[m.id] === 'down' && now === 'on') { sat++; }
      if (phase[m.id] === 'on' && now === 'up') { left++; }
      phase[m.id] = now;
    });
    var taken = room.seats.filter(function (q) { return q.by; });
    if (taken.length === list.length) { full++; }
    if (taken.some(function (q) { return room.people.indexOf(q.by) < 0; })) { full = 1e9; }
    busy += taken.length * 0.1;
  }
  ok('ランク' + n + 'の席の客が入れ替わる（20分で' + sat + '人が座り、' + left + '人が帰る。平均' + (busy / 1200).toFixed(1) + '席が埋まり、満席にはならない）',
    sat >= Math.min(10, list.length) && left >= Math.min(10, list.length) && full === 0 && busy / 1200 > list.length * 0.35);
  ok('ランク' + n + 'で席に着く人は、必ず先に注文し、カップを持って座り、手ぶらで立つ', dry === 0);
});
ok('扉のある店の扉の位置が、入口の上にある', (function () {
  for (var n = 2; n <= scene.maxLevel; n++) {
    var d = index.doors[n];
    var foot = scene.project(1.45, -1.45, 0.08);
    if (!d || Math.abs((d[0] + d[2]) / 2 - foot[0]) > 1 || Math.abs(d[3] - foot[1]) > 8 || d[3] - d[1] < 120) { return false; }
  }
  return !index.doors[1];
})());
/* 店の絵から扉を切り取って回すと、ガラス越しの店内まで扉に張り付いて動く（利用者の指摘）。入口と板は、別の絵を使う。 */
ok('扉のある店に、入口の奥の店内と扉の板の絵があり、扉がその中に収まる', Object.keys(index.doors).every(function (n) {
  var d = index.doors[n];
  return is('door-' + ('0' + n).slice(-2), d[7] * 2, d[8] * 4)
    && d[5] <= d[0] && d[6] <= d[1] && d[5] + d[7] >= d[2] && d[6] + d[8] >= d[3];
}));
/* 絵の歩幅と、画面で進む距離が違うと、足が地面を滑って見える。 */
var figures = fs.readFileSync(path.join(root, 'tools/cafe-art/people.py'), 'utf8');
var gait = /STEP, STANCE = ([\d.]+), ([\d.]+)/.exec(figures);
var walk = fs.readFileSync(path.join(root, 'web/cafe-scene.js'), 'utf8');
ok('人の絵の歩幅とコマ数が、画面側と一致する',
  Math.abs(gait[1] / gait[2] - Number(/var STRIDE = ([\d.]+)/.exec(walk)[1])) < 0.01
  && /FRAMES = (\d+)/.exec(figures)[1] === /var WALK_FRAMES = (\d+)/.exec(walk)[1]);

// ---- 光と店舗網
ok('★で開く16ランクは 昼 → 夕 → 夜 → 宇宙 と進み、全問制覇のあとの店は、新しい星の夕方から始まる', (function () {
  var last = 0;
  if (scene.lightOf(17) !== 'dusk') { return false; }
  for (var n = 1; n <= 16; n++) {
    var at = LIGHTS.indexOf(scene.lightOf(n));
    if (at < last) { return false; }
    last = at;
  }
  return last === 3;
})());
ok('店舗数 1・2・4・…・2048 が12枚の絵に1対1で対応する', [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048]
  .every(function (count, i) { return scene.networkStage(count) === i; })
  && scene.networkStage(3) === 1 && scene.networkStage(99999) === 11);
ok('店舗網の絵を1枚の画像で返す', /^<img class="csn-img[^>]+network-05\.webp\?v=/.test(scene.networkMap({ storeCount: 40 })));

// ---- 押すと喋る・揺れる
/* 人は押しても動かさない。店の人が描かれた設備を揺らすと、その人まで揺れる。 */
ok('店の人が描かれた設備は、どれも揺らさない物に入っている', (function () {
  var drawn = [];
  ['props', 'indoor', 'grand'].forEach(function (file) {
    fs.readFileSync(path.join(__dirname, 'cafe-art', file + '.py'), 'utf8').split(/^def /m).slice(1).forEach(function (body) {
      var name = /^\w+/.exec(body)[0];
      if (name !== 'staff' && /\b(staff|person|astronaut)\(/.test(body)) { drawn.push(name); }
    });
  });
  return drawn.sort().join() === scene.staffed.slice().sort().join();
})());
/* 店の絵に描き込まれた木や街灯は、形を切り抜いた絵（touch-…）が無いか、位置がずれていると、押しても応えないか関係ない所が揺れる。 */
ok('絵に描き込まれた木や街灯の形が全部の外観にあり、切り抜きの絵にも舞台にも収まる', (function () {
  for (var n = 1; n <= scene.maxLevel; n++) {
    var rows = index.touch['shop-' + two(n)] || [];
    if (!rows.some(function (r) { return r[0] === 'tree'; })) { return false; }
  }
  return Object.keys(index.touch).every(function (name) {
    var s = size('touch-' + name);
    return index.touch[name].every(function (r) {
      return scene.stir[r[0]] > 0 && r[1] >= 0 && r[2] >= 0 && r[1] + r[5] <= s[0] && r[2] + r[6] <= s[1]
        && r[3] >= 0 && r[4] >= 0 && r[3] + r[5] <= 1920 && r[4] + r[6] <= 1080;
    });
  });
})());
/* 絵に描き込まれた店の人や常連の位置は、画面では絵を見ても分からない。店内の絵がある店には、必ず注文台の店員がいる。 */
ok('絵に描き込まれた人の位置が、店の人も含めて全部の店内にあり、絵の中に収まる', (function () {
  for (var n = 1; n <= scene.maxLevel; n++) {
    var folk = index.folk[n === 1 ? 'shop-01' : 'room-' + two(n)] || [];
    if (!folk.some(function (p) { return p[3][0] === 'b'; }) || !folk.some(function (p) { return p[3][0] === 'g'; })) { return false; }
  }
  return Object.keys(index.folk).every(function (name) {
    return fs.existsSync(path.join(art, name + '.webp')) && index.folk[name].every(function (p) {
      return p[0] > 0 && p[0] < 1920 && p[1] > 0 && p[2] < 1080 && p[2] - p[1] > (/^shop-(?!01)/.test(name) ? 35 : 60) && p[2] - p[1] < 110;      // 外観の窓の奥の人は小さい
    });
  });
})());
vm.runInNewContext(fs.readFileSync(path.join(root, 'web/cafe-talk.js'), 'utf8'), context);
var talk = context.window.CafeTalk;
var lessons = {};
fs.readdirSync(path.join(root, 'content')).filter(function (f) { return /^ch.*\.json$/.test(f); }).forEach(function (f) {
  JSON.parse(fs.readFileSync(path.join(root, 'content', f), 'utf8')).lessons.forEach(function (lesson) { lessons[lesson.id] = true; });
});
ok('Javaの話は、全部が実在するレッスンに結び付いている（' + Object.keys(talk.java).length + 'レッスン）',
  Object.keys(talk.java).every(function (id) { return lessons[id] && talk.java[id].length; }));
var lines = talk.beginners.slice();
var PARTS = ['any', 'seated', 'order', 'wait', 'cup', 'leaving', 'out', 'space'];
Object.keys(talk.cast).forEach(function (look) { PARTS.forEach(function (part) { lines = lines.concat(talk.cast[look][part] || []); }); });
[talk.shop, talk.java].concat(Object.keys(talk.stage).map(function (level) { return talk.stage[level]; }), Object.keys(talk.course).map(function (id) { return talk.course[id]; }))
  .forEach(function (group) { Object.keys(group).forEach(function (key) { lines = lines.concat(group[key]); }); });
var long = lines.filter(function (text) { return !text || text.length > 40; });
var twice = lines.filter(function (text, i) { return lines.indexOf(text) !== i; });
if (long.length || twice.length) { console.log(long.concat(twice).join('\n')); }
ok('セリフはどれも40字までで、同じものが2つ無い（' + lines.length + '個）', !long.length && !twice.length);
var LOOKS_NEEDED = [0, 1, 2, 3, 4, 5, 6, 7].map(function (k) { return 'p' + k; }).concat([0, 1, 2, 3].map(function (k) { return 's' + k; }));
Object.keys(index.folk).forEach(function (name) { index.folk[name].forEach(function (p) { LOOKS_NEEDED.push(p[3]); }); });
ok('絵に出てくる人の全員に、その人のセリフがある（' + Object.keys(talk.cast).length + '人）', LOOKS_NEEDED.every(function (look) { return !!talk.cast[look]; }));
var missing = [];
for (var rank = 1; rank <= scene.maxLevel; rank++) {
  // その店に居る人 = 歩いている人（宇宙の店では宇宙服の4人）と、店の外・店内の絵に描き込まれた人
  LOOKS_NEEDED.slice(0, 12).filter(function (look) { return look[0] === (scene.lightOf(rank) === 'space' ? 's' : 'p'); })
    .concat((index.folk['shop-' + two(rank)] || []).concat(index.folk['room-' + two(rank)] || []).map(function (p) { return p[3]; }))
    .forEach(function (look) { if (!((talk.stage[rank] || {})[look] || []).length) { missing.push(rank + look); } });
}
if (missing.length) { console.log(missing.join(' ')); }
ok('どのランクの店でも、そこに居る全員に、その店を見て言うことがある', !missing.length);
var partIds = JSON.parse(fs.readFileSync(path.join(root, 'content/manifest.json'), 'utf8')).parts.map(function (part) { return part.id; });
ok('編の話が、教材の編と1対1で対応する（' + partIds.length + '編）', partIds.slice().sort().join() === Object.keys(talk.course).sort().join()
  && partIds.every(function (id) { return talk.course[id].going.length && talk.course[id].done.length; }));

/* 始めたばかり・途中・全部終えた人の3通りで確かめる。 */
function shopState(lessonIds, more) {
  return Object.assign({ level: 1, toNext: 6, gear: [], decor: [], equipped: 0, buyable: 0, cups: 0, cupsText: '0', stores: 1, storesText: '1', capped: false,
    rush: false, stars: 0, streak: 0, reviews: 0, quizzes: 0, invest: 0, chapter: '', left: 0, done: '', chapters: 0, percent: 0,
    part: '', partId: '', lastPartId: '', partsDone: 0, finished: false, lessons: lessonIds }, more || {});
}
var DOINGS = ['seated', 'ordering', 'queued', 'choosing', 'served', 'found', 'leaving', 'coming', 'passing', 'inside'];
[['始めたばかりの人', shopState([]), [1, 2]],
  ['第8章の途中の人', shopState(['1-1', '2-1', '4-1', '5-1', '6-1', '7-1', '8-1'], { gear: ['追加マグセット'], decor: ['木の看板'], equipped: 1, buyable: 2, stores: 14, storesText: '14', cups: 5e4, cupsText: '5万',
    rush: true, capped: true, toNext: 3, reviews: 4, stars: 50, streak: 5, chapters: 7, chapter: 'クラスとインスタンス',
    left: 3, done: 'メソッド', quizzes: 40, percent: 7, part: 'Java基礎編', partId: 'java-se' }), [3, 4, 5, 6]],
  ['全部終えた人', shopState(Object.keys(lessons), { toNext: 0, gear: ['星雲の焙煎機', '銀河の棚'], equipped: 9, stores: 2048, storesText: '2,048', cups: 1e9, cupsText: '10億',
    finished: true, streak: 30, reviews: 99, chapters: 71, stars: 672,
    done: '開発の全体像と工程', quizzes: 1200, invest: 5, percent: 100, lastPartId: 'business-capstone', partsDone: 8 }), [7, 8, 9, 10, 11, 12, 13, 14, 15, 16]]
].forEach(function (each) {
  var owner = {};
  Object.keys(talk.java).forEach(function (id) { talk.java[id].forEach(function (text) { owner[text] = id; }); });
  var learned = {};
  each[1].lessons.forEach(function (id) { learned[id] = true; });
  var shared = [];      // 見た目の違う2人が持っているセリフ
  var bad = [];         // 空・壊れた文・習っていないことの話
  var same = [];        // 実際に、別々の人が同じことを言った
  var stuck = [];       // 同じ人が、続けて同じことを言った
  var heard = 0;
  var count = 0;
  each[2].forEach(function (level) {
    var now = Object.assign({}, each[1], { level: level });
    var space = level > 11;
    var folk = index.folk[level === 1 ? 'shop-01' : 'room-' + two(level)];
    var has = {};
    Object.keys(talk.cast).filter(function (look) { return look[0] !== (space ? 'p' : 's'); }).forEach(function (look) {
      (look[0] === 'b' ? ['staff'] : DOINGS).forEach(function (doing) {
        var pool = talk.repertoire({ key: 'x', look: look, doing: doing, space: space, level: level }, now);
        pool.doing.concat(pool.any, pool.now, pool.java).forEach(function (text) {
          if (has[text] && has[text] !== look) { shared.push(text); }
          has[text] = look;
        });
      });
    });
    // 店をいちばん混ませて、全員を何度も押す
    var crowd = scene.crowd(level, space ? 8 : 12);
    var people = crowd.people.map(function (m) { return { key: 'm' + m.id + (space ? 's' : 'p') + m.kind, look: (space ? 's' : 'p') + m.kind }; })
      .concat(folk.map(function (p, i) { return { key: 'f1-' + i + p[3], look: p[3], doing: p[3][0] === 'b' ? 'staff' : 'seated' }; }));
    var here = people.map(function (p) { return p.key; });
    var by = {};
    var last = {};
    for (var i = 0; i < 40; i++) {
      people.forEach(function (p) {
        var text = talk.line({ key: p.key, look: p.look, here: here, alike: people.filter(function (o) { return o.look === p.look; }).length, doing: p.doing || DOINGS[Math.floor(i / 6) % DOINGS.length], space: space, level: level }, now);
        if (!text || text.length > 40 || (!owner[text] && /undefined|NaN|null|false/.test(text)) || (owner[text] && !learned[owner[text]])) { bad.push(text); }
        if (by[text] && by[text] !== p.key) { same.push(level + ': ' + text); }
        if (last[p.key] === text) { stuck.push(level + p.look + ': ' + text); }
        last[p.key] = text;
        by[text] = p.key;
        if (i < 7) { count++; heard += owner[text] ? 1 : 0; }
      });
    }
  });
  if (shared.length || bad.length || same.length || stuck.length) { console.log({ shared: shared.slice(0, 5), bad: bad.slice(0, 5), same: same.slice(0, 5), stuck: stuck.slice(0, 5) }); }
  ok(each[0] + 'の店でも必ず何か喋り、習っていないことの話はしない（Javaの話は' + Math.round(heard / count * 100) + '%）', !bad.length && (each[1].lessons.length ? heard > 0 : heard === 0));
  ok(each[0] + 'の店で、別々の人が同じセリフを言わない（同じ見た目の人どうしでも）', !shared.length && !same.length);
  ok(each[0] + 'の店で、1人が同じセリフを続けて言わない', !stuck.length);
});

/* 進み具合の話は、数や名前を埋めて文にする。値の境目を総当たりして、どの組み合わせでも読める文になり、人どうしでかぶらないことを見る。 */
(function () {
  var owners = { town: {}, space: {} };      // 街の人と宇宙の人は同じ店に居ないので、別々に見る
  var broken = [];
  var count = 0;
  var told = {};       // 「数や名前で変わる話」を、1度でも言った人
  var STEPS = { left: [0, 1, 2, 3, 4, 12], streak: [0, 3, 7, 10, 14, 30, 1000], stars: [1, 10, 30, 50, 100, 672], reviews: [0, 1, 5, 10, 672], quizzes: [0, 5, 10, 30, 1500],
    percent: [0, 1, 50, 80, 99], chapters: [0, 1, 2, 3, 5, 71], partsDone: [0, 1, 7], stores: [1, 2, 4, 8, 16, 100, 1000, 2048], level: [1, 2, 3, 4, 6, 8, 10, 16], toNext: [0, 1, 5, 60],
    cups: [0, 1000, 1e6, 1e12], equipped: [0, 1, 5, 8, 26], invest: [0, 1, 99] };
  function look(now) {
    ['town', 'space'].forEach(function (place) {
      var owner = owners[place];
      Object.keys(talk.cast).filter(function (who) { return who[0] !== (place === 'space' ? 'p' : 's'); }).forEach(function (who) {
        talk.repertoire({ key: 'x', look: who, doing: 'passing', space: place === 'space', level: 1 }, now).now.forEach(function (text) {
          count++;
          told[who] = true;
          if (typeof text !== 'string' || text.length > 40 || /undefined|NaN|null|false|\[object/.test(text)) { broken.push(who + ': ' + text); }
          if (owner[text] && owner[text] !== who) { broken.push(owner[text] + 'と' + who + ': ' + text); }
          owner[text] = who;
        });
      });
    });
  }
  var names = { chapter: '計算とキーボード入力あいうえ', done: 'モダンな書き方あいうえおかき', part: 'システム開発ライフサイクル編', partId: 'sdlc', lastPartId: 'java-se',
    gear: ['世界ブランドの地球儀あいうえお'], decor: ['カップのステンドグラスあいうえ', 'カップのステンドグラスあいうえ'], buyable: 1, rush: true, capped: true };
  look(shopState([]));
  Object.keys(STEPS).forEach(function (key) {
    STEPS[key].forEach(function (value) {
      [false, true].forEach(function (finished) {
        var now = shopState(['1-1'], Object.assign({ finished: finished }, names));
        now[key] = value;
        now.storesText = now.stores.toLocaleString('ja-JP');
        now.cupsText = now.cups < 1e4 ? String(now.cups) : '1,234.5兆';
        look(now);
      });
    });
  });
  if (broken.length) { console.log(broken.slice(0, 8).join('\n')); }
  ok('店と学習の進み具合の話は、どんな値でも40字までの文になり、人どうしでかぶらない（のべ' + count + '個）', !broken.length && Object.keys(talk.cast).every(function (who) { return told[who]; }));
})();

/* 店名の表記は「Java Café」で統一する。画面の小さなラベルも総大文字にしない
   （店舗網の見出し・報酬通知の小見出し・獲得履歴の小見出しが該当）。 */
ok('画面のどこにも「JAVA CAFÉ」と書かない', ['web/app.js', 'web/cafe-scene.js', 'web/cafe-talk.js']
  .every(function (file) {
    return fs.readFileSync(path.join(root, file), 'utf8').indexOf('JAVA CAF') < 0;
  }));

console.log('\nCAFE SCENE OK: 絵の素材・設備の並び・重ねる位置を確認しました');
