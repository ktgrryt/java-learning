/*
 * 学習画面をブラウザで実際に操作して確かめる。check-learn-ui.sh から呼ばれる。
 *
 * 引数: <アプリのポート> <ChromeのCDPポート> [📣所持の進捗で立てた2台目のポート]
 *
 * 見るのは「1問を解き切るまでの経路」全体である。
 *   誤答 → コンパイルエラー → ヒント → 模範解答 → 正解（★・コイン・通知）
 *   → 1問1枚のパネル（クリア済みの見分け）→ 獲得の履歴（消えた通知の読み返し）→ 自動保存
 *   → カフェへ寄り道して同じ位置で再開 → 復習（途中で抜けて「続きから」戻る）
 *   → 回答済みクイズの一覧としおり（種類の絞り込みと、クイズ項目のURL）
 * サーバー側の採点は `verify-solutions.sh` が見るので、ここでは
 * **画面がその結果をどう受け取って描くか**（`renderJudgement` / `applyDelta` / 通知 / 復習の出題）
 * だけを確かめる。
 *
 * 対象は `1-1#1` に決め打ちしてある。レッスンIDは進捗ファイルの互換のため変えない方針
 * （`docs/guide.md`「章を分ける手順」）なので、番号が動いて別の問題を検査してしまう心配はない。
 * ただし問題の形（単一ファイル・ヒントあり・模範解答あり）が変わるとこの検査は成り立たないので、
 * 最初に `/api/state` から前提を確かめて、崩れていたら理由の分かる失敗にする。
 *
 * 落とし穴を3つ踏んであるので、真似するときは注意する。
 *   ・同じURLへ Page.navigate してもページは読み直されない（ハッシュ移動と見なされる）。
 *     about:blank を経由してから開く。自動保存の検査は読み直しが要るので特に効く。
 *   ・採点は1件で最大5秒×ケース数かかる。固定待ちにすると遅い環境で必ず落ちるので、
 *     結果カード（`.card-result`）が spinner でなくなるまで待つ。
 *   ・★や報酬の描画は提出の応答（`delta` / `newStar` / `cafeAward`）に頼っている。
 *     応答の形が崩れても、画面を再読み込みすれば `/api/state` から直ってしまうため
 *     見た目だけでは気づけない。画面が受け取った応答そのものも確かめる。
 */
const PORT = process.argv[2];
const CDP = process.argv[3];
/**
 * 📣ひらめきメガホンを所持している進捗で立てた2台目のポート（check-learn-ui.sh が渡す）。
 * 無ければその節を省く（この検査を手で走らせたときのため）。
 */
const OWNED_PORT = process.argv[4];
const CLEAR_PORT = process.argv[5];
/** 期限が来たクイズがたまった進捗で立てた4台目のポート。無ければその節を省く。 */
const SET_PORT = process.argv[6];
const GREEN = '\x1b[32m', RED = '\x1b[31m', RESET = '\x1b[0m';

/** 検査対象の問題。`1-1` は最初のレッスン（Hello, Java!）。 */
const fs = require('fs');
const path = require('path');

const LESSON = '1-1';
const TASK = '1';
/** クイズのしおりを試すレッスン。`1-1` にはクイズが無いので、クイズを持つ最初のレッスンを使う。 */
const QUIZ_LESSON = '1-3';
/**
 * 「試しに実行」の入力欄を見るレッスン。`1-1` は入力を読まないので欄が出ない。
 * 見えているケースに入力がある問題を使う（無くなったら前提の検査で止まる）。
 */
const STDIN_LESSON = '3-2';
const STDIN_TASK = '1';
/**
 * 報酬の通知を「表示しない」に切り替えたあとでクリアする問題。上の節で使う `TASK` は
 * すでにクリア済みで、再提出では報酬が出ない（cash が 0 になる）ので、同じレッスンの
 * 2問目を取っておく。出力は教材の表示ケースから読むので、文面が変わっても追随する。
 */
const PREF_TASK = '2';
/** 自動保存が効いているかを見るための目印。模範解答の末尾へ足す。 */
const SAVE_MARK = '// 自動保存の目印';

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
 * 画面の中で使う道具。読み直しのたびに入れ直す（window は読み直しで消える）。
 *
 * 待ちはすべて「そうなるまで」の形にしてある。採点は環境の速さで数秒ぶれるので、
 * 固定待ちにすると遅い環境だけ落ちる検査になる。
 */
const HELPERS = `window.__t = {
  sleep: ms => new Promise(r => setTimeout(r, ms)),
  editor: () => document.querySelector('#task-${TASK} .editor-input'),
  type: value => {
    const ta = window.__t.editor();
    ta.value = value;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  },
  until: async (fn, tries = 160) => {
    for (let i = 0; i < tries; i++) {
      const got = fn();
      if (got) { return got; }
      await window.__t.sleep(250);
    }
    return null;
  },
  submit: async () => {
    const host = document.getElementById('result-${TASK}');
    host.innerHTML = '';
    document.getElementById('submitBtn-${TASK}').click();
    const card = await window.__t.until(() => {
      const c = host.querySelector('.card-result');
      return c && !c.querySelector('.spinner') ? c : null;
    });
    if (!card) { return { verdict: 'timeout', text: '' }; }
    return {
      verdict: card.classList.contains('ok') ? 'ok' : (card.classList.contains('ng') ? 'ng' : 'unknown'),
      text: card.textContent.replace(/\\s+/g, ' ').trim().slice(0, 200),
      failedCases: card.querySelectorAll('.case-result.fail').length,
      passedCases: card.querySelectorAll('.case-result.pass').length,
      details: card.querySelectorAll('.case-detail').length,
      diagnostics: card.querySelectorAll('.diag-list .diag-error').length
    };
  },
  stars: () => (document.querySelector('#statStars b') || {}).textContent,
  coins: () => (document.querySelector('#statCafe b') || {}).textContent,
  // 「レッスンの流れ」の段を開く（解説・問題・クイズは1つずつ出る）
  step: key => {
    const tab = document.querySelector('.lesson-step[data-step="' + key + '"]');
    if (tab) { tab.click(); }
    return !!tab;
  },
  shownStep: () => (document.querySelector('.lesson-step.active') || { dataset: {} }).dataset.step || '',
  status: () => ((document.getElementById('taskStatus-${TASK}') || {}).textContent || '').trim()
};`;

(async () => {
  const { send, close } = connect(await pageTarget());
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  // 編集したJSが読み込まれないまま通ってしまわないように
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  // 画面のJSより先に、例外と提出の応答を集める入れ物を用意する
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__jqErrors = [];'
      + 'window.addEventListener("error", e => window.__jqErrors.push(String(e.message)));'
      + 'window.addEventListener("unhandledrejection", e => window.__jqErrors.push(String(e.reason)));'
      + 'window.__jqSubmits = [];'
      + 'const __origFetch = window.fetch;'
      + 'window.fetch = function (input, init) {'
      + '  const url = typeof input === "string" ? input : ((input && input.url) || "");'
      + '  return __origFetch.apply(this, arguments).then(res => {'
      + '    if (url.indexOf("/api/submit") >= 0) {'
      + '      res.clone().json().then(j => window.__jqSubmits.push(j), () => {});'
      + '    }'
      + '    return res;'
      + '  });'
      + '};'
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

  /** 画面を開き直す。about:blank を挟まないと同じURLでは読み直されない。 */
  const open = async (hash, port = PORT) => {
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(300);
    await send('Page.navigate', { url: `http://localhost:${port}/${hash}` });
    await sleep(2000);
    await ev(HELPERS);
  };

  // ── 前提（教材が変わってこの検査が成り立たなくなったら、ここで理由を出す）────
  await open(`#${LESSON}`);
  const target = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let found = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${LESSON}') { found = l; }
    }));
    if (!found) { return { missing: 'レッスン' }; }
    const task = (found.tasks || []).find(t => t.id === '${TASK}');
    if (!task) { return { missing: '問題' }; }
    return { type: task.type || 'single-file', hintCount: task.hintCount,
             hasSolution: !!task.hasSolution, cleared: !!task.cleared };
  })()`);
  check(!target.missing && target.type === 'single-file' && target.hintCount > 0
    && target.hasSolution && !target.cleared,
    `${LESSON}#${TASK} はヒントと模範解答のある単一ファイル問題で、まだ未クリア`, target);
  if (target.missing || target.type !== 'single-file' || !target.hasSolution) {
    console.log(`${RED}この検査は ${LESSON}#${TASK} を単一ファイル問題として触ります。`
      + `教材を変えたなら、対象を差し替えてください（tools/check_learn_ui.js の LESSON / TASK）${RESET}`);
    close();
    process.exit(1);
  }

  // ── 描画 ────────────────────────────────────────────────
  const head = await ev(`(() => ({
    hash: location.hash,
    title: ((document.querySelector('h1') || {}).textContent || '').replace(/\\s+/g, ' ').trim(),
    editors: document.querySelectorAll('#task-${TASK} .editor-input').length,
    submitLabel: ((document.getElementById('submitBtn-${TASK}') || {}).textContent || '').trim(),
    tryLabel: ((document.getElementById('tryBtn-${TASK}') || {}).textContent || '').trim(),
    tryInputs: document.querySelectorAll('#task-${TASK} .try-stdin').length,
    starter: (window.__t.editor() || {}).value || '',
    hintLabel: ((document.querySelector('#task-${TASK} .hint-btn') || {}).textContent || '').trim()
  }))()`);
  check(head.hash === `#${LESSON}` && head.editors === 1 && head.title.length > 0,
    'レッスン画面（見出しとエディタ）が描ける', { hash: head.hash, title: head.title, editors: head.editors });
  check(head.submitLabel === '提出する', '提出ボタンが「提出する」になっている', head.submitLabel);
  check(head.tryLabel === '試しに実行', '採点しないで走らせるボタンが並んでいる', head.tryLabel);
  check(head.tryInputs === 0, '入力を読まない問題では入力欄を出さない', head.tryInputs);
  check(head.starter.length > 0, 'エディタにひな形が入っている', head.starter.slice(0, 60));
  check(/残り\d+/.test(head.hintLabel), 'ヒントの残り件数が出ている', head.hintLabel);

  // ── レッスンの流れ（解説 → 問題 → クイズを1つずつ出す）──────────────
  // 出していない段も DOM には残す（書きかけのコードと結果を失わないため）。見えているのが
  // 1段だけであること、行き来しても書いたものが残ること、ブラウザの戻るで前の段へ
  // 帰れることを見る。
  const flow = await ev(`(async () => {
    const seen = () => ['#stepRead', '#task-1', '#task-2', '#quiz'].filter(sel => {
      const n = document.querySelector(sel);
      return n && n.checkVisibility();
    }).join(' ');
    const out = {
      steps: [...document.querySelectorAll('.lesson-step')].map(b => b.dataset.step),
      first: seen(), firstTab: window.__t.shownStep()
    };
    document.getElementById('readNextBtn').click();
    out.next = seen(); out.nextTab = window.__t.shownStep();
    const kept = window.__t.editor().value;
    window.__t.type(kept + '// 段の行き来');
    window.__t.step('quiz');
    out.quiz = seen();
    history.back();
    await window.__t.until(() => window.__t.shownStep() !== 'quiz', 20);
    out.back = seen(); out.hash = location.hash;
    out.code = window.__t.editor().value === kept + '// 段の行き来';
    window.__t.type(kept);
    window.__t.step('task-${TASK}');
    return out;
  })()`);
  check(flow.steps.join(' ') === 'read task-1 task-2 quiz' && flow.first === '#stepRead' && flow.firstTab === 'read',
    'レッスンは解説の段から始まり、ほかの段は出ていない', flow);
  check(flow.next === '#task-1' && flow.nextTab === 'task-1' && flow.quiz === '#quiz',
    '「問題1へ進む」とヘッダの段で、見えている段が1つずつ入れ替わる', flow);
  check(flow.back === '#task-1' && flow.hash === `#${LESSON}` && flow.code,
    'ブラウザの戻るで前の段へ帰れて、書いたコードも残っている', flow);

  // ── 試しに実行（採点も記録もしないこと）────────────────────────
  // ここが壊れると「採点なしのはずが★や苦手度を動かす」ので、提出より先に見る。
  const tried = await ev(`(async () => {
    window.__t.type('public class Main {\\n  public static void main(String[] args) {\\n'
      + '    System.out.println("ためし");\\n  }\\n}');
    const host = document.getElementById('result-${TASK}');
    host.innerHTML = '';
    document.getElementById('tryBtn-${TASK}').click();
    const card = await window.__t.until(() => {
      const c = host.querySelector('.card-result');
      return c && !c.querySelector('.spinner') ? c : null;
    });
    return {
      isTry: !!card && card.classList.contains('card-try'),
      graded: !!card && card.querySelectorAll('.case-result').length,
      head: card ? (card.querySelector('.try-result-head') || {}).textContent || '' : '',
      out: card ? ((card.querySelector('.out-pre') || {}).textContent || '').trim() : '',
      submits: window.__jqSubmits.length,
      stars: window.__t.stars(),
      status: window.__t.status()
    };
  })()`);
  check(tried.isTry && tried.out === 'ためし',
    '試しに実行すると、書いたコードの出力がそのまま出る', tried);
  check(tried.graded === 0 && /採点はしていません/.test(tried.head),
    '採点はしない（ケースの合否を出さず、採点でないと書いてある）', tried);
  check(tried.submits === 0 && tried.stars === '0' && tried.status === '',
    '/api/submit を呼ばず、★もクリア済みの印も動かない', tried);

  // 結果を畳むと、縮めていたコード欄が元の高さへ戻る。もう一度走らせたら開いて出る
  const fold = await ev(`(async () => {
    const host = document.getElementById('result-${TASK}');
    const work = host.closest('.task-work');
    const ta = document.querySelector('#task-${TASK} .editor-input');
    const card = () => host.querySelector('.card-try');
    const open = ta.offsetHeight;
    card().querySelector('summary').click();
    await window.__t.sleep(200);
    const head = card().querySelector('summary').getBoundingClientRect();
    const got = { open: open, folded: ta.offsetHeight, shut: !card().open,
      headInView: head.height > 0 && head.bottom <= work.getBoundingClientRect().bottom + 1,
      overflow: work.scrollHeight - work.clientHeight };
    card().querySelector('summary').click();
    await window.__t.sleep(200);
    got.reopened = ta.offsetHeight;
    card().querySelector('summary').click();
    const before = card();
    document.getElementById('tryBtn-${TASK}').click();
    await window.__t.until(() => card() && card() !== before);
    got.again = card().open;
    return got;
  })()`);
  check(fold.shut && fold.folded >= fold.open + 80 && fold.headInView && fold.overflow <= 1
    && fold.reopened === fold.open,
    '試しに実行した結果を畳むとコード欄が広がり、見出しは見えたまま残る', fold);
  check(fold.again, 'もう一度試しに実行すると、結果は開いて出る', fold);

  // ── 誤答（採点結果の描画と、★が増えないこと）──────────────────
  const wrong = await ev(`(async () => {
    window.__t.type('public class Main {\\n  public static void main(String[] args) {\\n'
      + '    System.out.println("これは期待と違う出力");\\n  }\\n}');
    const r = await window.__t.submit();
    return Object.assign(r, { stars: window.__t.stars(), status: window.__t.status() });
  })()`);
  check(wrong.verdict === 'ng', '誤答が不合格として描かれる', wrong);
  // 直すときに見比べるので、書いたコードの先頭と結果の見出しが、同じ1画面に入っていること
  const together = await ev(`(async () => {
    await window.__t.sleep(700);
    const top = document.querySelector('.topbar').getBoundingClientRect().bottom;
    const code = document.querySelector('#task-${TASK} .editor-input').getBoundingClientRect();
    const head = document.querySelector('#result-${TASK} .card-h').getBoundingClientRect();
    return { bar: Math.round(top), code: Math.round(code.top), result: Math.round(head.bottom), window: innerHeight };
  })()`);
  check(together.code >= together.bar - 1 && together.result <= together.window,
    '不合格のとき、書いたコードと結果が1画面に並ぶ', together);
  check(wrong.failedCases >= 1 && wrong.details >= 1,
    '通らなかったケースと、その中身（差分）が出る', wrong);
  check(wrong.stars === '0' && wrong.status === '',
    '誤答では★が増えず、クリア済みの印も付かない', { stars: wrong.stars, status: wrong.status });
  // 試しに実行を先に1回押している。それが数えられていれば、ここは2回目になってしまう
  const firstAttempts = await ev(`(window.__jqSubmits[0] || {}).attempts`);
  check(firstAttempts === 1,
    '試しに実行は提出回数に入らない（最初の提出が1回目になる）', firstAttempts);

  // ── コンパイルエラー（診断の翻訳が画面に出るか）──────────────────
  const broken = await ev(`(async () => {
    window.__t.type('public class Main { oops }');
    return window.__t.submit();
  })()`);
  check(broken.verdict === 'ng' && broken.diagnostics >= 1,
    'コンパイルエラーが行つきの診断として出る', broken);

  // ── ヒントと模範解答（開示の段取り）────────────────────────
  const hints = await ev(`(async () => {
    const btn = () => document.querySelector('#task-${TASK} .hint-btn');
    for (let i = 0; i < ${target.hintCount}; i++) {
      if (!btn() || btn().disabled) { break; }
      btn().click();
      await window.__t.until(() =>
        document.querySelectorAll('#hints-${TASK} [data-hint]').length > i);
    }
    return {
      shown: document.querySelectorAll('#hints-${TASK} [data-hint]').length,
      texts: [...document.querySelectorAll('#hints-${TASK} .hint-text')].every(n => n.textContent.trim().length > 0),
      exhausted: !!(btn() && btn().disabled),
      solutionButton: !!(await window.__t.until(() =>
        document.querySelector('#solution-${TASK} [data-role="solution"]')))
    };
  })()`);
  check(hints.shown === target.hintCount && hints.texts,
    `ヒントを${target.hintCount}件とも本文つきで開ける`, hints);
  check(hints.exhausted, '全部開くとヒントのボタンが止まる', hints.exhausted);
  check(hints.solutionButton, '全部開くと模範解答のボタンが出る', hints.solutionButton);

  const solution = await ev(`(async () => {
    document.querySelector('#solution-${TASK} [data-role="solution"]').click();
    const copy = await window.__t.until(() =>
      document.querySelector('#solution-${TASK} [data-role="copy"]'));
    const diffBtn = document.querySelector('#solution-${TASK} [data-role="diff"]');
    if (!copy || !diffBtn) { return { shown: false }; }
    const beforeEditor = window.__t.editor().value;
    const copyLabel = copy.getAttribute('aria-label');
    const copyHasIcon = !!copy.querySelector('svg');
    const diffRole = diffBtn.getAttribute('role');
    const diffCheckedInit = diffBtn.getAttribute('aria-checked');
    const diffLabel = diffBtn.textContent.trim();
    const solCode = (document.querySelector('#solution-${TASK} .card-solution pre.code code') || {}).textContent || '';
    copy.click();
    await window.__t.sleep(200);
    const editorUntouched = window.__t.editor().value === beforeEditor;
    diffBtn.click();
    await window.__t.sleep(100);
    const diffCheckedOn = diffBtn.getAttribute('aria-checked');
    const diffShown = !!document.querySelector('#solution-${TASK} .solution-diff');
    const noLegend = !document.querySelector('#solution-${TASK} .solution-diff-legend');
    const diffLines = document.querySelectorAll('#solution-${TASK} .solution-diff-line.is-add, #solution-${TASK} .solution-diff-line.is-del').length;
    diffBtn.click();
    await window.__t.sleep(100);
    const diffCheckedOff = diffBtn.getAttribute('aria-checked');
    const diffClosed = !document.querySelector('#solution-${TASK} .solution-diff')
      && !!document.querySelector('#solution-${TASK} .card-solution pre.code');
    // 後続の正解・復習検査のため、模範解答のコードをエディタへ入力する
    const ed = window.__t.editor();
    ed.value = solCode;
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    await window.__t.sleep(200);
    return {
      shown: solCode.length > 0,
      copyLabel,
      copyHasIcon,
      diffRole,
      diffCheckedInit,
      diffCheckedOn,
      diffCheckedOff,
      diffLabel,
      editorUntouched,
      diffShown,
      noLegend,
      diffLines,
      diffClosed,
      sameAsStarter: ed.value === ${JSON.stringify(head.starter)},
      code: ed.value
    };
  })()`);
  check(solution.shown && solution.copyLabel === 'コピー' && solution.copyHasIcon && solution.editorUntouched
      && solution.diffRole === 'switch' && solution.diffLabel === '差分表示'
      && solution.diffCheckedInit === 'false' && solution.diffCheckedOn === 'true' && solution.diffCheckedOff === 'false'
      && solution.diffShown && solution.noLegend && solution.diffLines > 0 && solution.diffClosed
      && !solution.sameAsStarter,
    '模範解答でコピーアイコン（エディタを上書きしない）と差分表示トグルのオン／オフを切り替えられる', solution);

  // コメントは人によって消したり足したりするので、差分に数えない（文字列の中の // は別）
  const comments = await ev(`(async () => {
    const root = '#solution-${TASK} ';
    const toggle = document.querySelector(root + '[data-role="diff"]');
    const code = window.__t.editor().value;
    const diffOf = async text => {
      window.__t.type(text);
      toggle.click();
      await window.__t.sleep(100);
      const lines = [...document.querySelectorAll(root + '.solution-diff-line.is-del, '
        + root + '.solution-diff-line.is-add')].map(n => n.textContent.trim());
      const same = !!document.querySelector(root + '.solution-diff-same');
      toggle.click();
      await window.__t.sleep(100);
      return { same: same, lines: lines };
    };
    const out = {
      onlyComments: await diffOf('/* 複数行の\\n\\n   メモ */\\n'
        + code.replace(/;\\n/, '; // 行末のメモ\\n        // 自分のメモ\\n')),
      inString: await diffOf(code.replace(/;\\n/, ';\\n        // メモ\\n        String url = "http://a";\\n'))
    };
    window.__t.type(code);
    return out;
  })()`);
  check(comments.onlyComments.same && comments.onlyComments.lines.length === 0,
    '差分表示は、違いがコメントだけなら一致とみなす', comments.onlyComments);
  check(!comments.inString.same && comments.inString.lines.length === 1
      && comments.inString.lines[0].includes('"http://a";'),
    '差分表示は、文字列の中の // をコメントと取り違えない', comments.inString);

  // ── 正解（★・コイン・通知・応答の形）────────────────────────
  const coinsBefore = await ev(`window.__t.coins()`);
  const pass = await ev(`(async () => {
    const r = await window.__t.submit();
    await window.__t.sleep(500);               // 右上の通知が出るなら、この間に出ている
    const toast = document.querySelector('#toast');
    const reward = document.querySelector('#result-${TASK} .pass-reward');
    return Object.assign(r, {
      stars: window.__t.stars(),
      coins: window.__t.coins(),
      status: window.__t.status(),
      toastShown: !!(toast && toast.classList.contains('show')),
      reward: (reward ? reward.textContent : '').replace(/\\s+/g, ' ').trim(),
      nextButton: !!document.getElementById('lessonNextBtn'),
      stamp: !!document.querySelector('#result-${TASK} .pass-panel .stamp'),
      title: (document.querySelector('#result-${TASK} .pass-panel h3') || {}).textContent || '',
      gap: Math.round(document.querySelector('#task-${TASK} .task-work').getBoundingClientRect().bottom
        - document.querySelector('#result-${TASK} > .card').getBoundingClientRect().bottom),
      goesTo: (document.querySelector('#result-${TASK} [data-role="pass-next"]') || { dataset: {} }).dataset.step || '',
      stepDone: !!document.querySelector('.lesson-step[data-step="task-${TASK}"] .check-icon'),
      submitResponse: window.__jqSubmits[window.__jqSubmits.length - 1] || null
    });
  })()`);
  check(pass.verdict === 'ok' && pass.stamp, '模範解答が合格として描かれる', {
    verdict: pass.verdict, stamp: pass.stamp, text: pass.text
  });
  check(pass.title === '正解' && Math.abs(pass.gap) <= 1,
    '合格の見出しは「正解」だけで、1枚の下に余白を残さない', { title: pass.title, gap: pass.gap });
  check(pass.passedCases === 0, '全部通ったときは、ケースの一覧を出さない', { passed: pass.passedCases, text: pass.text });
  check(pass.stars === '1' && pass.status.indexOf('クリア済み') >= 0 && pass.stepDone,
    '★が増え、問題の見出しと「レッスンの流れ」に済みの印が付く',
    { stars: pass.stars, status: pass.status, stepDone: pass.stepDone });
  check(pass.stamp && pass.goesTo === 'task-2',
    '合格の表示に判が押され、次の問題へ進むボタンが付く', { stamp: pass.stamp, goesTo: pass.goesTo });
  check(pass.coins !== coinsBefore, 'カフェのコインが増える', { before: coinsBefore, after: pass.coins });
  // 同じ額を右上の通知にも出すと、どちらを見ればよいか分からない（2026-12・利用者の指摘）
  check(/\+[1-9][\d,.]*\S*コイン/.test(pass.reward) && pass.reward.indexOf('★ +1') >= 0,
    '受け取ったコインと★が、採点結果の1枚に出る', pass.reward);
  check(!pass.toastShown, '同じ報酬を右上の通知に重ねて出さない', pass.toastShown);
  // 次への導線はレッスンを開いた時点から出ている（クリアで現れるものではない）。
  // 消えていないことだけを見る
  check(pass.nextButton, 'レッスンの末尾に次へ進む導線がある', pass.nextButton);

  const res = pass.submitResponse || {};
  check(res.newStar === true, '提出の応答に newStar が入っている', res.newStar);
  check(res.next && res.next.lessonId, '提出の応答に次の問題が入っている', res.next);
  check(res.cafeAward && res.cafeAward.cash > 0, '提出の応答に cafeAward が入っている', res.cafeAward);
  check(res.delta && res.delta.progress && typeof res.delta.progress.starCount === 'number',
    '提出の応答に delta.progress が入っている（画面はこれで描き直す）',
    res.delta && Object.keys(res.delta));

  // ── 課題とコードの2枚と、クリア済みの見分け ──────────────────────────
  // クリアの瞬間に済みの印が付くことは、**描き直さずに**起きなければならない
  // （`refreshTaskStatus`）。レッスンを描き直すと画面の先頭へ戻り、いま出た採点結果が
  // 視界から消えるため、ここは差分更新にしてある。読み直したあとの姿では確かめられない。
  //
  // 広い窓では左に読むもの（課題・ヒント・模範解答）、右に書くもの（コード・結果）が並び、
  // 狭い窓では1列になる。**どちらでも、コード欄と結果のあいだにヒントを挟まない**
  // （2026-08-21・利用者の指摘。書いたものと結果を見比べられなくなる）。
  // ここは5段すべてに中身がある状態なので、順番を入れ替えれば必ず落ちる。
  const panelAt = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    return ev(`(() => {
      const block = document.getElementById('task-${TASK}');
      const box = sel => {
        const n = block.querySelector(sel);
        const r = n.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, filled: n.textContent.trim().length > 0 };
      };
      const parts = { 課題: box('.card-task'), コード: box('.card-code'), 結果: box('.result'),
                      ヒント: box('.hints'), 模範解答: box('.solution-area') };
      const byTop = names => names.slice().sort((a, b) => parts[a].top - parts[b].top).join(' ');
      return {
        cleared: block.classList.contains('is-cleared'),
        chip: !!block.querySelector('.task-clear-chip'),
        headPosition: getComputedStyle(block.querySelector('.task-block-head')).position,
        filled: Object.keys(parts).filter(k => parts[k].filled).length,
        order: byTop(Object.keys(parts)),
        read: byTop(['課題', 'ヒント', '模範解答']),
        work: byTop(['コード', '結果']),
        sideBySide: parts.課題.right <= parts.コード.left && parts.ヒント.right <= parts.結果.left,
        // 手つかずの2問目で「出ていない段」を見る（1問目はもう結果もヒントも出ている）
        untouched: (() => {
          const other = document.getElementById('task-2');
          other.hidden = false;
          const got = {
            cleared: other.classList.contains('is-cleared'),
            emptyRowsTakeSpace: [...other.querySelectorAll('.task-read > *, .task-work > *')]
              .filter(n => !n.textContent.trim() && n.offsetHeight > 0).length
          };
          other.hidden = true;
          return got;
        })()
      };
    })()`);
  };
  const narrow = await panelAt(900, 900);
  const panel = await panelAt(1400, 900);
  await send('Emulation.clearDeviceMetricsOverride');   // 以降の節は元の窓の広さで見る
  check(panel.cleared && panel.chip,
    'クリアした瞬間に、描き直さずに問題が「クリア済み」の姿になる', panel);
  check(panel.sideBySide && panel.filled === 5
    && panel.read === '課題 ヒント 模範解答' && panel.work === 'コード 結果',
    '広い窓では、課題とヒントが左・コードと結果が右に並ぶ', panel);
  check(narrow.order === '課題 コード 結果 ヒント 模範解答',
    '狭い窓では1列になり、採点結果はヒントより先に出る（コード欄と出力が離れない）', narrow);
  // 帯は貼り付けない（試したが、スクロール中ずっと画面の上に残るのが見た目に良くない）。
  // 一度入れて外した指定なので、戻っていないことをここで見る。
  check(panel.headPosition === 'static', '問題の見出しは、スクロールしても付いてこない', panel);
  check(panel.untouched.emptyRowsTakeSpace === 0 && panel.untouched.cleared === false,
    'まだ出ていない段（未クリアの問題）は場所を取らない', panel);

  // ── 獲得の履歴（消えた通知をあとから読み返せるか）──────────────────
  // 通知は数秒で消えるので、消えたあとに残っているかはここでしか見られない。
  // 積むのは通知を出すのと同じ場所（`showCafeRewardNotification`）なので、
  // 通知が出ていても履歴が空なら、控えを取る側が外れている。
  const coinLog = await ev(`(async () => {
    document.getElementById('statCafe').click();
    const pop = await window.__t.until(() => {
      const p = document.getElementById('coinLog');
      return p && !p.hidden ? p : null;
    }, 20);
    if (!pop) { return { opened: false }; }
    const first = pop.querySelector('.coin-log-item');
    const out = {
      opened: true,
      items: pop.querySelectorAll('.coin-log-item').length,
      first: (first ? first.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 120),
      today: ((pop.querySelector('.coin-log-sum-cell.today') || {}).textContent || '').trim(),
      expanded: document.getElementById('statCafe').getAttribute('aria-expanded')
    };
    // 開いたままだと後の操作を覆うので、外側を押して閉じるところまで見る
    document.body.click();
    out.closed = !!document.getElementById('coinLog').hidden;
    return out;
  })()`);
  check(coinLog.opened && coinLog.items === 1 && coinLog.expanded === 'true',
    'ヘッダのコインを押すと獲得の履歴が開く', coinLog);
  check(/\+[\d,]+コイン/.test(coinLog.first) && coinLog.first.indexOf('★') >= 0,
    '履歴の1件目に金額と★が残っている', coinLog.first);
  check(/\+[1-9][\d,]*コイン/.test(coinLog.today), '今日の獲得が合計されている', coinLog.today);
  check(coinLog.closed, '外側を押すと履歴が閉じる', coinLog.closed);

  // ── 1日の区切りは午前4時（2026-08-22・利用者の要望）─────────────────────
  //
  // 0時で切ると、0:30 に解いた1問が翌日ぶんになる（連続日数が切れる・履歴の「今日」が
  // 寝る前と寝たあとで分かれる）。区切りは `LearningDay.START_HOUR` が持ち、画面へは
  // `/api/state` の `dayStartHour` で渡す ― 画面に数字を書くと片方だけ動いて食い違う。
  //
  // **いま何時でも同じ判定になるように書く。** 区切りの前後1分の時刻を今の時刻から
  // 計算して履歴へ差し込む（固定の時刻を置くと、走らせた時刻で期待値が変わる）。
  // **差し込んだら読み直す。** 履歴は一度読むと画面の中に残るので（`loadCoinLog` の控え）、
  // localStorage を書くだけでは描き替わらない。
  const injected = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    const hour = Number(state.progress.dayStartHour);
    // いまの学習日の始まり（区切りを引いた日付の、その日の hour 時）
    const shifted = new Date(Date.now() - hour * 3600000);
    const start = new Date(shifted.getFullYear(), shifted.getMonth(), shifted.getDate(), hour, 0, 0);
    const log = JSON.parse(localStorage.getItem('jq-coin-log') || '[]');
    const keptJson = JSON.stringify(log);
    log.unshift({ at: start.getTime() + 60000, cash: 7, reason: '境目のあと' });
    log.unshift({ at: start.getTime() - 60000, cash: 999999, reason: '境目のまえ' });
    localStorage.setItem('jq-coin-log', JSON.stringify(log));
    // 元の履歴は node 側で預かる（このあと読み直すので、画面の変数には残せない）
    return { hour: hour, keptJson: keptJson, kept: log.length - 2 };
  })()`);
  check(injected.hour === 4, '1日の区切り（午前4時）をサーバから受け取る', injected.hour);

  await open(`#${LESSON}`);
  const boundary = await ev(`(async () => {
    document.getElementById('statCafe').click();
    const pop = await window.__t.until(() => {
      const p = document.getElementById('coinLog');
      return p && !p.hidden ? p : null;
    }, 20);
    if (!pop) { return { opened: false }; }
    const whens = [...pop.querySelectorAll('.coin-log-when')].map(n => n.textContent.trim());
    const today = ((pop.querySelector('.coin-log-sum-cell.today') || {}).textContent || '').trim();
    const out = {
      opened: true,
      items: pop.querySelectorAll('.coin-log-item').length,
      today: today,
      todayCash: Number(today.replace(/[^0-9]/g, '')),
      before: whens[0],
      after: whens[1]
    };
    document.body.click();
    // 差し込んだぶんは戻す（この先の履歴の件数を見る節が数え違えないように）
    localStorage.setItem('jq-coin-log', ${JSON.stringify(injected.keptJson)});
    return out;
  })()`);
  check(boundary.opened && boundary.items === injected.kept + 2,
    '差し込んだ2件が履歴に並ぶ（この検査の前提）', boundary);
  check(boundary.todayCash >= 7 && boundary.todayCash < 999999,
    '区切りより前の獲得は「今日ぶん」に入らない', boundary);
  check(/^昨日/.test(boundary.before || ''), '区切りより前は「昨日」と出る', boundary.before);
  check(/^今日/.test(boundary.after || ''), '区切りより後は「今日」と出る', boundary.after);

  // ── 自動保存（読み直しても書いたコードが残るか）──────────────────
  await ev(`(async () => {
    window.__t.type(window.__t.editor().value + '\\n${SAVE_MARK}\\n');
    // 打鍵の0.8秒後にまとめて保存する（web/app.js の scheduleSave）
    await window.__t.sleep(1800);
  })()`);
  await open(`#${LESSON}`);
  const saved = await ev(`(() => ({
    code: (window.__t.editor() || {}).value || '',
    status: window.__t.status(),
    stars: window.__t.stars()
  }))()`);
  check(saved.code.indexOf(SAVE_MARK) >= 0,
    '書いたコードが読み直しても残っている', saved.code.slice(-40));
  check(saved.status.indexOf('クリア済み') >= 0 && saved.stars === '1',
    '★とクリア済みの印も読み直しても残っている', saved);

  // 履歴は localStorage に置いてあるので、読み直しても残る（サーバは1件ずつの内訳を持たない）
  const coinLogAgain = await ev(`(async () => {
    document.getElementById('statCafe').click();
    const pop = await window.__t.until(() => {
      const p = document.getElementById('coinLog');
      return p && !p.hidden ? p : null;
    }, 20);
    if (!pop) { return { opened: false }; }
    const out = { opened: true, items: pop.querySelectorAll('.coin-log-item').length };
    document.body.click();
    return out;
  })()`);
  check(coinLogAgain.items === 1, '獲得の履歴も読み直しても残っている', coinLogAgain);

  // ── 寄り道して戻る（カフェで買って帰り、解いていた位置で再開できるか）────────
  // 位置を控えているのは画面だけ（`web/app.js` の `rememberLessonScroll`）なので、
  // ここでしか確かめられない。壊れても見た目は普通のレッスン画面（先頭が出る）で、
  // 「さっきの続きが出ない」と気づくのは解いている人だけになる。
  // 購入まで通すのは、買ったあとの描き直しが `render` を経由しないためである
  // （`renderCafe(true)`）。ここが `render` に変わると帰り先の記憶が消えるので、
  // その取り違えを捕まえる。
  const detour = await ev(`(async () => {
    const main = document.getElementById('content');
    const state = await (await fetch('/api/state')).json();
    let other = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (!other && l.id !== '${LESSON}') { other = l.id; }
    }));
    window.__t.step('task-${TASK}');
    await window.__t.sleep(200);
    const coinsBefore = window.__t.coins();
    document.getElementById('cafeBtn').click();
    if (!await window.__t.until(() => document.querySelector('.cafe-page'), 40)) {
      return { error: 'カフェ画面が描かれない' };
    }
    const title = document.getElementById('learningBtn').title;
    document.getElementById('cafeTabequipment').click();
    const buyable = [...document.querySelectorAll(
      '.cafe-item-buy, .equipment-upgrade-btn, .cafe-automation-buy')].filter(b => !b.disabled);
    let bought = null;
    if (buyable.length) {
      bought = buyable[0].textContent.replace(/\\s+/g, ' ').trim();
      buyable[0].click();
      await window.__t.until(() => window.__t.coins() !== coinsBefore, 40);
    }
    const coinsAfter = window.__t.coins();
    document.getElementById('learningBtn').click();
    if (!await window.__t.until(() => document.querySelector('.lesson-view'), 40)) {
      return { error: '学習画面へ帰れない' };
    }
    await window.__t.sleep(300);
    const backStep = window.__t.shownStep();
    // 帰り先はここで読む。このあと別レッスンへ移るので、最後にまとめて読むと取り違える
    const backHash = location.hash;
    const code = (window.__t.editor() || {}).value || '';
    // 解説を読んでいる途中の寄り道では、スクロールした位置まで戻る
    window.__t.step('read');
    main.scrollTop = 240;
    await window.__t.sleep(200);
    const leaving = main.scrollTop;
    document.getElementById('lessonCafeBtn').click();
    await window.__t.until(() => document.querySelector('.cafe-page'), 40);
    document.getElementById('learningBtn').click();
    await window.__t.until(() => document.querySelector('.lesson-view'), 40);
    await window.__t.sleep(300);
    const back = main.scrollTop;
    // 別のレッスンへ移ると先頭から始まる（覚えているのは直前に離れた1件だけ）
    if (!other) { return { error: '比較用の別レッスンが見つからない' }; }
    main.scrollTop = leaving;
    await window.__t.sleep(150);
    location.hash = '#' + other;
    if (!await window.__t.until(
        () => location.hash === '#' + other && document.querySelector('.lesson-view'), 40)) {
      return { error: other + ' が開けない' };
    }
    await window.__t.sleep(300);
    return {
      leaving, back, backStep, backHash, title, bought, coinsBefore, coinsAfter, code,
      other, otherTop: main.scrollTop, otherStep: window.__t.shownStep()
    };
  })()`);
  check(!detour.error, 'カフェへ寄り道して学習画面へ帰れる', detour.error);
  if (!detour.error) {
    check(detour.backStep === 'task-' + TASK, '解いていた問題の段へ帰る', detour.backStep);
    check(detour.leaving > 0, '解説の途中までスクロールした状態から寄り道した', detour.leaving);
    check(detour.bought !== null && detour.coinsAfter !== detour.coinsBefore,
      'カフェで1つ購入できた（残高が動く）',
      { bought: detour.bought, before: detour.coinsBefore, after: detour.coinsAfter });
    check(detour.backHash === `#${LESSON}`, '「学習」が解いていたレッスンへ帰す', detour.backHash);
    check(detour.title === '解いていた問題に戻る',
      'カフェでの「学習」の説明が行き先に合っている', detour.title);
    check(detour.back === detour.leaving, '読んでいた位置で再開する',
      { leaving: detour.leaving, back: detour.back });
    check(detour.code.indexOf(SAVE_MARK) >= 0, '書いたコードも残っている', detour.code.slice(-40));
    check(detour.otherTop === 0 && detour.otherStep === 'read', '別のレッスンは先頭から始まる（覚えているのは直前の1件だけ）',
      { lesson: detour.other, top: detour.otherTop, step: detour.otherStep });
  }

  // ── 復習（クリアした問題が出題に回るか）──────────────────────
  await open('#review');
  const review = await ev(`(() => ({
    rows: document.querySelectorAll('.review-row').length,
    ids: [...document.querySelectorAll('.review-row-id')].map(n => n.textContent.trim()),
    startButton: !!document.getElementById('reviewStartBtn')
  }))()`);
  check(review.rows === 1 && review.startButton,
    'クリアした問題が復習の一覧に出る', review);

  const session = await ev(`(async () => {
    document.getElementById('reviewStartBtn').click();
    await window.__t.until(() => location.hash.indexOf('#review/') === 0);
    await window.__t.sleep(800);
    const editor = document.querySelector('#task-${TASK} .editor-input');
    return {
      hash: location.hash,
      code: (editor || {}).value || '',
      weightBadge: ((document.querySelector('#reviewWeight-${TASK}') || {}).textContent || '').trim(),
      bar: ((document.getElementById('lessonBack') || {}).innerText || '').trim(),
      next: !!document.getElementById('reviewNextBtn')
    };
  })()`);
  check(session.hash === `#review/${LESSON}/${TASK}`, '復習セッションが始まる', session.hash);
  check(session.code.length > 0 && session.code.indexOf(SAVE_MARK) < 0,
    '復習はひな形から始まる（前に書いた解答が入っていない）', session.code.slice(0, 60));
  check(session.weightBadge.length > 0, '苦手度のバッジが出る', session.weightBadge);
  check(session.bar === '復習を終える' && session.next, '復習を抜ける／飛ばす操作が出ている', session);

  // ── 復習も学習と同じく1画面で解ける（2026-12・利用者の指摘）─────────────────
  //
  // 以前は問題の上に帯・パンくず・題名・解説の折りたたみ、下にフッタを積んでいて、窓の高さに
  // よらず286pxはみ出していた。問題のかたまりは窓いっぱいの高さなので、**上下に1行でも足せば
  // ここで落ちる**。解説は隣の段にあり、行き来しても書きかけのコードが残ることも一緒に見る。
  const oneScreen = await ev(`(async () => {
    const main = document.getElementById('content');
    const over = () => main.scrollHeight - main.clientHeight;
    const active = () => ((document.querySelector('.lesson-step.active') || {}).textContent || '').trim();
    const inView = sel => { const b = document.querySelector(sel).getBoundingClientRect();
      return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; };
    const at = { over: over(), submit: inView('#submitBtn-${TASK}'), next: inView('#reviewNextBtn'),
                 step: active(), wide: innerWidth > 1000,
                 title: document.querySelector('.review-view .task-no').textContent.trim(),
                 place: document.querySelector('.review-view .task-lesson').textContent.trim() };
    window.__t.type('// REVIEW-KEEP');
    window.__t.step('read');
    const read = { step: active(), shown: document.getElementById('stepRead').checkVisibility(),
                   task: document.getElementById('task-${TASK}').checkVisibility() };
    history.back();
    await window.__t.until(() => document.getElementById('stepRead').hidden, 40);
    const back = { step: active(), code: (window.__t.editor() || {}).value, hash: location.hash };
    return { at, read, back };
  })()`);
  check(oneScreen.at.wide && oneScreen.at.over <= 0 && oneScreen.at.submit && oneScreen.at.next,
    '復習の問題が1画面に収まり、提出も「次へ」もスクロールせずに押せる', oneScreen.at);
  // 「3 / 7項目」の隣に「問題1」とあると、復習の1問目なのか教材の1問目なのかが読めない
  check(oneScreen.at.step === '問題' && oneScreen.at.title === '問題'
      && / · 問題\d+$/.test(oneScreen.at.place),
    '教材での番号は見出しに付けず、レッスン名のうしろに書く', oneScreen.at);
  check(oneScreen.at.step !== '解説' && oneScreen.read.step === '解説' && oneScreen.read.shown && !oneScreen.read.task,
    '復習は問題の段から始まり、解説は隣の段で読める', oneScreen);
  check(oneScreen.back.step === oneScreen.at.step && oneScreen.back.code === '// REVIEW-KEEP'
      && oneScreen.back.hash === session.hash,
    'ブラウザの戻るで解説から問題へ帰り、書きかけのコードも残っている', oneScreen.back);

  // ── 復習の途中でカフェへ寄り道して帰る（2026-08-22・利用者の指摘）──────────
  //
  // 普通のレッスンは上の節で見ているが、復習は目印（`paintedReview`）を置いていなかったので
  // カフェの「学習」が学習ホームへ出てしまい、解いていたセットを自分で辿り直すことに
  // なっていた。**帰り先はセットごと**でなければならない ―― カフェへ移った時点で
  // `render` が `reviewSession` を捨てるため、控え（`jq-review-run`）から戻す
  // （`resumeReviewFromCafe`）。帯が出ていることで「セットとして戻った」ことを見る。
  const reviewDetour = await ev(`(async () => {
    const barText = () => ((document.querySelector('.review-progress') || {}).textContent
      || '').replace(/\s+/g, ' ').trim();
    const before = barText();
    document.getElementById('cafeBtn').click();
    if (!await window.__t.until(() => document.querySelector('.cafe-page'), 40)) {
      return { error: 'カフェ画面が描かれない' };
    }
    const title = document.getElementById('learningBtn').title;
    document.getElementById('learningBtn').click();
    if (!await window.__t.until(() => document.querySelector('.review-view'), 40)) {
      return { error: '復習画面へ帰れない' };
    }
    await window.__t.sleep(400);
    return {
      title, before, after: barText(), hash: location.hash,
      editorEmpty: !((window.__t.editor() || {}).value || '').includes('${SAVE_MARK}')
    };
  })()`);
  check(!reviewDetour.error, 'カフェへ寄り道して復習へ帰れる', reviewDetour.error);
  if (!reviewDetour.error) {
    check(reviewDetour.hash === `#review/${LESSON}/${TASK}`,
      '「学習」が解いていた復習の問題へ帰す', reviewDetour.hash);
    check(reviewDetour.title === '解いていた問題に戻る',
      'カフェでの「学習」の説明が行き先に合っている', reviewDetour.title);
    check(reviewDetour.after === reviewDetour.before && reviewDetour.after.length > 0,
      'セットとして戻る（帯の「N / M問」が寄り道の前と同じ）',
      { before: reviewDetour.before, after: reviewDetour.after });
    check(reviewDetour.editorEmpty,
      '帰ってきてもひな形のまま（復習の解答は保存しない）', reviewDetour.editorEmpty);
  }

  // ── 前に開いたヒントは畳んで出す（2026-08-21・利用者の指摘）──────────────
  //
  // レッスンで開いたヒントは記録に残る（`revealedHints`）。それが開いたまま復習に
  // 出てくると、答えが見えている状態で解くことになり「いま解けるか」を測れない。
  // ここまでの節でこの問題のヒントは全部開いているので、そのまま材料になる。
  //
  // **本文が見えていないことまで見る。** 属性（`open`）だけでは足りない ― CSSが崩れて
  // 中身が出ていても属性は同じである。ただし**高さでは測れない**: 閉じた <details> の
  // 中身は `content-visibility: hidden` なので、描かれていなくても `offsetHeight` は
  // 値を返す（Chrome 151で実測24px）。`checkVisibility` で見る。
  const reviewHints = await ev(`(async () => {
    const cards = [...document.querySelectorAll('#hints-${TASK} [data-hint]')];
    const head = (n) => n.querySelector('summary');
    const seen = (n) => n.querySelector('.hint-text')
      .checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true });
    const folded = {
      shown: cards.length,
      details: cards.every(n => n.tagName === 'DETAILS' && !n.open && !!head(n)),
      hidden: cards.every(n => !seen(n))
    };
    if (!cards.length) { return folded; }
    head(cards[0]).click();
    await window.__t.until(() => seen(cards[0]));
    return Object.assign(folded, { opened: cards[0].open && seen(cards[0]),
                                   others: !seen(cards[cards.length - 1]) });
  })()`);
  check(reviewHints.shown === target.hintCount,
    '復習でも開示済みのヒントは全部そこにある', reviewHints);
  check(reviewHints.details && reviewHints.hidden,
    '前に開いたヒントは畳まれて出る（本文は見えていない）', reviewHints);
  check(reviewHints.opened, '見出しを押せばその場で開ける', reviewHints);
  check(target.hintCount < 2 || reviewHints.others,
    '1枚開いても他のヒントは畳まれたまま', reviewHints);

  // ── 解いている途中で抜けても「続きから」戻れる（2026-08-21）───────────────
  //
  // セットの枠（何問目か・ここまでの正解数・積み上げ）は画面側にしか無い。控えが
  // 無かったころは、抜け方によらず次は**新しい1セット目**から始まっていた。
  //
  // ここではクリア済みが1問なので**1セット＝問題1問**である（クイズはまだ1問も答えて
  // いないので付かない）。それでも「途中で抜ける → 復習ホーム → 続きから」の経路は同じ。
  //
  // **3つめの再読み込みがこの節の主役。** 控えを localStorage に置いた意味は、本物の
  // 読み直し（`open` が about:blank を挟む）を通さないと測れない ―― 画面の変数に
  // 残っているだけでも1つめと2つめは通ってしまう。
  const leave = await ev(`(async () => {
    document.getElementById('lessonBack').click();
    await window.__t.until(() => location.hash === '#review');
    await window.__t.sleep(300);
    const card = document.querySelector('.review-resume');
    return {
      shown: !!card,
      text: (card ? card.textContent : '').replace(/\\s+/g, ' ').trim().slice(0, 120),
      resumeBtn: !!document.getElementById('reviewResumeBtn'),
      cardButtons: card ? card.querySelectorAll('button').length : 0,
      startBtn: ((document.getElementById('reviewStartBtn') || {}).textContent || '')
        .replace(/\\s+/g, ' ').trim()
    };
  })()`);
  check(leave.shown && leave.resumeBtn && leave.cardButtons === 1,
    '「復習を終える」で抜けても、復習ホームに続きのカードが出る（ボタンは「続きから」だけ）', leave);
  check(leave.text.indexOf('1セット目の途中です') >= 0 && leave.text.indexOf('1 / 1項目目') >= 0,
    '何問目まで進んでいたかを先に出す', leave.text);
  check(leave.startBtn === '新しいセットを始める',
    '続きがあるあいだは、ヒーローのボタンが「新しいセットを始める」になる', leave.startBtn);

  const resumed = await ev(`(async () => {
    document.getElementById('reviewResumeBtn').click();
    await window.__t.until(() => location.hash.indexOf('#review/') === 0);
    await window.__t.sleep(600);
    return {
      hash: location.hash,
      bar: ((document.querySelector('.review-progress') || {}).textContent || '').trim(),
      next: !!document.getElementById('reviewNextBtn')
    };
  })()`);
  check(resumed.hash === `#review/${LESSON}/${TASK}` && resumed.bar === '1 / 1項目',
    '「続きから」で同じ問題・同じ番号に戻る（1問だけ復習に化けない）', resumed);

  await open('#review');
  const afterReload = await ev(`(() => ({
    shown: !!document.querySelector('.review-resume'),
    text: ((document.querySelector('.review-resume') || {}).textContent || '')
      .replace(/\\s+/g, ' ').trim().slice(0, 60),
    saved: !!localStorage.getItem('jq-review-run')
  }))()`);
  check(afterReload.shown && afterReload.saved,
    '再読み込みしても続きが残る（控えは localStorage の jq-review-run）', afterReload);

  // 続きへ戻ってから下の節へ渡す（以降はセットの中で提出したときの見た目を見る）
  const backIn = await ev(`(async () => {
    document.getElementById('reviewResumeBtn').click();
    await window.__t.until(() => location.hash.indexOf('#review/') === 0);
    await window.__t.sleep(600);
    return { hash: location.hash,
             bar: ((document.querySelector('.review-progress') || {}).textContent || '').trim() };
  })()`);
  check(backIn.bar === '1 / 1項目', '読み直したあとの「続きから」でもセットとして戻る', backIn);

  // ── 復習で通したときの知らせ（🔁復習クリアのトーストは戻っていない）──────────
  //
  // 「通った」ことを言うトーストは2026-08-21に外した（利用者の判断）。同じ瞬間に採点結果・
  // 苦手度バッジ・合格の1枚の3つが示すので言い直しだった。ここで見るのは、そのトーストが
  // 戻っていないこと（文面に `復習クリア` が出ない）である。
  //
  // **コインの通知は別で、出るのが正しい。** この問題はこの検査の中でたったいま
  // クリアしたので期限前だが、2026-08-22から**期限前の「早めの復習」にも小額を払う**
  // （1日6問まで）。つまりここは「期限前でも入る」側の経路で、cafeAward が0でないこと・
  // 満額ではないことを一緒に確かめる ― 額を見ずに通知だけを見ると、
  // 期限ぶんと早めぶんが入れ替わっても通ってしまう。
  // **満額の側（期限が来た問題）は `check_cafe_ui.js` が見ている**
  // （あちらの進捗は日付が過去に固定されているので、常に期限切れ）。
  // 額は `window.__t.submit()` の戻りに入っていないので（採点結果だけを返す）、
  // 獲得の履歴（localStorage の jq-coin-log）の最新の1件から読む ― check_cafe_ui.js と同じ手
  const reviewPass = await ev(`(async () => {
    const logOf = () => { try { return JSON.parse(localStorage.getItem('jq-coin-log') || '[]'); }
                          catch (e) { return []; } };
    const before = logOf().length;
    document.getElementById('toast').classList.remove('show');   // 前の節の残りを消す
    window.__t.type(${JSON.stringify(solution.code || '')});
    const r = await window.__t.submit();
    await window.__t.sleep(700);                                 // 出るなら、この間に出ている
    const el = document.getElementById('toast');
    const next = document.getElementById('reviewNextBtn');
    const s = await (await fetch('/api/state')).json();
    const cafe = s.progress.cafe || {};
    const log = logOf();
    const newest = log.length > before ? log[0] : null;
    return Object.assign(r, {
      dueDays: (((s.progress.lessons || {})['${LESSON}'] || {}).tasks || [])
        .reduce((acc, t) => (t.id === '${TASK}' ? t.reviewDueDays : acc), null),
      logAdded: log.length - before,
      reason: newest ? newest.reason : '',
      cash: newest ? newest.cash : 0,
      nextOrderCash: cafe.nextOrderCash || 0,
      earlyLeft: cafe.reviewEarlyRewardLeft,
      earlyPerDay: cafe.reviewEarlyRewardPerDay,
      // 提出した問題には「もう解いた」印が付く（飛ばしただけの項目とは扱いが違う）
      servedTasks: (() => {
        try {
          const run = JSON.parse(localStorage.getItem('jq-review-run') || 'null');
          return run ? Object.keys(run.run.servedTaskKeys) : null;
        } catch (e) { return null; }
      })(),
      toastShown: el.classList.contains('show'),
      reward: ((document.querySelector('#result-${TASK} .pass-reward') || {}).textContent || '').trim(),
      toastText: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80),
      lead: ((document.querySelector('#result-${TASK} .pass-copy') || {}).textContent || '').trim(),
      nextStrong: !!next && next.classList.contains('primary-btn'),
      badge: ((document.querySelector('#reviewWeight-${TASK}') || {}).textContent || '').trim()
    });
  })()`);
  check(reviewPass.verdict === 'ok', '復習でも模範解答が合格になる（この検査の前提）', reviewPass);
  // 飛ばしただけの項目には印を付けないが、提出した問題には付ける ―― 付けないと
  // 通せなかった問題が期限切れのまま先頭に残り、次のセットも同じ問題で埋まる
  check(!reviewPass.servedTasks
      || reviewPass.servedTasks.indexOf(`${LESSON}#${TASK}`) >= 0,
    '提出した問題には「もう解いた」印が付く', reviewPass.servedTasks);
  check(reviewPass.toastText.indexOf('復習クリア') < 0,
    '「🔁 復習クリア」のトーストは戻っていない', reviewPass.toastText);
  check(reviewPass.reward.indexOf('コイン') >= 0 && !reviewPass.toastShown,
    '復習の報酬も採点結果の1枚だけに出る（右上の通知は出ない）', reviewPass);
  check(reviewPass.dueDays === null || reviewPass.dueDays > 0,
    'たったいまクリアした問題なので期限前（＝「早めの復習」の側）', reviewPass.dueDays);
  check(reviewPass.logAdded === 1 && reviewPass.reason === '復習の注文',
    '期限前でもコインは入る（獲得の履歴に「復習の注文」が1件増える）', reviewPass);
  check(reviewPass.cash > 0, '入った額が0ではない（早めの復習ぶん）', reviewPass.cash);
  check(reviewPass.cash < reviewPass.nextOrderCash / 2,
    '早めのぶんは期限ぶん（初クリアの50%）より小さい',
    `${reviewPass.cash} < ${reviewPass.nextOrderCash / 2}`);
  check(reviewPass.earlyLeft < reviewPass.earlyPerDay,
    '1日に払う本数が減っている（早めのぶんは本数で止まる）',
    `${reviewPass.earlyLeft} / ${reviewPass.earlyPerDay}`);
  check(reviewPass.lead.indexOf('お見事') >= 0 && reviewPass.nextStrong,
    '通ったことは合格の1枚が示し、「次へ」が主ボタンに変わる', reviewPass);
  check(reviewPass.badge.length > 0, '苦手度のバッジも残っている', reviewPass.badge);

  // ── 結果まで進んだセットは「続き」として残さない（2026-08-21）─────────────
  //
  // 控えるのは**途中のセット**だけである。出し終えた回まで控えると、次に開いた1セット目から
  // 「もう出した」ぶんが抜けたままになる（`servedTaskKeys` が残るため）。また、正誤や獲得額は
  // 各項目ですでに分かるので、復習ホームに重複する結果カードは出さない。
  const finished = await ev(`(async () => {
    const logLen = () => {
      try { return JSON.parse(localStorage.getItem('jq-coin-log') || '[]').length; }
      catch (e) { return 0; }
    };
    const logBefore = logLen();
    document.getElementById('reviewNextBtn').click();   // 「セットの結果へ →」
    await window.__t.until(() => location.hash === '#review');
    await window.__t.sleep(300);
    const toast = document.getElementById('toast');
    const textOf = sel => ((toast && toast.querySelector(sel)) || {}).textContent || '';
    return {
      summary: !!document.querySelector('.review-summary'),
      resume: !!document.querySelector('.review-resume'),
      saved: !!localStorage.getItem('jq-review-run'),
      toastShown: !!(toast && toast.classList.contains('show')),
      toastClass: toast ? toast.className : '',
      toastTitle: textOf('.toast-title').replace(/\\s+/g, ' ').trim(),
      toastEarned: textOf('.toast-earned').replace(/\\s+/g, ' ').trim(),
      toastStats: textOf('.toast-stats').replace(/\\s+/g, ' ').trim(),
      toastBalance: textOf('.toast-balance').replace(/\\s+/g, ' ').trim(),
      logDelta: logLen() - logBefore
    };
  })()`);
  check(!finished.summary && !finished.resume && !finished.saved,
    'セットを終えると重複する結果カードを出さず、続きの控えも消えている', finished);
  check(finished.toastShown
      && /toast-review-summary/.test(finished.toastClass)
      && /toast-review-perfect/.test(finished.toastClass),
    'セットを終えると右上に復習セット完了のまとめ通知が出る', finished);
  check(finished.toastStats.indexOf('1 / 1問') >= 0
      && finished.toastEarned.indexOf('コイン') >= 0
      && finished.toastBalance.indexOf('残高') >= 0,
    'まとめ通知に解いた問題数・合計獲得コイン・現在の残高が出る', finished);
  check(finished.logDelta === 0,
    'まとめ通知ではコイン獲得履歴を二重計上しない', finished.logDelta);

  // ── 1問だけ復習したときの「通った」のひとこと（苦手度で出し分ける）──────
  //
  // `#review/1-1/1` のようにセット外で1問だけ復習したときも、合格の1枚にこの1行が出る
  // （右上の通知は出さない）。苦手度0の問題は通しても0のままなので、そこへ
  // 「出題頻度が下がりました」と書くと起きていないことを言うことになる（2026-08-21）。
  //
  // **両方の分岐を通す。** わざと3回失敗させると 3×2=6単位（1.5点）まで上がり、そこから
  // 1回通すと 6-4=2単位（0.5点）残るので「下がりました」、2回目で0になるので「安定」。
  // 失敗1回が0.5点・正解が1点ぶん下げ、という目盛りが変わればここで落ちる
  // （2回失敗だと1回目で0になり、片方の分岐しか通らない）。
  await open(`#review/${LESSON}/${TASK}`);
  const single = await ev(`(async () => {
    const lead = () => ((document.querySelector('#result-${TASK} .pass-copy') || {}).textContent || '')
      .replace(/\\s+/g, ' ').trim();
    const next = () => !!document.getElementById('reviewNextBtn');
    const badge = () => ((document.querySelector('#reviewWeight-${TASK}') || {}).textContent || '').trim();
    const before = { next: next(), badge: badge(),
                     bar: ((document.querySelector('.review-progress') || {}).textContent || '').trim() };
    for (let i = 0; i < 3; i++) {
      window.__t.type('public class Main {\\n  public static void main(String[] args) {\\n'
        + '    System.out.println("ちがう' + i + '");\\n  }\\n}');
      await window.__t.submit();
    }
    // 失敗では苦手度バッジを描き直さない（描き直すのは通ったときだけ）。
    // 上がったかどうかはサーバの値で見る
    const weightNow = async () => {
      const state = await (await fetch('/api/state')).json();
      let w = null;
      state.chapters.forEach(ch => ch.lessons.forEach(l => {
        if (l.id === '${LESSON}') {
          (l.tasks || []).forEach(t => { if (t.id === '${TASK}') { w = t.reviewWeight; } });
        }
      }));
      return w;
    };
    const failed = { badge: badge(), weight: await weightNow() };
    // 一覧のバッジと「🔥 苦手」の件数は描き直すたびに作られるので、復習ホームを開いて読む
    // （問題の見出しのバッジは失敗では描き直さないため、1.25点の見え方はここでしか見られない）
    location.hash = '#review';
    await window.__t.until(() => !!document.querySelector('.review-row'), 40);
    await window.__t.sleep(300);
    const listed = {
      badge: ((document.querySelector('.review-row .review-weight') || {}).textContent || '').trim(),
      weakChip: [...((document.getElementById('reviewFilterSelect') || {}).options || [])]
        .map(o => o.text.replace(/\s+/g, ' ').trim())
        .find(t => t.indexOf('苦手') >= 0) || ''
    };
    location.hash = '#review/${LESSON}/${TASK}';
    await window.__t.until(() => !!document.querySelector('#task-${TASK}'), 40);
    await window.__t.sleep(300);
    window.__t.type(${JSON.stringify(solution.code || '')});
    const first = await window.__t.submit();
    const lowered = { verdict: first.verdict, lead: lead(), next: next(), badge: badge() };
    const second = await window.__t.submit();
    const stable = { verdict: second.verdict, lead: lead(), next: next(), badge: badge() };
    return { before: before, failed: failed, lowered: lowered, stable: stable,
             listed: listed };
  })()`);
  check(single.before.bar === '1問だけ復習中'
    && !single.before.next && single.lowered.next,
    'セット外の1問として開き、「復習メニューへ」のボタンは通ってから出す（ヘッダの「‹」と重ねない）', single);
  check(single.failed.weight === 6,
    '失敗3回で苦手度が6単位（1.5点）まで上がる（失敗1回 = 0.5点）', single.failed);
  check(single.lowered.verdict === 'ok'
    && single.lowered.lead.indexOf('出題頻度が下がりました') >= 0,
    '苦手度が残る問題では「出題頻度が下がりました」と出る', single.lowered);
  // ── 目盛りとバッジのしきい値が食い違っていないか（2026-08-22・利用者の指摘）────
  //
  // 目盛りはサーバ（`REVIEW_WEIGHT_PER_FAIL` = 失敗1回0.5点）、しきい値は画面
  // （`reviewWeightLevel` = 0.5 / 1.5 / 3点）。**別のファイルにあるので片方だけ動くと
  // 表示がずれる。** 以前は失敗1回0.25点にしきい値1点で、失敗3回まで「安定」と出ていた
  // （実際の記録では全問が「安定」だった）。ここは3段を順に通す ―
  // 1.5点（失敗3回）で `苦手`、1回通して0.5点で `もう一度`、0点で `安定`。
  check(single.listed.badge === '苦手',
    '1.5点（失敗3回）の行は「苦手」と出る', single.listed.badge);
  check(single.listed.weakChip.indexOf('1') >= 0,
    '同じしきい値で「苦手」に数える（バッジと絞り込みが食い違わない）',
    single.listed.weakChip);
  check(single.lowered.badge === 'もう一度',
    '1回通して0.5点まで下がると「もう一度」', single.lowered.badge);
  check(single.stable.verdict === 'ok' && single.stable.badge === '安定'
    && single.stable.lead.indexOf('しっかり身についています') >= 0,
    '苦手度0になった問題には「下がりました」と言わない', single.stable);

  // ── 問題の「🎓 もう理解した」（2026-08-22・依頼）────────────────────────
  //
  // 「あまりにも簡単な問題が何度も出てくると面倒」への手当て。**通ったときだけ**出る
  // （解く前から出すと、解かずに埋められる）。押すと期限が最上位（120日後）へ飛び、
  // 押した直後だけ「戻す」で元の期限へ帰せる。動くのは期限だけで、苦手度は触らない。
  const easeTask = await ev(`(async () => {
    const btn = () => document.getElementById('reviewEaseBtn');
    const state = async () => {
      const s = await (await fetch('/api/state')).json();
      let t = null;
      s.chapters.forEach(ch => ch.lessons.forEach(l => l.id === '${LESSON}'
        ? (l.tasks || []).forEach(x => { if (x.id === '${TASK}') { t = x; } }) : null));
      return { due: t.reviewDueDays, weight: t.reviewWeight, level: t.reviewLevel };
    };
    const note = () => ((document.querySelector('.review-ease small') || {}).textContent || '').trim();
    // 状態は文字、操作はボタン。押したあとの状態がボタンの中に書かれていたら読み分けられない
    const status = () => { const n = document.querySelector('.review-ease-done');
      return n && !n.closest('button') ? n.textContent.trim() : ''; };
    const layout = () => {
      const sol = document.querySelector('#result-${TASK} [data-role="pass-solution"]');
      const b = btn();
      const n = document.getElementById('reviewEaseNote');
      if (!sol || !b || !n) { return null; }
      const sr = sol.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      const nr = n.getBoundingClientRect();
      return {
        solTop: Math.round(sr.top), solLeft: Math.round(sr.left), solHeight: Math.round(sr.height),
        btnTop: Math.round(br.top), btnLeft: Math.round(br.left), btnHeight: Math.round(br.height), btnRight: Math.round(br.right),
        noteTop: Math.round(nr.top), noteRight: Math.round(nr.right)
      };
    };
    const passed = { label: (btn() || {}).textContent || '', note: note(), status: status(), layout: layout(), ...(await state()) };
    if (!btn()) { return { passed: passed }; }
    // 判を押し始めの大きさ（@keyframes press の 0%）で止めて、右の枠がスクロールし始めないかを見る。
    // 動きの途中を測ると、測った瞬間しだいで通ったり落ちたりする
    const stamp = document.querySelector('#result-${TASK} .pass-ring .stamp');
    const work = stamp.closest('.task-work');
    stamp.style.cssText = 'animation: none; transform: scale(1.55) rotate(4deg)';
    const pressing = { bar: work.offsetWidth - work.clientWidth, over: work.scrollHeight - work.clientHeight,
      stampBelow: Math.round(stamp.getBoundingClientRect().bottom - work.getBoundingClientRect().bottom) };
    stamp.style.cssText = '';
    btn().click();
    await window.__t.until(() => btn() && btn().textContent.indexOf('戻す') >= 0, 40);
    const eased = { label: btn().textContent.trim(), note: note(), status: status(), layout: layout(), ...(await state()) };
    btn().click();
    await window.__t.until(() => btn() && btn().textContent.indexOf('もう理解した') >= 0, 40);
    const undone = await state();
    // 提出前の画面には出さない（読み直してから確かめる）
    location.hash = '#review';
    await window.__t.sleep(300);
    location.hash = '#review/${LESSON}/${TASK}';
    await window.__t.until(() => !!document.querySelector('#task-${TASK}'), 40);
    await window.__t.sleep(300);
    return { passed: passed, pressing: pressing, eased: eased, undone: undone, beforeSubmit: !!btn() };
  })()`);
  check(easeTask.passed.label === 'もう理解した' && easeTask.passed.note.indexOf('押すと') === 0
      && easeTask.passed.note.indexOf('120日') >= 0 && !easeTask.passed.status,
    '合格の1枚に「もう理解した」と、押すとどうなるかが出る', easeTask.passed);
  check(!!easeTask.pressing && easeTask.pressing.bar === 0 && easeTask.pressing.over <= 0,
    '合格の判を押す演出で、右の枠にスクロールバーが出ない（中身が横へずれない）', easeTask.pressing);
  check(!!easeTask.eased && easeTask.eased.due === 120,
    '押すと期限が120日後へ飛ぶ', easeTask.eased);
  check(!!easeTask.eased && easeTask.eased.status === '120日後まで出しません'
      && easeTask.eased.label === '元に戻す' && !easeTask.eased.note,
    '押したあとは、状態を文字で・操作は「元に戻す」だけをボタンで出す', easeTask.eased);
  const pl = easeTask.passed && easeTask.passed.layout;
  const el = easeTask.eased && easeTask.eased.layout;
  check(!!pl && !!el
      && Math.abs(pl.solTop - pl.btnTop) <= 1 && Math.abs(pl.solHeight - pl.btnHeight) <= 1
      && pl.noteTop >= pl.btnTop + pl.btnHeight
      && Math.abs(el.solTop - el.btnTop) <= 1 && Math.abs(el.solHeight - el.btnHeight) <= 1
      && el.noteTop >= el.btnTop + el.btnHeight
      && Math.abs(pl.solTop - el.solTop) <= 1 && Math.abs(pl.solLeft - el.solLeft) <= 1
      && Math.abs(pl.btnTop - el.btnTop) <= 1 && Math.abs(pl.btnLeft - el.btnLeft) <= 1,
    '復習の合格パネルで「解説を見る」と「もう理解した／元に戻す」が押した前後とも同じ行・同じ高さでずれない',
    { passed: pl, eased: el });
  check(!!easeTask.eased && easeTask.eased.weight === easeTask.passed.weight,
    '飛ばしても苦手度は動かない（動くのは次に出す日だけ）', easeTask.eased);
  check(!!easeTask.undone && easeTask.undone.due === easeTask.passed.due
      && easeTask.undone.level === easeTask.passed.level,
    '「戻す」で元の期限とレベルへ帰る', easeTask.undone);
  check(easeTask.beforeSubmit === false,
    '提出する前は出さない（解かずに先送りできない）', easeTask);

  // ── クイズのしおりと復習一覧（未回答は出さず、回答後はしおり無しでも出す）────
  //
  // クイズのしおりは復習一覧の絞り込みにも使う。しおりの状態は描き直さずボタンだけ変えるので、
  // サーバへ届いたかは /api/state を読んで確かめる。
  await open(`#${QUIZ_LESSON}`);
  const quizPage = await ev(`(() => ({
    items: document.querySelectorAll('.quiz-item').length,
    marks: document.querySelectorAll('.quiz-item-head .bookmark-btn').length,
    on: document.querySelectorAll('.quiz-item-head .bookmark-btn.on').length
  }))()`);
  if (!quizPage.items) {
    console.log(`${RED}この検査は ${QUIZ_LESSON} に確認クイズがある前提です。`
      + `教材を変えたなら、対象を差し替えてください（tools/check_learn_ui.js の QUIZ_LESSON）${RESET}`);
    close();
    process.exit(1);
  }
  check(quizPage.marks === quizPage.items,
    `${QUIZ_LESSON} のクイズすべてにしおりのボタンがある`, quizPage);
  check(quizPage.on === 0, '最初はどのクイズにも付いていない', quizPage.on);

  const marked = await ev(`(async () => {
    const btn = document.querySelector('.quiz-item-head .bookmark-btn');
    btn.click();
    const on = await window.__t.until(() => btn.classList.contains('on'), 40);
    const state = await (await fetch('/api/state')).json();
    let lesson = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${QUIZ_LESSON}') { lesson = l; }
    }));
    return { on: !!on, pressed: btn.getAttribute('aria-pressed'),
             toast: (document.getElementById('toast') || {}).textContent || '',
             saved: (lesson && lesson.quizBookmarks) || [] };
  })()`);
  check(marked.on && marked.pressed === 'true', 'クイズにしおりを付けられる', marked);
  check(!/しおり|ブックマーク/.test(marked.toast),
    'しおりを付けても通知は出さない（ボタンを見れば分かる）', marked.toast);
  check(marked.saved[0] === true && marked.saved[1] === false,
    '付けた1問だけがサーバに残る（/api/state の quizBookmarks）', marked.saved);

  await open('#review');
  const unansweredQuizRows = await ev(
    `document.querySelectorAll('.review-row-main[data-quiz]').length`);
  check(unansweredQuizRows === 0,
    'しおりがあっても未回答クイズは復習一覧へ先回りさせない', unansweredQuizRows);

  // ── 問題と同じセットで、問題のあとに続けて出すクイズ（📣の取り返し）──────
  //
  // 📣ひらめきメガホンの条件は「1度目の回答で20問連続正解」だけだったので、初回答を
  // 使い切ると**二度と取れなかった**。復習として出し直したクイズの連続正解でも解放する
  // ようにしたのがこの経路（`/api/quiz` の `review`）。ここで見るのは3つ ―
  // 問題と同じキューで問題のあとに続くこと、答える前に正解を見せないこと、そして
  // **チップも★も動かさないこと**（動かすと「復習では払わない」原則の例外になる）。
  await open(`#${QUIZ_LESSON}`);
  const answered = await ev(`(async () => {
    document.querySelector('.quiz-item .quiz-choice').click();
    await window.__t.until(() => document.querySelector('.quiz-feedback'), 40);
    const bookmark = document.querySelector('.quiz-item-head .bookmark-btn');
    if (bookmark && bookmark.classList.contains('on')) {
      bookmark.click();
      await window.__t.until(() => !bookmark.classList.contains('on'), 40);
    }
    const state = await (await fetch('/api/state')).json();
    let lesson = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${QUIZ_LESSON}') { lesson = l; }
    }));
    const result = (lesson.quizResults || [])[0] || {};
    return { answer: result.answer, choice: result.choice,
             run: state.progress.cafe.quizReviewRun,
             bookmarked: !!(bookmark && bookmark.classList.contains('on')) };
  })()`);
  check(answered.answer != null && answered.run === 0 && !answered.bookmarked,
    'クイズへ1度目の回答をし、ブックマークを外した（復習へ回る前提）', answered);

  await open('#review');
  const quizRows = await ev(`(() => {
    const rows = [...document.querySelectorAll('.review-row-main[data-quiz]')];
    const first = rows.find(row => row.dataset.lesson === '${QUIZ_LESSON}' && row.dataset.quiz === '0');
    return {
      count: rows.length,
      found: !!first,
      state: first ? (first.querySelector('.quiz-bookmark-state') || {}).textContent || '' : '',
      due: first ? (first.querySelector('.review-due') || {}).textContent || '' : '',
      text: first ? ((first.querySelector('.review-row-copy strong') || {}).textContent || '').trim() : '',
      bookmarked: !!(first && first.parentElement.querySelector('.bookmark-btn.on'))
    };
  })()`);
  check(quizRows.found && !quizRows.bookmarked,
    '回答済みクイズはブックマークなしでも通常の復習一覧に出る', quizRows);
  check(quizRows.text.length > 0 && quizRows.text.indexOf('`') < 0 && quizRows.due.length > 0,
    'クイズの行にも問い文と復習期限が表示される', quizRows);
  check(quizRows.state.indexOf('正解') >= 0 || quizRows.state.indexOf('不正解') >= 0,
    'クイズの行に前回の正誤が言葉で表示される', quizRows.state);

  const singleQuiz = await ev(`(async () => {
    document.querySelector('.review-row-main[data-quiz="0"][data-lesson="${QUIZ_LESSON}"]').click();
    await window.__t.until(() => document.querySelector('.review-quiz-view'), 40);
    const view = document.querySelector('.review-quiz-view');
    return {
      shown: !!view,
      feedback: !!(view && view.querySelector('.quiz-feedback')),
      progress: ((document.querySelector('.review-progress') || {}).textContent || '').trim()
    };
  })()`);
  check(singleQuiz.shown && !singleQuiz.feedback && singleQuiz.progress === '1問だけ復習中',
    '一覧のクイズ行を押すと、答えを隠して1問だけ復習できる', singleQuiz);

  // ── クイズの1項目も問題と同じ扱い（自分のURL・戻る・読み直し）──────────────
  //
  // 以前のクイズ項目は自分のURLを持たず、復習ホームの上へ直接塗っていた
  // （`currentView` は `'review'` のまま）。そのため**ブラウザの戻るが復習の外へ出て**、
  // 同じ `'#review'` を入れても描き直せなかった（2026-09-02に問題と揃えた）。
  // 番号は画面の「Q1」と同じ1から数える。
  const quizRoute = await ev(`(async () => {
    const hash = location.hash;
    history.back();
    await window.__t.until(() => document.querySelector('.review-page'), 40);
    await window.__t.sleep(300);
    const back = { hash: location.hash, home: !!document.querySelector('.review-page') };
    return { hash: hash, back: back };
  })()`);
  check(quizRoute.hash === `#review/${QUIZ_LESSON}/quiz/1`,
    'クイズの1項目が自分のURLを持つ（#review/<レッスン>/quiz/<番号>）', quizRoute.hash);
  check(quizRoute.back.home && quizRoute.back.hash === '#review',
    'クイズからブラウザの戻るで復習ホームへ帰る（復習の外へ出ない）', quizRoute.back);

  // URLを直接開いても、読み直しても同じクイズが開く（問題の #review/3-2/1 と同じ扱い）
  await open(`#review/${QUIZ_LESSON}/quiz/1`);
  const quizDirect = await ev(`({
    hash: location.hash,
    shown: !!document.querySelector('.review-quiz-view'),
    feedback: !!document.querySelector('.quiz-feedback'),
    progress: ((document.querySelector('.review-progress') || {}).textContent || '').trim(),
    hub: document.body.classList.contains('view-menu')
  })`);
  check(quizDirect.shown && quizDirect.progress === '1問だけ復習中' && !quizDirect.feedback,
    'クイズのURLを直接開いてもそのクイズが開く（答えは隠したまま）', quizDirect);
  check(!quizDirect.hub,
    'クイズの画面はハブ扱いにしない（問題の復習と同じヘッダになる）', quizDirect.hub);

  // 1項目だけ開いたときの体裁が、問題とクイズで揃っているか。
  // **帯の文言をセッションの有無で決めない**ことがここで効く ―― クイズは1項目でも
  // セッションの形が要る（出題の位置をそこから引く）ので、有無で見分けると
  // 問題は「復習メニューへ」・クイズは「復習を終える」と食い違う。
  const chrome = `(() => {
    const vis = sel => { const n = document.querySelector(sel);
      if (!n) { return 'なし'; }
      const st = getComputedStyle(n);
      return st.display === 'none' ? '非表示' : st.visibility === 'hidden' ? '隠し' : '表示'; };
    return { hub: document.body.classList.contains('view-menu'),
             stats: vis('.stats'), bar: document.body.classList.contains('view-lesson'),
             progress: ((document.querySelector('.review-progress') || {}).textContent || '').trim(),
             exit: ((document.getElementById('lessonBack') || {}).textContent || '').trim(),
             next: ((document.getElementById('reviewNextBtn') || {}).textContent || '').trim(),
             nav: !!document.querySelector('.task-block-head #reviewNav') };
  })()`;
  const quizChrome = await ev(chrome);
  check(quizChrome.bar && quizChrome.exit === '復習メニューへ' && quizChrome.nav && !quizChrome.next,
    '1項目だけ開いたとき、答える前は同じ行き先のボタンを2つ出さない', quizChrome);
  await open(`#review/${LESSON}/${TASK}`);
  const taskChrome = await ev(chrome);
  check(JSON.stringify(quizChrome) === JSON.stringify(taskChrome),
    '1項目だけ開いたときの体裁が問題とクイズで揃っている',
    { quiz: quizChrome, task: taskChrome });

  // 成り立たないURLは復習ホームへ落とす。**未回答のクイズも受け付けない** ――
  // 初回の回答は学習の機会なので、URLから復習として先回りさせない
  await open(`#review/${QUIZ_LESSON}/quiz/99`);
  const quizOutOfRange = await ev(`!!document.querySelector('.review-page')`);
  check(quizOutOfRange, '範囲外の番号は復習ホームへ落とす', quizOutOfRange);
  const unanswered = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let found = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      (l.quizzes || []).forEach((q, i) => {
        if (!found && !((l.quizResults || [])[i])) { found = { lesson: l.id, index: i }; }
      });
    }));
    return found;
  })()`);
  if (!unanswered) {
    console.log('  注意: 未回答のクイズが無いため、その検査を省きました。');
  } else {
    await open(`#review/${unanswered.lesson}/quiz/${unanswered.index + 1}`);
    const blocked = await ev(`({ home: !!document.querySelector('.review-page'),
                                 quiz: !!document.querySelector('.review-quiz-view') })`);
    check(blocked.home && !blocked.quiz,
      '未回答のクイズは復習のURLでも開かない（初回の回答の機会を奪わない）',
      Object.assign({}, unanswered, blocked));
  }

  await open('#review');
  // 続けて出るクイズの数は「今回のセット」の内訳に出る（2026-09-02の刷新で、
  // 同じことを言っていたヒーローの1行をやめて内訳へ寄せた → reviewQueueBreakdown）
  const quizNote = await ev(
    `((document.querySelector('.cta-target') || {}).textContent || '')`);
  check(quizNote.indexOf('クイズ') >= 0,
    '今回のセットの内訳に、続けて出るクイズの数が出る', quizNote);

  // ── 一覧の読み分け（種類の札と、右端の札の位置）──────────────────────────
  //
  // 問題とクイズは同じ一覧に混ざる。ここで見るのは2つ ―
  // 行だけを見てどちらなのか分かること、そして**期限の札の位置が行の種類で
  // 変わらないこと**である。後者は実際に崩れていた ―― `.review-due` と
  // `.quiz-bookmark-state` の両方に `margin-left: auto` が付いていたため、
  // 札が2つ並ぶクイズの行では余白が半分ずつ配られ、期限が行の真ん中あたりへ
  // 浮いていた（2026-09-02・利用者の指摘）。位置は px で測らないと気づけない。
  const rowShape = await ev(`(() => {
    const rows = [...document.querySelectorAll('.review-row')];
    const kindOf = row => row.querySelector('.review-row-main').dataset.quiz != null
      ? 'quiz' : 'task';
    const gapOf = row => Math.round(
      row.querySelector('.review-row-main').getBoundingClientRect().right
      - row.querySelector('.review-row-tail').getBoundingClientRect().right);
    const marks = { task: new Set(), quiz: new Set() };
    const gaps = { task: new Set(), quiz: new Set() };
    rows.forEach(row => {
      const kind = kindOf(row);
      const mark = row.querySelector('.review-row-kind');
      marks[kind].add(mark ? mark.textContent.replace(/\\s+/g, ' ').trim() : '(なし)');
      gaps[kind].add(gapOf(row));
    });
    return { rows: rows.length,
             taskMarks: [...marks.task], quizMarks: [...marks.quiz],
             taskGaps: [...gaps.task], quizGaps: [...gaps.quiz] };
  })()`);
  // 札は絵と言葉が別の要素なので（狭い幅で言葉だけ隠すため）、textContent は「📝問題」に
  // なる。字面で固定せず「その言葉を含むか」で見る
  check(rowShape.taskMarks.length === 1 && rowShape.taskMarks[0].indexOf('問題') >= 0
      && rowShape.quizMarks.length === 1 && rowShape.quizMarks[0].indexOf('クイズ') >= 0,
    '一覧の行に種類の札が出る（問題 / クイズ）', rowShape);
  check(rowShape.taskGaps.length === 1 && rowShape.quizGaps.length === 1
      && rowShape.taskGaps[0] === rowShape.quizGaps[0],
    '右端の札の位置は行の種類で変わらない（期限が中央へ浮かない）',
    { task: rowShape.taskGaps, quiz: rowShape.quizGaps });

  // ── 種類の絞り込み（問題だけ / クイズだけ）────────────────────────────────
  //
  // 状態（苦手・ブックマーク）とは別の軸である。**一覧だけでなく出題にも効く**ことを見る
  // ―― 一覧だけの絞り込みだと、「クイズ」を選んでボタンを押したときに問題が出てくる。
  const kindFilter = await ev(`(async () => {
    const snap = () => {
      const rows = [...document.querySelectorAll('.review-row-main')];
      const value = id => { const s = document.getElementById(id); return s ? s.value : null; };
      return { rows: rows.length,
               quiz: rows.filter(r => r.dataset.quiz != null).length,
               task: rows.filter(r => r.dataset.task != null).length,
               state: value('reviewFilterSelect'), kind: value('reviewKindSelect'),
               sort: value('reviewSortSelect'),
               count: (document.querySelector('.review-toolbar-count') || {}).textContent || '',
               pager: !!document.querySelector('.review-pager'),
               overdue: ((document.querySelector('.hero-milestone b') || {}).textContent || '').trim(),
               quizNote: (document.querySelector('.review-quiz-note') || {}).textContent || '' };
    };
    const pick = async (axis, filter) => {
      const select = document.getElementById(
        axis === 'kind' ? 'reviewKindSelect' : 'reviewFilterSelect');
      const option = select && [...select.options].find(o => o.value === filter);
      if (!option || option.disabled) { return null; }
      select.value = filter;
      select.dispatchEvent(new Event('change'));
      await window.__t.sleep(300);
      return snap();
    };
    const both = snap();
    const onlyQuiz = await pick('kind', 'quiz');
    const onlyTask = await pick('kind', 'task');
    await pick('kind', 'quiz');
    // 期限が来たクイズが1問も無い日はボタンそのものが出ない（押しても始まらない
    // ボタンを置かない作り → reviewStartButtonHtml）。その日はこの節を省く
    const start = document.getElementById('reviewStartBtn');
    if (start) { start.click(); await window.__t.sleep(700); }
    const saved = JSON.parse(localStorage.getItem('jq-review-run') || 'null');
    return { both: both, onlyQuiz: onlyQuiz, onlyTask: onlyTask,
             startable: !!start,
             startedKinds: saved && saved.set
               ? [...new Set(saved.set.items.map(item => item.kind))] : null,
             savedKind: saved ? saved.kind : null };
  })()`);
  check(kindFilter.both.kind === 'all' && kindFilter.both.rows > 0
      && kindFilter.both.quiz > 0 && kindFilter.both.task > 0,
    '既定は「両方」で、問題とクイズが同じ一覧に並ぶ', kindFilter.both);
  check(kindFilter.onlyQuiz && kindFilter.onlyQuiz.task === 0
      && kindFilter.onlyQuiz.quiz === kindFilter.onlyQuiz.rows
      && kindFilter.onlyQuiz.rows > 0,
    '種類「クイズ」で一覧がクイズだけになる', kindFilter.onlyQuiz);
  check(kindFilter.onlyTask && kindFilter.onlyTask.quiz === 0
      && kindFilter.onlyTask.task === kindFilter.onlyTask.rows
      && kindFilter.onlyTask.rows > 0,
    '種類「問題」で一覧が問題だけになる', kindFilter.onlyTask);
  // 絞り込んだ本人が外したものなので、「クイズは今日はありません」と書かない
  check(kindFilter.onlyTask && kindFilter.onlyTask.quizNote === '',
    '問題だけに絞ったらクイズの案内は出さない', kindFilter.onlyTask);
  check(kindFilter.onlyQuiz
      && kindFilter.onlyQuiz.count === kindFilter.onlyQuiz.rows + '件',
    '絞り込んだ件数が一覧の上に出る',
    kindFilter.onlyQuiz && { count: kindFilter.onlyQuiz.count, rows: kindFilter.onlyQuiz.rows });
  check(kindFilter.both.sort === 'set',
    '一覧の既定の並びは「復習セットの順」（そろそろ確認したいものが上）', kindFilter.both.sort);
  // この検査の進捗はクリア済みが数問しかないので、1ページに収まる＝ページ送りは出ない
  check(kindFilter.both.rows <= 50 && !kindFilter.both.pager,
    '1ページに収まるときはページ送りを出さない',
    { rows: kindFilter.both.rows, pager: kindFilter.both.pager });
  // ⏰「期限が来た」は学習全体の溜まり具合なので、一覧の絞り込みでは動かさない。
  // 絞り込みは localStorage に残るので、追従させると前回の選択のせいで
  // 溜まり具合が小さく見え続ける（2026-09-02・利用者の指摘で全体へ戻した）。
  // 「いま何件を見ているか」はツールバーの表示件数が持つ
  check(kindFilter.onlyQuiz && kindFilter.onlyTask
      && kindFilter.onlyQuiz.overdue === kindFilter.both.overdue
      && kindFilter.onlyTask.overdue === kindFilter.both.overdue,
    '⏰「期限が来た」の件数は絞り込みで動かない',
    { both: kindFilter.both.overdue, quiz: kindFilter.onlyQuiz && kindFilter.onlyQuiz.overdue,
      task: kindFilter.onlyTask && kindFilter.onlyTask.overdue });
  if (!kindFilter.startable) {
    console.log('  注意: 期限が来たクイズが無いため、クイズだけのセットの検査を省きました。');
  } else {
    check(kindFilter.startedKinds && kindFilter.startedKinds.length === 1
        && kindFilter.startedKinds[0] === 'quiz',
      '「クイズ」で始めたセットにはクイズしか入らない（一覧だけの絞り込みではない）',
      kindFilter.startedKinds);
    check(kindFilter.savedKind === 'quiz',
      '控えに種類が残る（続きから戻しても絞り込みが変わらない）', kindFilter.savedKind);
  }

  // ── 並び替え（一覧だけに効き、出題の順は動かさない）──────────────────────
  //
  // 既定は教材の順。「復習セットの順」を選んだときの先頭が、実際にそのセットで
  // 最初に出る項目と一致するかを見る ―― 一致しないと、並べて見えた順と
  // 出てくる順が食い違う（どちらも compareReviewEntries で決めている）。
  await ev(`localStorage.removeItem('jq-review-kind');
            localStorage.removeItem('jq-review-run');`);
  await open('#review');
  const sorting = await ev(`(async () => {
    const keyOf = el => el.dataset.lesson
      + (el.dataset.quiz != null ? '#q' + el.dataset.quiz : '#' + el.dataset.task);
    const pickSort = async value => {
      const select = document.getElementById('reviewSortSelect');
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await window.__t.sleep(300);
      return [...document.querySelectorAll('.review-row-main')].map(keyOf);
    };
    const options = [...document.getElementById('reviewSortSelect').options].map(o => o.value);
    const lessonKeys = await pickSort('lesson');
    const setKeys = await pickSort('set');
    // 「復習セットの順」のまま1セット始めて、セットに入った問題が
    // 一覧の問題の上から順になっているかを見る
    localStorage.removeItem('jq-review-run');
    const start = document.getElementById('reviewStartBtn');
    let setTasks = null;
    if (start) {
      start.click();
      await window.__t.sleep(800);
      const saved = JSON.parse(localStorage.getItem('jq-review-run') || 'null');
      setTasks = saved
        ? saved.set.items.filter(i => i.kind === 'task').map(i => i.lessonId + '#' + i.taskId)
        : null;
    }
    localStorage.removeItem('jq-review-run');
    return { options: options, lessonKeys: lessonKeys, setKeys: setKeys,
             listTasks: setKeys.filter(k => k.indexOf('#q') < 0), setTasks: setTasks };
  })()`);
  check(sorting.options.join(',') === 'set,lesson,weak',
    '並び順に「復習セットの順・教材の順・苦手な順」があり、先頭が既定', sorting.options);
  // 揃うのは「セットに入る問題は、一覧の問題のうち上から順」まで。
  // 一覧の1行目とセットの1問目は違うことがある ―― 優先順の先頭がクイズでも、
  // セットは問題から出すため（→ mixReviewItems / sortReviewPool）
  check(!sorting.setTasks || sorting.setTasks.length === 0
      || JSON.stringify(sorting.listTasks.slice(0, sorting.setTasks.length))
         === JSON.stringify(sorting.setTasks),
    '「復習セットの順」では、セットに入る問題が一覧の問題の上から順に並ぶ',
    { list: sorting.listTasks.slice(0, 6), set: sorting.setTasks });
  // <b>種類でまとめない。</b>まとめると問題114件のうしろにクイズ53件が埋まり、
  // 1ページ50件では3ページ目より後ろへ落ちる。そうなっていないことを、
  // 「期限が近い順に並んでいる」で見る ―― 種類でまとめるとこの並びが崩れる
  const dueOrder = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    const due = {};
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      (l.tasks || []).forEach(t => {
        if (t.cleared) { due[l.id + '#' + t.id] = Number(t.reviewDueDays || 0); }
      });
      (l.quizResults || []).forEach((r, i) => {
        if (r) { due[l.id + '#q' + i] = Number(r.reviewDueDays || 0); }
      });
    }));
    const keys = [...document.querySelectorAll('.review-row-main')].map(el => el.dataset.lesson
      + (el.dataset.quiz != null ? '#q' + el.dataset.quiz : '#' + el.dataset.task));
    const days = keys.map(k => due[k]);
    let bad = null;
    for (let i = 1; i < days.length; i++) {
      if (days[i] < days[i - 1]) { bad = { at: i, prev: days[i - 1], here: days[i] }; break; }
    }
    return { days: days, bad: bad };
  })()`);
  check(!dueOrder.bad,
    '「復習セットの順」は期限が近い順に並ぶ（種類でまとめない）',
    { bad: dueOrder.bad, days: dueOrder.days.slice(0, 10) });

  // ── 解かずに飛ばした項目は、今日の出題から外れない ──────────────────────
  //
  // セットを始めた時点で**全項目**に「もう出した」印を付けていたので、1問も解かずに
  // 「次へ」で結果まで通り抜けた回でも、その項目が今日の出題から消えていた
  // （2026-09-02・利用者の指摘）。飛ばした項目は期限も苦手度も動いていないのだから、
  // 順番はそのままでなければならない。印を付けるのは提出／回答したときだけにした。
  await ev(`localStorage.removeItem('jq-review-kind');
            localStorage.removeItem('jq-review-sort');
            localStorage.removeItem('jq-review-run');`);
  await open('#review');
  const skipping = await ev(`(async () => {
    const keyOf = item => item.lessonId
      + (item.kind === 'quiz' ? '#q' + item.index : '#' + item.taskId);
    const saved = () => JSON.parse(localStorage.getItem('jq-review-run') || 'null');
    const start = document.getElementById('reviewStartBtn');
    if (!start) { return { noStart: true }; }
    start.click();
    await window.__t.sleep(800);
    const before = saved();
    if (!before) { return { noSave: true }; }
    const firstKeys = before.set.items.map(keyOf);
    // 1問も解かず・1問も答えず、「次へ」だけで結果（＝復習ホーム）まで進む
    for (let i = 0; i < 24; i++) {
      const next = document.getElementById('reviewNextBtn');
      if (!next) { break; }
      next.click();
      await window.__t.sleep(450);
      if (document.querySelector('.review-page')) { break; }
    }
    const atHome = !!document.querySelector('.review-page');
    const toast = document.getElementById('toast');
    const skipToast = {
      shown: !!(toast && toast.classList.contains('show')),
      cls: toast ? toast.className : '',
      text: ((toast && toast.textContent) || '').replace(/\\s+/g, ' ').trim(),
      earned: !!(toast && toast.querySelector('.toast-earned'))
    };
    const again = document.getElementById('reviewStartBtn');
    if (!again) { return { firstKeys: firstKeys, atHome: atHome, noSecond: true }; }
    again.click();
    await window.__t.sleep(800);
    const after = saved();
    return {
      firstKeys: firstKeys, atHome: atHome, skipToast: skipToast,
      secondKeys: after ? after.set.items.map(keyOf) : null,
      servedTasks: after ? Object.keys(after.run.servedTaskKeys) : null,
      servedQuizzes: after ? Object.keys(after.run.servedQuizKeys) : null
    };
  })()`);
  if (skipping.noStart || skipping.noSave || skipping.noSecond) {
    console.log('  注意: セットを2回続けられなかったため、飛ばしたときの検査を省きました。'
      + JSON.stringify(skipping));
  } else {
    check(skipping.atHome && skipping.firstKeys.length > 0,
      '1問も解かずに「次へ」だけでセットの結果まで進める（この検査の前提）', skipping.firstKeys);
    check(skipping.skipToast && skipping.skipToast.shown
        && /toast-review-summary/.test(skipping.skipToast.cls)
        && !/toast-review-perfect/.test(skipping.skipToast.cls)
        && !skipping.skipToast.earned
        && skipping.skipToast.text.indexOf('解いた項目はありませんでした') >= 0,
      '1問も解かずに終えたときのまとめ通知はコインやお祝いを出さず控えめに知らせる',
      skipping.skipToast);
    check(skipping.servedTasks.length === 0 && skipping.servedQuizzes.length === 0,
      '飛ばしただけの項目に「もう解いた」印を付けない',
      { tasks: skipping.servedTasks, quizzes: skipping.servedQuizzes });
    check(JSON.stringify(skipping.secondKeys) === JSON.stringify(skipping.firstKeys),
      '飛ばした項目は次のセットでも同じ順番で出る（後回しにならない）',
      { first: skipping.firstKeys, second: skipping.secondKeys });
  }

  // このあとの節は既定の復習ホームを前提にするので、途中のセットを捨てて開き直す
  await ev(`localStorage.removeItem('jq-review-run');`);

  await open('#review');

  const quizPhase = await ev(`(async () => {
    document.getElementById('reviewStartBtn').click();
    await window.__t.until(() => location.hash.indexOf('#review/') === 0, 40);
    await window.__t.sleep(600);
    for (let i = 0; i < 12 && !document.querySelector('.review-quiz-view'); i++) {
      const next = document.getElementById('reviewNextBtn');
      if (!next) { break; }
      next.click();
      await window.__t.sleep(600);
    }
    const view = document.querySelector('.review-quiz-view');
    const saved = JSON.parse(localStorage.getItem('jq-review-run') || 'null');
    return {
      shown: !!view,
      feedback: !!(view && view.querySelector('.quiz-feedback')),
      next: !!document.getElementById('reviewNextBtn'),
      score: view ? (view.querySelector('.quiz-score') || {}).textContent : '',
      quizNote: view ? (view.querySelector('.quiz-note') || {}).textContent || '' : '',
      bar: (document.querySelector('.review-progress') || {}).textContent,
      kinds: saved && saved.set ? saved.set.items.map(item => item.kind) : []
    };
  })()`);
  check(quizPhase.shown, '問題と同じセットで、問題のあとにクイズが出る', quizPhase);
  // 長いクイズを送っても見出しの行（「次へ」がある）はヘッダの真下に付く。離れて止まると、
  // カードの途中に帯が浮いて見える
  const stuck = await ev(`(async () => {
    const main = document.getElementById('content');
    const card = document.querySelector('.review-quiz-view .card-quiz');
    const head = document.querySelector('.review-quiz-view .task-block-head');
    card.style.minHeight = (innerHeight * 2) + 'px';
    main.scrollTop = 200;
    await window.__t.sleep(100);
    const at = { scrolled: main.scrollTop, gap: Math.round(head.getBoundingClientRect().top - main.getBoundingClientRect().top),
                 number: !!card.querySelector('.quiz-no') };
    card.style.minHeight = '';
    main.scrollTop = 0;
    return at;
  })()`);
  check(stuck.scrolled === 200 && stuck.gap === 0,
    'クイズをスクロールしても、見出しの行がヘッダの真下から離れない', stuck);
  check(!stuck.number, 'クイズにも教材での番号（Q1）を設問の頭に付けない', stuck);
  const firstQuiz = quizPhase.kinds.indexOf('quiz');
  check(firstQuiz >= 0 && quizPhase.kinds.slice(0, firstQuiz).every(kind => kind === 'task')
      && quizPhase.kinds.slice(firstQuiz).every(kind => kind === 'quiz'),
    '共通の出題順は問題を先、クイズを後にまとめる', quizPhase.kinds);
  check(!quizPhase.feedback && quizPhase.next,
    '答える前も正解と解説は隠し、次へは進める', quizPhase);
  // 📣ひらめきメガホンの解放条件（連続正解の数）は出さない ―― まだ手に入れていない
  // アイテムの話なので、学習の画面で明かさない（2026-08-26に利用者から「ネタバレ」と指摘）
  check(!quizPhase.score && String(quizPhase.bar).indexOf('項目') >= 0,
    '連続正解の数を出さず、問題と共通の項目数を出している', quizPhase);
  check(String(quizPhase.quizNote).indexOf('📣') < 0
      && String(quizPhase.quizNote).indexOf('連続') < 0
      && String(quizPhase.quizNote).indexOf('チップは出ません') >= 0,
    'クイズの札に📣も連続も出さない（払わないことだけ残る）', quizPhase.quizNote);

  const graded = await ev(`(async () => {
    const before = await (await fetch('/api/state')).json();
    document.querySelectorAll('.review-quiz-view .quiz-choice')[${answered.answer}].click();
    await window.__t.until(() => document.querySelector('.quiz-feedback'), 40);
    const after = await (await fetch('/api/state')).json();
    let lesson = null;
    after.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${QUIZ_LESSON}') { lesson = l; }
    }));
    const view = document.querySelector('.review-quiz-view');
    return {
      verdict: (view.querySelector('.quiz-verdict') || {}).textContent || '',
      explain: !!view.querySelector('.quiz-explain'),
      disabled: [...view.querySelectorAll('.quiz-choice')].every(b => b.disabled),
      runBefore: before.progress.cafe.quizReviewRun,
      runAfter: after.progress.cafe.quizReviewRun,
      cashBefore: before.progress.cafe.cash,
      cashAfter: after.progress.cafe.cash,
      choice: ((lesson.quizResults || [])[0] || {}).choice,
      next: ((document.getElementById('reviewNextBtn') || {}).textContent || '')
    };
  })()`);
  check(graded.verdict.indexOf('正解') >= 0 && graded.explain && graded.disabled,
    '答えるとその回の結果と解説が出て、押し直せなくなる', graded);
  check(graded.runAfter === graded.runBefore + 1,
    '復習での連続正解が1つ進む', graded);
  check(graded.cashAfter === graded.cashBefore,
    'チップは出ない（残高が動かない）', graded);
  check(graded.choice === answered.choice,
    '★と正解数の根拠（選んだ答え）は書き換えない', graded);
  check(graded.next.length > 0, '答えたあとに次へ進める', graded.next);

  // 答えたあとも、その場でしおりを付け外しできる。復習のクイズ画面だけ
  // bindBookmarkButtons を呼んでおらず、押しても何も起きなかった（2026-10-07）。
  // 付けたままにすると後の出題順（誤答 → しおり → 残り）が変わるので、外して戻す。
  const reviewQuizMark = await ev(`(async () => {
    const saved = async () => {
      const s = await (await fetch('/api/state')).json();
      let lesson = null;
      s.chapters.forEach(ch => ch.lessons.forEach(l => {
        if (l.id === '${QUIZ_LESSON}') { lesson = l; }
      }));
      return !!((lesson && lesson.quizBookmarks) || [])[0];
    };
    const btn = document.querySelector('.review-quiz-view .quiz-item-head .bookmark-btn');
    if (!btn) { return { found: false }; }
    btn.click();
    const on = !!await window.__t.until(() => btn.classList.contains('on'), 40);
    const savedOn = await saved();
    btn.click();
    const off = !!await window.__t.until(() => !btn.classList.contains('on'), 40);
    return { found: true, on: on, savedOn: savedOn, off: off, savedOff: await saved() };
  })()`);
  check(reviewQuizMark.found && reviewQuizMark.on && reviewQuizMark.savedOn
      && reviewQuizMark.off && !reviewQuizMark.savedOff,
    '復習のクイズでも、答えたあとにしおりを付け外しできる', reviewQuizMark);

  // 回答済みクイズへ戻ってもAPIへ再送信しない。問題と共通の前後移動にするうえで、
  // 連続正解を二重計上しないための要所。
  const revisitedQuiz = await ev(`(async () => {
    const run = async () => (await (await fetch('/api/state')).json()).progress.cafe.quizReviewRun;
    const before = await run();
    const back = document.getElementById('reviewBackBtn');
    if (!back) { return { moved: false, before: before }; }
    back.click();
    await window.__t.until(() => document.querySelector('.review-view:not(.review-quiz-view)'), 40);
    const task = !!document.querySelector('.review-view:not(.review-quiz-view)');
    document.getElementById('reviewNextBtn').click();
    await window.__t.until(() => document.querySelector('.review-quiz-view .quiz-feedback'), 40);
    const view = document.querySelector('.review-quiz-view');
    return {
      moved: task && !!view,
      feedback: !!(view && view.querySelector('.quiz-feedback')),
      disabled: !!view && [...view.querySelectorAll('.quiz-choice')].every(b => b.disabled),
      before: before,
      after: await run()
    };
  })()`);
  check(revisitedQuiz.moved && revisitedQuiz.feedback && revisitedQuiz.disabled,
    'クイズから前の問題へ戻り、進み直すと回答結果が復元される', revisitedQuiz);
  check(revisitedQuiz.after === revisitedQuiz.before,
    '回答済みクイズへ戻っても連続正解を二重計上しない', revisitedQuiz);

  // ── クイズ項目の「🎓 もう理解した」（2026-08-22）─────────────────────
  //
  // 正解した回にだけ出て、押すと期限が最上位（120日後）へ飛ぶ。押した直後は「戻す」で
  // 元の期限へ帰せる。問題側の同じボタンは下の節で見る。
  const easeQuiz = await ev(`(async () => {
    const btn = () => document.getElementById('reviewEaseBtn');
    const due = async () => {
      const s = await (await fetch('/api/state')).json();
      let d = null;
      s.chapters.forEach(ch => ch.lessons.forEach(l => {
        if (l.id === '${QUIZ_LESSON}') { d = ((l.quizResults || [])[0] || {}).reviewDueDays; }
      }));
      return d;
    };
    const before = { label: (btn() || {}).textContent || '', due: await due() };
    if (!btn()) { return { before: before }; }
    btn().click();
    await window.__t.until(() => btn() && btn().textContent.indexOf('戻す') >= 0, 40);
    const eased = { label: btn().textContent, due: await due(), done: !!document.querySelector('.review-ease-done') };
    btn().click();
    await window.__t.until(() => btn() && btn().textContent.indexOf('もう理解した') >= 0, 40);
    const undone = { label: btn().textContent, due: await due() };
    return { before: before, eased: eased, undone: undone };
  })()`);
  check(easeQuiz.before.label.indexOf('もう理解した') >= 0,
    'クイズに正解すると「🎓 もう理解した」が出る', easeQuiz.before);
  check(!!easeQuiz.eased && easeQuiz.eased.due > easeQuiz.before.due
      && easeQuiz.eased.due >= 120 && easeQuiz.eased.done,
    '押すと期限がいちばん先（120日後）へ飛ぶ', easeQuiz.eased);
  check(!!easeQuiz.undone && easeQuiz.undone.due === easeQuiz.before.due,
    '「戻す」で元の期限へ帰る', easeQuiz.undone);

  // ── 正解したクイズは、続けて出さない（2026-08-22）─────────────────────
  //
  // クイズにも問題と同じ忘却曲線の期限を持たせた（`quizPlans`）。これが無かったころ
  // 「もう復習した」印は📣の連続正解の集合だけで、1問間違えて集合が空に戻るたび教材の
  // 先頭のクイズから出し直していた（利用者の指摘「同じような問題ばかり出ている」）。
  //
  // ここで見るのは2つ ― たったいま正解したクイズが次のセットに並ばないこと、そして
  // 期限前のクイズしか無い日は**クイズ項目を出さずに次に出る日を案内する**こと。
  const nextSet = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let due = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      (l.quizResults || []).forEach((r, i) => {
        if (r && (due === null || r.reviewDueDays < due)) { due = r.reviewDueDays; }
      });
    }));
    return { dueDays: due };
  })()`);
  check(nextSet.dueDays > 0,
    '正解したクイズの期限が先へ動いている（次に出るのは数日後）', nextSet);

  await open('#review');
  const quizGone = await ev(`(async () => {
    const note = (document.querySelector('.review-quiz-note') || {}).textContent || '';
    return { note: note.replace(/\s+/g, ' ').trim() };
  })()`);
  check(quizGone.note.indexOf('今日はありません') >= 0,
    '期限前のクイズしか無い日は、クイズ項目を出さずに次に出る日を案内する', quizGone.note);

  // ── サイドバーの検索（打つ → 絞る → 開く → 章の一覧へ戻る）────────────
  //
  // 索引も照合も画面の中だけにあるので、サーバ側の検査には出ない。
  // 探す語は教材から取る（決め打ちの単語は教材を書き換えたときに黙って腐る）。
  await open(`#${LESSON}`);
  const searchTarget = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let lesson = null, chapter = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${LESSON}') { lesson = l; chapter = ch; }
    }));
    // 本文だけに出る語。全レッスンの解説から探して、無ければ理由の分かる失敗にする
    const deepTerm = 'System.out.println';
    let deepCount = 0;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if ((l.explanation || '').indexOf(deepTerm) >= 0) { deepCount++; }
    }));
    return {
      title: lesson && lesson.title,
      chapterTitle: chapter && chapter.title,
      shownNumber: chapter && (chapter.partNumber || chapter.number),
      deepTerm: deepTerm,
      deepCount: deepCount,
      box: !!document.getElementById('sidebarSearch'),
      tree: !!document.getElementById('sidebarTree')
    };
  })()`);
  check(searchTarget.box && searchTarget.tree && searchTarget.title && searchTarget.deepCount > 0,
    '検索欄と章の一覧がサイドバーにあり、本文に出る語が教材にある', searchTarget);
  if (!searchTarget.box || !searchTarget.deepCount) {
    console.log(`${RED}検索の検査は #sidebarSearch と、解説に `
      + `${searchTarget.deepTerm} を含むレッスンがある前提です${RESET}`);
    close();
    process.exit(1);
  }

  const searched = await ev(`(async () => {
    if (document.body.classList.contains('sidebar-hidden')) {
      document.getElementById('sidebarToggle').click();
    }
    const input = document.getElementById('sidebarSearch');
    const type = async value => {
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await window.__t.sleep(150);
    };
    const rows = () => [...document.querySelectorAll('#sidebarTree .side-hit')];
    // 抜粋は「解説「…」」の形。本文から当たった行だけを数えたいので、
    // 到達目標の抜粋は数に入れない
    const bodyRows = () => rows().filter(r => /^(解説|課題|サンプル)「/.test(
      (r.querySelector('.side-hit-snippet') || {}).textContent || ''));

    await type(${JSON.stringify(String(searchTarget.title || ''))});
    const byName = {
      rows: rows().length,
      hit: rows().some(r => r.dataset.lesson === '${LESSON}'),
      marks: document.querySelectorAll('#sidebarTree .side-hit-mark').length,
      where: rows().length
        ? (rows()[0].querySelector('.side-hit-where') || {}).textContent || '' : '',
      count: (document.getElementById('sidebarSearchCount') || {}).textContent || ''
    };

    // 1文字では本文まで広げない（解説がほぼ全章に当たってしまうため）
    await type(${JSON.stringify(String(searchTarget.title || 'a').slice(0, 1))});
    const shallow = {
      rows: rows().length,
      bodyLabels: bodyRows().length
    };

    // 2文字以上なら本文からも探す
    await type(${JSON.stringify(searchTarget.deepTerm)});
    const deep = {
      rows: rows().length,
      bodyLabels: bodyRows().length
    };

    // 一致しない語では、探せる範囲を案内する
    await type('該当しない語ｘｙｚ');
    const empty = {
      rows: rows().length,
      note: !!document.querySelector('#sidebarTree .side-hits-empty')
    };

    // ↑↓ で選んで Enter で開く。語は残る
    await type(${JSON.stringify(String(searchTarget.title || ''))});
    input.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'ArrowDown', bubbles: true, cancelable: true }));
    const active = (document.querySelector('#sidebarTree .side-hit.active') || {}).dataset;
    input.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true, cancelable: true }));
    await window.__t.until(() => document.querySelector('.lesson-view'), 40);
    const opened = {
      hash: location.hash,
      activeLesson: active && active.lesson,
      queryKept: input.value,
      currentRow: !!document.querySelector('#sidebarTree .side-hit-current')
    };

    // Esc で検索をやめると章の一覧に戻り、現在地の印も戻る
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Escape', bubbles: true, cancelable: true }));
    await window.__t.sleep(150);
    const restored = {
      value: input.value,
      hits: document.querySelectorAll('#sidebarTree .side-hit').length,
      chapters: document.querySelectorAll('#sidebarTree .ch').length,
      current: document.querySelectorAll('#sidebarTree .lesson-current').length
    };
    return { byName, shallow, deep, empty, opened, restored };
  })()`);

  check(searched.byName.rows > 0 && searched.byName.hit,
    'レッスン名で打つと、そのレッスンが結果に出る', searched.byName);
  check(searched.byName.marks > 0 && /第\d+章/.test(searched.byName.where),
    '一致した語が強調され、行に編と章名が付く', searched.byName);
  check(/一致 \d+件/.test(searched.byName.count), '件数を出す', searched.byName.count);
  check(searched.shallow.rows > 0 && searched.shallow.bodyLabels === 0,
    '1文字では名前と章名までしか探さない', searched.shallow);
  check(searched.deep.rows > 0 && searched.deep.bodyLabels > 0,
    '2文字以上なら解説や課題文からも探し、当たった箇所を添える', searched.deep);
  check(searched.empty.rows === 0 && searched.empty.note,
    '一致しない語では探せる範囲を案内する', searched.empty);
  check(searched.opened.hash === '#' + searched.opened.activeLesson
    && searched.opened.currentRow,
    '↑↓ と Enter で結果のレッスンを開き、その行に現在地の印が付く', searched.opened);
  check(searched.opened.queryKept.length > 0,
    '開いたあとも検索語は残る（続けて別の行へ移れる）', searched.opened.queryKept);
  check(searched.restored.value === '' && searched.restored.hits === 0
    && searched.restored.chapters > 0 && searched.restored.current === 1,
    'Esc で章の一覧へ戻り、開いているレッスンの印も戻る', searched.restored);

  // ⌘K / Ctrl+K。macOSの入力欄では Ctrl+K を奪わない（本来「行末まで削除」なので、
  // 奪うとコードを書いている最中の打鍵が壊れる）
  //
  // 結果から別のレッスンへ飛んでいることがあるので、コード欄がある前提の
  // レッスン（前提を確かめた ${LESSON}）へ戻してから触る。
  await open(`#${LESSON}`);
  const shortcut = await ev(`(() => {
    const mac = !!(window.JQComplete && window.JQComplete.isMac && window.JQComplete.isMac());
    const fire = (target, init) => {
      const e = new KeyboardEvent('keydown',
        Object.assign({ key: 'k', code: 'KeyK', bubbles: true, cancelable: true }, init));
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    // 閉じた状態から開いて検索欄へ入るか
    if (!document.body.classList.contains('sidebar-hidden')) {
      document.getElementById('sidebarToggle').click();
    }
    const closed = document.body.classList.contains('sidebar-hidden');
    const opened = fire(document.body, { metaKey: mac, ctrlKey: !mac });
    const focused = document.activeElement && document.activeElement.id;
    const editor = window.__t.editor();
    editor.focus();
    return {
      mac: mac,
      closedBefore: closed,
      handled: opened,
      hiddenAfter: document.body.classList.contains('sidebar-hidden'),
      focused: focused,
      ctrlInEditor: fire(editor, { ctrlKey: true }),
      metaInEditor: fire(editor, { metaKey: true })
    };
  })()`);
  check(shortcut.closedBefore && shortcut.handled && !shortcut.hiddenAfter
    && shortcut.focused === 'sidebarSearch',
    '⌘K / Ctrl+K で閉じているサイドバーを開いて検索欄へ入る', shortcut);
  check(shortcut.mac ? shortcut.ctrlInEditor === false : shortcut.ctrlInEditor === true,
    shortcut.mac
      ? 'macOSではコード欄の Ctrl+K を奪わない（行末まで削除を残す）'
      : 'macOS以外ではコード欄でも Ctrl+K で検索へ入れる',
    shortcut);
  check(shortcut.metaInEditor === true, 'コード欄からでも ⌘K は効く', shortcut);

  // ── 一覧のボタン（左上の三本線） は、カフェ以外のどの画面でも出す ──────────────────────────
  //
  // ホームでは以前隠していた。隠すと、章とレッスンの一覧を開く手立ても、
  // 開いたまま移ってきたときに閉じる手立ても無くなる。CSS1行で消える性質のものなので、
  // 画面ごとに実際の display を見る。
  // カフェだけは画面いっぱいの店なので、一覧ごと出さない（開いたまま移ってきても出ない）。
  const toggles = {};
  for (const [name, hash] of [['ホーム', '#menu'], ['復習ホーム', '#review']]) {
    await open(hash);
    toggles[name] = await ev(`(() => {
      const btn = document.getElementById('sidebarToggle');
      const shown = () => getComputedStyle(btn).display !== 'none';
      const hidden = () => document.body.classList.contains('sidebar-hidden');
      const before = { shown: shown(), hidden: hidden() };
      btn.click();
      return { before: before, shown: shown(), hidden: hidden() };
    })()`);
  }
  const toggleNames = Object.keys(toggles);
  check(toggleNames.every(k => toggles[k].before.shown && toggles[k].shown),
    'ホームと復習ホームでも一覧のボタンが出ている', toggles);
  check(toggleNames.every(k => toggles[k].hidden !== toggles[k].before.hidden),
    'どちらの画面でも一覧のボタンでサイドバーを開閉できる', toggles);

  const placed = await ev(`(() => {
    if (document.body.classList.contains('sidebar-hidden')) {
      document.getElementById('sidebarToggle').click();
    }
    const side = document.getElementById('sidebar').getBoundingClientRect();
    const main = document.getElementById('content').getBoundingClientRect();
    return { side: [side.left, side.right], main: [main.left, main.right] };
  })()`);
  check(placed.side[0] === 0 && placed.side[1] <= placed.main[0] + 1,
    'サイドバーは左に出て、本文はその右に並ぶ', placed);

  // ── 開閉は控えておき、次に開いたときも同じにする（控えが無ければ閉じる） ──────────
  const sideHidden = () => ev(`document.body.classList.contains('sidebar-hidden')`);
  const kept = {};
  await open('#menu');
  kept.open = await sideHidden();
  await ev(`document.getElementById('sidebarToggle').click()`);
  await open('#menu');
  kept.closed = await sideHidden();
  await ev(`localStorage.removeItem('jq-sidebar-hidden')`);
  await open('#menu');
  kept.fresh = await sideHidden();
  check(kept.open === false && kept.closed === true && kept.fresh === true,
    'サイドバーの開閉は読み込み直しても残り、はじめは閉じている', kept);
  const icon = await ev(`(() => {
    const b = document.getElementById('sidebarToggle');
    return { text: b.textContent.trim(), label: b.getAttribute('aria-label'), width: Math.round(b.getBoundingClientRect().width),
             left: b.getBoundingClientRect().left, brand: document.getElementById('homeBtn').getBoundingClientRect().left };
  })()`);
  check(icon.text === '' && icon.label && icon.width <= 48 && icon.left < 48 && icon.left + icon.width <= icon.brand,
    '一覧のボタンはヘッダの左端にあり、開く一覧と同じ側に出る（読み上げの名前は残す）', icon);
  // 本文の幅に合わせて内側へ寄せると、画面が広いほど設定だけが右端から離れて見える
  const edges = {};
  for (const [name, width] of [['広い画面', 1920], ['ふつうの画面', 1280], ['スマートフォン', 390]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 700 });
    await open('#menu');
    edges[name] = await ev(`[document.getElementById('sidebarToggle').getBoundingClientRect().left,
      document.documentElement.clientWidth - document.getElementById('settingsBtn').getBoundingClientRect().right].map(Math.round)`);
  }
  check(Object.values(edges).every(([left, right]) => left === right && left <= 12),
    '設定のボタンは、左の三本線と同じだけ画面の右端に寄っている', edges);

  // ── ヘッダから開く箱（コインの履歴・用語辞典・設定）は、同じ作りにそろえる ──────────
  // ×は1つの部品なので、名前を付け違えるとブラウザ標準の灰色のボタンが出る。
  const panels = await ev(`(() => {
    const look = id => {
      const pop = document.getElementById(id);
      const box = pop.getBoundingClientRect();
      const x = pop.querySelector('[data-role="close"]');
      const css = getComputedStyle(x);
      const at = x.getBoundingClientRect();
      return { shown: !pop.hidden, inside: box.left >= 0 && box.right <= innerWidth,
        close: [css.width, css.height, css.fontSize, css.color, css.borderTopWidth, css.borderRadius,
          Math.round(box.right - at.right), Math.round(at.top - box.top)].join(' ') };
    };
    document.getElementById('glossaryBtn').click();
    const glossary = look('glossaryPop');
    const segs = [].map.call(document.querySelectorAll('.glossary-seg button'), b => Math.round(b.getBoundingClientRect().top));
    document.getElementById('settingsBtn').click();
    const settings = look('settingsPop');
    const swap = document.getElementById('glossaryPop').hidden;
    document.getElementById('glossaryBtn').click();
    document.getElementById('statCafe').click();
    const alone = document.getElementById('glossaryPop').hidden && !document.getElementById('coinLog').hidden;
    const coins = look('coinLog');
    document.getElementById('statCafe').click();
    return { glossary, settings, coins: coins.shown, swap, alone, oneRow: segs.every(top => top === segs[0]) };
  })()`);
  check(panels.glossary.shown && panels.settings.shown && panels.glossary.close === panels.settings.close,
    '用語辞典の×は、設定の×と同じ見た目で同じ位置にある', panels);
  check(panels.glossary.inside && panels.settings.inside && panels.oneRow,
    'スマートフォンの幅でも、用語辞典と設定は画面からはみ出さない（分野の帯も1段に収まる）', panels);
  check(panels.swap && panels.alone && panels.coins, 'ヘッダから開く箱は、2枚同時に出ない', panels);

  // 狭い画面では一覧が本文の上に重なるので、レッスンを選んだら閉じる
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await open('#menu');
  const picked = await ev(`(async () => {
    document.getElementById('sidebarToggle').click();
    await window.__t.sleep(150);
    const before = document.body.classList.contains('sidebar-hidden');
    const row = document.querySelector('#sidebarTree .lessons:not([hidden]) .lesson');
    row.click();
    await window.__t.sleep(600);
    return { before: before, after: document.body.classList.contains('sidebar-hidden'), hash: location.hash };
  })()`);
  await send('Emulation.clearDeviceMetricsOverride');
  check(!picked.before && picked.after && picked.hash !== '#menu',
    'スマートフォンの幅では、一覧からレッスンを選ぶと一覧が閉じる', picked);
  await open('#menu');
  await ev(`document.getElementById('sidebarToggle').click()`);
  await open('#cafe');
  const inCafe = await ev(`(() => {
    const shown = id => getComputedStyle(document.getElementById(id)).display !== 'none';
    return { sidebar: shown('sidebar'), toggle: shown('sidebarToggle'),
             left: document.getElementById('content').getBoundingClientRect().left };
  })()`);
  check(!inCafe.sidebar && !inCafe.toggle && inCafe.left === 0,
    '一覧を開いたままカフェへ移っても、店が画面いっぱいに出る', inCafe);

  // ── 「2 / 9問」のような、残りの長さが見える数を出さない（利用者の指摘） ──────────
  const totals = {};
  for (const hash of ['#menu', `#${LESSON}`]) {
    await open(hash);
    totals[hash] = await ev(`(() => {
      const main = document.querySelector('.home-page');
      const text = document.querySelector('.topbar').innerText + ' ' + (main ? main.innerText : '');
      return { shown: text.length > 0, found: text.match(/\\d+\\s*\\/\\s*\\d+|\\d+問中/g) || [] };
    })()`);
  }
  check(Object.values(totals).every(t => t.shown && t.found.length === 0),
    'ホームとヘッダに、残りの長さが見える数（n / m・m問中）を出さない', totals);

  // ── 段を移っても見ていた位置が残ることと、課題とコードの枠の下端 ────────────
  //
  // 問題を解いている途中で解説へ戻ったとき、先頭からだと読んでいた所を探し直すことになる。
  // 枠は、右だけがページごと伸びると左右の下端がずれて見える（どちらも利用者の指摘）。
  await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 620, deviceScaleFactor: 1, mobile: false });
  await open(`#${LESSON}`);
  const steps = await ev(`(async () => {
    const wait = () => window.__t.sleep(150);
    const main = document.getElementById('content');
    const go = key => document.querySelector('#lessonSteps [data-step="' + key + '"]').click();
    const task = document.querySelector('.task-block').id;
    const got = { task: task, room: main.scrollHeight - main.clientHeight };
    main.scrollTop = 260; await wait();
    go(task); await wait();
    got.first = main.scrollTop;
    const block = document.getElementById(task);
    const work = block.querySelector('.task-work');
    // 長い結果が出たときの高さで比べる
    block.querySelector('.result').innerHTML = '<div class="card card-result"><div style="height:900px">結果</div></div>';
    await wait();
    const box = el => el.getBoundingClientRect();
    got.bottoms = [box(block.querySelector('.task-read')).bottom, box(work).bottom].map(Math.round);
    got.window = innerHeight;
    got.workScrolls = work.scrollHeight - work.clientHeight;
    work.scrollTop = 120; await wait();
    go('read'); await wait();
    got.back = main.scrollTop;
    go(task); await wait();
    got.work = work.scrollTop;
    history.back(); await wait();
    got.browserBack = main.scrollTop;
    go('read'); await wait();
    got.again = main.scrollTop;
    return got;
  })()`);
  await send('Emulation.clearDeviceMetricsOverride');
  check(steps.room > 260 && steps.first === 0 && steps.back === 260 && steps.browserBack === 260 && steps.work === 120,
    '解説から問題へ移って戻ると、読んでいた位置から続けられる（初めて開く段は先頭から）', steps);
  check(steps.again === 0, 'いま居る段をもう一度押すと先頭へ戻る', steps.again);
  check(steps.bottoms[0] === steps.bottoms[1] && steps.bottoms[1] <= steps.window && steps.workScrolls > 300,
    '結果が長くても、課題とコードの枠は下端がそろって窓に収まる', steps);

  // ── 貼り付いた編見出しの上に隙間ができていないか ────────────────────
  //
  // 貼り付く位置は**容器のパディングの内側**なので、`.side-tree` に padding-top を
  // 足すとその分だけ見出しの上にスクロール領域が残り、章やレッスンが覗く。
  // 編の切り替わりでも同じことが起きる（見出しが margin を持つと早く出ていく）。
  // どちらも数pxの隙間なので、実際にその点に何が描かれているかを見るしかない。
  await open(`#${LESSON}`);
  const sticky = await ev(`(async () => {
    if (document.body.classList.contains('sidebar-hidden')) {
      document.getElementById('sidebarToggle').click();
    }
    const tree = document.getElementById('sidebarTree');
    const partTop = () => {
      const box = tree.getBoundingClientRect();
      return [...tree.querySelectorAll('.side-part-head')]
        .map(h => h.getBoundingClientRect())
        .filter(b => b.top >= box.top - 1 && b.top < box.top + 40)
        .map(b => Math.round(b.top - box.top))[0];
    };
    // 上端の数点に何が描かれているか。見出し以外が出たらそこが隙間
    const atTop = () => {
      const box = tree.getBoundingClientRect();
      return [1, 5, 10].map(y => {
        const el = document.elementFromPoint(box.left + 40, box.top + y);
        if (!el) { return 'なし'; }
        return el.closest('.side-part-head') ? 'head' : (el.className || el.tagName);
      });
    };
    const look = async top => {
      tree.scrollTop = top;
      await window.__t.sleep(150);
      return { top: top, pinned: partTop(), atTop: atTop() };
    };
    // 2つめの編の見出しの位置（編の切り替わりを跨いで見るため）
    tree.scrollTop = 0;
    await window.__t.sleep(150);
    const box = tree.getBoundingClientRect();
    const heads = [...tree.querySelectorAll('.side-part-head')];
    const secondPart = heads.length > 1
      ? Math.round(heads[1].getBoundingClientRect().top - box.top + tree.scrollTop) : null;
    const spots = [await look(400)];
    if (secondPart) {
      for (const d of [-40, -10, 0]) { spots.push(await look(secondPart + d)); }
    }
    return { paddingTop: getComputedStyle(tree).paddingTop, parts: heads.length, spots: spots };
  })()`);
  check(sticky.parts > 1 && sticky.spots.length === 4,
    '編が複数あり、切り替わりを跨いで測れた', { parts: sticky.parts, spots: sticky.spots.length });
  // 落ち着いた位置（編の途中）では、見出しが上端そのものに貼り付いている。
  // 切り替わりの最中は、出ていく見出しと入ってくる見出しが動いている途中なので
  // 「0pxにある」ことは成り立たない ― そこで見るのは下の「覗かない」だけである。
  check(sticky.spots[0].pinned === 0 && sticky.paddingTop === '0px',
    '編の途中では見出しが一覧の上端（0px）に貼り付く', sticky.spots[0]);
  check(sticky.spots.every(s => s.atTop.every(what => what === 'head')),
    '貼り付いた見出しの上に章やレッスンが覗かない（編の切り替わりでも）', sticky);

  // ── 「試しに実行」の入力欄（入力を読む問題だけに出る）──────────────
  // ここは最後に見る。別のレッスンを開くので、先にやると「続ける」の行き先や
  // カフェから戻る位置の検査が、この移動のせいで変わってしまう。
  await open(`#${STDIN_LESSON}`);
  const stdinBox = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let task = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${STDIN_LESSON}') {
        task = (l.tasks || []).find(t => t.id === '${STDIN_TASK}') || null;
      }
    }));
    const caseStdin = task && (task.visibleCases || []).map(c => c.stdin).filter(Boolean)[0];
    const box = document.getElementById('tryStdin-${STDIN_TASK}');
    return {
      caseStdin: caseStdin || '',
      value: box ? box.value : null,
      hasClass: !!document.querySelector('#task-${STDIN_TASK} .card-code.has-try-input'),
      label: ((document.querySelector('#task-${STDIN_TASK} .try-input-label') || {}).textContent || '').trim()
    };
  })()`);
  check(!!stdinBox.caseStdin,
    `${STDIN_LESSON}#${STDIN_TASK} は入力を読む問題（この検査の前提）`, stdinBox.caseStdin);
  check(stdinBox.value === stdinBox.caseStdin && stdinBox.hasClass,
    '入力を読む問題では、見えているケースの入力が入った欄が出る', stdinBox);
  check(/試しに実行/.test(stdinBox.label) && /提出/.test(stdinBox.label),
    '入力欄が「どちらで使う入力か」を書いている', stdinBox.label);

  // 書き換えた入力がそのまま渡る（採点はしない）
  const echoed = await ev(`(async () => {
    const box = document.getElementById('tryStdin-${STDIN_TASK}');
    box.value = '99';
    const ta = document.querySelector('#task-${STDIN_TASK} .editor-input');
    ta.value = 'import java.util.Scanner;\\npublic class Main {\\n'
      + '  public static void main(String[] args) {\\n'
      + '    Scanner sc = new Scanner(System.in);\\n'
      + '    System.out.println("read:" + sc.nextInt());\\n  }\\n}';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const host = document.getElementById('result-${STDIN_TASK}');
    host.innerHTML = '';
    document.getElementById('tryBtn-${STDIN_TASK}').click();
    const card = await window.__t.until(() => {
      const c = host.querySelector('.card-result');
      return c && !c.querySelector('.spinner') ? c : null;
    });
    return card ? ((card.querySelector('.out-pre') || {}).textContent || '').trim() : null;
  })()`);
  check(echoed === 'read:99', '書き換えた入力がそのまま標準入力へ渡る', echoed);

  // ショートカット。⇧を足したときだけ採点なしで走る（素の⌘/Ctrl+Enterは提出のまま）
  const keys = await ev(`(async () => {
    const ta = document.querySelector('#task-${STDIN_TASK} .editor-input');
    const host = document.getElementById('result-${STDIN_TASK}');
    const press = shift => ta.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Enter', metaKey: true, shiftKey: shift, bubbles: true, cancelable: true }));
    host.innerHTML = '';
    press(true);
    const tryCard = await window.__t.until(() => {
      const c = host.querySelector('.card-result');
      return c && !c.querySelector('.spinner') ? c : null;
    });
    const shifted = !!tryCard && tryCard.classList.contains('card-try');
    const before = window.__jqSubmits.length;
    press(false);
    const submitted = await window.__t.until(() => window.__jqSubmits.length > before);
    return { shifted: shifted, submitted: !!submitted };
  })()`);
  check(keys.shifted, '⇧ + ⌘/Ctrl + Enter で採点なしに走る', keys);
  check(keys.submitted, '素の ⌘/Ctrl + Enter は提出のまま', keys);

  // ── 報酬の通知の表示/非表示（設定パネルの「報酬の通知」）──────────────
  // 既定で通知が出ることは上の「正解」の節で見ている。ここでは「表示しない」へ切り替えると
  // **通知だけ** が消えて、コインと獲得の履歴は残ることを見る。設定が効いていなければ
  // 上と同じように通知が出るので、この節は必ず落ちる（空振りしない検査になっている）。
  await open(`#${LESSON}`);
  const prefTask = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    let task = null;
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (l.id === '${LESSON}') { task = (l.tasks || []).find(t => t.id === '${PREF_TASK}') || null; }
    }));
    if (!task) { return { missing: true }; }
    const expected = (task.visibleCases || []).map(c => c.expected).filter(Boolean)[0] || '';
    return { cleared: !!task.cleared, expected: expected };
  })()`);
  check(!prefTask.missing && !prefTask.cleared && prefTask.expected.length > 0
    && !/["\\]/.test(prefTask.expected),
    `${LESSON}#${PREF_TASK} は未クリアで、出力が決まっている（この検査の前提）`, prefTask);
  // 期待する出力から、そのまま出すだけのコードを組む（教材の文面が変わっても追随する）
  const prefCode = 'public class Main {\n  public static void main(String[] args) {\n'
    + prefTask.expected.split('\n').map(line => `    System.out.println("${line}");\n`).join('')
    + '  }\n}';

  const toastPref = await ev(`(async () => {
    document.getElementById('settingsBtn').click();
    const pop = await window.__t.until(() => {
      const p = document.getElementById('settingsPop');
      return p && !p.hidden ? p : null;
    }, 20);
    if (!pop) { return { opened: false }; }
    const sw = pop.querySelector('[data-toggle="toast"]');
    if (!sw) { return { opened: true, found: false }; }
    const before = sw.getAttribute('aria-checked');
    sw.click();
    return {
      opened: true,
      found: true,
      role: sw.getAttribute('role'),
      before: before,
      after: sw.getAttribute('aria-checked'),
      stillOpen: !document.getElementById('settingsPop').hidden,
      saved: localStorage.getItem('jq-reward-toast')
    };
  })()`);
  check(toastPref.opened && toastPref.found && toastPref.role === 'switch',
    '設定に「報酬の通知」のスイッチがある', toastPref);
  check(toastPref.before === 'true', '既定は表示する（スイッチが入っている）', toastPref.before);
  check(toastPref.after === 'false' && toastPref.saved === '0',
    '押すと切れて、保存される', toastPref);
  check(toastPref.stillOpen, '押してもパネルは閉じない（テーマと同じ）', toastPref.stillOpen);

  // テーマと文字サイズは、押すと開く一覧から選ぶ。選んだらその場で効き、保存され、閉じない
  const picks = await ev(`(() => {
    const root = document.documentElement;
    const pick = (id, value) => {
      const el = document.getElementById(id);
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const theme = document.getElementById('themeSelect');
    const size = document.getElementById('codeSizeSelect');
    if (!theme || !size) { return { found: false }; }
    const before = { theme: theme.value, size: size.value };
    const choices = Array.from(theme.options).map(o => o.value);
    const shown = choices.map(value => { pick('themeSelect', value); return root.dataset.theme; });
    pick('codeSizeSelect', 'large');
    const result = {
      found: true,
      choices: choices,
      shown: shown,
      saved: localStorage.getItem('jq-theme'),
      codeSize: root.dataset.codeSize,
      stillOpen: !document.getElementById('settingsPop').hidden
    };
    pick('themeSelect', before.theme);         // 後の検査に持ち越さない
    pick('codeSizeSelect', before.size);
    return result;
  })()`);
  check(picks.found && picks.choices.join() === 'system,light,dark,contrast',
    'テーマの一覧に4つの選択肢がある', picks);
  check(picks.found && picks.shown.slice(1).join() === 'light,dark,contrast' && picks.saved === 'contrast',
    'テーマは選ぶとその場で効いて、保存される', picks);
  check(picks.codeSize === 'large', 'コードの文字サイズも一覧から選べる', picks);
  check(picks.stillOpen, 'テーマを選んでもパネルは閉じない（見比べられる）', picks);

  const quiet = await ev(`(async () => {
    document.body.click();                     // 設定を閉じる
    const ta = document.querySelector('#task-${PREF_TASK} .editor-input');
    if (!ta) { return { editor: false }; }
    ta.value = ${JSON.stringify(prefCode)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const logBefore = JSON.parse(localStorage.getItem('jq-coin-log') || '[]').length;
    const host = document.getElementById('result-${PREF_TASK}');
    host.innerHTML = '';
    const sent = window.__jqSubmits.length;
    document.getElementById('submitBtn-${PREF_TASK}').click();
    const card = await window.__t.until(() => {
      const c = host.querySelector('.card-result');
      return c && !c.querySelector('.spinner') ? c : null;
    });
    await window.__t.until(() => window.__jqSubmits.length > sent);
    const res = window.__jqSubmits[window.__jqSubmits.length - 1] || {};
    await window.__t.sleep(500);               // 出るなら、この間に出ている
    const el = document.getElementById('toast');
    return {
      editor: true,
      verdict: card && card.classList.contains('ok') ? 'ok' : 'ng',
      awarded: !!(res.cafeAward && res.cafeAward.cash > 0),
      newStar: res.newStar === true,
      reward: ((host.querySelector('.pass-reward') || {}).textContent || '').trim(),
      shown: el.classList.contains('show'),
      text: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60),
      logBefore: logBefore,
      logAfter: JSON.parse(localStorage.getItem('jq-coin-log') || '[]').length
    };
  })()`);
  check(quiet.verdict === 'ok' && quiet.awarded && quiet.newStar,
    '「表示しない」でもクリアと報酬そのものは起きる（この検査の前提）', quiet);
  check(quiet.reward.indexOf('コイン') >= 0 && !quiet.shown,
    '「表示しない」でも、採点結果の1枚には報酬が出る', quiet);
  check(quiet.logAfter === quiet.logBefore + 1,
    '通知を出さなくても獲得の履歴には残る（あとから読み返せる）', quiet);

  // 読み直しても選んだ設定が残り、「表示する」へ戻せる
  await open(`#${LESSON}`);
  const back = await ev(`(async () => {
    document.getElementById('settingsBtn').click();
    const pop = await window.__t.until(() => {
      const p = document.getElementById('settingsPop');
      return p && !p.hidden ? p : null;
    }, 20);
    if (!pop) { return { opened: false }; }
    const sw = pop.querySelector('[data-toggle="toast"]');
    const kept = sw.getAttribute('aria-checked');
    sw.click();
    const on = sw.getAttribute('aria-checked');
    document.body.click();
    return { opened: true, kept: kept, on: on, saved: localStorage.getItem('jq-reward-toast') };
  })()`);
  check(back.kept === 'false', '読み直しても切ったままになっている', back);
  check(back.on === 'true' && back.saved === '1', 'もう一度押すと表示する側へ戻せる', back);

  // ── 1つ前の項目へ戻る（2026-08-22・利用者の要望）───────────────────────────
  //
  // ここまでで ${LESSON}#${TASK} と ${LESSON}#${PREF_TASK} の2問がクリア済みなので、
  // **1セット＝2問**になる（クリア済みの問題は期限前でも補充に入る → buildReviewQueue）。
  // 2問ないと「戻る」を押せないので、この節はここに置いてある。
  //
  // 見るのは、1問目では戻るボタンを出さないこと、2問目には出ること、置き場所が
  // 「次の問題へ」と同じ場所であること、押すと1問目に戻って何問目かの表示も戻ること、
  // 戻った位置が控えにも残ること。さらに1問目を正解してから進み、戻ったときには
  // 正解時のコード・採点結果・「次へ」の強さがそろって戻ることを見る。
  // （途中で抜けても「続きから」戻る先が今いる問題になる → jq-review-run）。
  await open('#review');
  const stepBack = await ev(`(async () => {
    const bar = () => ((document.querySelector('.review-progress') || {}).textContent || '').trim();
    const backBtn = () => document.getElementById('reviewBackBtn');
    const saved = () => (JSON.parse(localStorage.getItem('jq-review-run') || 'null') || {}).set || {};
    const codes = ${JSON.stringify({ [TASK]: solution.code || '', [PREF_TASK]: prefCode })};
    document.getElementById('reviewStartBtn').click();
    await window.__t.until(() => location.hash.indexOf('#review/') === 0, 40);
    await window.__t.sleep(700);
    const firstTask = location.hash.split('/').pop();
    const editor = document.querySelector('.review-view .editor-input');
    const submittedCode = codes[firstTask] || '';
    if (editor) {
      editor.value = submittedCode;
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const resultHost = document.querySelector('.review-view .result');
    document.querySelector('.review-view [id^="submitBtn-"]').click();
    const passed = await window.__t.until(() => {
      const card = resultHost && resultHost.querySelector('.card-result.ok');
      return card && !card.querySelector('.spinner') ? card : null;
    });
    await window.__t.sleep(150);
    const first = { bar: bar(), back: !!backBtn(), hash: location.hash, position: saved().position,
                    task: firstTask, submittedCode: submittedCode, passed: !!passed,
                    savedAnswer: !!((saved().answers || {})['${LESSON}#' + firstTask]) };
    document.getElementById('reviewNextBtn').click();
    await window.__t.until(() => location.hash !== first.hash, 40);
    await window.__t.sleep(700);
    const second = { bar: bar(), back: !!backBtn(), hash: location.hash, position: saved().position,
                     inNav: !!(backBtn() && document.getElementById('reviewNav').contains(backBtn())) };
    if (!backBtn()) { return { first: first, second: second }; }
    backBtn().click();
    await window.__t.until(() => location.hash === first.hash, 40);
    await window.__t.sleep(700);
    const third = { bar: bar(), back: !!backBtn(), hash: location.hash, position: saved().position,
                    forward: ((document.getElementById('reviewNextBtn') || {}).textContent || '').trim(),
                    code: ((document.querySelector('.review-view .editor-input') || {}).value || ''),
                    result: !!document.querySelector('.review-view .card-result.ok'),
                    strong: document.getElementById('reviewNextBtn').classList.contains('primary-btn') };
    return { first: first, second: second, third: third };
  })()`);
  check(stepBack.first.bar === '1 / 2項目' && stepBack.second.bar === '2 / 2項目',
    '2問のセットが組まれた（この検査の前提）', stepBack);
  check(!stepBack.first.back, '1項目目には「前の項目へ」を出さない', stepBack.first);
  check(stepBack.second.back, '2項目目には「前の項目へ」が出る', stepBack.second);
  // 「次へ」と同じ場所に置く（2026-08-24・利用者の要望）。id で引く検査だけだと、
  // どこへ移しても通ってしまうので、入っている所まで見る
  check(stepBack.second.inNav,
    '「前の項目へ」は「次へ」と同じ場所にある', stepBack.second);
  check(!!stepBack.third && stepBack.third.hash === stepBack.first.hash
      && stepBack.third.bar === '1 / 2項目' && !stepBack.third.back,
    '押すと1つ前の項目へ戻り、何項目目かの表示も戻る', stepBack.third);
  check(!!stepBack.third && stepBack.third.position === 0 && stepBack.second.position === 1,
    '戻った位置は控えにも残る（抜けても戻る先が今の問題になる）', stepBack);
  check(!!stepBack.third && stepBack.third.forward.indexOf('次の問題へ') >= 0,
    '戻ったあとも前へ進める（行き止まりにならない）', stepBack.third);
  check(stepBack.first.passed && stepBack.first.savedAnswer,
    '1問目の正解時に、このセットの控えへ回答を保存する', stepBack.first);
  check(!!stepBack.third && stepBack.third.code === stepBack.first.submittedCode,
    '前の問題へ戻ると、正解時に提出したコードが残っている', stepBack.third);
  check(!!stepBack.third && stepBack.third.result && stepBack.third.strong,
    '前の問題へ戻ると、正解の採点結果と表示が残っている', stepBack.third);

  // セットの控えは再読み込みにも耐える。画面の変数だけに回答を置く実装では、ここで消える。
  await open('#review');
  const restoredReviewAnswer = await ev(`(async () => {
    const resume = document.getElementById('reviewResumeBtn');
    if (!resume) { return { resumed: false }; }
    resume.click();
    await window.__t.until(() => location.hash.indexOf('#review/') === 0, 40);
    await window.__t.sleep(700);
    return {
      resumed: true,
      hash: location.hash,
      code: ((document.querySelector('.review-view .editor-input') || {}).value || ''),
      result: !!document.querySelector('.review-view .card-result.ok'),
      strong: (document.getElementById('reviewNextBtn') || document.body).classList.contains('primary-btn')
    };
  })()`);
  check(restoredReviewAnswer.resumed && restoredReviewAnswer.hash === stepBack.first.hash
      && restoredReviewAnswer.code === stepBack.first.submittedCode
      && restoredReviewAnswer.result && restoredReviewAnswer.strong,
    'セットの途中で再読み込みしても、正解時のコードと表示が残っている', restoredReviewAnswer);

  // ── 目次（右の柱）──────────────────────────────────────────────
  //
  // 押した段の先頭へ #content が動くこと、読んでいる段に印が移ることを見る。
  // 出す条件は「読む列（860px）を狭めない広さがあるか」なので、窓を広げてから確かめる。
  // **レッスン画面へ戻してから見る** ―― 直前の節は復習（1問だけ）で、そこでは目次を出さない。
  await open(`#${LESSON}`);
  const toc = await ev(`(async () => {
    const before = { width: window.innerWidth, hidden: document.getElementById('toc').hidden };
    const host = document.getElementById('toc');
    if (host.hidden) { return { skipped: true, before: before }; }
    // 読む列の左右の空き。サイドバーを閉じた広い窓では、目次があっても中央に来る
    const sideWasHidden = document.body.classList.contains('sidebar-hidden');
    document.body.classList.add('sidebar-hidden');
    const area = document.getElementById('content');
    const sheet = document.querySelector('.step-read').getBoundingClientRect();
    const gaps = {
      left: Math.round(sheet.left - area.getBoundingClientRect().left),
      right: Math.round(area.getBoundingClientRect().left + area.clientWidth - sheet.right),
      width: Math.round(sheet.width)
    };
    document.body.classList.toggle('sidebar-hidden', sideWasHidden);
    const links = [].slice.call(host.querySelectorAll('.toc-link'));
    const labels = links.map(b => b.textContent.trim().replace(/\s+/g, ' '));
    const main = document.getElementById('content');
    main.scrollTop = 0;
    await window.__t.sleep(200);
    const first = (host.querySelector('.toc-link[aria-current="true"]') || {}).textContent || '';
    // 2つめの見出しを押すと、その見出しが窓の上へ来る
    const taskLink = links[1];
    if (!taskLink) { return { labels: labels, error: '2つめの見出しが無い' }; }
    taskLink.click();
    await window.__t.until(() => main.scrollTop > 40 ? true : null);
    await window.__t.sleep(400);
    const id = taskLink.dataset.target;
    const head = document.getElementById(id);
    const offset = Math.round(head.getBoundingClientRect().top - main.getBoundingClientRect().top);
    const current = ((host.querySelector('.toc-link[aria-current="true"]') || {}).textContent || '')
      .trim().replace(/\s+/g, ' ');
    const jumped = main.scrollTop > 40;   // 段を移ると先頭へ戻るので、その前に読む
    window.__t.step('task-${TASK}');
    const inTask = !host.hidden;
    return {
      gaps: gaps, inTask: inTask, wanted: taskLink.textContent.trim().replace(/\s+/g, ' '),
      labels: labels,
      first: first.trim().replace(/\s+/g, ' '),
      jumped: jumped,
      offset: offset,
      current: current
    };
  })()`);
  if (toc.skipped) {
    check(false, '目次が出ている（窓が狭いと出ない設計だが、この検査では出したい）', toc);
  } else {
    // 問題への移動はヘッダの「レッスンの流れ」が受け持つ。同じ行き先を2か所に置かない
    check(!toc.error && toc.labels.length >= 2 && !toc.labels.some(l => /問題\d/.test(l)),
      '目次に解説の見出しが並ぶ', toc.labels);
    check(!!toc.gaps && Math.abs(toc.gaps.left - toc.gaps.right) <= 2 && toc.gaps.width === 860,
      '目次が出ていても、解説は中央に置かれる', toc.gaps);
    check(toc.jumped && Math.abs(toc.offset) <= 24,
      '目次を押すとその段の先頭へスクロールする', { offset: toc.offset, jumped: toc.jumped });
    check(toc.current === toc.wanted && toc.current !== toc.first, '読んでいる段へ印が移る',
      { first: toc.first, current: toc.current });
    check(toc.inTask === false, '問題の段では目次を出さない（課題とコードに幅を使う）', toc.inTask);
  }

  // ── ふりがな（読みにくい語へ、最初に出る1か所だけ付ける）──────────────────
  //
  // どのレッスンに付くかは check-furigana.sh が教材と突き合わせる。ここで見るのは描き方で、
  // 目次へ読みが混ざらないこと（3-1 は見出しに付く）と、クイズに付いたものが
  // 答えて描き直したあとも残ること（7-4 の「参照渡し」はクイズにしか出ない）。
  await open('#3-1');
  const furigana = await ev(`(() => ({
    words: [].map.call(document.querySelectorAll('.card-explain .md-h2 ruby'), r => r.textContent),
    count: document.querySelectorAll('ruby[data-word="演算子"]').length,
    toc: [].map.call(document.querySelectorAll('.toc-link'), b => b.textContent)
  }))()`);
  check(furigana.words.join() === '演算子えんざんし' && furigana.count === 1,
    '読みにくい語の最初の1か所にだけ、ふりがなが付く', furigana);
  check(furigana.toc.some(t => t.includes('演算子')) && !furigana.toc.some(t => t.includes('えんざんし')),
    '目次にはふりがなを混ぜない', furigana.toc);
  await open('#7-4');
  const quizFurigana = await ev(`(async () => {
    const count = () => document.querySelectorAll('#quiz ruby[data-word="参照渡し"]').length;
    const before = count();
    window.__t.step('quiz');
    document.querySelector('#quiz .quiz-choice').click();
    const answered = await window.__t.until(() => document.querySelector('#quiz .quiz-feedback'));
    return { before: before, answered: !!answered, after: count(),
      all: document.querySelectorAll('ruby').length };
  })()`);
  check(quizFurigana.before === 1 && quizFurigana.answered && quizFurigana.after === 1,
    'クイズに付いたふりがなは、答えたあとも1か所のまま残る', quizFurigana);

  // 当たり外れは、色だけでなく ✓ / ✕ の印でも分かること。以前は正解も不正解も茶色の塗りで、
  // 当たったのか選んだだけなのかがぱっと見で分からなかった（2026-12・利用者の指摘）。
  // 全部の選択肢を順に選び、最後に元の答え（先頭）へ戻す
  const quizMarks = await ev(`(async () => {
    const item = () => document.querySelector('#quiz .quiz-item');
    const seen = [];
    const total = item().querySelectorAll('.quiz-choice').length;
    for (let n = total - 1; n >= 0; n--) {
      item().querySelectorAll('.quiz-choice')[n].click();
      await window.__t.until(() => item().querySelectorAll('.quiz-choice')[n].matches('.is-picked-ok, .is-picked-ng'), 40);
      const look = c => {
        const icon = c.querySelector('.quiz-icon');
        return { icon: !!icon, color: getComputedStyle(c).borderTopColor, tag: !!c.querySelector('.quiz-answer-tag') };
      };
      const rows = [].slice.call(item().querySelectorAll('.quiz-choice'));
      const right = rows.find(c => c.matches('.is-picked-ok, .is-answer'));
      seen.push({
        correct: rows[n].matches('.is-picked-ok'), picked: look(rows[n]), answer: look(right),
        icons: item().querySelectorAll('.quiz-choice .quiz-icon').length,
        verdict: item().querySelector('.quiz-verdict').textContent
      });
    }
    return seen;
  })()`);
  const hits = quizMarks.filter(m => m.correct);
  const misses = quizMarks.filter(m => !m.correct);
  check(hits.length === 1 && hits[0].icons === 1 && hits[0].picked.icon && hits[0].verdict === '正解！',
    'クイズに正解すると、選んだ選択肢だけに印が付く', hits);
  check(misses.length > 0 && misses.every(m => m.icons === 2 && m.picked.icon && m.answer.icon && m.answer.tag
      && m.picked.color !== m.answer.color && m.verdict.indexOf('不正解') === 0),
    'クイズを間違えると、選んだ答えと正解の両方に、色の違う印が付く', misses);

  // 既定では出さず、設定で出せること。描き直さずに切り替えるので、開いたままの画面にその場で効き、読み直しても残る
  await open('#3-1');
  const FURIGANA_LOOK = `(() => {
    const ruby = document.querySelector('.card-explain .md-h2 ruby');
    return { reading: ruby.querySelector('rt').getClientRects().length > 0, word: ruby.getClientRects().length > 0 };
  })()`;
  const pressFurigana = `(() => {
    const pop = document.getElementById('settingsPop');
    if (pop.hidden) { document.getElementById('settingsBtn').click(); }
    pop.querySelector('[data-toggle="furigana"]').click();
    return { checked: pop.querySelector('[data-toggle="furigana"]').getAttribute('aria-checked'), open: !pop.hidden };
  })()`;
  const furiganaBefore = await ev(FURIGANA_LOOK);
  check(!furiganaBefore.reading && furiganaBefore.word, '既定では、ふりがなを出さない', furiganaBefore);
  const furiganaOn = Object.assign(await ev(pressFurigana), await ev(FURIGANA_LOOK));
  check(furiganaOn.checked === 'true' && furiganaOn.open && furiganaOn.reading,
    '設定でふりがなを入れると、その場で出る', furiganaOn);
  await open('#3-1');
  const furiganaKept = await ev(FURIGANA_LOOK);
  const furiganaOff = Object.assign(await ev(pressFurigana), await ev(FURIGANA_LOOK));
  check(furiganaKept.reading && furiganaOff.checked === 'false' && !furiganaOff.reading && furiganaOff.word,
    '読み直しても入れたままで、切ると読みだけが消える', { furiganaKept, furiganaOff });

  // ── クイズで章が終わったときも、お祝いのカードと「次の章へ進む」が出る ────────
  //
  // 章クリアは**問題で終わる場合とクイズで終わる場合**があり、以前は後者だけ1行の短い通知で、
  // 「次の章へ進む」も無く5秒で消えていた（2026-08-27に利用者から「演出が出ない」と指摘）。
  // 報酬は問題側で払い終えているので**金額の段は出さない**のが正しい ―― そこも一緒に見る。
  if (CLEAR_PORT) {
    // 未回答が1問だけ残っているレッスンを state から探して開く（残る位置は教材で変わる）
    await open('#menu', CLEAR_PORT);
    // 問題は解き終えて、クイズだけ残った章とレッスン。「クイズ」の札は、問題の無いレッスンにだけ出す
    const quizLeft = await ev(`(async () => {
      const card = await window.__t.until(() => document.querySelector('#chGrid .chapter-list-item[data-chapter="ch01"]'), 40);
      if (!card) { return null; }
      card.click();
      return { chapter: (card.querySelector('.chapter-list-count') || {}).textContent,
               lessons: [...document.querySelectorAll('.chapter-lesson-mark .lesson-slot')].map(s => s.textContent) };
    })()`);
    check(quizLeft && quizLeft.chapter === '学習中' && quizLeft.lessons.join() === '学習中',
      'クイズだけ残った章とレッスンには、「クイズ」ではなく「学習中」と出る', quizLeft);
    const pending = await ev(`(async () => {
      const state = await (await fetch('/api/state')).json();
      for (const chapter of state.chapters) {
        if (chapter.id !== 'ch01') { continue; }
        for (const lesson of chapter.lessons) {
          const results = lesson.quizResults || [];
          const index = results.findIndex(r => !r);
          if (index >= 0) { return { lessonId: lesson.id, index: index, pendingCount: results.filter(r => !r).length }; }
        }
      }
      return null;
    })()`);
    check(!!pending && pending.pendingCount === 1,
      '第1章に未回答の確認クイズが1問だけ残っている（この検査の前提）', pending);
    await open('#' + (pending ? pending.lessonId : '1-3'), CLEAR_PORT);
    const pendingIndex = pending ? pending.index : 0;
    const cleared = await ev(`(async () => {
      let confetti = 0;
      const host = document.getElementById('confetti');
      new MutationObserver(() => {
        confetti = Math.max(confetti, host.querySelectorAll('i').length);
      }).observe(host, { childList: true });
      const items = [].slice.call(document.querySelectorAll('.quiz-item'));
      const target = items[${pendingIndex}];
      if (!target) { return { error: 'クイズが描かれていない' }; }
      window.__t.step('quiz');
      target.querySelectorAll('.quiz-choice')[0].click();
      const toast = document.getElementById('toast');
      await window.__t.until(() => toast.classList.contains('show') ? true : null);
      await window.__t.sleep(600);
      return {
        type: toast.className,
        chapter: ((toast.querySelector('.toast-title') || {}).textContent || '').trim(),
        next: !!toast.querySelector('[data-role="next"]'),
        earned: !!toast.querySelector('.toast-earned'),
        balance: !!toast.querySelector('.toast-balance'),
        confetti: confetti
      };
    })()`);
    check(!cleared.error && /toast-clear/.test(cleared.type || ''),
      'クイズで章が終わった回も、お祝いのカードで知らせる', cleared);
    check(/^第\d+章クリア/.test(cleared.chapter),
      'カードの見出しが「第N章クリア」になっている', cleared.chapter);
    check(cleared.next === true, '「次の章へ進む」の導線がある', cleared.next);
    check(cleared.earned === false && cleared.balance === false,
      '金額の段は出さない（報酬は問題側で払い終えている）', cleared);
    check(cleared.confetti > 0, '紙吹雪も降る', cleared.confetti);

    // ── 右上の「+○○コイン」が残るのは確認クイズ。設定で切れるのもこちら ─────────
    const ch02 = JSON.parse(fs.readFileSync(
      path.join(__dirname, '..', 'content', 'ch02-variables.json'), 'utf8'));
    const tip = async (lesson, on) => {
      await open('#' + lesson.id, CLEAR_PORT);
      await ev(`localStorage.setItem('jq-reward-toast', '${on ? 1 : 0}')`);
      await open('#' + lesson.id, CLEAR_PORT);     // 設定は起動時に読む
      return ev(`(async () => {
        const log = () => JSON.parse(localStorage.getItem('jq-coin-log') || '[]').length;
        const before = log();
        window.__t.step('quiz');
        document.querySelector('.quiz-item').querySelectorAll('.quiz-choice')[${lesson.quiz[0].answer}].click();
        await window.__t.until(() => document.querySelector('.quiz-feedback'), 40);
        await window.__t.sleep(400);
        return { earned: !!document.querySelector('#toast.show .toast-earned'), added: log() - before };
      })()`);
    };
    const tipOff = await tip(ch02.lessons[0], false);
    check(!tipOff.earned && tipOff.added === 1,
      '「表示しない」のときは確認クイズのコインの通知が出ず、履歴には残る', tipOff);
    const tipOn = await tip(ch02.lessons[1], true);
    check(tipOn.earned && tipOn.added === 1, '「表示する」なら確認クイズのコインの通知が出る', tipOn);

    // ── 問題で章が終わった回は、金額は採点結果、「次の章へ進む」は右上に分ける ─────
    const lastLesson = ch02.lessons[ch02.lessons.length - 1];
    const lastTask = lastLesson.extraTasks.length + 1;
    await open('#' + lastLesson.id, CLEAR_PORT);
    const byTask = await ev(`(async () => {
      window.__t.step('task-${lastTask}');
      // クイズの無いレッスンの最後の問題でも、ほかの問題と同じく1画面に収まる
      const page = document.getElementById('content');
      const extra = page.scrollHeight - page.clientHeight;
      const card = document.getElementById('lessonNext').checkVisibility();
      const ta = document.querySelector('#task-${lastTask} .editor-input');
      ta.value = ${JSON.stringify(lastLesson.extraTasks[lastTask - 2].solution)};
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('submitBtn-${lastTask}').click();
      await window.__t.until(() => document.querySelector('#result-${lastTask} .pass-reward'));
      const panel = document.querySelector('#result-${lastTask} .pass-panel');
      // 倍率の演出: 途中の額・枠の高さ・押せる「次へ」を、終わるまで見る
      const play = { first: panel.querySelector('.reward-count').textContent, counting: panel.classList.contains('is-counting'),
        heights: [], chips: panel.querySelectorAll('.reward-step').length, started: performance.now() };
      await window.__t.until(() => {
        play.heights.push(panel.offsetHeight);
        return !panel.classList.contains('is-counting');
      });
      play.ms = Math.round(performance.now() - play.started);
      play.sameHeight = new Set(play.heights).size === 1;
      delete play.heights;
      play.last = panel.querySelector('.reward-count').textContent;
      const sent = window.__jqSubmits[window.__jqSubmits.length - 1].cafeAward;
      play.total = sent.cash;
      await window.__t.sleep(500);
      const text = sel => ((document.querySelector(sel) || {}).textContent || '').replace(/\\s+/g, ' ').trim();
      return {
        play, steps: text('#result-${lastTask} .reward-steps'),
        extra, card, after: page.scrollHeight - page.clientHeight,
        nextLesson: text('#result-${lastTask} [data-role="pass-next"]'),
        reward: text('#result-${lastTask} .pass-reward'),
        notes: text('#result-${lastTask} .pass-reward-notes'),
        chapter: text('#toast.show .toast-title'),
        gain: text('#toast.show .toast-chapter-gain'),
        clearText: text('#toast.show'),
        next: !!document.querySelector('#toast.show [data-role="next"]'),
        money: !!document.querySelector('#toast .toast-earned, #toast .toast-balance, #toast .toast-stats')
      };
    })()`);
    check(byTask.extra <= 0 && byTask.after <= 0 && !byTask.card,
      'レッスンの最後の問題も1画面に収まり、下に「次のレッスン」の札を足さない', byTask);
    check(byTask.nextLesson === '次のレッスンへ', '次のレッスンへは、合格の1枚から進める', byTask.nextLesson);
    check(byTask.reward.indexOf('コイン') >= 0 && byTask.steps.indexOf('章制覇ボーナス+') >= 0
        && byTask.notes.indexOf('章制覇ボーナス') < 0,
      '問題で章が終わった回は、章制覇ボーナスまで採点結果の1枚に出る', byTask);
    check(byTask.play.counting && byTask.play.chips === 2 && byTask.steps.indexOf('コンボ×5') >= 0
        && byTask.play.first !== byTask.play.last
        && Number(byTask.play.last.replace(/[+,]/g, '')) === byTask.play.total
        && byTask.play.sameHeight && byTask.play.ms < 3500,
      '倍率が掛かった回は、札を押しながら金額が増え、受け取った額で止まる（枠の高さは変わらない）', byTask);
    check(/^第\d+章クリア/.test(byTask.chapter) && byTask.next && !byTask.money,
      '右上には章クリアと「次の章へ進む」だけを出し、金額は重ねない', byTask);
    check(/これからもらえるコイン\+[\d.]+%/.test(byTask.gain) && /×[\d.]+ → ×[\d.]+/.test(byTask.gain),
      '章クリアのカードに、これから増える割合とブランド倍率の変化が出る', byTask.gain);
    check((byTask.clearText.match(/クリア|終え/g) || []).length === 1,
      '章を終えたことは見出しで1回だけ言う', byTask.clearText);

    const passSol = await ev(`(async () => {
      const btn = document.querySelector('#result-${lastTask} [data-role="pass-solution"]');
      const dupLeft = !!document.querySelector('#solution-${lastTask} [data-role="solution"]');
      if (!btn) { return { present: false, dupLeft }; }
      const label = btn.textContent.trim();
      btn.click();
      const card = await window.__t.until(() =>
        document.querySelector('#solution-${lastTask} .card-solution'));
      return {
        present: true,
        dupLeft,
        label,
        opened: !!card,
        hasExplain: !!(card && card.querySelector('.solution-explain'))
      };
    })()`);
    check(passSol.present && !passSol.dupLeft && passSol.label === '解説を見る' && passSol.opened && passSol.hasExplain,
      '合格カードの「解説を見る」から、左の重複ボタンなしで模範解答と解説を横並びで開ける', passSol);
  }

  // ── 📣の解放条件は誰にも出さない（2026-08-22に所持者へ、2026-08-26に全員へ）──────
  //
  // 「連続 N / 12問」は📣ひらめきメガホンまでの進み具合で、**まだ手に入れていない
  // アイテムの話**なので学習の画面には出さない（利用者から「ネタバレ」と指摘）。
  // 所持している側でも同じ表示になることを、最初から持っている進捗で立てた2台目
  // （check-learn-ui.sh の OWNED_PORT）で見る。
  if (OWNED_PORT) {
    await open('#review', OWNED_PORT);
    const owned = await ev(`(async () => {
      const state = await (await fetch('/api/state')).json();
      // クイズの数は「今回のセット」の内訳に出る（2026-09-02の刷新で、
      // ヒーローの「問題のあとに確認クイズ N問が続きます」の1行はやめた）
      const note = () => ((document.querySelector('.cta-target') || {}).textContent || '')
        .replace(/\s+/g, ' ').trim();
      const before = note();
      // 問題を飛ばして、同じセット内のクイズ項目まで進む（前の節と同じ運び方）
      const start = document.getElementById('reviewStartBtn');
      if (start) {
        start.click();
        await window.__t.until(() => location.hash.indexOf('#review/') === 0, 40);
        await window.__t.sleep(600);
        for (let i = 0; i < 12 && !document.querySelector('.review-quiz-view'); i++) {
          const next = document.getElementById('reviewNextBtn');
          if (!next) { break; }
          next.click();
          await window.__t.sleep(600);
        }
      }
      const view = document.querySelector('.review-quiz-view');
      const toastEl = document.getElementById('toast');
      let toastShown = null;
      if (view) {
        const choice = view.querySelector('.quiz-choice');
        if (choice) {
          choice.click();
          await window.__t.until(() => document.querySelector('.quiz-feedback'), 40);
          await window.__t.sleep(400);
          toastShown = !!(toastEl && toastEl.classList.contains('show'));
        }
      }
      return {
        owns: (state.progress.cafe.ownedItems || []).indexOf('quiz_crown') >= 0,
        homeNote: before,
        shown: !!view,
        score: view ? !!view.querySelector('.quiz-score') : null,
        quizNote: view ? (view.querySelector('.quiz-note') || {}).textContent || '' : '',
        answered: !!document.querySelector('.quiz-feedback'),
        toastShown: toastShown
      };
    })()`);
    check(owned.owns && owned.shown,
      '📣を所持した進捗でクイズの復習に入れた（この検査の前提）', owned);
    // 案内そのものが出ていないと、下の「消えている」は空振りになる（1度そうなった）
    check(owned.homeNote.indexOf('クイズ') >= 0,
      '復習ホームの内訳にクイズが並んでいる（この検査の前提）', owned.homeNote);
    check(owned.homeNote.indexOf('📣') < 0 && owned.homeNote.indexOf('連続') < 0,
      '復習ホームの案内から解放条件が消えている', owned.homeNote);
    check(owned.score === false, '所持していてもクイズ項目に連続を出さない', owned);
    check(owned.quizNote.indexOf('📣') < 0 && owned.quizNote.indexOf('解放') < 0,
      '「解放されます」の一文も出さない（払わないことは残る）', owned.quizNote);
    check(owned.quizNote.indexOf('チップは出ません') >= 0,
      '残る一文は「チップは出ません。」', owned.quizNote);
    check(owned.answered && owned.toastShown === false,
      '答えたあとの通知（連続の数だけを足すもの）も出さない', owned);
    await open(`#${LESSON}`);
  }

  // ── 1セットの空いた枠は、期限前の問題より先に期限が来たクイズで埋める（2026-12）────
  //
  // 期限が来たのがクイズばかりの日に「早めの復習 4問 ＋ クイズ 3問」と出て、期限が来た
  // クイズが残っていた（利用者の指摘）。4台目は、期限が来た問題1問・期限前の問題4問・
  // 期限が来たクイズ8問。クイズを答えて減らしながら、内訳と実際のセットの両方を見る。
  if (SET_PORT) {
    const reviewSet = async kind => {
      await open('#review', SET_PORT);
      return ev(`(async () => {
        localStorage.removeItem('jq-review-run');
        const select = document.getElementById('reviewKindSelect');
        if (select.value !== '${kind}') {
          select.value = '${kind}';
          select.dispatchEvent(new Event('change', { bubbles: true }));
          await window.__t.sleep(300);
        }
        const text = document.querySelector('.cta-target').textContent.trim();
        document.getElementById('reviewStartBtn').click();
        await window.__t.until(() => location.hash.indexOf('#review/') === 0, 40);
        const items = JSON.parse(localStorage.getItem('jq-review-run')).set.items;
        localStorage.removeItem('jq-review-run');
        const quizzes = items.filter(i => i.kind === 'quiz');
        return { text: text, tasks: items.length - quizzes.length,
                 quizzes: quizzes.map(i => ({ lessonId: i.lessonId, index: i.index })) };
      })()`);
    };
    const answerQuizzes = async list => {
      await ev(`(async () => {
        for (const q of ${JSON.stringify(list)}) {
          await fetch('/api/quiz', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lessonId: q.lessonId, index: q.index, choice: 0, review: true }) });
        }
      })()`);
    };
    const quizOnly = await reviewSet('quiz');
    check(quizOnly.text === 'クイズ 7問' && quizOnly.tasks === 0 && quizOnly.quizzes.length === 7,
      '期限が来た問題が無ければ、1セットの7項目を期限が来たクイズで埋める', quizOnly);
    const taskOnly = await reviewSet('task');
    check(taskOnly.text === '期限切れ 1問 ＋ 早めの復習 3問' && taskOnly.tasks === 4,
      '「問題」に絞ったときは、これまでどおり期限前の問題で4問まで埋める', taskOnly);
    const full = await reviewSet('all');
    check(full.text === '期限切れ 1問 ＋ クイズ 6問' && full.tasks === 1 && full.quizzes.length === 6,
      '期限が来た問題は残したまま、空いた枠を期限前の問題ではなくクイズで埋める', full);
    await answerQuizzes(full.quizzes.slice(0, 3));     // 期限が来たクイズは残り5問
    const partly = await reviewSet('all');
    check(partly.text === '期限切れ 1問 ＋ 早めの復習 1問 ＋ クイズ 5問'
        && partly.tasks === 2 && partly.quizzes.length === 5,
      'クイズを入れても空く枠だけ、期限前の問題で埋める', partly);
    await answerQuizzes(partly.quizzes.slice(0, 2));   // 残り3問
    const usual = await reviewSet('all');
    check(usual.text === '期限切れ 1問 ＋ 早めの復習 3問 ＋ クイズ 3問'
        && usual.tasks === 4 && usual.quizzes.length === 3,
      '期限が来たクイズが3問以下なら、これまでと同じ組み方になる', usual);
    await open(`#${LESSON}`);
  }

  // ── 採点を待つあいだに画面を移っても、結果と記録は提出した問題のもの（2027-01）────────
  //
  // 問題の番号はレッスンごとに1から振るので、応答が届いた時点の画面を相手にすると、移った先の
  // **同じ番号の別の問題**に「正解」が出て、復習の記録もそちらに付いていた。移った先に同じ番号が
  // 無いときは、途中で例外になって報酬の通知も出なかった。採点は速いと1秒で終わるので、応答を
  // 止めておいて（`gate`）、移ってから届ける。
  if (SET_PORT) {
    const solutions = {};
    fs.readdirSync(path.join(__dirname, '..', 'content')).filter(f => /^ch.*\.json$/.test(f)).forEach(f => {
      (JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', f), 'utf8')).lessons || []).forEach(l => {
        [l].concat(l.extraTasks || []).forEach((t, i) => { solutions[l.id + '#' + (i + 1)] = t.solution; });
      });
    });
    const openHeld = async hash => {
      await open(hash, SET_PORT);
      await ev(`(() => {
        const real = window.fetch;
        window.fetch = (url, init) => real(url, init).then(res =>
          String(url).indexOf('/api/submit') >= 0 ? window.__m.gate.then(() => res) : res);
        window.__m = {
          hold: () => { window.__m.gate = new Promise(done => { window.__m.release = done; }); },
          send: (task, code) => {
            const ta = document.querySelector('#task-' + task + ' .editor-input');
            ta.value = code;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
            document.getElementById('submitBtn-' + task).click();
          },
          go: async hash => { location.hash = hash; await window.__t.sleep(500); },
          arrive: async () => { window.__m.release(); await window.__t.sleep(700); },
          result: task => ((document.getElementById('result-' + task) || {}).textContent || '').trim(),
          button: task => document.getElementById('submitBtn-' + task),
          run: () => JSON.parse(localStorage.getItem('jq-review-run'))
        };
      })()`);
    };
    const other = '3-2';   // 同じ番号の問題1を持つ、別のレッスン
    await openHeld('#' + LESSON);
    const moved = await ev(`(async () => {
      const m = window.__m, got = {};
      m.hold();
      m.send('${TASK}', ${JSON.stringify(solutions[LESSON + '#' + TASK])});
      await m.go('${other}');
      got.waiting = m.button('${TASK}').disabled && !!m.button('${TASK}').title;
      await m.arrive();
      got.result = m.result('${TASK}');
      got.ready = !m.button('${TASK}').disabled && m.button('${TASK}').textContent === '提出する';
      got.toast = document.getElementById('toast').textContent;
      // 待っているあいだに行って戻ってきたら、戻った画面に結果が出る
      await m.go('${LESSON}');
      m.hold();
      m.send('${TASK}', 'public class Main { public static void main(String[] a) { } }');
      await m.go('${other}');
      await m.go('${LESSON}');
      got.stillBusy = m.button('${TASK}').disabled && m.button('${TASK}').textContent === '採点中…';
      await m.arrive();
      got.back = m.result('${TASK}');
      got.errors = window.__jqErrors.slice();
      return got;
    })()`);
    check(moved.waiting, '採点を待つあいだは、移った先の問題の提出ボタンも止まり、理由が分かる', moved);
    check(moved.result === '' && moved.ready, '採点中に別のレッスンへ移っても、そこの同じ番号の問題に結果が出ない', moved);
    check(moved.toast.indexOf('は正解でした') >= 0, '移った先では、採点の結果を右上の通知で知らせる', moved.toast);
    check(moved.stillBusy && moved.back.indexOf('期待と違います') >= 0 && !moved.errors.length,
      '採点中に行って戻ってきたら、戻った画面に結果が出る', moved);

    // ヒントも同じ。待つあいだに移った先の、同じ番号の別の問題へ出さない
    await open('#' + other, SET_PORT);
    const hintMoved = await ev(`(async () => {
      const real = window.fetch;
      let release;
      const gate = new Promise(done => { release = done; });
      window.fetch = (url, init) => real(url, init).then(res =>
        String(url).indexOf('/api/hint') >= 0 ? gate.then(() => res) : res);
      const hints = () => document.querySelectorAll('#hints-${TASK} [data-hint]').length;
      const got = {};
      document.querySelector('#task-${TASK} .hint-btn').click();
      location.hash = '#${LESSON}';
      await window.__t.sleep(500);
      const before = hints();
      release();
      await window.__t.sleep(500);
      got.leaked = hints() - before;
      location.hash = '#${other}';
      await window.__t.sleep(500);
      got.kept = hints();
      got.errors = window.__jqErrors.slice();
      return got;
    })()`);
    check(hintMoved.leaked === 0 && hintMoved.kept === 1 && !hintMoved.errors.length,
      'ヒントを待つあいだに移っても、移った先の問題には出ず、戻ると開いている', hintMoved);

    await openHeld('#review');
    const held = await ev(`(async () => {
      const m = window.__m, got = {}, solutions = ${JSON.stringify(solutions)};
      localStorage.removeItem('jq-review-run');
      const select = document.getElementById('reviewKindSelect');
      select.value = 'task';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await window.__t.sleep(300);
      document.getElementById('reviewStartBtn').click();
      await window.__t.sleep(500);
      const items = m.run().set.items.map(i => i.lessonId + '#' + i.taskId);
      got.items = items;
      // 1項目目を出して、待たずに「次へ」
      m.hold();
      m.send(items[0].split('#')[1], solutions[items[0]]);
      document.getElementById('reviewNextBtn').click();
      await window.__t.sleep(500);
      got.second = location.hash;
      await m.arrive();
      got.afterNext = { result: m.result(items[1].split('#')[1]), served: Object.keys(m.run().run.servedTaskKeys),
        cleared: Object.keys(m.run().set.clearedKeys), answers: Object.keys(m.run().set.answers), count: m.run().set.cleared };
      // 2項目目を出して、待たずにカフェへ。戻ると、正解した姿で開く
      m.hold();
      m.send(items[1].split('#')[1], solutions[items[1]]);
      document.getElementById('lessonCafeBtn').click();
      await window.__t.sleep(500);
      await m.arrive();
      got.inCafe = { view: !!document.querySelector('.cafe-page'), cleared: Object.keys(m.run().set.clearedKeys) };
      document.getElementById('learningBtn').click();
      await window.__t.sleep(700);
      got.back = { hash: location.hash, result: m.result(items[1].split('#')[1]), position: m.run().set.position };
      got.errors = window.__jqErrors.slice();
      return got;
    })()`);
    check(held.afterNext.result === ''
        && [held.afterNext.served, held.afterNext.cleared, held.afterNext.answers].every(k => k.join() === held.items[0])
        && held.afterNext.count === 1,
      '復習で採点を待たずに次へ進んでも、記録は提出した問題に付き、次の問題には付かない', held);
    check(held.inCafe.view && held.inCafe.cleared.join() === held.items.slice(0, 2).join() && !held.errors.length,
      '採点を待たずにカフェへ寄っても、途中のセットに正解が残る', held);
    check(held.back.position === 1 && held.back.hash === '#review/' + held.items[1].replace('#', '/')
        && held.back.result.indexOf('正解') >= 0,
      'カフェから戻ると、待たずに離れた問題が正解した姿で開く', held.back);

    // ── 一覧から1問だけ開いたクイズは、カフェから戻ってもその1問（途中のセットを始めない）──
    const single = await ev(`(async () => {
      const entry = (await (await fetch('/api/state')).json()).chapters
        .flatMap(c => c.lessons).find(l => (l.quizResults || [])[0]);
      const hash = '#review/' + entry.id + '/quiz/1';
      location.hash = hash;
      await window.__t.sleep(500);
      document.getElementById('lessonCafeBtn').click();
      await window.__t.sleep(500);
      const cafe = !!document.querySelector('.cafe-page');
      document.getElementById('learningBtn').click();
      await window.__t.sleep(700);
      const got = { cafe: cafe, hash: location.hash, want: hash, bar: document.querySelector('.review-progress').textContent.trim(),
        kept: !!localStorage.getItem('jq-review-run') };
      localStorage.removeItem('jq-review-run');
      return got;
    })()`);
    check(single.cafe && single.hash === single.want && single.bar.indexOf('1問だけ') >= 0 && single.kept,
      '途中のセットがあっても、1問だけ開いたクイズへカフェから戻れる', single);
    await open(`#${LESSON}`);
  }

  // ── 全画面で解く（課題とコードを同時に見る）────────────────────
  //
  // 見たいのは3つ。①課題とコードと結果が**同時に窓の中にある**こと、②畳んだときに段の並び・
  // 読んでいた位置・書きかけのコードが元のままであること、③次の問題や画面の移動で
  // 「広がったまま取り残される」「後ろの画面が操作できないまま」にならないこと。
  // ②③は壊れても例外が出ず、広げた本人にしか見えない。
  const pressKey = async (key, vk) => {
    const common = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, common));
    await send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, common));
    await sleep(120);
  };
  await open(`#${STDIN_LESSON}`);
  await ev(`(() => {
    const block = document.getElementById('task-${STDIN_TASK}');
    window.__t.step('task-${STDIN_TASK}');
    // 位置が戻ることを見たいので、1画面に収まっていてもスクロールできるようにしておく
    document.getElementById('content').style.paddingBottom = '600px';
    window.__f = {
      order: () => [...block.querySelector('.task-block-body').children].map(n => n.className || n.id).join('/'),
      inView: selector => {
        const box = document.querySelector('.task-focus ' + selector).getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.top >= 0 && box.left >= 0
          && box.bottom <= innerHeight + 1 && box.right <= innerWidth + 1;
      },
      inert: () => document.querySelectorAll('[inert]').length,
      open: () => document.querySelectorAll('.task-focus').length === 1
        && document.body.classList.contains('task-focus-open')
    };
    block.querySelector('.card-code').scrollIntoView();
    document.getElementById('content').scrollTop = 120;
    window.__f.before = { order: window.__f.order(), top: document.getElementById('content').scrollTop };
    const ta = block.querySelector('.editor-input');
    ta.focus();
    document.execCommand('insertText', false, '/*書きかけ*/');
    const button = block.querySelector('.task-focus-btn');
    button.click();
    const restore = document.querySelector('.task-focus [data-role="restore"]').getBoundingClientRect();
    const back = button.getBoundingClientRect();
    window.__f.back = { label: button.textContent.trim(), count: block.querySelectorAll('.task-focus-btn').length,
      gap: Math.round(back.left - restore.right), level: Math.round(back.top - restore.top),
      seen: back.width > 0 && back.right <= innerWidth };
  })()`);
  const backBtn = await ev(`window.__f.back`);
  check(backBtn.label === '元の表示に戻す' && backBtn.count === 1 && backBtn.seen
    && backBtn.gap >= 0 && backBtn.gap <= 12 && backBtn.level === 0,
    '「元の表示に戻す」は「ひな形に戻す」の右に出る（押した所から動かない）', backBtn);
  // 結果が出る前（コード欄がいちばん高いとき）に見る。書く欄が枠より低いと、下に敷いた
  // 色付けと高さが食い違い、スクロールした位置で文字とカーソルがずれる
  const filled = await ev(`(() => {
    const ta = document.querySelector('.task-focus .editor-input');
    const code = ta.value;
    ta.value = code + '\\n'.repeat(60);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.scrollTop = 9999;
    return new Promise(done => setTimeout(() => {
      const box = document.querySelector('.task-focus .editor');
      const got = { input: ta.offsetHeight, frame: box.clientHeight, top: ta.scrollTop,
                    pre: box.querySelector('pre').scrollTop, gutter: box.querySelector('.editor-gutter').scrollTop };
      ta.value = code;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      done(got);
    }, 200));
  })()`);
  check(filled.input === filled.frame && filled.top > 0
    && filled.top === filled.pre && filled.top === filled.gutter,
    'コード欄は枠いっぱいに広がり、下まで送っても色付けと行番号がずれない', filled);

  const wide = await ev(`(async () => {
    document.getElementById('tryBtn-${STDIN_TASK}').click();
    await window.__t.until(() => document.querySelector('#result-${STDIN_TASK} .card-try, #result-${STDIN_TASK} .diag-list'));
    const read = document.querySelector('.task-focus-read').getBoundingClientRect();
    const code = document.querySelector('.task-focus .card-code').getBoundingClientRect();
    return { open: window.__f.open(), sideBySide: read.right <= code.left,
             task: window.__f.inView('.card-task .cases'), editor: window.__f.inView('.editor-input'),
             actions: window.__f.inView('.actions'), result: window.__f.inView('.result'),
             lines: document.querySelector('.task-focus .editor-input').clientHeight / 25,
             inert: window.__f.inert() };
  })()`);
  check(wide.open && wide.sideBySide && wide.task && wide.editor && wide.actions && wide.result,
    '全画面では、課題と入出力の例・コード・ボタン・結果が同時に見える', wide);
  check(wide.lines >= 11 && wide.inert > 0,
    '結果が出たあともコード欄は11行以上残り、後ろの画面へは入れない', wide);

  const hinted = await ev(`(async () => {
    document.querySelector('.task-focus .hint-btn').click();
    const hint = await window.__t.until(() => document.querySelector('.task-focus-read .card-hint'));
    const box = hint && hint.getBoundingClientRect();
    return { inRead: !!hint, visible: !!box && box.top >= 0 && box.top < innerHeight };
  })()`);
  check(hinted.inRead && hinted.visible, 'ヒントは課題の列に出て、見える位置まで送られる', hinted);

  // つまみ。矢印キーで動かした大きさは、開き直しても残る
  await ev(`document.querySelector('.task-focus-split-read').focus()`);
  const splitBefore = await ev(`document.querySelector('.task-focus-read').offsetWidth`);
  await pressKey('ArrowRight', 39);
  const splitAfter = await ev(`({ width: document.querySelector('.task-focus-read').offsetWidth,
    saved: localStorage.getItem('jq-focus-read') })`);
  check(splitAfter.width > splitBefore && splitAfter.saved === '42.0',
    '課題とコードの境目を動かせて、大きさを覚えている', { splitBefore, splitAfter });

  await ev(`document.querySelector('.task-focus .editor-input').focus()`);
  await pressKey('Escape', 27);
  const typing = await ev(`window.__f.open()`);
  await ev(`document.activeElement.blur()`);
  await pressKey('Escape', 27);
  const shut = await ev(`({ open: !!document.querySelector('.task-focus, .task-focus-read, .task-focus-split'),
    body: document.body.classList.contains('task-focus-open'), inert: window.__f.inert(),
    same: window.__f.order() === window.__f.before.order,
    top: document.getElementById('content').scrollTop, was: window.__f.before.top,
    code: document.querySelector('#task-${STDIN_TASK} .editor-input').value.indexOf('/*書きかけ*/') >= 0 })`);
  check(typing && !shut.open, 'Esc で戻る。ただしコードを書いている最中の Esc では戻らない', { typing, shut });
  check(shut.same && shut.top === shut.was && shut.code && !shut.body && shut.inert === 0,
    '戻すと、段の並び・読んでいた位置・書きかけのコードが元のまま', shut);

  // 問題の移動と、広げたまま画面を離れたとき
  const moved = await ev(`(async () => {
    document.querySelector('#task-${STDIN_TASK} .task-focus-btn').click();
    document.querySelector('.task-focus-next').click();
    const next = document.querySelector('.task-focus').id;
    const stillOpen = window.__f.open();
    location.hash = '${LESSON}';
    await window.__t.until(() => document.getElementById('task-${PREF_TASK}')
      && !document.querySelector('.task-focus'));
    return { next, stillOpen, body: document.body.classList.contains('task-focus-open'),
             inert: window.__f.inert() };
  })()`);
  check(moved.stillOpen && moved.next !== 'task-' + STDIN_TASK, '全画面のまま次の問題へ移れる', moved);
  check(!moved.body && moved.inert === 0, '広げたまま別のレッスンへ移っても、画面は元に戻る', moved);

  // 復習は1問ずつ描き直すので、広げたことを次の問題へ引き継ぐ。自分で畳めばそこで切れる
  const reviewWide = await ev(`(async () => {
    const go = async task => {
      location.hash = 'review/${LESSON}/' + task;
      await window.__t.until(() => document.querySelector('.review-view #task-' + task));
      await window.__t.sleep(100);
    };
    await go('${TASK}');
    const first = !!document.querySelector('.task-focus');
    document.querySelector('.task-focus-btn').click();
    const place = document.querySelector('.task-focus .task-block-head #reviewNav') !== null;
    await go('${PREF_TASK}');
    const kept = window.__f.open();
    document.querySelector('.task-focus .task-focus-btn').click();
    await go('${TASK}');
    return { first, place, kept, after: !!document.querySelector('.task-focus') };
  })()`);
  check(!reviewWide.first && reviewWide.place && reviewWide.kept,
    '復習でも全画面にでき、前後へ移るボタンの行ごと次の問題へ引き継ぐ', reviewWide);
  check(!reviewWide.after,
    '復習で自分から戻すと、次の問題は通常の表示で開く', reviewWide);

  const errors = await ev(`window.__jqErrors || []`);
  check(errors.length === 0, '画面のJavaScriptが例外を出していない', errors);

  // ── 自動保存の取りこぼし（他の検査が見る下書きを変えないよう、最後に行う）────────
  // 保存は打鍵の0.8秒後なので、その前に別のレッスンへ移る・読み直す、のどちらでも
  // 消えないことを見る。画面には出ない失敗なので、サーバの中身で確かめる。
  const pair = await ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    const ids = [];
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      const first = (l.tasks || [])[0];
      if (first && first.id === '${TASK}' && first.type === 'single-file') { ids.push(l.id); }
    }));
    return ids.slice(-2);
  })()`);
  const savedCodes = () => ev(`(async () => {
    const state = await (await fetch('/api/state')).json();
    const out = {};
    state.chapters.forEach(ch => ch.lessons.forEach(l => {
      if (${JSON.stringify(pair)}.indexOf(l.id) >= 0) { out[l.id] = l.tasks[0].savedCode || ''; }
    }));
    return out;
  })()`);
  await open(`#${pair[0]}`);
  await ev(`(async () => {
    window.__t.type('// 移る前の下書き');
    const before = window.__t.editor();
    location.hash = '#${pair[1]}';
    await window.__t.until(() => window.__t.editor() && window.__t.editor() !== before);
    window.__t.type('// 移った先の下書き');
    await window.__t.sleep(1800);
  })()`);
  const both = await savedCodes();
  check(both[pair[0]] === '// 移る前の下書き' && both[pair[1]] === '// 移った先の下書き',
    '打ってすぐ別のレッスンの同じ番号の問題を打っても、両方とも保存される', both);

  await ev(`window.__t.type('// 読み直す直前の下書き')`);
  await open(`#${pair[1]}`);
  const reloaded = await ev(`window.__t.editor().value`);
  check(reloaded === '// 読み直す直前の下書き', '打ってすぐ読み直しても保存される', reloaded);

  const alertState = await ev(`(async () => {
    const el = document.getElementById('saveAlert');
    const real = window.fetch;
    window.fetch = (input, init) => String(input).indexOf('/api/save') >= 0
      ? Promise.reject(new TypeError('Failed to fetch')) : real(input, init);
    const before = el.hidden;
    window.__t.type('// つながらない間の下書き');
    await window.__t.until(() => !el.hidden, 20);
    const shown = !el.hidden && el.textContent;
    window.fetch = real;
    await window.__t.until(() => el.hidden, 40);
    return { before, shown, after: el.hidden };
  })()`);
  check(alertState.before && /保存できていません/.test(alertState.shown || '') && alertState.after,
    '保存できない間は警告が出続け、つながったら自動で保存して消える', alertState);
  check((await savedCodes())[pair[1]] === '// つながらない間の下書き',
    'つながらない間に書いた下書きも、あとから保存される');

  // ── 目的別ルート。進捗を消して最初の案内から始めるので、必ず最後に見る ──────────
  await ev(`fetch('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    .then(() => localStorage.removeItem('jq-last-lesson'))`);
  await open('#menu');
  const reset = `fetch('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })`;
  // 案内を最後の1枚（ルートを選ぶ段）まで進める。途中に選択肢が出ていないことも数える
  const toRoutes = `(async () => {
    const routes = () => document.querySelectorAll('#onboardingTourRoutes [data-route]').length;
    let steps = 1;
    for (; !routes() && steps < 9; steps++) { document.getElementById('onboardingNext').click(); await window.__t.sleep(300); }
    return steps;
  })()`;
  const later = await ev(`(async () => {
    const steps = await ${toRoutes};
    const got = { count: document.getElementById('onboardingTourCount').textContent, steps,
      choices: document.querySelectorAll('#onboardingTourRoutes [data-route]').length,
      picked: document.querySelectorAll('#onboardingTourRoutes .active').length, locked: document.getElementById('onboardingNext').disabled };
    document.getElementById('onboardingLater').click();
    await window.__t.until(() => !document.getElementById('onboardingTour'));
    const progress = (await (await fetch('/api/state')).json()).progress;
    got.closed = !document.getElementById('onboardingTour') && !progress.onboardingRequired && !progress.learningRoute;
    got.name = document.getElementById('routeBtn').textContent;
    got.target = document.getElementById('continueBtn').dataset.target;
    got.others = document.getElementById('otherPartsBtn').hidden;
    document.getElementById('routeBtn').click();
    got.menu = [document.getElementById('routeMenu').hidden, document.querySelectorAll('#routeMenu .active').length];
    return got;
  })()`);
  check(later.steps === 6 && /6 \/ 6$/.test(later.count) && later.choices === 5 && later.picked === 0 && later.locked,
    'ルートは最初の案内の最後に選び、選ぶまでは決められない', later);
  check(later.closed && later.name === 'ルートを選ぶ' && later.target === '1-1' && later.others
    && later.menu.join() === 'false,0', '「あとで選ぶ」なら全部の編を出し、ホームから選べることを示す', later);

  await ev(reset);
  await open('#menu');
  const skipped = await ev(`(async () => {
    await ${toRoutes};
    document.getElementById('onboardingSkip').click();
    await window.__t.until(() => !document.getElementById('onboardingTour'));
    return !document.getElementById('onboardingTour');
  })()`);
  check(skipped, 'ルートを選ぶ段でも、スキップで案内を終えられる', skipped);

  await ev(reset);
  await open('#menu');
  const tourRoute = await ev(`(async () => {
    const target = () => document.getElementById('continueBtn').dataset.target;
    await ${toRoutes};
    const got = { before: target() };
    document.querySelector('#onboardingTourRoutes [data-route="modern-jvm"]').click();
    await window.__t.sleep(400);
    got.open = !document.getElementById('onboardingNext').disabled && document.getElementById('onboardingLater').hidden;
    got.after = target();
    document.getElementById('onboardingNext').click();
    await window.__t.until(() => !document.getElementById('onboardingTour'));
    got.saved = (await (await fetch('/api/state')).json()).progress.learningRoute;
    got.kept = target();
    return got;
  })()`);
  check(tourRoute.open && tourRoute.before === '1-1' && tourRoute.after === '40-1' && tourRoute.kept === '40-1'
    && tourRoute.saved === 'modern-jvm', '選んだルートの入口が「はじめる」の行き先になり、保存される', tourRoute);

  await open('#menu');
  const route = await ev(`(async () => {
    const name = () => document.getElementById('routeBtn').textContent.replace('現在のルート: ', '');
    const menu = () => document.getElementById('routeMenu');
    const press = id => document.querySelector('#routeMenu [data-route="' + id + '"]').click();
    const got = { name: name(), closed: menu().hidden };
    document.getElementById('routeBtn').click();
    got.opened = !menu().hidden && menu().querySelectorAll('.active').length === 1;
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    got.escaped = menu().hidden && document.activeElement.id === 'routeBtn';
    const real = window.fetch;
    window.fetch = (input, init) => String(input).indexOf('/api/route') >= 0
      ? Promise.reject(new TypeError('Failed to fetch')) : real(input, init);
    press('basics');
    await window.__t.sleep(300);
    window.fetch = real;
    got.failed = name();
    press('web-starter');
    await window.__t.sleep(400);
    got.changed = name();
    got.target = document.getElementById('continueBtn').dataset.target;
    got.part = document.querySelector('.part-tab.active .part-tab-title').textContent;
    const tabs = id => document.querySelectorAll('#' + id + ' .part-tab').length;
    const more = () => document.getElementById('otherPartsBtn');
    got.folded = [tabs('partTabs'), tabs('otherPartTabs'), more().querySelector('small').textContent];
    more().click();
    got.unfolded = [tabs('partTabs'), tabs('otherPartTabs')];
    document.querySelector('#otherPartTabs .part-tab').click();
    got.other = !!document.querySelector('#otherPartTabs .part-tab.active');
    more().click();
    got.refolded = [tabs('otherPartTabs'), document.querySelectorAll('#partTabs .part-tab.active').length];
    const state = await (await fetch('/api/state')).json();
    got.saved = state.progress.learningRoute;
    const lastOf = id => {
      const ids = state.parts.find(p => p.id === id).chapterIds;
      return state.chapters.find(c => c.id === ids[ids.length - 1]).lessons.slice(-1)[0].id;
    };
    got.edge = lastOf('advanced-java');
    got.end = lastOf('professional-java');
    return got;
  })()`);
  check(route.name === '経験者のモダンJava・JVM強化' && route.closed && route.opened && route.escaped,
    'ホームには今のルートだけが出て、押すと選択肢が開き、Escで閉じる', route);
  check(route.failed === route.name, 'ルートを保存できなかったら、元のルートへ戻す', route);
  check(route.changed === '未経験→Web業務アプリ最短' && route.target === '1-1' && route.part === 'Java基礎編'
    && route.saved === 'web-starter', 'ルートを変えると、続きの行き先と開いている編も変わる', route);
  check(route.folded[0] === 4 && route.folded[1] === 0 && /^4編 \d+章$/.test(route.folded[2]) && route.unfolded.join() === '4,4'
    && route.other && route.refolded.join() === '0,1',
    'ルートに入っていない編は数だけを出してたたみ、開けば選べ、たたむとルートの編へ戻る', route);
  const nextOf = async id => {
    await open('#' + id);
    return ev(`document.querySelector('#lessonNext b').textContent`);
  };
  const titles = await ev(`fetch('/api/state').then(r => r.json()).then(s => {
    const at = id => s.chapters.find(c => c.id === s.parts.find(p => p.id === id).chapterIds[0]).lessons[0].title;
    return { edge: at('jakarta-ee'), end: at('production-java') };
  })`);
  const crossed = { edge: await nextOf(route.edge), end: await nextOf(route.end) };
  check(crossed.edge.endsWith(titles.edge) && crossed.end.endsWith(titles.end),
    '編の終わりでは、ルートに入っていない編を飛ばして進む（ルートの終わりでは教材の順に戻る）', { crossed, titles });

  // 編の一部の章だけが入るルート。その章だけがルートの側に出て、残りはルート以外の側に出る
  await open('#menu');
  const slice = await ev(`(async () => {
    document.getElementById('routeBtn').click();
    document.querySelector('#routeMenu [data-route="design-ops"]').click();
    await window.__t.sleep(400);
    const state = await (await fetch('/api/state')).json();
    const chapter = state.chapters.find(c => c.id === 'ch77');
    const tabs = id => Array.from(document.querySelectorAll('#' + id + ' .part-tab'));
    const count = list => list.reduce((sum, tab) => sum + parseInt(tab.querySelector('.part-tab-progress').textContent, 10), 0);
    const got = { target: document.getElementById('continueBtn').dataset.target,
      listed: Array.from(document.querySelectorAll('#chGrid .chapter-list-item')).map(b => b.dataset.chapter),
      scope: document.querySelector('#routeMenu .active .route-scope').textContent, own: [tabs('partTabs').length, count(tabs('partTabs'))] };
    document.getElementById('otherPartsBtn').click();
    got.other = [tabs('otherPartTabs').length, count(tabs('otherPartTabs'))];
    tabs('otherPartTabs').find(tab => tab.textContent.indexOf('Java実践・開発基盤編') >= 0).click();
    got.rest = Array.from(document.querySelectorAll('#chGrid .chapter-list-item')).map(b => b.dataset.chapter);
    got.whole = state.chapters.length;
    got.last = chapter.lessons[chapter.lessons.length - 1].id;
    got.nextTitle = state.chapters.find(c => c.id === state.parts.find(p => p.id === 'jakarta-ee').chapterIds[0]).lessons[0].title;
    return got;
  })()`);
  check(slice.target === '45-1' && slice.listed.join() === 'ch45,ch76,ch46,ch80,ch81,ch47,ch52,ch68,ch77' && slice.scope === slice.own[0] + '編 ' + slice.own[1] + '章',
    '章だけを足したルートでは、その章から始まり、編の枠にもその章だけが出る', slice);
  check(slice.own[1] + slice.other[1] === slice.whole && slice.rest.length > 1 && slice.listed.every(id => slice.rest.indexOf(id) < 0),
    'ルートに足した章は、ルート以外の側には重ねて出さない', slice);
  const sliceNext = await nextOf(slice.last);
  const sliceBack = await ev(`(async () => {
    document.querySelector('#lessonBack').click();
    await window.__t.sleep(400);
    return { tab: document.querySelectorAll('#partTabs .part-tab.active').length,
      chapter: (document.querySelector('#chGrid .chapter-list-item.active') || { dataset: {} }).dataset.chapter };
  })()`);
  check(sliceNext.endsWith(slice.nextTitle) && sliceBack.tab === 1 && sliceBack.chapter === 'ch77',
    '足した章を終えるとルートの次の編へ進み、ホームへ戻るとルートの側の枠が開いている', { sliceNext, sliceBack, slice });

  // ── ルートを走り終えたお祝い。全章を解く代わりに、/api/state と最後のクイズの応答を差し替える ──
  const finish = async (routeId, hash) => {
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      const real = window.fetch;
      const reply = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
      window.fetch = (input, init) => {
        const url = String(input && input.url || input);
        if (url.indexOf('/api/quiz') >= 0) {
          return Promise.resolve(reply({ lessonId: '1-3', index: 0, choice: 0, correct: true, answer: 0, explanation: '',
            cafeAward: { cash: 0 }, lessonCleared: true, chapterCleared: true, chapterNumber: 1, chapterTitle: '最後の章',
            next: { lessonId: '50-1', taskId: '1' }, delta: { lessonId: '1-3', quizResults: [{ choice: 0, correct: true }],
              chapters: [{ id: 'ch01', cleared: true, clearedCount: 1 }] } }));
        }
        return real(input, init).then(res => url.indexOf('/api/state') < 0 ? res : res.json().then(state => {
          // ch51（事前確認のある章）より前は全部終え、ch51は手を付けたところ、という状態にする
          const idsOf = id => state.parts.find(part => part.id === id).chapterIds;
          const own = idsOf('java-se').concat(idsOf('advanced-java'));
          state.chapters.forEach(chapter => {
            const done = own.indexOf(chapter.id) >= 0 || chapter.id === 'ch50';
            chapter.cleared = done && chapter.id !== 'ch01';
            chapter.clearedCount = done ? chapter.taskCount : chapter.id === 'ch51' ? 1 : 0;
            chapter.lessons.forEach(lesson => { lesson.cleared = done || lesson.id === '51-1'; });
          });
          return reply(state);
        }));
      };
    })()` });
    // ルートは本物に選んでおく（ここも差し替えると、自動売上の応答に入る本物の進捗で元へ戻る）
    await ev(`fetch('/api/route', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ route: ${JSON.stringify(routeId)} }) }).then(() => localStorage.removeItem('jq-last-lesson'))`);
    await open(hash);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  };
  const lastQuiz = `(async () => {
    window.__t.step('quiz');
    document.querySelector('.quiz-item .quiz-choice').click();
    await window.__t.until(() => document.querySelector('#toast.show'));
    await window.__t.sleep(400);
    const overlay = document.getElementById('overlay');
    return { shown: !overlay.hidden, title: document.getElementById('overlayTitle').textContent,
      body: document.getElementById('overlayBody').textContent,
      choices: Array.from(overlay.querySelectorAll('button')).map(b => b.textContent),
      focused: overlay.contains(document.activeElement), inert: document.querySelector('.layout').inert,
      part: (document.querySelector('#toast .toast-part-done') || {}).textContent, next: !!document.querySelector('#toast [data-role="next"]') };
  })()`;
  await finish('basics', '#1-3');
  const routeEnd = await ev(lastQuiz);
  check(routeEnd.shown && routeEnd.title === 'ルート完走！' && /「まずは基礎から」の22章 \d+問/.test(routeEnd.body)
    && routeEnd.choices.join() === '次のルートを選ぶ,カフェへ行く,閉じる' && routeEnd.focused && routeEnd.inert,
    'ルートの最後の章を終えると、学んだ量と次の行き先を全画面で祝う', routeEnd);
  check(routeEnd.part === 'Java基礎編を制覇！' && !routeEnd.next,
    '編も終わった回は章クリアの通知に1行足し、行き先はお祝いの画面だけが持つ', routeEnd);
  const nextRoute = await ev(`(async () => {
    document.querySelector('#overlayActions button').click();
    await window.__t.sleep(400);
    return { hash: location.hash, closed: document.getElementById('overlay').hidden, inert: document.querySelector('.layout').inert,
      open: !document.getElementById('routeMenu').hidden,
      done: Array.from(document.querySelectorAll('#routeMenu .route-choice')).filter(b => b.querySelector('.route-scope b')).map(b => b.dataset.route) };
  })()`);
  check(nextRoute.hash === '#menu' && nextRoute.closed && !nextRoute.inert && nextRoute.open && nextRoute.done.join() === 'basics',
    '「次のルートを選ぶ」でホームの選択肢が開き、終えたルートに「完走」と付く', nextRoute);
  await finish('web-starter', '#1-3');
  const halfway = await ev(lastQuiz);
  check(!halfway.shown && halfway.part === 'Java基礎編を制覇！' && halfway.next,
    'ルートの途中で編が終わった回は、全画面では祝わず次の章へ進める', halfway);
  await finish('all', '#menu');
  const todo = await ev(`document.getElementById('continueBtn').dataset.target`);
  check(todo === '51-2', '手を付けた章の事前確認は飛ばして、続きのレッスンを指す', todo);

  // 空白の過不足は目に見えないので、位置の枠だけでなく言葉でも伝わること。
  // 誤答を重ねると復習の苦手度が上がるので、復習の検査が済んだ最後に見る
  await open('#' + LESSON);
  await ev(`window.__t.step('task-${TASK}')`);
  const spacing = await ev(`(async () => {
    const got = [];
    for (const line of ['Hello,Java!', 'Hello,  Java!', 'Hello,\u3000Java!', 'H ello,Java!', 'Hello, Java']) {
      window.__t.type('public class Main {\\n  public static void main(String[] args) {\\n'
        + '    System.out.println("' + line + '");\\n  }\\n}');
      await window.__t.submit();
      const cell = document.querySelector('#result-${TASK} tr.differ .diff-cell:last-child');
      got.push([cell.querySelector('.diff-inline').textContent === line,
        cell.querySelectorAll('.diff-mark-gap').length, cell.querySelector('.diff-note').textContent].join());
    }
    return got;
  })()`);
  check(spacing.join('|') === ['true,1,半角スペースが1つ足りません', 'true,0,半角スペースが1つ多いです',
    'true,0,半角スペースが全角スペースになっています', 'true,1,半角スペースが1つ足りません。半角スペースが1つ多いです',
    'true,1,「!」が足りません'].join('|'),
    '空白や文字の過不足を、差分の行の下に言葉で書く', spacing);

  close();
  if (failures > 0) {
    console.log(`\n${RED}学習画面の検査に失敗しました（${failures}件）${RESET}`);
    process.exit(1);
  }
  console.log(`\n${GREEN}LEARN UI OK: 誤答・コンパイルエラー・ヒント・模範解答・`
    + `★と報酬・レッスンの流れ（段の切り替えと戻る）・課題とコードの並び・獲得の履歴・自動保存（すぐ移る・読み直す・つながらない場合も）・カフェへの寄り道と位置の復元`
    + `（レッスンと復習の両方）・復習の出題・`
    + `途中で抜けたセットの「続きから」・1つ前の項目へ戻る・問題と混在するクイズ・`
    + `復習の絞り込み（状態と種類の2軸・一覧と出題の両方に効くこと）・`
    + `一覧の並び替え（復習セットの順が既定・期限順で種類でまとめない・教材の順）・ページ送り・`
    + `飛ばした項目を後回しにしないこと・期限が来たクイズで1セットの空きを埋めること・`
    + `一覧の行の見え方（種類の札・右端の札の位置）・`
    + `クイズ項目のURL（戻る・直接開く・成り立たないURL）・`
    + `採点を待つあいだに画面を移ったときの結果と記録・`
    + `クイズのしおり・サイドバーの検索・試しに実行と入力欄・`
    + `報酬の通知の表示/非表示・「もう理解した」の先送りと取り消し・`
    + `クイズで章が終わった回のお祝いのカードと「次の章へ進む」・`
    + `目次（押した段へスクロール・読んでいる段の印）・`
    + `全画面で解く表示（同時に見えること・元へ戻ること・復習への引き継ぎ）・`
    + `目的別ルート（案内の最後で選ぶ・あとで選ぶ・ホームで変える・行き先が変わる・完走のお祝い）・`
    + `📣を所持したあとの表示を確認しました${RESET}`);
})().catch(e => {
  console.error(`${RED}検査を実行できませんでした: ${e.message}${RESET}`);
  process.exit(1);
});
