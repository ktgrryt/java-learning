/*
 * カフェ画面をブラウザで実際に操作して確かめる。check-cafe-ui.sh から呼ばれる。
 *
 * 引数: <アプリのポート> <ChromeのCDPポート>
 *
 * 追加パッケージは使わない。node 24 には WebSocket が組み込まれているので、
 * Chrome DevTools Protocol を直接叩ける。
 *
 * 落とし穴を2つ踏んであるので、真似するときは注意する。
 *   ・同じURL（`#cafe` 付き）へ Page.navigate してもページは読み直されない
 *     （ハッシュ移動と見なされる）。about:blank を経由してから開く。
 *   ・タブのidは `cafeTabequipment` のように id をそのまま連結した形。
 *     大文字にすると見つからず、click が静かに失敗する。
 */
const PORT = process.argv[2];
const CDP = process.argv[3];
const GREEN = '[32m', RED = '[31m', RESET = '[0m';

let failures = 0;
function check(ok, message, detail) {
  if (ok) {
    console.log(`${GREEN}OK${RESET}  ${message}`);
  } else {
    failures++;
    console.log(`${RED}FAIL${RESET} ${message}${detail === undefined ? '' : ' → ' + JSON.stringify(detail)}`);
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function pageTarget() {
  const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
  const page = list.find(t => t.type === 'page');
  if (!page) { throw new Error('Chromeのpageターゲットが見つかりません'); }
  return page.webSocketDebuggerUrl;
}

function connect(url) {
  const ws = new WebSocket(url);
  const waiting = new Map();
  let id = 0;
  const ready = new Promise(res => ws.addEventListener('open', res));
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  const send = async (method, params = {}) => {
    await ready;
    const mid = ++id;
    return new Promise((resolve, reject) => {
      waiting.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  };
  return { send, close: () => ws.close() };
}

(async () => {
  const { send, close } = connect(await pageTarget());
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  // 編集したJSが読み込まれないまま通ってしまわないように
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  // 画面のJSより先に、例外を集める入れ物を用意する
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__jqErrors = [];'
      + 'window.addEventListener("error", e => window.__jqErrors.push(String(e.message)));'
      + 'window.addEventListener("unhandledrejection", e => window.__jqErrors.push(String(e.reason)));'
  });

  await send('Page.navigate', { url: 'about:blank' });
  await sleep(300);
  await send('Page.navigate', { url: `http://localhost:${PORT}/#cafe` });
  await sleep(2500);

  const ev = async expression => {
    const r = await send('Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error((d.exception && d.exception.description) || JSON.stringify(d));
    }
    return r.result.value;
  };

  // ── カフェに初めて入ったときの案内（以降の検査は、これを終えた状態で進む）──────
  const guide = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const at = () => document.getElementById('onboardingTour');
    for (let i = 0; i < 60 && !at(); i++) { await wait(200); }
    if (!at()) { return { shown: false }; }
    // 1枚目は、どんなカフェかの説明。指す相手が無いので、穴を開けずに中央へ出る
    await wait(350);
    const shade = document.getElementById('onboardingSpotlight');
    const intro = { title: document.getElementById('onboardingTourTitle').textContent,
      pictures: document.querySelectorAll('#onboardingTourPicture img').length,
      noHole: getComputedStyle(shade).display === 'none' };
    document.getElementById('onboardingNext').click();
    const steps = [];
    for (let i = 0; i < 3; i++) {
      await wait(350);
      const card = document.querySelector('.onboarding-tour-card').getBoundingClientRect();
      const hole = document.getElementById('onboardingSpotlight').getBoundingClientRect();
      steps.push({ title: document.getElementById('onboardingTourTitle').textContent,
        clear: card.bottom <= hole.top || card.top >= hole.bottom || card.right <= hole.left || card.left >= hole.right,
        inWindow: card.top >= 0 && card.left >= 0 && card.bottom <= innerHeight && card.right <= innerWidth });
      document.getElementById('onboardingNext').click();
    }
    await wait(600);
    const later = (await (await fetch('/api/state')).json()).progress.cafeGuideRequired;
    return { shown: true, intro, steps, gone: !at(), later, inert: document.querySelector('.layout').inert, view: location.hash };
  })()`);
  check(guide.shown && guide.intro.title.includes('ようこそ') && guide.intro.pictures === 3 && guide.intro.noHole,
    '初めて入ると、どんなカフェかの説明から始まる', guide);
  check(guide.shown && guide.steps.length === 3 && guide.steps.every(s => s.title && s.clear && s.inWindow),
    '続く3枚は、指している物に重ならない', guide);
  check(guide.gone && guide.later === false && !guide.inert && guide.view === '#cafe', '案内を終えるとカフェに残り、次からは出ない', guide);

  // ── 設定から案内を見直す（カフェの中から・ホームへ移って・店の外から）──────────
  const replay = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async test => { for (let i = 0; i < 60 && !test(); i++) { await wait(200); } return !!test(); };
    const tour = () => document.getElementById('onboardingTour');
    const title = () => document.getElementById('onboardingTourTitle').textContent;
    const pick = async kind => {
      document.getElementById('settingsBtn').click();
      document.querySelector('#settingsPop [data-tour="' + kind + '"]').click();
      const shown = await until(tour);
      await wait(200);
      return { shown, title: shown && title(), view: location.hash, settings: !document.getElementById('settingsPop').hidden };
    };
    const walk = async () => {
      let count = 0;
      while (tour() && count < 9) {
        count++;
        // ルートを選ぶ最後の1枚は、選ばずに「あとで選ぶ」で終える
        const later = document.getElementById('onboardingLater');
        (later.hidden ? document.getElementById('onboardingNext') : later).click();
        await wait(250);
      }
      return count;
    };
    const inCafe = await pick('cafe');
    inCafe.count = await walk();
    const home = await pick('home');
    home.count = await walk();
    home.after = location.hash;
    home.sidebarBack = !document.body.classList.contains('view-onboarding');
    const fromHome = await pick('cafe');
    fromHome.count = await walk();
    return { inCafe, home, fromHome, inert: document.querySelector('.layout').inert, view: location.hash };
  })()`);
  check(replay.inCafe.title === guide.intro.title && replay.inCafe.count === 4 && !replay.inCafe.settings,
    '設定から、カフェの案内を最初の説明から見直せる', replay);
  check(replay.home.view === '#menu' && replay.home.title.includes('Java Café') && replay.home.count === 6
    && replay.home.after === '#menu' && replay.home.sidebarBack,
    '設定から、はじめての案内をホームで見直せる', replay);
  check(replay.fromHome.title === guide.intro.title && replay.fromHome.count === 4 && replay.view === '#cafe' && !replay.inert,
    'ホームからカフェの案内を選ぶと、店に入ったところで始まる', replay);

  // ── 描画 ────────────────────────────────────────────────
  const head = await ev(`(() => {
    const q = s => document.querySelector(s);
    return { hash: location.hash,
             title: (q('.hero-title') || {}).textContent || '',
             coin: (q('#statCafe b') || {}).textContent || '',
             tabs: document.querySelectorAll('.cafe-dock-btn').length,
             lastTabs: [...document.querySelectorAll('.cafe-dock-btn strong')].slice(-2).map(n => n.textContent).join(),
             panel: !document.getElementById('cafePanel').hidden,
             sidebar: getComputedStyle(document.querySelector('.sidebar')).display,
             scrolls: q('#content').scrollHeight - q('#content').clientHeight,
             stage: Math.round(q('#cafeSceneSlot').getBoundingClientRect().height
               / q('#content').getBoundingClientRect().height * 100) };
  })()`);
  check(head.hash === '#cafe', 'カフェ画面を開ける', head.hash);
  check(head.title.length > 0, '店構えの称号が出る', head.title);
  check(head.coin.length > 0, 'ヘッダにコインが出る', head.coin);
  check(head.tabs === 5, '店づくり、店舗、アイテム、模様替え、成長記録のボタンがある', head.tabs);
  check(head.lastTabs === '模様替え,成長記録', '模様替えは右から2番目にある', head.lastTabs);
  check(head.panel === false && head.stage >= 99,
    '開いた直後は店の絵だけが画面いっぱいに出る', head);
  check(head.scrolls <= 0, 'カフェ画面は縦にスクロールしない（一画面で完結する）', head.scrolls);
  check(head.sidebar === 'none', 'カフェ画面にはサイドバーを出さない', head.sidebar);

  // ── 置き場所の役目分け: 左上に外観と店内、右上に店の様子、下にメニュー ────────
  const layout = await ev(`(() => {
    const box = s => document.querySelector(s).getBoundingClientRect();
    const stage = box('#cafeStage'), view = box('#cafeView'), name = box('.cafe-hud-name'), dock = box('#cafeDock');
    return { view: [view.left - stage.left, view.top - stage.top], name: [stage.right - name.right, name.top - stage.top],
             dock: stage.bottom - dock.bottom, gap: name.left - view.right };
  })()`);
  check([...layout.view, ...layout.name, layout.dock].every(d => d >= 0 && d <= 20) && layout.gap > 0,
    '外観と店内の切り替えは左上の角、店の名前と次の店までは右上の角、メニューは下の端にある', layout);

  // ── 店の見た目を固定している間にランクが上がったら、新しい店を見せて選んでもらう ────────
  const ask = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const cafe = async () => (await (await fetch('/api/state')).json()).progress.cafe;
    const label = () => document.querySelector('#cafeSceneSlot [aria-label]').getAttribute('aria-label');
    const before = await cafe();
    const trying = { ask: (document.querySelector('.cafe-ask') || {}).innerText || '', label: label() };
    document.querySelector('.cafe-ask [data-id="ask-keep"]').click();
    await wait(600);
    const after = await cafe();
    return { level: before.level, looks: [before.looks.shop, after.looks.shop], asked: [before.shopLookAsk, after.shopLookAsk],
             trying, label: label(), title: document.querySelector('.hero-title').textContent, rank: after.levelTitle,
             left: !!document.querySelector('.cafe-ask') };
  })()`);
  check(ask.asked.join() === 'true,false' && ask.trying.ask.indexOf('開店しました') >= 0 && ask.trying.label.indexOf('見た目は') < 0,
    '昔の店に固定していても、新しい店が開いたら一度見せて「この店にする／今のまま」を聞く', ask);
  check(ask.looks.join() === '2,2' && !ask.left && ask.label.indexOf('見た目はLv.2') >= 0
    && ask.title === ask.rank,
    '「今のまま」を選ぶと昔の店に戻り、称号とランクは実際のまま出る', ask);

  // ── 外観と店内 ──────────────────────────────────────────
  // 押した側が選ばれた状態になり、店の絵の説明（aria-label）もその側へ変わること
  const sides = await ev(`(async () => {
    const seen = {};
    for (const side of ['outside', 'inside']) {
      document.querySelector('.cafe-view [data-view="' + side + '"]').click();
      await new Promise(r => setTimeout(r, 200));
      seen[side] = {
        pressed: document.querySelector('.cafe-view [data-view="' + side + '"]').getAttribute('aria-pressed'),
        label: (document.querySelector('#cafeSceneSlot [aria-label]') || document.createElement('i')).getAttribute('aria-label')
      };
    }
    return seen;
  })()`);
  check(sides.outside.pressed === 'true' && sides.inside.pressed === 'true'
    && sides.outside.label && sides.outside.label !== sides.inside.label,
    '外観と店内をボタンで行き来できる', sides);

  // 入った直後に映るのは外観。その間は「外観」が選ばれていて、店内へ入ったら「店内」に変わる
  const walkIn = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const pressed = () => [...document.querySelectorAll('#cafeView [aria-pressed="true"]')].map(b => b.dataset.view).join();
    location.hash = '#menu';
    await wait(500);
    location.hash = '#cafe';
    await wait(400);
    const first = pressed();
    for (let i = 0; i < 40 && pressed() !== 'inside'; i++) { await wait(250); }
    return { first: first, then: pressed() };
  })()`);
  check(walkIn.first === 'outside' && walkIn.then === 'inside',
    'カフェに入った直後は「外観」、店内へ移ったら「店内」が選ばれている', walkIn);

  for (const tab of ['equipment', 'decor', 'look', 'network', 'items', 'record']) {
    const panel = await ev(`(() => {
      const b = document.getElementById('cafeTab${tab}');
      if (!b) { return 'ボタンが無い'; }
      b.click();
      const p = document.getElementById('cafePanel${tab}');
      if (!p) { return 'パネルが無い'; }
      return { heading: document.getElementById('cafePanelTitle').textContent, nodes: p.querySelectorAll('*').length };
    })()`);
    await sleep(400);
    check(typeof panel === 'object' && panel.heading.length > 0 && panel.nodes > 10,
      `「${tab}」の画面が中身つきで開く`, panel);
  }

  // ── スクロールで「店の外 ⇔ 店内 ⇔ 店内のアップ」を行き来する ──────────────
  const zoom = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const slot = document.getElementById('cafeSceneSlot');
    const side = () => document.querySelector('.cafe-view [aria-pressed="true"]').dataset.view;
    const k = () => Math.round(CafeScene.magnification() * 100) / 100;
    const box = slot.getBoundingClientRect();
    const roll = async (node, delta, times, after = 250) => {
      for (let i = 0; i < times; i++) {
        node.dispatchEvent(new WheelEvent('wheel', { deltaY: delta, bubbles: true, cancelable: true, clientX: box.left + box.width * 0.3, clientY: box.top + box.height * 0.5 }));
        await wait(20);
      }
      await wait(after);
    };
    const drag = (type, x) => slot.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', bubbles: true, clientX: x, clientY: 300 }));
    slot.setPointerCapture = () => {};      // 作り物の指はつかめないので、つかむ所だけ飛ばす
    document.querySelector('.cafe-view [data-view="inside"]').click(); await wait(3500);
    const out = { start: side() + k() };
    await roll(slot, -100, 3); out.near = side() + ' ' + (k() > 1.4 && k() < 2.2);
    await roll(slot, -100, 12); out.max = k();
    drag('pointerdown', 300); drag('pointermove', 340); drag('pointerup', 340); out.grab = !!slot.querySelector('.cafe-scene.closer');
    // 店の外まで少しずつ離す。境目で飛んだり止まったりせず、止めた近さに留まる
    const steps = [CafeScene.depth()];
    for (let i = 0; i < 60 && steps[steps.length - 1] > 0; i++) { await roll(slot, 30, 1, 0); steps.push(CafeScene.depth()); }
    out.outside = side() + CafeScene.depth();
    out.biggest = Math.max(...steps.slice(1).map((d, i) => steps[i] - d));
    out.between = steps.filter(d => d > 0 && d < 1).length;
    await roll(slot, -100, 2); const rest = CafeScene.depth(); await wait(700);
    out.stays = rest > 0.1 && rest < 0.95 && CafeScene.depth() === rest;
    await roll(slot, -40, 8); out.back = side();
    document.querySelector('.cafe-view [data-view="inside"]').click(); await wait(300); out.arrived = side() + CafeScene.depth();
    if (document.getElementById('cafePanel').hidden) { document.getElementById('cafeTabrecord').click(); await wait(300); }
    await roll(document.getElementById('cafePanelBody'), -100, 3); out.panel = side() + k();
    delete slot.setPointerCapture;
    return out;
  })()`);
  check(zoom.start === 'inside1' && zoom.near === 'inside true' && zoom.max === 2.2 && zoom.grab,
    '店内でスクロールすると、上限まで寄れる', zoom);
  check(zoom.outside === 'outside0' && zoom.biggest < 0.12 && zoom.between >= 5 && zoom.stays,
    '離していくと、店内から店の外まで途切れず少しずつ動き、途中で止めればそこに留まる', zoom);
  check(zoom.back === 'inside' && zoom.arrived === 'inside1', '寄せると店内へ戻り、「店内」を押すと全体が見える', zoom);
  check(zoom.panel === 'inside1', '開いている画面の上でのスクロールでは、店の絵は動かない', zoom);

  // ── 設備を押すと揺れ、人を押すと喋る ──────────────────────
  // 検査用の窓は低く、品が下のボタンの列に隠れるので、この間だけ普通の大きさにする
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const touch = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const slot = document.getElementById('cafeSceneSlot');
    if (!document.getElementById('cafePanel').hidden) { document.querySelector('.cafe-panel-close').click(); await wait(500); }
    CafeScene.widen(); await wait(600);
    const say = () => [...document.querySelectorAll('.cafe-say')].map(n => n.textContent);
    slot.setPointerCapture = () => {};
    const press = (at, move = 0) => {
      const fire = (type, x) => slot.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'mouse', button: 0, bubbles: true, clientX: x, clientY: at.y }));
      fire('pointerdown', at.x); if (move) { fire('pointermove', at.x + move); } fire('pointerup', at.x + move);
    };
    const inView = p => document.elementFromPoint(p.x, p.y) && slot.contains(document.elementFromPoint(p.x, p.y));
    const out = { gear: 0, shook: 0, people: 0, spoke: 0 };
    for (const name of CafeScene.gear().filter(g => !CafeScene.staffed.includes(g.name)).map(g => g.key)) {
      const g = CafeScene.gear().find(x => x.key === name);
      if (!inView(g)) { continue; }
      out.gear++; press(g); await wait(60);
      if (CafeScene.gear().find(x => x.key === name).shaking) { out.shook++; }
    }
    await wait(1000); out.settled = !CafeScene.gear().some(g => g.shaking);
    for (const key of CafeScene.folk().filter(p => /^f/.test(p.key)).map(p => p.key).slice(0, 4)) {
      const p = CafeScene.folk().find(x => x.key === key);
      if (!inView(p)) { continue; }
      out.people++; press(p); await wait(60);
      if (say().length && say().every(t => t.length > 1)) { out.spoke++; }
    }
    // 窓の外の木など、店の絵に描き込まれた物。人や品の陰になっていない物だけを押す
    out.spots = 0; out.stirred = 0; out.still = [];
    for (let i = 0; i < 40 && !CafeScene.spots().length; i++) { await wait(250); }
    for (const key of CafeScene.spots().map(o => o.key)) {
      const o = CafeScene.spots().find(x => x.key === key);
      if (!inView(o) || CafeScene.at(o.x, o.y) !== key) { continue; }
      out.spots++; press(o); await wait(60);
      if (CafeScene.spots().find(x => x.key === key).moving) { out.stirred++; } else { out.still.push(key); }
    }
    await wait(1700); out.calm = !CafeScene.spots().some(o => o.moving);
    const box = [...document.querySelectorAll('.cafe-say')].map(n => [n.scrollWidth - n.clientWidth, n.getBoundingClientRect().left - slot.getBoundingClientRect().left]);
    out.fits = box.every(b => b[0] <= 0 && b[1] >= 0);
    const real = CafeScene.poke; let pokes = 0; CafeScene.poke = () => { pokes++; };
    press({ x: 300, y: 300 }, 40); out.dragPokes = pokes; CafeScene.poke = real;
    delete slot.setPointerCapture;
    location.hash = '#menu'; await wait(500); out.home = say().length; location.hash = '#cafe'; await wait(500);
    for (let i = 0; i < 40 && document.querySelector('#cafeView [aria-pressed="true"]').dataset.view !== 'inside'; i++) { await wait(250); }
    // 店先の左右の鉢などは1枚の絵なので、押していない側まで揺れないこと
    document.querySelector('.cafe-view [data-view="outside"]').click();
    for (let i = 0; i < 40 && CafeScene.depth() > 0; i++) { await wait(250); }
    await wait(300); out.pairs = 0; out.alone = 0;
    for (const g of CafeScene.gear().filter(g => g.key !== g.name)) {
      if (CafeScene.at(g.x, g.y) !== g.name) { continue; }
      out.pairs++; CafeScene.poke(g.x, g.y); await wait(60);
      if (CafeScene.gear().filter(x => x.shaking).map(x => x.key).join() === g.key) { out.alone++; }
      await wait(1000);
    }
    document.querySelector('.cafe-view [data-view="inside"]').click();
    for (let i = 0; i < 40 && CafeScene.depth() < 1; i++) { await wait(250); }
    document.getElementById('cafeTabrecord').click(); await wait(300);
    return out;
  })()`);
  // 車は通りを端まで走る（押す所を覚えるつもりで進み具合を上書きし、出たとたんに消えていたことがある）
  const drive = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let far = 0;
    for (let i = 0; i < 100 && far < 12; i++) { await wait(200); far = Math.max(far, ...CafeScene.cars().map(c => c.way), 0); }
    return far;
  })()`);
  check(drive >= 12, '車が道の途中で消えずに走る', drive);
  // 2人を少しずらして重ねて立たせ、手前の人の体を押したら手前の人が答えるか（中心の近さで選ぶと、奥の人が答える）
  const overlap = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 40 && CafeScene.depth() < 1; i++) { await wait(250); }
    const hold = (m, x, y) => { Object.defineProperty(m, 'x', { get: () => x, set() {}, configurable: true }); Object.defineProperty(m, 'y', { get: () => y, set() {}, configurable: true }); };
    const free = m => { const x = m.x, y = m.y; delete m.x; delete m.y; m.x = x; m.y = y; };
    const spot = m => CafeScene.folk().find(p => p.key === 'm' + m.id);
    const out = { tries: 0, wrong: [], back: 0 };
    // 誰もいない所を順に探し、そこへ2人を立たせる（d は手前への近さ、t は左右）
    const places = [];
    for (const d of [4.6, 3.8, 5.4, 1.2, 0.2, -0.8]) { for (const t of [0, -1.2, 1.2, -2.4, 2.4]) { places.push([(t + d) / 2, (t - d) / 2]); } }
    for (let i = 0; i < places.length * 2 && out.tries < 6; i++) {
      const [x, y] = places[i % places.length];
      const [a, b] = CafeScene.walkers().filter(m => !m.sit && spot(m));
      if (!b) { await wait(200); continue; }
      hold(a, x, y); await wait(60);
      let p = spot(a);
      if (p && p.x > 60 && p.x < innerWidth - 60 && p.y > 130 && p.y < innerHeight - 200 && CafeScene.at(p.x, p.y) === p.key
          && CafeScene.folk().every(q => q.key === p.key || Math.abs(q.x - p.x) > 30 || Math.abs(q.y - p.y) > 60)) {
        const side = out.tries % 2 ? 1 : -1;
        hold(b, x + 0.13 * side - 0.05, y + 0.13 * side + 0.05);      // b は少し奥の、右か左
        await wait(60);
        p = spot(a); const q = spot(b);
        if (p && q && q.y < p.y) {
          out.tries++;
          for (const dx of [0, 0.3, 0.6]) { const got = CafeScene.at(p.x + (q.x - p.x) * dx, p.y); if (got !== p.key) { out.wrong.push([p.key, q.key, dx, got]); } }
          for (let dy = 5; dy < 60; dy += 2) { if (CafeScene.at(q.x + Math.sign(q.x - p.x) * 4, q.y - dy) === q.key) { out.back++; break; } }      // はみ出した所は奥の人
        }
        free(b);
      }
      free(a);
    }
    return out;
  })()`);
  check(overlap.tries >= 3 && !overlap.wrong.length && overlap.back > 0, '人が重なっていても、手前の人を押せば手前の人が答える', overlap);

  // 店の絵は、動いた所だけを描き直している。全体を描き直した絵と違えば、動いた跡が残るか、古い絵を使い回している
  const redraw = () => ev(`(async () => {
    const canvas = document.querySelector('.cafe-canvas'), out = { looks: 0, partly: 0, off: [] };
    const take = () => new Uint32Array(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    const apart = (a, b) => [0, 8, 16].some(s => Math.abs((a >> s & 255) - (b >> s & 255)) > 12);      // 目で分かる差
    for (let i = 0; i < 25 || (out.partly < 12 && i < 80); i++) {
      await new Promise(r => setTimeout(r, 130));
      const was = take(), parts = CafeScene.redraw();
      if (parts < 0) { continue; }      // 全体を描いていたコマ
      const now = take();
      out.looks++;
      if (parts) { out.partly++; }
      let n = 0;
      for (let k = 0; k < was.length; k++) { if (was[k] !== now[k] && apart(was[k], now[k])) { n++; } }
      if (n) { out.off.push(n); }
    }
    return out;
  })()`);
  for (const side of ['inside', 'outside']) {
    await ev(`(async () => {
      document.querySelector('.cafe-view [data-view="${side}"]').click();
      for (let i = 0; i < 40 && CafeScene.depth() !== ${side === 'inside' ? 1 : 0}; i++) { await new Promise(r => setTimeout(r, 250)); }
      await new Promise(r => setTimeout(r, 1500));
    })()`);
    const drawn = await redraw();
    // 流れ星や花びらの縁は、切り抜き方でわずかに色が変わることがある
    check(drawn.partly >= 12 && drawn.off.every(n => n < 300), (side === 'inside' ? '店内' : '外観') + 'で動いた所だけを描き直しても、全体を描いた絵と変わらない', drawn);
  }
  await ev(`document.querySelector('.cafe-view [data-view="inside"]').click()`);
  // 見えている全員を何度か押す
  const voices = await ev(`(async () => {
    for (let i = 0; i < 40 && CafeScene.depth() < 1; i++) { await new Promise(r => setTimeout(r, 250)); }      // 店内へ歩いて入る途中は押せない
    // 重なって立っていると手前の人が答えるので、押した相手ではなく、実際に喋った人で数える
    const by = {}; const people = new Set(); const same = [];
    const real = CafeTalk.line;
    CafeTalk.line = (who, now) => {
      const text = real(who, now);
      // 帰った人が言ったことは、後から来た人が言ってもよい（cafe-talk.js の line）。居合わせている人どうしだけを比べる
      if (by[text] && by[text] !== who.key && who.here.includes(by[text])) { same.push(text); }
      by[text] = who.key; people.add(who.key);
      return text;
    };
    for (let round = 0; round < 6; round++) {
      CafeScene.folk().forEach(p => CafeScene.poke(p.x, p.y));
      await new Promise(r => setTimeout(r, 200));
    }
    CafeTalk.line = real;
    return { people: people.size, lines: Object.keys(by).length, same };
  })()`);
  check(voices.people > 3 && voices.lines > voices.people * 2 && !voices.same.length, '1人がいくつもセリフを持ち、居合わせた別々の人が同じことを言わない', voices);
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(300);
  check(touch.gear > 0 && touch.shook === touch.gear && touch.settled, '店の設備を押すと揺れ、すぐに収まる', touch);
  check(touch.pairs > 0 && touch.alone === touch.pairs, '店先の左右に分かれた飾りは、押した側だけが揺れる', touch);
  check(touch.spots > 0 && touch.stirred === touch.spots && touch.calm, '店の絵に描き込まれた木などを押すと動き、すぐに収まる', touch);
  check(touch.people > 0 && touch.spoke === touch.people && touch.fits, '店の人やお客さんを押すと、必ず何か喋る', touch);
  check(touch.dragPokes === 0 && touch.home === 0, 'つかんで動かしたときは反応せず、カフェ画面を離れると吹き出しは消える', touch);

  // ── 設備と飾りは1つのボタンにまとまり、画面の上で切り替える ──────────────
  const merged = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const dock = () => document.getElementById('cafeTabequipment');
    const count = n => Number((n.querySelector('em') || {}).textContent || 0);
    const was = [...document.querySelectorAll('.cafe-dock-btn')].find(b => b.getAttribute('aria-expanded') === 'true');
    dock().click(); await wait(300);
    const first = !!document.getElementById('cafePanelequipment');
    const total = count(dock()), parts = [...document.querySelectorAll('#cafePanelTabs button')].map(count);
    const decor = document.getElementById('cafeTabdecor');
    decor.focus(); decor.click(); await wait(300);
    const out = { first, total, parts, decor: !!document.getElementById('cafePaneldecor'), open: dock().getAttribute('aria-expanded'),
      focus: document.activeElement.id, pressed: [...document.querySelectorAll('#cafePanelTabs [aria-pressed="true"]')].map(b => b.textContent).join() };
    dock().click(); await wait(300);
    out.closed = document.getElementById('cafePanel').hidden;
    if (was) { document.getElementById(was.id).click(); await wait(300); }
    out.tabsElsewhere = document.getElementById('cafePanelTabs').childElementCount;
    return out;
  })()`);
  check(merged.first && merged.decor && merged.open === 'true' && merged.focus === 'cafeTabdecor' && merged.pressed.indexOf('飾り') === 0
    && merged.closed && merged.tabsElsewhere === 0, '「店づくり」の画面の上で設備と飾りを切り替えられ、同じボタンで閉じる', merged);
  check(merged.total > 0 && merged.total === merged.parts[0] + merged.parts[1], 'メニューの数字は、買える設備と飾りの合計になる', merged);

  // ── 成長記録は、通ってきた店と次の店だけ ────────────────────
  // 先のランクまで必要★を並べると、残りの遠さばかりが見える（利用者の指摘で外した）。
  const journey = await ev(`(async () => {
    const level = (await (await fetch('/api/state')).json()).progress.cafe.level;
    const cards = [...document.querySelectorAll('.cafe-journey > *')].map(n => n.textContent.replace(/\\s+/g, ' ').trim());
    return { level: level, cards: cards, needs: cards.filter(t => t.indexOf('★') >= 0).length };
  })()`);
  check(journey.cards.length === journey.level + 1 && journey.needs === 1,
    'お店の成長記録は「次の店・いまの店・これまでの店」だけで、必要★は次の1つだけ', journey);

  // ── 狭い枠と、買える品の見え方 ─────────────────────────────
  const cut = await ev(`[...document.querySelectorAll('.cafe-meta-row b')]
    .filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)`);
  check(cut.length === 0, '成長記録の成績の数字が途中で切れない', cut);
  const shelves = {};
  for (const [name, width, height] of [['PC', 1440, 900], ['スマートフォン', 390, 844]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    shelves[name] = await ev(`(async () => {
      if (!document.getElementById('cafePanelitems')) { document.getElementById('cafeTabitems').click(); }
      for (let i = 0; i < 40 && CafeScene.shelfView().near < 1; i++) { await new Promise(r => setTimeout(r, 100)); }
      await new Promise(r => setTimeout(r, 500));
      const body = document.getElementById('cafePanelBody').getBoundingClientRect();
      const buy = document.querySelector('#cafePanelitems .cafe-item-buy:not(:disabled)');
      const shelf = CafeScene.shelfView();
      const slot = document.getElementById('cafeSceneSlot').getBoundingClientRect();
      return { near: shelf.near, inside: shelf.from[0] >= slot.left && shelf.to[0] <= slot.right && shelf.from[1] >= slot.top && shelf.to[1] <= slot.bottom,
               share: Math.max((shelf.to[0] - shelf.from[0]) / slot.width, (shelf.to[1] - shelf.from[1]) / slot.height),
               buy: buy && Math.round(buy.getBoundingClientRect().bottom), body: Math.round(body.bottom) };
    })()`);
  }
  await send('Emulation.clearDeviceMetricsOverride');
  check(Object.values(shelves).every(s => s.buy && s.buy <= s.body),
    'アイテムの画面を開いてすぐ、買える品のボタンが見えている', shelves);
  check(Object.values(shelves).every(s => s.near === 1 && s.inside && s.share > 0.55),
    'アイテムの画面を開くと、店の中の棚へ寄り、棚の全体が大きく収まる', shelves);
  // ── アイテムの入手ヒントは少しだけ。残りの種類数も明かさない ────────────
  const hints = await ev(`(() => {
    const tab = document.getElementById('cafeTabitems');
    if (tab.getAttribute('aria-expanded') !== 'true') { tab.click(); }
    const panel = document.getElementById('cafePanelitems');
    return { found: panel.querySelectorAll('.cafe-item-card:not(.mystery)').length,
             hints: panel.querySelectorAll('.cafe-item-card.mystery').length, totals: panel.innerText.match(/\\d+\\s*\\/\\s*\\d+|残り/g) || [] };
  })()`);
  check(hints.hints === Math.min(6, 3 + Math.floor(hints.found / 2)) && hints.totals.length === 0,
    '入手のヒントは見つけた数に応じて少しずつ出し、残りの種類数は出さない', hints);

  const words = await ev(`(async () => {
    const found = [];
    for (const id of ['equipment', 'network', 'items', 'record']) {
      if (!document.getElementById('cafePanel' + id)) { document.getElementById('cafeTab' + id).click(); }
      await new Promise(r => setTimeout(r, 200));
      const text = document.getElementById('cafePanelBody').textContent;
      (text.match(/Rank|覚醒|シナジー|レリック|実効|スロット/g) || []).forEach(w => found.push(id + ':' + w));
    }
    return found;
  })()`);
  check(words.length === 0, 'カフェの説明に、内部の言葉（Rank・系統覚醒・シナジーなど）が出ない', words);

  // ── 店舗の画面は、店舗数と得られた効果だけ。学習で育つ倍率は混ぜない ────────────
  const network = await ev(`(async () => {
    if (!document.getElementById('cafePanelnetwork')) { document.getElementById('cafeTabnetwork').click(); }
    await new Promise(r => setTimeout(r, 200));
    const cafe = (await (await fetch('/api/state')).json()).progress.cafe;
    const panel = document.getElementById('cafePanelnetwork');
    const stats = [...panel.querySelectorAll('.cafe-expansion-stats b')].map(b => b.textContent).join();
    return { stats, want: cafe.storeCount.toLocaleString('ja-JP') + '店舗,×' + cafe.effectiveStores.toLocaleString('ja-JP'),
             brand: panel.textContent.indexOf('ブランド倍率') >= 0 };
  })()`);
  check(network.stats === network.want && !network.brand, '店舗の画面の数字は、店舗数と得られた効果の2つだけ', network);

  const closed = await ev(`(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    return document.getElementById('cafePanel').hidden;
  })()`);
  check(closed === true, 'Esc で画面を閉じて店へ戻れる', closed);

  // ── 購入（CafeApi 経由で残高が正しく減るか）────────────────
  await ev(`document.getElementById('cafeTabequipment').click()`);
  await sleep(400);
  // 画面を開いている間は自動売上のtick（2.5秒ごと）が同時に加算する。差額はぴったりには
  // ならないので、測っている数秒ぶんの自動売上を許容差として見込む（＝アプリの正しい挙動）。
  const buy = await ev(`(async () => {
    const before = (await (await fetch('/api/state')).json()).progress.cafe;
    const btn = [...document.querySelectorAll('#cafePanelequipment .cafe-buy')].find(b => !b.disabled);
    if (!btn) { return { skipped: '買える設備が無い（進捗の用意が足りない）' }; }
    const id = btn.getAttribute('data-id');
    const target = before.upgrades.find(u => u.id === id);
    btn.click();
    // 買った物を見せる演出は数秒で終わるので、出ている間に見ておく
    let shown = '';
    for (let i = 0; i < 25 && !shown; i++) {
      await new Promise(r => setTimeout(r, 60));
      shown = document.querySelector('.cafe-scene.zooming') ? '店の絵が寄る' : '';
    }
    await new Promise(r => setTimeout(r, 1500));
    const after = (await (await fetch('/api/state')).json()).progress.cafe;
    // 画面側が差分を当てているかも見る。再読み込みせずに、買った設備のボタンが
    // 「買える」状態から消えていること（＝delta が届いて描き直されたこと）を確かめる。
    const stillBuyable = [...document.querySelectorAll('#cafePanelequipment .cafe-buy')]
      .some(b => !b.disabled && b.getAttribute('data-id') === id);
    return { id, cost: target && target.cost, paid: before.cash - after.cash,
             passivePerMinute: before.passiveCashPerMinute,
             ownedBefore: before.ownedUpgrades.length, ownedAfter: after.ownedUpgrades.length,
             stillBuyable, shown, name: target && target.name,
             icons: document.querySelectorAll('#cafePanelequipment .equipment-item-icon .cafe-icon').length,
             toast: ((document.querySelector('.toast') || {}).innerText || '').replace(/\s+/g, ' ').trim(),
             // 店の名前・レベルの札にも、開いている画面にも重ねない（2026-12・利用者の指摘）
             covers: ['.cafe-hud-side', '#cafePanel', '.cafe-view'].filter(sel => {
               const t = document.querySelector('#toast.show').getBoundingClientRect();
               const o = document.querySelector(sel).getBoundingClientRect();
               return t.left < o.right && o.left < t.right && t.top < o.bottom && o.top < t.bottom;
             }),
             // 触れて離しても止まったままにならず、時間で消える
             gone: await (async () => {
               const t = document.getElementById('toast');
               ['pointerenter', 'pointerleave'].forEach(type =>
                 t.dispatchEvent(new PointerEvent(type, { pointerType: 'touch' })));
               for (let i = 0; i < 60 && t.classList.contains('show'); i++) { await new Promise(r => setTimeout(r, 100)); }
               return !t.classList.contains('show');
             })() };
  })()`);
  if (buy.skipped) {
    check(false, '設備を購入できる', buy.skipped);
  } else {
    // 自動売上は最大でも「1分ぶん」しか入らない幅で測っているので、それを許容差にする
    const allowance = Math.ceil((buy.passivePerMinute || 0)) + 1;
    check(buy.paid <= buy.cost && buy.paid >= buy.cost - allowance,
      '購入で残高が価格ぶんだけ減る',
      { 価格: buy.cost, 減った額: buy.paid, 許容差: allowance + '（同時に入る自動売上のぶん）' });
    check(buy.ownedAfter === buy.ownedBefore + 1, '所持設備が1つ増える', buy);
    check(buy.toast.length > 0, '購入の通知が出る', buy.toast);
    check(buy.covers.length === 0, '購入の通知が、店の名前の札や開いている画面に重ならない', buy.covers);
    check(buy.gone, '購入の通知は、触れたあとでも時間で消える', buy.gone);
    check(buy.shown.length > 0, '買った物が店に置かれるところへ、店の絵が寄る',
      { 買った設備: buy.name, 演出: buy.shown });
    check(buy.icons > 0, '設備カードに、店に並ぶ物と同じ3Dの絵が出る', buy.icons);
    check(buy.stillBuyable === false,
      '購入した設備が、再読み込みせずに買えない状態へ変わる（差分が画面へ届いている）',
      { 買った設備: buy.id, まだ買えるままか: buy.stillBuyable });
  }

  // ── 模様替え（見た目だけが変わり、売上は変わらない）────────────────
  const look = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const cafe = async () => (await (await fetch('/api/state')).json()).progress.cafe;
    const label = () => document.querySelector('#cafeSceneSlot [aria-label]').getAttribute('aria-label');
    const cards = () => [...document.querySelectorAll('#cafePanellook [data-look]')];
    const pressed = () => cards().filter(c => c.getAttribute('aria-pressed') === 'true').map(c => c.dataset.tier).join();
    const earn = c => [c.nextOrderCash, c.passiveCashPerMinute, c.salesBonusPercent].join();
    const start = await cafe();
    document.getElementById('cafeTablook').click(); await wait(300);
    const text = document.getElementById('cafePanellook').innerText;
    const shops = cards().map(c => c.dataset.tier).join();
    cards()[0].click(); await wait(600);
    const newest = await cafe(), newestLabel = label();
    const slot = document.querySelector('#cafePanellook [data-look-slot]:not([data-look-slot="shop"])');
    const track = slot.dataset.lookSlot;
    slot.click(); await wait(300);
    const gear = cards().map(c => c.dataset.tier).join();
    cards()[cards().length - 1].click(); await wait(600);
    const old = await cafe(), oldPressed = pressed();
    document.getElementById('cafeTabequipment').click(); await wait(300);
    // 前の見た目にしている系統でも、新しい設備を買ったら、それがそのまま店に置かれる
    const buy = old.upgrades.concat(old.automation).find(u => (u.effectType || 'auto') === track && u.available);
    const button = document.querySelector('#cafePanelequipment .cafe-buy[data-id="' + buy.id + '"]');
    const able = !button.disabled;
    button.click(); await wait(700);
    const back = await cafe();
    const refuse = async body => (await fetch('/api/cafe/look', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;
    return { text, shops, level: start.level, newest: newest.looks.shop, newestLabel, track, gear, owned: old.upgrades.concat(old.automation).filter(u => u.equipped
        && (u.effectType || 'auto') === track).map(u => u.tier).join(), old: old.looks[track], oldPressed, able, bought: buy.tier, back: back.looks[track],
      earn: [earn(start), earn(newest), earn(old)].filter((e, i, all) => all.indexOf(e) === i).length,
      refused: [await refuse({ slot: 'shop', tier: start.level + 1 }), await refuse({ slot: 'roof', tier: 1 }), await refuse({ slot: 'shop' })].join() };
  })()`);
  check(look.text.indexOf('見た目だけが変わります。売上は変わりません。') >= 0 && look.shops === '4,3,2,1',
    '模様替えには開店済みの店だけが並び、見た目だけが変わると書いてある', look);
  check(look.newest === look.level && look.newestLabel.indexOf('見た目は') < 0, '最新の店を選ぶと、いまのランクの店に戻る', look);
  check(look.gear.split(',')[0] === look.owned && look.gear.endsWith('2,1') && look.old === 1 && look.oldPressed === '1'
    && look.able && look.back === look.bought, '設備は前の物の見た目に替えられ、新しい設備を買うとそれが店に置かれる', look);
  check(look.earn === 1, '見た目を替えても、売上はどれも変わらない', look);
  check(look.refused === '400,400,400', 'まだ開いていない店や、知らない場所は選べない', look);

  // ── 飾り（店内の物を買う → 同じ一覧から外の物を買う → 付け替える → しまう）────────
  const decor = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const cafe = async () => (await (await fetch('/api/state')).json()).progress.cafe;
    const card = id => document.querySelector('#cafePaneldecor [data-id="' + id + '"]');
    const label = () => document.querySelector('#cafeSceneSlot [aria-label]').getAttribute('aria-label');
    const placed = c => c.decor.filter(d => d.placed && !d.inside).map(d => d.id).join();
    document.querySelector('.cafe-view [data-view="inside"]').click();
    if (!document.getElementById('cafeTabdecor')) { document.getElementById('cafeTabequipment').click(); await wait(300); }
    document.getElementById('cafeTabdecor').click();
    await wait(300);
    const start = await cafe();
    const offered = [...document.querySelectorAll('#cafePaneldecor .cafe-decor-card')].map(c => c.dataset.id);
    const oneList = offered.join() === start.decor.map(d => d.id).join() && offered.length === 24
      && !document.querySelector('#cafePaneldecor [data-view]');
    const seen = () => document.querySelector('.cafe-view [aria-pressed="true"]').dataset.view;
    // 正体が見えるのは場所ごとに次の1つだけ。買うと、その次が影から変わる
    const secrets = () => [...document.querySelectorAll('#cafePaneldecor .cafe-decor-card.secret')];
    const secretBefore = secrets().map(c => c.dataset.id).join();
    const secretText = secrets().map(c => c.innerText.trim()).filter((t, i, all) => all.indexOf(t) === i).join();
    // 自動売上（2.5秒ごと）の描き直しで目印は消えるので、付いた瞬間を控えておく
    let mark = '';
    const watch = new MutationObserver(() => { if (card('cuckoo').classList.contains('just-revealed')) { mark = 'just-revealed '; } });
    watch.observe(document.getElementById('cafePanelBody'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    card('painting').click(); await wait(500);
    watch.disconnect();
    const secretAfter = secrets().map(c => c.dataset.id).join();
    const opened = mark + card('cuckoo').innerText.replace(/\\s+/g, ' ');
    const insideLabel = label();
    const sides = [seen()];
    const before = await cafe();
    card('boardsign').focus();
    card('boardsign').click();
    let shown = false;
    for (let i = 0; i < 25 && !shown; i++) { await wait(60); shown = !!document.querySelector('.cafe-scene.zooming'); }
    await wait(300);
    const bought = await cafe();
    const boughtLabel = label();
    sides.push(seen());
    const focused = (document.activeElement.dataset || {}).id;
    card('cupsign').click(); await wait(500);
    const second = placed(await cafe());
    const mid = await cafe();
    card('boardsign').click(); await wait(500);
    const back = await cafe();
    const pressed = card('boardsign').getAttribute('aria-pressed') + card('cupsign').getAttribute('aria-pressed');
    card('boardsign').click(); await wait(500);
    const none = await cafe();
    const shownPercent = document.querySelector('#cafePaneldecor .cafe-section-status b').textContent;
    return { oneList, secretBefore, secretText, secretAfter, opened, insideLabel, shownPercent, comfort: none.comfortPercent, sides: sides.join(), focused, shown, cost: before.decor.find(d => d.id === 'boardsign').cost, paid: before.cash - bought.cash,
      passive: before.passiveCashPerMinute, first: placed(bought), boughtLabel, second, back: placed(back), pressed,
      swapPaid: mid.cash - back.cash, none: placed(none), noneLabel: label(),
      kept: none.decor.filter(d => d.owned).map(d => d.id).join(), sales: [start.nextOrderCash, none.nextOrderCash] };
  })()`);
  check(decor.oneList && decor.insideLabel.indexOf('夕暮れの港の絵') >= 0,
    '「飾り」には店内と店の外の飾りが1つの一覧に並び、店内の物を買うと店内に置かれる', decor);
  check(decor.secretBefore === 'cuckoo,stainedglass,astroclock,persian,starrug,mosaicfloor,aquarium,grandpiano,bigtree,cupsign,neonsign,balloonsign,terrace,swing,rosearbor,doghouse,fountain,carousel' && decor.secretText === '？？？,？？？\n全問制覇すると選べます'
    && decor.secretAfter === 'stainedglass,astroclock,persian,starrug,mosaicfloor,aquarium,grandpiano,bigtree,cupsign,neonsign,balloonsign,terrace,swing,rosearbor,doghouse,fountain,carousel' && /just-revealed.*からくり時計.*コイン/.test(decor.opened),
    '飾りは場所ごとに次の1つだけ正体が見え、買うとその次が影から浮かび上がる', decor);
  check(decor.sides === 'inside,outside' && decor.focused === 'boardsign' && decor.boughtLabel.indexOf('夕暮れの港の絵') < 0,
    '店の外の飾りを押すと絵が店の外へ切り替わり、店内の飾りは外に出ない', decor);
  check(decor.first === 'boardsign' && decor.paid <= decor.cost && decor.paid >= decor.cost - decor.passive - 1
    && decor.boughtLabel.indexOf('黒板の立て看板') >= 0 && decor.shown,
    '飾りを買うと価格ぶん減り、店の外に置かれて、そこへ寄る', decor);
  check(decor.second === 'cupsign' && decor.back === 'boardsign' && decor.swapPaid <= 0 && decor.pressed === 'truefalse',
    '1か所に1つだけ置かれ、持っている飾りへは無料で付け替えられる', decor);
  check(decor.none === '' && decor.kept === 'painting,boardsign,cupsign' && decor.noneLabel.indexOf('看板') < 0,
    'もう一度押すとしまえて、手元には残る', decor);
  check(decor.comfort === 6 && decor.shownPercent === '+6%' && Math.abs(decor.sales[1] / decor.sales[0] - 1.06) < 0.002,
    '飾りを3つ買うと居心地が+6%になり、入るコインも6%増える。しまっても減らない', decor);

  // ── 自動売上（tickが回って加算されるか）────────────────────
  const passive = await ev(`(async () => {
    const a = (await (await fetch('/api/state')).json()).progress.cafe;
    await new Promise(r => setTimeout(r, 3000));
    const b = (await (await fetch('/api/state')).json()).progress.cafe;
    return { perMinute: a.passiveCashPerMinute, gained: b.cash - a.cash };
  })()`);
  check(passive.perMinute > 0 && passive.gained > 0, '画面表示中の自動売上が加算される', passive);

  // 入るたびに見せるとうるさいので、獲得の表示は1分ぶんをまとめて1回だけ。時計を進めて確かめる
  const shownGain = await ev(`(async () => {
    const gains = [];
    const watch = new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => {
      if (n.classList && n.classList.contains('cafe-passive-gain')) { gains.push(n.textContent); }
    })));
    watch.observe(document.body, { childList: true, subtree: true });
    const now = Date.now;
    let offset = 61000;
    Date.now = () => now() + offset;
    await new Promise(r => setTimeout(r, 3500));
    const first = gains.length;
    offset += 46000;
    await new Promise(r => setTimeout(r, 5000));
    Date.now = now;
    watch.disconnect();
    return { first, gains };
  })()`);
  check(shownGain.first === 1 && shownGain.gains.length === 1,
    '自動売上の獲得は、1分に1回だけまとめて表示する', shownGain);

  // ── 応答の形（画面が頼っている delta.progress が入っているか）──────
  //
  // ここは自動売上の加算を見たあとに置く。`cafe/passive/start` はセッションを張り替えるので、
  // 先にやると画面側のtickが止まり、上の検査が誤って落ちる（単一利用者向けの割り切り）。
  //
  // 画面は購入の応答に入る delta で残高と設備を描き直す。ここが落ちても、開いている間は
  // 自動売上のtick（2.5秒ごと）が同じ delta を運んでくるため画面は自力で復帰してしまい、
  // 見た目だけでは気づけない（実際にこの検査を作るとき、delta を落としても通ってしまった）。
  // そのため応答そのものを確かめる。
  const contract = await ev(`(async () => {
    const post = async (path, body) => {
      const res = await fetch('/api/' + path, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      return { status: res.status, json: await res.json() };
    };
    const out = {};
    const cafe = (await (await fetch('/api/state')).json()).progress.cafe;
    const next = cafe.upgrades.find(u => u.available && !u.owned && u.cost <= cafe.cash);
    if (next) {
      const r = await post('cafe/purchase', { id: next.id });
      out['cafe/purchase'] = r.status === 200
        && typeof (((r.json.delta || {}).progress || {}).cafe || {}).cash === 'number';
    }
    for (const [path, body] of [['cafe/items/seen', {}],
                                ['cafe/passive/start', { sessionId: 'ui-check' }],
                                ['cafe/passive/guest', { sessionId: 'ui-check' }],
                                ['cafe/passive/away', { sessionId: 'ui-check' }],
                                ['cafe/passive/stop', { sessionId: 'ui-check' }]]) {
      const r = await post(path, body);
      out[path] = r.status === 200
        && typeof (((r.json.delta || {}).progress || {}).cafe || {}).cash === 'number';
    }
    return out;
  })()`);
  for (const [path, ok] of Object.entries(contract)) {
    check(ok, `${path} の応答に delta.progress が入っている`);
  }


  // ── お客さんが買うとコインが入り、離れていた間の売上は入ったときに知らせる ──────
  //
  // 会計は絵の中の人が注文を終えたときに起き、いつ来るかは決まっていない（毎分1〜5人）ので、
  // 絵の時計だけを早回しして待つ。離れている間のほうは45秒に1人で、進捗に34秒ぶんを入れてある。
  // 上の検査がセッションを張り替えたので、画面が気づいて手放すのを待ってから入り直す。
  await ev(`location.hash = '#menu'`);
  await sleep(3500);
  await ev(`(() => {
    window.__guests = [];
    const real = window.fetch;
    window.fetch = async function (url, options) {
      const before = Number(window.__cups);
      const res = await real.apply(this, arguments);
      if (/cafe[/]passive[/]/.test(String(url))) {
        window.__cups = (await res.clone().json()).delta.progress.cafe.cups;
      }
      if (/cafe[/]passive[/]guest$/.test(String(url))) {
        res.clone().json().then(body => window.__guests.push(
          { cash: body.passive.cash, cups: body.delta.progress.cafe.cups - before }));
      }
      return res;
    };
    const frame = window.requestAnimationFrame;
    let clock = performance.now();
    window.requestAnimationFrame = draw => frame.call(window, () => { clock += 100; draw(clock); });
    window.__slowDown = () => { window.requestAnimationFrame = frame; };
    location.hash = '#cafe';
  })()`);
  let guest = null;
  for (let i = 0; i < 90 && !guest; i++) {
    await sleep(1000);
    guest = await ev(`window.__guests.find(g => g.cash > 0) || null`);
  }
  const oneTask = await ev(`(async () => (await (await fetch('/api/state')).json()).progress.cafe)()`);
  check(guest && guest.cups === 1 && guest.cash === Math.floor(oneTask.nextOrderCash / oneTask.orderCups),
    '店の絵の中でお客さんが買うと、コーヒーが1杯、問題と同じ値段で売れる',
    { guest, 一問の売上: oneTask.nextOrderCash, 一問の杯数: oneTask.orderCups });

  await ev(`window.__slowDown(); location.hash = '#1-1'`);
  await sleep(12000);
  // 出た通知の上へマウスを乗せる（出る所は窓の大きさで変わるので、測ってから動かす）
  const spot = await ev(`(async () => {
    location.hash = '#cafe';
    await new Promise(r => setTimeout(r, 1200));
    const box = document.getElementById('toast').getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x, y: spot.y });
  const away = await ev(`(async () => {
    const cash = async () => (await (await fetch('/api/state')).json()).progress.cafe.cash;
    const text = (document.getElementById('toast').innerText || '').replace(/\s+/g, ' ');
    const shown = document.getElementById('toast').classList.contains('show');
    const under = document.getElementById('toast').matches(':hover');
    await new Promise(r => setTimeout(r, 5500));
    const gone = !document.getElementById('toast').classList.contains('show');
    const log = JSON.parse(localStorage.getItem('jq-coin-log') || '[]').length;
    location.hash = '#menu';
    await new Promise(r => setTimeout(r, 800));
    location.hash = '#cafe';
    await new Promise(r => setTimeout(r, 1200));
    return { shown, under, gone, text, cash: await cash(), log,
      again: document.getElementById('toast').classList.contains('show') };
  })()`);
  check(away.shown && /問題を解いている間の売上/.test(away.text) && /[+][0-9.,万億]+コイン/.test(away.text) && /お客さん3人と自動売上/.test(away.text)
    && !/残高|杯/.test(away.text),
    'レッスンからカフェへ入ると、その間の売上を知らせる（3店舗に1人ずつ）', away);
  check(away.under && away.gone, 'その間の売上の知らせは、マウスが乗っていても時間で消える', away);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  check(!away.again, '知らせた売上は、すぐ入り直しても繰り返さない', away);

  // ── セットボーナスは、対象の5つと今のLvが見て分かる ────────────────
  //
  // 以前は「自動売上を除く5種類」「あと5種類」とだけ出て、どの設備のことか分からなかった。
  await ev(`document.getElementById('cafePanelequipment') || (document.getElementById('cafeTabgear') || document.getElementById('cafeTabequipment')).click()`);
  await sleep(300);
  const synergy = await ev(`(async () => {
    const cafe = (await (await fetch('/api/state')).json()).progress.cafe;
    const banner = document.querySelector('#cafePanelequipment .cafe-synergy-banner');
    if (!banner) { return { error: '帯が無い' }; }
    const want = ['sales', 'cups', 'chapter', 'tips', 'review'].map(type => {
      const gear = cafe.upgrades.find(u => u.effectType === type && u.equipped);
      return 'Lv.' + (gear ? gear.tier : 0);
    });
    const rows = [...banner.querySelectorAll('li')];
    return { title: (banner.querySelector('.cafe-synergy-title b') || {}).textContent || '',
      text: banner.querySelector('p').textContent, goal: cafe.nextSynergyRank, want: want,
      names: rows.map(li => li.textContent), levels: rows.map(li => li.querySelector('b').textContent),
      left: rows.filter(li => !li.classList.contains('done')).length, missing: cafe.nextSynergyMissingTracks,
      fits: banner.scrollWidth <= banner.clientWidth };
  })()`);
  check(!synergy.error && synergy.title === 'セットボーナス' && synergy.text.indexOf('Lv.' + synergy.goal) >= 0 && /\+\d+%/.test(synergy.text),
    'セットボーナスに、そろえるLvと増える割合が出る', synergy);
  check(!synergy.error && synergy.names.length === 5 && synergy.levels.join() === synergy.want.join()
    && synergy.left === synergy.missing && synergy.fits, '対象の5つと今のLvが並び、足りない物が見て分かる', synergy);

  // ── 復習手当の設備が設備の画面に出ているか ────────────────
  //
  // 常連サービス系統（今日の1杯目）を差し替えた系統。系統の一覧は
  // `web/app.js` の trackOrder / EQUIPMENT_LABEL / EQUIPMENT_HELP の3か所に散っているので、
  // どれか1つを直し忘れると「設備が出ない」「?の説明が注文売上になる」で気づく。
  await ev(`location.hash = '#cafe'`);
  await sleep(1200);
  await ev(`document.getElementById('cafePanelequipment') || (document.getElementById('cafeTabgear') || document.getElementById('cafeTabequipment')).click()`);
  await sleep(300);
  const reviewTrack = await ev(`(() => {
    const labels = [...document.querySelectorAll('#cafePanelequipment .equipment-title-row > b')]
      .map(n => n.textContent.trim());
    const help = document.getElementById('equipmentHelp-review');
    const effect = document.querySelector('#cafePanelequipment .effect-review .equipment-next em');
    return {
      labels: labels,
      helpTitle: help ? (help.textContent || '').trim().slice(0, 40) : '',
      effect: effect ? effect.textContent.trim() : ''
    };
  })()`);
  check(reviewTrack.labels.indexOf('復習手当') >= 0,
    '設備の画面に復習手当が出ている', reviewTrack.labels);
  check(reviewTrack.labels.indexOf('常連サービス') < 0,
    '差し替えた常連サービスは残っていない', reviewTrack.labels);
  check(reviewTrack.helpTitle.indexOf('復習手当') >= 0,
    '「?」の説明が復習手当のものになっている', reviewTrack.helpTitle);
  check(/^復習報酬 \+\d+%$/.test(reviewTrack.effect), '復習手当のカードに「復習報酬 +N%」が出ている', reviewTrack.effect);

  // ── 期限が来た問題を復習で通すとコインが入り、通知と履歴に残るか ──────
  //
  // この検査の進捗は「2026-08-10 にクリア」なので、40問すべて期限切れである
  // （初回の期限は翌日または3日後）。★は増えないので、**入るのはコインだけ**。
  // `check_learn_ui.js` の復習の節は、その場でクリアした問題＝期限前を見ているので
  // 「早めの復習」の小額の側しか通らない。**満額（期限が来た問題）はここで見る**。
  // 自動売上が同時に動いているので、残高の差では測らない。**獲得の履歴に1件増えたか**を見る
  // （履歴の cash は、その回に払われた額そのもの）。
  const solutionCode = await ev(`(async () => {
    const r = await fetch('api/solution', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lessonId: '1-1', taskId: '1' })
    });
    return (await r.json()).solution || '';
  })()`);
  check(solutionCode.length > 0, '模範解答を取れた（この検査の前提）',
    solutionCode.slice(0, 40));

  const paid = await ev(`(async () => {
    const logOf = () => { try { return JSON.parse(localStorage.getItem('jq-coin-log') || '[]'); }
                          catch (e) { return []; } };
    const before = logOf().length;
    location.hash = '#review/1-1/1';
    for (let i = 0; i < 40 && !document.querySelector('#task-1 .editor-input'); i++) {
      await new Promise(r => setTimeout(r, 250));
    }
    const ta = document.querySelector('#task-1 .editor-input');
    if (!ta) { return { missing: true }; }
    ta.value = ${JSON.stringify(solutionCode)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('submitBtn-1').click();
    for (let i = 0; i < 60; i++) {
      const card = document.querySelector('#result-1 .card-result');
      if (card && !card.querySelector('.spinner')) { break; }
      await new Promise(r => setTimeout(r, 250));
    }
    await new Promise(r => setTimeout(r, 900));
    const toast = document.getElementById('toast');
    const log = logOf();
    return {
      added: log.length - before,
      passed: !!document.querySelector('#result-1 .card-result.ok'),
      toastShown: toast.classList.contains('show'),
      reward: ((document.querySelector('#result-1 .pass-reward') || {}).textContent || '').trim(),
      newest: log.length ? { reason: log[0].reason, cash: log[0].cash, star: !!log[0].newStar } : null
    };
  })()`);
  check(!paid.missing && paid.passed, '復習でも模範解答が合格になる（この検査の前提）', paid);
  check(paid.added === 1 && paid.newest && paid.newest.cash > 0,
    '期限が来た問題を復習で通すとコインが入る', paid);
  check(paid.reward.indexOf('コイン') >= 0 && !paid.toastShown,
    '復習の報酬は採点結果の1枚だけに出る（右上の通知は出ない）', paid);
  check(paid.newest && paid.newest.reason === '復習の注文',
    '獲得の履歴に「復習の注文」として残る', paid.newest);
  check(paid.newest && !paid.newest.star, '★は付けない（増えたのはコインだけ）', paid.newest);

  // 同じ問題をもう一度通しても入らない（通した時点で期限が先へ動いている）
  const second = await ev(`(async () => {
    const logOf = () => { try { return JSON.parse(localStorage.getItem('jq-coin-log') || '[]'); }
                          catch (e) { return []; } };
    const before = logOf().length;
    document.getElementById('toast').classList.remove('show');
    document.getElementById('submitBtn-1').click();
    for (let i = 0; i < 60; i++) {
      const card = document.querySelector('#result-1 .card-result');
      if (card && !card.querySelector('.spinner')) { break; }
      await new Promise(r => setTimeout(r, 250));
    }
    await new Promise(r => setTimeout(r, 900));
    return {
      added: logOf().length - before,
      reward: !!document.querySelector('#result-1 .pass-reward'),
      toastShown: document.getElementById('toast').classList.contains('show')
    };
  })()`);
  check(second.added === 0, '同じ日の2回目はコインが入らない', second);
  check(!second.toastShown && !second.reward, '2回目は報酬の表示も通知も出ない', second);

  // ── 買い物の通知に、上がった効果が「前 → 後」で出る ───────────────
  await ev(`location.hash = '#cafe'`);
  await sleep(1200);
  const gains = await ev(`(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const cafe = async () => (await (await fetch('/api/state')).json()).progress.cafe;
    const open = async id => {
      if (id === 'decor') { document.getElementById('cafeTabdecor').click(); await wait(300); return; }
      const tab = document.getElementById('cafeTab' + id);
      if (tab.getAttribute('aria-expanded') !== 'true') { tab.click(); await wait(300); }
    };
    const num = text => Number(text.replace(/[^0-9.]/g, ''));
    const buy = async button => {
      button.click(); await wait(1100);
      const rows = {};
      document.querySelectorAll('#toast .toast-gains > div').forEach(row => {
        rows[row.querySelector('dt').textContent] = row.querySelector('dd').textContent; });
      return { rows, effect: (document.querySelector('#toast .toast-effect') || {}).textContent || '' };
    };
    const out = {};
    await open('equipment');
    const c0 = await cafe();
    out.chapter = await buy(document.querySelector('.effect-chapter .cafe-buy'));
    const c1 = await cafe();
    out.chapterRight = out.chapter.rows['章ボーナス'] === (c0.chapterBonusPercent ? '+' + c0.chapterBonusPercent.toLocaleString('ja-JP') + '%' : 'なし')
      + ' → +' + c1.chapterBonusPercent.toLocaleString('ja-JP') + '%';
    out.sales = await buy(document.querySelector('.effect-sales .cafe-buy'));
    const c2 = await cafe();
    out.salesRight = (out.sales.rows['注文売上'] || '').endsWith('→ +' + c2.salesBonusPercent.toLocaleString('ja-JP') + '%')
      && /→ .*\\+[0-9.]+%$/.test(out.sales.rows['1問売上'] || '');
    out.auto = await buy(document.querySelector('.cafe-automation-buy'));
    await open('decor');
    out.decor = await buy([...document.querySelectorAll('.cafe-decor-card')].find(b => !b.disabled && !b.classList.contains('owned') && !b.classList.contains('secret')));
    await open('items');
    const goods = () => CafeScene.shelfView().goods.map(g => g.name);
    for (let i = 0; i < 40 && CafeScene.shelfView().near < 1; i++) { await wait(100); }
    const itemButton = document.querySelector('#cafePanelitems .cafe-item-buy:not(:disabled)');     // 待つ間に描き替わるので、ここで取る
    const item = c2.items.find(i => i.id === itemButton.dataset.id);
    const before = goods();
    out.item = await buy(itemButton);
    const prop = CafeScene.propOf('item', item);
    for (let i = 0; i < 40 && goods().indexOf(prop) < 0; i++) { await wait(100); }
    out.shelf = { prop, before, after: goods() };
    // 棚の品を押すと揺れて、名前と効果を言う
    const good = CafeScene.shelfView().goods.find(g => g.name === prop);
    if (!good) { out.shelf.toast = document.getElementById('toast').textContent; out.shelf.said = ''; out.shelf.name = item.name; return out; }
    const tap = (x, y) => {
      const slot = document.getElementById('cafeSceneSlot');
      ['pointerdown', 'pointerup'].forEach(type => slot.dispatchEvent(new PointerEvent(type,
        { pointerId: 1, pointerType: 'touch', button: 0, clientX: x, clientY: y, bubbles: true })));
    };
    const capture = Element.prototype.setPointerCapture;
    Element.prototype.setPointerCapture = () => {};      // 作り物のイベントには、つかむ指が無い
    tap(good.x, good.y);
    await wait(150);
    out.shelf.said = [...document.querySelectorAll('.cafe-say')].map(n => n.textContent).join();
    out.shelf.shook = CafeScene.shelfView().goods.find(g => g.name === prop).shaking;
    // 閉じると店全体へ戻り、店の中の棚を押すと、また同じ画面が開く
    document.querySelector('.cafe-panel-close').click();
    for (let i = 0; i < 40 && CafeScene.shelfView().near > 0; i++) { await wait(100); }
    await wait(500);
    const view = CafeScene.shelfView();
    out.shelf.wide = view.near === 0 && view.goods.length === out.shelf.after.length;
    tap((view.from[0] + view.to[0]) / 2, (view.from[1] + view.to[1]) / 2);
    await wait(300);
    out.shelf.reopened = !!document.getElementById('cafePanelitems');
    Element.prototype.setPointerCapture = capture;
    out.shelf.name = item.name;
    out.itemRight = out.item.effect === item.description;
    return out;
  })()`);
  check(gains.chapterRight && Object.keys(gains.chapter.rows).length === 1 && gains.salesRight,
    '設備を買った通知に、上がった効果だけが「前 → 後」で出る', gains);
  check('自動売上 / 分' in gains.auto.rows && '居心地' in gains.decor.rows && '1問売上' in gains.decor.rows,
    '自動営業と飾りを買った通知にも、上がった効果が出る', gains);
  check(gains.itemRight, 'アイテムを買った通知に、その効果の説明が出る', gains.item);
  check(gains.shelf.before.indexOf(gains.shelf.prop) < 0 && gains.shelf.after.length === gains.shelf.before.length + 1
      && gains.shelf.after.indexOf(gains.shelf.prop) >= 0,
    '買ったアイテムが、店の棚に1つ増える', gains.shelf);
  check(gains.shelf.said.indexOf(gains.shelf.name) >= 0 && gains.shelf.shook, '棚の品を押すと揺れて、名前と効果を吹き出しで出す', gains.shelf);
  check(gains.shelf.wide && gains.shelf.reopened, '閉じると店全体に戻って棚には品が残り、店の中の棚を押すとまた開く', gains.shelf);

  // ── 全問制覇のあと: 感謝の手紙と、自分で建てる次の店 ───────────────
  //
  // 全問を解く代わりに、応答のカフェの部分だけを差し替えて、まだの人・制覇した直後・着工できる・工事中の画面を出す。
  // 規則そのもの（着工・開店・感謝の手紙）は check-achievements.sh と simulate-cafe.sh が本物で確かめる。
  // 読み直すと例外の控えも消えるので、そのつど移しておく
  const caught = [];
  const keepErrors = async () => caught.push(...await ev(`window.__jqErrors || []`));
  const finished = async (over, letterRead) => {
    await keepErrors();
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const over = ${JSON.stringify(over)};
      ${letterRead ? `localStorage.setItem('jq-thanks-read', '1');` : `localStorage.removeItem('jq-thanks-read');`}
      const real = window.fetch;
      const letter = { id: 'thanks_letter', name: '感謝の手紙', emoji: '💌', description: '', cost: 0, owned: true, effects: [{ type: 'thanks_percent', value: 5 }] };
      window.__posted = [];
      window.fetch = async function (url, options) {
        window.__posted.push(String(url));
        if (/frontier/.test(String(url))) { return new Response('{}', { headers: { 'Content-Type': 'application/json' } }); }
        const res = await real.apply(this, arguments);
        if (!/json/.test(res.headers.get('Content-Type') || '')) { return res; }
        const body = await res.json();
        const progress = body.progress || (body.delta || {}).progress;
        if (progress && progress.cafe) {
          Object.assign(progress.cafe, { level: 16, levelTitle: 'Java Café 永遠の殿堂', levelThreshold: 0, nextLevelStars: null }, over);
          if (over.allCleared) { progress.cafe.items = (progress.cafe.items || []).concat(letter); }
        }
        if (over.allCleared && body.chapters) { body.chapters.forEach(c => { c.clearedCount = c.taskCount; }); }
        return new Response(JSON.stringify(body), { status: res.status, headers: { 'Content-Type': 'application/json' } });
      };
    })()` });
    await ev(`location.hash = '#cafe'`);
    await send('Page.reload');
    await sleep(3600);
    const got = await ev(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const overlay = document.getElementById('overlay');
      const letter = overlay.hidden ? '' : overlay.textContent.replace(/\\s+/g, ' ');
      const text = (document.querySelector('.cafe-next-level') || {}).textContent;
      const buffs = [...document.querySelectorAll('.cafe-buff')].map(b => b.textContent).join(' / ');
      if (letter) { overlay.querySelector('#overlayActions button').click(); } else { document.getElementById('cafeTabrecord').click(); }
      await wait(400);
      const card = document.querySelector('.cafe-frontier');
      const button = document.getElementById('cafeFrontierBtn');
      const out = { letter, text, buffs, closed: overlay.hidden, panel: !!document.getElementById('cafePanelrecord'), card: card && card.textContent.replace(/\\s+/g, ' '),
        pic: card && card.querySelector('img').getAttribute('src'), drawn: card && card.querySelector('img').naturalWidth > 0,
        button: button && !button.disabled, shops: document.querySelectorAll('.cafe-journey .next').length };
      if (out.button) { button.click(); await wait(300); out.posted = window.__posted.some(url => /cafe[/]frontier[/]start/.test(url)); }
      const again = document.getElementById('cafeTabitems');
      if (again) {
        again.click(); await wait(300);
        const owned = [...document.querySelectorAll('.cafe-item-card.owned .cafe-item-action')].map(each => each.textContent);
        out.sameButtons = owned.length > 0 && owned.every(each => each === '所持中');
      }
      return out;
    })()`);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    return got;
  };
  const site = { level: 17, title: '未踏の星の開拓カフェ', cost: 5e19, answers: 136, tasks: 100, building: false, done: 0, site: 0 };
  const yet = await finished({ allCleared: false, cash: 5e17, frontier: site }, false);
  check(!yet.letter && /次の店まで あと ★\d+/.test(yet.text) && /すべてクリアすると、建て始められます/.test(yet.card) && yet.button === null
    && yet.shops === 0 && yet.card.indexOf('未踏の星') < 0 && /thumb-17/.test(yet.pic) && yet.drawn,
    '最高ランクの店で全問制覇がまだなら、残りの★と影だけの次の店が出て、手紙はまだ出ない', yet);
  const broke = await finished({ allCleared: true, cash: 0, frontier: site, rushOwned: true, comboOwned: true, reviewHits: null }, false);
  check(/全問制覇、おめでとうございます.*本当にありがとうございました.*オーナーより.*持っているコインの5%/.test(broke.letter) && broke.closed && broke.panel && broke.sameButtons,
    '全問制覇した人がカフェに入ると感謝の手紙が届き、「次の店を見る」で成長記録が開き、手紙のカードもほかの品と同じ「所持中」になる', broke);
  check(broke.button === false && /あと 5,000京コイン.*あと136問の正解で届きます.*王冠.*早くなります/.test(broke.card)
    && !/ラッシュ|コンボ/.test(broke.buffs),
    'コインを使い切っていても、あと何問で着工できるかが分かり、王冠が無ければ動かないコンボとラッシュは出ない', broke);
  const ready = await finished({ allCleared: true, cash: 6e19, frontier: site, rushOwned: true, comboOwned: true,
    reviewHits: { comboNextIn: 1, rushCharge: 0, rushRemaining: 2 } }, true);
  check(!ready.letter && ready.button && ready.posted, '手紙は1度だけで、コインが足りれば着工できる', ready);
  check(/満席ラッシュ発動中！ あと2問/.test(ready.buffs) && /次の復習が5問コンボ/.test(ready.buffs),
    '王冠があれば、全問制覇のあとは復習でのコンボとラッシュが出る', ready.buffs);
  const midway = await finished({ allCleared: true, cash: 2e17, frontier: Object.assign({}, site, { building: true, done: 41, site: 2 }) }, true);
  check(/次の店の工事 41 \/ 100問/.test(midway.text) && /site-17-2/.test(midway.pic) && midway.drawn && /あと59問の正解で開店/.test(midway.card),
    '工事中は、進んだ問題数と、その段階の工事の絵が出る', midway);
  await keepErrors();
  await send('Page.reload');
  await sleep(1500);

  // ── 学習画面へ戻れるか（振り分けが壊れていないか）──────────
  await ev(`location.hash = '#1-1'`);
  await sleep(1500);
  const lesson = await ev(`(() => ({
    hash: location.hash,
    heading: ((document.querySelector('.lesson-h1') || document.querySelector('h1') || {}).textContent || '').trim(),
    editors: document.querySelectorAll('.editor-input').length
  }))()`);
  check(lesson.hash === '#1-1' && lesson.editors > 0, 'レッスン画面とエディタが描ける', lesson);

  const errors = caught.concat(await ev(`window.__jqErrors || []`));
  check(errors.length === 0, '画面のJavaScriptが例外を出していない', errors);

  close();
  if (failures > 0) {
    console.log(`\n${RED}カフェ画面の検査に失敗しました（${failures}件）${RESET}`);
    process.exit(1);
  }
  console.log(`\n${GREEN}CAFE UI OK: 描画・一画面の構成・外観と店内・成長記録・購入・自動売上・復習手当・期限ぶんの復習報酬（通知と履歴）・全問制覇の手紙と次の店・学習画面への復帰を確認しました${RESET}`);
})().catch(e => {
  console.error(`${RED}検査を実行できませんでした: ${e.message}${RESET}`);
  process.exit(1);
});
