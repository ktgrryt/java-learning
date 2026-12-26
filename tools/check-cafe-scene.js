#!/usr/bin/env node
/* カフェの絵の素材と、買った設備の並び方を外部ライブラリなしで検査する。
   絵そのものは tools/cafe-art で描いた画像なので、ここでは「欠けていないか」
   「買うたびに店先が変わるか」「重ねる位置が画像と合っているか」を見る。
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
for (var level = 1; level <= scene.maxLevel; level++) {
  ok('ランク' + level + 'の店（1920×1080）と一覧用の小さな絵がある',
    is('shop-' + two(level), 1920, 1080) && is('thumb-' + two(level), 480, 440));
}
for (var step = 0; step < 12; step++) {
  ok('店舗網 ' + Math.pow(2, step) + '店の絵がある', is('network-' + two(step), 960, 600));
}
ok('コインが8コマ', is('coin', 768, 96));
LIGHTS.forEach(function (light) {
  var space = light === 'space';
  ok(light + 'の人と車のシートの大きさが切り出し方と合う',
    is('people-' + light, 132 * 16, 132 * (space ? 12 : 24)) && is('cars-' + light, 320 * 4, 250 * (space ? 3 : 5)));
});

// ---- 小物: 系統のどの段階で並ぶ物も、4つの光すべてにあり、シートからはみ出さないこと
var names = {};
Object.keys(scene.tracks).forEach(function (track) {
  scene.tracks[track].forEach(function (entry) {
    names[entry[1]] = true;
    if (entry[2]) { ok(track + 'の' + entry[1] + 'が片付ける' + entry[2] + 'は、前に並べた物', !!names[entry[2]] || entry[2] === 'mat'); }
  });
});
Object.keys(scene.itemProps).forEach(function (id) { names[scene.itemProps[id]] = true; });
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
  Math.abs(scene.project(5.0, -2.5)[1] - index.props.day.signboard[6]) <= 1
  && Math.abs(scene.project(-4.6, -6.75)[1] - index.props.day.scooter[6]) <= 1);

// ---- 買うたびに店先が変わること
function shown(tiers, interior) {
  return scene.propsFor({ level: 8, interior: interior || 0, tiers: tiers }).slice().sort().join(',');
}
ok('何も買っていなければ小物は無い', shown({}) === '');
Object.keys(scene.tracks).forEach(function (track) {
  scene.tracks[track].forEach(function (entry) {
    var before = {};
    var after = {};
    before[track] = entry[0] - 1;
    after[track] = entry[0];
    ok(track + ' Rank' + entry[0] + 'で店先が変わる（' + entry[1] + '）', track === 'interior'
      ? shown({}, entry[0] - 1) !== shown({}, entry[0]) : shown(before) !== shown(after));
  });
});
var full = shown({ sales: 16, cups: 16, chapter: 16, tips: 16, review: 16, auto: 16 }, 8).split(',');
ok('最後まで買うと' + full.length + '点が並ぶ（20点以上）', full.length >= 20 && full.length === new Set(full).size);

// ---- 買った物そのものが店に出ること（ランク1〜5の設備・自動営業と、序盤のスペシャルアイテム）
var catalog = fs.readFileSync(path.join(root, 'src/main/java/jq/progress/CafeCatalog.java'), 'utf8');
function listed(pattern) {
  var found = [];
  var match;
  while ((match = pattern.exec(catalog))) { found.push(match); }
  return found;
}
var gear = listed(/new CafeUpgrade\("\w+", "([^"]+)", "[^"]+",\s*"[^"]*", [\d_]+L, (\d+), "(\w+)"/g)
  .map(function (m) { return { name: m[1], tier: Number(m[2]), track: m[3] }; })
  .concat(listed(/new CafeAutomation\("\w+", "([^"]+)", "[^"]+",\s*"[^"]*", [\d_]+L, (\d+),/g)
    .map(function (m) { return { name: m[1], tier: Number(m[2]), track: 'auto' }; }))
  .filter(function (each) { return each.tier <= 5; });
ok('ランク1〜5の設備と自動営業を30種とも読めた（この検査の前提）', gear.length === 30);
var used = {};
gear.forEach(function (each) {
  var prop = scene.propOf(each.track, { tier: each.tier });
  var tiers = {};
  tiers[each.track] = each.tier;
  ok('「' + each.name + '」を買うと、その物が店先に出て、買い物の画面にも同じ絵が出る（' + prop + '）',
    !!prop && !used[prop] && shown(tiers).split(',').indexOf(prop) >= 0 && /^<i class="cafe-icon"/.test(scene.icon(prop)));
  used[prop] = true;
});
var itemIds = listed(/new CafeItem\("(\w+)", "([^"]+)"/g).map(function (m) { return m[1]; });
itemIds.slice(0, 10).forEach(function (id) {
  var prop = scene.propOf('item', { id: id });
  ok('アイテム ' + id + ' を手に入れると店の前に飾られる（' + prop + '）',
    !!prop && !used[prop] && scene.icon(prop) !== ''
    && scene.propsFor({ level: 4, tiers: {}, items: [id] }).join() === prop);
  used[prop] = true;
});
ok('飾る品の対応表に、実在しないアイテムのidが無い',
  Object.keys(scene.itemProps).every(function (id) { return itemIds.indexOf(id) >= 0; }));
ok('品物の絵のシートが、並びの数と合う', is('icons', 160 * 8, 160 * Math.ceil(index.icons.length / 8)));
ok('絵の無い品は空で返し、画面が絵文字へ戻せる',
  scene.icon(scene.propOf('sales', { tier: 6 })) === '' && scene.icon(scene.propOf('item', { id: 'java_relic' })) === '');

// ---- 光と店舗網
ok('ランクが上がるほど 昼 → 夕 → 夜 → 宇宙 と進む', (function () {
  var last = 0;
  for (var n = 1; n <= scene.maxLevel; n++) {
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

/* 店名の表記は「Java Café」で統一する。画面の小さなラベルも総大文字にしない
   （店舗網の見出し・報酬通知の小見出し・獲得履歴の小見出しが該当）。 */
ok('画面のどこにも「JAVA CAFÉ」と書かない', ['web/app.js', 'web/cafe-scene.js']
  .every(function (file) {
    return fs.readFileSync(path.join(root, file), 'utf8').indexOf('JAVA CAF') < 0;
  }));

console.log('\nCAFE SCENE OK: 絵の素材・設備の並び・重ねる位置を確認しました');
