/*
 * コードを書く欄（web/editor.js）のキー操作をブラウザで確かめる。check-editor-ui.sh から呼ばれる。
 *
 * 引数: <アプリのポート> <ChromeのCDPポート>
 *
 * いちばん見たいのは**閉じ記号の打ち抜け**である。通り抜けてよいのは「エディタが自動で足した
 * 閉じ記号」の前だけで、ひな形にあった `)` や自分で書いた `)` の前では打った文字が入らなければ
 * ならない。この判定は位置の記憶（`web/editor.js` の `_autoClosed`）に頼っており、記憶が
 * 編集でずれると「打った `)` が消える」か「`)` が重なる」のどちらかになる。どちらも
 * **書いた本人にしか見えない**ので、ここで打鍵そのものを送って確かめる。
 *
 * 引用符も同じ枠組みで見る。`"` は開きと閉じが同じ記号なので、足してよい場面の判断が
 * かっこより難しい ― 文字列の中では足さず、テキストブロック（`"""`）を打つ途中でも
 * 足してはいけない（第18章に、学習者が `"""` を自分で打つ問題がある）。
 *
 * `sysout` の案内は**教材の本文**（`2-1` の解説の最後）にある。案内カードを出す形は
 * やめたので、ここで見るのは「解説にその案内が載っていること」だけである
 * ―― 打ち方を変えたときに、教材の記述が取り残されるのを防ぐため。
 *
 * 落とし穴を3つ踏んであるので、真似するときは注意する。
 *   ・同じURLへ Page.navigate してもページは読み直されない（ハッシュ移動と見なされる）。
 *     about:blank を経由してから開く。
 *   ・文字入力は `Input.dispatchKeyEvent` で記号の `code` を作るのが面倒なので、
 *     ふつうの文字は `Input.insertText` に任せる。ただし**かっこ類は keydown を見ている**ので、
 *     `(` `)` `{` などは必ずキーイベントで送る（insertText では補助が働かない）。
 *   ・「打鍵で書いた状態」と「貼り付け・ひな形で出来た状態」は別物である。前者だけが
 *     打ち抜けの対象になるので、後者は textarea へ直接代入して作る。
 */
const fs = require('fs');
const path = require('path');

const PORT = process.argv[2];
const CDP = process.argv[3];
const GREEN = '\x1b[32m', RED = '\x1b[31m', RESET = '\x1b[0m';

/** 検査に使うレッスンと問題。単一ファイル問題であればどれでも成り立つ。 */
const LESSON = '1-1';
const TASK = '1';
/**
 * `sysout` の案内を載せているレッスン（第2章の最初の練習問題）。解説の本文に書いてあるので、
 * 文言を変えるときは `content/ch02-variables.json` の `2-1` を直す。
 */
const TIP_LESSON = '2-1';
/** 解説に :::more があるレッスン。教材を直すと場所が動くので、決め打ちにせず教材から探す。 */
const MORE_LESSON = (() => {
  const dir = path.join(__dirname, '..', 'content');
  for (const file of fs.readdirSync(dir).filter(f => /^ch.*\.json$/.test(f)).sort()) {
    const lessons = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).lessons || [];
    const found = lessons.find(l => [].concat(l.explanation).join('\n').indexOf(':::more') >= 0);
    if (found) { return found.id; }
  }
  throw new Error(':::more のあるレッスンが教材に見つかりません');
})();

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

/**
 * キーイベントに必要な `code` と仮想キーコード。US配列で送る。
 * `modifiers: 8` は Shift（`)` は Shift+0、`{` は Shift+[ など）。
 */
const KEYS = {
  '(': { code: 'Digit9', vk: 57, modifiers: 8 },
  ')': { code: 'Digit0', vk: 48, modifiers: 8 },
  '{': { code: 'BracketLeft', vk: 219, modifiers: 8 },
  '}': { code: 'BracketRight', vk: 221, modifiers: 8 },
  '[': { code: 'BracketLeft', vk: 219, modifiers: 0 },
  ']': { code: 'BracketRight', vk: 221, modifiers: 0 },
  ';': { code: 'Semicolon', vk: 186, modifiers: 0 },
  '"': { code: 'Quote', vk: 222, modifiers: 8 }
};

(async () => {
  const { send, close } = connect(await pageTarget());
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  // 編集したJSが読み込まれないまま通ってしまわないように
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__jqErrors = [];'
      + 'window.addEventListener("error", e => window.__jqErrors.push(String(e.message)));'
      + 'window.addEventListener("unhandledrejection", e => window.__jqErrors.push(String(e.reason)));'
  });

  const ev = async expression => {
    const r = await send('Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error((d.exception && d.exception.description) || JSON.stringify(d));
    }
    return r.result.value;
  };

  /** かっこ類・記号を打鍵として送る（keydown を見ている補助を働かせるため）。 */
  const key = async ch => {
    const k = KEYS[ch];
    if (!k) { throw new Error('KEYS に無い文字です: ' + ch); }
    const common = { key: ch, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk,
                     modifiers: k.modifiers };
    await send('Input.dispatchKeyEvent',
      Object.assign({ type: 'keyDown', text: ch, unmodifiedText: ch }, common));
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, common));
    await sleep(90);
  };
  /** Tab / Backspace / Delete のような文字を持たないキー。 */
  const special = async (name, code, vk) => {
    const common = { key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, common));
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, common));
    await sleep(140);
  };
  const tab = () => special('Tab', 'Tab', 9);
  const backspace = () => special('Backspace', 'Backspace', 8);
  const del = () => special('Delete', 'Delete', 46);
  /**
   * Ctrl + 英字。人が打つのと同じ順序で送る ― **Control の keydown を先に出す**。
   * これを省くと、`Control` を押した瞬間に窓が閉じる不具合を見逃す
   * （そのkeydownでも `ctrlKey` は true なので、窓を閉じる判断に落ちてしまう）。
   *
   * `text` を付けないのも要点で、付けると制御文字が入ってしまう。
   * CDP の modifiers は Alt=1 / Ctrl=2 / Meta=4 / Shift=8。
   */
  const ctrlLetter = async ch => {
    const vk = ch.toUpperCase().charCodeAt(0);
    const ctrlDown = { key: 'Control', code: 'ControlLeft', modifiers: 2,
                       windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17 };
    const letter = { key: ch, code: 'Key' + ch.toUpperCase(), modifiers: 2,
                     windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, ctrlDown));
    await sleep(60);
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, letter));
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, letter));
    await send('Input.dispatchKeyEvent',
      Object.assign({ type: 'keyUp' }, ctrlDown, { modifiers: 0 }));
    await sleep(150);
  };
  /** Ctrl + /（行コメントの切り替え）。 */
  const ctrlSlash = async () => {
    const common = { key: '/', code: 'Slash', modifiers: 2,
                     windowsVirtualKeyCode: 191, nativeVirtualKeyCode: 191 };
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, common));
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, common));
    await sleep(120);
  };
  /** Control を押して離すだけ（何も起きてはいけない）。 */
  const ctrlAlone = async () => {
    const common = { key: 'Control', code: 'ControlLeft',
                     windowsVirtualKeyCode: 17, nativeVirtualKeyCode: 17 };
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown', modifiers: 2 }, common));
    await sleep(120);
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp', modifiers: 0 }, common));
    await sleep(120);
  };
  /** ふつうの文字。記号の code を作らずに済ませる。 */
  const write = async s => { await send('Input.insertText', { text: s }); await sleep(90); };

  /** 補完の窓の状態（開いているか・何番目を選んでいるか）。 */
  const candidate = () => ev(`(() => {
    const pop = document.querySelector('.cmp-popup');
    if (!pop || pop.hidden) { return { open: false }; }
    const items = Array.prototype.slice.call(pop.querySelectorAll('.cmp-item'));
    const at = items.findIndex(n => n.classList.contains('is-selected'));
    const labels = pop.querySelectorAll('.cmp-item .cmp-label');
    return { open: true, count: items.length, index: at,
             selected: at >= 0 && labels[at] ? labels[at].textContent : null };
  })()`);

  const focusEditor = async value => ev(`(() => {
    const ta = document.querySelector('#task-${TASK} .editor-input');
    ta.focus();
    ta.value = ${JSON.stringify(value)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.selectionStart = ta.selectionEnd = ta.value.length;
    return true;
  })()`);

  /** 打鍵で書いたのではない状態（ひな形・貼り付け相当）を作る。`|` がカーソル。 */
  const preset = async marked => {
    const caret = marked.indexOf('|');
    await focusEditor(marked.replace('|', ''));
    await ev(`(() => {
      const ta = document.querySelector('#task-${TASK} .editor-input');
      ta.selectionStart = ta.selectionEnd = ${caret};
      return true;
    })()`);
    await sleep(120);
  };
  const clear = async () => { await focusEditor(''); await sleep(120); };
  /** いまの中身とカーソル位置を `|` 入りの1行で返す。 */
  const read = () => ev(`(() => {
    const ta = document.querySelector('#task-${TASK} .editor-input');
    return ta.value.slice(0, ta.selectionStart) + '|' + ta.value.slice(ta.selectionStart);
  })()`);

  // ── 前提 ────────────────────────────────────────────────
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(300);
  await send('Page.navigate', { url: `http://localhost:${PORT}/#${LESSON}` });
  await sleep(2000);
  // 問題は「解説」の次の段にある。隠れた欄にはカーソルが入らないので、先に段を開く
  const openStep = key => ev(`(() => {
    const tab = document.querySelector('.lesson-step[data-step="${key}"]');
    if (tab) { tab.click(); }
    return !!tab;
  })()`);
  await openStep('task-' + TASK);
  const ready = await ev(`(() => ({
    editors: document.querySelectorAll('#task-${TASK} .editor-input').length,
    hash: location.hash
  }))()`);
  check(ready.editors === 1 && ready.hash === `#${LESSON}`,
    `${LESSON}#${TASK} のコード欄が1つ描けている`, ready);
  if (ready.editors !== 1) {
    console.log(`${RED}この検査は ${LESSON}#${TASK} を単一ファイル問題として触ります。`
      + `教材を変えたなら、対象を差し替えてください（tools/check_editor_ui.js の LESSON / TASK）${RESET}`);
    close();
    process.exit(1);
  }

  // ── 自動で閉じる ────────────────────────────────────────
  await clear();
  await write('println');
  await key('(');
  check(await read() === 'println(|)', '`(` を打つと `)` が自動で入り、カーソルは間に残る', await read());
  await clear();
  await key('{');
  check(await read() === '{|}', '`{` も自動で閉じる', await read());
  await clear();
  await key('[');
  check(await read() === '[|]', '`[` も自動で閉じる', await read());
  await preset('println(|abc)');
  await key('(');
  check(await read() === 'println((|abc)',
    '直後が英数字なら閉じ記号を足さない（既存の語を壊さない）', await read());

  // ── 打ち抜けは「自動で足した閉じ記号」の前だけ ──────────────────
  await clear();
  await write('println');
  await key('(');
  await write('a');
  await key(')');
  check(await read() === 'println(a)|',
    '自動で入った `)` の前で `)` を打つと通り抜ける（`))` にならない）', await read());
  await key(';');
  check(await read() === 'println(a);|', '続けて `;` を打つとかっこの外へ入る', await read());

  // ここが今回の要点。ひな形や貼り付けで出来た `)` は自動で足したものではないので、
  // 打った `)` は入らなければならない（以前はカーソルだけ動いて文字が消えていた）
  await preset('println(a)|)');
  await key(')');
  check(await read() === 'println(a))|)',
    '余分な `)` の前では、打った `)` がそのまま入る', await read());
  await preset('System.out.println(x + " = " (x + y|));');
  await key(')');
  check(await read() === 'System.out.println(x + " = " (x + y)|));',
    'ひな形の `))` の前でも、打った `)` がそのまま入る', await read());
  await preset('int[] a = {1, 2|};');
  await key('}');
  check(await read() === 'int[] a = {1, 2}|};',
    '`}` も同じ（ひな形の `}` の前では打った文字が入る）', await read());

  // ── 引用符（開きと閉じが同じ記号なので、かっことは別の枝）──────────────
  await clear();
  await write('String s = ');
  await key('"');
  check(await read() === 'String s = "|"',
    '`"` を打つと `""` が入り、カーソルは間に残る', await read());
  await write('Hello');
  await key('"');
  check(await read() === 'String s = "Hello"|',
    '自動で入った `"` の前で `"` を打つと通り抜ける', await read());

  await clear();
  await write('println');
  await key('(');
  await key('"');
  check(await read() === 'println("|")',
    'かっこの中でも `"` は自動で閉じる', await read());

  // 文字列の中で打つ `"` は「閉じるつもりの1つ」なので足さない
  await preset('String s = "ab |cd";');
  await key('"');
  check(await read() === 'String s = "ab "|cd";',
    '文字列の中では `""` を足さず、打った1文字だけ入る', await read());

  // ひな形の `"` の前では、打った文字がそのまま入る（かっこと同じ考え方）
  await preset('String s = "abc|";');
  await key('"');
  check(await read() === 'String s = "abc"|";',
    'ひな形の `"` の前では、打った `"` がそのまま入る', await read());

  // 第18章のテキストブロック。`"""` を打つとき `""""` になってはいけない
  await clear();
  await write('String m = ');
  await key('"');
  await key('"');
  await key('"');
  check(await read() === 'String m = """|',
    '`"""` を3回打つと `"""` になる（`""""` にならない）', await read());
  // テキストブロックの中では、内容の `"` を1つだけ書ける
  await preset('String m = """\n  25|\n  """;');
  await key('"');
  check(await read() === 'String m = """\n  25"|\n  """;',
    'テキストブロックの中では `"` を1つだけ入れる', await read());

  // テキストブロックの中身は複数行でも文字列として色付けされ、中の語は補完へ漏れない
  await preset('String m = """\n  public String fakeInBlock = "x";\n  """;\n|');
  const tbCheck = await ev(`(() => {
    const code = document.querySelector('#task-${TASK} .editor-highlight code');
    const strings = Array.from(code.querySelectorAll('.tok-string')).map(el => el.textContent);
    const hasKeywordInside = Array.from(code.querySelectorAll('.tok-keyword')).some(el => el.textContent === 'public');
    const leaked = window.JQComplete.suggest(
      'class M { void f() { String m = """\\nString fakeInBlock = "x";\\n"""; fake } }',
      'class M { void f() { String m = """\\nString fakeInBlock = "x";\\n"""; fake'.length
    );
    const hasLeaked = !!(leaked && leaked.items && leaked.items.some(i => String(i.label || i.insert).includes('fakeInBlock')));
    const mdNested = window.JQMarkdown.inline('\`a**\` と \`**b\`');
    const mdBoldCode = window.JQMarkdown.inline('**\`*\`**');
    return {
      isSingleString: strings.some(t => t.indexOf('fakeInBlock') >= 0),
      hasKeywordInside,
      hasLeaked,
      mdNestedOk: mdNested === '<code class="inline-code">a**</code> と <code class="inline-code">**b</code>',
      mdBoldCodeOk: mdBoldCode === '<strong><code class="inline-code">*</code></strong>'
    };
  })()`);
  check(tbCheck.isSingleString && !tbCheck.hasKeywordInside && !tbCheck.hasLeaked,
    'テキストブロックは複数行まとめて文字列色になり、中の宣言が補完へ漏れない', tbCheck);
  check(tbCheck.mdNestedOk && tbCheck.mdBoldCodeOk,
    'Markdownのインラインコード内にある `**` が太字と衝突しない', tbCheck);

  await clear();
  await key('"');
  await backspace();
  check(await read() === '|', 'Backspace で `""` をまとめて消せる', await read());

  // ── 覚えた位置が編集で動いても追従する ──────────────────────────
  await clear();
  await write('println');
  await key('(');
  await write('abcdef');
  await key(')');
  check(await read() === 'println(abcdef)|',
    '間に文字を書いたあとでも通り抜ける（位置が後ろへずれる）', await read());

  await clear();
  await write('println');
  await key('(');
  await write('abc');
  await backspace();
  await key(')');
  check(await read() === 'println(ab)|',
    'Backspaceで縮めたあとでも通り抜ける（位置が前へずれる）', await read());

  await clear();
  await write('f');
  await key('(');
  await key('(');
  await write('a');
  await key(')');
  await key(')');
  check(await read() === 'f((a))|', '入れ子でも内側→外側の順に通り抜ける', await read());

  await clear();
  await key('(');
  await del();                    // 自動で入った `)` を消す
  check(await read() === '(|', '自動で入った `)` を消せる', await read());
  await write('a');
  await key(')');
  check(await read() === '(a)|',
    '覚えていた `)` を消したあとは、打った `)` が入る', await read());

  // ── 補完が入れたかっこも「自動で足したもの」として扱う ──────────────
  await clear();
  await write('System.out.pri');
  await sleep(500);
  const popup = await ev(`(() => {
    const el = document.querySelector('.cmp-popup');
    return el ? { shown: !el.hidden, empty: !el.textContent } : null;
  })()`);
  check(popup && popup.shown && !popup.empty, '補完の窓が候補つきで出る', popup);
  await tab();
  const accepted = await read();
  // 第1候補が print か println かは辞書の並び順で決まるので、形だけを見る
  check(/^System\.out\.[A-Za-z]+\(\|\)$/.test(accepted),
    '補完がメソッドを `()` ごと入れ、カーソルを間に置く', accepted);
  await key('"');
  await write('x');
  await key('"');
  await key(')');
  const closed = await read();
  check(/^System\.out\.[A-Za-z]+\("x"\)\|$/.test(closed),
    '補完が入れた `)` も通り抜ける（`))` にならない）', closed);

  // ── 宣言の書き方。名前のあとに `[]` を書く形（`int table[][]`）────────
  //
  // C由来の書き方で、Javaでも通る（第6章のクイズでも「許されているが `int[] a` が一般的」と
  // 説明している）。宣言を拾う正規表現が**型の側だけ**を見ていると、前置は通るのに後置だけ
  // 落ちて、`table.` の候補がまるごと出なくなる ―― 型が分からないので、どのオブジェクトにも
  // ある `equals` だけが並び、`length` が消える。IDEでは出るので「補完が壊れている」と読める。
  //
  // 窓を開かずに `JQComplete.suggest` を直接呼ぶ。打鍵で作ると1件ごとに数行かかるうえ、
  // ここで見たいのは窓の挙動ではなく**宣言の読み取り**である。
  const arrayDecls = await ev(`(() => {
    var labels = function (code) {
      var r = window.JQComplete.suggest(code, code.length);
      return r ? r.items.map(function (i) { return i.label; }) : [];
    };
    return {
      pre:   labels('int[][] table = new int[3][3];\\n    table.'),
      post2: labels('int table[][] = new int[3][3];\\n    table.'),
      post1: labels('int table[] = new int[3];\\n    table.'),
      param: labels('void f(int a[]) {\\n    a.'),
      field: labels('class K { int grid[][]; void f() { grid.'),
      inner: labels('int table[][] = new int[3][3];\\n    table[0].'),
      elem:  labels('String names[] = {"a"};\\n    names[0].tr')
    };
  })()`);
  check(arrayDecls.pre.indexOf('length') === 0,
    '前置（`int[][] table`）で `length` が出る', arrayDecls.pre);
  check(arrayDecls.post2.indexOf('length') === 0,
    '後置（`int table[][]`）でも `length` が出る', arrayDecls.post2);
  check(arrayDecls.post1.indexOf('length') === 0,
    '後置の1次元（`int table[]`）でも出る', arrayDecls.post1);
  check(arrayDecls.param.indexOf('length') === 0,
    '引数の後置（`void f(int a[])`）でも出る', arrayDecls.param);
  check(arrayDecls.field.indexOf('length') === 0,
    'フィールドの後置（`int grid[][];`）でも出る', arrayDecls.field);
  check(arrayDecls.inner.indexOf('length') === 0,
    '後置の2次元は `table[0].` でも1段減って配列のまま', arrayDecls.inner);
  check(arrayDecls.elem.indexOf('trim') === 0,
    '後置（`String names[]`）の要素は String として追える', arrayDecls.elem);

  // ── 型が辿れる範囲（2026-08-25の棚卸しで足したぶん）──────────────────
  //
  // どれも「窓が出ない」形で落ちていた。**型が分からないと、このファイルのメンバと
  // `equals` だけを出す**作りなので、ラベルの有無では通ったことにならない。
  // 候補の origin（解決した型）で見る。
  const resolves = await ev(`(() => {
    var origins = function (code) {
      var r = window.JQComplete.suggest(code, code.length);
      if (!r || !r.items.length) { return []; }
      var seen = {}, out = [];
      r.items.forEach(function (i) { if (!seen[i.origin]) { seen[i.origin] = 1; out.push(i.origin); } });
      return out;
    };
    return {
      newCall:   origins('int n = new Scanner(System.in).nex'),
      declared2: origins('String mode = "a", text = "b";\\n    text.'),
      declared3: origins('int a = 1, b = 2;\\n    String s = "x", t = "y";\\n    t.'),
      casePat:   origins('Object o = null;\\n    String r = switch (o) { case String s -> s.'),
      ownCall:   origins('class M { String tag() { return ""; } void f() { tag().'),
      cast:      origins('Object o = null;\\n    ((String) o).'),
      twoIndex:  origins('String[][] g = null;\\n    g[0][1].'),
      varChain:  origins('String s = "x";\\n    var t = s.trim();\\n    t.'),
      varForEach: origins('String[] ns = {"a"};\\n    for (var n : ns) { n.'),
      varNewArray: origins('var a = new String[]{"x"};\\n    a.'),
      varEntry:  origins('Map<String, Integer> m = null;\\n    for (var e : m.entrySet()) { e.getKey().'),
      primitive: origins('int n = 3;\\n    n.')
    };
  })()`);
  const only = (got, want) => got.length === 1 && got[0] === want;
  check(only(resolves.newCall, 'Scanner'),
    '`new Scanner(System.in).` は Scanner として続けられる', resolves.newCall);
  check(only(resolves.declared2, 'String'),
    '1行に2つ書いた宣言の2つ目（`String mode = "a", text = "b";`）も型が付く', resolves.declared2);
  check(only(resolves.declared3, 'String'),
    '前の行に別の複数宣言があっても取り違えない', resolves.declared3);
  check(only(resolves.casePat, 'String'),
    '`case String s ->` のパターン変数も型が付く', resolves.casePat);
  check(only(resolves.ownCall, 'String'),
    '自分で書いたメソッドの戻り（`tag().`）を辿れる', resolves.ownCall);
  check(only(resolves.cast, 'String'),
    'かっこで囲んだキャスト（`((String) o).`）を辿れる', resolves.cast);
  check(only(resolves.twoIndex, 'String'),
    '添字2つ（`g[0][1].`）で2次元ぶん減る', resolves.twoIndex);
  check(only(resolves.varChain, 'String'),
    '`var t = s.trim();` の型を右辺から辿れる', resolves.varChain);
  check(only(resolves.varForEach, 'String'),
    '`for (var n : ns)` は要素の型になる', resolves.varForEach);
  check(only(resolves.varNewArray, 'String[]'),
    '`var a = new String[]{…}` は配列のまま（要素の型にしない）', resolves.varNewArray);
  check(only(resolves.varEntry, 'String'),
    '`for (var e : m.entrySet())` の `e.getKey()` は Map の型引数を引き継ぐ', resolves.varEntry);
  check(resolves.primitive.length === 0,
    '基本型（`int n.`）には候補を出さない', resolves.primitive);

  // ── 定型の短縮（`sysout`）──────────────────────────────────────────
  // `);` まで入れるので、通り抜けさせる `)` は**末尾ではなく caret の位置**である。
  // ここを末尾から数えると `;` を覚えてしまい、打った `)` が消える。
  await clear();
  await write('sysout');
  await sleep(500);
  const snip = await candidate();
  check(snip.open && snip.selected === 'sysout',
    '`sysout` を打つと同名の候補が先頭に来る', snip);
  await tab();
  const sysoutInserted = await read();
  check(sysoutInserted === 'System.out.println(|);',
    '`sysout` + Tab で `System.out.println();` が入り、カーソルがかっこの中に来る', sysoutInserted);
  await key('"');
  await write('x');
  await key('"');
  await key(')');
  check(await read() === 'System.out.println("x")|;',
    '`sysout` が入れた `)` も通り抜ける（`);` の `;` を巻き込まない）', await read());

  // ── 候補の移動（↑↓ と、macOSのEmacsキーバインド Ctrl+P / Ctrl+N）──────────
  // 窓が開いているあいだだけ横取りする。閉じているときの Ctrl+N / Ctrl+P は
  // macOSの「1行下／上へ」なので、そちらを塞いでいないことも見る。
  // 合成キーイベントではOS側の行移動が起きないため、カーソル位置ではなく
  // **こちらが横取りしたか（defaultPrevented）** で判定する。
  const mac = await ev(`!!(window.JQComplete && window.JQComplete.isMac && window.JQComplete.isMac())`);
  const note = await ev(`((document.querySelector('#task-${TASK} .shortcut-note') || {}).textContent || '')`);
  check(mac ? note.indexOf('Ctrl+P / Ctrl+N') >= 0 : note.indexOf('Ctrl+P') < 0,
    mac ? 'ショートカットの案内に Ctrl+P / Ctrl+N が出ている'
        : 'macOS以外では案内に Ctrl+P / Ctrl+N を出さない', note);
  // 「⇧ を足すと」のように省くと、Shift だけ押せばよいように読める
  const mod = mac ? '⌘' : 'Ctrl';
  check(note.indexOf(`${mod} + Enter で提出`) >= 0 && note.indexOf(`${mod} + Shift + Enter で試しに実行`) >= 0,
    '提出と試しに実行のキーを、省略せずに書いている', note);

  if (!mac) {
    console.log('    （macOS以外なので Ctrl+P / Ctrl+N の割り当ては無効。移動の検査は飛ばす）');
  } else {
    await clear();
    // 横取りされたかを記録する。textarea のハンドラより後で走る window で見る
    await ev(`(() => {
      window.__pd = [];
      window.addEventListener('keydown', function (e) {
        if (e.ctrlKey && (e.key === 'n' || e.key === 'p')) {
          window.__pd.push({ key: e.key, prevented: e.defaultPrevented });
        }
      });
      return true;
    })()`);
    await write('S');
    await sleep(600);
    const first = await candidate();
    check(first.open && first.count > 2, '`S` を打つと候補が複数出る', first);

    // Ctrl+N は「Control を押す → N を押す」の2段である。1段目で閉じてはいけない
    await ctrlAlone();
    const afterCtrl = await candidate();
    check(afterCtrl.open && afterCtrl.index === first.index,
      'Control を押しただけでは窓が閉じず、選択も動かない', afterCtrl);

    await ctrlLetter('n');
    const down1 = await candidate();
    await ctrlLetter('n');
    const down2 = await candidate();
    await ctrlLetter('p');
    const up1 = await candidate();
    check(down1.index === first.index + 1 && down2.index === first.index + 2,
      'Ctrl+N で候補が1つずつ下へ動く',
      { first: first.index, down1: down1.index, down2: down2.index });
    check(up1.index === down2.index - 1, 'Ctrl+P で候補が1つ上へ戻る',
      { down2: down2.index, up1: up1.index });
    check(down1.selected && down1.selected !== first.selected,
      '選ばれている候補の見た目も変わる', { first: first.selected, next: down1.selected });

    const whileOpen = await ev(`window.__pd`);
    check(whileOpen.length === 3 && whileOpen.every(r => r.prevented),
      '窓が開いているあいだは Ctrl+N / Ctrl+P を横取りする', whileOpen);

    // ↑↓ と同じ結果になるか（片方だけ動くと、案内文が嘘になる）
    await ctrlLetter('n');
    const byCtrl = await candidate();
    await special('ArrowUp', 'ArrowUp', 38);
    await special('ArrowDown', 'ArrowDown', 40);
    const byArrow = await candidate();
    check(byCtrl.index === byArrow.index, 'Ctrl+N と ↓ は同じ動き',
      { ctrl: byCtrl.index, arrow: byArrow.index });

    // 選んだ候補は Tab で入る（移動の割り当てが確定を壊していないか）
    await tab();
    const inserted = await read();
    check(inserted.indexOf(byArrow.selected) === 0,
      'Ctrl+N で選んだ候補が Tab で入る', { selected: byArrow.selected, inserted: inserted });

    // 窓が閉じているときは横取りしない（OSの「1行下／上へ」を残す）
    await ev(`(() => { window.__pd = []; return true; })()`);
    await special('Escape', 'Escape', 27);
    await ctrlLetter('n');
    await ctrlLetter('p');
    const whileClosed = await ev(`window.__pd`);
    check(whileClosed.length === 2 && whileClosed.every(r => !r.prevented),
      '窓が閉じているときの Ctrl+N / Ctrl+P は横取りしない（OS本来の行移動を残す）',
      whileClosed);
  }

  // ── 中身を入れ替えたら覚えを捨てる ────────────────────────────
  await clear();
  await write('println');
  await key('(');
  const restored = await ev(`(async () => {
    // 「ひな形に戻す」は confirm を挟むので、そのあいだだけ差し替えて押す
    const orig = window.confirm;
    window.confirm = () => true;
    document.querySelector('#task-${TASK} [data-role="restore"]').click();
    window.confirm = orig;
    await new Promise(r => setTimeout(r, 300));
    return document.querySelector('#task-${TASK} .editor-input').value.length;
  })()`);
  check(restored > 0, '「ひな形に戻す」でひな形が入る', restored);
  await preset('println(a)|)');
  await key(')');
  check(await read() === 'println(a))|)',
    '入れ替えたあとも、余分な `)` の前では打った `)` が入る', await read());

  // ── 第1章の1行を通しで打つ（補助どうしが噛み合っているか）──────────────
  await clear();
  await write('System.out.println');
  await key('(');
  await key('"');
  await write('Hello, Java!');
  await key('"');
  await key(')');
  await key(';');
  check(await read() === 'System.out.println("Hello, Java!");|',
    '最初のレッスンの1行を、余計な記号なしで打ち切れる', await read());

  // ── これまでの補助が壊れていないか ──────────────────────────────
  await clear();
  await key('(');
  await backspace();
  check(await read() === '|', 'Backspace で `()` をまとめて消せる', await read());
  await clear();
  await write('x');
  // 書きかけの語では候補が出ていて、その Tab は候補の確定になる（[[code-completion-design]]）。
  // ここで見たいのは候補が無いときの Tab なので、Escapeで窓を畳んでから打つ
  await special('Escape', 'Escape', 27);
  await tab();
  check(await read() === 'x    |', '候補が出ていないときの Tab は4スペース', await read());
  // キーボードだけの人が、欄の外へ出られること（WCAG 2.1.2）
  await special('Escape', 'Escape', 27);
  await tab();
  check(await ev(`document.activeElement !== document.querySelector('#task-${TASK} .editor-input')`),
    'Esc のあとの Tab は、コードを書く欄の外へ移る', await ev('document.activeElement.outerHTML.slice(0, 120)'));
  await ev(`document.querySelector('#task-${TASK} .editor-input').focus()`);
  await special('Escape', 'Escape', 27);
  await key(';');
  await tab();
  check(await read() === 'x    ;    |', 'Esc のあとに文字を打てば、Tab は字下げに戻る', await read());

  // ── 行コメントの切り替え（Ctrl + /）──────────────────────────────
  await clear();
  await write('    int a;');
  await ctrlSlash();
  check(await read() === '    // int a;|', 'Ctrl+/ で行をコメントにする（字下げは保つ）', await read());
  await ctrlSlash();
  check(await read() === '    int a;|', 'もう一度 Ctrl+/ で元に戻る', await read());
  await ev(`(() => { const el = document.querySelector('#task-${TASK} .editor-input');
    el.value = '  a;\\n\\n    // b;'; el.setSelectionRange(0, el.value.length); })()`);
  await ctrlSlash();
  check(await ev(`document.querySelector('#task-${TASK} .editor-input').value`) === '  // a;\n\n  //   // b;',
    '選んだ行をまとめてコメントにする（空行はそのまま）',
    await ev(`document.querySelector('#task-${TASK} .editor-input').value`));
  await ctrlSlash();
  check(await ev(`document.querySelector('#task-${TASK} .editor-input').value`) === '  a;\n\n    // b;',
    'まとめて外すと、もとからあったコメントは残る',
    await ev(`document.querySelector('#task-${TASK} .editor-input').value`));

  const errors = await ev(`window.__jqErrors || []`);
  check(errors.length === 0, '画面のJavaScriptが例外を出していない', errors);

  // ── `sysout` の案内は教材の解説にある ────────────────────────────────
  // 画面から案内カードを出す形はやめた（出す条件が特殊で、読み返せる場所にもなかった）。
  // 代わりに `2-1` の解説の最後に書いてあるので、そこに載っていることをここで見る。
  // ここから先はページを読み直すので、上の例外チェックはこの前に置いてある。
  const openLesson = async id => {
    await send('Page.navigate', { url: 'about:blank' });   // 同じURLでは読み直されない
    await sleep(300);
    await send('Page.navigate', { url: `http://localhost:${PORT}/#${id}` });
    await sleep(1600);
  };

  await openLesson(TIP_LESSON);
  const guide = await ev(`(() => {
    const box = document.querySelector('.card-explain');
    const text = box ? box.textContent.replace(/\\s+/g, ' ') : '';
    return { found: text.indexOf('sysout') >= 0 && text.indexOf('Tab') >= 0,
             tail: text.slice(-140) };
  })()`);
  check(guide.found, `${TIP_LESSON} の解説に \`sysout\` と \`Tab\` の案内が載っている`, guide);
  check(!(await ev(`!!document.querySelector('.card-tip')`)),
    '問題の中に案内カードは出さない（教材の本文へ移した）');

  // ── 解説の折りたたみ（:::more）──────────────────────────────────
  await openLesson(MORE_LESSON);
  const more = await ev(`(() => {
    const boxes = [].slice.call(document.querySelectorAll('.card-explain details.md-more'));
    const inside = boxes.reduce((all, box) => all.concat([].slice.call(box.querySelectorAll('pre, p'))), []);
    const before = { open: boxes.filter(b => b.open).length,
                     seen: inside.filter(n => n.checkVisibility()).length };
    boxes.forEach(b => b.querySelector('summary').click());
    return { boxes: boxes.length, inside: inside.length, before,
             after: inside.filter(n => n.checkVisibility()).length,
             leaked: document.querySelector('.card-explain').textContent.indexOf(':::') >= 0 };
  })()`);
  check(more.boxes > 0 && more.inside > 0 && !more.leaked,
    `${MORE_LESSON} の解説に折りたたみがあり、記号が本文へ漏れていない`, more);
  check(more.before.open === 0 && more.before.seen === 0 && more.after === more.inside,
    '折りたたみは閉じて始まり、押すと中身が全部見える', more);

  // ── 冒頭コールアウト（「この回でできるようになること」）────────
  const goal = await ev(`(() => {
    const el = document.querySelector('.card-explain .md-goal');
    const label = el && el.querySelector('.md-goal-label');
    const body = el && el.querySelector('.md-goal-body');
    return {
      found: !!el,
      label: label ? label.textContent.trim() : '',
      bodyLen: body ? body.textContent.trim().length : 0,
      leaked: document.querySelector('.card-explain').textContent.indexOf('この回でできるようになること …') >= 0
    };
  })()`);
  check(goal.found && goal.label === 'この回でできるようになること' && goal.bodyLen > 0 && !goal.leaked,
    `${MORE_LESSON} の冒頭に「この回でできるようになること」のコールアウトが描かれている`, goal);

  // ── ミニ用語辞典（開閉・絞り込み・Escで閉じる）────────────────
  const gloss = await ev(`(() => {
    const btn = document.getElementById('glossaryBtn');
    const pop = document.getElementById('glossaryPop');
    if (!btn || !pop) return { ok: false };
    btn.click();
    const opened = !pop.hidden;
    const allCount = pop.querySelectorAll('.glossary-item').length;
    const input = pop.querySelector('#glossarySearch');
    input.value = 'final';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const filteredCount = pop.querySelectorAll('.glossary-item').length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return { ok: true, opened, allCount, filteredCount, closed: pop.hidden };
  })()`);
  check(gloss.ok && gloss.opened && gloss.allCount >= 40 && gloss.filteredCount >= 1 && gloss.filteredCount < gloss.allCount && gloss.closed,
    'ミニ用語辞典が開いて用語を絞り込め、Esc で閉じられる', gloss);

  // ── 編集欄の高さ（書いたコードに合わせて伸びる）────────────────────
  // 固定11行だと**ひな形の81%が開いた時点から隠れる**（→ docs/guide.md
  // 「高さは書いたコードに合わせて伸びます」）。行数はここで作るので、教材の長さに依存しない。
  // 見るのは4つ: 伸びる / 下限で止まる / 上限で止まって中でスクロールする /
  // つまみで変えたらそれを尊重する。あわせて、行番号と色付けが同じ高さに追いているかも見る
  // （ここがずれると、色だけの行が下に残るか、行番号が足りなくなる）。
  // 上限は窓の高さの3分の2なので、窓の大きさで結果が変わる。ここで決め打ちにする
  // （既定のヘッドレス窓は縦が小さく、20行ぶんが上限に当たってしまう）。
  //
  // 幅は課題とコードが縦に並ぶ広さ（1000px以下）にする。左右に並ぶ広い窓では、短いコードでも
  // 書く面を窓の下端まで伸ばすので、下限が行数を上回って「伸びる」を確かめられない
  // （広い窓の側はこの下で別に見る）。
  await send('Emulation.setDeviceMetricsOverride',
    { width: 960, height: 900, deviceScaleFactor: 1, mobile: false });
  await openLesson(TIP_LESSON);
  await openStep('task-' + TASK);
  const height = await ev(`(async () => {
    const ta = document.querySelector('#task-${TASK} .editor-input');
    const pre = document.querySelector('#task-${TASK} .editor-highlight');
    const gutter = document.querySelector('#task-${TASK} .editor-gutter');
    const root = getComputedStyle(document.documentElement);
    const lineH = parseFloat(root.getPropertyValue('--ed-line-height'));
    const padY = parseFloat(root.getPropertyValue('--ed-pad-y')) * 2;
    const set = async n => {
      ta.value = Array.from({ length: n }, (_, i) => '// ' + (i + 1)).join('\\n');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 80));
      return {
        box: Math.round(ta.getBoundingClientRect().height),
        pre: Math.round(pre.getBoundingClientRect().height),
        gutterLines: gutter.textContent.split('\\n').length,
        scrolls: ta.scrollHeight > ta.clientHeight + 1
      };
    };
    const short = await set(3);
    const long = await set(20);
    const huge = await set(200);
    ta.style.height = '360px';      // つまみで変えたのと同じ状態を作る
    const manual = await set(30);
    return { lineH, padY, short, long, huge, manual,
             min: parseFloat(getComputedStyle(ta).minHeight),
             max: parseFloat(getComputedStyle(ta).maxHeight) };
  })()`);
  // 1行ぶん余らせている（末尾に置く場所と、横スクロールバーのぶん）
  check(height.long.box === 21 * height.lineH + height.padY,
    '書いた行数に合わせて高さが伸びる（20行なら21行ぶん）', height.long);
  check(height.short.box === height.min && !height.short.scrolls,
    `短いコードでは下限（${height.min}px）で止まる`, height.short);
  check(height.huge.box === height.max && height.huge.scrolls,
    `長いコードでは上限（窓の高さの3分の2 = ${height.max}px）で止まり、中でスクロールする`,
    height.huge);
  check(height.manual.box === 360,
    'つまみで高さを変えたあとは、打っても高さを動かさない', height.manual);
  check(height.long.pre === height.long.box && height.huge.pre === height.huge.box
    && height.huge.gutterLines === 200,
    '色付けと行番号が高さに追いている', height);

  // 広い窓（課題とコードが左右に並ぶ）。書く面が窓の下端近くまで続き、提出ボタンまで
  // スクロールせずに届くこと。長いコードは中でスクロールすること。
  await send('Emulation.setDeviceMetricsOverride',
    { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await openLesson(TIP_LESSON);
  await openStep('task-' + TASK);
  const wide = await ev(`(async () => {
    const block = document.getElementById('task-${TASK}');
    const ta = block.querySelector('.editor-input');
    const at = sel => block.querySelector(sel).getBoundingClientRect();
    const set = async n => {
      ta.value = Array.from({ length: n }, (_, i) => '// ' + (i + 1)).join('\\n');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 80));
      return { box: at('.editor-input').height, frame: at('.editor').height,
               submitBottom: at('.actions .primary-btn').bottom,
               pre: at('.editor-highlight').height, scrolls: ta.scrollHeight > ta.clientHeight + 1 };
    };
    return { sideBySide: at('.task-read').right <= at('.task-work').left,
             short: await set(3), huge: await set(200), window: innerHeight };
  })()`);
  check(wide.sideBySide && wide.short.box > 400 && wide.short.frame - wide.short.box <= 2,
    '広い窓では課題とコードが左右に並び、短いコードでも書く面が下まで続く', wide);
  check(wide.short.submitBottom <= wide.window && wide.huge.submitBottom <= wide.window
    && wide.huge.scrolls && Math.abs(wide.huge.pre - wide.huge.box) <= 1,
    'コードの長さによらず、提出ボタンまでスクロールせずに届く', wide);

  // プロジェクト型の編集欄は高さを列に合わせる。inline の height を入れると列から外れ、
  // 色付けだけの行が下に残る（style.css の .project-file-pane .editor-input のコメント）。
  const projectTask = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let found = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => (l.tasks || []).forEach(t => {
      if (!found && t.type === 'project') { found = { lessonId: l.id, taskId: t.id }; }
    })));
    return found;
  })()`);
  if (!projectTask) {
    check(false, 'プロジェクト型の問題が見つからない（この検査の前提が崩れている）', projectTask);
  } else {
    await openLesson(projectTask.lessonId);
    await openStep('task-' + projectTask.taskId);
    const pane = await ev(`(() => {
      const block = document.getElementById('task-' + ${JSON.stringify(projectTask.taskId)});
      const p = block && block.querySelector('.project-file-pane:not([hidden])');
      if (!p) { return { missing: true }; }
      const ta = p.querySelector('.editor-input');
      return {
        inline: ta.style.height || '',
        maxHeight: getComputedStyle(ta).maxHeight,
        sameAsBox: Math.round(ta.getBoundingClientRect().height)
          === Math.round(p.querySelector('.editor').getBoundingClientRect().height),
        lines: ta.value.split('\\n').length
      };
    })()`);
    check(!pane.missing && pane.inline === '' && pane.maxHeight === 'none' && pane.sameAsBox,
      `プロジェクト型（${projectTask.lessonId}#${projectTask.taskId}）の編集欄は列の高さのまま`, pane);

    // ファイル一覧とコードの境目。一覧を細くしたぶんコードが広がり、幅は覚えておく
    const split = await ev(`(() => {
      const host = document.querySelector('#task-' + ${JSON.stringify(projectTask.taskId)} + ' .project-editor');
      const bar = host.querySelector('.project-file-split');
      const at = () => ({ list: host.querySelector('.project-file-list').offsetWidth,
        work: host.querySelector('.project-file-work').offsetWidth,
        saved: localStorage.getItem('jq-project-files') });
      const press = key => bar.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      const first = at();
      press('ArrowLeft'); press('ArrowLeft');
      const narrow = at();
      for (let i = 0; i < 200; i++) { press('ArrowRight'); }
      const wide = at();
      bar.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      return { first, narrow, wide, reset: at() };
    })()`);
    check(split.narrow.list < split.first.list && split.narrow.work > split.first.work
      && split.narrow.saved === String(split.narrow.list) && split.wide.work >= 230
      && split.reset.list === split.first.list && split.reset.saved === null,
      'ファイル一覧とコードの境目を動かせて、幅を覚え、ダブルクリックで元に戻る', split);
  }

  // 解説のサンプルコードはボタンを押さずにそのまま編集でき、変更が入ったときだけ
  // 「元に戻す」ボタンが現れること。
  await openLesson(LESSON);
  const sampleInit = await ev(`(() => {
    const box = document.querySelector('.card-sample');
    if (!box) { return { missing: true }; }
    const input = box.querySelector('.editor-input');
    const hl = box.querySelector('.editor-highlight code');
    return {
      hasEditBtn: !!box.querySelector('.sample-edit-btn'),
      resetHidden: box.querySelector('.sample-reset-btn').hidden,
      hasTokens: hl.querySelectorAll('[class^="tok-"]').length > 0,
      height: Math.round(input.getBoundingClientRect().height),
      value: input.value
    };
  })()`);
  check(!sampleInit.missing && !sampleInit.hasEditBtn && sampleInit.resetHidden
    && sampleInit.hasTokens && sampleInit.height < 275,
    '解説のサンプルは最初から色付きで直接編集でき、「元に戻す」は未変更時に隠れている', sampleInit);

  const sampleFlow = await ev(`(async () => {
    const box = document.querySelector('.card-sample');
    const input = box.querySelector('.editor-input');
    const reset = box.querySelector('.sample-reset-btn');
    const out = box.querySelector('.sample-out');
    const orig = input.value;
    const marker = 'SAMPLE_DIRECT_EDIT_OK';
    input.focus();
    input.value = orig.replace(/"[^"]*"/, '"' + marker + '"');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const shownOnEdit = !reset.hidden;

    // Ctrl+Enter で変更後のコードがそのまま実行される
    input.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    let outputText = '';
    for (let i = 0; i < 40; i++) {
      outputText = out.textContent || '';
      if (outputText.indexOf(marker) >= 0) { break; }
      await new Promise(r => setTimeout(r, 200));
    }

    // 「元に戻す」で元のコードへ戻り、ボタンも再び隠れる
    reset.click();
    const afterResetHidden = reset.hidden;
    const afterResetRestored = input.value === orig;

    // 手動で元へ戻したときもボタンが隠れる
    input.value = orig + ' ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const dirtyAgain = !reset.hidden;
    input.value = orig;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const cleanAgain = reset.hidden;

    return { shownOnEdit, ranModified: outputText.indexOf(marker) >= 0,
             afterResetHidden, afterResetRestored, dirtyAgain, cleanAgain };
  })()`);
  check(sampleFlow.shownOnEdit && sampleFlow.ranModified
    && sampleFlow.afterResetHidden && sampleFlow.afterResetRestored
    && sampleFlow.dirtyAgain && sampleFlow.cleanAgain,
    'サンプルを直接書き換えると「元に戻す」が出て実行でき、戻すとボタンが消える', sampleFlow);

  // stdin付きサンプルでも入力欄が最初から出ており、変更で「元に戻す」が現れて復元できる
  const stdinLesson = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let found = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => (l.samples || []).forEach(s => {
      if (!found && s.language !== 'sql' && s.stdin != null && String(s.stdin) !== '') {
        found = l.id;
      }
    })));
    return found;
  })()`);
  if (stdinLesson) {
    await openLesson(stdinLesson);
    const stdinFlow = await ev(`(() => {
      const box = Array.from(document.querySelectorAll('.card-sample'))
        .find(b => b.querySelector('.sample-stdin-input'));
      if (!box) { return { missing: true }; }
      const st = box.querySelector('.sample-stdin-input');
      const reset = box.querySelector('.sample-reset-btn');
      const orig = st.value;
      const before = reset.hidden;
      st.value = orig + '\\n99';
      st.dispatchEvent(new Event('input', { bubbles: true }));
      const after = reset.hidden;
      reset.click();
      return { before, after, resetHidden: reset.hidden, restored: st.value === orig };
    })()`);
    check(!stdinFlow.missing && stdinFlow.before && !stdinFlow.after
      && stdinFlow.resetHidden && stdinFlow.restored,
      `stdin付きサンプル（${stdinLesson}）でも入力の変更で「元に戻す」が出て復元できる`, stdinFlow);
  }

  // ── コメントの書き方は言語ごと・参照専用の欄は Tab で出られる（2027-01）──────────────
  const kinds = await ev(`(() => {
    const out = {};
    [['sql', '  SELECT 1;'], ['xml', '<a>1</a>'], ['properties', 'a=1'], ['json', '{"a": 1}']].forEach(k => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const ed = new window.JQEditor(host, { language: k[0] });
      ed.setValue(k[1]);
      ed.input.focus();
      const press = () => ed.input.dispatchEvent(
        new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true, cancelable: true }));
      press();
      const on = ed.getValue();
      press();
      out[k[0]] = [on, ed.getValue() === k[1]];
      host.remove();
    });
    return out;
  })()`);
  check(JSON.stringify(kinds) === JSON.stringify({
    sql: ['  -- SELECT 1;', true], xml: ['<!-- <a>1</a> -->', true],
    properties: ['# a=1', true], json: ['{"a": 1}', true] }),
    '行コメントは言語に合った書き方で付き、もう一度押すと元へ戻る（JSONには付けない）', kinds);
  await ev(`(() => {
    const host = document.createElement('div');
    host.id = 'readonlyProbe';
    document.body.appendChild(host);
    const ed = new window.JQEditor(host, { language: 'java' });
    ed.setValue('int a = 1;');
    ed.input.readOnly = true;
    ed.input.focus();
  })()`);
  await key('(');
  await ctrlSlash();
  await tab();
  const readonlyProbe = await ev(`(() => {
    const ta = document.querySelector('#readonlyProbe .editor-input');
    const out = { value: ta.value, left: document.activeElement !== ta };
    document.getElementById('readonlyProbe').remove();
    return out;
  })()`);
  check(readonlyProbe.value === 'int a = 1;' && readonlyProbe.left,
    '参照専用の欄は打っても変わらず、Tab で外へ出られる', readonlyProbe);

  const heightErrors = await ev(`window.__jqErrors || []`);
  check(heightErrors.length === 0, '高さを変えた画面でも例外が出ていない', heightErrors);

  close();
  if (failures > 0) {
    console.log(`\n${RED}エディタの検査に失敗しました（${failures}件）${RESET}`);
    process.exit(1);
  }
  console.log(`\n${GREEN}EDITOR UI OK: 自動で閉じるかっこと引用符・打ち抜けの条件・`
    + `テキストブロック・位置の追従・候補の移動（↑↓ と Ctrl+P/N）・定型の短縮（sysout）・`
    + `後置の \`[]\` を含む配列の宣言・型を辿れる範囲（new・複数宣言・case・自分のメソッド・キャスト・var）・`
    + `Tabの字下げ・行コメントの切り替え・解説の折りたたみ・${TIP_LESSON} の解説にある \`sysout\` の案内・`
    + `編集欄の高さ（行数に追随・下限と上限・つまみを尊重）・解説サンプルの直接編集を確認しました${RESET}`);
})().catch(e => {
  console.error(`${RED}検査を実行できませんでした: ${e.message}${RESET}`);
  process.exit(1);
});
