/*
 * 画面の組み立てとサーバとのやり取り。
 *
 * 状態はサーバの /api/state が唯一の情報源。提出のたびにサーバが最新の state を
 * 返してくるので、画面はそれを受け取って描き直すだけにしている（画面側で★を
 * 数え直さないことで、リロードしてもズレない）。
 *
 * 画面はURLのハッシュで切り替える。
 *   #menu（または空） … 学習ホーム（章メニュー）
 *   #cafe              … Java Café（設備から段階的に経営要素を解放）
 *   #review            … 復習モード（クリア済みの問題を解き直す）
 *   #review/3-2/1      … その問題を1問だけ復習する
 *   #review/1-3/quiz/1 … その確認クイズを1問だけ復習する（番号は画面と同じ1から数える）
 *   #3-2 のようなID    … そのレッスン
 * レッスンの順番にロックはかけていない。どこからでも自由に開ける。
 */
(function () {
  'use strict';

  var md = window.JQMarkdown.render;
  var mdInline = window.JQMarkdown.inline;
  var furigana = window.JQFurigana;
  var esc = window.JQHighlight.escapeHtml;
  var hlJava = window.JQHighlight.java;
  var hlSql = window.JQHighlight.sql;

  var state = null;        // サーバから受け取った最新の state
  var lessonIndex = {};    // レッスンID -> レッスン（setState で作る）
  var chapterOfLesson = {};// レッスンID -> 章
  var chapterIndex = {};   // 章ID -> 章
  var lessonList = [];     // 全レッスンを出題順に並べたもの
  var lessonNumber = {};   // レッスンID -> 画面で見せる章内の番号（事前確認は0）
  var lessonOrder = {};    // レッスンID -> 出題順の位置（案内をどこから出すかの判断に使う）
  var currentId = null;    // いま開いているレッスンID（ホーム／カフェ表示中は null）
  var currentView = 'menu'; // menu / cafe / lesson / review / reviewTask / reviewQuiz
  // 解いていた場所へ戻すための3つ。カフェへ寄り道しても、読んでいた位置ごと再開できるように。
  var paintedLessonId = null;    // いま #content に描いてあるレッスンID（位置の持ち主）
  var lessonScroll = null;       // 直前に離れたレッスンで見ていた位置 { lessonId, step, tops: stepScroll }
  // レッスンは「解説 → 問題1 → 問題2 → クイズ」の段に分けて1つずつ出す（→ showLessonStep）。
  var lessonStep = null;         // いま出している段の鍵（read / task-<問題ID> / quiz）
  var wantedStep = null;         // 次に開くレッスンで出したい段（selectLesson が置く）
  var cafeReturnLessonId = null; // カフェの「📚 学習」で帰るレッスンID（寄り道でなければ null）
  // 復習を解いている途中でカフェへ寄り道したときの帰り先。レッスンと分けてあるのは、
  // 帰り方が違うから ―― レッスンは selectLesson で開けるが、復習はセットの何項目目か
  // （reviewSession）ごと戻さないと帯が「3 / 4問」を出せない（→ goLearning）。
  var paintedReview = null;      // いま #content に描いてある復習 { lessonId, taskId, quiz }
  // いま描いてある画面の鍵（画面／レッスン／復習の問題）。**画面を移ったかどうか**を見るためだけに
  // 持つ。render() は採点や自動保存のあとにも同じ画面をもう一度描くので、「render が呼ばれた」を
  // 画面遷移と見なすと、出したばかりの報酬の通知をその場で消してしまう。
  var paintedScreenKey = null;
  var cafeReturnReview = null;   // カフェの「📚 学習」で帰る復習（寄り道でなければ null）
  var editors = {};        // 問題ID -> エディタ（1レッスンに複数問あるので複数持つ）
  // 自動保存を待っている下書き。キーは「レッスンID#問題番号」。問題番号だけにすると、
  // 隣のレッスンの1問目を打ち始めたときに、前のレッスンの1問目の保存を取り消してしまう。
  var pendingSaves = {};
  var saveProblem = '';    // 下書きをサーバへ渡せていない理由（渡せていれば空）
  var busyTask = null;     // 実行・採点中の問題（{at, label, who}。同時に走らせない → setBusy）
  var sideExpanded = {};   // サイドバーで開いている章のID（既定は全部たたむ）
  var sideScrolledFor = null; // サイドバーのスクロールを合わせた単元のID（同じ単元なら動かさない）
  var sideQuery = '';      // サイドバーの検索語（空なら章の一覧を出す）
  var sideHitIndex = -1;   // 検索結果でキーボードが選んでいる行（-1 は未選択）
  var searchIndex = null;  // 検索用の索引。setState で捨て、最初の検索で作る
  var SIDE_HIT_LIMIT = 40; // 検索結果に並べる上限。残りは件数だけ知らせる
  var activePartId = null; // メニューで表示中の大区分（Java基礎編 / Web・Jakarta EE編など）
  var otherPartsOpen = false; // ホームで、ルートに入っていない編を開いているか
  var selectedChapterByPart = {}; // ホームの編ごとに、最後に見ていた章を覚える
  var onboardingTour = null;  // 画面に重ねている案内（最初の案内かカフェの案内）。出していなければ null
  var onboardingTourStep = 0; // その案内の現在位置
  var cafeTourWanted = false; // 設定から「カフェの案内」を選び、店に入って始まるのを待っている間だけ true

  // 右上通知。同時に複数の成果が発生しても上書きせず、読める時間を確保して順番に出す。
  var notificationQueue = [];
  var activeNotification = null;
  var notificationTimer = null;
  var notificationStartedAt = 0;
  var notificationRemainingMs = 0;
  var confettiTimer = null; // 降り終わった紙吹雪をDOMから片付けるまでの待ち

  // 獲得したコインの控え。通知は数秒で消えるので、ヘッダのコインから読み返せるようにする。
  var COIN_LOG_KEY = 'jq-coin-log';
  var COIN_LOG_LIMIT = 40;  // 古いぶんから捨てる。読み返したいのは直近だけ
  var coinLog = null;       // 最初に必要になったときだけ localStorage から読む

  // 復習モード。解いている途中のセットは localStorage にも控える（→ saveReviewRun）
  var reviewSession = null; // { items: [{kind, lessonId, taskId/index}], position,
                            //   queue: 問題だけ, quizQueue: クイズだけ, cleared, clearedKeys,
                            //   answers: {"lessonId#taskId": {code/files, result}},
                            //   quizAnswers: {"lessonId#index": {choice, correct, answer, explanation}},
                            //   earnedCash: セット内で獲得したコイン合計 }
  var reviewTaskId = null;  // 復習で開いている問題ID（レッスンIDは currentId）
  /*
   * 復習で開いている確認クイズの番号（0から数える。レッスンIDは currentId）。
   *
   * <b>クイズも問題と同じ扱いにするための控えである。</b>以前のクイズ項目は自分のURLを
   * 持たず、`renderReviewQuiz` を復習ホームの上へ直接塗っていた（＝ `currentView` は
   * `'review'` のまま）。そのため
   *   ・ブラウザの戻るが復習の外へ出てしまう（現在地が復習ホームのままなので）
   *   ・`render()` を通らないので、カフェから帰るときにヘッダの体裁を手で直す必要があった
   *   ・同じ `'#review'` を入れても描き直せない
   * という差が問題との間にあった（2026-09-02・利用者の指摘）。
   */
  var reviewQuizIndex = null;
  var reviewFilter = 'all'; // 復習の状態での絞り込み（all / weak / bookmark）
  /*
   * 復習の種類での絞り込み（all / task / quiz）。
   *
   * <b>状態（苦手・ブックマーク）とは別の軸にしてある。</b>1列のタブへ「問題」「クイズ」を
   * 足すと「苦手なクイズだけ」が選べなくなる ―― どちらも「いま何を解きたいか」を決める
   * 独立した条件なので、掛け合わせられる形にした（2026-09-02・利用者の要望）。
   *
   * この軸は<b>一覧と今回のセットの両方に効く</b>。一覧だけの絞り込みにすると、
   * 「クイズ」を選んでからボタンを押したときに問題が出てきてしまう。
   */
  var reviewKind = 'all';
  /*
   * 一覧の並び順（set / lesson / weak）と、いま見ているページ。
   *
   * <b>既定は「復習セットの順」</b>＝そろそろ確認したいものが上に来る並びで、
   * セットに入る項目を選ぶときの優先順と同じである（→ {@link sortReviewPool}）。
   * 教材の順（第1章から）を既定にしていたが、一覧から1項目選ぶときに見たいのは
   * 「次に何をやるべきか」なので、出題と同じ並びへ寄せた（2026-09-02・利用者の依頼）。
   *
   * <b>並び順は一覧だけに効く。</b>出題（1セット）の順は忘却曲線で決まっていて、
   * ここを変えても動かない ―― 動かすと「教材の順」を選んだ人が第1章から順に
   * 復習することになり、期限が来た項目が後回しになる。並べ替えたいのは
   * 「自分で1項目を選ぶとき」なので、効く範囲を一覧に閉じてある。
   *
   * ページは覚えておく（localStorage には残さない）。項目を開いて戻ってきたときに
   * 1ページ目へ戻ると、50件を超える人は毎回そこまで送り直すことになる。
   */
  var reviewSort = 'set';
  var reviewPage = 0;
  /** 一覧の1ページに出す件数。 */
  var REVIEW_PAGE_SIZE = 50;
  var reviewJustFinished = false; // 終了直後だけ、次のセット用に reviewRun を引き継ぐ
  var reviewRun = null;     // 続けて重ねたセットの出題済み項目（→ startReviewRun）
  var REVIEW_RUN_KEY = 'jq-review-run'; // 途中のセットの控え（→ saveReviewRun）

  /**
   * 1セットの問題数。
   *
   * 以前は10問だった。1問が数分かかるので、始める前に身構える重さになっていた。
   * 短いセットにして、復習ホームから次のセットを足せるようにすると、やめる場所を自分で選べる。
   * 解ける総量を減らしたのではなく、区切りを細かくしただけ（何セットでも続けられる）。
   */
  var REVIEW_SESSION_SIZE = 4;
  /**
   * 1セットで、問題のあとに続けて出すクイズの数。
   *
   * 📣の解放は「異なるクイズへ連続正解」なので、1回で必要な問数を出すと1セットで取れてしまう
   * （しきい値はサーバの `quizStreakGoal`）。問題より少なくしてあるのは、セット全体を短く
   * 保つほうが次のセットへ進みやすく、クイズは数秒で終わるぶん、1セットに詰めるより
   * 回数を重ねたほうが効くため。
   *
   * ここに届くのは「期限が来たクイズ」だけなので、実際に出る数はこれより少ない日もある。
   * 逆に、期限が来た問題が {@link REVIEW_SESSION_SIZE} に足りない日は、空いた枠のぶんだけ
   * 増える（→ {@link reviewQuizLimit}）。それでも1セットは2つの合計（7項目）を超えないので、
   * 📣のしきい値（8問）には1セットで届かない。
   */
  var REVIEW_QUIZ_SESSION_SIZE = 3;
  var cafePanel = null;     // カフェで開いている画面: equipment / decor / look / network / items / record（閉じていれば null）
  var cafeDecorBusy = false;   // 飾りの購入・付け替えの応答待ち
  var cafeLookSlot = 'shop';   // 「模様替え」で選んでいる場所（shop か設備の系統）
  var cafeLookBusy = false;    // 見た目の変更の応答待ち
  var cafeTrying = false;      // 店を固定している人に、開店したばかりの新しい店を見せているか
  var cafeInside = true;    // カフェで見ているのは店内か（false なら店の外）
  var cafeWalkingIn = false; // カフェに入った直後、まだ外観が映っている間だけ true
  var cafePassiveTimer = null;
  var cafePassiveSessionId = null;
  var cafePassiveBusy = false;
  var cafeItemsSeenBusy = false;
  var cafeNewItemIds = {};     // アイテム画面を開いたときに未読だった品。開いている間は再描画でも NEW を残す
  var cafeItemsFreshOpen = false;
  var cafeSynergyCelebrated = null;   // セットボーナス達成直後のバナー演出用（{ rank, before, after }）
  var CAFE_PASSIVE_INTERVAL_MS = 2500;
  // コインは上の間隔で入るが、入るたびに見せると出っぱなしでうるさい。ためておいて、1分ごとにまとめて見せる
  var CAFE_GAIN_SHOW_MS = 60000;
  var cafeGainPending = 0;     // カフェを見ている間に入った自動売上のうち、まだ見せていないぶん
  var cafeGainShownAt = 0;
  var cafeLastGuestAt = 0;
  var CAFE_STILL_GUEST_MS = 45000;   // 絵が動かない設定のとき、お客さんが1人来たことにする間隔

  // 店舗シーンの絵を載せる要素。カフェ画面を描き直すたびに作り直すのではなく、
  // 一度作ったものを使い回して新しい置き場所へ移し替える。
  // 設備を1つ買うたびに絵が作り直されると、湯気や電飾のアニメーションが
  // そのたびに頭へ戻ってしまい、画面がちらついて見えるため。
  var cafeSceneNode = null;
  /** 最後にカフェ画面で見た店のランク。次に開いたときの建て替え演出に使う。 */
  var CAFE_SEEN_LEVEL_KEY = 'jq-cafe-seen-level';
  var CROWN_ITEM = 'meister_crown';
  var THANKS_READ_KEY = 'jq-thanks-read';   // 全問制覇の手紙を、もう見せたか
  var thanksDue = false;                    // いまの1問で全問制覇した。お祝いを出すまでの印

  // ---------------------------------------------------------------- 通信

  function api(path, payload) {
    var options = payload === undefined
      ? { method: 'GET' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        };
    return fetch('/api/' + path, options).then(function (res) {
      // 応答がJSONでないこともある（サーバが落ちた、間にプロキシが挟まった、など）。
      // res.json() をそのまま信じると、そこで出た構文エラーがそのまま画面へ出て
      // 「Unexpected token」のような、利用者に何もできないメッセージになる。
      // 本文を文字列で受けてから解釈し、読めなければ状態コードで案内する。
      return res.text().then(function (body) {
        var data = null;
        try { data = body ? JSON.parse(body) : null; } catch (e) { data = null; }
        if (!res.ok) {
          throw new Error((data && data.error)
            || ('通信に失敗しました (' + res.status + ')'), { cause: res.status });
        }
        if (data === null) {
          throw new Error('サーバの応答を読めませんでした (' + res.status + ')');
        }
        return data;
      });
    });
  }

  // ------------------------------------------------------- state のとり回し

  /**
   * state を差し替え、レッスンIDから引くための索引を作り直す。
   *
   * 索引を持たないと、レッスン1件を引くたびに全章・全レッスンを走査することになる。
   * サイドバーは253レッスンぶんの行を毎回作り、その各行が `displayLessonId` から
   * `chapterOf` を呼ぶので、1回の描画で数万回の走査になっていた。
   * state が変わるのは読み込み時とリセット時だけなので、そのときに1回作れば足りる。
   */
  function setState(data) {
    state = data;
    renderSaveAlert();
    lessonIndex = {};
    chapterOfLesson = {};
    chapterIndex = {};
    lessonList = [];
    lessonNumber = {};
    lessonOrder = {};
    searchIndex = null;   // 教材が入れ替わったので、次の検索で作り直す
    state.chapters.forEach(function (ch) {
      chapterIndex[ch.id] = ch;
      // 章のidは大半が `chNN` だが、`34` のように数字だけのものが5章ある。
      // `localizeChapterReferences` は `第NN章` から `chNN` を組み立てて引くので、
      // 別名を入れておかないと**内部番号がそのまま画面に出る**（第34章 → 実際は第3章）。
      var digits = String(ch.id).replace(/\D/g, '');
      if (digits) {
        var alias = 'ch' + (digits.length < 2 ? '0' + digits : digits);
        if (!chapterIndex[alias]) { chapterIndex[alias] = ch; }
      }
      // 画面の番号は**章の中の位置**から振り直す。IDの番号をそのまま出すと、
      // 章を分けたところで `4-1 4-2 4-3 4-6` のように飛んで見える（IDは進捗ファイルの
      // 互換のため変えられない）。事前確認は章クリアの対象外なので `-0` のまま見せ、
      // 本編の番号には数えない。
      var shownNumber = 0;
      ch.lessons.forEach(function (l) {
        lessonIndex[l.id] = l;
        chapterOfLesson[l.id] = ch;
        lessonOrder[l.id] = lessonList.length;
        lessonList.push(l);
        lessonNumber[l.id] = l.type === 'preflight' ? 0 : ++shownNumber;
      });
    });
  }

  /**
   * 全レッスンを出題順に並べたもの。
   *
   * 毎回作り直さず {@code setState} で作った配列をそのまま返す。
   * <b>戻り値を書き換えないこと</b>（索引と同じ配列なので、並べ替えたり
   * 要素を足すと他の参照も一緒に狂う）。並べ替えたいときは `slice()` で写す。
   */
  function allLessons() {
    return lessonList;
  }

  function findLesson(id) {
    return lessonIndex[id] || null;
  }

  function chapterOf(id) {
    return chapterOfLesson[id] || null;
  }

  /** manifestで定義した大区分。古いstateに対しては全章を1区分として扱う。 */
  function curriculumParts() {
    if (state.parts && state.parts.length) { return state.parts; }
    return [{
      id: 'main', title: 'カリキュラム', subtitle: '', emoji: '📚',
      chapterIds: state.chapters.map(function (ch) { return ch.id; })
    }];
  }

  function partOfChapter(chapter) {
    var found = null;
    curriculumParts().forEach(function (part) {
      if (part.chapterIds.indexOf(chapter.id) >= 0) { found = part; }
    });
    return found;
  }

  function chaptersOfPart(part) {
    return state.chapters.filter(function (ch) { return part.chapterIds.indexOf(ch.id) >= 0; });
  }

  /** 章番号は編ごとに1から振る。古いstateでは従来の通し番号へ戻す。 */
  function displayChapterNumber(chapter) {
    return chapter.partNumber || chapter.number;
  }

  /**
   * 保存用ID（21-1など）は変えず、画面では編内の番号（1-1など）を見せる。
   *
   * 前半（章）は編内番号へ、<b>後半（レッスン）は章の中の位置へ</b>読み替える。
   * 章を分けたときレッスンIDは変えない方針なので、IDの番号をそのまま出すと
   * `4-1 4-2 4-3 4-6` のように画面で番号が飛び、学習者には抜けているように見える。
   * 番号は `setState` で作った索引から引く（サイドバーが全レッスンぶん呼ぶため）。
   */
  function displayLessonId(lesson) {
    var chapter = chapterOf(lesson.id);
    var dash = lesson.id.indexOf('-');
    if (!chapter || dash < 0) { return lesson.id; }
    var number = lessonNumber.hasOwnProperty(lesson.id)
      ? lessonNumber[lesson.id]
      : lesson.id.substring(dash + 1);
    return displayChapterNumber(chapter) + '-' + number;
  }

  function chapterById(id) {
    return chapterIndex[id] || null;
  }

  /**
   * 教材に書かれた章番号を、画面の表示番号へ読み替える。
   *
   * 教材は `第43章` のようにファイル名の番号（content/ch43-*.json）で参照を書く。
   * 一方で画面の章番号は編ごとに1から振り直すので、そのまま出すと存在しない番号に
   * なってしまう（基礎編に「第43章」は無い）。ここでファイル名から実際の章を引き、
   * その章の表示番号へ直す。別の編を指しているときだけ編名を前に付ける
   * （同じ編の中では番号だけで足りるし、毎回編名が付くと読みにくい）。
   *
   * 対応する章が無い番号は、読み替えずそのまま残す（誤った番号を作らないため）。
   *
   * @param from どの章から見た番号として書くか。省略すると開いているレッスンの章。
   *             サイドバーの検索結果は開いているレッスンと関係ない章の文を引用するので、
   *             そこでは引用元の章を渡す（{@link describeHit}）
   */
  function localizeChapterReferences(text, from) {
    var here = from || (currentId && chapterOf(currentId));
    if (!here) { return text; }
    return String(text || '').replace(/第(\d+)章/g, function (whole, rawNumber) {
      var target = chapterById('ch' + (rawNumber.length < 2 ? '0' + rawNumber : rawNumber));
      if (!target) { return whole; }
      var shown = '第' + displayChapterNumber(target) + '章';
      if (target.partId === here.partId) { return shown; }
      var part = partOfChapter(target);
      return part ? part.title + ' ' + shown : shown;
    });
  }

  // 教材が書くレッスン参照（`13-5` `46-5#4` など）。前後に英数字・ドット・`[` `]` が
  // 付くものは対象外にする（`postgres:16-alpine` や 正規表現の `[1-4]` を拾わないため）。
  // 先読みだけでは前を見られないので、直前の1文字を捕まえてそのまま書き戻す。
  var LESSON_REF = /(^|[^\w.[-])(\d{1,2})-(\d{1,2})(#\d+)?(?![\w.\]-])/g;

  /**
   * 教材に書かれたレッスン番号を、画面の表示番号へ読み替える。
   *
   * `localizeChapterReferences` と対になる処理。教材は `13-5` のように内部IDで
   * レッスンを指すが、画面の番号は章ごとに振り直すので、そのまま出すと別の
   * レッスンを指してしまう（`13-5` は画面では `14-5`）。
   *
   * <b>コードブロックの中は読み替えない。</b> 二重ループの出力例が
   * `1-1 1-2 2-1 …` のようにレッスンIDと同じ形をしていて、これは番号ではない。
   * 解決できないものは、誤った番号を作らないためそのまま残す。
   */
  function localizeLessonReferences(text) {
    var here = currentId && chapterOf(currentId);
    if (!here) { return text; }
    return outsideCodeBlocks(String(text || ''), function (chunk) {
      return chunk.replace(LESSON_REF, function (whole, before, chapterPart, lessonPart, taskPart) {
        var id = chapterPart + '-' + lessonPart;
        var chapter = chapterOf(id);
        if (!chapter || !lessonNumber.hasOwnProperty(id)) { return whole; }
        var shown = displayChapterNumber(chapter) + '-' + lessonNumber[id] + (taskPart || '');
        if (chapter.partId === here.partId) { return before + shown; }
        var part = partOfChapter(chapter);
        return before + (part ? part.title + ' ' + shown : shown);
      });
    });
  }

  /** ```で囲んだ範囲を素通しし、それ以外だけを変換する。 */
  function outsideCodeBlocks(text, transform) {
    var parts = text.split(/(```[\s\S]*?```)/);
    for (var i = 0; i < parts.length; i += 2) {
      parts[i] = transform(parts[i]);
    }
    return parts.join('');
  }

  function renderMarkdown(text) {
    return md(localizeLessonReferences(localizeChapterReferences(text)));
  }

  function partProgress(part) {
    var chapters = chaptersOfPart(part);
    return chapters.reduce(function (result, ch) {
      result.cleared += ch.clearedCount;
      result.total += ch.taskCount;
      return result;
    }, { cleared: 0, total: 0 });
  }

  /** 全レッスンの全問題を平らに並べたもの（★の分母や集計に使う）。 */
  function allTasks() {
    var list = [];
    allLessons().forEach(function (l) {
      l.tasks.forEach(function (t) { list.push(t); });
    });
    return list;
  }

  function findTask(lesson, taskId) {
    var found = null;
    lesson.tasks.forEach(function (t) { if (t.id === taskId) { found = t; } });
    return found;
  }

  /**
   * 次のレッスン。ルートの中にいるあいだは、ルートに入っていない編を飛ばす。
   * ルートの最後まで来た人と、ルートの外のレッスンを開いている人は、教材の順に進む。
   */
  function nextLesson(id) {
    var after = function (lessons) {
      var at = lessons.findIndex(function (lesson) { return lesson.id === id; });
      return at < 0 ? null : lessons[at + 1] || null;
    };
    return after(routeLessons(activeRoute())) || after(allLessons());
  }

  /**
   * ルートの中のレッスンから、ルートの外のレッスンへ出てしまうか。
   * サーバが返す「次の章」は教材の順だけで決まり、ルートを知らないので、進む前に確かめる。
   */
  function leavesRoute(fromId, toId) {
    var lessons = routeLessons(activeRoute());
    return lessons.indexOf(findLesson(fromId)) >= 0 && lessons.indexOf(findLesson(toId)) < 0;
  }

  /**
   * まだやることが残っているレッスンか。
   * 事前確認は★の対象外で「クリア済み」にならないので、章に手を付けていないときだけ残りとみなす
   * （そうしないと、先の章へ進んだあとも「続ける」がずっと事前確認を指す）。
   */
  function lessonPending(lesson) {
    if (lesson.type !== 'preflight') { return !lesson.cleared; }
    return !chapterOf(lesson.id).clearedCount && !preflightRecentlyReady(lesson.id);
  }

  /**
   * ルートの中で、次にやるレッスン。ルートを終えていれば null。
   * 途中の章から入るルートでは、飛ばした手前の章は入口から先を終えたあとに回す。
   */
  function routeTodo() {
    var route = activeRoute();
    var lessons = routeLessons(route);
    var start = Math.max(0, lessons.findIndex(function (lesson) { return lesson.id === route.startLesson; }));
    return lessons.slice(start).concat(lessons.slice(0, start))
      .find(lessonPending) || null;
  }

  /** 次にやるレッスン。ルートを終えていれば教材全体で未クリアの先頭、全部終わっていれば最後のレッスン。 */
  function firstTodo() {
    var todo = routeTodo();
    if (todo) { return todo.id; }
    var lessons = allLessons();
    for (var i = 0; i < lessons.length; i++) {
      if (lessonPending(lessons[i])) { return lessons[i].id; }
    }
    return lessons.length ? lessons[lessons.length - 1].id : null;
  }

  /**
   * 「続ける」で開くレッスン。
   * 前回いた場所がまだ未クリアならそこへ戻す（中断したところから再開できるように）。
   * すでにクリア済みか、いまのルートに入っていないなら、次にやるべきレッスンへ進める
   * （ルートを変えたのに前のルートの続きを勧めないため）。
   */
  function resumeTarget() {
    var saved = null;
    try { saved = localStorage.getItem('jq-last-lesson'); } catch (e) { /* 使えなくても困らない */ }
    var lesson = saved && findLesson(saved);
    if (lesson && lessonPending(lesson) && routeLessons(activeRoute()).indexOf(lesson) >= 0) { return saved; }
    return firstTodo();
  }

  /**
   * サイドバーで目印を付け、そこまでスクロールする単元のID。
   *
   * レッスンや復習を開いている間はそれ自身。ホームやカフェを見ている間は、
   * 最後に開いた単元を指し続ける（そこまでスクロールした状態を保つ）。
   * 「続ける」の行き先（resumeTarget）とは分けている。あちらはクリア済みなら
   * 次の単元へ進めるが、ここは最後にいた場所そのものを指したいため。
   */
  function sidebarFocusId() {
    if (currentId) { return currentId; }
    var saved = null;
    try { saved = localStorage.getItem('jq-last-lesson'); } catch (e) { /* 使えなくても困らない */ }
    if (saved && findLesson(saved)) { return saved; }
    return resumeTarget();   // この端末で一度も開いていないときの寄せ先
  }

  /**
   * 提出・クイズ回答の応答に入っている差分を、手元の state に上書きする。
   *
   * サーバはカリキュラム全体（解説やサンプル込みで3MB以上）を返さず、
   * 変わったところ＝提出した問題のレッスンとその章、それに進捗の集計だけを返す。
   * 解説文などは最初の /api/state で受け取ったものをそのまま使い続ける。
   *
   * 差分に入っていないものは触らない（id で引き当てて、来た項目だけ上書きする）。
   * サーバが送る範囲を絞っても、ここは書き換えなくてよいようにしてある。
   */
  function applyDelta(delta) {
    if (!delta) { return []; }
    var unlockedItems = [];
    if (delta.progress) {
      var prevCafe = state && state.progress && state.progress.cafe;
      var prevIds = null;
      if (prevCafe && delta.progress.cafe) {
        prevIds = {};
        (prevCafe.items || []).forEach(function (item) { prevIds[item.id] = true; });
        if (delta.progress.cafe.allCleared && !prevCafe.allCleared) { thanksDue = true; }
      }
      state.progress = delta.progress;
      renderSaveAlert();
      if (prevIds) {
        (cafeState().items || []).forEach(function (item) {
          if (!prevIds[item.id] && !item.owned) {
            unlockedItems.push(item);
            if (cafePanel === 'items') { cafeNewItemIds[item.id] = true; }
          }
        });
      }
    }
    if (typeof delta.quizCorrect === 'number') { state.quizCorrect = delta.quizCorrect; }

    var chapterUpdates = {};
    (delta.chapters || []).forEach(function (c) { chapterUpdates[c.id] = c; });
    state.chapters.forEach(function (ch) {
      var u = chapterUpdates[ch.id];
      if (u) {
        ch.cleared = u.cleared;
        ch.clearedCount = u.clearedCount;
        // 3層の到達状況。数え方はサーバーにしかないので、来た値をそのまま入れ替える
        if (u.layers) { ch.layers = u.layers; }
        if (u.rubric) { ch.rubric = u.rubric; }
      }
    });

    var lessonUpdates = {};
    (delta.lessons || []).forEach(function (l) { lessonUpdates[l.id] = l; });
    allLessons().forEach(function (l) {
      var u = lessonUpdates[l.id];
      if (u) {
        l.cleared = u.cleared;
        l.clearedCount = u.clearedCount;
      }
    });

    // ★・通過ケース数・ヒント開示数・復習の苦手度は問題ごとに持っている
    var taskUpdates = {};
    (delta.tasks || []).forEach(function (t) { taskUpdates[t.lessonId + '#' + t.taskId] = t; });
    allLessons().forEach(function (l) {
      l.tasks.forEach(function (t) {
        var u = taskUpdates[l.id + '#' + t.id];
        if (u) {
          t.cleared = u.cleared;
          t.passedCount = u.passedCount;
          t.hintsRevealed = u.hintsRevealed;
          t.solutionUnlocked = u.solutionUnlocked;
          t.bookmarked = u.bookmarked;
          t.reviewWeight = u.reviewWeight;
          // 期限とレベルも入れ替える。ここを入れていなかったので、復習で通した問題の
          // 間隔が伸びたことが、画面を再読み込みするまで復習一覧に出なかった
          // （未クリアの問題では3つとも来ない。reviewCandidates が未定義を0として扱う）
          t.reviewLevel = u.reviewLevel;
          t.reviewDue = u.reviewDue;
          t.reviewDueDays = u.reviewDueDays;
          t.reviewCleanRun = u.reviewCleanRun;
          t.reviewFastTrack = u.reviewFastTrack;
        }
      });
    });

    // 差分の対象になったレッスンだけ、クイズの回答状況も更新する
    if (delta.lessonId) {
      var target = findLesson(delta.lessonId);
      if (target && delta.quizResults) { target.quizResults = delta.quizResults; }
    }
    return unlockedItems;
  }

  function sumValues(obj) {
    var total = 0;
    Object.keys(obj || {}).forEach(function (k) { total += obj[k]; });
    return total;
  }

  function cafeState() {
    return state.progress.cafe || {
      cash: 0, cups: 0, cupPrice: 1, bonusPercent: 0, salesBonusPercent: 0, comfortPercent: 0, comfortPercentPerDecor: 0,
      reviewBonusPercent: 0, reviewRewardPercent: 50,
      reviewEarlyRewardPercent: 12, reviewEarlyRewardPerDay: 6, reviewEarlyRewardLeft: 6,
      extraCups: 0, chapterBonusPercent: 0,
      quizTipPercent: 0, clearedChapters: 0, brandMultiplierBasisPoints: 10000,
      reviewBrandBasisPoints: 0, reviewedTasks: 0, reviewedTaskPercent: 0,
      minEquipmentRank: 0, synergyMultiplierBasisPoints: 10000,
      nextSynergyRank: 2, nextSynergyMultiplierBasisPoints: 11500,
      nextSynergyMissingTracks: 5,
      rushOwned: false, rushCharge: 0, rushTriggerTasks: 3, rushRemaining: 0, rushMultiplierPercent: 250,
      vipOwned: false, vipChancePerMille: 0, comboOwned: false, comboNextIn: 0, reviewHits: null,
      reviewBoostReady: false, luckyChancePercent: 0, luckyChainPercent: 0,
      investmentBonusPercent: 0,
      equipmentDiscountPercent: 0,
      storeCount: 1, effectiveStores: 1, maxStores: 2048, nextStoreGain: 1, nextStoreCount: 2,
      storeLimit: 1, nextStoreUnlockStars: 4,
      expansionCost: null, lifetimeCash: 0, ownedItems: [], items: [], lockedItems: [],
      totalItemCount: 25,
      investmentLevel: 0, endgameInvestment: null,
      unseenItemCount: 0,
      ownedUpgrades: [], upgrades: [], ownedAutomation: [], automation: [],
      passiveCashPerMinute: 0, passiveRateBasisPoints: 0,
      passiveCashCap: 0, passiveCashRemaining: 0
    };
  }


  /** 最初の出店枠（現行は★4）が解放されるまで、店舗経営は画面に出さない。 */
  function cafeNetworkUnlocked() {
    var cafe = cafeState();
    return Number(cafe.storeCount || 1) > 1 || Number(cafe.storeLimit || 1) > 1;
  }

  function numberText(value) {
    return Number(value || 0).toLocaleString('ja-JP');
  }

  /** 億・兆・京・垓・秭…まで膨らむカフェ数値を、どの環境でも崩れず読める形にする。 */
  function cafeNumberText(value) {
    var number = Number(value || 0);
    var abs = Math.abs(number);
    if (abs < 100000000) { return numberText(number); }
    var units = [
      { v: 1e32, s: '溝' },
      { v: 1e28, s: '穣' },
      { v: 1e24, s: '秭' },
      { v: 1e20, s: '垓' },
      { v: 1e16, s: '京' },
      { v: 1e12, s: '兆' },
      { v: 1e8,  s: '億' }
    ];
    for (var i = 0; i < units.length; i++) {
      if (abs >= units[i].v) {
        var scaled = number / units[i].v;
        var digits = Math.abs(scaled) >= 100 ? 1 : 2;
        return scaled.toLocaleString('ja-JP', {
          minimumFractionDigits: 0,
          maximumFractionDigits: digits
        }) + units[i].s;
      }
    }
    return numberText(number);
  }

  /** 狭い枠に出す数。1万以上を「163.4万」のように丸める（買い物の値段には使わない）。 */
  function cafeShortText(value) {
    var number = Number(value || 0);
    if (Math.abs(number) < 10000 || Math.abs(number) >= 100000000) { return cafeNumberText(number); }
    return (Math.floor(number / 1000) / 10).toLocaleString('ja-JP', { maximumFractionDigits: 1 }) + '万';
  }

  /**
   * 「12,345コイン / 分」のような単位表記。
   * 単位は途中で改行させず、幅が足りないときだけ数値との間で折り返す。
   */
  function perMinuteText(amount, unit) {
    return amount + '<span class="per-minute-unit">' + (unit || '') + ' / 分</span>';
  }

  function multiplierText(basisPoints) {
    return (Number(basisPoints || 10000) / 10000).toLocaleString('ja-JP', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  /**
   * ブランド倍率が伸びた幅を「これから何%多く受け取れるか」に直す。
   *
   * 倍率の差（例 ×1.34 → ×1.51）をそのまま出しても増減の実感に結びつかないので、
   * 前の倍率を基準にした割合で見せる。10%以上は整数にする（隣に出す倍率は小数2桁に丸めて
   * あるので、細かく出しても見えている倍率からの計算とは合わない）。
   * 基準が0や下がった場合は空文字を返し、呼び出し側が行そのものを出さない。
   */
  function brandGainPercentText(before, after) {
    if (!(before > 0) || !(after > before)) { return ''; }
    var gain = (after / before - 1) * 100;
    return gain.toLocaleString('ja-JP', {
      minimumFractionDigits: 0,
      maximumFractionDigits: gain < 10 ? 1 : 0
    });
  }

  /** ★の進行から決まる店の外観。最後の段階だけ上限なし。 */
  function cafeLevel() {
    var cafe = cafeState();
    return {
      level: cafe.level || 1,
      title: cafe.levelTitle || '屋台カフェ',
      threshold: cafe.levelThreshold || 0,
      next: cafe.nextLevelStars == null ? null : cafe.nextLevelStars,
      cupsPerOrder: cafe.cupsPerOrder || 500
    };
  }

  /** 公開中の問題のうち、まだ解いていない数。 */
  function tasksLeft() {
    return state.chapters.reduce(function (sum, ch) { return sum + Math.max(0, ch.taskCount - ch.clearedCount); }, 0);
  }

  // ------------------------------------------------------------ ヘッダ描画

  function renderHeader() {
    var stars = state.progress.starCount;
    document.querySelector('#statStars b').textContent = stars;
    document.querySelector('#statStreak b').textContent = state.progress.streak;
    document.querySelector('#statCafe b').textContent = cafeNumberText(cafeState().cash);
    paintCoinLog();   // 開いていれば残高と今日の合計をそろえる（閉じていれば何もしない）

    var learningBtn = document.getElementById('learningBtn');
    var cafeBtn = document.getElementById('cafeBtn');
    var reviewNavBtn = document.getElementById('reviewNavBtn');
    var reviewNavBadge = document.getElementById('reviewNavBadge');
    var due = reviewDueSummary();
    var section = currentView === 'cafe' ? 'cafe'
      : (currentView === 'review' || isReviewing() ? 'review' : 'learning');
    [[learningBtn, 'learning'], [reviewNavBtn, 'review'], [cafeBtn, 'cafe']]
      .forEach(function (pair) {
        pair[0].classList.toggle('active', pair[1] === section);
        pair[0].setAttribute('aria-current', pair[1] === section ? 'page' : 'false');
      });
    if (reviewNavBadge) {
      reviewNavBadge.hidden = due.total === 0;
      reviewNavBadge.textContent = due.total > 99 ? '99+' : String(due.total);
    }
    reviewNavBtn.classList.toggle('has-due', due.total > 0);
    reviewNavBtn.setAttribute('aria-label', due.total > 0 ? '復習（要復習 ' + due.total + '件）' : '復習');
    var newItems = Number(cafeState().unseenItemCount || 0) > 0;
    cafeBtn.classList.toggle('has-notification', newItems);
    cafeBtn.setAttribute('aria-label', newItems ? 'カフェ（新しいアイテムがあります）' : 'カフェ');
    renderLessonBar();
    // 「学習」の行き先は場面で変わる（解いている途中で寄り道したならそのレッスンへ）ので、
    // 押す前に分かるよう説明も合わせる。
    learningBtn.title = learningReturnLessonId() || learningReturnReview()
      ? '解いていた問題に戻る' : '学習ホームに戻る';
  }

  // ---------------------------------------------------- サイドバーの検索

  /**
   * 検索用の索引。レッスン1件につき1エントリ。
   *
   * 教材の全文（解説・サンプル・課題文）は起動時の {@code /api/state} で手元に来ているので、
   * 検索はサーバへ行かずに済む。ただし本文は全部で3MB以上あり、打鍵ごとに小文字へ
   * 直していては間に合わない。小文字にした干し草をここで1回だけ作って持つ。
   *
   * 段（レッスン名 → 章名 → 到達目標 → 本文）に分けてあるのは、照合の優先順が
   * そのまま結果の並びになるためである（{@link searchLessons}）。
   *
   * レッスン名に表示IDを混ぜていないのは、混ぜると `6-1` が `16-1` `26-1` にも
   * 当たってしまうため。番号は {@link matchesLessonId} が番号の形の語だけで照合する。
   *
   * 照合するのは<b>画面に出る番号だけ</b>で、保存用ID（`6-2`）は入れない。番号は編ごとに
   * 振り直すので両方入れると、`6-2` と打った人に `7-2` と書かれた行が混ざって出てしまう。
   *
   * 模範解答・ヒント・クイズの解説は入れない。当たった箇所の抜粋を出す作りなので、
   * 入れると探しただけで答えが見えてしまう（模範解答とヒントはそもそも state に載っていない）。
   */
  function buildSearchIndex() {
    var entries = [];
    state.chapters.forEach(function (ch) {
      var objectiveText = {};
      (ch.objectives || []).forEach(function (o) { objectiveText[o.id] = o.text || ''; });
      var chapterName = '第' + displayChapterNumber(ch) + '章 ' + ch.title
        + ' ' + (ch.subtitle || '');
      var part = partOfChapter(ch);
      ch.lessons.forEach(function (l) {
        var bodies = [];
        if (l.explanation) { bodies.push({ label: '解説', text: l.explanation }); }
        var taskText = (l.tasks || []).map(function (t) { return t.task || ''; }).join('\n');
        if (taskText.trim()) { bodies.push({ label: '課題', text: taskText }); }
        var sampleText = (l.samples || []).map(function (s) {
          return (s.caption || '') + '\n' + (s.code || '');
        }).join('\n');
        if (sampleText.trim()) { bodies.push({ label: 'サンプル', text: sampleText }); }
        bodies.forEach(function (b) { b.lower = b.text.toLowerCase(); });

        // 章の目標のうち、このレッスンが担うものだけ。章の全目標を入れると
        // 同じ章のレッスンが全部同じ強さで当たってしまう。
        var objectives = (l.objectiveIds || []).map(function (id) {
          return objectiveText[id] || '';
        }).join(' ');

        var shownId = displayLessonId(l);
        entries.push({
          order: entries.length,   // カリキュラム順。同じ段の中の並びに使う
          lesson: l,
          chapter: ch,
          part: part,
          shownId: shownId,
          ids: [shownId.toLowerCase()],
          name: String(l.title || '').toLowerCase(),
          chapterName: chapterName.toLowerCase(),
          objectivesText: objectives,
          objectives: objectives.toLowerCase(),
          bodies: bodies
        });
      });
    });
    return entries;
  }

  /** レッスン番号として扱う語（`6-2` など）。数字だけの語は番号照合に使わない。 */
  var LESSON_ID_TERM = /^\d{1,2}-\d{1,2}$/;
  /**
   * 抜粋で一致箇所の前後に付ける字数。
   * 後ろを長く取るのは、288pxのサイドバーでは2行しか出せないため。前を詰めておけば
   * 当たった語が1行目に残り、そこから読み進める形になる。
   */
  var SNIPPET_LEAD = 12;
  var SNIPPET_TAIL = 44;

  /**
   * 検索語を正規化して語に分ける（空白区切りのAND）。
   *
   * NFKCするのは<b>クエリだけ</b>。教材は半角で書かれているので、IMEで全角のまま
   * 打った `Ａｒｒａｙ` を直すにはこちら側だけで足りる。干し草を正規化すると
   * 字数が動いて、抜粋を切り出す位置がずれてしまう。
   */
  function searchTerms(query) {
    var text = String(query || '');
    if (text.normalize) { text = text.normalize('NFKC'); }
    return text.toLowerCase().trim().split(/\s+/).filter(function (t) { return !!t; });
  }

  function matchesLessonId(entry, term) {
    if (!LESSON_ID_TERM.test(term)) { return false; }
    return entry.ids.some(function (id) { return id.indexOf(term) === 0; });
  }

  /** 本文のどの段に当たったか。当たらなければ null。 */
  function bodyHit(entry, term) {
    for (var i = 0; i < entry.bodies.length; i++) {
      var at = entry.bodies[i].lower.indexOf(term);
      if (at >= 0) { return { body: entry.bodies[i], at: at }; }
    }
    return null;
  }

  /**
   * 全語がそろった最初の段。0 なら一致しない。
   *
   * 段は積み上げていく（レッスン名 → ＋章名 → ＋到達目標 → ＋本文）。こうすると
   * 「配列 合計」のように語が章名と本文へ分かれていても拾えて、なお
   * 「名前で当たったもの」が上に来る。
   */
  function matchTier(entry, terms, deep) {
    var pools = [
      function (term) { return entry.name.indexOf(term) >= 0 || matchesLessonId(entry, term); },
      function (term) { return entry.chapterName.indexOf(term) >= 0; },
      function (term) { return entry.objectives.indexOf(term) >= 0; },
      function (term) { return !!bodyHit(entry, term); }
    ];
    var limit = deep ? pools.length : 3;
    for (var tier = 1; tier <= limit; tier++) {
      var upto = tier;
      var all = terms.every(function (term) {
        for (var i = 0; i < upto; i++) { if (pools[i](term)) { return true; } }
        return false;
      });
      if (all) { return tier; }
    }
    return 0;
  }

  /**
   * 1行ぶんの表示材料。名前や章名で当たった行はそれ自体が見えているので、
   * 抜粋は「レッスン名にも章名にも無かった語」の周りだけを出す。
   */
  function describeHit(entry, terms, tier) {
    var hit = { entry: entry, tier: tier, order: entry.order, label: '', snippet: '' };
    if (tier < 3) { return hit; }
    for (var i = 0; i < terms.length; i++) {
      var term = terms[i];
      if (entry.name.indexOf(term) >= 0 || entry.chapterName.indexOf(term) >= 0) { continue; }
      var at = entry.objectives.indexOf(term);
      if (at >= 0) {
        hit.label = '到達目標';
        hit.snippet = snippetChapterNumbers(
          searchSnippet(entry.objectivesText, at, term), entry.chapter);
        return hit;
      }
      var found = bodyHit(entry, term);
      if (found) {
        hit.label = found.body.label;
        hit.snippet = snippetChapterNumbers(
          searchSnippet(found.body.text, found.at, term), entry.chapter);
        return hit;
      }
    }
    return hit;
  }

  /**
   * 抜粋の中の章番号を、画面の番号へ読み替える。
   *
   * 教材はファイル名の番号（`第16章`）で参照を書くが、画面の番号は編ごとに振り直す。
   * 引用したまま出すと存在しない章を指してしまうので、引用元の章から見た番号に直す。
   *
   * レッスン番号（`13-5`）の読み替えはしない。抜粋はサンプルコードから切ることもあり、
   * コードの中の `1-1` まで書き換えてしまう（本文では ``` で囲まれた範囲を避けているが、
   * 抜粋にはその囲みが残らない）。
   */
  function snippetChapterNumbers(text, chapter) {
    return localizeChapterReferences(text, chapter);
  }

  /**
   * 一致したところの周りを1行に抜き出す。
   *
   * 位置は小文字にした側で数えたものなので、原文と1〜2字ずれることがある
   * （`İ` のように小文字化で長さが変わる字が教材に実在する）。前後に余裕を取って
   * 切るので読めるものになる。ここで位置合わせは要求しない。
   */
  function searchSnippet(text, at, term) {
    var source = String(text || '');
    var from = Math.max(0, at - SNIPPET_LEAD);
    var to = Math.min(source.length, at + term.length + SNIPPET_TAIL);
    var piece = plainSnippetText(source.substring(from, to));
    return (from > 0 ? '…' : '') + piece + (to < source.length ? '…' : '');
  }

  /**
   * 抜粋から書式の記号を落として1行にする。
   *
   * 教材はMarkdownで書いてあるので、そのまま切ると `` ` `` や `**` や引用の `>` が
   * 混ざって読みにくい。落とすのは誤爆しないものだけにする ―
   * 単独の `*` や `_` はコード（`w * h`・`MAX_VALUE`）で使うので触らない。
   * 行頭の記号は改行をつぶす前に落とす（つぶした後では行頭が分からなくなる）。
   */
  function plainSnippetText(text) {
    return String(text || '')
      .replace(/^[ \t]*>+[ \t]?/gm, '')      // 引用の目印
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')  // 見出しの #
      .replace(/\*\*/g, '')                  // 太字（Javaに ** は無い）
      .replace(/`/g, '')                     // コード記法
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * 一致した語だけ `<mark>` で包む。
   *
   * 原文を一致位置で切り分けてから片ごとに {@code esc()} する。HTMLにしてから探すと、
   * エスケープで増えた `&amp;` や `&lt;` の中の文字にも当たってしまう。
   */
  function highlightTerms(text, terms) {
    var source = String(text || '');
    if (!terms || !terms.length) { return esc(source); }
    var lower = source.toLowerCase();
    var html = '';
    var at = 0;
    while (at < source.length) {
      var bestAt = -1;
      var bestLen = 0;
      terms.forEach(function (term) {
        var found = lower.indexOf(term, at);
        if (found < 0) { return; }
        if (bestAt < 0 || found < bestAt || (found === bestAt && term.length > bestLen)) {
          bestAt = found;
          bestLen = term.length;
        }
      });
      if (bestAt < 0) { break; }
      html += esc(source.substring(at, bestAt))
        + '<mark class="side-hit-mark">' + esc(source.substr(bestAt, bestLen)) + '</mark>';
      at = bestAt + bestLen;
    }
    return html + esc(source.substring(at));
  }

  /**
   * 検索の本体。{ terms, hits, total } を返す。
   *
   * 1文字のクエリでは本文まで広げない。「配」のような1字はほぼ全章の解説に出るので、
   * 広げると結果が全レッスンになって役に立たない。
   */
  function searchLessons(query) {
    var terms = searchTerms(query);
    if (!terms.length) { return { terms: terms, hits: [], total: 0 }; }
    if (!searchIndex) { searchIndex = buildSearchIndex(); }
    var deep = terms.join('').length >= 2;
    var hits = [];
    searchIndex.forEach(function (entry) {
      var tier = matchTier(entry, terms, deep);
      if (tier) { hits.push(describeHit(entry, terms, tier)); }
    });
    hits.sort(function (a, b) { return a.tier - b.tier || a.order - b.order; });
    return { terms: terms, hits: hits, total: hits.length };
  }

  function sidebarTree() {
    return document.getElementById('sidebarTree');
  }

  /**
   * 検索欄そのものの見た目。
   *
   * 入力欄の値は打っている本人が持っているので、ずれているときだけ書き戻す
   * （毎回入れ直すと、IMEの変換中に横取りしてしまう）。
   */
  function paintSidebarSearch(result) {
    var input = document.getElementById('sidebarSearch');
    var clear = document.getElementById('sidebarSearchClear');
    var count = document.getElementById('sidebarSearchCount');
    if (!input) { return; }
    if (input.value !== sideQuery) { input.value = sideQuery; }
    input.setAttribute('aria-expanded', sideQuery ? 'true' : 'false');
    if (clear) { clear.hidden = !sideQuery; }
    if (!count) { return; }
    if (!sideQuery || !result) {
      count.hidden = true;
      count.textContent = '';
      return;
    }
    count.hidden = false;
    count.textContent = result.total > SIDE_HIT_LIMIT
      ? '一致 ' + result.total + '件（上から ' + SIDE_HIT_LIMIT + '件）'
      : '一致 ' + result.total + '件';
  }

  /** サイドバーの行頭の印。章の一覧と検索結果で同じ規則を使う。 */
  function lessonMark(lesson) {
    if (lesson.type === 'preflight') { return '⚙'; }
    return lesson.cleared ? '★' : '○';
  }

  /**
   * 検索結果。章の階層はたたんで、当たったレッスンだけを平らに並べる。
   *
   * どこに居るレッスンなのかが分からないと飛べないので、編と章名を必ず添える。
   * レッスン名にも章名にも無い語で当たった行は、当たった箇所の抜粋も出す
   * （出さないと「なぜこの行が出たのか」が分からない）。
   */
  function renderSidebarHits(tree, result) {
    tree.innerHTML = '';
    tree.scrollTop = 0;
    if (!result.total) {
      tree.innerHTML =
        '<div class="side-hits-empty">' +
        '  <p><b>' + esc(sideQuery) + '</b> に一致するレッスンはありません。</p>' +
        '  <p class="side-hits-hint">レッスン名・章名・到達目標・解説・課題文・サンプルから探します。'
          + 'レッスン番号（6-2 など）でも開けます。</p>' +
        '</div>';
      return;
    }

    var shown = result.hits.slice(0, SIDE_HIT_LIMIT);
    if (sideHitIndex >= shown.length) { sideHitIndex = -1; }
    var ul = document.createElement('ul');
    ul.className = 'side-hits';
    ul.id = 'sidebarHits';
    ul.setAttribute('role', 'listbox');
    ul.setAttribute('aria-label', '検索結果');
    shown.forEach(function (hit, i) {
      var l = hit.entry.lesson;
      var active = i === sideHitIndex;
      var li = document.createElement('li');
      li.className = 'side-hit'
        + (l.cleared ? ' side-hit-cleared' : '')
        + (l.id === currentId ? ' side-hit-current' : '')
        + (active ? ' active' : '');
      li.id = 'sidebarHit' + i;
      li.dataset.lesson = l.id;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', active ? 'true' : 'false');
      li.title = lessonTooltip(l);
      li.innerHTML =
        '<span class="side-hit-head">' +
        '<span class="lesson-mark">' + lessonMark(l) + '</span>' +
        '<span class="lesson-id">'
          + highlightTerms(hit.entry.shownId, result.terms) + '</span>' +
        '<span class="side-hit-title" title="' + esc(l.title) + '">' + highlightTerms(l.title, result.terms) + '</span>' +
        '</span>' +
        '<span class="side-hit-where">'
          + (hit.entry.part ? esc(hit.entry.part.emoji + ' ' + hit.entry.part.title) + ' · ' : '')
          + highlightTerms('第' + displayChapterNumber(hit.entry.chapter) + '章 '
              + hit.entry.chapter.title, result.terms)
        + '</span>' +
        (hit.snippet
          ? '<span class="side-hit-snippet">' + esc(hit.label) + '「'
            + highlightTerms(hit.snippet, result.terms) + '」</span>'
          : '');
      li.addEventListener('click', function () { openSideHit(i); });
      ul.appendChild(li);
    });
    tree.appendChild(ul);

    // 上限で切った分は黙って落とさない。件数と、絞る手立てを一緒に出す。
    if (result.total > SIDE_HIT_LIMIT) {
      var more = document.createElement('p');
      more.className = 'side-hits-more';
      more.textContent = 'ほか ' + (result.total - SIDE_HIT_LIMIT)
        + '件。語を足すと絞り込めます（例: 配列 合計）。';
      tree.appendChild(more);
    }
  }

  function sideHitNodes() {
    var tree = sidebarTree();
    return tree ? Array.prototype.slice.call(tree.querySelectorAll('.side-hit')) : [];
  }

  /** 検索結果の選択行を動かす。端は回り込む。 */
  function moveSideHit(step) {
    var nodes = sideHitNodes();
    if (!nodes.length) { return; }
    var at = sideHitIndex < 0
      ? (step > 0 ? 0 : nodes.length - 1)
      : (sideHitIndex + step + nodes.length) % nodes.length;
    sideHitIndex = at;
    nodes.forEach(function (node, i) {
      node.classList.toggle('active', i === at);
      node.setAttribute('aria-selected', i === at ? 'true' : 'false');
    });
    var input = document.getElementById('sidebarSearch');
    if (input) { input.setAttribute('aria-activedescendant', nodes[at].id); }
    if (nodes[at].scrollIntoView) { nodes[at].scrollIntoView({ block: 'nearest' }); }
  }

  /**
   * 検索結果からレッスンを開く。
   *
   * 語は消さずに残す。1つ開いて違ったときに、打ち直さず次の行へ移れるようにするため。
   * 章の一覧へ戻りたいときは × か Esc で戻す。
   */
  function openSideHit(index) {
    var nodes = sideHitNodes();
    var at = index == null ? (sideHitIndex < 0 ? 0 : sideHitIndex) : index;
    var node = nodes[at];
    if (!node) { return; }
    sideHitIndex = at;
    openFromSidebar(node.dataset.lesson);
  }

  /**
   * 一覧や検索結果で選んだレッスンを開く。
   *
   * 狭い画面では一覧が本文の上に重なって場所を取るので、選んだら閉じる。横に並ぶ広い画面では開いたままにする。
   */
  function openFromSidebar(lessonId) {
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) { setSidebarHidden(true); }
    selectLesson(lessonId);
  }

  /** 検索語を変える。空にしたら章の一覧へ戻る。 */
  function setSideQuery(value) {
    var next = String(value || '');
    if (next === sideQuery) { return; }
    sideQuery = next;
    sideHitIndex = -1;
    var input = document.getElementById('sidebarSearch');
    if (input) { input.removeAttribute('aria-activedescendant'); }
    // 章の一覧へ戻ったら、いま居る単元まで寄せ直す（検索中は寄せていない）
    if (!sideQuery) { sideScrolledFor = null; }
    // 読み込み中に打たれた語は控えるだけにする。教材が届いたあとの render が拾う
    if (state) { renderSidebar(); }
  }

  function isMacKeys() {
    return !!(window.JQComplete && window.JQComplete.isMac && window.JQComplete.isMac());
  }

  /** 検索の近道の表記。使えないキーを案内しないよう、環境で出し分ける。 */
  function searchShortcutText() {
    return isMacKeys() ? '⌘K' : 'Ctrl+K';
  }

  function isTextEntry(node) {
    if (!node || !node.tagName) { return false; }
    var tag = node.tagName.toLowerCase();
    return tag === 'textarea' || tag === 'input' || !!node.isContentEditable;
  }

  /**
   * 近道（⌘K）の行き先。閉じているサイドバーは開いてから合わせる。
   * 初回案内の最中とカフェでは何もしない（そのあいだサイドバーは出していない）。
   */
  function focusSidebarSearch() {
    if (document.body.classList.contains('view-onboarding') || currentView === 'cafe') { return; }
    if (taskFocus) { leaveTaskFocus(true); }   // 全画面のままだと、検索欄が後ろに隠れている
    if (isSidebarHidden()) { setSidebarHidden(false); }
    var input = document.getElementById('sidebarSearch');
    if (!input) { return; }
    input.focus();
    input.select();
  }

  function bindSidebarSearch() {
    var input = document.getElementById('sidebarSearch');
    var clear = document.getElementById('sidebarSearchClear');
    if (!input) { return; }
    input.placeholder = 'レッスンを検索（' + searchShortcutText() + '）';
    input.title = 'レッスン名・章名・解説から探す（' + searchShortcutText() + '）';

    input.addEventListener('input', function () { setSideQuery(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) { return; }   // IMEの変換中は横取りしない
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        moveSideHit(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        openSideHit();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (sideQuery) { setSideQuery(''); } else { input.blur(); }
      }
    });
    if (clear) {
      clear.addEventListener('click', function () {
        setSideQuery('');
        input.focus();
      });
    }

    // ⌘K / Ctrl+K でどこからでも検索へ。サイドバーは既定で閉じているので、
    // ここが「開いてから探す」までを1手にする。
    //
    // ただし **macOSの Ctrl+K は文字入力欄では本来「行末まで削除」** である。
    // コードを書いている最中に奪うと打鍵が壊れるので、その組み合わせだけ譲る
    // （complete.js が Ctrl+P / Ctrl+N を窓が開いている間だけ横取りするのと同じ理由）。
    // macOSでは ⌘K が空いているので、エディタからでも1手で届く。
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'k' && e.key !== 'K' && e.code !== 'KeyK') { return; }
      if (!e.metaKey && !e.ctrlKey) { return; }
      if (e.altKey || e.shiftKey) { return; }
      if (e.ctrlKey && !e.metaKey && isMacKeys() && isTextEntry(e.target)) { return; }
      e.preventDefault();
      focusSidebarSearch();
    });
  }

  // -------------------------------------------------------- サイドバー描画

  function renderSidebar() {
    var nav = sidebarTree();
    if (sideQuery) {
      var result = searchLessons(sideQuery);
      paintSidebarSearch(result);
      renderSidebarHits(nav, result);
      return;
    }
    paintSidebarSearch(null);
    var keepScrollTop = nav.scrollTop;
    nav.innerHTML = '';

    // 開いている単元が無いとき（ホーム・カフェ）も、最後にいた単元を指し続ける。
    var focusId = sidebarFocusId();

    var lastPartId = null;
    var partSection = null;
    state.chapters.forEach(function (ch) {
      var part = partOfChapter(ch);
      if (part && part.id !== lastPartId) {
        var currentPart = chaptersOfPart(part).some(function (partChapter) {
          return partChapter.lessons.some(function (l) { return l.id === focusId; });
        });
        var progress = partProgress(part);
        // ✓ は章の「クリア済み」でそろえる（★と同じく問題で決まる）
        var partDone = progress.total > 0 && chaptersOfPart(part).every(function (x) {
          return x.cleared;
        });
        var partStatus = partDone ? '✓' : (progress.cleared > 0 ? '学習中' : '');
        partSection = document.createElement('section');
        partSection.className = 'side-part' + (currentPart ? ' current' : '');
        var partHead = document.createElement('div');
        partHead.className = 'side-part-head' + (currentPart ? ' current' : '');
        if (currentPart) { partHead.setAttribute('aria-current', 'true'); }
        partHead.innerHTML =
          '<span class="side-part-emoji">' + esc(part.emoji) + '</span>' +
          '<span class="side-part-title">' + esc(part.title) + '</span>' +
          '<span class="side-part-count">' + partStatus + '</span>';
        partSection.appendChild(partHead);
        nav.appendChild(partSection);
        lastPartId = part.id;
      }
      var isCurrentChapter = ch.lessons.some(function (l) { return l.id === focusId; });

      // 章は既定でたたんでおく。ただし自分で開閉していない章のうち、
      // 目印を付ける単元の章だけは現在地が分かるように開いておく。
      if (sideExpanded[ch.id] === undefined && isCurrentChapter) {
        sideExpanded[ch.id] = true;
      }
      var open = !!sideExpanded[ch.id];

      var section = document.createElement('section');
      section.className = 'ch'
        + (ch.cleared ? ' ch-cleared' : '')
        + (isCurrentChapter ? ' ch-current' : '');

      // 全部終わった章に印は出さない。面の色（.ch-cleared の背景）で示す。
      // 空の <span> を置くと flex の gap がそのぶん余って見出しの右が間延びするので、
      // 見せる中身があるときだけ入れる。
      var status = !ch.cleared && ch.clearedCount
        ? '  <span class="ch-status"><span class="ch-count">学習中</span></span>'
        : '';

      section.innerHTML =
        '<button type="button" class="ch-head" aria-expanded="' + open + '">' +
        '  <span class="ch-emoji">' + esc(ch.emoji) + '</span>' +
        '  <span class="ch-titles">' +
        '    <span class="ch-title">第' + displayChapterNumber(ch) + '章　' + esc(ch.title) + '</span>' +
        '    <span class="ch-sub">' + esc(ch.subtitle) + '</span>' +
        '  </span>' +
        status +
        '  <span class="ch-caret">' + (open ? '▲' : '▼') + '</span>' +
        '</button>';

      var ul = document.createElement('ul');
      ul.className = 'lessons';
      if (!open) { ul.hidden = true; }
      ch.lessons.forEach(function (l) {
        var li = document.createElement('li');
        // 開いている単元は塗り（lesson-current）。開いていないが最後にいた単元は、
        // 「いまここを見ている」と誤解しないよう控えめな目印（lesson-focus）にする。
        li.className = 'lesson'
          + (l.cleared ? ' lesson-cleared' : '')
          + (l.id === currentId ? ' lesson-current'
            : (l.id === focusId ? ' lesson-focus' : ''));
        li.innerHTML =
          '<span class="lesson-mark">' + lessonMark(l) + '</span>' +
          '<span class="lesson-id">' + esc(displayLessonId(l)) + '</span>' +
          '<span class="lesson-title">' + esc(l.title) + '</span>' +
          lessonTaskProgress(l);
        li.title = lessonTooltip(l);
        li.addEventListener('click', function () { openFromSidebar(l.id); });
        ul.appendChild(li);
      });
      section.appendChild(ul);

      section.querySelector('.ch-head').addEventListener('click', function () {
        sideExpanded[ch.id] = !open;
        renderSidebar();
      });

      // 編ごとに囲うことで、sticky な編見出しがその編の末尾で止まり、
      // 次の編の見出しに自然に押し出されるようにする。
      (partSection || nav).appendChild(section);
    });

    // 作り直すとスクロールは先頭に戻ってしまう。章をたたんだだけなら見ていた位置に
    // 戻し、開いている単元が変わったとき（最初の描画や別レッスンへ移ったとき）だけ
    // その単元まで動かす。
    nav.scrollTop = keepScrollTop;
    if (focusId !== sideScrolledFor) { scrollSidebarToFocus(nav); }
  }

  /**
   * 目印を付けた単元が見える位置までサイドバーをスクロールする。
   * サイドバーを閉じている間（display:none）は寸法が測れないので何もせず、
   * ☰ で開いたときにやり直す。検索中は章の一覧そのものが出ていないので何もしない。
   */
  function scrollSidebarToFocus(nav) {
    if (sideQuery) { return; }
    nav = nav || sidebarTree();
    if (!nav || !nav.clientHeight) { return; }   // 閉じている＝測れない
    var focusId = sidebarFocusId();
    if (!focusId) {
      sideScrolledFor = null;
      return;
    }
    var target = nav.querySelector('.lesson-current') || nav.querySelector('.lesson-focus');
    // 章をたたんでいると単元は見えていないので、そのときは章の見出しに寄せる。
    if (!target || !target.offsetParent) { target = nav.querySelector('.ch-current'); }
    if (!target) { return; }
    // 真ん中あたりに置く。前後の単元も一緒に見えるので現在地が分かりやすく、
    // 貼り付いた編の見出しの裏に隠れることもない。
    var box = target.getBoundingClientRect();
    var offset = (box.top - nav.getBoundingClientRect().top)
      - Math.max(0, (nav.clientHeight - box.height) / 2);
    nav.scrollTop += offset;
    // 非表示中や描画途中で対象が見つからなかった場合は完了扱いにしない。
    // 実際に移動できたここで記録すれば、サイドバーを開いた時に再試行できる。
    sideScrolledFor = focusId;
  }

  /**
   * 複数問あるレッスンも分母は見せず、途中なら現在の状態だけを示す。
   */
  /** まだ答えていない確認クイズが残っているか（正誤は見ない）。 */
  function quizPending(lesson) {
    var results = lesson.quizResults || [];
    if (!results.length) { return false; }
    return results.some(function (r) { return !r; });
  }

  function lessonTaskProgress(lesson) {
    if (lesson.type === 'preflight') { return '<span class="lesson-frac">準備</span>'; }
    // 概念レッスンは提出課題を持たないので、開く前に「クイズで★が付く」と分かるようにする。
    if (lesson.type === 'concept') {
      return lesson.cleared ? '' : '<span class="lesson-frac">クイズ</span>';
    }
    if (lesson.cleared) { return ''; }
    // 通常レッスンでは「クイズが残っている」ことを札にしない ―― 問題を解き終えた回に
    // 一覧が「クイズ」で埋まって読みにくいという指摘（2026-08-26）。理由は
    // ツールチップ（→ lessonTooltip）に残してあり、開けばクイズの段が待っている。
    // 概念レッスンだけは上で札を出す（提出課題が無いので、開く前の手がかりが他に無い）。
    if (lesson.taskCount < 2) { return ''; }
    // 問題は全部★で、残っているのがクイズだけなら何も出さない（「学習中」も出さない）。
    // 手を動かす分は終わっているので、一覧では終わったものと同じ見た目にする
    if (lesson.clearedCount >= lesson.taskCount) { return ''; }
    return lesson.clearedCount ? '<span class="lesson-frac">学習中</span>' : '';
  }

  function lessonTooltip(lesson) {
    if (lesson.type === 'preflight') { return '環境の事前確認（★対象外）: ' + lesson.title; }
    if (lesson.cleared) { return 'クリア済み: ' + lesson.title; }
    if (lesson.type === 'concept') { return 'クイズ全問正解で★: ' + lesson.title; }
    if (quizPending(lesson)) { return lesson.title + '（確認クイズが残っています）'; }
    return lesson.clearedCount ? lesson.title + '（学習中）' : lesson.title;
  }

  // -------------------------------------------------------- 学習ホーム描画

  /**
   * 最初の案内。何のアプリかを1枚で伝えてから、実際のホーム画面に重ねて操作する場所を順番に示す。
   * 設定から学習の途中でも見直せるので、続きのボタンと章の文は、いま画面に出ている物に合わせる。
   */
  function homeTour() {
    var goBtn = document.getElementById('continueBtn');
    var goLabel = goBtn ? goBtn.textContent.trim() : '';
    var fresh = goLabel === 'はじめる';
    return { label: 'はじめての案内', note: '学習の進捗と書いたコードは自動で保存されます。', flag: 'onboardingRequired', api: 'onboarding/complete', done: function () {
      currentId = null;
      reviewTaskId = null;
      reviewQuizIndex = null;
      currentView = 'menu';
      removeOnboardingTour();
      if (location.hash !== '#menu') { location.hash = 'menu'; }
      render();
      document.getElementById('content').scrollTop = 0;
    }, steps: [
      {
        picture: '<img class="scene" src="' + CafeScene.picture(cafeLevel().level, false) + '" width="1920" height="1080" alt="">',
        title: 'ようこそ、Java Caféへ',
        body: [
          'Java Caféは、手を動かしながらJavaを学べるアプリです。解説を読み、その場でコードを書いて実行すると、すぐに採点されます。',
          'Javaの基礎からWeb開発や業務開発まで、自分のペースで進められます。学習を進めると、あなたのカフェも育っていきます。'
        ]
      },
      {
        selector: '#continueBtn',
        title: 'ここから学習を始めます',
        body: fresh
          ? '「はじめる」をクリックすると、最初のレッスンが開きます。次回からは、中断したレッスンへ「続ける」で戻れます。'
          : '「' + goLabel + '」をクリックすると、ここに出ているレッスンが開きます。中断しても、いつでもここから戻れます。'
      },
      {
        selector: '.part-tab.active',
        title: '学びたい編を切り替えます',
        // 選んだルートで出ている物が変わるので、文はこの段を開いたときに決める
        body: function () {
          return '編の枠をクリックすると、その編の章へ切り替わります。' + (document.getElementById('otherPartsBtn').hidden ? ''
            : 'ルートに入っていない編も、「このルート以外の教材」からいつでも開けます。');
        }
      },
      {
        selector: '#chapterStartBtn, .chapter-lesson-row',
        title: '章やレッスンを選べます',
        body: '章を選んで、レッスン名' + (document.getElementById('chapterStartBtn') ? 'または「この章を始める」' : '')
          + 'をクリックすると、その教材が開きます。'
      },
      {
        selector: '#cafeBtn',
        title: '問題を解いて、あなただけのカフェを育てます',
        body: '問題を解くとコインがもらえます。「カフェ」をクリックすると自分のお店に入れるので、コインで設備を買い、小さな屋台から大きくしていきましょう。'
      },
      {
        // 編や章が何かを見てからでないと選べないので、最後に置く
        routes: true,
        title: 'どのように学びますか？',
        body: '選んだルートに合わせて、最初のレッスンと進む順番が決まります。あとからいつでも変えられます。'
      }
    ] };
  }

  /** カフェの説明に並べる店の絵。まだ建てていない店は、成長記録と同じく影だけにする。 */
  function tourShopHtml(level) {
    return '<img' + (level > cafeLevel().level ? ' class="unseen"' : '') + ' src="' + CafeScene.thumb(level)
      + '" width="480" height="440" alt="">';
  }

  /** カフェに初めて入ったときの案内。どんなカフェかを伝えてから、見る場所・買い物・店の成長を画面の役目の順に。 */
  function cafeTour() {
    var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return { label: 'カフェの案内', note: '', near: true, flag: 'cafeGuideRequired', api: 'cafe/guide/complete', done: function () {
      removeOnboardingTour();
      var next = document.getElementById('cafeTabequipment');
      if (next) { next.focus({ preventScroll: true }); }
    }, steps: [
      {
        picture: [1, 2, 4].map(tourShopHtml).join(ARROW_ICON),
        title: 'ようこそ、あなたのカフェへ',
        body: [
          'ここは、Javaの学習を進めるほど発展していく、不思議なカフェです。',
          '始まりは小さな屋台。問題を解くと店が大きくなり、もらったコインで設備や飾りも増やせます。どんな店に育つかは、お楽しみに。'
        ]
      },
      {
        selector: '#cafeView',
        title: '店の外と中を見られます',
        body: 'このボタンで、店の外と中を行き来できます。店の絵の上で' + (touch ? '2本指を広げたり閉じたり' : 'スクロール') + 'しても、近づいたり離れたりできます。'
      },
      {
        selector: '#cafeTabequipment',
        title: 'コインで店を育てます',
        body: '「店づくり」で設備や飾りを買うと、そのまま店に並び、もらえるコインも増えます。赤い数字は、いま買える物の数です。'
      },
      {
        selector: '.cafe-hud-name',
        title: '問題を解くと、店が大きくなります',
        body: '次の店まであといくつかは、ここで分かります。店が育つと、下のメニューも増えていきます。'
      }
    ] };
  }

  /** まだ見ていないか、設定から選ばれたときに、カフェの案内を始める。買い物などの画面を開いている間は、次の機会まで待つ。 */
  function startCafeTour() {
    var wanted = function () { return state.progress.cafeGuideRequired || cafeTourWanted; };
    if (!wanted()) { return; }
    setTimeout(function () {
      if (currentView === 'cafe' && !cafePanel && !onboardingTour && wanted()) { mountOnboardingTour(cafeTour()); }
    }, 700);
  }

  /** 設定から、最初の案内をもう一度見る。案内は学習ホームの上で動くので、先にホームへ移る。 */
  function replayHomeTour() {
    goHome();
    document.body.classList.add('view-onboarding');   // 初回と同じく、一覧を出さずに案内する（終えると render が外す）
    mountOnboardingTour(homeTour());
  }

  /** 設定から、カフェの案内をもう一度見る。店の外から選んだときは、店内へ入ったところで始まる。 */
  function replayCafeTour() {
    if (currentView === 'cafe') {
      openCafePanel(null);
      mountOnboardingTour(cafeTour());
      return;
    }
    cafeTourWanted = true;
    goCafe();
  }

  var onboardingInertNodes = [];

  /** 案内やお祝いを出しているあいだ、後ろの画面を操作できなくする。 */
  function setOnboardingBackgroundInert(active) {
    if (active) {
      onboardingInertNodes = [];
      ['.topbar', '.layout'].forEach(function (selector) {
        var el = document.querySelector(selector);
        if (el && !el.inert) {
          el.inert = true;
          onboardingInertNodes.push(el);
        }
      });
    } else {
      onboardingInertNodes.forEach(function (el) { el.inert = false; });
      onboardingInertNodes = [];
    }
  }

  function mountOnboardingTour(tour) {
    removeOnboardingTour();
    cafeTourWanted = false;
    // 指す相手がいま画面に無い段は飛ばす（全部終えた人のホームなど、見直す時期によって出ていない物がある）
    tour.steps = tour.steps.filter(function (step) { return !step.selector || document.querySelector(step.selector); });
    onboardingTour = tour;
    closeSettings();
    closeCoinLog();
    onboardingTourStep = 0;
    setOnboardingBackgroundInert(true);
    document.body.insertAdjacentHTML('beforeend',
      '<div class="onboarding-tour' + (tour.near ? ' near' : '') + '" id="onboardingTour" role="dialog" aria-modal="true"' +
      ' aria-labelledby="onboardingTourTitle" aria-describedby="onboardingTourBody">' +
      '  <div class="onboarding-tour-shade" aria-hidden="true"></div>' +
      '  <div class="onboarding-tour-spotlight" id="onboardingSpotlight" aria-hidden="true"></div>' +
      '  <section class="onboarding-tour-card">' +
      '    <header class="onboarding-tour-head">' +
      '      <span class="screen-eyebrow" id="onboardingTourCount"></span>' +
      '      <button class="onboarding-tour-skip" id="onboardingSkip" type="button">スキップ</button>' +
      '    </header>' +
      '    <div class="onboarding-tour-dots" id="onboardingTourDots" aria-hidden="true"></div>' +
      '    <div class="onboarding-tour-picture" id="onboardingTourPicture" aria-hidden="true"></div>' +
      '    <h2 id="onboardingTourTitle"></h2>' +
      '    <div class="onboarding-tour-body" id="onboardingTourBody"></div>' +
      '    <div class="onboarding-tour-routes" id="onboardingTourRoutes" role="group" aria-label="ルートを選ぶ"></div>' +
      (tour.note ? '    <p class="onboarding-tour-note">' + tour.note + '</p>' : '') +
      '    <p class="onboarding-tour-error" id="onboardingTourError" role="alert"></p>' +
      '    <footer class="onboarding-tour-actions">' +
      '      <button class="onboarding-tour-later" id="onboardingLater" type="button" hidden>あとで選ぶ<small>すべての編を表示します</small></button>' +
      '      <button class="ghost-btn" id="onboardingBack" type="button">← 戻る</button>' +
      '      <button class="primary-btn" id="onboardingNext" type="button"></button>' +
      '    </footer>' +
      '  </section>' +
      '</div>');

    var root = document.getElementById('onboardingTour');
    document.getElementById('onboardingBack').addEventListener('click', function () {
      if (onboardingTourStep > 0) {
        onboardingTourStep--;
        showOnboardingTourStep();
      }
    });
    document.getElementById('onboardingNext').addEventListener('click', function () {
      if (onboardingTourStep + 1 < onboardingTour.steps.length) {
        onboardingTourStep++;
        showOnboardingTourStep();
      } else {
        completeOnboarding();
      }
    });
    document.getElementById('onboardingSkip').addEventListener('click', completeOnboarding);
    document.getElementById('onboardingLater').addEventListener('click', completeOnboarding);
    document.getElementById('onboardingTourRoutes').addEventListener('click', function (e) {
      var choice = e.target.closest('[data-route]');
      if (choice) { pickTourRoute(choice.dataset.route); }
    });
    root.addEventListener('keydown', trapOnboardingTourFocus);
    showOnboardingTourStep();
  }

  function showOnboardingTourStep() {
    var root = document.getElementById('onboardingTour');
    if (!root || !onboardingTour) { return; }
    var steps = onboardingTour.steps;
    var step = steps[onboardingTourStep];

    document.getElementById('onboardingTourCount').textContent =
      onboardingTour.label + '  ' + (onboardingTourStep + 1) + ' / ' + steps.length;
    document.getElementById('onboardingTourTitle').textContent = step.title;
    document.getElementById('onboardingTourBody').innerHTML = [].concat(typeof step.body === 'function' ? step.body() : step.body).map(function (text) {
      return '<p>' + esc(text) + '</p>';
    }).join('');
    document.getElementById('onboardingTourPicture').innerHTML = step.picture || '';
    document.getElementById('onboardingTourError').textContent = '';
    document.getElementById('onboardingBack').hidden = onboardingTourStep === 0;
    document.getElementById('onboardingNext').textContent =
      onboardingTourStep + 1 < steps.length ? '次へ →'
        : (step.routes && state.progress.onboardingRequired ? 'このルートに決める' : '案内を終える');
    document.getElementById('onboardingTourDots').innerHTML = steps.map(function (_, index) {
      return '<i class="' + (index === onboardingTourStep ? 'active' : '') + '"></i>';
    }).join('');

    renderTourRoutes(step);

    // 指す相手の無い段は、画面全体を暗くして札を中央に大きく出す
    root.classList.toggle('intro', !step.selector);
    root.classList.toggle('picking', !!step.routes);
    var target = onboardingTourTarget();
    if (target && target.closest('#content')) {
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    requestAnimationFrame(function () {
      if (onboardingTour && onboardingTour.steps[onboardingTourStep] === step) {
        repositionOnboardingTour();
        var next = document.getElementById('onboardingNext');
        (next.disabled ? document.querySelector('#onboardingTourRoutes button') : next).focus();
      }
    });
  }

  /**
   * ルートを選ぶ段の選択肢。まだ選んでいない人には何も選ばずに出し、選ぶまで「決める」を押せなくする
   * （読まずに進むと、全編を選んだのか選び忘れたのかが分からないため）。
   * 決めきれない人には「あとで選ぶ」がある。選ばないまま終わり、ホームに「ルートを選ぶ」が出る（→ routeButtonHtml）。
   */
  function renderTourRoutes(step) {
    var chosen = chosenRoute();
    document.getElementById('onboardingTourRoutes').innerHTML =
      step.routes ? routeChoicesHtml(chosen && chosen.id) : '';
    document.getElementById('onboardingLater').hidden = !step.routes || !!chosen;
    document.getElementById('onboardingNext').disabled = !!step.routes && !chosen;
  }

  /** 案内の中でルートを選ぶ。後ろのホームも描き直し、次の段が新しい入口を指すようにする。 */
  function pickTourRoute(id) {
    var tour = onboardingTour;
    var step = tour.steps[onboardingTourStep];
    var redraw = function () {
      redrawHome();
      if (onboardingTour === tour && tour.steps[onboardingTourStep] === step) { renderTourRoutes(step); }
    };
    document.getElementById('onboardingTourError').textContent = '';
    var saving = chooseRoute(id);
    redraw();
    document.querySelector('#onboardingTourRoutes .active').focus();
    saving.catch(function (e) {
      if (onboardingTour !== tour) { return; }
      redraw();
      document.getElementById('onboardingTourError').textContent = 'ルートを保存できませんでした: ' + e.message;
    });
  }

  /** いまの段が指している物。説明だけの段なら null。 */
  function onboardingTourTarget() {
    var step = onboardingTour && onboardingTour.steps[onboardingTourStep];
    return step && step.selector ? document.querySelector(step.selector) : null;
  }

  function positionOnboardingSpotlight(target) {
    var spotlight = document.getElementById('onboardingSpotlight');
    var card = document.querySelector('.onboarding-tour-card');
    if (!spotlight || !card || !target || !document.body.contains(target)) { return; }

    var rect = target.getBoundingClientRect();
    var cardTop = card.getBoundingClientRect().top;
    var main = document.getElementById('content');
    if (target.closest('#content') && rect.bottom > cardTop - 24) {
      main.scrollTop += rect.bottom - cardTop + 24;
      rect = target.getBoundingClientRect();
    }

    var gap = 7;
    var left = Math.max(8, rect.left - gap);
    var top = Math.max(8, rect.top - gap);
    var right = Math.min(window.innerWidth - 8, rect.right + gap);
    var bottom = Math.min(window.innerHeight - 8, rect.bottom + gap);
    spotlight.style.left = left + 'px';
    spotlight.style.top = top + 'px';
    spotlight.style.width = Math.max(0, right - left) + 'px';
    spotlight.style.height = Math.max(0, bottom - top) + 'px';
    if (onboardingTour.near) { placeTourCard(card, { left: left, top: top, right: right, bottom: bottom }); }
  }

  /** 店の絵を隠しすぎないよう、指している物のすぐ下か上に札を添える。低い画面で入らなければ横に置く。 */
  function placeTourCard(card, hole) {
    var space = 14;
    var wide = card.offsetWidth;
    var tall = card.offsetHeight;
    var x = (hole.left + hole.right - wide) / 2;
    var y = hole.bottom + space;
    if (y + tall + space > window.innerHeight) { y = hole.top - tall - space; }
    if (y < space) {
      y = hole.top;
      x = hole.right + space + wide <= window.innerWidth ? hole.right + space : hole.left - wide - space;
    }
    card.style.top = Math.max(space, Math.min(window.innerHeight - tall - space, y)) + 'px';
    card.style.left = Math.max(space, Math.min(window.innerWidth - wide - space, x)) + 'px';
  }

  function repositionOnboardingTour() {
    var target = onboardingTourTarget();
    if (target) { positionOnboardingSpotlight(target); }
  }

  function trapOnboardingTourFocus(event) {
    var root = document.getElementById('onboardingTour');
    if (!root) { return; }
    if (event.key === 'Escape') {
      event.preventDefault();
      completeOnboarding();
      return;
    }
    if (event.key !== 'Tab') { return; }
    var buttons = Array.prototype.filter.call(root.querySelectorAll('button:not(:disabled)'), function (button) {
      return !button.hidden;
    });
    if (!buttons.length) { return; }
    var first = buttons[0];
    var last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function removeOnboardingTour() {
    setOnboardingBackgroundInert(false);
    onboardingTour = null;
    var root = document.getElementById('onboardingTour');
    if (root) { root.remove(); }
  }

  function completeOnboarding() {
    var root = document.getElementById('onboardingTour');
    var button = document.getElementById('onboardingNext');
    var error = document.getElementById('onboardingTourError');
    var tour = onboardingTour;
    // 「決める」が押せない段でも、スキップと「あとで選ぶ」では終えられる。止めるのは保存中の二度押しだけ
    if (!button || tour.saving) { return; }
    if (!state.progress[tour.flag]) { tour.done(); return; }   // 見直しただけなら、保存し直すものは無い
    tour.saving = true;
    var buttons = root ? root.querySelectorAll('button') : [];
    Array.prototype.forEach.call(buttons, function (item) { item.disabled = true; });
    var previousLabel = button.textContent;
    button.textContent = '保存しています…';
    error.textContent = '';

    api(tour.api, {})
      .then(function (res) {
        applyDelta(res.delta);
        if (onboardingTour === tour) { tour.done(); }
      })
      .catch(function (e) {
        tour.saving = false;
        Array.prototype.forEach.call(buttons, function (item) { item.disabled = false; });
        button.textContent = previousLabel;
        renderTourRoutes(tour.steps[onboardingTourStep]);
        error.textContent = '保存できませんでした: ' + e.message;
      });
  }

  /**
   * 目的別ルート。最初の案内で1つ選び、あとは学習ホームの「カリキュラム」の横から変える。
   *
   * 選んだIDは進捗ファイルに入る（{@code learningRoute}）。端末ごとの localStorage に
   * しないのは、書き出し・取り込みで一緒に移り、リセットで選び直しになってほしいため。
   * 「はじめる・続ける」と「次のレッスン」の行き先もルートに合わせて変わる
   * （→ firstTodo / nextLesson）。
   *
   * 対象は編の単位で選ぶ（parts）。編ごと足すと目的がぼやけるときは、必要な章だけを chapters に書く。
   * 1章だけを抜き出すと浮いて見えるので、前提になる章とまとめて入れ、何を学ぶ章なのかを chaptersNote に書く。
   * 並びは教材の順のまま。変えたら docs/guide.md の「目的別ルート」の表も直す（check-guide-numbers.sh が見る）。
   */
  var ALL_ROUTE = {
    id: 'all',
    label: 'すべてを網羅的に',
    desc: '基礎から業務アプリの総合演習まで、すべての編を順番に学びます。',
    parts: [],            // 空はすべての編
    startLesson: null
  };
  var LEARNING_ROUTES = [
    {
      id: 'basics',
      label: 'まずは基礎から',
      desc: 'Javaが初めての方向けに、文法・オブジェクト指向・基本ライブラリを順番に身につけます。',
      parts: ['java-se'],
      startLesson: '1-1'
    },
    {
      id: 'web-starter',
      label: '未経験→Web業務アプリ最短',
      desc: 'Java基礎から、実務で頻出のStream・設計・SQL・HTTP、生成AIとの開発、Web基礎、Spring Bootまでを一気につなぎます。',
      parts: ['java-se', 'advanced-java', 'jakarta-ee', 'professional-java'],
      startLesson: '1-1'
    },
    {
      id: 'modern-jvm',
      label: '経験者のモダンJava・JVM強化',
      desc: 'Java経験者向けに、Java 21のモダン記法・Stream/ジェネリクス・JVMメモリ・並行処理・本番運用と、生成AIの活用・組み込みへ直行します。',
      parts: ['advanced-java', 'practical-java', 'production-java'],
      startLesson: '40-1'
    },
    {
      id: 'design-ops',
      label: '設計・上流工程・障害調査',
      desc: 'テスト・設計・SQLと、生成AIとの開発を土台に、3層設計、要件定義から移行までの工程、本番の障害調査までを学びます。',
      parts: ['jakarta-ee', 'sdlc', 'business-capstone'],
      chapters: ['ch45', 'ch76', 'ch46', 'ch47', 'ch52', 'ch68', 'ch77'],   // Web・Jakarta EE編の前提と、総合演習の改修に使う、実践編の後半
      chaptersNote: 'テスト・設計・SQL・HTTPから品質管理、生成AIとの開発まで、このルートの土台になる章を学ぶ',
      startLesson: '45-1'
    },
    ALL_ROUTE
  ];

  /** 本人が選んだルート。まだ選んでいない人と、知らないIDが残っている人は null。 */
  function chosenRoute() {
    var id = state.progress.learningRoute;
    return LEARNING_ROUTES.find(function (r) { return r.id === id; }) || null;
  }

  /** いまのルート。選んでいない人は、すべての編を対象にする。 */
  function activeRoute() { return chosenRoute() || ALL_ROUTE; }

  function allCleared(chapters) { return chapters.every(function (ch) { return ch.cleared; }); }

  /** ルートの章を全部終えているか。 */
  function routeDone(route) {
    return routeParts(route).every(function (part) { return allCleared(chaptersOfPart(part)); });
  }

  /**
   * この回の章クリアで、選んだルートを走り終えたか。終えたならそのルートを返す。
   * 「すべてを網羅的に」は、全問制覇のお祝いが同じ役目を持つので対象にしない。
   */
  function routeJustDone(res, lessonId) {
    var route = chosenRoute();
    var lesson = findLesson(lessonId);
    return res.chapterCleared && route && route !== ALL_ROUTE && routeLessons(route).indexOf(lesson) >= 0 && routeDone(route)
      ? route : null;
  }

  /** この回の章クリアで編も終わったなら、その編の名前。 */
  function partJustDone(res, lessonId) {
    var part = res.chapterCleared && partOfChapter(chapterOf(lessonId));
    return part && allCleared(chaptersOfPart(part)) ? part.title : '';
  }

  /**
   * 編を、ルートに入る側（inside）か入らない側の章だけにして返す。1章も無い編は出さない。
   * 一部の章だけが入る編は、両方の側に章を分けて出す。同じ名前で並ぶので、ID と添え書きを変えておく。
   */
  function splitParts(route, inside) {
    var parts = curriculumParts();
    // すべての編が対象のルートと、編の分かれていない古い state では、全部をルートの中とみなす
    if (!parts.some(function (part) { return route.parts.indexOf(part.id) >= 0; })) { return inside ? parts : []; }
    var extra = route.chapters || [];
    return parts.map(function (part) {
      var whole = route.parts.indexOf(part.id) >= 0;
      var ids = part.chapterIds.filter(function (id) { return (whole || extra.indexOf(id) >= 0) === inside; });
      if (ids.length === part.chapterIds.length) { return part; }
      return Object.assign({}, part, {
        id: part.id + (inside ? ':in' : ':out'),
        subtitle: inside ? route.chaptersNote : 'このルートで学ぶ章を除いた残り',
        prerequisite: '',
        chapterIds: ids
      });
    }).filter(function (part) { return part.chapterIds.length; });
  }

  /** ルートに入っている編。 */
  function routeParts(route) { return splitParts(route, true); }

  /** ルートに入っていない編。 */
  function otherParts(route) { return splitParts(route, false); }

  /** ホームの編の枠のうち、その章が出ているもの。 */
  function homePartOf(chapter) {
    var route = activeRoute();
    return routeParts(route).concat(otherParts(route)).find(function (part) {
      return part.chapterIds.indexOf(chapter.id) >= 0;
    }) || null;
  }

  /** ルートに入っているレッスンを、教材の順に。 */
  function routeLessons(route) {
    if (!route.parts.length) { return allLessons(); }
    var chapters = {};
    routeParts(route).forEach(function (part) {
      part.chapterIds.forEach(function (id) { chapters[id] = true; });
    });
    return allLessons().filter(function (lesson) { return chapters[chapterOf(lesson.id).id]; });
  }

  /**
   * ルートを選ぶ。画面は先に切り替え、保存できなかったら元へ戻す。
   * 描き直すのは呼び出し側（案内の最中とホームとで、描き直す範囲が違うため）。
   */
  function chooseRoute(id) {
    var before = state.progress.learningRoute;
    var apply = function (next) {
      state.progress.learningRoute = next;
      activePartId = null;            // 次の描画で、新しいルートの続きがある編を開く
      otherPartsOpen = false;
      selectedChapterByPart = {};
    };
    apply(id);
    return api('route', { route: id }).catch(function (e) {
      if (state.progress.learningRoute === id) { apply(before); }
      throw e;
    });
  }

  function chapterTotal(parts) {
    return parts.reduce(function (sum, part) { return sum + part.chapterIds.length; }, 0);
  }

  function routeScopeHtml(route) {
    var parts = routeParts(route);
    return '<small class="route-scope">' + parts.length + '編 ' + chapterTotal(parts) + '章'
      + (routeDone(route) ? '<b>完走</b>' : '') + '</small>';
  }

  /** ルートの選択肢。最初の案内とホームで同じ物を出す。 */
  function routeChoicesHtml(selectedId) {
    return LEARNING_ROUTES.map(function (route) {
      var on = route.id === selectedId;
      return '<button type="button" class="route-choice' + (on ? ' active' : '') + '" data-route="' + route.id
        + '" aria-pressed="' + on + '">' +
        '<span class="route-choice-mark" aria-hidden="true"></span>' +
        '<span class="route-choice-copy"><strong>' + esc(route.label) + '</strong>' +
        '<span>' + esc(route.desc) + '</span></span>' +
        routeScopeHtml(route) + '</button>';
    }).join('');
  }

  /**
   * いまのルート。一度選んだらしばらく触らない物なので、見出しの横に名前だけを小さく出す。
   * 押すと、見出しの下に選択肢が並ぶ。
   * まだ選んでいない人には「すべてを網羅的に」とは書かず、選ぶよう促す
   * （中身は同じでも、全部やると決めた人と決めていない人は違うので）。
   */
  function routeButtonHtml() {
    var chosen = chosenRoute();
    return '<button type="button" class="route-now' + (chosen ? '' : ' unset') + '" id="routeBtn"' +
      ' aria-expanded="false" aria-controls="routeMenu">' +
      '<span>' + (chosen ? '<span class="sr-only">現在のルート: </span>' + esc(chosen.label) : 'ルートを選ぶ') + '</span>' +
      CHEVRON_ICON + '</button>';
  }

  function routeMenuHtml() {
    var chosen = chosenRoute();
    return '<div class="route-menu" id="routeMenu" role="group" aria-label="ルートを選ぶ" hidden>' +
      routeChoicesHtml(chosen && chosen.id) + '</div>';
  }

  function bindRouteMenu() {
    var chosen = chosenRoute();
    var btn = document.getElementById('routeBtn');
    var menu = document.getElementById('routeMenu');
    btn.addEventListener('click', function () { toggleRouteMenu(menu.hidden); });
    [btn, menu].forEach(function (host) {
      host.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || menu.hidden) { return; }
        e.preventDefault();
        toggleRouteMenu(false);
      });
    });
    menu.addEventListener('click', function (e) {
      var choice = e.target.closest('[data-route]');
      if (!choice) { return; }
      if (chosen && choice.dataset.route === chosen.id) { toggleRouteMenu(false); return; }
      var saving = chooseRoute(choice.dataset.route);
      redrawHome();
      document.getElementById('routeBtn').focus({ preventScroll: true });
      saving.catch(function (err) {
        if (currentView === 'menu') { redrawHome(); }
        toast('ルートを保存できませんでした: ' + err.message);
      });
    });
  }

  function toggleRouteMenu(open) {
    var btn = document.getElementById('routeBtn');
    var menu = document.getElementById('routeMenu');
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    (open ? menu.querySelector('.active') || menu.querySelector('button') : btn).focus({ preventScroll: true });
    if (open) { menu.scrollIntoView({ block: 'nearest' }); }
  }

  /** 見ている位置を変えずに、ホームを描き直す。 */
  function redrawHome() {
    var main = document.getElementById('content');
    var top = main.scrollTop;
    renderMenu();
    main.scrollTop = top;
  }

  /**
   * 学習ホーム。上から「次にやること」「8編の全体像」「選んだ編の章とレッスン」の3段だけ。
   *
   * 数字の記録（連続日数・通過したテストなど）はここには並べない。次の行動に使わない数字が
   * 続きの入口と同じ強さで並ぶと、どこを見ればよいのか分からなくなるためで、
   * 設定の「学習の記録」へ移してある（→ learningRecordHtml）。
   */
  function renderMenu() {
    var stars = state.progress.starCount;
    var done = stars === state.totalTasks;
    var parts = curriculumParts();

    var main = document.getElementById('content');
    main.innerHTML =
      '<div class="menu home-page">' +
      renderLearningHero(stars, done) +
      '  <section class="home-section">' +
      '    <header class="home-heading">' +
      '      <div class="home-heading-title"><h2 class="home-h2">カリキュラム</h2>' + routeButtonHtml() + '</div>' +
      '      <p>全' + parts.length + '編 ' + state.chapters.length + '章' + (stars
               ? '　これまでに<strong>' + numberText(stars) + '問</strong>クリア' : '') + '</p>' +
      '    </header>' +
      routeMenuHtml() +
      '    <div class="part-grid" id="partTabs" role="tablist" aria-label="カリキュラムの編"></div>' +
      '    <button type="button" class="other-parts" id="otherPartsBtn" aria-controls="otherPartTabs"></button>' +
      '    <div class="part-grid" id="otherPartTabs" role="tablist" aria-label="このルート以外の編"></div>' +
      '  </section>' +
      '  <section class="home-section" id="partPanel" role="tabpanel" aria-label="選んだ編の章">' +
      '    <header id="partHead"></header>' +
      '    <div class="chapter-browser">' +
      '      <nav class="chapter-list" id="chGrid" aria-label="章一覧"></nav>' +
      '      <section class="chapter-detail" id="chapterDetail"></section>' +
      '    </div>' +
      '  </section>' +
      '</div>';

    bindRouteMenu();
    renderChapterCards();
    document.getElementById('otherPartsBtn').addEventListener('click', toggleOtherParts);

    var goBtn = document.getElementById('continueBtn');
    if (goBtn) {
      goBtn.addEventListener('click', function () {
        selectLesson(goBtn.dataset.target, resumeStep(findLesson(goBtn.dataset.target)));
      });
    }
    var reviewBtn = document.getElementById('reviewBtn');
    if (reviewBtn) { reviewBtn.addEventListener('click', goReview); }
    var cafeLink = document.getElementById('homeCafeBtn');
    if (cafeLink) {
      cafeLink.addEventListener('click', goCafe);
      placeCafeScene(cafeLink, cafeSceneView(false));
    }
    main.scrollTop = 0;
  }

  /** 続きのレッスンと、そのボタンの文字。押した先がどの段なのかまで言う。 */
  function continueLabel(lesson, stars, done) {
    if (done) { return 'もう一度見なおす'; }
    if (!stars && !(lesson && lessonStarted(lesson))) { return 'はじめる'; }
    var step = lesson && lessonSteps(lesson).find(function (item) {
      return item.key === resumeStep(lesson);
    });
    if (!step || step.key === 'read') { return '続ける'; }
    return step.label + 'を続ける';
  }

  /** 次にやること。続きのボタンは画面でいちばん目立つ1つだけにする。 */
  function renderLearningHero(stars, done) {
    var target = resumeTarget();
    var lesson = findLesson(target);
    var chapter = lesson && chapterOf(target);
    var part = chapter && partOfChapter(chapter);
    var where = done ? '全レッスンを終えました'
      : (part ? part.title + ' ' : '')
        + (chapter ? '第' + displayChapterNumber(chapter) + '章 ' + chapter.title : '');
    var due = reviewDueSummary();

    return '' +
      '<section class="next-card" aria-label="次にやること">' +
      '  <div class="next-copy">' +
      '    <p class="next-where">' + esc(where) + '</p>' +
      '    <h1 class="next-title">' + esc(lesson ? lesson.title : 'Javaを学ぶ') + '</h1>' +
      '    <div class="next-actions">' +
      '      <button class="primary-btn next-go" id="continueBtn" type="button" data-target="' + esc(target) + '">' +
               esc(continueLabel(lesson, stars, done)) + ARROW_ICON +
      '      </button>' +
             reviewHeroButtonHtml(due) +
      '    </div>' +
           reviewHeroNoteHtml(due) +
      '  </div>' +
         homeCafeHtml(stars) +
      '</section>';
  }

  var ARROW_ICON = '<svg class="arrow-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor"'
    + ' stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M4 10h12M11 5l5 5-5 5"/></svg>';
  var CHEVRON_ICON = '<svg class="chevron-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor"'
    + ' stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M5 8l5 5 5-5"/></svg>';
  var CHECK_ICON = '<svg class="check-icon" role="img" aria-label="完了" viewBox="0 0 20 20" fill="none"'
    + ' stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M4 10.5l4 4 8-9"/></svg>';

  /**
   * いまの店の外観。通りを人や車が行き交い、押すと店の中（カフェ画面）へ入る。
   * 学習が店を育てていることが、数字を並べなくても分かるように置いてある。
   */
  function homeCafeHtml(stars) {
    var level = cafeLevel();
    var site = cafeState().frontier;
    var next = level.next != null ? '次の店まで' + numberText(Math.max(0, level.next - stars)) + '問'
      : !site ? '店構えは最高です'
        : site.building ? '次の店の工事 ' + numberText(site.done) + ' / ' + numberText(site.tasks) + '問'
          : cafeCanBuild() ? '次の店を建てられます'
            : cafeState().allCleared ? '次の店まで あと' + cafeNumberText(site.cost - cafeState().cash) + 'コイン' : '次の店まで' + numberText(tasksLeft()) + '問';
    return '<button class="next-cafe" id="homeCafeBtn" type="button" title="店に入る">' +
      '<span class="next-cafe-enter">店に入る' + ARROW_ICON + '</span>' +
      '<span class="next-cafe-tag"><strong>' + esc(level.title) + '</strong>' + next + '</span>' +
      '</button>';
  }

  /**
   * 今日が復習日・期限切れの件数をまとめる。
   * ヘッダの「復習」バッジと、学習ホームの復習ボタンで同じ数え方を使う。
   */
  function reviewDueSummary() {
    if (!state || !state.chapters) {
      return { candidates: 0, total: 0, pastDue: 0, dueToday: 0 };
    }
    var candidates = reviewMenuCandidates();
    var pastDue = 0;
    var dueToday = 0;
    candidates.forEach(function (entry) {
      if (entry.dueDays < 0) { pastDue++; }
      else if (entry.dueDays === 0) { dueToday++; }
    });
    return {
      candidates: candidates.length,
      total: pastDue + dueToday,
      pastDue: pastDue,
      dueToday: dueToday
    };
  }

  /**
   * 続きのボタンのとなりに置く復習の入口。
   *
   * 数えるのは<b>期限が来た項目</b>で、復習ホームの先頭に出る数と同じである
   * （→ renderReview の overdue）。違う数え方にすると、押した先で数字が合わない。
   * 解き直せるものがまだ1つも無いあいだは出さない ―― 押せないボタンは案内にならず、
   * ヘッダの「復習」を開けば理由も読める。
   */
  function reviewHeroButtonHtml(due) {
    if (!due.candidates) { return ''; }
    if (due.total > 0) {
      return '<button class="outline-btn review-hero-btn is-due" id="reviewBtn" type="button">'
        + '<span class="review-due-dot" aria-hidden="true"></span>'
        + '復習する'
        + '<span class="review-due-pill">' + due.total + '件</span>'
        + '</button>';
    }
    return '<button class="outline-btn review-hero-btn" id="reviewBtn" type="button">復習する</button>';
  }

  function reviewHeroNoteHtml(due) {
    if (due.total <= 0) { return ''; }
    var text;
    if (due.pastDue > 0 && due.dueToday > 0) {
      text = '期限切れ ' + due.pastDue + '件・今日が復習日 ' + due.dueToday + '件あります';
    } else if (due.pastDue > 0) {
      text = '期限切れの復習が ' + due.pastDue + '件あります';
    } else {
      text = '今日が復習日の項目が ' + due.dueToday + '件あります';
    }
    return '<p class="next-review-note">' + esc(text) + '</p>';
  }

  // ------------------------------------------------------------ 復習モード

  /*
   * 復習モードは「クリア済みの問題をもう一度解く」場所。
   *
   * 出題は抽選で決める。間違えた回数（苦手度 = task.reviewWeight）が多い問題ほど
   * 当たりやすくし、復習で正解するとサーバ側で苦手度が下がるので、次からは出にくくなる。
   * 出題は<b>忘却曲線の期限順</b>で決める。問題ごとに「次に確認したい日」をサーバが持ち
   * （最後に復習した日 + レベルごとの間隔）、期限が過ぎたものから順に出す。
   * 一度正解すると間隔が伸びるので、しばらく出てこない。
   *
   * <b>できている問題は早く抜ける。</b>失敗を挟まずに2回続けて通した問題は間隔を2段
   * まとめて飛ばし（サーバの ProgressStore.updateReviewPlan）、ヒントを見ずに一発で
   * クリアした問題は最初の期限が翌日ではなく3日後になる。回数は詰まった問題に使う。
   *
   * 期限が来た問題が1セット分に足りない日は、まず期限が来たクイズで補い、
   * それでも足りなければ期限が近い問題を「早めの復習」として補う。
   * 0問の画面を見せると復習の習慣が途切れるので、いつでも始められる形にしてある。
   *
   * 1回で全部出すのではなく<b>短いセットを重ねる</b>形にしてある。セットを終えるたびに
   * 復習ホームへ戻り、そこから次のセットを続けられる。続けているあいだは
   * {@link reviewRun} が「この回で手を付けた問題」を覚えていて、同じ問題が続けて
   * 出ないようにする（飛ばしただけの問題は覚えない → {@link recordReviewSubmission}）。
   *
   * 苦手度と期限はサーバが持つ（web側で数えると再読込でズレる）。ここでは
   * サーバから来た値を読んで、並べ替えと表示に使うだけ。
   */

  /**
   * 復習メニューへ出す問題とクイズを、<b>教材に出てくる順</b>で1本の配列にする。
   *
   * 順番はレッスンの並び（{@link allLessons}）で、1つのレッスンの中は
   * <b>問題 → 確認クイズ</b> ―― レッスンの画面が `.tasks` のあとに `.quiz` を置く
   * のと同じ並びである（→ {@link renderLesson}）。
   *
   * `order` は「教材で何番目か」。一覧の既定の並びであり、他の並びでも<b>同順のときの
   * 決め手</b>に使う。決め手を入れておかないと、同じ期限・同じ苦手度の項目どうしの
   * 前後が描き直すたびに入れ替わって見える。
   */
  function reviewMenuCandidates() {
    var list = [];
    allLessons().forEach(function (lesson) {
      lesson.tasks.forEach(function (task) {
        if (!task.cleared) { return; }
        var dueDays = task.reviewDueDays == null ? 0 : Number(task.reviewDueDays);
        list.push({
          kind: 'task',
          lesson: lesson,
          task: task,
          weight: Number(task.reviewWeight || 0),
          bookmarked: !!task.bookmarked,
          level: Number(task.reviewLevel || 0),
          cleanRun: Number(task.reviewCleanRun || 0),
          fastTrack: !!task.reviewFastTrack,
          dueDays: dueDays,
          overdue: dueDays <= 0
        });
      });
      (lesson.quizzes || []).forEach(function (quiz, index) {
        var result = (lesson.quizResults || [])[index];
        // 未回答は初回学習の機会なので、復習メニューへ先回りさせない。
        if (!result) { return; }
        var quizDue = Number(result.reviewDueDays || 0);
        list.push({
          kind: 'quiz', lesson: lesson, quiz: quiz, index: index,
          question: questionHeadline(quiz.question), result: result,
          weight: 0, bookmarked: quizBookmarked(lesson, index),
          dueDays: quizDue, overdue: quizDue <= 0
        });
      });
    });
    list.forEach(function (entry, index) { entry.order = index; });
    return list;
  }

  /** 復習できる問題（クリア済みのもの）だけ。出題（セット）の元になる。 */
  function reviewCandidates() {
    return reviewMenuCandidates().filter(function (entry) { return entry.kind === 'task'; });
  }

  /** 回答済みの確認クイズだけ。学習ホームの復習ボタンが件数に使う。 */
  function reviewQuizCandidates() {
    return reviewMenuCandidates().filter(function (entry) { return entry.kind === 'quiz'; });
  }

  /**
   * 絞り込みに残すか。
   *
   * <b>「🔥 苦手」はバッジと同じしきい値で判定する</b>（`reviewWeightLevel` が0より上）。
   * 以前は `weight > 0` だったので、0.25点（失敗1回）の問題が「苦手 3問」に数えられるのに
   * 行のバッジは `安定` と出ていた ―― 押した先が全部「安定」で、何を絞り込んだのか
   * 読めなかった（2026-08-22）。しきい値を2か所に書くとまた食い違うので、
   * ここは段（level）で見る。
   */
  function reviewMatchesFilter(entry, filter) {
    if (filter === 'weak') {
      return entry.kind === 'quiz'
        ? !entry.result.correct
        : reviewWeightLevel(entry.weight) > 0;
    }
    if (filter === 'bookmark') { return entry.bookmarked; }
    return true;
  }

  /**
   * 種類の絞り込みに残すか。
   *
   * 候補の `kind` は問題が `task`、確認クイズが `quiz`
   * （→ {@link reviewCandidates} / {@link reviewQuizCandidates}）。
   * 状態の絞り込み（{@link reviewMatchesFilter}）とは別の軸で、掛け合わせて使う。
   */
  function reviewMatchesKind(entry, kind) {
    if (kind === 'task' || kind === 'quiz') { return entry.kind === kind; }
    return true;
  }

  /** 2つの軸を両方通ったものだけ残す。一覧・件数・出題はすべてここを通す。 */
  function reviewMatchesBoth(entry, filter, kind) {
    return reviewMatchesFilter(entry, filter) && reviewMatchesKind(entry, kind);
  }

  function filteredReviewCandidates(filter, kind) {
    // 「クイズ」に絞ったときは問題を1問も出さない（クイズ側は buildReviewQuizQueue が持つ）
    if (kind === 'quiz') { return []; }
    return reviewCandidates().filter(function (entry) {
      return reviewMatchesFilter(entry, filter);
    });
  }

  function reviewFilterLabel(filter) {
    if (filter === 'weak') { return '苦手な項目'; }
    if (filter === 'bookmark') { return 'ブックマークした項目'; }
    return '復習できる項目';
  }

  /** 種類の絞り込みの呼び名。続きのカードで「何で始めたセットか」を書くのに使う。 */
  function reviewKindLabel(kind) {
    if (kind === 'task') { return '問題だけ'; }
    if (kind === 'quiz') { return 'クイズだけ'; }
    return '';
  }

  /**
   * 苦手度は4単位で1点。失敗1回は1単位しか増えないので、表示は点に直して見せる。
   *
   * 単位はサーバが決める（`/api/state` の `reviewWeightScale`）。**失敗1回は0.5点**で、
   * 復習で正解すると1点（=失敗2回ぶん）下がる。「試しに実行」はここを通らない
   * （採点しないので苦手度も動かない ―― 試行錯誤はあちらが引き受ける）。
   */
  var REVIEW_WEIGHT_SCALE = 4;

  /** 苦手度の上限（`ProgressStore.MAX_REVIEW_WEIGHT` と同じ。8点）。 */
  var REVIEW_WEIGHT_MAX = 8 * REVIEW_WEIGHT_SCALE;

  function reviewWeightPoints(weight) {
    return Number(weight || 0) / REVIEW_WEIGHT_SCALE;
  }

  /**
   * 苦手度の段（0〜3）。バッジの言葉と色はこの段で決まる。
   *
   * <b>しきい値は「失敗した回数」で読むこと</b>（失敗1回 = 0.5点 →
   * `ProgressStore.REVIEW_WEIGHT_PER_FAIL`）。0.5 / 1.5 / 3点 = 失敗 1 / 3 / 6 回である。
   *
   * 以前は 1 / 3 / 5点で、しかも失敗1回が0.25点だった（＝失敗 4 / 12 / 20 回）。
   * **失敗3回まで「安定」と同じ表示**になるため、実際の記録では全問が「安定」と
   * 出ていた（2026-08-22・利用者の指摘）。**目盛りとしきい値は別のファイルにあるので、
   * 片方だけ動かすと表示がずれる。**
   */
  function reviewWeightLevel(weight) {
    var points = reviewWeightPoints(weight);
    if (points >= 3) { return 3; }
    if (points >= 1.5) { return 2; }
    if (points >= 0.5) { return 1; }
    return 0;
  }

  /** 苦手度の見せ方。数字だけでは何回で危ないのか伝わらないので、短い言葉にする。 */
  function reviewWeightText(weight) {
    var points = reviewWeightPoints(weight);
    if (points >= 3) { return 'よく間違えた'; }
    if (points >= 1.5) { return '苦手'; }
    if (points >= 0.5) { return 'もう一度'; }
    return '安定';
  }

  /**
   * 一覧の期限の左に出す「いまどの扱いか」。苦手度と、間隔を飛ばしている印を同じ枠で出す。
   *
   * 枠を増やさないのは、行に並ぶ情報を増やすと期限が読み取りにくくなるため。
   * 苦手度が付いている問題では苦手度を優先する ―― 飛び級は苦手度0の問題しか到達しないが、
   * 「安定」と「⚡」が同じ意味の枠に交互に出るより、危ない側を必ず見せるほうがよい。
   *
   * <b>「安定」は一覧では書かない</b>（2026-12）。ほとんどの行に同じ言葉が並び、気を付けたい行が
   * 埋もれていた。枠だけは残す（列がそろったまま、苦手な行の札だけが目に入る）。
   */
  function reviewStandingHtml(entry) {
    if (entry.fastTrack && !entry.weight) {
      return '<span class="review-weight review-fast" data-level="0"'
        + ' title="失敗を挟まずに' + entry.cleanRun + '回続けて通しました。間隔を2段ずつ飛ばします">'
        + '一発' + entry.cleanRun + '連続</span>';
    }
    return '<span class="review-weight" data-level="' + reviewWeightLevel(entry.weight) + '">' +
      (reviewWeightLevel(entry.weight) ? esc(reviewWeightText(entry.weight)) : '') + '</span>';
  }

  /** 期限の見せ方。「いつ確認したいのか」が一目で分かる短い言葉にする。 */
  function reviewDueText(entry) {
    if (entry.dueDays <= -1) { return (-entry.dueDays) + '日 過ぎている'; }
    if (entry.dueDays === 0) { return '今日が期限'; }
    if (entry.dueDays === 1) { return '明日が期限'; }
    return 'あと' + entry.dueDays + '日';
  }

  /**
   * 出題の並び順。期限を過ぎたものが先、その中では過ぎている日数が多い順。
   *
   * 同じ日数なら、苦手なもの・ブックマークしたものを先に出す。抽選をやめたのは、
   * 「そろそろ確認したい問題」を運任せにすると、期限切れが後回しになるため。
   */
  function compareReviewEntries(a, b) {
    if (a.overdue !== b.overdue) { return a.overdue ? -1 : 1; }
    if (a.dueDays !== b.dueDays) { return a.dueDays - b.dueDays; }
    var aWeight = reviewSortWeight(a);
    var bWeight = reviewSortWeight(b);
    if (bWeight !== aWeight) { return bWeight - aWeight; }
    var mark = (b.bookmarked ? 1 : 0) - (a.bookmarked ? 1 : 0);
    if (mark) { return mark; }
    // 最後は教材の順で決める。決め手が無いと、同じ期限・同じ苦手度の項目どうしの
    // 前後が描き直すたびに入れ替わって見える
    return a.order - b.order;
  }

  /**
   * 並べ替えに使う苦手度。<b>間違えたクイズは最も苦手な問題と同じ重さ</b>に置く
   * ―― クイズには苦手度（`reviewWeight`）が無く、0のままだと誤答したクイズが
   * 「苦手な順」の末尾に沈む。
   */
  function reviewSortWeight(entry) {
    return entry.kind === 'quiz'
      ? (entry.result.correct ? 0 : REVIEW_WEIGHT_MAX)
      : entry.weight;
  }

  /**
   * 一覧の並び順の選択肢。<b>先頭が既定</b>（`reviewSort` の既定と、
   * {@link reviewSortLabel} の取りこぼし先を兼ねるので、並べ替えるときは3つを揃える）。
   */
  var REVIEW_SORTS = [
    { id: 'set', label: '復習セットの順' },
    { id: 'lesson', label: '教材の順' },
    { id: 'weak', label: '苦手な順' }
  ];

  function reviewSortLabel(sort) {
    for (var i = 0; i < REVIEW_SORTS.length; i++) {
      if (REVIEW_SORTS[i].id === sort) { return REVIEW_SORTS[i].label; }
    }
    return REVIEW_SORTS[0].label;
  }

  /**
   * 一覧を並べる。元の配列は変えない（候補は他の数え方でも使う）。
   *
   * 「復習セットの順」は<b>セットに入る項目を選ぶときの優先順</b>
   * （{@link compareReviewEntries}）― 期限が過ぎている順 → 苦手 → しおり → 教材順。
   * 問題とクイズを混ぜたまま並べる。
   *
   * <b>種類でまとめない（まとめてやめた）。</b>出題そのものは問題を先・クイズを後に
   * まとめる（→ {@link mixReviewItems}）ので、一度それを写して
   * 「全部の問題 → 全部のクイズ」に並べた。ところが問題が114件あると
   * <b>クイズ53件が3ページ目より後ろへ落ち</b>、期限を過ぎたクイズまで
   * 期限前の問題の下に埋まった（2026-09-02、1ページ50件にしたあとで判明）。
   * 種類の前後はセットの中の見せ方の話で、167件の優先順の話ではない。
   *
   * そのため<b>一覧の1行目が、セットの1問目とは違うことがある</b>
   * （優先順の先頭がクイズなら、セットはそれを含んだまま問題から出す）。
   * 揃うのは「セットに入る問題は、一覧の問題のうち上から順」までである。
   */
  function sortReviewPool(pool, sort) {
    var sorted = pool.slice();
    if (sort === 'lesson') {
      return sorted.sort(function (a, b) { return a.order - b.order; });
    }
    if (sort === 'weak') {
      return sorted.sort(function (a, b) {
        var diff = reviewSortWeight(b) - reviewSortWeight(a);
        return diff || a.order - b.order;
      });
    }
    return sorted.sort(compareReviewEntries);
  }

  /**
   * 今回のセットの出題を決める。期限が過ぎたものを先に、足りなければ期限が近い順で補う
   * （補う枠は、期限が来たクイズが先に使う → {@link nextReviewEntries}）。
   *
   * 1セットを {@code REVIEW_SESSION_SIZE} 問で切るのは、終わりが見えないと復習を
   * 始めにくいため。もっと解きたい人は復習ホームから次のセットを足す。
   *
   * 続けているあいだは、<b>この回で提出した問題</b>を外す（通らなかった提出も含む ――
   * 期限切れのまま先頭に残るので、外さないと次のセットも同じ問題で埋まる）。
   * <b>解かずに飛ばした問題は外さない</b>ので、順番はそのまま残る
   * （→ {@link recordReviewSubmission}）。
   */
  function buildReviewQueue(filter, kind) {
    return nextReviewEntries(filter, kind).map(function (entry) {
      return { lessonId: entry.lesson.id, taskId: entry.task.id };
    });
  }

  /**
   * 問題とクイズを1本の出題順にする。
   *
   * コードを書く問題へ集中してから、短い確認クイズへ進む。種類を機械的に交互にすると
   * 思考の切り替えが毎項目で起きるため、問題を先、クイズを後にまとめる。進む・戻る操作と
   * 項目数は共通のキューを使うので、並び以外の扱いは同じである。
   */
  function mixReviewItems(taskQueue, quizQueue) {
    return taskQueue.map(function (item) {
      return Object.assign({ kind: 'task' }, item);
    }).concat(quizQueue.map(function (item) {
      return Object.assign({ kind: 'quiz' }, item);
    }));
  }

  /** まだこの回で出していない問題を、出題順に並べて返す。 */
  function pendingReviewCandidates(filter, kind) {
    var served = reviewRun ? reviewRun.servedTaskKeys : {};
    return filteredReviewCandidates(filter, kind)
      .filter(function (entry) {
        return !served[entry.lesson.id + '#' + entry.task.id];
      })
      .sort(compareReviewEntries);
  }

  /**
   * 次のセットで出る問題。復習ホームの「今回のセット」もこれを見て数える。
   *
   * <b>期限前の問題（早めの復習）で埋めるのは、期限が来たクイズを入れても空く枠だけ。</b>
   * 以前は問題だけで4問まで埋めていたので、期限が来たのがクイズ8問だけの日でも
   * 「早めの復習 4問 ＋ クイズ 3問」になり、期限が来たものが5問残った
   * （2026-12・利用者の指摘）。
   */
  function nextReviewEntries(filter, kind) {
    // クイズが増えるのは期限が来た問題で埋まらない枠のぶんだけ（→ reviewQuizLimit）なので、
    // ここで減らしても、先頭に並ぶ期限が来た問題は落ちない
    var extraQuizzes = Math.max(0,
      buildReviewQuizQueue(filter, kind).length - REVIEW_QUIZ_SESSION_SIZE);
    return pendingReviewCandidates(filter, kind).slice(0, REVIEW_SESSION_SIZE - extraQuizzes);
  }

  /** このセットに入れてよいクイズの数。期限が来た問題で埋まらない枠を、クイズへ回す。 */
  function reviewQuizLimit(filter, kind) {
    var due = pendingReviewCandidates(filter, kind)
      .filter(function (entry) { return entry.overdue; }).length;
    return REVIEW_QUIZ_SESSION_SIZE + Math.max(0, REVIEW_SESSION_SIZE - due);
  }

  /**
   * セッションの最後に続けて出すクイズを決める。
   *
   * <b>一度答えたクイズだけ</b>を対象にする ― まだ答えていないクイズは「1度目の回答」の
   * 在庫で、復習で先に出すとその機会を奪ってしまう（チップも📣の初回答の連続もそこにある）。
   *
   * <b>期限が来たクイズだけを出す。</b>問題と同じ忘却曲線を1問ごとに持たせてあり
   * （サーバの `quizPlans`）、正解したクイズは3日→7日→14日…と間が開く。これが無かった
   * ころは「もう解いた」印が📣の連続正解の集合だけで、1問間違えて集合が空に戻るたび
   * 教材の先頭のクイズから出し直していた（2026-08-22・利用者の指摘）。
   *
   * <b>「もう連続に入っているクイズ」は外さない（外していた）。</b>📣の連続がそろうように、
   * 以前は連続正解の集合に入ったクイズを除いていた ―― 期限が無く、同じ並びを上から取ると
   * 先頭のクイズばかり出て連続が伸びなかったためである。期限が入ってからは、正解したクイズは
   * その場で先へ動くので除く必要がない。**除いたままにすると、連続を切らずに続けている人の
   * クイズが期限を過ぎても出てこない**（集合は間違えるまで空にならない）。
   *
   * 並びは 誤答 → しおり → 残り で、それぞれ教材の順。抽選はしない（問題側の出題と同じ方針）。
   *
   * セットを重ねているあいだは、<b>この回で答えたクイズ</b>を外す（間違えたクイズは期限が
   * 翌日へ動くだけなので、外さないと次のセットでも同じ問いが先頭に来てしまう）。
   * 答えずに飛ばしたクイズは外さない（→ {@link noteReviewServedQuiz}）。
   */
  function buildReviewQuizQueue(filter, kind) {
    // 「問題」に絞ったときはクイズを1問も出さない（問題側は filteredReviewCandidates が持つ）
    if (kind === 'task') { return []; }
    var served = reviewRun ? reviewRun.servedQuizKeys : {};
    var wrong = [];
    var marked = [];
    var rest = [];
    allLessons().forEach(function (lesson) {
      (lesson.quizzes || []).forEach(function (quiz, index) {
        var result = (lesson.quizResults || [])[index];
        var key = lesson.id + '#' + index;
        if (!result || served[key]) { return; }
        if (!quizOverdue(result)) { return; }
        if (filter && !reviewMatchesFilter({
          kind: 'quiz', result: result, bookmarked: quizBookmarked(lesson, index)
        }, filter)) { return; }
        var entry = { lessonId: lesson.id, index: index };
        if (!result.correct) { wrong.push(entry); }
        else if (quizBookmarked(lesson, index)) { marked.push(entry); }
        else { rest.push(entry); }
      });
    });
    return spreadQuizLessons(wrong.concat(marked, rest), reviewQuizLimit(filter, kind));
  }

  /** そのクイズの期限が来ているか。期限を持たない古い応答は「来ている」側に置く。 */
  function quizOverdue(result) {
    return Number(result.reviewDueDays || 0) <= 0;
  }

  /**
   * 1セットに同じレッスンのクイズを詰めない（他に出せるものが無ければ埋める）。
   *
   * 期限は日で動くので、同じ日に答えたクイズ＝同じレッスンのクイズが同じ日に並ぶ。
   * 教材の順に上から取ると1レッスンから続けて出て、「同じような問題ばかり」に見える。
   * 1周目で1レッスン1問ずつ拾い、足りなければ2周目で残りから埋める。
   */
  function spreadQuizLessons(entries, limit) {
    var picked = [];
    var usedLessons = {};
    var leftovers = [];
    entries.forEach(function (entry) {
      if (picked.length >= limit) { return; }
      if (usedLessons[entry.lessonId]) { leftovers.push(entry); return; }
      usedLessons[entry.lessonId] = true;
      picked.push(entry);
    });
    return picked.concat(leftovers).slice(0, limit);
  }

  /**
   * 期限が来ているクイズが無い日に、次に出る日を知らせるための日数。
   *
   * 答えたクイズが1問も無ければ null（案内そのものを出さない）。
   */
  function nextQuizDueDays() {
    var best = null;
    allLessons().forEach(function (lesson) {
      (lesson.quizzes || []).forEach(function (quiz, index) {
        var result = (lesson.quizResults || [])[index];
        if (!result) { return; }
        var days = Number(result.reviewDueDays || 0);
        if (best === null || days < best) { best = days; }
      });
    });
    return best;
  }

  /**
   * 「いつ出るか」だけを返す。期限切れが無い日にだけ使う。
   *
   * 主語は呼ぶ側が付ける（どちらの呼び先も「確認クイズは…」と続くので、ここに
   * 「次のクイズは」を持たせると1行のなかで2度クイズと言うことになる）。
   */
  function nextQuizDueText() {
    var days = nextQuizDueDays();
    if (days === null) { return ''; }
    if (days <= 1) { return '明日から出ます'; }
    return 'あと' + days + '日で出ます';
  }

  /*
   * 並び順と絞り込みの切り替え。
   *
   * <b>どれを変えても1ページ目へ戻す。</b>戻さないと、3ページ目を見ている人が
   * 絞り込みを変えたときに空のページへ落ちる（件数が減って3ページ目が無くなる）。
   */
  function setReviewFilter(filter) {
    reviewFilter = filter;
    reviewPage = 0;
    try { localStorage.setItem('jq-review-filter', filter); } catch (e) { /* 使えなくても困らない */ }
    renderReview();
  }

  function setReviewKind(kind) {
    reviewKind = kind;
    reviewPage = 0;
    try { localStorage.setItem('jq-review-kind', kind); } catch (e) { /* 使えなくても困らない */ }
    renderReview();
  }

  function setReviewSort(sort) {
    reviewSort = sort;
    reviewPage = 0;
    try { localStorage.setItem('jq-review-sort', sort); } catch (e) { /* 使えなくても困らない */ }
    renderReview();
  }

  function setReviewPage(page) {
    reviewPage = Math.max(0, page);
    renderReview();
  }

  /**
   * 続けて重ねたセットの控えを作る（作り直す）。
   *
   * セットを続けているあいだだけ生きていて、提出した問題と答えたクイズを覚えている。
   * 画面の中の状態は、復習ホームから始め直したとき・途中で終えた
   * とき・結果を出さずに復習ホームを開いたときに捨てる（{@link renderReview} の先頭）。
   *
   * <b>新しい回を始めるときは、途中のセットの控えも差し替える。</b>ここへ来たのは
   * 「新しいセットを始める」を選んだときなので、前の続きを残すと復習ホームに続きのカードが
   * 出たままになる（→ {@link saveReviewRun}）。
   */
  function startReviewRun() {
    clearReviewRun();
    reviewRun = {
      sets: 0, servedTaskKeys: {}, servedQuizKeys: {}
    };
  }

  /*
   * ------------------------------------------- 解いている途中のセットの控え
   *
   * 解いている途中で抜けても「続きから」戻れるようにするための控えである（2026-08-21）。
   * これが無かったころは、抜け方によらず次は<b>新しい1セット目</b>から始まっていた
   * ―― 3問目まで解いた人が戻ってくると、また別の4問が並ぶ。
   *
   * <b>どの抜け方でも戻れる。</b>移動（ヘッダ・サイドバー・ブラウザの戻る）でも、
   * ヘッダの「復習を終える」でも、再読み込みでも、タブを閉じても同じように残す。抜け方で
   * 結果が変わると、押したボタンを後悔する場面ができてしまう（→ 取り返しのつかない
   * 要素を作らない方針）。だから {@link endReviewSession} はここを消さない。
   *
   * 置き場所は localStorage である。サーバの進捗（`progress.json`）が持っているのは
   * 苦手度と期限で、<b>セットの枠は画面側にしか無い</b>。ここをサーバへ移すと進捗
   * ファイルの形が増えるいっぽう、控えなので消えても学習の記録は1つも失われない
   * （＝別のブラウザで開くと続きは無い。獲得の履歴と同じ扱い → COIN_LOG_KEY）。
   *
   * <b>控えるのは「途中のセット」だけ。</b>結果まで進んだセットは消す
   * （{@link finishReviewSession}）―― 出し終えた回の `servedTaskKeys` を後日まで残すと、
   * 次に開いた1セット目から「もう解いた」ぶんが抜けたままになる。
   *
   * <b>日付が変わったら捨てる。</b>期限（`reviewDueDays`）は日単位で引き直すので、
   * 昨日組んだ4問は今日の期限と噛み合わない。翌日は新しい1セット目から始める。
   */

  /** 控えが「いつのものか」。時刻は見ない（獲得の履歴と同じ数え方を使う）。 */
  function reviewRunDayKey() {
    return coinLogDayKey(new Date());
  }

  /**
   * いま解いているセットを控える。
   *
   * 呼ぶのは中身が動いた直後（始めた・次へ進んだ・通した・クイズに答えた）。まとめて
   * 1か所で書けないのは、どこで抜けられても直前の状態が残っていてほしいため。
   */
  function saveReviewRun() {
    if (!reviewSession || !reviewRun) { return; }
    storeReviewRun({
      day: reviewRunDayKey(), filter: reviewFilter, kind: reviewKind,
      set: reviewSession, run: reviewRun
    });
  }

  function storeReviewRun(saved) {
    try { localStorage.setItem(REVIEW_RUN_KEY, JSON.stringify(saved)); }
    catch (e) { /* 保存できなくても、開いている間の復習は成立する */ }
  }

  function clearReviewRun() {
    try { localStorage.removeItem(REVIEW_RUN_KEY); } catch (e) { /* 同上 */ }
  }

  /**
   * 控えを読む。<b>いま出しても成り立つものだけ</b>返し、そうでなければ捨てて null。
   *
   * 崩れていたら部分的に直さず丸ごと捨てる。何項目目かはキューの並びを前提にした数字なので、
   * 消えた項目を抜いて詰めると「3 / 4項目目」が別の問題やクイズを指してしまう。
   *
   * 進捗のリセットや別の進捗ファイルで開いた場合も、クリア済みの確認で落ちる
   * （復習は「クリアした問題を解き直す」場所なので、{@code routeFromHash} が
   * 復習の1問に対してしている確認と同じものを使う）。
   */
  function loadReviewRun() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(REVIEW_RUN_KEY) || 'null'); }
    catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') { clearReviewRun(); return null; }

    var set = saved.set;
    var run = saved.run;
    var ok = saved.day === reviewRunDayKey()
      && (saved.filter === 'all' || saved.filter === 'weak' || saved.filter === 'bookmark')
      // 種類は後から足した軸なので、持っていない控え（＝それ以前のセット）も通す
      && (saved.kind == null || saved.kind === 'all'
          || saved.kind === 'task' || saved.kind === 'quiz')
      && set && run && Array.isArray(set.items) && Array.isArray(set.queue)
      && Array.isArray(set.quizQueue)
      // 全項目を出し切った位置なら「途中」ではない（結果まで進んだセット）
      && Number(set.position) >= 0 && Number(set.position) < set.items.length
      && set.items.every(function (item) {
        if (!item || (item.kind !== 'task' && item.kind !== 'quiz')) { return false; }
        var lesson = findLesson(item.lessonId);
        if (item.kind === 'task') {
          var task = lesson && findTask(lesson, item.taskId);
          return !!(task && task.cleared);
        }
        var quiz = lesson && (lesson.quizzes || [])[item.index];
        return !!(quiz && (lesson.quizResults || [])[item.index]);
      })
      && set.queue.every(function (item) {
        var lesson = item && findLesson(item.lessonId);
        var task = lesson && findTask(lesson, item.taskId);
        return !!(task && task.cleared);
      })
      && set.quizQueue.every(function (item) {
        var lesson = item && findLesson(item.lessonId);
        var quiz = lesson && (lesson.quizzes || [])[item.index];
        // 復習で出すのは「一度答えたクイズ」だけ（→ buildReviewQuizQueue）
        return !!(quiz && (lesson.quizResults || [])[item.index]);
      });
    if (!ok) { clearReviewRun(); return null; }
    if (!set.id) { set.id = 'old'; }   // id を足す前の控え。控えは1つだけなので、これで見分けられる
    return saved;
  }

  /**
   * 「続きから」。控えを画面の状態へ戻し、抜けたところをもう一度開く。
   *
   * 現在位置が問題でもクイズでも、共通の出題順から同じ1項目を開き直す。
   */
  function resumeReviewRun() {
    var saved = loadReviewRun();
    if (!saved) {
      toast('続きが見つかりませんでした（新しい1セットから始められます）');
      renderReview();
      return;
    }
    reviewFilter = saved.filter;
    reviewKind = saved.kind || 'all';
    reviewRun = saved.run;
    reviewSession = saved.set;
    reviewJustFinished = false;
    openCurrentReviewItem();
  }

  /**
   * 1セットを始める。
   *
   * @param continued 終了直後に次のセットへ進むなら true（出題済み項目を引き継ぐ）
   */
  function startReviewSession(filter, kind, continued) {
    if (!continued || !reviewRun) { startReviewRun(); }
    var queue = buildReviewQueue(filter, kind);
    var quizQueue = buildReviewQuizQueue(filter, kind);
    if (!queue.length && !quizQueue.length) {
      toast(continued
        ? '続けて出せる復習項目は出し切りました'
        : 'この絞り込みには復習できる項目がありません');
      return;
    }
    reviewJustFinished = false;
    reviewSession = {
      id: Date.now() + '-' + Math.random(),   // 控えから戻しても、同じセットだと分かるように
      items: mixReviewItems(queue, quizQueue), position: 0,
      queue: queue, cleared: 0, clearedKeys: {}, answers: {},
      quizQueue: quizQueue, quizAnswers: {},
      earnedCash: 0
    };
    saveReviewRun();
    openCurrentReviewItem();
  }

  /** 復習メニューの一覧から、回答済みクイズを1問だけ開く。 */
  function selectReviewQuiz(lessonId, index, answered) {
    var lesson = findLesson(lessonId);
    var quiz = lesson && (lesson.quizzes || [])[index];
    var result = lesson && (lesson.quizResults || [])[index];
    if (!quiz || !result) { return; }
    reviewRun = null;
    reviewJustFinished = false;
    reviewSession = standaloneQuizSession(lessonId, index, answered);
    openReviewQuizItem(lessonId, index);
  }

  /**
   * 1問だけのクイズのセッション。一覧から選んだときと、URLを直接開いたときに使う。
   *
   * 問題側の「1問だけ復習」はセッションを持たずに開けるが（コードと採点結果は
   * `reviewSession.answers` が無くても描ける）、クイズは出題の位置を
   * `currentReviewItem` から引くので、1問でもセッションの形が要る。
   */
  function standaloneQuizSession(lessonId, index, answered) {
    var quizAnswers = {};
    if (answered) { quizAnswers[lessonId + '#' + index] = answered; }
    return {
      standalone: true,
      items: [{ kind: 'quiz', lessonId: lessonId, index: index }], position: 0,
      queue: [], cleared: 0, clearedKeys: {}, answers: {},
      quizQueue: [{ lessonId: lessonId, index: index }], quizAnswers: quizAnswers
    };
  }

  /*
   * 「この回でもう手を付けた」印。次のセットを組むときに外す相手である。
   *
   * <b>印を付けるのは実際に手を付けたときだけ</b> ―― 提出した問題と、答えたクイズ。
   * セットを始めた時点で全部に付けていたので、<b>1問も解かずに「次へ」で通り抜けた回でも
   * 7項目が今日の出題から消えていた</b>（2026-09-02・利用者の指摘）。飛ばした項目は
   * 期限も苦手度も動いていないのだから、順番はそのままでなければならない。
   *
   * <b>通らなかった提出にも印を付ける。</b>期限切れのまま先頭に残るので、外さないと
   * 次のセットも同じ問題で埋まり、そこで足止めになる。「手を付けた」を提出の有無で
   * 見るのは、成否で分けるとこの足止めが戻ってくるためである。
   */
  function noteReviewServedQuiz(lessonId, index) {
    if (!reviewRun) { return; }
    reviewRun.servedQuizKeys[lessonId + '#' + index] = true;
  }

  /** 現在の復習項目。問題とクイズを同じ位置で扱うための唯一の入口。 */
  function currentReviewItem() {
    return reviewSession && reviewSession.items[reviewSession.position];
  }

  /**
   * 現在位置の項目を開く。クイズは保存済みの回答を渡すため、戻ってもAPIへ再送信しない。
   */
  function openCurrentReviewItem() {
    if (!reviewSession) { goReview(); return; }
    var item = currentReviewItem();
    if (!item) { finishReviewSession(); return; }
    if (item.kind === 'quiz') {
      openReviewQuizItem(item.lessonId, item.index);
      return;
    }
    selectReviewTask(item.lessonId, item.taskId);
  }

  /**
   * 1つ前の項目へ戻る。問題の正解とクイズの回答はどちらもセット内に控えてあるため、
   * 戻って表示しても正解数・連続正解・報酬を数え直さない。
   */
  function backReviewSession() {
    if (!reviewSession || reviewSession.position <= 0) { return; }
    reviewSession.position--;
    saveReviewRun();
    openCurrentReviewItem();
  }

  /** 次の項目へ。問題とクイズを区別せず、出し切ったら結果へ進む。 */
  function advanceReviewItem() {
    if (!reviewSession) {
      goReview();
      return;
    }
    reviewSession.position++;
    if (reviewSession.position >= reviewSession.items.length) {
      finishReviewSession();
      return;
    }
    saveReviewRun();
    openCurrentReviewItem();
  }

  /**
   * セッションを閉じて復習ホームへ戻す。
   *
   * <b>途中のセットの控えはここで消す。</b>続ける場合は、復習ホームにある次のセットの
   * 開始ボタンを使う。終了直後の1画面だけ reviewRun を保ち、同じ項目を続けて出さない。
   */
  function finishReviewSession() {
    var finished = reviewSession && !reviewSession.standalone ? reviewSession : null;
    if (!reviewRun) { startReviewRun(); }
    reviewRun.sets++;
    var setNumber = reviewRun.sets;
    reviewJustFinished = true;
    reviewSession = null;
    clearReviewRun();
    goReview();
    if (finished) {
      showReviewSummaryNotification(finished, setNumber);
    }
  }

  /**
   * 途中で切り上げる（ヘッダの「‹ 復習を終える」）。
   *
   * 画面の中のセッションと出題済み項目は畳むが、<b>控えは消さない</b>。抜け方によって
   * 続きが残る／残らないが変わると、押したボタンを後悔する場面ができてしまう。
   * 復習ホームには「▶ 続きから」が出て、新しい1セットも選べる（→ reviewResumeHtml）。
   */
  function endReviewSession() {
    reviewSession = null;
    reviewJustFinished = false;
    reviewRun = null;
    goReview();
  }

  // ------------------------------------------------------- 復習ホームの描画

  function renderReview() {
    // セットの終了直後でなければ、続けている回ではない（画面の出題済み項目を捨てる）。
    // 残しておくと、あとで開き直したときに「もう解いた」ぶんが出題から抜けたままになる。
    // 途中のセットの控え（localStorage）はこれとは別で、下の resume がそれを見る。
    if (!reviewJustFinished) { reviewRun = null; }
    // 解いている途中で抜けたセット。結果まで進んだ回は finishReviewSession が控えを
    // 消しているので、終了直後もここは必ず null になる。
    var resume = loadReviewRun();
    var candidates = reviewMenuCandidates();
    /*
     * 2つの軸の件数は「もう一方の軸を当てはめたあと」で数える。
     *
     * 押した先に出るものを数えないと札の数字と中身が食い違う ―― たとえば種類を
     * 「クイズ」に絞っているとき、状態の「🔥 苦手」に問題ぶんまで数えた件数を出すと、
     * 押した先の一覧はそれより少なくなる。数え方そのものは絞り込みと同じ関数で決める
     * （別に書くと「苦手 3件」と中身が食い違う → reviewMatchesFilter）。
     */
    var counts = null;      // 状態の札（すべて / 苦手 / ブックマーク）
    var kindCounts = null;  // 種類の札（両方 / 問題 / クイズ）
    var countIn = function (list, test) { return list.filter(test).length; };
    var recount = function () {
      var inKind = candidates.filter(function (entry) {
        return reviewMatchesKind(entry, reviewKind);
      });
      var inFilter = candidates.filter(function (entry) {
        return reviewMatchesFilter(entry, reviewFilter);
      });
      counts = {
        all: inKind.length,
        weak: countIn(inKind, function (e) { return reviewMatchesFilter(e, 'weak'); }),
        bookmark: countIn(inKind, function (e) { return reviewMatchesFilter(e, 'bookmark'); })
      };
      kindCounts = {
        all: inFilter.length,
        task: countIn(inFilter, function (e) { return reviewMatchesKind(e, 'task'); }),
        quiz: countIn(inFilter, function (e) { return reviewMatchesKind(e, 'quiz'); })
      };
    };
    recount();
    // 絞り込んだ先が空になっていたら「すべて」「両方」へ戻す（0件の画面を見せないため）。
    // 片方を戻すともう片方の件数も動くので、戻したあとに数え直す。
    if (reviewFilter === 'weak' && !counts.weak) { reviewFilter = 'all'; recount(); }
    if (reviewFilter === 'bookmark' && !counts.bookmark) { reviewFilter = 'all'; recount(); }
    if (reviewKind === 'task' && !kindCounts.task) { reviewKind = 'all'; recount(); }
    if (reviewKind === 'quiz' && !kindCounts.quiz) { reviewKind = 'all'; recount(); }
    var filter = reviewFilter;
    var kind = reviewKind;
    var sort = reviewSort;
    /*
     * ⏰の数字は<b>絞り込みに追従させない</b>。「期限が来た」は学習全体の溜まり具合で、
     * 一覧をどう絞ったかとは別の話である。
     *
     * 種類を足した回（2026-09-02）には追従させていた ―― 札の件数・⏰・今回のセットが
     * 無関係な3つの数字に見えるという指摘への対処だった。刷新でツールバーの右端に
     * <b>表示件数</b>を置いたのでその役目はあちらへ移り、追従させる理由は無くなった。
     *
     * 追従させたままだと困るのは、<b>絞り込みが localStorage に残る</b>ため。
     * 種類を「クイズ」にしたまま閉じると、次に開いたときも減った数が出て、
     * 溜まり具合を測る数字が前回の選択のせいで小さく見え続ける（利用者の指摘）。
     *
     * 隣の「今回のセット」は絞り込みで動く（絞り込みが出題を決めるため）。同じ枠で
     * 動くものと動かないものが混ざるが、片方は<b>全体の状態</b>、もう片方は
     * <b>これから出すぶん</b>で、別のことを言っている。
     */
    var overdue = countIn(candidates, function (entry) { return entry.overdue; });

    var main = document.getElementById('content');
    var head =
      '  <header class="screen-heading">' +
      '    <h1>復習する</h1>' +
      '  </header>';

    if (!counts.all) {
      main.innerHTML =
        '<div class="menu review-page">' + head +
             reviewResumeHtml(resume) +
        '  <section class="menu-section review-empty">' +
        '    <div><strong>復習できる項目はまだありません</strong>' +
        '    <p>問題を1問クリアするか、確認クイズに答えると、ここで解き直せるようになります。</p></div>' +
        '    <button class="primary-btn" id="reviewEmptyBtn">章を選ぶ</button>' +
        '  </section>' +
        '</div>';
      document.getElementById('reviewEmptyBtn').addEventListener('click', goHome);
      bindReviewResume();
      bindReviewRows(main);
      reviewJustFinished = false;
      main.scrollTop = 0;
      return;
    }

    // 一覧は絞り込んだぶん全部が対象（1項目だけ選ぶ道はいつでも通す）。
    // 並べ替えは一覧だけに効き、出題（next / nextQuizzes）の順は動かさない。
    var pool = sortReviewPool(candidates.filter(function (entry) {
      return reviewMatchesBoth(entry, filter, kind);
    }), sort);
    var pages = Math.max(1, Math.ceil(pool.length / REVIEW_PAGE_SIZE));
    // 絞り込みで件数が減ってページが消えていることがあるので、描く前に丸める
    if (reviewPage >= pages) { reviewPage = pages - 1; }
    var page = reviewPage;
    var shown = pool.slice(page * REVIEW_PAGE_SIZE, (page + 1) * REVIEW_PAGE_SIZE);

    var next = nextReviewEntries(filter, kind);
    var nextQuizzes = buildReviewQuizQueue(filter, kind);
    var sessionSize = next.length + nextQuizzes.length;
    var sessionOverdue = next.filter(function (entry) { return entry.overdue; }).length
      + nextQuizzes.length;

    main.innerHTML =
      '<div class="menu review-page">' + head +
      reviewResumeHtml(resume) +
      '  <section class="menu-hero learning-hero review-hero">' +
      '    <div class="hero-milestone" aria-label="期限が来た復習項目は' + overdue + '件">' +
      // 単位は数字側に付ける。`<small>` の頭に置くと「59」「問 期限が来た」と
      // 段が割れて、読むときに数と単位をつなぎ直すことになる
      '      <b>' + overdue + '<em>件</em></b><small>期限が来た</small>' +
      '    </div>' +
      '    <div class="hero-body">' +
      // 飾りの見出し（SPACED REVIEW / 解き直して定着させる）は置かない。
      // 画面の題（🔁 復習する）と同じことを2度言っていた
      '      <div class="hero-action">' +
      '        <div class="hero-next"><div class="cta-lead">今回のセット</div>' +
      '        <div class="cta-target">' + reviewQueueBreakdown(next.length, sessionOverdue,
                   nextQuizzes.length) + '</div></div>' +
               reviewStartButtonHtml(sessionSize, sessionOverdue, !!resume, !!reviewRun) +
      '      </div>' +
             reviewQuizNoteHtml(filter, kind) +
             reviewCafeNoteHtml() +
      '    </div>' +
      '  </section>' +
      '  <section class="menu-section review-list-section">' +
             reviewToolbarHtml(counts, filter, kindCounts, kind, sort, pool.length) +
      '    <ul class="review-list">' + shown.map(reviewRowHtml).join('') + '</ul>' +
             reviewPagerHtml(page, pages) +
      '  </section>' +
      '</div>';

    var startBtn = document.getElementById('reviewStartBtn');
    // セットの終了直後なら出題済み項目を引き継ぐ。引き継がないと
    // ここを押しただけで、たったいま解いた問題がもう一度出てくる。
    // 「はじめから」だけは、その記録を捨てるために引き継がない。
    if (startBtn) {
      var restart = startBtn.dataset.mode === 'restart';
      startBtn.addEventListener('click', function () {
        startReviewSession(filter, kind, !restart);
      });
    }
    bindReviewResume();
    bindReviewToolbar(main);
    bindReviewRows(main);
    reviewJustFinished = false;
    main.scrollTop = 0;
  }

  /**
   * ヒーローの開始ボタン。
   *
   * 続けているあいだに出し切ったら、押せないままにするのではなく<b>出題済み記録を捨てて
   * 出し直す</b>ボタンにする。クリア済みが2〜3問しか無い人は1セットで出し切ってしまい、
   * 押せないボタンだけが残ると、その日はもう復習できないように見えるため。
   *
   * <b>途中のセットが残っているあいだは「新しいセットを始める」にする</b>（@param resuming）。
   * 上の続きのカードに「続きから」があるので、同じ見た目の太いボタンが2つ並ぶと
   * どちらが続きなのか読めなくなる。押せば控えは差し替わる（→ startReviewRun）。
   * 「途中のセットは終わりにする」の添え書きは外した ―― 「新しい」で足りるうえ、
   * 2行だと字が多くて読みにくい（利用者の指摘）。
   */
  function reviewStartButtonHtml(sessionSize, sessionOverdue, resuming, restartable) {
    if (!sessionSize) {
      // 回答済みクイズが期限前なだけの初回表示では、押しても始まらないボタンを置かない。
      // セットを終えて出し切った場合だけ、served を捨てて同じ項目を出し直せる。
      if (!restartable) { return ''; }
      return '      <button class="primary-btn big stacked-cta" id="reviewStartBtn"'
        + ' data-mode="restart">はじめから復習する'
        + '<small>解いた項目も含める</small></button>';
    }
    if (resuming) {
      return '      <button class="ghost-btn big" id="reviewStartBtn"'
        + ' data-mode="restart">新しいセットを始める</button>';
    }
    // 期限が来ていない日は、押さないことも選べると分かる見た目にする（薄いボタン）。
    // 太いボタンに「やるべきこと」の顔をさせると、期限前の問題まで宿題に見えてしまう
    if (!sessionOverdue) {
      return '      <button class="ghost-btn big stacked-cta" id="reviewStartBtn">'
        + '早めに1セット復習する<small>期限前・やらなくても大丈夫</small></button>';
    }
    return '      <button class="primary-btn big" id="reviewStartBtn">1セット復習する</button>';
  }

  /**
   * 復習がカフェへ何を残したのかを、復習ホームに1行で出す。
   *
   * <b>コインの%は出さない</b>（2026-08-24・利用者の判断）。2026-08-22には
   * 「通してから0コインだったと気づく形にしない」として期限ぶん・早めのぶん両方の額と
   * 残りの本数を始める前に出していたが、説明が多すぎるとして外した。獲得額は提出時の
   * 採点結果の1枚とセット結果の「🪙 N コイン」で分かる（→ [[review-pays-coins]]）。
   *
   * 残すのは倍率だけ ―― これは<b>この先の報酬に効き続ける</b>ので、他の画面を見ても
   * 「復習で積み上がったぶん」だとは読めない。まだ +0.00 のうちは何も出さない
   * （起きていないことの説明になる）。
   */
  function reviewCafeNoteHtml() {
    var cafe = cafeState();
    var brand = Number(cafe.reviewBrandBasisPoints || 0);
    if (Math.round(brand / 100) < 1) { return ''; }   // 表示が +0.00 になる分
    return '      <p class="hero-sub review-cafe-note">これまでの復習で、もらえるコインの倍率 +'
      + multiplierText(brand) + '</p>';
  }

  /**
   * 「今回のセット」の内訳。期限切れ・それを埋める早めの復習・クイズを1行で出す。
   *
   * 期限が来ていないものまで同じ顔で出すと「なぜこれが出たのか」が分からなくなるので、
   * 補充ぶんはそう見えるようにしておく。
   *
   * <b>クイズの数もここに入れる。</b>以前はヒーローに「🧠 問題のあとに確認クイズ N問が
   * 続きます」の1行を別に出していたが、数を言っているだけなので内訳へ寄せた
   * （2026-09-02・説明を削る回）。
   */
  function reviewQueueBreakdown(taskCount, sessionOverdue, quizCount) {
    if (!taskCount && !quizCount) {
      return reviewRun ? '続けて出せる項目は出し切りました' : '今日は出題する項目はありません';
    }
    var parts = [];
    // 期限切れの数はクイズも含む（クイズは期限が来たものだけ出る → buildReviewQuizQueue）
    var overdueTasks = Math.max(0, sessionOverdue - quizCount);
    var early = taskCount - overdueTasks;
    if (overdueTasks) { parts.push('期限切れ ' + overdueTasks + '問'); }
    if (early > 0) { parts.push('早めの復習 ' + early + '問'); }
    if (quizCount) { parts.push('クイズ ' + quizCount + '問'); }
    return parts.join(' ＋ ');
  }

  /**
   * <b>クイズが今日は出ないことだけ</b>を1行で出す。
   *
   * 出る日にその数を書くのはやめた（内訳の「クイズ N問」が同じことを言っている →
   * {@link reviewQueueBreakdown}）。**出ない日の案内は残す** ―― 黙って消えると
   * 「クイズが出なくなった」と読めてしまうためで、次に出る日まで書く。
   *
   * <b>種類を「問題」に絞っているときは何も出さない。</b>絞った本人が外したものなので、
   * 「今日はありません」と書くと出す予定が無かったように読めてしまう。
   *
   * 📣ひらめきメガホンの解放条件（連続正解の数）はここへ出さない。まだ手に入れていない
   * アイテムとその条件を学習の画面で明かすのは、先の楽しみを削るため
   * （2026-08-26に利用者から「ネタバレなので消してほしい」と指摘）。
   */
  function reviewQuizNoteHtml(filter, kind) {
    if (kind === 'task') { return ''; }
    if (buildReviewQuizQueue(filter, kind).length) { return ''; }
    var wait = nextQuizDueText();
    return wait
      ? '      <p class="hero-sub review-quiz-note">確認クイズは今日はありません（'
        + esc(wait) + '）</p>'
      : '';
  }

  /**
   * 解いている途中で抜けたセットへ戻る道（→ saveReviewRun のまえがき）。
   *
   * <b>何項目目まで進んでいたかを先に出す。</b>「続きから」だけでは、押した先が
   * 前のセットの続きなのか新しいセットなのかが読めない。
   *
   * 隣に「はじめから」は置かない。すぐ下のヒーローの「新しいセットを始める」と同じ働きで、
   * 2つ並ぶと違いを探させてしまう（利用者の判断）。続きをやらないと決めた人は
   * そちらを押せばよく、続きを終わらせるために1問開く必要もない。
   */
  function reviewResumeHtml(resume) {
    if (!resume) { return ''; }
    var set = resume.set;
    var where = (Number(set.position) + 1) + ' / ' + set.items.length + '項目目';
    var detail = [];
    if (Number(set.cleared || 0)) { detail.push('ここまで' + set.cleared + '問に正解'); }
    var answeredQuizzes = Object.keys(set.quizAnswers || {}).length;
    if (answeredQuizzes) { detail.push('クイズ' + answeredQuizzes + '問に回答'); }
    // 何で絞って始めたセットかを書く。書かないと、続きの中身が復習ホームのいまの
    // 絞り込みと違って見える（「クイズだけ」で始めた続きに問題が入っていない、など）
    var startedWith = [];
    if (resume.filter !== 'all') { startedWith.push(reviewFilterLabel(resume.filter)); }
    if (resume.kind && resume.kind !== 'all') { startedWith.push(reviewKindLabel(resume.kind)); }
    if (startedWith.length) {
      detail.push('「' + startedWith.join(' · ') + '」で始めたセットです');
    }
    return '<section class="menu-section review-resume">' +
      '<div><strong>' + (Number(resume.run.sets || 0) + 1) + 'セット目の途中です（'
        + where + '）</strong>' +
      // 期限と苦手度がもう動いていること・日付が変わると1セット目に戻ることは書かない
      // （2026-08-24。どちらも読んでも操作が変わらない仕組みの説明で、
      // 「続きから」と「新しいセットを始める」はそれ無しでも選べる）
      '<p>' + (detail.length ? detail.join(' · ') + '。' : '') + '</p></div>' +
      '<button class="primary-btn" id="reviewResumeBtn">続きから</button>' +
      '</section>';
  }

  function bindReviewResume() {
    var go = document.getElementById('reviewResumeBtn');
    if (go) { go.addEventListener('click', resumeReviewRun); }
  }

  /**
   * 一覧の上に置く1列 ―― 並び順・状態・種類。
   *
   * <b>札を並べるのをやめて選択にした</b>（2026-09-02・利用者の依頼で刷新）。
   * 6つの札は2列に分けても場所を取り、絞り込みがヒーローの中に埋もれていた。
   * 選択なら3つが1行に収まり、<b>件数を選択肢の中に書ける</b>ので札の数字も残る。
   *
   * 置き場所は一覧のすぐ上。状態と種類は「今回のセット」にも効くので、
   * すぐ上のヒーローの件数がその場で動くのが見える。
   *
   * 件数は「もう一方の軸を当てはめたあと」の数（→ renderReview の recount）。
   */
  function reviewToolbarHtml(counts, filter, kindCounts, kind, sort, shown) {
    return '<div class="review-toolbar">' +
      reviewSelectHtml('reviewSortSelect', '並び順', sort,
        REVIEW_SORTS.map(function (option) {
          return { id: option.id, label: option.label };
        })) +
      reviewSelectHtml('reviewFilterSelect', '状態', filter, [
        { id: 'all', label: 'すべて', count: counts.all },
        { id: 'weak', label: '苦手', count: counts.weak },
        { id: 'bookmark', label: 'ブックマーク', count: counts.bookmark }
      ]) +
      reviewSelectHtml('reviewKindSelect', '種類', kind, [
        { id: 'all', label: '両方', count: kindCounts.all },
        { id: 'task', label: '問題', count: kindCounts.task },
        { id: 'quiz', label: 'クイズ', count: kindCounts.quiz }
      ]) +
      '<span class="review-toolbar-count">' + shown + '件</span>' +
      '</div>';
  }

  /**
   * 1つの選択。件数を持つ選択肢は「ラベル（N）」にして、0件なら選べないままにする
   * ―― 選べてしまうと押した先が空の一覧になる（→ 取り返しのつかない要素を作らない）。
   */
  function reviewSelectHtml(id, label, current, options) {
    return '<label class="review-select">' +
      '<span class="review-select-label">' + esc(label) + '</span>' +
      '<select id="' + id + '">' +
      options.map(function (option) {
        var empty = option.count === 0;
        return '<option value="' + option.id + '"' +
          (option.id === current ? ' selected' : '') + (empty ? ' disabled' : '') + '>' +
          esc(option.label) +
          (option.count == null ? '' : '（' + option.count + '）') +
          '</option>';
      }).join('') + '</select></label>';
  }

  /**
   * ページ送り。1ページに収まるなら何も出さない。
   *
   * 番号を並べるのではなく「前へ / 何ページ目 / 次へ」にしてある ―― 4章ぶんでも
   * 20ページを超えるので、番号を全部並べると一覧より帯のほうが長くなる。
   */
  function reviewPagerHtml(page, pages) {
    if (pages <= 1) { return ''; }
    return '<nav class="review-pager" aria-label="一覧のページ送り">' +
      '<button type="button" class="ghost-btn small" id="reviewPrevPage"'
        + (page <= 0 ? ' disabled' : '') + '>‹ 前へ</button>' +
      '<span class="review-pager-at">' + (page + 1) + ' / ' + pages + '</span>' +
      '<button type="button" class="ghost-btn small" id="reviewNextPage"'
        + (page + 1 >= pages ? ' disabled' : '') + '>次へ ›</button>' +
      '</nav>';
  }

  function bindReviewToolbar(host) {
    var wire = function (id, apply) {
      var select = host.querySelector('#' + id);
      if (select) {
        select.addEventListener('change', function () { apply(select.value); });
      }
    };
    wire('reviewSortSelect', setReviewSort);
    wire('reviewFilterSelect', setReviewFilter);
    wire('reviewKindSelect', setReviewKind);
    var prev = document.getElementById('reviewPrevPage');
    if (prev) { prev.addEventListener('click', function () { setReviewPage(reviewPage - 1); }); }
    var next = document.getElementById('reviewNextPage');
    if (next) { next.addEventListener('click', function () { setReviewPage(reviewPage + 1); }); }
  }

  /**
   * 一覧の1行。問題とクイズが同じ一覧に混ざるので、<b>どちらなのかを札で出す</b>。
   *
   * 以前は副題の末尾（`· 確認クイズ Q1` / `· 問題2`）でしか見分けられなかった。
   * 11pxの副題を読まないと種類が分からないため、100行を超える一覧では
   * 「クイズだけ拾う」ことができなかった（2026-09-02・利用者の指摘）。
   * 種類の絞り込みと同じ言葉・同じ絵にしてあるので、札と札が対応して読める。
   *
   * 期限と、その左の札（苦手度 / 前回の正誤）は {@link reviewRowTailHtml} が
   * 1つの枠にまとめる ―― 行の種類で位置が変わらないようにするため。
   */
  function reviewRowHtml(entry) {
    var chapter = chapterOf(entry.lesson.id);
    var lesson = entry.lesson;
    var place = chapter ? '第' + displayChapterNumber(chapter) + '章 · ' : '';
    if (entry.kind === 'quiz') {
      var state = quizReviewState(entry.result);
      return '<li class="review-row">' +
        '<button type="button" class="review-row-main" data-lesson="' + esc(lesson.id) + '"' +
        ' data-quiz="' + entry.index + '">' +
        '<span class="review-row-id">' + esc(displayLessonId(lesson)) + '</span>' +
        reviewRowKindHtml('quiz') +
        '<span class="review-row-copy"><strong>' + esc(entry.question) + '</strong>' +
        // 種類は左の札で言っているので、副題では「確認クイズ」と繰り返さない
        '<small>' + place + esc(lesson.title) + ' · Q' + (entry.index + 1) + '</small></span>' +
        reviewRowTailHtml(entry,
          '<span class="quiz-bookmark-state' + state.cls + '">' + esc(state.text) + '</span>') +
        '</button>' +
        quizBookmarkButtonHtml(lesson, entry.index) +
        '</li>';
    }
    return '<li class="review-row">' +
      '<button type="button" class="review-row-main" data-lesson="' + esc(lesson.id) + '"' +
      ' data-task="' + esc(entry.task.id) + '">' +
      '<span class="review-row-id">' + esc(displayLessonId(lesson)) + '</span>' +
      reviewRowKindHtml('task') +
      '<span class="review-row-copy"><strong>' + esc(lesson.title) + '</strong>' +
      '<small>' + place +
      esc(entry.task.label) + (lesson.taskCount > 1 ? ' · 問題' + esc(entry.task.id) : '') +
      '</small></span>' +
      reviewRowTailHtml(entry, reviewStandingHtml(entry)) +
      '</button>' +
      bookmarkButtonHtml(lesson.id, entry.task) +
      '</li>';
  }

  /**
   * 行の種類の札。言葉は種類の絞り込みの選択肢に合わせる（→ reviewToolbarHtml）。
   */
  function reviewRowKindHtml(kind) {
    var quiz = kind === 'quiz';
    return '<span class="review-row-kind" data-kind="' + (quiz ? 'quiz' : 'task') + '"'
      + ' title="' + (quiz ? '確認クイズ' : 'コードを書く問題') + '">'
      + '<span class="review-row-kind-text">' + (quiz ? 'クイズ' : '問題') + '</span></span>';
  }

  /**
   * 行の右端にまとめる2つの札（期限と、苦手度 / 前回の正誤）。
   *
   * <b>1つの枠に入れて、その枠だけを右へ寄せる。</b>以前は札それぞれに
   * `margin-left: auto` が付いていた ―― クイズの行では余白が2つの札へ半分ずつ配られ、
   * 期限の札が行の真ん中あたりへ浮いていた（2026-09-02・利用者の指摘）。問題の行では
   * 苦手度の札に `auto` が無いぶん右へ寄っていたので、<b>行の種類で期限の位置が
   * 変わって</b>いた。枠を1つにすれば、寄せ方を決める場所も1つになる。
   *
   * 期限は右端に置く。左の札は苦手度0だと空なので、逆に並べると間に穴が空いて見える。
   */
  function reviewRowTailHtml(entry, standingHtml) {
    return '<span class="review-row-tail">' + standingHtml +
      '<span class="review-due' + (entry.overdue ? ' overdue' : '') + '">' +
      esc(reviewDueText(entry)) + '</span></span>';
  }

  /** 答え合わせの状態。色だけに頼らないよう、言葉も一緒に返す。 */
  function quizReviewState(result) {
    return result.correct
      ? { text: '正解', cls: ' is-ok' }
      : { text: '不正解', cls: ' is-ng' };
  }

  /** 一覧の行を、問題またはクイズの1項目だけを復習する画面へ繋ぐ。 */
  function bindReviewRows(host) {
    Array.prototype.forEach.call(host.getElementsByClassName('review-row-main'), function (button) {
      button.addEventListener('click', function () {
        if (button.dataset.quiz != null) {
          selectReviewQuiz(button.dataset.lesson, Number(button.dataset.quiz));
          return;
        }
        selectReviewTask(button.dataset.lesson, button.dataset.task);
      });
    });
    bindBookmarkButtons(host);
  }

  /**
   * 一覧の1行に出す問い文。
   *
   * 問いに ``` のコード欄が付いていることがあるので、最初のコード欄より前だけを使う。
   * 全体を詰めると「次のコードの出力はどれでしょう。javaSystem.out.print("A"); …」のように
   * コードが混ざって、どの問いなのか読めなくなる。
   */
  function questionHeadline(question) {
    var text = String(question || '');
    var head = text.split('```')[0];
    return plainText(head.trim() ? head : text);
  }

  /** Markdownの記法を落とした素の文。一覧の1行に詰めるときに使う。 */
  function plainText(markdown) {
    var box = document.createElement('div');
    box.innerHTML = renderMarkdown(markdown || '');
    return (box.textContent || '').replace(/\s+/g, ' ').trim();
  }

  // --------------------------------------------------- 復習で1問を解き直す

  /**
   * この問題で読み直したい単元。<b>同じ到達目標を掲げる、それより前のレッスン</b>を集める。
   *
   * <p>章末演習や総合問題の解説は、章の要点をまとめた早見表か、その回だけの短い説明である。
   * 忘れた文法を思い出すには足りないので、それを教えたレッスンの解説も並べる。</p>
   *
   * <p>紐づけは教材の `objectiveIds` から引く（章末演習は自分が測る目標を並べていて、
   * その目標を教えたレッスンが前にある）。**前のレッスンだけ**を見るのが要点で、後ろも
   * 拾うと「`20-2` の復習で `20-5` の解説が出る」ように逆流する。</p>
   */
  /**
   * 章末演習・総合問題の見分け。教材の題名の付け方（`章末演習：…`）と、
   * <b>掲げている目標をすべて前のレッスンが教えていること</b>の両方で判断する。
   * 題名だけだと将来の改名で外れ、目標の共有だけだと `2-2`（`2-1` と同じ目標を持つ
   * ふつうのレッスン）まで拾ってしまう。
   */
  var EXERCISE_TITLE = /^(章末演習|総合演習|総合問題|最終問題|中間演習)/;

  function isCombinationLesson(lesson) {
    return EXERCISE_TITLE.test(lesson.title || '') && sourceLessonsFor(lesson).length > 0;
  }

  function sourceLessonsFor(lesson) {
    var ids = lesson.objectiveIds || [];
    if (!ids.length) { return []; }
    var lessons = allLessons();
    var here = lessons.indexOf(lesson);
    if (here < 0) { return []; }
    var earlier = lessons.slice(0, here);
    var shares = earlier.filter(function (other) {
      return (other.objectiveIds || []).some(function (id) { return ids.indexOf(id) >= 0; });
    });
    // 掲げた目標を1つでも自分で教えていれば、ふつうのレッスン（自分の解説を読ませる）
    if (!shares.length) { return []; }
    // 章末演習は章の内容を組み合わせる回なので、同じ章の前のレッスンをすべて並べる。
    // 目標の紐づけだけに絞ると、`7-6` で「オーバーロード」の単元が落ちてしまう
    // （章末演習が掲げているのは `ch07-o1` と `ch07-o5` の2つだけ）。
    var chapter = chapterOf(lesson.id);
    var sameChapter = chapter ? earlier.filter(function (other) {
      var own = chapterOf(other.id);
      return own && own.id === chapter.id && (other.objectiveIds || []).length > 0;
    }) : [];
    return earlier.filter(function (other) {
      return shares.indexOf(other) >= 0 || sameChapter.indexOf(other) >= 0;
    });
  }

  /**
   * 復習の「解説」の段。学習と同じ1枚の紙で、章末演習では元の単元の解説を畳んで後ろに並べる。
   *
   * 以前は問題の上に折りたたみで置いていた。畳んでいても1行ぶん問題を押し下げ、開けば問題が
   * 画面の外へ出ていたので、学習と同じく別の段にした（2026-12・利用者の指摘）。
   */
  function reviewExplainHtml(lesson) {
    var sources = isCombinationLesson(lesson) ? sourceLessonsFor(lesson) : [];
    return '  <div class="step-read" id="stepRead" hidden>' +
      '    <header class="lesson-head"><h1 class="lesson-h1">' +
      '      <span class="lesson-h1-id">' + esc(displayLessonId(lesson)) + '</span>' + esc(lesson.title) +
      '    </h1></header>' +
      '    <section class="card card-explain">' + renderMarkdown(lesson.explanation) + '</section>' +
      (sources.length
        ? '    <section class="review-sources"><h2 class="card-h">この問題で使う単元の解説</h2>' +
          sources.map(function (source) {
            return '<details class="review-explain-source" data-lesson="' + esc(source.id) + '">' +
              '<summary><span class="lesson-h1-id">' + esc(displayLessonId(source))
              + '</span>' + esc(source.title) + '</summary>' +
              '<div class="review-explain-source-body">'
              + renderMarkdown(source.explanation) + '</div></details>';
          }).join('') + '</section>'
        : '') +
      '    <div class="step-next">' +
      '<button class="primary-btn" id="reviewToTaskBtn" type="button">問題へ戻る</button></div>' +
      '  </div>';
  }

  /**
   * 復習で開く1問。
   *
   * 通常のレッスン画面と違い、その問題だけを出し、いつも問題の段から始める（解説は隣の段）。
   * 復習で見たいのは「いま解けるか」なので、解説とサンプルを毎回抜けてくるより
   * 1問に絞ったほうが短く回せる。問題のかたまり自体は
   * {@link buildTaskBlock} をそのまま使う（エディタ・ヒント・採点の作りを分けないため）。
   *
   * <b>問題の上下には何も足さない。</b>かたまりの高さは窓いっぱいに決めてあるので、1行でも足すと
   * ページがスクロールする。以前は帯・パンくず・題名・解説・フッタを積んでいて、窓の高さに
   * よらず286pxはみ出していた（2026-12・利用者の指摘）。いまは居場所と段をヘッダ
   * （{@link renderLessonBar}）、前後の移動を問題の見出し（{@link renderReviewNav}）が持つ。
   */
  function renderReviewTask() {
    var lesson = findLesson(currentId);
    var task = lesson && findTask(lesson, reviewTaskId);
    var main = document.getElementById('content');
    if (!task) {
      main.innerHTML = '<div class="loading">問題が見つかりません</div>';
      return;
    }

    editors = {};
    main.innerHTML =
      '<article class="lesson-view review-view">' +
         reviewExplainHtml(lesson) +
      '  <section class="tasks" id="tasks"></section>' +
      '</article>';

    document.getElementById('tasks')
      .appendChild(buildTaskBlock(lesson, task, taskIndexOf(lesson, task), { review: true }));
    // 元の単元の解説は、その単元のふりがなで出す（いまの問題のものより先に付ける）
    Array.prototype.forEach.call(main.getElementsByClassName('review-explain-source'), function (source) {
      furigana.apply(source, source.dataset.lesson);
    });
    furigana.apply(main, lesson.id);
    // 挿してから呼ぶ（開示済みヒントと模範解答ボタンは id で要素を引く）
    renderRevealedHints(lesson, task);
    var answer = reviewAnswer(lesson, task);
    if (answer) {
      if (task.type === 'project' || task.type === 'runtime-lab') {
        editors[task.id].setFiles(answer.files);
      } else {
        editors[task.id].setValue(answer.code);
      }
      renderJudgement(answer.result, task.id);
      maybeShowSolutionButton(lesson.id, task.id);
    }
    // カフェへ寄り道しても「📚 学習」でここへ帰れるようにする（→ rememberLessonScroll）
    paintedReview = { lessonId: lesson.id, taskId: task.id, quiz: false };

    document.getElementById('reviewToTaskBtn').addEventListener('click', function () {
      showLessonStep('task-' + task.id);
    });
    renderReviewNav(!!answer);
    if (answer) { renderTaskEase(); }
    stepScroll = {};
    history.replaceState({ jqLesson: stepRoute(), jqStep: 'task-' + task.id }, '');
    paintLessonStep(lesson, 'task-' + task.id);
    main.scrollTop = 0;
    if (reviewInFocus) { enterTaskFocus(task.id); }
  }

  /**
   * このセットで正解済みの問題へ戻ったときに復元する、コードと採点結果。
   *
   * 通常の保存済みコードは使わない。復習は毎セットひな形から始めるため、ここで見るのは
   * {@link rememberReviewAnswer} が<b>いまのセットで正解した回</b>だけである。古い控えや
   * 手で壊された localStorage で描画が止まらないよう、問題の型に必要な形も確かめる。
   */
  function reviewAnswer(lesson, task) {
    var answers = reviewSession && reviewSession.answers;
    var answer = answers && answers[lesson.id + '#' + task.id];
    var result = answer && answer.result;
    if (!result || result.allPass !== true) { return null; }
    if (task.type === 'project' || task.type === 'runtime-lab') {
      if (!answer.files || typeof answer.files !== 'object') { return null; }
    } else if (typeof answer.code !== 'string') {
      return null;
    }
    if (task.type === 'runtime-lab' && !Array.isArray(result.checks)) { return null; }
    if (task.type === 'artifact' && !Array.isArray(result.checks)) { return null; }
    if (!result.runtimeLab && !result.project && !result.artifact
        && !Array.isArray(result.cases)) { return null; }
    return answer;
  }

  // ------------------------------------------- 復習でクイズを1問ずつ解き直す

  /**
   * 復習の段で出すクイズ1問。
   *
   * <b>前の答えと解説は出さない。</b>答えが見えている状態で数えると、押すだけで
   * 連続が並んでしまう（レッスン画面の答え直しを数えないのと同じ理由）。
   * 答えたあとだけ、その回の結果と解説を見せる。
   */
  function renderReviewQuiz(answered) {
    if (!reviewSession) { return; }
    var entry = currentReviewItem();
    if (!entry || entry.kind !== 'quiz') {
      openCurrentReviewItem();
      return;
    }
    var lesson = entry && findLesson(entry.lessonId);
    var quiz = lesson && (lesson.quizzes || [])[entry.index];
    if (!quiz) {
      finishReviewSession();
      return;
    }
    var main = document.getElementById('content');

    main.innerHTML =
      '<article class="lesson-view review-view review-quiz-view">' +
      '  <div class="task-block-head">' +
      '    <h2 class="task-no">クイズ</h2>' +
      '    <span class="task-lesson">' + lessonPlaceHtml(lesson,
             lesson.quizzes.length > 1 ? 'Q' + (entry.index + 1) : '') + '</span>' +
      '    <span class="quiz-note">チップは出ません</span>' +
      '    <span class="task-head-status"></span>' +
      '    <nav class="review-nav" id="reviewNav" aria-label="復習の進み方"></nav>' +
      '  </div>' +
      '  <section class="card card-quiz">' + reviewQuizItemHtml(lesson, quiz, entry.index, answered) + '</section>' +
      '</article>';
    furigana.apply(main, lesson.id);

    // カフェへ寄り道しても「📚 学習」でここへ帰れるようにする（→ rememberLessonScroll）。
    // 答えたかどうかも控える ―― 控えたセット（jq-review-run）が無いときは、
    // ここから答え合わせの状態ごと開き直す（→ resumeReviewFromCafe）
    paintedReview = {
      lessonId: entry.lessonId, taskId: null, quiz: true, index: entry.index,
      answered: answered || null
    };
    // しおりは答える前もあとも押せる（間違えた回こそ付けたい）。選択肢と違って
    // 答えたあとも紐づけを外さない
    bindBookmarkButtons(main);
    if (!answered) {
      Array.prototype.forEach.call(main.getElementsByClassName('quiz-choice'), function (btn) {
        btn.addEventListener('click', function () {
          answerReviewQuiz(Number(btn.dataset.choice));
        });
      });
    }
    lessonStep = 'quiz';
    renderLessonBar();
    renderReviewNav(!!answered);
    // 間違えた回には出さない（理解したと言える回ではない）
    if (answered && answered.correct) {
      renderReviewEase({
        key: 'quiz:' + entry.lessonId + '#' + entry.index, lessonId: entry.lessonId, quizIndex: entry.index
      });
    }
    main.scrollTop = 0;
  }

  /** 復習で出すクイズの本体。{@code answered} が来た回だけ結果と解説を足す。 */
  function reviewQuizItemHtml(lesson, quiz, index, answered) {
    var choices = quiz.choices.map(function (text, i) {
      return quizChoiceHtml(text, i, answered, 'type="button"' + (answered ? ' disabled' : ''));
    }).join('');
    return '<div class="quiz-item">' +
      '  <div class="quiz-item-head">' +
      '    <div class="quiz-q">' + renderMarkdown(quiz.question) + '</div>' +
           quizBookmarkButtonHtml(lesson, index) +
      '  </div>' +
      '  <div class="quiz-choices">' + choices + '</div>' +
         quizFeedbackHtml(answered) +
      '  <div class="review-ease" id="reviewEase"></div>' +
      '</div>';
  }

  /**
   * 復習のクイズへ答える。
   *
   * {@code review} を付けて投げるので、サーバはチップを払わず、選んだ答えも残さない
   * （★と正解数は動かない ― 復習で間違えて★を失わないため）。
   */
  function answerReviewQuiz(choice) {
    var entry = currentReviewItem();
    if (!entry || entry.kind !== 'quiz' || reviewQuizAnswer(entry)) { return; }
    var session = reviewSession;
    Array.prototype.forEach.call(document.querySelectorAll('.review-quiz-view .quiz-choice'),
      function (button) { button.disabled = true; });
    api('quiz', {
      lessonId: entry.lessonId, index: entry.index, choice: choice, review: true
    })
      .then(function (res) {
        var unlocked = applyDelta(res.delta);
        renderHeader();
        // 答えた＝この回で手を付けた。画面を離れていても記録は残っているので、
        // 下の打ち切りより先に印を付ける
        noteReviewServedQuiz(entry.lessonId, entry.index);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
        // 応答を待つ間に復習を終えた場合は、閉じたセットを画面へ戻さない。
        if (reviewSession !== session) { return; }
        var answered = {
          choice: choice, correct: res.correct,
          answer: res.answer, explanation: res.explanation
        };
        reviewSession.quizAnswers = reviewSession.quizAnswers || {};
        reviewSession.quizAnswers[entry.lessonId + '#' + entry.index] = answered;
        saveReviewRun();
        var current = currentReviewItem();
        if (current && current.kind === 'quiz'
            && current.lessonId === entry.lessonId && current.index === entry.index) {
          renderReviewQuiz(answered);
        } else {
          openCurrentReviewItem();
        }
        // 正誤と解説はクイズの札にそのまま出ている。アイテムが解放されたときだけ上で知らせる
      })
      .catch(function (error) {
        if (reviewSession === session) { renderReviewQuiz(); }
        toastError(error);
      });
  }

  /** セット内で回答済みならその内容を返す。戻ったクイズを再送信しないための控え。 */
  function reviewQuizAnswer(entry) {
    var answers = reviewSession && reviewSession.quizAnswers;
    return answers && entry ? answers[entry.lessonId + '#' + entry.index] || null : null;
  }

  function taskIndexOf(lesson, task) {
    var index = 0;
    lesson.tasks.forEach(function (candidate, i) {
      if (candidate.id === task.id) { index = i; }
    });
    return index;
  }

  /**
   * 見出しに添える、教材の中での場所（「1-1 Hello, Java! · 問題1」）。
   *
   * 復習では、教材での番号を見出しの「問題」「クイズ」に付けない。ヘッダに「3 / 7項目」と
   * 出ている隣に「問題1」とあると、復習の1問目なのか教材の1問目なのかが読めない
   * （2026-12・利用者の指摘）。番号はレッスン名に続けて、復習ホームの一覧と同じ書き方にする。
   */
  function lessonPlaceHtml(lesson, name) {
    return esc(displayLessonId(lesson)) + ' ' + esc(lesson.title) + (name ? ' · ' + esc(name) : '');
  }

  /** 復習のヘッダに出す現在地。セットの何項目目か、1問だけ開いているのか。 */
  function reviewProgressText() {
    return reviewSession && !reviewSession.standalone
      ? (reviewSession.position + 1) + ' / ' + reviewSession.items.length + '項目'
      : '1問だけ復習中';
  }

  /**
   * ヘッダの「‹」に出す行き先。
   *
   * 「終える」と言うのはセットを解いている途中だけ。1項目だけ開いているときは終えるものが無い。
   * <b>セッションの有無では見分けない</b> ―― クイズは1項目でもセッションの形が要る
   * （出題の位置をそこから引く）ので、有無で見分けると問題とクイズで言葉が食い違う。
   */
  function reviewBackLabel() {
    return reviewSession && !reviewSession.standalone ? '復習を終える' : '復習メニューへ';
  }

  /**
   * 通ったときのひとこと。<b>苦手度が付いていた問題にだけ「下がった」と言う。</b>
   *
   * 苦手度0の問題は通しても0のまま（{@code addReviewWeight} が0で頭打ち）なので、
   * 「下がりました」は起きていないことになる。無条件に言うと嘘になる（2026-08-21）。
   * 合格の1枚に出す（→ passPanelHtml）。
   *
   * 0の側で「安定しています」と言わないのは、主語が問題になって「問題そのものが
   * 落ち着いている」と読めるため（一覧のバッジ `安定` は短いラベルなので成り立つ）。
   * 言いたいのは解く側のことなので、そちらを主語にする。
   *
   * 苦手度は提出の応答で入れ替わっているため（{@code applyDelta}）、読むのは今の値でよい。
   */
  function reviewClearedLead() {
    var lesson = findLesson(currentId);
    var task = lesson && findTask(lesson, reviewTaskId);
    return Number(task && task.reviewWeight || 0) > 0
      ? 'お見事！ 出題頻度が下がりました'
      : 'お見事！ しっかり身についています';
  }

  /*
   * ------------------------------------------------- 「もう理解した」で先送りする
   *
   * あまりに簡単な問題が何度も出てくるのが面倒、という声から足した（2026-08-22・利用者の依頼）。
   * 忘却曲線は通した回数で少しずつ間隔を伸ばすので、最初から書ける問題にも数回付き合うことに
   * なる ―― その数回を1回で済ませる操作である。飛ばす先はサーバが持つ最上位（120日後）で、
   * 日数は `/api/state` の `reviewEaseDays` から読む（画面に数字を書かない）。
   *
   * <b>押した直後だけ戻せる。</b>控えはサーバのメモリに1つだけあり、次の問題へ進むと
   * ボタンごと消える。戻せなくなっても期限前の問題は復習ホームの一覧から選び直せるので
   * 行き止まりにはならない（→ 取り返しのつかない要素を作らない方針）。
   */

  /**
   * 直前に先送りした1件。`{ key, days }` か null。
   *
   * <b>鍵を持たせて、今出ている問題と一致したときだけ「戻す」を出す。</b>次の問題へ進んだ
   * ときに消し忘れても、鍵が違えばボタンは押す前の形で出る（消す場所を数え漏らしても
   * 「別の問題に『戻す』が付いている」画面にはならない）。
   */
  var reviewEased = null;

  /** 「もう理解した」で飛ぶ先の日数。サーバが持つ間隔表の最上位。 */
  function reviewEaseDays() {
    var days = state && state.progress ? Number(state.progress.reviewEaseDays) : NaN;
    return isFinite(days) && days > 0 ? days : 120;
  }

  /**
   * 「もう理解した」と、それを押したあとの表示。
   *
   * <b>いまの状態は文字、これからする操作はボタン</b>、と形を分ける。以前はどちらの状態も
   * 「120日後まで出しません」と書いたボタン1つで、押す前なのか押したあとなのかが読めなかった
   * （2026-12・利用者の指摘）。押す前は「押すとどうなるか」をボタンの下に添え、押したあとは
   * 状態を枠のない文字にして、ボタンは「元に戻す」だけにする。
   *
   * ボタンの見た目を ghost にしてあるのは、復習の主動線があくまで「解いて次へ」で、こちらは
   * 寄り道の操作だからである（主ボタンと同じ強さで並べると、飛ばすほうへ誘ってしまう）。
   */
  function reviewEaseButtonHtml(key) {
    var eased = reviewEased && reviewEased.key === key ? reviewEased : null;
    var button = '<button class="ghost-btn' + (eased ? ' small' : '') + '" id="reviewEaseBtn" type="button"'
      + ' aria-describedby="reviewEaseNote">' + (eased ? '元に戻す' : 'もう理解した') + '</button>';
    return eased
      ? '<b class="review-ease-done" id="reviewEaseNote">' + CHECK_ICON + eased.days + '日後まで出しません</b>' + button
      : button + '<small id="reviewEaseNote">押すと、次に出るのは' + reviewEaseDays() + '日後になります</small>';
  }

  /**
   * 「もう理解した」を置く。<b>通ったときだけ</b>呼ぶ（解く前から出すと、解かずに先送りできる）。
   *
   * 置き場所は、通ったことを知らせている所のすぐそば ―― 問題なら合格の1枚の中、クイズなら解説の下。
   */
  function renderReviewEase(target) {
    var host = document.getElementById('reviewEase');
    if (!host) { return; }
    host.innerHTML = reviewEaseButtonHtml(target.key);
    document.getElementById('reviewEaseBtn').addEventListener('click', function () { toggleReviewEase(target); });
  }

  function renderTaskEase() {
    renderReviewEase({
      key: 'task:' + currentId + '#' + reviewTaskId, lessonId: currentId, taskId: reviewTaskId, quizIndex: -1
    });
  }

  /** 現在位置から進むボタンの文言。次の種類だけを短く知らせる。 */
  function reviewNextButtonLabel() {
    if (!reviewSession || reviewSession.position + 1 >= reviewSession.items.length) {
      return 'セットの結果へ →';
    }
    return reviewSession.items[reviewSession.position + 1].kind === 'quiz'
      ? '次のクイズへ →'
      : '次の問題へ →';
  }

  /**
   * 「もう理解した」を押した（または「戻す」を押した）。
   *
   * 期限はサーバが決めるので、返ってきた日数をそのままボタンへ出す。断られたとき
   * （未クリア・控えが無い）はボタンの形を戻して理由を出す ―― 黙って何も起きないのが最悪。
   */
  function toggleReviewEase(target) {
    var undo = !!(reviewEased && reviewEased.key === target.key);
    var body = { lessonId: target.lessonId, undo: undo };
    if (target.quizIndex >= 0) { body.quizIndex = target.quizIndex; } else { body.taskId = target.taskId; }
    var btn = document.getElementById('reviewEaseBtn');
    if (btn) { btn.disabled = true; }
    api('review/ease', body)
      .then(function (res) {
        applyDelta(res.delta);
        if (res.eased) {
          reviewEased = { key: target.key, days: Number(res.reviewDueDays || reviewEaseDays()) };
        } else if (res.undone) {
          reviewEased = null;
        } else {
          reviewEased = null;
          toast(undo
            ? '元の期限へ戻せませんでした（次の問題へ進んだあとは戻せません）'
            : 'この問題はまだ復習の対象ではありません');
        }
        renderReviewEase(target);
        // 描き直すとボタンが入れ替わる。キーボードで押した人の居場所を失わせない
        var next = document.getElementById('reviewEaseBtn');
        if (next && document.activeElement === document.body) { next.focus({ preventScroll: true }); }
      })
      .catch(function (err) { reviewEased = null; renderReviewEase(target); toastError(err); });
  }

  /**
   * 前後の項目へ移るボタン。問題もクイズも、見出しの行の右端という同じ場所に出す
   * （狭い窓では画面の下端に貼り付ける → style.css の .review-nav）。
   *
   * 学習の全画面と同じく、「次へ」は通るまで寄り道の強さで置き、通ったら主ボタンの色にする
   * ―― 解いているあいだの主役は「提出する」なので、塗ったボタンを2つ並べない。
   * 押せないボタンは置かないので、1項目目に「前へ」は出さない。1項目だけ開いているときは
   * 進む先がヘッダの「‹ 復習メニューへ」と同じなので、通ってから初めて出す。
   *
   * @param done 通した（クイズなら答えた）なら true
   */
  function renderReviewNav(done) {
    var host = document.getElementById('reviewNav');
    if (!host) { return; }
    var inSet = !!reviewSession && !reviewSession.standalone;
    var strength = done ? 'primary-btn' : 'ghost-btn';
    host.innerHTML =
      (inSet && reviewSession.position > 0
        ? '<button class="ghost-btn" id="reviewBackBtn" type="button">← 前の項目へ</button>' : '') +
      (inSet || done
        ? '<button class="' + strength + '" id="reviewNextBtn" type="button">'
          + (inSet ? reviewNextButtonLabel() : '復習メニューへ →') + '</button>' : '');
    var back = document.getElementById('reviewBackBtn');
    if (back) { back.addEventListener('click', backReviewSession); }
    var next = document.getElementById('reviewNextBtn');
    if (next) { next.addEventListener('click', inSet ? advanceReviewItem : endReviewSession); }
  }

  /**
   * 復習で通ったときに、その問題の画面を合わせる（記録は {@link recordReviewSubmission}）。
   *
   * <b>右上の通知は出さない</b>（2026-08-21・利用者の判断）。同じ瞬間に採点結果・問題ヘッダの
   * 苦手度バッジ・「次へ」の色の3つが「通った」を示すので、4つ目は言い直しになる。とくに苦手度0の
   * 問題では通しても0のままで、通知に書くべき変化が無い。★はもう付いているため報酬の通知も無い。
   *
   * 状態の変化はその場の画面で見せる ―― バッジ（🔥苦手 → もう一度 → 安定）と合格の1枚が担う。
   */
  function showReviewCleared(taskId) {
    refreshReviewWeightBadge(taskId);
    renderReviewNav(true);
    renderTaskEase();
  }

  /**
   * 復習の提出を、提出したときのセットへ書き込む。
   *
   * 採点を待つあいだに次の項目へ進んだり、カフェへ寄ったりできるので、書き込む相手は
   * <b>いま開いているものではなく、提出した時点のセットと問題</b>である。控えから戻した
   * セットは別の物になっているので、同じセットかどうかは id で見る。
   */
  function recordReviewSubmission(at, payload, res, set, run) {
    var write = function (toSet, toRun) {
      // 提出した＝この回で手を付けた。通らなかった提出も含める（→ noteReviewServedQuiz）
      if (toRun) { toRun.servedTaskKeys[at.lessonId + '#' + at.taskId] = true; }
      if (toSet && res.allPass) {
        countReviewCleared(toSet, at, res);
        rememberReviewAnswer(toSet, at, payload, res);
      }
    };
    if (reviewSession === set || (reviewSession && set && reviewSession.id === set.id)) {
      write(reviewSession, reviewRun);
      // 通したところで抜ける人がいちばん多いので、ここは必ず控える
      saveReviewRun();
      return;
    }
    // もうセットを開いていない。控えが同じセットなら「続きから」で戻れるので、そちらへ書く
    var saved = set && !set.standalone ? loadReviewRun() : null;
    if (saved && saved.set.id === set.id) {
      write(saved.set, saved.run);
      storeReviewRun(saved);
    }
    if (reviewRun === run) { write(null, run); }   // 最後の項目なら、次のセットを組むときに外す
  }

  /** セットの正解数と、受け取ったコイン。同じ問題を2回通しても正解数は1つ。 */
  function countReviewCleared(set, at, res) {
    var key = at.lessonId + '#' + at.taskId;
    if (!set.clearedKeys[key]) {
      set.clearedKeys[key] = true;
      set.cleared++;
    }
    var cash = Number(res.cafeAward && res.cafeAward.cash || 0);
    if (cash > 0) { set.earnedCash = Number(set.earnedCash || 0) + cash; }
  }

  /**
   * 復習セット内で正解した回のコードと採点結果を控える。
   *
   * サーバへ保存すると、次の復習まで正解を入れたままにしてしまうため、置き場所はセットの
   * 控え（{@link reviewSession}）だけにする。採点応答の delta と報酬は画面の復元には不要で、
   * とくに delta は進捗の差分を丸ごと含むので localStorage を膨らませないよう外す。
   */
  function rememberReviewAnswer(set, at, payload, res) {
    var inSet = set.queue.some(function (item) {
      return item.lessonId === at.lessonId && item.taskId === at.taskId;
    });
    if (!inSet) { return; }

    var result = {};
    Object.keys(res).forEach(function (name) {
      if (name !== 'delta' && name !== 'cafeAward') { result[name] = res[name]; }
    });
    set.answers = set.answers || {};
    set.answers[at.lessonId + '#' + at.taskId] = payload.files
      ? { files: payload.files, result: result }
      : { code: payload.code, result: result };
  }

  /** 問題ヘッダの苦手度バッジを、いまの state に合わせる（採点結果は消さない）。 */
  function refreshReviewWeightBadge(taskId) {
    var badge = document.getElementById('reviewWeight-' + taskId);
    var lesson = findLesson(currentId);
    var task = lesson && findTask(lesson, taskId);
    if (!badge || !task) { return; }
    var weight = Number(task.reviewWeight || 0);
    badge.setAttribute('data-level', String(reviewWeightLevel(weight)));
    badge.textContent = reviewWeightText(weight);
  }

  // ----------------------------------------------------------- ブックマーク

  /**
   * ブックマークのしおり。塗りが「付いている」、線だけが「付いていない」。
   *
   * 絵文字（🔖）を使わないのは、絵文字は色が固定で、付いていない状態を灰色にしても
   * 「消えている」ように見えず、小さく置くとしおりだと読み取れないため。
   * SVGなら今の文字色（装備中はアクセント色、未設定は淡色）がそのまま乗る。
   */
  function bookmarkIconSvg(filled) {
    if (filled) {
      return '<svg class="bookmark-icon" width="13" height="15" viewBox="0 0 13 15"' +
        ' fill="currentColor" aria-hidden="true">' +
        '<path d="M2 1h9a1 1 0 0 1 1 1v11.3a.6.6 0 0 1-.95.5L6.5 10.6 1.95 13.8' +
        'A.6.6 0 0 1 1 13.3V2a1 1 0 0 1 1-1z"/></svg>';
    }
    return '<svg class="bookmark-icon" width="13" height="15" viewBox="0 0 13 15"' +
      ' fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">' +
      '<path d="M2.2 1.7h8.6a.5.5 0 0 1 .5.5v10.9a.5.5 0 0 1-.79.4L6.5 10.2l-4.01 3.3' +
      'a.5.5 0 0 1-.79-.4V2.2a.5.5 0 0 1 .5-.5z"/></svg>';
  }

  /** 問題ヘッダに置く、ブックマークの付け外しボタン。 */
  function bookmarkButtonHtml(lessonId, task) {
    var on = !!task.bookmarked;
    return '<button type="button" class="bookmark-btn' + (on ? ' on' : '') + '"' +
      ' data-lesson="' + esc(lessonId) + '" data-task="' + esc(task.id) + '"' +
      ' aria-pressed="' + on + '" title="' + bookmarkTitle(on) + '">' +
      '<span class="bookmark-mark">' + bookmarkIconSvg(on) + '</span>' +
      '<span class="bookmark-label">ブックマーク</span></button>';
  }

  function bookmarkTitle(on) {
    return on ? 'ブックマークを外す' : 'ブックマークに入れて、あとで重点的に復習する';
  }

  /**
   * クイズの問いに置くしおりボタン。
   *
   * 復習一覧の絞り込みと、期限・正誤が同じクイズ同士の出題優先度にも使う。
   * そのぶん説明文も問題側とは変える。
   */
  function quizBookmarkButtonHtml(lesson, index) {
    var on = quizBookmarked(lesson, index);
    return '<button type="button" class="bookmark-btn' + (on ? ' on' : '') + '"' +
      ' data-lesson="' + esc(lesson.id) + '" data-quiz="' + index + '"' +
      ' aria-pressed="' + on + '" title="' + quizBookmarkTitle(on) + '">' +
      '<span class="bookmark-mark">' + bookmarkIconSvg(on) + '</span>' +
      '<span class="bookmark-label">ブックマーク</span></button>';
  }

  function quizBookmarkTitle(on) {
    return on ? 'クイズのしおりを外す' : 'しおりを付けて、復習画面で絞り込めるようにする';
  }

  function quizBookmarked(lesson, index) {
    return !!(lesson.quizBookmarks || [])[index];
  }

  function quizItemId(index) { return 'quiz-item-' + index; }

  function bindBookmarkButtons(host) {
    Array.prototype.forEach.call(host.getElementsByClassName('bookmark-btn'), function (button) {
      button.addEventListener('click', function (event) {
        // 一覧では行そのものが「その問題を復習する」ボタンなので、そちらへ渡さない
        event.stopPropagation();
        if (button.dataset.quiz != null) {
          toggleQuizBookmark(button.dataset.lesson, Number(button.dataset.quiz), button);
          return;
        }
        toggleBookmark(button.dataset.lesson, button.dataset.task, button);
      });
    });
  }

  /**
   * 問題のブックマークを付け外しする。
   *
   * 成功しても通知は出さない（クイズのしおりも同じ）。押したボタンの塗りが変わるので
   * 見れば分かる。失敗したときは見た目が変わらないだけなので、そちらは通知で知らせる。
   */
  function toggleBookmark(lessonId, taskId, button) {
    if (button) { button.disabled = true; }
    api('bookmark', { lessonId: lessonId, taskId: taskId })
      .then(function (res) {
        var lesson = findLesson(res.lessonId);
        var task = lesson && findTask(lesson, res.taskId);
        if (task) { task.bookmarked = res.bookmarked; }
        // 復習ホームでは件数と並びが変わるので描き直す。1項目を解いている画面では
        // ボタンの見た目だけ変える（描き直すとエディタと採点結果が消える）。
        // クイズの画面は 'reviewQuiz' なのでここには入らない ―― 以前はクイズが
        // 復習ホームの上に塗られていて view が 'review' のままだったため、
        // セッションの有無で見分ける必要があった
        if (currentView === 'review') {
          renderReview();
        } else if (button) {
          applyBookmarkButton(button, res.bookmarked);
        }
      })
      .catch(toastError)
      .then(function () {
        if (button) { button.disabled = false; }
      });
  }

  function applyBookmarkButton(button, bookmarked) {
    button.classList.toggle('on', bookmarked);
    button.setAttribute('aria-pressed', String(bookmarked));
    button.title = button.dataset.quiz != null
      ? quizBookmarkTitle(bookmarked)
      : bookmarkTitle(bookmarked);
    var mark = button.querySelector('.bookmark-mark');
    if (mark) { mark.innerHTML = bookmarkIconSvg(bookmarked); }
  }

  /**
   * クイズのしおりを付け外しする。
   *
   * 手元の状態（{@code lesson.quizBookmarks}）を直すのは問題側と同じ理由で、
   * レッスン画面では描き直さずボタンの見た目だけ変える（描き直すと解答済みの
   * 答え合わせとエディタが消える）。復習ホームでは件数と一覧が変わるので描き直す。
   */
  function toggleQuizBookmark(lessonId, index, button) {
    if (button) { button.disabled = true; }
    api('bookmark', { lessonId: lessonId, quizIndex: index })
      .then(function (res) {
        var lesson = findLesson(res.lessonId);
        if (lesson) {
          if (!lesson.quizBookmarks) { lesson.quizBookmarks = []; }
          lesson.quizBookmarks[res.quizIndex] = res.bookmarked;
        }
        if (currentView === 'review') {
          renderReview();
        } else if (button) {
          applyBookmarkButton(button, res.bookmarked);
        }
      })
      .catch(toastError)
      .then(function () {
        if (button) { button.disabled = false; }
      });
  }

  // ---------------------------------------------------------- カフェ描画

  /**
   * カフェは、店の絵が画面いっぱいに広がる1つの舞台。設備や店舗の画面は、下の並びのボタンで舞台の上に開く。
   * 左上は見る場所（操作）、右上は店のいまの様子（数字）、下は買い物などのメニュー、と役目で分ける。
   * 骨組みは入ったときに1度だけ作り、あとは中身だけを描き替える（自動売上のたびに通るので、
   * 作り直すと、開いている画面のスクロールとフォーカスが飛んでしまう）。
   */
  function renderCafe() {
    var root = document.getElementById('cafeStage');
    var entering = !root;
    if (entering) {
      cafePanel = null;
      cafeInside = true;
      cafeWalkingIn = true;
      cafeNewItemIds = {};
      cafeSynergyCelebrated = null;
      document.getElementById('content').innerHTML =
        '<div class="cafe-page cafe-stage" id="cafeStage">' +
        '  <div class="cafe-scene-slot" id="cafeSceneSlot"></div>' +
        '  <div id="cafeHud"></div>' +
        '  <div class="cafe-view" id="cafeView" role="group" aria-label="見る場所"></div>' +
        '  <div class="cafe-controls">' +
        '    <div class="cafe-ask-row" id="cafeAsk"></div>' +
        '    <nav class="cafe-dock" id="cafeDock" aria-label="カフェのメニュー"></nav>' +
        '  </div>' +
        '  <section class="cafe-panel" id="cafePanel" role="dialog" aria-labelledby="cafePanelTitle" tabindex="-1" hidden>' +
        '    <header class="cafe-panel-head"><h2 id="cafePanelTitle"></h2>' +
        '      <div class="cafe-panel-tabs" id="cafePanelTabs" role="group" aria-label="買う物の種類"></div>' +
        '      <button class="cafe-panel-close" type="button" data-panel="" aria-label="閉じて店を見る">×</button></header>' +
        '    <div class="cafe-panel-body" id="cafePanelBody"></div>' +
        '  </section>' +
        '</div>';
      root = document.getElementById('cafeStage');
      root.addEventListener('click', onCafeClick);
      bindCafeZoom(root);
      document.getElementById('content').scrollTop = 0;
    }
    cafeTrying = !!cafeState().shopLookAsk && (entering || cafeTrying);
    paintCafe();
    paintCafeScene(entering);
    if (entering) {
      reportAwaySales();
      greetFinisher();
    }
  }

  /** 開いているパネル内の要素まで滑らかに移動し、一瞬だけ光らせる。 */
  function scrollCafePanelTo(selector) {
    var target = document.querySelector('#cafePanelBody ' + selector);
    if (!target) { return; }
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
    target.classList.remove('cafe-jump-focus');
    void target.offsetWidth;
    target.classList.add('cafe-jump-focus');
  }

  function onCafeClick(event) {
    var button = event.target.closest('button');
    if (!button || button.disabled) { return; }
    var id = button.dataset.id;
    if (button.dataset.panel != null) {
      // 設備と飾りは1つのボタンにまとまっているので、飾りを見ているときも同じボタンで閉じる
      openCafePanel(button.dataset.panel === cafeDockOf(cafePanel) ? null : button.dataset.panel || null);
    } else if (button.dataset.shelf) {
      if (button.dataset.shelf !== cafePanel) {
        cafePanel = button.dataset.shelf;
        if (cafePanel !== 'equipment') { cafeSynergyCelebrated = null; }
        paintCafe();
        document.getElementById('cafePanelBody').scrollTop = 0;
      }
    } else if (button.dataset.jumpItem) {
      scrollCafePanelTo('[data-item="' + CSS.escape(button.dataset.jumpItem) + '"]');
    } else if (button.dataset.jumpTrack) {
      scrollCafePanelTo('.equipment-path.effect-' + CSS.escape(button.dataset.jumpTrack));
    } else if (button.dataset.view) {
      if (cafePanel === 'items') { openCafePanel(null); }      // 棚から離れて、選んだ側の全体を見せる
      CafeScene.widen();
      showCafeSide(button.dataset.view === 'inside');
    } else if (button.id === 'cafeExpandBtn') {
      expandCafeNetwork();
    } else if (button.id === 'cafeInvestmentBtn') {
      purchaseCafeInvestment();
    } else if (button.id === 'cafeFrontierBtn') {
      startCafeFrontier();
    } else if (button.dataset.lookSlot) {
      cafeLookSlot = button.dataset.lookSlot;
      paintCafe();
      showCafeSide(cafeLookSlot !== 'shop' || cafeInside);   // 設備は店内に立つので、外を見ていたら中へ移す
    } else if (button.dataset.look) {
      chooseCafeLook(button.dataset.look, Number(button.dataset.tier));
    } else if (button.classList.contains('cafe-decor-card')) {
      chooseCafeDecor(id);
    } else if (button.classList.contains('cafe-item-buy')) {
      purchaseCafeItem(id);
    } else if (button.classList.contains('equipment-upgrade-btn')) {
      purchaseCafeUpgrade(id);
    } else if (button.classList.contains('cafe-automation-buy')) {
      purchaseCafeAutomation(id);
    }
  }

  /** その画面を開くボタン。設備と飾りは「店づくり」の1つにまとまっていて、画面の上で切り替える。 */
  function cafeDockOf(panel) { return panel === 'decor' ? 'equipment' : panel; }

  /** 設備と飾りを切り替える見出し。それ以外の画面では出さない。 */
  function renderCafePanelTabs() {
    if (cafeDockOf(cafePanel) !== 'equipment') { return ''; }
    return [['equipment', '設備', cafeBuyableGear()], ['decor', '飾り', cafeBuyableDecor()]].map(function (tab) {
      return '<button type="button" id="cafeTab' + (tab[0] === 'decor' ? 'decor' : 'gear') + '" data-shelf="' + tab[0]
        + '" aria-pressed="' + (cafePanel === tab[0]) + '">' + tab[1]
        + (tab[2] ? '<em aria-label="買えるもの' + tab[2] + '件">' + tab[2] + '</em>' : '') + '</button>';
    }).join('');
  }

  /** いま買える設備（自動営業を含む）と、飾りの数。 */
  function cafeBuyableGear() {
    var cafe = cafeState();
    return (cafe.upgrades || []).concat(cafe.automation || []).filter(function (item) {
      return item.available && !item.owned && cafe.cash >= item.cost;
    }).length;
  }
  function cafeBuyableDecor() {
    var cafe = cafeState();
    return (cafe.decor || []).filter(function (item) {
      return item.revealed && !item.owned && cafe.cash >= item.cost;
    }).length;
  }

  /** 設備・飾り・店舗・アイテム・模様替え・成長記録の画面を開く。null なら閉じて、店の絵だけにする。 */
  function openCafePanel(section) {
    var from = cafePanel;
    cafePanel = section;
    if (section === 'items' && from !== 'items') {
      // 開いた時点の未読IDを控えておく。既読API後の自動売上再描画でも、閉じられるまで NEW を残す
      cafeNewItemIds = {};
      (cafeState().items || []).forEach(function (item) {
        if (item.unseen && !item.owned) { cafeNewItemIds[item.id] = true; }
      });
      cafeItemsFreshOpen = Object.keys(cafeNewItemIds).length > 0;
    } else if (section !== 'items') {
      cafeNewItemIds = {};
    }
    if (section !== 'equipment') { cafeSynergyCelebrated = null; }
    paintCafe();
    cafeItemsFreshOpen = false;
    if (section) {
      document.getElementById('cafePanelBody').scrollTop = 0;
      document.getElementById('cafePanel').focus({ preventScroll: true });
      if (section === 'items') {
        showCafeSide(true);      // 棚は店内にあるので、外を見ていたら中へ移してから寄る
        acknowledgeCafeItems();
      }
    } else {
      var back = document.getElementById('cafeTab' + cafeDockOf(from));
      if (back) { back.focus({ preventScroll: true }); }
    }
  }

  /**
   * 店の絵を、スクロールかピンチで寄せたり離したりする。「店の外 → 店内 → 店内のアップ」が一続きで、
   * 上へ回すと近づき、下へ回すと離れる（地図と同じ向き）。どこで止めてもよく、寄っている間はつかんで動かせる。
   * 動かさずに押して離したときは、そこにある設備を揺らすか、そこにいる人を喋らせる。
   */
  function bindCafeZoom(root) {
    var slot = document.getElementById('cafeSceneSlot');
    var fingers = {};    // 絵に触れている指（マウスなら1本）の位置
    var tap = null;      // 押し始めた所。動かしたり、指が増えたりしたら、押したことにしない
    var hovered = 0;
    root.addEventListener('wheel', function (event) {
      if (event.target.closest('.cafe-panel')) { return; }    // 開いている画面は、いつもどおりスクロールする
      event.preventDefault();
      var delta = event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 120 : 1);
      // トラックパッドのピンチは ctrl 付きの小さな値で届く
      CafeScene.travel(Math.max(-0.3, Math.min(0.3, -delta * (event.ctrlKey ? 0.01 : 0.0015))), event.clientX, event.clientY);
    }, { passive: false });
    slot.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) { return; }
      fingers[event.pointerId] = { x: event.clientX, y: event.clientY };
      tap = Object.keys(fingers).length === 1 ? { x: event.clientX, y: event.clientY, slack: event.pointerType === 'mouse' ? 4 : 12 } : null;
      slot.setPointerCapture(event.pointerId);
    });
    slot.addEventListener('pointermove', function (event) {
      var was = fingers[event.pointerId];
      if (!was) {        // 触れていないマウスが通ったとき。押せる物の上なら、指の形に変える
        if (event.pointerType === 'mouse' && event.timeStamp - hovered > 60) {
          hovered = event.timeStamp;
          CafeScene.touchable(event.clientX, event.clientY);
        }
        return;
      }
      if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > (tap.slack === 4 ? 5 : 10)) { tap = null; }
      var ids = Object.keys(fingers);
      var now = { x: event.clientX, y: event.clientY };
      if (ids.length === 1) {
        CafeScene.pan(now.x - was.x, now.y - was.y);
      } else {
        var other = fingers[ids.filter(function (id) { return id !== String(event.pointerId); })[0]];
        var before = Math.hypot(was.x - other.x, was.y - other.y);
        var after = Math.hypot(now.x - other.x, now.y - other.y);
        if (before > 0 && after > 0) { CafeScene.travel(Math.log(after / before), (now.x + other.x) / 2, (now.y + other.y) / 2); }
      }
      fingers[event.pointerId] = now;
    });
    slot.addEventListener('pointerup', function (event) {
      if (tap && fingers[event.pointerId]) { CafeScene.poke(tap.x, tap.y, tap.slack); }
      tap = null;
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
      slot.addEventListener(type, function (event) { delete fingers[event.pointerId]; });
    });
  }

  /**
   * 棚を見せるのに使える所（画面の座標）。店の絵の枠から、上の札と下のボタンに隠れるぶんを除く。
   * パネルが滑り出る途中にも呼ばれるので、毎回いまの位置を測る。
   */
  function cafeShelfRoom() {
    var slot = document.getElementById('cafeSceneSlot').getBoundingClientRect();
    var view = document.getElementById('cafeView').getBoundingClientRect();
    var dock = document.getElementById('cafeDock').getBoundingClientRect();
    var top = Math.min(view.bottom + 6, slot.top + slot.height * 0.3);
    var bottom = dock.height ? dock.top - 8 : slot.bottom - 8;
    return { left: slot.left, top: top, width: slot.width, height: Math.max(80, bottom - top) };
  }

  /** 棚の品を押したときに、その品が答えること。 */
  function cafeShelfNote(id) {
    var item = (cafeState().items || []).filter(function (each) { return each.id === id; })[0];
    return item ? '「' + item.name + '」' + item.description : '';
  }

  /** 店の外と中を行き来する。 */
  function showCafeSide(inside) {
    var walkingIn = cafeWalkingIn;
    cafeWalkingIn = false;
    if (inside === cafeInside) {
      if (walkingIn) { paintCafe(); }
      return;
    }
    cafeInside = inside;
    paintCafe();
    paintCafeScene(false);
  }

  /** 店の絵のほか（札・ボタン・開いている画面）を、いまの状態で描き替える。 */
  function paintCafe() {
    var root = document.getElementById('cafeStage');
    var body = document.getElementById('cafePanelBody');
    if (cafePanel === 'network' && !cafeNetworkUnlocked()) { cafePanel = null; }
    if (cafePanel === 'items' && !cafeHasItemsTab()) { cafePanel = null; }
    if (cafePanel === 'look' && !cafeLookChoices().length) { cafePanel = null; }

    // 描き替えで消えるボタンにフォーカスがあったら、同じ役目のボタンへ戻す
    var active = document.activeElement;
    var held = root.contains(active) ? active : null;
    var inPanel = !!held && document.getElementById('cafePanel').contains(held);
    var key = !held ? '' : held.id ? '#' + held.id
      : held.dataset.id ? '[data-id="' + held.dataset.id + '"]'
        : held.dataset.view ? '[data-view="' + held.dataset.view + '"]' : '';
    var top = body.scrollTop;

    var panels = {
      equipment: ['設備', renderCafeShop], decor: ['飾り', renderCafeDecor], look: ['模様替え', renderCafeLook], network: ['店舗ネットワーク', renderCafeExpansion],
      items: ['スペシャルアイテム', renderCafeItems], record: ['お店の成長記録', renderCafeRecord]
    };
    document.getElementById('cafeHud').innerHTML = renderCafeHud();
    document.getElementById('cafeView').innerHTML = renderCafeView();
    document.getElementById('cafeAsk').innerHTML = renderCafeAsk();
    document.getElementById('cafeDock').innerHTML = renderCafeDock();
    root.classList.toggle('panel-open', !!cafePanel);
    root.classList.toggle('shelf-open', cafePanel === 'items');
    document.getElementById('cafePanel').hidden = !cafePanel;
    document.getElementById('cafePanelTitle').textContent = cafePanel ? panels[cafePanel][0] : '';
    document.getElementById('cafePanelTabs').innerHTML = renderCafePanelTabs();
    body.innerHTML = cafePanel ? panels[cafePanel][1]() : '';
    body.scrollTop = top;
    CafeScene.shelf(cafePanel === 'items', cafeShelfRoom);      // アイテムの画面を開いている間は、店の棚へ寄る

    if (held && !root.contains(held)) {
      var again = key && (inPanel ? document.getElementById('cafePanel') : root).querySelector(key);
      if (again && !again.disabled) {
        again.focus({ preventScroll: true });
      } else if (inPanel && cafePanel) {
        document.getElementById('cafePanel').focus({ preventScroll: true });
      }
    }
  }

  /**
   * 店の絵を描く。カフェに入ったときは、まず外の店構えを見せてから、歩いて店内へ入る。
   * 店が新しくなった直後は、建て替わるところを見終わるまで外で待つ。
   */
  function paintCafeScene(entering) {
    var slot = document.getElementById('cafeSceneSlot');
    var wait = 0;
    if (entering) {
      wait = placeCafeScene(slot, cafeSceneView(false)) ? 3.4 : 1;
    }
    var view = cafeSceneView(cafeInside);
    view.walk = wait;
    view.onSide = function (inside) {
      startCafeTour();
      if (inside === cafeInside && !cafeWalkingIn) { return; }
      var turned = inside !== cafeInside;
      cafeWalkingIn = false;
      cafeInside = inside;
      paintCafe();
      if (turned) { paintCafeScene(false); }     // スクロールで外と店内の境目を越えた
    };
    view.onSale = serveCafeGuest;
    view.talk = function (who) { return CafeTalk.line(who, cafeTalkState()); };
    view.onShelf = cafeHasItemsTab() ? function () { openCafePanel('items'); } : null;
    view.onGood = cafeShelfNote;
    placeCafeScene(slot, view);
    // 縦長の画面で絵の上下に空く所へ、同じ絵をぼかして敷く
    slot.style.setProperty('--cafe-around', 'url("' + CafeScene.picture(view.level, cafeInside) + '")');
  }

  /**
   * トップページの外観とカフェ画面で、同じ1つの舞台を使い回す。要素ごと移すので、絵も動きも途切れない。
   * すでにDOMにある要素を insertBefore すると「移動」になる。店が新しくなって建て替わるときは true を返す。
   */
  function placeCafeScene(slot, view) {
    if (!cafeSceneNode) {
      cafeSceneNode = document.createElement('div');
      cafeSceneNode.className = 'cafe-scene';
      cafeSceneNode.setAttribute('role', 'img');
    }
    if (cafeSceneNode.parentNode !== slot) { slot.insertBefore(cafeSceneNode, slot.firstChild); }
    cafeSceneNode.setAttribute('aria-label', view.label);
    // 前に見たときより店のランクが上がっていれば、古い店から新しい店へ建て替わる。
    // 昔の店に固定している間は、カフェに入って新しい店を見せるまで「見た」ことにしない
    var rank = cafeLevel().level;
    var seen = 0;
    try { seen = Number(localStorage.getItem(CAFE_SEEN_LEVEL_KEY)) || 0; } catch (e) { /* 演出が出ないだけ */ }
    var showing = view.level === Math.min(rank, CafeScene.maxLevel);
    var opened = seen > 0 && rank > seen && showing;
    view.from = Math.min(seen, cafeLook('shop'));
    view.opened = opened;
    CafeScene.render(cafeSceneNode, view);
    if (seen !== rank && showing) {
      try { localStorage.setItem(CAFE_SEEN_LEVEL_KEY, String(rank)); } catch (e) { /* 使えなくても困らない */ }
      if (opened) { showCafeOpening(view.title); }
    }
    return opened;
  }

  /** 新しい店の開店を知らせる帯。数秒で消える。 */
  function showCafeOpening(title) {
    var banner = document.createElement('div');
    banner.className = 'cafe-opening';
    banner.setAttribute('role', 'status');
    banner.innerHTML = '<small>NEW OPEN</small><b>' + esc(title) + '</b>';
    cafeSceneNode.appendChild(banner);
    setTimeout(function () { if (banner.parentNode) { banner.parentNode.removeChild(banner); } }, 4600);
  }

  function cafeHasItemsTab() {
    var cafe = cafeState();
    return ((cafe.items || []).length + (cafe.lockedItems || []).length) > 0;
  }

  /** アイテムタブを開いた時点で通知を既読にする。カードのNEW表示は現在の描画中だけ残す。 */
  function acknowledgeCafeItems() {
    if (cafeItemsSeenBusy || !(cafeState().unseenItemCount > 0)) { return; }
    cafeItemsSeenBusy = true;
    api('cafe/items/seen', {})
      .then(function (res) {
        applyDelta(res.delta);
        renderHeader();
        var tab = document.getElementById('cafeTabitems');
        if (tab) { tab.classList.remove('has-notification'); }
      })
      .catch(function () { /* 次にアイテム画面を開いたとき再試行する */ })
      .finally(function () { cafeItemsSeenBusy = false; });
  }

  /** 店の中と外の呼び名。屋台（ランク1）には建物が無いので、中は「客席」、外は「店のまわり」と呼ぶ。 */
  function cafeInsideName() { return cafeShownLevel() === 1 ? '客席' : '店内'; }
  function cafeOutsideName() { return cafeShownLevel() === 1 ? '店のまわり' : '店の外'; }

  /** その場所（shop か設備の系統）に、いま出す見た目のランク。何も選んでいなければ、いちばん新しい物。 */
  function cafeLook(slot) {
    var looks = cafeState().looks || {};
    return looks[slot] || (slot === 'shop' ? cafeLevel().level : 0);
  }
  /** 店の絵に出すランク。新しい店を見せている間だけは、選んである見た目より先にそちらを出す。 */
  function cafeShownLevel() {
    return cafeTrying && currentView === 'cafe' ? cafeLevel().level : cafeLook('shop');
  }
  function cafeLevelTitle(level) {
    return ((cafeState().levels || []).filter(function (each) { return each.level === level; })[0] || cafeLevel()).title;
  }

  /** 店の外と中を切り替えるボタン。左上に置く。 */
  function renderCafeView() {
    function side(id, label) {
      var on = (id === 'inside') === (cafeInside && !cafeWalkingIn);
      return '<button type="button" data-view="' + id + '" aria-pressed="' + on + '">' + label + '</button>';
    }
    return side('outside', '外観') + side('inside', cafeInsideName());
  }

  /** 舞台の下に並ぶ、店づくり・店舗・アイテム・模様替え・成長記録の入口。いま買える物の数を印に出す。 */
  function renderCafeDock() {
    var cafe = cafeState();
    function button(id, picture, label, count, notify) {
      var open = cafeDockOf(cafePanel) === id;
      return '<button type="button" class="cafe-dock-btn' + (open ? ' active' : '') + (notify ? ' has-notification' : '')
        + '" id="cafeTab' + id + '" data-panel="' + id + '" aria-expanded="' + open + '" aria-controls="cafePanel">'
        + '<span class="cafe-dock-pic" aria-hidden="true">' + picture + '</span><strong>' + label + '</strong>'
        + (count ? '<em class="cafe-dock-count" aria-label="買えるもの' + count + '件">' + count + '</em>' : '') + '</button>';
    }
    return button('equipment', CafeScene.icon('grindstand'), '店づくり', cafeBuyableGear() + cafeBuyableDecor()) +
      (cafeNetworkUnlocked()
        ? button('network', '<img src="' + CafeScene.thumb(cafeLook('shop')) + '" width="480" height="440" alt="">', '店舗',
          cafe.expansionCost != null && cafe.cash >= cafe.expansionCost ? 1 : 0)
        : '') +
      (cafeHasItemsTab()
        ? button('items', CafeScene.icon('chest'), 'アイテム', (cafe.items || []).filter(function (item) {
          return !item.owned && cafe.cash >= item.cost;
        }).length, cafe.unseenItemCount > 0)
        : '') +
      (cafeLookChoices().length ? button('look', CafeScene.icon('painting'), '模様替え') : '') +
      button('record', CafeScene.icon('memoboard'), '成長記録', 0, cafeCanBuild());
  }

  /** 店の飾りの段階（0〜8）。全80設備に合わせ、終盤まで伸びが残るようにしてある。 */
  function cafeFurnishing() {
    var owned = (cafeState().ownedUpgrades || []).length;
    return [1, 5, 12, 22, 34, 48, 62, 75].filter(function (need) { return owned >= need; }).length;
  }

  /** いまの店を絵にするための内容。inside なら店内、そうでなければ外観。 */
  function cafeSceneView(inside) {
    var cafe = cafeState();
    var level = cafeLevel();
    var furnishing = cafeFurnishing();
    var shown = cafeShownLevel();
    var tiers = {};   // 系統ごとに、店内に立てる設備のランク（選んだ見た目。選んでいなければ最新）
    var owned = {};   // 系統ごとの、実際に効いているランク
    (cafe.upgrades || []).forEach(function (item) { if (item.equipped) { owned[item.effectType] = item.tier; } });
    (cafe.automation || []).forEach(function (item) { if (item.equipped) { owned.auto = item.tier; } });
    Object.keys(owned).forEach(function (track) { tiers[track] = cafeLook(track) || owned[track]; });
    function decorOn(side) {
      return (cafe.decor || []).filter(function (item) { return item.placed && !!item.inside === side; });
    }
    var seen = decorOn(inside);
    var goods = (cafe.items || []).filter(function (item) { return item.owned; });
    return {
      level: Math.min(shown, CafeScene.maxLevel),
      title: level.title,
      // にぎわいは見た目ではなく、実際の店の育ち具合で決める（昔の店に戻しても、客足は減らない）
      bustle: { level: level.level, sales: owned.sales || 0, chapter: owned.chapter || 0 },
      interior: furnishing,
      inside: inside,
      tiers: tiers,
      decor: decorOn(false).map(function (item) { return item.id; }),
      decorInside: decorOn(true).map(function (item) { return item.id; }),
      items: goods.map(function (item) { return item.id; }),
      label: (inside ? '現在のJava Caféの' + cafeInsideName() + '。' : '現在のJava Café。') + level.title + '（店構えLv.' + level.level
        + (shown === level.level ? '' : '・見た目はLv.' + shown + '「' + cafeLevelTitle(shown) + '」')
        + '・内装' + furnishing + '）。置いてある設備' + Object.keys(tiers).length + '点'
        + (goods.length && (inside || shown === 1) ? '。棚のアイテム: ' + goods.map(function (item) { return item.name; }).join('、') : '')
        + (seen.length ? '。' + (inside ? cafeInsideName() : cafeOutsideName()) + 'の飾り: ' + seen.map(function (item) { return item.name; }).join('、') : '')
    };
  }

  /** 店の人やお客さんのセリフが、店と学習の進み具合に合うように渡す材料（cafe-talk.js）。喋るときにだけ集める。 */
  function cafeTalkState() {
    var cafe = cafeState();
    var level = cafeLevel();
    var view = cafeSceneView(cafeInside);
    var stars = state.progress.starCount;
    var studying = state.chapters.filter(function (ch) { return !ch.cleared && ch.clearedCount > 0; }).pop();
    var doneChapters = state.chapters.filter(function (ch) { return ch.cleared; });
    var doneParts = curriculumParts().filter(function (part) { return chaptersOfPart(part).every(function (ch) { return ch.cleared; }); });
    var part = studying && partOfChapter(studying);
    function nameOf(item) { return item.name; }
    return {
      level: level.level,
      toNext: level.next ? level.next - stars : cafe.frontier && !cafe.allCleared ? tasksLeft() : 0,
      // いま店に立っている品の名前（模様替えで選んだ見た目のほう）
      gear: view.inside || view.level === 1 ? (cafe.upgrades || []).filter(function (item) { return view.tiers[item.effectType] === item.tier; })
        .concat((cafe.automation || []).filter(function (item) { return view.tiers.auto === item.tier; })).map(nameOf) : [],
      decor: (cafe.decor || []).filter(function (item) { return item.placed && (view.level === 1 || !!item.inside === view.inside); }).map(nameOf),
      equipped: Object.keys(view.tiers).length,
      buyable: cafeBuyableGear() + cafeBuyableDecor(),
      cups: Number(cafe.cups || 0), cupsText: cafeNumberText(cafe.cups),
      stores: Number(cafe.storeCount || 1), storesText: numberText(cafe.storeCount || 1),
      capped: cafe.passiveCashPerMinute > 0 && !(cafe.passiveCashRemaining > 0),
      rush: cafe.rushRemaining > 0,
      stars: stars,
      streak: Number(state.progress.streak || 0),
      reviews: Number(cafe.reviewedTasks || 0),
      quizzes: Number(state.quizCorrect || 0),
      invest: Number(cafe.investmentLevel || 0),
      chapter: studying ? studying.title : '',
      // いまの章の残りのレッスン。事前確認は章のクリアに要らないので数えない
      left: studying ? studying.lessons.filter(function (lesson) { return !lesson.cleared && lesson.type !== 'preflight'; }).length : 0,
      done: doneChapters.length ? doneChapters[doneChapters.length - 1].title : '',
      chapters: doneChapters.length,
      percent: state.totalTasks ? Math.floor(stars / state.totalTasks * 100) : 0,      // 切り捨て。全部終える前に100%と言わないため
      part: part ? part.title : '',
      partId: part ? part.id : '',
      lastPartId: doneParts.length ? doneParts[doneParts.length - 1].id : '',
      partsDone: doneParts.length,
      finished: doneChapters.length === state.chapters.length,
      lessons: allLessons().filter(function (lesson) { return lesson.cleared; }).map(function (lesson) { return lesson.id; })
    };
  }

  /** 店の絵の上に重ねる札。店の名前と次の店までの残り、自動売上、いま効いている演出だけに絞る。 */
  function renderCafeHud() {
    var cafe = cafeState();
    var stars = state.progress.starCount;
    var level = cafeLevel();
    var levelPct = level.next
      ? Math.round((stars - level.threshold) / (level.next - level.threshold) * 100)
      : 100;
    var site = cafe.frontier;
    var siteText = '';
    if (site && site.building) {
      levelPct = Math.round(site.done / site.tasks * 100);
      siteText = '次の店の工事 <b>' + numberText(site.done) + '</b> / ' + numberText(site.tasks) + '問';
    } else if (site && cafe.allCleared) {
      levelPct = Math.round(cafe.cash / site.cost * 100);
      siteText = cafeCanBuild() ? '「成長記録」から、次の店を建てられます'
        : '次の店まで あと <b>' + cafeNumberText(site.cost - cafe.cash) + '</b>コイン';
    } else if (site) {
      levelPct = Math.round((stars - level.threshold) / (stars - level.threshold + tasksLeft()) * 100);
      siteText = '次の店まで あと <b>★' + numberText(tasksLeft()) + '</b>';
    }
    levelPct = Math.max(0, Math.min(100, levelPct));
    var passiveCapped = cafe.passiveCashPerMinute > 0
      && !(cafe.passiveCashRemaining > 0);
    var finalLevelMessage = Number(cafe.storeCount || 1) >= Number(cafe.maxStores || 2048)
      ? ((cafe.investmentLevel || 0) > 0
        ? '終盤プロジェクト Lv.' + numberText(cafe.investmentLevel) + 'を完了（全報酬 +'
          + numberText(cafe.investmentBonusPercent || 0) + '%）'
        : 'Java学習と店舗ネットワークを制覇しました')
      : '店構えは最高レベルです。次は店舗網を広げましょう';

    // アクティブ演出・バフ状態のバッジ（次の1問への引きを作る）
    var buffs = [];
    // ラッシュとコンボは新しい問題で動く。全部解いた人には、王冠があれば復習でのぶんを出し、無ければ出さない
    var fresh = tasksLeft() > 0;
    var hits = fresh ? cafe : cafe.reviewHits;
    if (cafe.rushOwned && hits) {
      var rushMult = (Number(cafe.rushMultiplierPercent || 250) / 100).toLocaleString('ja-JP', {
        maximumFractionDigits: 1
      });
      if (hits.rushRemaining > 0) {
        buffs.push('<span class="cafe-buff hot">満席ラッシュ発動中！ あと'
          + numberText(hits.rushRemaining) + '問 ×' + rushMult + '</span>');
      } else {
        buffs.push('<span class="cafe-buff">ラッシュ準備 '
          + numberText(hits.rushCharge || 0) + '/' + numberText(cafe.rushTriggerTasks || 3) + '問</span>');
      }
    }
    if (cafe.vipOwned) {
      // いつ来るかは予告しない。分かると、簡単な問題や章の終わりをその回に合わせたくなるため
      buffs.push('<span class="cafe-buff">VIP来店率 ' + numberText((cafe.vipChancePerMille || 0) / 10) + '%</span>');
    }
    if (cafe.comboOwned && hits) {
      if (hits.comboNextIn === 1) {
        buffs.push('<span class="cafe-buff hot">次の' + (fresh ? '問題' : '復習') + 'が5問コンボ！（×5確定）</span>');
      } else {
        buffs.push('<span class="cafe-buff">コンボ×5まであと' + numberText(hits.comboNextIn) + '問</span>');
      }
    }
    if (cafe.reviewBoostReady && fresh) {
      buffs.push('<span class="cafe-buff hot">復習ブースト点灯中！ 次の新問×2</span>');
    }
    if (cafe.luckyChancePercent > 0) {
      buffs.push('<span class="cafe-buff">大当たり率 ' + numberText(cafe.luckyChancePercent) + '%'
        + (cafe.luckyChainPercent > 0 ? '（連鎖 ' + numberText(cafe.luckyChainPercent) + '%）' : '') + '</span>');
    }
    var buffsHtml = buffs.length
      ? '<div class="cafe-active-buffs">' + buffs.join('') + '</div>'
      : '';

    return '<div class="cafe-hud-side">' +
      '<div class="cafe-hud cafe-hud-name">' +
      '  <div class="cafe-level-label">Lv.' + level.level + '</div>' +
      '  <h1 class="hero-title">' + esc(level.title) + '</h1>' +
      '  <p class="cafe-next-level">' + (level.next
        ? '次の店まで あと <b>★' + numberText(level.next - stars) + '</b>' : siteText || finalLevelMessage) + '</p>' +
      '  <div class="cafe-level-progress"><i style="width:' + levelPct + '%"></i></div>' +
      '</div>' +
      // 広い画面では残高はヘッダに出ている。ヘッダに入らない狭い画面だけ、ここに出す
      '  <div class="cafe-hud cafe-balance" title="正確な残高 ' + numberText(cafe.cash) + 'コイン"><b>'
        + cafeNumberText(cafe.cash) + '<em>コイン</em></b></div>' +
      (cafe.passiveCashPerMinute > 0
        ? '  <div class="cafe-hud cafe-passive-metric' + (passiveCapped ? ' capped' : '') + '"><small>自動売上</small>'
          + '<b id="cafePassiveLive">' + (passiveCapped ? '上限に達しました'
            : perMinuteText('+' + cafeNumberText(cafe.passiveCashPerMinute), 'コイン')) + '</b></div>'
        : '') +
      buffsHtml +
      '</div>';
  }

  /** 成長記録の画面。通ってきた店と、店の成績をまとめて見返す。 */
  function renderCafeRecord() {
    var cafe = cafeState();
    var stars = state.progress.starCount;
    var networkUnlocked = cafeNetworkUnlocked();
    function cell(label, value, title) {
      return '<span' + (title ? ' title="' + title + '"' : '') + '><small>' + label + '</small><b>' + value + '</b></span>';
    }
    return '<section class="cafe-section" id="cafePanelrecord">' +
      renderCafeFrontier() +
      renderCafeJourney(cafeLevel(), stars) +
      '<h3 class="cafe-subheading">店の成績</h3>' +
      '<div class="cafe-meta-row">' +
      cell('スター', '★ ' + numberText(stars)) +
      cell('ふだんの1問の売上', cafeShortText(cafe.usualTaskCash) + 'コイン',
        'いつも掛かる倍率と、コンボ・満席ラッシュの平均をふくめた額です。大当たりやVIP客のぶんは入っていません') +
      cell('提供したコーヒー', cafeNumberText(cafe.cups) + '杯') +
      (networkUnlocked ? cell('営業中', numberText(cafe.storeCount || 1) + '店舗')
        + cell('ブランド倍率', '×' + multiplierText(cafe.brandMultiplierBasisPoints), '問題を解いたり復習したりするたびに上がり、もらえるコイン全体に掛かります') : '') +
      ((cafe.synergyMultiplierBasisPoints || 10000) > 10000
        ? cell('セットボーナス', '+' + numberText(synergyPercent(cafe.synergyMultiplierBasisPoints)) + '%', '5つの設備のLvをそろえると、すべての売上が増えます') : '') +
      ((cafe.comfortPercent || 0) > 0 ? cell('居心地', '+' + numberText(cafe.comfortPercent) + '%', '飾りをそろえるほど、入るコインが増えます') : '') +
      ((cafe.investmentLevel || 0) > 0
        ? cell('終盤プロジェクト', 'Lv.' + numberText(cafe.investmentLevel)) : '') +
      '</div></section>';
  }

  /**
   * お店の成長記録。次の店（影だけ）・いまの店・通ってきた店を、新しい順に並べる。
   * その先の店は、数も必要な★も出さない。先の長さが見えると、次の1歩が小さく見えてしまうため。
   */
  function renderCafeJourney(level, stars) {
    var cards = (cafeState().levels || []).filter(function (each) {
      return each.level <= level.level + (each.frontier ? 0 : 1);      // 自分で建てる店は、上の札（renderCafeFrontier）で見せる
    }).reverse().map(function (each) {
      var current = each.level === level.level;
      var next = each.level > level.level;
      var title = next ? 'あと ★' + numberText(each.threshold - stars) : each.title;
      return '<li class="' + (current ? 'current' : next ? 'next' : 'reached') + '"' + (current ? ' aria-current="step"' : '') + '>'
        + '<span class="cafe-journey-pic"><img src="' + CafeScene.thumb(each.level)
        + '" width="480" height="440" alt="" decoding="sync"></span><small>'
        + (next ? '次の店' : current ? 'いまの店' : 'Lv.' + each.level) + '</small><b>' + esc(title) + '</b></li>';
    }).join('');
    return cards ? '<ol class="cafe-journey" aria-label="これまでの店と次の店">' + cards + '</ol>' : '';
  }

  /** いますぐ次の店を建て始められるか。 */
  function cafeCanBuild() {
    var cafe = cafeState();
    return !!(cafe.frontier && cafe.allCleared && !cafe.frontier.building && cafe.cash >= cafe.frontier.cost);
  }

  /** 正解1問ごとに、感謝の手紙で届くコインの、持っているコインに対する割合（%）。まだ持っていなければ0。 */
  function thanksPercent() {
    return (cafeState().items || []).reduce(function (sum, item) {
      return sum + (item.owned ? item.effects || [] : []).reduce(function (each, effect) {
        return each + (effect.type === 'thanks_percent' ? Number(effect.value) : 0);
      }, 0);
    }, 0);
  }

  /**
   * 全問制覇のあとに、自分で建てる次の店。まだの人・着工前・工事中の3つの姿がある。
   * 名前と完成した姿は、開店するまで出さない（影だけ）。工事中は、進むほど形になっていく絵を見せる。
   */
  function renderCafeFrontier() {
    var cafe = cafeState();
    var site = cafe.frontier;
    if (!site) { return ''; }
    var short = site.cost - cafe.cash;
    var left = tasksLeft();
    var done = site.building ? site.done / site.tasks : cafe.allCleared ? cafe.cash / site.cost : 1 - left / (state.totalTasks || 1);
    var title = site.building ? '次の店を建てています' : '新しい星に、次の店を建てる';
    var rule = '着工してから' + numberText(site.tasks) + '問に正解すると開店します。復習の問題も数えます（同じ問題は1回まで）。';
    var text = site.building ? 'あと<b>' + numberText(site.tasks - site.done) + '問</b>の正解で開店します。復習の問題も数えます（同じ問題は1回まで）。'
      : cafe.allCleared ? rule : '公開中の問題をすべてクリアすると、建て始められます。あと<b>★' + numberText(left) + '</b>です。';
    return '<section class="cafe-frontier' + (site.building ? ' building' : '') + '">' +
      '<span class="cafe-frontier-pic"><img src="' + (site.building ? CafeScene.site(site.level, site.site) : CafeScene.thumb(site.level))
        + '" alt="" decoding="sync"></span>' +
      '<div class="cafe-frontier-copy"><small>次の店</small><h3>' + title + '</h3><p>' + text + '</p>' +
      '<div class="cafe-frontier-progress"><i style="width:' + Math.round(Math.max(0, Math.min(1, done)) * 100) + '%"></i></div>' +
      (site.building ? '<p class="cafe-frontier-count"><b>' + numberText(site.done) + '</b> / ' + numberText(site.tasks) + '問</p>'
        : cafe.allCleared
          ? '<button class="primary-btn" id="cafeFrontierBtn"' + (short > 0 ? ' disabled' : '') + '>' + cafeNumberText(site.cost) + 'コインで着工する</button>'
            + (short > 0 ? '<p class="cafe-frontier-short">あと ' + cafeNumberText(short) + 'コイン'
              + (site.answers > 0 ? '。感謝の手紙のコインだけでも、あと' + numberText(site.answers) + '問の正解で届きます' : '')
              + (site.answers > 0 && !cafe.reviewHits ? '。「Javaマイスターの王冠」を手に入れると、ずっと早くなります' : '') + '</p>' : '')
          : '') +
      '</div></section>';
  }

  /** 次の店の工事を始める。 */
  function startCafeFrontier() {
    api('cafe/frontier/start', {})
      .then(function (res) {
        var was = cafeState();
        applyDelta(res.delta);
        renderHeader();
        renderCafe();
        shopToast('🏗️ 新しい星で、次の店の工事が始まりました', was);
      })
      .catch(toastError);
  }

  /**
   * 繰り返し投資でき、1回ごとの出店数も増えていくチェーン展開。
   * 出すのは店舗数と、それで得られた効果だけ。学習で育つブランド倍率は成長記録に出すので、ここには混ぜない。
   */
  function renderCafeExpansion() {
    var cafe = cafeState();
    var storeCount = cafe.storeCount || 1;
    var effectiveStores = Number(cafe.effectiveStores || storeCount);
    var expansionDiscount = (cafe.items || []).some(function (item) {
      return item.owned && (item.effects || []).some(function (e) {
        return e.type === 'expansion_discount';
      });
    });
    var maximum = storeCount >= (cafe.maxStores || 2048);
    var progressLocked = !maximum && cafe.expansionCost == null;
    var canExpand = !maximum && !progressLocked;
    var affordable = canExpand && cafe.cash >= cafe.expansionCost;
    var buttonText = maximum ? 'すべて出店しました'
      : (progressLocked ? '★' + numberText(cafe.nextStoreUnlockStars) + 'で次の出店枠を解放'
        : '+' + numberText(cafe.nextStoreGain) + '店舗を出店 · '
          + cafeNumberText(cafe.expansionCost) + 'コイン' + (expansionDiscount ? '（25%OFF）' : ''));

    return '<section class="cafe-section" id="cafePanelnetwork">' +
      (canExpand ? '<header class="cafe-section-heading"><div><p>店舗を増やせます。</p></div></header>' : '') +
      '<div class="cafe-expansion-content">' +
      '<div class="cafe-expansion-copy">' +
      '<div class="cafe-expansion-stats">' +
      '<span><small>営業中</small><b>' + numberText(storeCount) + '店舗</b></span>' +
      '<span><small>もらえるコイン</small><b>×' + numberText(effectiveStores) + '</b></span>' +
      '</div>' +
      '<button class="primary-btn cafe-expand-btn" id="cafeExpandBtn"'
        + (!affordable ? ' disabled' : '') + '>' + buttonText + '</button>' +
      (canExpand && !affordable
        ? '<small class="cafe-expansion-short">あと '
          + cafeNumberText(cafe.expansionCost - cafe.cash) + 'コインで出店できます</small>'
        : '') +
      '</div>' +
      '<div class="cafe-network">' +
      '<div class="cafe-network-map" role="img" aria-label="営業中の店舗 '
        + numberText(storeCount) + '店">' +
      CafeScene.networkMap({
        storeCount: storeCount,
        locked: progressLocked,
        maximum: maximum
      }) +
      '</div>' +
      '</div>' +
      '</div>' + renderCafeInvestment() + '</section>';
  }

  /** ★595以降、15問ごとに解放される終盤大型プロジェクト（全報酬の上乗せは6段目まで+15%、7段目から+3%）。 */
  function renderCafeInvestment() {
    var cafe = cafeState();
    var investment = cafe.endgameInvestment;
    if (!investment) { return ''; }

    var available = !!investment.available;
    var affordable = available && cafe.cash >= investment.cost;
    var buttonText = available
      ? (cafeNumberText(investment.cost) + 'コインでプロジェクト完了')
      : ('★' + numberText(investment.requiredStars) + 'で解放');
    var bonusPct = Number(cafe.investmentBonusPercent || 0);
    var status = (investment.completedLevel || 0) > 0
      ? 'プロジェクト Lv.' + numberText(investment.completedLevel) + '完了（全報酬 +' + numberText(bonusPct) + '%）'
      : '';

    return '<section class="cafe-endgame-investment">' +
      '<div class="cafe-investment-icon">' + esc(investment.emoji) + '</div>' +
      '<div class="cafe-investment-copy"><span class="screen-eyebrow">終盤プロジェクト</span>' +
      '<h3>' + esc(investment.name) + '</h3><p>' + esc(investment.description) + '</p></div>' +
      '<div class="cafe-investment-action">' + (status ? '<b>' + status + '</b>' : '') +
      '<button class="primary-btn" id="cafeInvestmentBtn"' + (!affordable ? ' disabled' : '') + '>'
        + esc(buttonText) + '</button>' +
      (available && !affordable
        ? '<small>あと ' + cafeNumberText(investment.cost - cafe.cash) + 'コイン</small>'
        : (!available ? '<small>あと ★' + numberText(investment.requiredStars - state.progress.starCount) + '</small>' : '')) +
      '</div></section>';
  }

  /**
   * 品物の絵。店内に置かれる物と同じ3Dの絵があればそれを、まだ無ければ絵文字を出す。
   * track は設備の系統（sales など）・'auto'（自動営業）・'item'（スペシャルアイテム）。
   */
  function cafeIconHtml(track, item) {
    return CafeScene.icon(CafeScene.propOf(track, item)) || esc(item.emoji);
  }

  /** 買った物が店に置かれるところを見せる。renderCafe の後に呼ぶ。 */
  function showCafePurchase(track, list, id) {
    var item = (list || []).filter(function (each) { return each.id === id; })[0];
    if (item) { CafeScene.spotlight(CafeScene.propOf(track || item.effectType, item)); }
  }

  /** 設備の種類の呼び名。 */
  var EQUIPMENT_LABEL = {
    sales: '注文売上', cups: '提供する杯数', chapter: '章ボーナス', tips: '正解チップ', review: '復習手当', auto: '自動売上'
  };

  /** その系統で手に入れた設備（新しい順）。いま効いている物と、それより前の物。 */
  function cafeOwnedGear(track) {
    var cafe = cafeState();
    var all = track === 'auto' ? cafe.automation || [] : (cafe.upgrades || []).filter(function (item) { return item.effectType === track; });
    var newest = (all.filter(function (item) { return item.equipped; })[0] || { tier: 0 }).tier;
    return all.filter(function (item) { return item.tier <= newest; })
      .sort(function (a, b) { return b.tier - a.tier; });
  }

  /** 見た目を選べる場所と、そこで選べる物（新しい順）。1つしか無い場所は、選びようが無いので出さない。 */
  function cafeLookChoices() {
    var rank = cafeLevel().level;
    var shops = (cafeState().levels || []).filter(function (each) { return each.level <= rank; }).reverse();
    return [{
      slot: 'shop', label: '店の建物',
      items: shops.map(function (each) {
        return { tier: each.level, name: each.title,
          pic: '<img src="' + CafeScene.thumb(each.level) + '" width="480" height="440" alt="" decoding="sync">' };
      })
    }].concat(Object.keys(EQUIPMENT_LABEL).map(function (track) {
      return { slot: track, label: EQUIPMENT_LABEL[track], items: cafeOwnedGear(track).map(function (item) {
        return { tier: item.tier, name: item.name, pic: cafeIconHtml(track, item) };
      }) };
    })).filter(function (choice) { return choice.items.length > 1; });
  }

  /**
   * 模様替え。店の建物と設備の見た目を、これまでに手に入れた物の中から選ぶ。効果はいつも一番上のランクのまま。
   * 設備は買うとそのまま店に置かれるので、ここは好きな物へ替えたいときだけ開けばよい。まだ先の店や設備は、ここには出さない。
   */
  function renderCafeLook() {
    var choices = cafeLookChoices();
    var current = choices.filter(function (each) { return each.slot === cafeLookSlot; })[0] || choices[0];
    var now = cafeLook(current.slot);
    return '<section class="cafe-section" id="cafePanellook">' +
      '<header class="cafe-section-heading"><div><p><b>見た目だけが変わります。売上は変わりません。</b></p></div></header>' +
      '<div class="cafe-look-slots" role="group" aria-label="模様替えする場所">' + choices.map(function (each) {
        return '<button type="button" data-id="slot-' + each.slot + '" data-look-slot="' + each.slot + '" aria-pressed="'
          + (each === current) + '">' + each.label + '</button>';
      }).join('') + '</div>' +
      '<div class="cafe-decor-grid">' + current.items.map(function (item) {
        var on = item.tier === now;
        return '<button type="button" class="cafe-decor-card owned" data-id="look-' + current.slot + '-' + item.tier + '" data-look="' + current.slot
          + '" data-tier="' + item.tier + '" aria-pressed="' + on + '">'
          + '<span class="cafe-decor-pic" aria-hidden="true">' + item.pic + '</span>'
          + '<strong>' + esc(item.name) + '</strong><small>Lv.' + item.tier + '</small>'
          + '<em>' + (on ? '使っています' : 'これに替える') + '</em></button>';
      }).join('') + '</div></section>';
  }

  /** 店や設備の見た目を選ぶ。いま使っている物をもう一度押したときは、何もしない。 */
  function chooseCafeLook(slot, tier) {
    if (cafeLookBusy || (tier === cafeLook(slot) && !cafeTrying)) { return; }
    cafeLookBusy = true;
    api('cafe/look', { slot: slot, tier: tier })
      .then(function (res) {
        applyDelta(res.delta);
        renderHeader();
        if (currentView !== 'cafe') { return; }
        if (slot !== 'shop') { cafeInside = true; }
        renderCafe();
        if (slot !== 'shop') {
          var item = cafeOwnedGear(slot).filter(function (each) { return each.tier === cafeLook(slot); })[0];
          if (item) { CafeScene.spotlight(CafeScene.propOf(slot, item)); }
        }
      })
      .catch(toastError)
      .finally(function () { cafeLookBusy = false; });
  }

  /** 店を固定している間に次の店が開いたとき、新しい店を見せながら、どちらにするかを聞く札。 */
  function renderCafeAsk() {
    if (!cafeTrying) { return ''; }
    var level = cafeLevel();
    return '<div class="cafe-ask" role="group" aria-label="新しい店の見た目">' +
      '<p><b>「' + esc(level.title) + '」が開店しました</b>見た目だけが変わります。どちらにしても売上は同じです。</p>' +
      '<div><button type="button" class="primary-btn" data-id="ask-new" data-look="shop" data-tier="0">この店にする</button>' +
      '<button type="button" class="outline-btn" data-id="ask-keep" data-look="shop" data-tier="' + cafeLook('shop') + '">今のまま</button></div></div>';
  }

  /** 手に入れた品のカードを弾ませる。品そのものは、店の棚に現れる（cafe-scene.js）。 */
  function showCafeCollected(id) {
    document.querySelectorAll('#cafePanelitems [data-item="' + CSS.escape(id) + '"]').forEach(function (node) {
      node.classList.add('arrived');
    });
  }

  /**
   * 設備とは別に所持できる、ラッシュ・VIP・同時発動・編クリアの記念品などのスペシャルアイテム。
   * 手に入れた品は店の棚に並ぶので、ここには買うためのカードと、効果の説明だけを出す。
   */
  function renderCafeItems() {
    var cafe = cafeState();
    var items = cafe.items || [];
    var lockedItems = cafe.lockedItems || [];
    if (!items.length && !lockedItems.length) { return ''; }

    var ownedCount = items.filter(function (item) { return item.owned; }).length;

    // まだ持っていない品（安い順）を先に、持っている品を後ろに並べる
    var ordered = items.filter(function (item) { return !item.owned; })
      .sort(function (a, b) { return a.cost - b.cost; })
      .concat(items.filter(function (item) { return item.owned; }));
    var newlyDiscovered = ordered.filter(function (item) {
      return !item.owned && (!!item.unseen || !!cafeNewItemIds[item.id]);
    });
    var discoveredCards = ordered.map(function (item) {
      var isNew = !item.owned && (!!item.unseen || !!cafeNewItemIds[item.id]);
      var affordable = !item.owned && cafe.cash >= item.cost;
      var buttonText = item.owned ? '所持中'
        : cafeNumberText(item.cost) + 'コインで獲得';
      var shortage = !item.owned && !affordable
        ? '<small class="cafe-item-shortage">あと ' + cafeNumberText(item.cost - cafe.cash) + 'コイン</small>'
        : '';
      var kind = item.partRelic ? '編クリアの記念品 · ' : '';
      var statusBadge = item.owned
        ? '<span>' + kind + '効果発動中</span>'
        : (isNew ? '<span class="cafe-item-badge-new">' + kind + 'NEW · 新発見</span>' : '<span>' + kind + '発見済み</span>');

      return '<article class="cafe-item-card' + (item.owned ? ' owned' : '')
        + (isNew ? ' newly-discovered' + (cafeItemsFreshOpen ? ' fresh-new' : '') : '')
        + '" data-item="' + esc(item.id) + '">' +
        '<div class="cafe-item-icon">' + cafeIconHtml('item', item) + '</div>' +
        '<div class="cafe-item-body">' + statusBadge
          + '<h3>' + esc(item.name) + '</h3><p>' + esc(item.description) + '</p>'
          + (item.unlockNote
            ? '<p class="cafe-item-unlock">達成：' + esc(item.unlockNote) + '</p>' : '')
          + '</div>' +
        '<div class="cafe-item-action">' + '<button class="cafe-buy cafe-item-buy" data-id="'
          + esc(item.id) + '"' + ((!affordable || item.owned) ? ' disabled' : '') + '>'
          + esc(buttonText) + '</button>' + shortage + '</div>' +
        '</article>';
    }).join('');

    var lockedCards = lockedItems.map(function (locked) {
      var badge = locked.partRelic ? '編クリアの記念品 · 未発見' : '未発見のアイテム';
      return '<article class="cafe-item-card mystery">' +
        '<div class="cafe-item-icon">' + (locked.partRelic ? '🏆' : '🔒') + '</div>' +
        '<div class="cafe-item-body"><span>' + badge + '</span>' +
        '<h3>？？？</h3>' +
        '<p class="cafe-item-unlock">ヒント：' + esc(locked.hint) + '</p>' +
        '</div>' +
        '</article>';
    }).join('');

    return '<section class="cafe-section cafe-item-shop" id="cafePanelitems">' +
      '<header class="cafe-section-heading"><div class="cafe-item-summary">' +
      (newlyDiscovered.length
        ? '<button type="button" class="cafe-item-new-jump" data-jump-item="' + esc(newlyDiscovered[0].id) + '">'
          + '✨ 新発見 ' + numberText(newlyDiscovered.length) + '件を見る</button>'
        : '') +
      '<span>発見 ' + numberText(items.length) + '個</span>' +
      '<span>所持 ' + numberText(ownedCount) + '個</span>' +
      '<span title="正確な累計 ' + numberText(cafe.lifetimeCash) + 'コイン">累計獲得 '
        + cafeNumberText(cafe.lifetimeCash) + 'コイン</span></div></header>' +
      (items.length
        ? '<div class="cafe-item-grid">' + discoveredCards + '</div>'
        : '<p class="menu-note cafe-section-note">まだ発見したアイテムはありません。</p>') +
      (lockedItems.length
        ? '<h3 class="cafe-mystery-heading">次のアイテムのヒント</h3>'
          + '<div class="cafe-item-grid">' + lockedCards + '</div>'
        : '') +
      '</section>';
  }

  /**
   * 設備カードの「?」に出す説明。
   * 系統ごとに「何が増えるのか」と「いつ入るのか」を1つにまとめる。
   */
  var EQUIPMENT_HELP = {
    sales: {
      name: '注文売上',
      body: 'コインが入るすべての場面（問題・章・確認クイズのチップ・自動売上）の単価が増えます。'
        + 'すべての報酬に掛かるのは、この設備だけです。'
    },
    cups: {
      name: '提供する杯数',
      body: '1回の学習で提供する杯数が増えます。杯数はすべての報酬の土台なので、'
        + '問題・章・クイズ・自動売上のすべてが一緒に増えます。'
    },
    chapter: {
      name: '章ボーナス',
      body: '章の問題をすべてクリアしたときだけ入る、まとめの追加売上が増えます。'
    },
    tips: {
      name: '正解チップ',
      body: '確認クイズに1度目の回答で正解したときの追加コインが増えます。'
        + '答え直しの正解では出ません。'
    },
    review: {
      name: '復習手当',
      body: '復習で「期限が来た問題」を通したときの報酬が増えます。'
        + '期限前の早めの復習では出ません。通すと次の期限が先へ動くので、'
        + '同じ問題を続けて通しても2回目からは出ません。'
    },
    automation: {
      name: '自動売上',
      body: 'アプリを表示している間だけ、ゆっくり売上を作ります。'
        + 'ふだんの1問の売上が元になるので、コンボや記念品がそろうほど増えます。'
        + '次の★を取るまでの自動売上は、来店したお客さんの会計と合わせて最大5問分です。'
    }
  };

  /** 設備カードの見出し。「?」にカーソルを当てると、その系統の説明が出る。 */
  function equipmentHeadHtml(type, label, tier) {
    var help = EQUIPMENT_HELP[type] || EQUIPMENT_HELP.sales;
    var tipId = 'equipmentHelp-' + type;
    return '<header><div>' +
      '<span class="equipment-title-row"><b>' + esc(label) + '</b>' +
      '<span class="equipment-help">' +
      '<button class="equipment-help-btn" type="button" aria-describedby="' + tipId + '"' +
      ' aria-label="' + esc(label) + 'の説明">?</button>' +
      '<span class="equipment-help-tip" id="' + tipId + '" role="tooltip">' +
      '<span class="equipment-help-title">' + esc(help.name) + '</span>' +
      '<span class="equipment-help-body">' + esc(help.body) + '</span>' +
      '</span></span></span></div>' +
      '<strong>' + (tier ? 'Lv.' + tier : 'まだ無い') + '</strong></header>';
  }

  /** アプリを表示している間だけ、学習報酬より低い速度で売上を作る設備。 */
  function renderCafeAutomation() {
    var cafe = cafeState();
    var automation = cafe.automation || [];
    if (!automation.length) { return ''; }

    var current = automation.filter(function (item) { return item.equipped; })[0] || null;
    var next = automation.filter(function (item) { return item.available; })[0] || null;
    var currentTier = current ? current.tier : 0;
    var affordable = next && cafe.cash >= next.cost;
    var currentHtml = current
      ? '<span class="equipment-item-icon">' + cafeIconHtml('auto', current) + '</span><div><small>いま · Lv.'
        + current.tier + '</small><b>' + esc(current.name) + '</b><em>'
        + perMinuteText('+' + cafeNumberText(cafe.passiveCashPerMinute), 'コイン') + '</em></div>'
      : '<span class="equipment-item-icon empty">－</span><div><small>いま</small><b>まだ無い</b>'
        + '<em>自動売上なし</em></div>';
    var nextEstimate = next
      ? Math.max(1, Math.floor(Number(cafe.usualTaskCash || 0)
          * next.rateBasisPointsPerMinute / 10000))
      : 0;
    var nextHtml = next
      ? '<span class="equipment-item-icon">' + cafeIconHtml('auto', next) + '</span><div><small>次 · Lv.'
        + next.tier + '</small><b>' + esc(next.name) + '</b><em>'
        + perMinuteText('約 +' + cafeNumberText(nextEstimate), 'コイン') + '</em></div>'
      : '<span class="equipment-item-icon max">★</span><div><small>完成</small>'
        + '<b>最高レベル</b><em>' + perMinuteText('学習1回分の' + numberText(current.rateBasisPointsPerMinute / 100) + '%', '') + '</em></div>';
    var button = next
      ? '<button class="cafe-buy cafe-automation-buy" data-id="' + esc(next.id) + '"'
        + (!affordable ? ' disabled' : '') + '>Lv.' + next.tier + 'にする · '
        + (next.discounted ? '<s>' + cafeNumberText(next.baseCost) + '</s> ' : '')
        + cafeNumberText(next.cost) + 'コイン</button>'
      : '<button class="cafe-buy cafe-automation-buy" disabled>最高レベル</button>';
    var shortage = next && !affordable
      ? '<small class="equipment-shortage">あと ' + cafeNumberText(next.cost - cafe.cash) + 'コイン</small>'
      : '';

    return '<article class="equipment-path effect-automation">' +
      equipmentHeadHtml('automation', '自動売上', currentTier) +
      '<div class="equipment-swap"><div class="equipment-current">' + currentHtml + '</div>' +
      '<span class="equipment-arrow" aria-hidden="true">→</span>' +
      '<div class="equipment-next">' + nextHtml + '</div></div>' +
      '<div class="equipment-action">' + button + shortage + '</div></article>';
  }

  /** セットボーナスの対象になる設備。並びは設備の画面と同じ（自動売上は入らない）。 */
  var SYNERGY_TRACKS = ['sales', 'cups', 'chapter', 'tips', 'review'];

  /** セットボーナスで売上が何%増えるか。設備の効果と同じ「+15%」の形で見せるために、倍率から直す。 */
  function synergyPercent(basisPoints) {
    return Math.round((Number(basisPoints || 10000) - 10000) / 100);
  }

  /**
   * 5種類の設備をそろえると掛かる「セットボーナス」。
   * 現在のボーナス値・次の目標までの達成度・5系統それぞれのLvと進捗バーをひと目で見せ、
   * 設備を押せば下の該当カードへ移動できるようにする。
   */
  function renderCafeSynergyBanner(cafe) {
    var now = synergyPercent(cafe.synergyMultiplierBasisPoints);
    var reachedRank = now > 0 ? Math.floor(Number(cafe.minEquipmentRank || 0) / 2) * 2 : 0;
    var goal = cafe.nextSynergyRank;
    var next = '+' + numberText(synergyPercent(cafe.nextSynergyMultiplierBasisPoints)) + '%';
    var celebrated = cafeSynergyCelebrated;
    var tracks = SYNERGY_TRACKS.map(function (track) {
      var tier = (cafeOwnedGear(track)[0] || { tier: 0 }).tier;
      var done = !goal || tier >= goal;
      var pct = goal ? Math.min(100, Math.round(tier / goal * 100)) : 100;
      return { track: track, tier: tier, done: done, pct: pct };
    });
    var doneCount = tracks.filter(function (each) { return each.done; }).length;
    var subtitle = !goal
      ? '全5設備が最高レベルに到達'
      : (reachedRank > 0 ? '全5設備 Lv.' + numberText(reachedRank) + ' 達成中' : '5つの設備をバランスよく育てよう');
    var celebratedHtml = celebrated
      ? '<div class="cafe-synergy-achieved" role="status">'
        + '<span>🎉 全5設備 Lv.' + numberText(celebrated.rank) + ' 達成！</span>'
        + '<b>' + (celebrated.before > 0
          ? 'すべての売上 +' + numberText(celebrated.before) + '% → +' + numberText(celebrated.after) + '%'
          : 'すべての売上 +' + numberText(celebrated.after) + '% が発動しました')
        + '</b></div>'
      : '';
    var meterHtml = goal
      ? '<div class="cafe-synergy-meter" aria-hidden="true">' + tracks.map(function (each) {
        return '<i' + (each.done ? ' class="done"' : '') + '></i>';
      }).join('') + '</div>'
      : '';
    var slotsHtml = goal
      ? '<ul class="cafe-synergy-slots">' + tracks.map(function (each) {
        return '<li' + (each.done ? ' class="done"' : '') + '>'
          + '<button type="button" class="cafe-synergy-slot" data-jump-track="' + esc(each.track) + '"'
          + ' title="' + esc(EQUIPMENT_LABEL[each.track]) + 'の設備へ移動">'
          + '<span class="cafe-synergy-slot-head">'
          + (each.done
            ? '<i class="done-mark" role="img" aria-label="達成">✓</i>'
            : '<i class="todo-mark" aria-hidden="true"></i>')
          + '<span class="cafe-synergy-slot-name">' + esc(EQUIPMENT_LABEL[each.track]) + '</span></span>'
          + '<span class="cafe-synergy-slot-lv"><b>Lv.' + numberText(each.tier) + '</b><em>/' + numberText(goal) + '</em></span>'
          + '<span class="cafe-synergy-slot-bar" aria-hidden="true"><i style="width:' + each.pct + '%"></i></span>'
          + '</button></li>';
      }).join('') + '</ul>'
      : '';

    return '<div class="cafe-synergy-banner' + (now > 0 ? ' active' : '')
      + (celebrated ? ' just-achieved' : '') + '">' +
      '<div class="cafe-synergy-head">' +
      '  <div class="cafe-synergy-title">' +
      '    <span class="cafe-synergy-emblem" aria-hidden="true">✦</span>' +
      '    <div><b>セットボーナス</b><small>' + esc(subtitle) + '</small></div>' +
      '  </div>' +
      '  <div class="cafe-synergy-bonus' + (now > 0 ? '' : ' is-off') + '">' +
      '    <small>すべての売上</small>' +
      '    <strong>' + (now > 0 ? '+' + numberText(now) + '%' : '未発動') + '</strong>' +
      '  </div>' +
      '</div>' +
      celebratedHtml +
      (goal
        ? '<div class="cafe-synergy-goal"><p>5つの設備をすべて <b>Lv.' + numberText(goal) + '</b> にすると、'
          + (now > 0 ? '<b>' + next + '</b> に上がります' : 'すべての売上が <b>' + next + '</b>') + '</p>'
          + '<span class="cafe-synergy-ratio" aria-label="達成数 ' + doneCount + ' / 5">'
          + '<b>' + numberText(doneCount) + '</b> / 5</span></div>' + meterHtml + slotsHtml
        : '<p class="cafe-synergy-max">5つの設備がすべて最高レベルです</p>') +
      '</div>';
  }

  function renderCafeShop() {
    var cafe = cafeState();
    var upgrades = cafe.upgrades || [];
    if (!upgrades.length) {
      return '<section class="cafe-section cafe-empty-panel" id="cafePanelequipment">設備はまだありません。</section>';
    }

    function effectText(type, value) {
      if (type === 'cups') { return '1回に +' + numberText(value) + '杯'; }
      if (type === 'chapter') { return '章ボーナス +' + numberText(value) + '%'; }
      if (type === 'tips') { return '正解チップ +' + numberText(value) + '%'; }
      if (type === 'review') { return '復習報酬 +' + numberText(value) + '%'; }
      return '注文売上 +' + numberText(value) + '%';
    }

    var synergyGoal = cafe.nextSynergyRank;
    var synergyNextPct = synergyPercent(cafe.nextSynergyMultiplierBasisPoints);
    var missingSynergyTracks = synergyGoal
      ? SYNERGY_TRACKS.filter(function (track) {
        return (cafeOwnedGear(track)[0] || { tier: 0 }).tier < synergyGoal;
      })
      : [];
    var lastSynergyTrack = missingSynergyTracks.length === 1 ? missingSynergyTracks[0] : '';

    var baseOrderCash = Number(cafe.nextOrderCash || 0);
    return '<section class="cafe-section cafe-shop" id="cafePanelequipment">' +
      renderCafeSynergyBanner(cafe) +
      ((cafe.equipmentDiscountPercent || 0) > 0
        ? '<p class="menu-note cafe-section-note">マイスター工具箱の効果で、設備費は現在 '
          + cafe.equipmentDiscountPercent + '%OFF です。</p>'
        : '') +
      '<div class="equipment-paths">' + SYNERGY_TRACKS.map(function (type) {
        var items = upgrades.filter(function (u) { return u.effectType === type; })
          .sort(function (a, b) { return a.tier - b.tier; });
        var current = null;
        items.forEach(function (u) {
          if (u.equipped || (u.owned && (!current || u.tier > current.tier))) { current = u; }
        });
        var currentTier = current ? current.tier : 0;
        var next = null;
        items.forEach(function (u) {
          if (!next && u.tier === currentTier + 1) { next = u; }
        });
        var affordable = next && cafe.cash >= next.cost;
        var completesSynergy = !!(lastSynergyTrack === type && next && next.tier === synergyGoal);
        var currentHtml = current
          ? '<span class="equipment-item-icon">' + cafeIconHtml(type, current) + '</span><div><small>いま · Lv.'
            + current.tier + '</small><b>' + esc(current.name) + '</b><em>'
            + esc(effectText(type, current.effectValue)) + '</em></div>'
          : '<span class="equipment-item-icon empty">－</span><div><small>いま</small><b>まだ無い</b>'
            + '<em>効果なし</em></div>';
        var nextHtml = next
          ? '<span class="equipment-item-icon">' + cafeIconHtml(type, next) + '</span><div><small>次 · Lv.'
            + next.tier + '</small><b>' + esc(next.name) + '</b><em>'
            + esc(effectText(type, next.effectValue)) + '</em></div>'
          : '<span class="equipment-item-icon max">★</span><div><small>完成</small>'
            + '<b>最高レベル</b><em>これ以上の設備はありません</em></div>';
        var impactHtml = '';
        if (next && next.projectedNextOrderCash && next.projectedNextOrderCash > baseOrderCash && baseOrderCash > 0) {
          var pctGain = Math.round((next.projectedNextOrderCash / baseOrderCash - 1) * 100);
          impactHtml = '<div class="equipment-impact">購入後の1問売上：'
            + cafeNumberText(baseOrderCash) + ' → <b>' + cafeNumberText(next.projectedNextOrderCash)
            + 'コイン</b> <em>(+' + numberText(pctGain) + '%)</em></div>';
        }
        var synergyHintHtml = completesSynergy
          ? '<div class="equipment-synergy-hint">✦ これを買うとセットボーナス Lv.' + numberText(synergyGoal)
            + ' 達成（全売上 +' + numberText(synergyNextPct) + '%）！</div>'
          : '';
        var button = next
          ? '<button class="cafe-buy equipment-upgrade-btn" data-id="' + esc(next.id) + '"'
            + (!affordable ? ' disabled' : '') + '>Lv.' + next.tier + 'にする · '
            + (next.discounted ? '<s>' + cafeNumberText(next.baseCost) + '</s> ' : '')
            + cafeNumberText(next.cost) + 'コイン</button>'
          : '<button class="cafe-buy equipment-upgrade-btn" disabled>最高レベル</button>';
        var shortage = next && !affordable
          ? '<small class="equipment-shortage">あと ' + cafeNumberText(next.cost - cafe.cash) + 'コイン</small>'
          : '';

        return '<article class="equipment-path effect-' + esc(type)
          + (completesSynergy ? ' synergy-last' : '') + '">' +
          equipmentHeadHtml(type, EQUIPMENT_LABEL[type], currentTier) +
          '<div class="equipment-swap"><div class="equipment-current">' + currentHtml + '</div>' +
          '<span class="equipment-arrow" aria-hidden="true">→</span>' +
          '<div class="equipment-next">' + nextHtml + '</div></div>' +
          impactHtml +
          synergyHintHtml +
          '<div class="equipment-action">' + button + shortage + '</div>' +
          '</article>';
      }).join('') + renderCafeAutomation() + '</div></section>';
  }

  /**
   * 飾り。店内と店の外の場所を1つの一覧に並べ、場所ごとに1つを選んで置く。押した飾りがある側へ、店の絵が切り替わる。
   * 持っている物は押すだけで付け替わり、置いてある物をもう一度押すとしまう。正体が分かるのは、場所ごとに次の1つまで。その先は影だけを見せる。居心地は持っている数だけで決まるので、どれを置くかは好みで選べる。
   */
  function renderCafeDecor() {
    var cafe = cafeState();
    var slots = [];
    var all = cafe.decor || [];
    var owned = all.filter(function (item) { return item.owned; }).length;
    all.forEach(function (item) {
      var slot = slots.filter(function (s) { return s.id === item.slot; })[0];
      if (!slot) { slots.push(slot = { id: item.slot, name: item.slotName, items: [] }); }
      slot.items.push(item);
    });
    return '<section class="cafe-section" id="cafePaneldecor">' +
      '<header class="cafe-section-heading"><div><p>飾りを1つ買うごとに、入るコインが' + numberText(cafe.comfortPercentPerDecor || 0) + '%増えます。</p></div>' +
      '<span class="cafe-section-status"><b>+' + numberText(cafe.comfortPercent || 0) + '%</b>居心地<small>'
        + numberText(owned) + '個</small></span></header>' +
      slots.map(function (slot) {
        return '<h3 class="cafe-subheading">' + esc(slot.name) + '</h3><div class="cafe-decor-grid">' +
          slot.items.map(function (item) {
            if (!item.revealed) {
              return '<div class="cafe-decor-card secret" data-id="' + esc(item.id) + '">'
                + '<span class="cafe-decor-pic" aria-hidden="true">' + CafeScene.icon(item.id) + '</span>'
                + '<strong aria-label="まだ分からない飾り">？？？</strong>'
                + (item.afterAll ? '<small>全問制覇すると選べます</small>' : '') + '</div>';
            }
            var short = !item.owned && cafe.cash < item.cost;
            var status = item.placed ? '置いています' : item.owned ? 'これに替える' : cafeNumberText(item.cost) + '<i>コイン</i>';
            return '<button type="button" class="cafe-decor-card' + (item.owned ? ' owned' : '') + '" data-id="' + esc(item.id) + '"'
              + (item.owned ? ' aria-pressed="' + !!item.placed + '"' : '') + (short ? ' disabled' : '')
              + '>'
              + '<span class="cafe-decor-pic" aria-hidden="true">' + CafeScene.icon(item.id) + '</span>'
              + '<strong>' + esc(item.name) + '</strong><small>' + esc(item.description) + '</small>'
              + '<em>' + status + '</em>'
              + '</button>';
          }).join('') + '</div>';
      }).join('') + '</section>';
  }

  /** まだ影だけの飾りの id。 */
  function cafeSecretDecor() {
    return (cafeState().decor || []).filter(function (item) { return !item.revealed; })
      .map(function (item) { return item.id; });
  }

  /** 買ったことで正体が分かった飾りが、影から浮かび上がるところを見せる。 */
  function showCafeDecorRevealed(before) {
    var still = cafeSecretDecor();
    before.filter(function (id) { return still.indexOf(id) < 0; }).forEach(function (id) {
      var card = document.querySelector('#cafePaneldecor [data-id="' + CSS.escape(id) + '"]');
      if (card) { card.classList.add('just-revealed'); }
    });
  }

  /** 飾りのカードを押したとき。まだ無ければ買って置き、持っていれば付け替え、置いてあればしまう。 */
  function chooseCafeDecor(id) {
    var item = (cafeState().decor || []).filter(function (each) { return each.id === id; })[0];
    if (!item || cafeDecorBusy) { return; }
    var before = cafeSecretDecor();
    cafeDecorBusy = true;
    (item.owned
      ? api('cafe/decor/place', { slot: item.slot, id: item.placed ? '' : id })
      : api('cafe/decor/purchase', { id: id }))
      .then(function (res) {
        var was = cafeState();
        var unlocked = applyDelta(res.delta);
        renderHeader();
        if (currentView !== 'cafe') {
          if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
          return;
        }
        cafeInside = !!item.inside;
        renderCafe();
        if (!item.owned) { showCafeDecorRevealed(before); }
        if (!item.placed) {
          CafeScene.spotlight(id);
          if (!item.owned) { shopToast(res.decor.emoji + ' 「' + res.decor.name + '」を' + (item.inside ? cafeInsideName() : cafeOutsideName()) + 'に置きました', was); }
        }
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(toastError)
      .finally(function () { cafeDecorBusy = false; });
  }

  function purchaseCafeUpgrade(id) {
    api('cafe/purchase', { id: id })
      .then(function (res) {
        var was = cafeState();
        var wasSynergy = synergyPercent(was.synergyMultiplierBasisPoints);
        var unlocked = applyDelta(res.delta);
        var now = cafeState();
        var nowSynergy = synergyPercent(now.synergyMultiplierBasisPoints);
        var synergyReached = nowSynergy > wasSynergy;
        if (synergyReached) {
          var reachedRank = Math.max(Number(was.nextSynergyRank || 0),
            Math.floor(Number(now.minEquipmentRank || 0) / 2) * 2);
          cafeSynergyCelebrated = { rank: reachedRank, before: wasSynergy, after: nowSynergy };
        } else {
          cafeSynergyCelebrated = null;
        }
        renderHeader();
        cafeInside = true;   // 設備は店内に並ぶので、外を見ていたら中へ移して見せる
        renderCafe();
        showCafePurchase(null, now.upgrades, id);
        // 前の設備が店に残ることもあるので「〜から〜へ」とは言わない
        if (synergyReached) {
          showSynergyAchievedNotification(res.upgrade, was, cafeSynergyCelebrated);
        } else {
          shopToast(res.upgrade.emoji + ' 「' + res.upgrade.name + '」を導入しました', was);
        }
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(toastError);
  }

  function purchaseCafeAutomation(id) {
    api('cafe/automation/purchase', { id: id })
      .then(function (res) {
        var was = cafeState();
        var unlocked = applyDelta(res.delta);
        renderHeader();
        cafeInside = true;   // 設備は店内に並ぶので、外を見ていたら中へ移して見せる
        renderCafe();
        showCafePurchase('auto', cafeState().automation, id);
        syncCafePassiveMode();
        shopToast(res.automation.emoji + ' 「' + res.automation.name + '」が自動営業を始めました', was);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(toastError);
  }

  function purchaseCafeItem(id) {
    api('cafe/item/purchase', { id: id })
      .then(function (res) {
        var was = cafeState();
        delete cafeNewItemIds[id];
        var unlocked = applyDelta(res.delta);
        renderHeader();
        renderCafe();
        showCafeCollected(id);
        if (id === CROWN_ITEM) { dropConfetti(); }
        shopToast(res.item.emoji + ' 「' + res.item.name + '」を獲得しました', was,
          ((cafeState().items || []).filter(function (each) { return each.id === id; })[0] || {}).description);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(toastError);
  }

  function expandCafeNetwork() {
    api('cafe/expand', {})
      .then(function (res) {
        var was = cafeState();
        var unlocked = applyDelta(res.delta);
        renderHeader();
        renderCafe();
        shopToast('+' + numberText(res.expansion.addedStores) + '店舗オープン！', was);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(toastError);
  }

  function purchaseCafeInvestment() {
    api('cafe/investment/purchase', {})
      .then(function (res) {
        var was = cafeState();
        var unlocked = applyDelta(res.delta);
        renderHeader();
        renderCafe();
        shopToast(res.investment.emoji + ' 「' + res.investment.name + '」へ投資しました', was);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(toastError);
  }

  function newCafePassiveSessionId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  /**
   * アプリが見えている間だけサーバへ定期連絡し、オフライン収益を作らない。
   * 自動営業の設備が無くても、お客さんの会計があるので連絡は続ける。
   */
  function syncCafePassiveMode() {
    if (!state || document.hidden || state.progress.onboardingRequired) {
      closeCafePassiveMode(true);
      return;
    }
    if (cafePassiveSessionId) { return; }

    var sessionId = newCafePassiveSessionId();
    cafePassiveSessionId = sessionId;
    resetCafeGain();
    api('cafe/passive/start', { sessionId: sessionId })
      .then(function (res) {
        if (cafePassiveSessionId !== sessionId) { return; }
        applyDelta(res.delta);
        renderHeader();
        cafePassiveTimer = setInterval(collectCafePassiveSales, CAFE_PASSIVE_INTERVAL_MS);
      })
      .catch(function () {
        if (cafePassiveSessionId === sessionId) { cafePassiveSessionId = null; }
      });
  }

  function collectCafePassiveSales() {
    var sessionId = cafePassiveSessionId;
    if (!sessionId || cafePassiveBusy || document.hidden) { return; }
    cafePassiveBusy = true;
    // 絵が動かない設定では会計の場面が無いので、時間で数えて同じように払う
    if (currentView === 'cafe' && CafeScene.still() && Date.now() - cafeLastGuestAt > CAFE_STILL_GUEST_MS) {
      serveCafeGuest();
    }
    api('cafe/passive/collect', cafePassiveBody(sessionId))
      .then(function (res) {
        if (cafePassiveSessionId !== sessionId) { return; }
        if (!res.passive.active) {
          closeCafePassiveMode(false);
          return;
        }
        var unlocked = applyDelta(res.delta);
        renderHeader();
        // 収入が出たときだけ描き直せば足りる。枠を使い切るのは必ず「最後の1コインを
        // 受け取った回」なので、その回の描き直しで「上限に達しました」に変わる。
        if (res.passive.cash > 0 && currentView === 'cafe') { renderCafe(); }
        showCafeGain(res.passive.cash);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(function () { /* 次の定期連絡で再試行する */ })
      .finally(function () {
        if (cafePassiveSessionId === sessionId) { cafePassiveBusy = false; }
      });
  }

  function resetCafeGain() {
    cafeGainPending = 0;
    cafeGainShownAt = Date.now();
  }

  /** 自動売上が入ったことを、CAFE_GAIN_SHOW_MS ごとに合計額で1回だけ見せる。残高にはもう入っている。 */
  function showCafeGain(cash) {
    // ほかの画面にいた間のぶんは、カフェへ入ったときの知らせ（reportAwaySales）が受け持つ
    if (currentView !== 'cafe') { resetCafeGain(); return; }
    cafeGainPending += cash;
    if (!(cafeGainPending > 0) || Date.now() - cafeGainShownAt < CAFE_GAIN_SHOW_MS) { return; }
    var total = cafeGainPending;
    resetCafeGain();
    CafeScene.earn('+' + cafeNumberText(total));
    var live = document.getElementById('cafePassiveLive');
    if (!live) { return; }
    var gain = document.createElement('i');
    gain.className = 'cafe-passive-gain';
    gain.textContent = '+' + cafeNumberText(total);
    live.appendChild(gain);
    setTimeout(function () { if (gain.parentNode) { gain.parentNode.removeChild(gain); } }, 1300);
  }

  /** away: カフェ以外の画面にいる。その間の売上はサーバが数えておき、カフェへ入ったときに知らせる。 */
  function cafePassiveBody(sessionId) {
    return { sessionId: sessionId, away: currentView !== 'cafe' };
  }

  /** 店の絵の中でお客さんが1人コーヒーを買った。額と上限はサーバが決める。 */
  function serveCafeGuest(spot) {
    var sessionId = cafePassiveSessionId;
    if (!sessionId || currentView !== 'cafe') { return; }
    cafeLastGuestAt = Date.now();
    api('cafe/passive/guest', { sessionId: sessionId })
      .then(function (res) {
        if (!(res.passive.cash > 0)) { return; }     // 次の★までの枠を使い切っている
        var unlocked = applyDelta(res.delta);
        renderHeader();
        if (currentView !== 'cafe') {
          if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
          return;
        }
        renderCafe();
        CafeScene.earn('+' + cafeNumberText(res.passive.cash), spot);
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(function () { /* 1人ぶんの会計なので、取りこぼしても追いかけない */ });
  }

  /** カフェへ入ったときに、問題を解いている間の売上を知らせる。残高にはもう入っている。 */
  function reportAwaySales() {
    // カフェの案内と重ねない。数えたぶんはサーバに残るので、次に入ったときに出る
    if (state.progress.cafeGuideRequired || cafeTourWanted) { return; }
    api('cafe/passive/away', { sessionId: cafePassiveSessionId || newCafePassiveSessionId() })
      .then(function (res) {
        var unlocked = applyDelta(res.delta);
        renderHeader();
        var away = res.away;
        if (away.guests > 0 && rewardToastOn && currentView === 'cafe') {
          // 残高はヘッダに、杯数は人数と同じなので出さない。入った所にマウスが重なりやすいので、乗っていても消す
          enqueueNotification({
            type: 'sales',
            kicker: '問題を解いている間の売上',
            title: '+' + cafeNumberText(away.guestCash + away.autoCash) + 'コイン',
            label: 'お客さん' + cafeNumberText(away.guests) + '人' + (away.autoCash > 0 ? 'と自動売上' : ''),
            duration: 5000,
            keepsTime: true
          });
        }
        if (unlocked.length) { showUnlockedItemsNotification(unlocked); }
      })
      .catch(function () { /* 数えたぶんはサーバに残っているので、次に入ったときに出る */ });
  }

  function closeCafePassiveMode(sendStop) {
    var sessionId = cafePassiveSessionId;
    cafePassiveSessionId = null;
    cafePassiveBusy = false;
    if (cafePassiveTimer) {
      clearInterval(cafePassiveTimer);
      cafePassiveTimer = null;
    }
    if (!sessionId || !sendStop) { return; }
    api('cafe/passive/stop', cafePassiveBody(sessionId))
      .then(function (res) {
        applyDelta(res.delta);
        renderHeader();
      })
      .catch(function () { /* 画面を閉じる途中なら精算できなくても継続しない */ });
  }

  var RUBRIC_AXES = [
    { key: 'explain', label: '説明', note: '仕組み・理由の理解' },
    { key: 'implement', label: '実装', note: 'コード・設定の作成' },
    { key: 'diagnose', label: '診断', note: '不具合・原因の特定' },
    { key: 'test', label: 'テスト', note: '境界確認・自動検証' },
    { key: 'decide', label: '判断', note: '設計・運用の意思決定' }
  ];

  /** 全章の rubric（実務5軸）を合算し、どこが伸びているかを一覧にする。 */
  function rubricSummaryHtml() {
    var totals = {};
    RUBRIC_AXES.forEach(function (axis) { totals[axis.key] = { done: 0, total: 0 }; });
    (state.chapters || []).forEach(function (ch) {
      var dims = ch.rubric && ch.rubric.dimensions;
      if (!dims) { return; }
      RUBRIC_AXES.forEach(function (axis) {
        var d = dims[axis.key];
        if (d && d.measured && d.total > 0) {
          totals[axis.key].done += Number(d.done || 0);
          totals[axis.key].total += Number(d.total || 0);
        }
      });
    });
    var rows = RUBRIC_AXES.filter(function (axis) {
      return totals[axis.key].total > 0;
    }).map(function (axis) {
      var t = totals[axis.key];
      var pct = Math.min(100, Math.round((t.done / t.total) * 100));
      return '<div class="rubric-axis" title="' + esc(axis.note) + '">' +
        '  <div class="rubric-axis-head">' +
        '    <span class="rubric-axis-label">' + esc(axis.label) + '<small>' + esc(axis.note) + '</small></span>' +
        '    <span class="rubric-axis-val">' + numberText(t.done) + ' / ' + numberText(t.total) + '</span>' +
        '  </div>' +
        '  <div class="rubric-bar" aria-hidden="true"><span class="rubric-bar-fill" style="width:' + pct + '%"></span></div>' +
        '</div>';
    }).join('');
    if (!rows) { return ''; }
    return '<div class="rubric-summary">' +
      '  <div class="rubric-summary-title">実務の5つの力（全章の積み上げ）</div>' +
      rows + '</div>';
  }

  /** 学習の記録（設定パネルの中）。次の行動には使わないが、見返したいときのために残す。 */
  function learningRecordHtml() {
    // クリアした問題だけを数えると、8件中7件通っている問題が0件扱いになって
    // 実際より進んでいないように見える。サーバが持っている最高記録で数える。
    var casesPassed = allTasks().reduce(function (n, t) {
      return n + (t.cleared ? t.totalCaseCount : (t.passedCount || 0));
    }, 0);
    return '<div class="settings-rows">' +
      settingsRow('スター', numberText(state.progress.starCount) + '個') +
      settingsRow('連続学習', numberText(state.progress.streak) + '日') +
      settingsRow('通過テスト', numberText(casesPassed) + '件') +
      settingsRow('実行した回数', numberText(sumValues(state.progress.attempts)) + '回') +
      (state.quizTotal
        ? settingsRow('クイズ正解', numberText(state.quizCorrect) + '問')
        : '') +
      '</div>' + rubricSummaryHtml();
  }

  /*
   * 章の到達状況の3層（概念・コード・実践）は画面に出さない。
   *
   * 章を選ぶ画面に「概念 3/4・コード 5/9・実践 —」と並べていたが外した（UIの全面刷新）。
   * 章を選ぶときに要るのは「次のレッスンはどれか」で、それはレッスンの行のスタンプと
   * 「1 / 2」がもう言っている。同じ進み具合を別の割り方で2度見せることになっていた。
   *
   * 数え方はサーバー側（Curriculum.layerProgress）に1つだけあり、/api/state の layers に
   * 載ったままなので、別の見せ方をしたくなれば使える。
   */

  /*
   * 章の到達目標（objectives）は画面に出さない。
   *
   * 「この章でできるようになること」を章の見出しの下へ並べていたが外した。章を選ぶ画面で必要なのは
   * 「次に何をするか」であり、目標の一覧はそこでは読まれない。未着手の章では `0/4問` が
   * 並ぶだけになり、rubricの5軸表を外したときと同じ理由が当てはまる。
   *
   * データは残す。到達目標は**問題を書く側の基準**として要る（docs/guide.md「到達目標を書く」）。
   *   - `sourceChecks` を書いてよいかの判断が、その章の目標に紐づく（字面を縛るかどうか）
   *   - 628問と391クイズが必ずどれかの目標へ解決されることを
   *     `tools/check-objectives.sh` が見張る（測る問題の無い目標、目標の無いレッスンを落とす）
   *
   * `/api/state` の `objectives` と `objectiveIds` も残してあるので、別の見せ方をしたくなれば
   * 使える。章クリアや★の判定は目標と無関係なので、出さなくても進行は変わらない。
   */

  /*
   * 実務rubric（説明・実装・診断・test・判断）は画面に出さない。
   * 章の5軸表（☆☆×5＋合計）も、レッスン行の軸タグ（「説明」「診断」など）も外した。
   *
   * 章を選ぶ画面で必要なのは「次に何をするか」で、採点の内訳ではなかった。
   * 未着手の章では ☆☆ が5つ並び、「test / 対象なし」「合計 0 / 8」
   * 「実装と診断が各1点以上＋8割」だけが読める状態になり、行動につながらない。
   * レッスン行のタグも、その表があって初めて意味が通るものだった。
   * 表を外したあとは凡例のないラベルになり、学習者には何のタグか分からない。
   *
   * 章クリアの判定はこの点数と無関係（★の達成率で決まる）ので、消しても進行は変わらない。
   * 算出は API（ApiHandler.chapterRubric / lessonRubric）に残してあるので、
   * 別の見せ方をしたくなれば使える。問題JSONの rubric 欄は、
   * 問題を書くときにどの能力を測るか判断するための基準として引き続き必要（docs/guide.md §8.4）。
   */

  // 完了の印。同じ判を機械的に並べると絵柄に見えるので、かすれ方の違う3枚と
  // 傾きを順に回す。行の番号で決まるので、開くたびに変わることはない。
  var STAMP_ANGLES = [-11, 7, -4, 13, -7, 4, -14, 9];

  function stampHtml(index, className) {
    return '<img class="stamp ' + (className || '') + '" src="stamp/stamp-' + (index % 3 + 1)
      + '.webp?v=1" alt="クリア済み" width="256" height="256" style="--turn:'
      + STAMP_ANGLES[index % STAMP_ANGLES.length] + 'deg">';
  }

  /** レッスンの行の右端。終わったら判を押し、途中なら「学習中」、まだなら中身の量を出す。 */
  function lessonRowMark(lesson, index) {
    if (lesson.cleared) { return stampHtml(index); }
    if (lesson.type === 'preflight') { return '<span class="lesson-slot">環境</span>'; }
    if (lesson.type === 'concept' || (lesson.taskCount && lesson.clearedCount >= lesson.taskCount)) {
      return '<span class="lesson-slot">クイズ</span>';
    }
    return lesson.clearedCount
      ? '<span class="lesson-slot going">学習中</span>'
      : '<span class="lesson-slot">' + lesson.taskCount + '問</span>';
  }

  /** 編を選び、左で章を選び、右でレッスンへ進む。開閉の操作は無い。 */
  /** 編の枠を並べる。枠の数が4つに満たないときは、列を減らして横幅を使い切る。 */
  function fillPartGrid(host, parts) {
    host.innerHTML = '';
    host.hidden = !parts.length;
    host.style.setProperty('--part-cols', Math.min(4, parts.length));
    host.classList.toggle('solo', parts.length === 1);
    parts.forEach(function (part) {
      var progress = partProgress(part);
      var active = part.id === activePartId;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'part-tab' + (active ? ' active' : '');
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.setAttribute('aria-controls', 'partPanel');
      button.innerHTML =
        '<span class="part-tab-copy"><span class="part-tab-title">' + esc(part.title) + '</span>' +
        '<span class="part-tab-sub">' + esc(part.subtitle) + '</span></span>' +
        '<span class="part-tab-progress"><span>' + chaptersOfPart(part).length + '章</span><span>'
          // 何問あるかは出さず、解いた数だけを積み上げて見せる。先の長さが見えると続ける気が削がれるため
          + (progress.cleared ? numberText(progress.cleared) + '問クリア' : '') + '</span></span>';
      button.addEventListener('click', function () {
        activePartId = part.id;
        renderChapterCards();
        var activeTab = document.querySelector('.part-tab.active');
        if (activeTab) { activeTab.focus(); }
      });
      host.appendChild(button);
    });
  }

  /** ルートに入っていない編を開閉する。そこの編を見ているときにたたんだら、ルートの中の編へ戻す。 */
  function toggleOtherParts() {
    otherPartsOpen = !otherPartsOpen;
    if (!otherPartsOpen && !routeParts(activeRoute()).some(function (part) { return part.id === activePartId; })) {
      activePartId = null;
    }
    renderChapterCards();
  }

  function renderChapterCards() {
    var listHost = document.getElementById('chGrid');
    var detailHost = document.getElementById('chapterDetail');
    var tabs = document.getElementById('partTabs');
    var todoChapter = chapterOf(firstTodo());
    var inRoute = routeParts(activeRoute());
    var others = otherParts(activeRoute());
    var parts = inRoute.concat(others);
    var todoPart = todoChapter && homePartOf(todoChapter);

    if (!activePartId || !parts.some(function (part) { return part.id === activePartId; })) {
      // ルートを終えた人の続きはルートの外にあるが、ホームではルートの編を開いておく
      var todoInRoute = todoPart && inRoute.some(function (part) { return part.id === todoPart.id; });
      activePartId = (todoInRoute ? todoPart : inRoute[0]).id;
    }

    // ルートに入っていない編はたたみ、数だけを出しておく。開いている編がそこにあるときは、
    // どれを見ているのか分からなくなるので、たたまずに見せる
    if (others.some(function (part) { return part.id === activePartId; })) { otherPartsOpen = true; }
    fillPartGrid(tabs, inRoute);
    fillPartGrid(document.getElementById('otherPartTabs'), otherPartsOpen ? others : []);
    var otherBtn = document.getElementById('otherPartsBtn');
    otherBtn.hidden = !others.length;
    otherBtn.setAttribute('aria-expanded', String(otherPartsOpen));
    otherBtn.innerHTML = '<strong>このルート以外の教材</strong><small>' + others.length + '編 ' + chapterTotal(others) + '章</small>' +
      '<span>' + (otherPartsOpen ? 'たたむ' : '表示する') + CHEVRON_ICON + '</span>';

    var activePart = parts.find(function (part) { return part.id === activePartId; }) || parts[0];
    var activeChapters = chaptersOfPart(activePart);
    document.getElementById('partHead').innerHTML =
      '<h2 class="home-h2">' + esc(activePart.title) + '</h2>' +
      (activePart.prerequisite ? '<p class="part-prerequisite">' + esc(activePart.prerequisite) + '</p>' : '');
    listHost.innerHTML = '';

    var suggestedChapter = null;
    if (todoChapter && todoPart && todoPart.id === activePart.id) {
      suggestedChapter = todoChapter;
    } else {
      suggestedChapter = activeChapters.find(function (ch) { return !ch.cleared; }) || activeChapters[0];
    }
    var selectedChapter = activeChapters.find(function (ch) {
      return ch.id === selectedChapterByPart[activePart.id];
    }) || suggestedChapter;
    if (!selectedChapter) {
      detailHost.innerHTML = '<div class="chapter-empty">この編には章がありません。</div>';
      return;
    }
    selectedChapterByPart[activePart.id] = selectedChapter.id;

    activeChapters.forEach(function (ch) {
      var selected = ch.id === selectedChapter.id;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'chapter-list-item' + (selected ? ' active' : '') + (ch.cleared ? ' cleared' : '');
      button.dataset.chapter = ch.id;
      button.setAttribute('aria-current', selected ? 'true' : 'false');
      button.innerHTML =
        '<span class="chapter-list-no">' + displayChapterNumber(ch) + '</span>' +
        '<span class="chapter-list-name">' + esc(ch.title) + '</span>' +
        (ch.cleared ? CHECK_ICON
          : (ch.clearedCount
            ? '<span class="chapter-list-count">' + (ch.clearedCount >= ch.taskCount ? 'クイズ' : '学習中')
              + '</span>' : ''));
      button.addEventListener('click', function () {
        selectedChapterByPart[activePart.id] = ch.id;
        renderChapterCards();
        var activeButton = listHost.querySelector('[data-chapter="' + ch.id + '"]');
        if (activeButton) { activeButton.focus({ preventScroll: true }); }
      });
      listHost.appendChild(button);
    });
    // 狭い画面では章が横に並ぶ。選んでいる章が見える位置まで送る
    var selectedListButton = listHost.querySelector('.chapter-list-item.active');
    if (selectedListButton && listHost.scrollWidth > listHost.clientWidth) {
      listHost.scrollLeft = Math.max(0, selectedListButton.offsetLeft - 12);
    }

    var uncheckedPreflight = selectedChapter.cleared ? null : selectedChapter.lessons.find(function (lesson) {
      return lesson.type === 'preflight' && !preflightRecentlyReady(lesson.id);
    });
    var nextLessonInChapter = selectedChapter.cleared ? null : (uncheckedPreflight
      || selectedChapter.lessons.find(function (lesson) {
        return lesson.type !== 'preflight' && !lesson.cleared;
      }));
    // 途中の章に「続ける」は置かない。続きの入口は画面の上に1つだけにして、
    // ここでは次の行に色を敷いて場所を示す
    var fresh = !selectedChapter.cleared && !selectedChapter.clearedCount;
    detailHost.innerHTML =
      '<div class="chapter-sheet">' +
      '<header class="chapter-detail-head">' +
      '  <div class="chapter-detail-title"><h3>第' + displayChapterNumber(selectedChapter) + '章 '
        + esc(selectedChapter.title) + '</h3><p>' + esc(selectedChapter.subtitle) + '</p></div>' +
      (selectedChapter.cleared
        ? '<img class="chapter-stamp" src="stamp/stamp-clear.webp?v=1" alt="章クリア" width="420" height="190">' : '') +
      (fresh && nextLessonInChapter
        ? '<button class="soft-btn chapter-start-btn" id="chapterStartBtn" type="button" data-target="'
          + esc(nextLessonInChapter.id) + '">この章を始める</button>' : '') +
      '</header>' +
      '<ul class="chapter-lesson-list">' + selectedChapter.lessons.map(function (lesson, index) {
        var current = !fresh && nextLessonInChapter && nextLessonInChapter.id === lesson.id;
        return '<li><button type="button" class="chapter-lesson-row' + (lesson.cleared ? ' cleared' : '')
          + (current ? ' current' : '') + '" data-lesson="' + esc(lesson.id) + '">' +
          '<span class="chapter-lesson-id">' + esc(displayLessonId(lesson)) + '</span>' +
          '<span class="chapter-lesson-name">' + esc(lesson.title) + '</span>' +
          '<span class="chapter-lesson-mark">' + lessonRowMark(lesson, index) + '</span></button></li>';
      }).join('') + '</ul></div>';

    var startButton = document.getElementById('chapterStartBtn');
    if (startButton) {
      startButton.addEventListener('click', function () { selectLesson(startButton.dataset.target); });
    }
    Array.prototype.forEach.call(detailHost.getElementsByClassName('chapter-lesson-row'), function (button) {
      button.addEventListener('click', function () { selectLesson(button.dataset.lesson); });
    });
  }

  // ------------------------------------------------------------ 本文の描画

  function renderLesson() {
    var lesson = findLesson(currentId);
    var main = document.getElementById('content');
    if (!lesson) {
      main.innerHTML = '<div class="loading">レッスンが見つかりません</div>';
      return;
    }

    editors = {};
    main.innerHTML =
      '<article class="lesson-view">' +
      '  <div class="step-read" id="stepRead">' +
      '    <header class="lesson-head"><h1 class="lesson-h1">' +
      '      <span class="lesson-h1-id">' + esc(displayLessonId(lesson)) + '</span>' + esc(lesson.title) +
             (lesson.cleared ? '<span class="badge badge-clear">クリア済み</span>' : '') +
      '    </h1></header>' +
      '    <section class="card card-explain">' + renderMarkdown(lesson.explanation) + '</section>' +
      '    <section class="samples" id="samples"></section>' +
      '    <section class="preflight" id="preflight"></section>' +
      '    <section class="concept-note" id="conceptNote"></section>' +
      '    <div class="step-next" id="readNext"></div>' +
      '  </div>' +
      '  <section class="tasks" id="tasks"></section>' +
      '  <section class="quiz" id="quiz"></section>' +
      '  <nav class="lesson-next" id="lessonNext" aria-label="次のレッスン"></nav>' +
      '</article>';

    renderSamples(lesson);
    renderPreflight(lesson);
    renderConceptNote(lesson);

    var tasksHost = document.getElementById('tasks');
    lesson.tasks.forEach(function (task, index) {
      tasksHost.appendChild(buildTaskBlock(lesson, task, index));
      // 挿してから呼ぶ。開示済みヒントと模範解答ボタンは id で要素を引くので、
      // 繋ぐ前に呼ぶと見つからない（ヒント欄が空のまま描画が止まる）。
      renderRevealedHints(lesson, task);
    });

    renderQuiz(lesson);
    furigana.apply(main, lesson.id);
    if (window.JQGlossary && window.JQGlossary.annotate) {
      window.JQGlossary.annotate(main, lesson.id, function (lid) {
        var l = findLesson(lid);
        return l ? displayLessonId(l) + ' ' + l.title : lid;
      }, function (targetId) {
        if (findLesson(targetId)) { selectLesson(targetId); }
      });
    }
    renderLessonNext(lesson);
    paintedLessonId = lesson.id;

    // どの段から開くか。行き先を指定されたとき → ブラウザの履歴に残っている段 →
    // 直前に離れたときの段 → 解説、の順に決める。
    var back = lessonScroll && lessonScroll.lessonId === lesson.id ? lessonScroll : null;
    var kept = history.state && history.state.jqLesson === lesson.id ? history.state.jqStep : null;
    var step = wantedStep || kept || (back && back.step) || 'read';
    wantedStep = null;
    if (!lessonSteps(lesson).some(function (item) { return item.key === step; })) { step = 'read'; }
    history.replaceState({ jqLesson: lesson.id, jqStep: step }, '');
    paintLessonStep(lesson, step);
    // 直前に離れたレッスンへ帰ってきたときだけ、段ごとに見ていた位置から再開する。
    // 中身の高さが足りなければ入れた値は縮められるが、それはその窓での行き止まりなので任せる。
    stepScroll = back ? back.tops : {};
    restoreStepScroll(step);
    // 目次の印は、位置を戻したあとの見え方で決める（戻す前に測ると必ず先頭になる）
    updateTocCurrent();
  }

  // ------------------------------------------------------- レッスンの流れ

  /*
   * 1つのレッスンを「解説 → 問題1 → 問題2 → クイズ」の段に分け、1つずつ出す。
   *
   * 以前は全部を縦に並べていた。長い解説・2問ぶんのコード欄・クイズが1枚に続くので、
   * いま何をする場面なのかが読めず、次の問題まで長くスクロールすることになっていた。
   * 段に分けると、問題の画面では課題とコードを左右に並べて窓いっぱいに使える。
   *
   * <b>どの段も DOM には最初から全部ある。</b>出していない段は hidden にするだけなので、
   * 書きかけのコードも採点結果も、段を行き来して失われない。
   */
  function lessonSteps(lesson) {
    // 復習は1項目ずつ。問題なら「解説・問題」の2段、クイズは答えが読めてしまうので解説を置かない
    if (currentView === 'reviewQuiz') { return [{ key: 'quiz', label: 'クイズ' }]; }
    if (currentView === 'reviewTask') {
      var task = findTask(lesson, reviewTaskId);
      return [{ key: 'read', label: '解説' }].concat(task
        ? [{ key: 'task-' + task.id, label: '問題' }] : []);
    }
    var steps = [{ key: 'read', label: '解説', done: lessonStarted(lesson) }];
    lesson.tasks.forEach(function (task, index) {
      steps.push({ key: 'task-' + task.id, label: taskName(index), done: !!task.cleared });
    });
    if ((lesson.quizzes || []).length) {
      steps.push({ key: 'quiz', label: 'クイズ', done: !quizPending(lesson) });
    }
    return steps;
  }

  /** 問題の呼び名。 */
  function taskName(index) {
    return '問題' + (index + 1);
  }

  /** このレッスンに手を付けたか（1問でも通した・クイズに1つでも答えた）。 */
  function lessonStarted(lesson) {
    return !!lesson.cleared
      || lesson.tasks.some(function (task) { return task.cleared; })
      || (lesson.quizResults || []).some(function (result) { return !!result; });
  }

  /**
   * 「続ける」で開く段。途中のレッスンなら、まだ終えていない最初の問題かクイズ。
   * 手を付けていないレッスンと、終えたレッスンは解説から。
   */
  function resumeStep(lesson) {
    if (!lesson || lesson.cleared || !lessonStarted(lesson)) { return 'read'; }
    var todo = lesson.tasks.find(function (task) { return !task.cleared; });
    if (todo) { return 'task-' + todo.id; }
    return quizPending(lesson) ? 'quiz' : 'read';
  }

  function nextLessonStep(lesson, key) {
    var steps = lessonSteps(lesson);
    var at = steps.findIndex(function (item) { return item.key === key; });
    return steps[at + 1] || null;
  }

  /**
   * 段を切り替える（ヘッダの「レッスンの流れ」・「問題1へ進む」など、利用者の操作から）。
   *
   * 履歴へ1つ積むので、ブラウザの戻るで前の段へ帰れる。URLは変えない ―― レッスンのURLは
   * 今までどおり1つで、段は開いている人の途中経過にすぎない。
   */
  function showLessonStep(key) {
    var lesson = findLesson(currentId);
    if (!lesson || (currentView !== 'lesson' && !isReviewing())) { return; }
    if (key !== lessonStep) {
      history.pushState({ jqLesson: stepRoute(), jqStep: key }, '');
      moveLessonStep(lesson, key);
      return;
    }
    document.getElementById('content').scrollTop = 0;   // いま居る段をもう一度押したら、先頭へ
    updateTocCurrent();
  }

  /**
   * 別の段へ移る。離れる段の位置を控え、行き先は前に見ていた位置から見せる。問題を解いている途中で
   * 解説へ戻ったときに、読んでいた所をまた探さなくて済むようにするため。初めて開く段は先頭から。
   */
  function moveLessonStep(lesson, key) {
    keepStepScroll();
    paintLessonStep(lesson, key);
    restoreStepScroll(key);
    window.scrollTo(0, 0);
    updateTocCurrent();
  }

  /* 段 → [本文の位置, 問題の段なら課題・コードと結果・コード欄の位置…]。いま開いているレッスンのぶんだけ持つ */
  var stepScroll = {};
  function stepScrollers(key) {
    var block = key.indexOf('task-') === 0 && document.getElementById(key);
    return [document.getElementById('content')].concat(block
      ? [].slice.call(block.querySelectorAll('.task-read, .task-work, .editor-input')) : []);
  }
  function keepStepScroll() {
    stepScroll[lessonStep] = stepScrollers(lessonStep).map(function (el) { return el.scrollTop; });
  }
  function restoreStepScroll(key) {
    var tops = stepScroll[key] || [];
    stepScrollers(key).forEach(function (el, i) { el.scrollTop = tops[i] || 0; });
  }

  /** 段を持つ画面のURL（# を除いたもの）。履歴の控えが、いま開いている画面のものかを見分ける。 */
  function stepRoute() {
    return currentView === 'reviewTask' ? 'review/' + currentId + '/' + reviewTaskId
      : currentView === 'lesson' ? currentId : null;
  }

  window.addEventListener('popstate', function (e) {
    var to = e.state;
    var route = stepRoute();
    var lesson = route && findLesson(currentId);
    // 別の画面へ戻るときは、続けて起きる hashchange の側が描く
    if (!lesson || !to || to.jqLesson !== route || location.hash.replace(/^#/, '') !== route) { return; }
    leaveTaskFocus();
    moveLessonStep(lesson, to.jqStep);
  });

  function paintLessonStep(lesson, key) {
    lessonStep = key;
    document.getElementById('stepRead').hidden = key !== 'read';
    [].forEach.call(document.getElementById('tasks').children, function (block) {
      block.hidden = block.id !== key;
    });
    document.body.classList.toggle('view-task', key.indexOf('task-') === 0);
    // 復習は1問だけなので、クイズ・次のレッスン・目次を持たない
    if (currentView !== 'lesson') { renderLessonBar(); return; }
    document.getElementById('quiz').hidden = key !== 'quiz';
    var next = nextLessonStep(lesson, key);
    // 問題の段には出さない。1画面に収まる段なのに、最後の問題だけ下へスクロールできてしまい、
    // 合格の1枚が持つ「次のレッスンへ」とも重なる（2026-12・利用者の指摘）
    document.getElementById('lessonNext').hidden = !!next || key.indexOf('task-') === 0;

    var host = document.getElementById('readNext');
    host.innerHTML = key === 'read' && next
      ? '<button class="primary-btn" id="readNextBtn" type="button">' + esc(next.label) + 'へ進む</button>' : '';
    if (host.firstChild) {
      host.firstChild.addEventListener('click', function () { showLessonStep(next.key); });
    }
    renderLessonBar();
    renderToc(lesson);
  }

  /**
   * レッスン中のヘッダ。章へ戻る道とレッスンの流れ。残りの問題数は、遠さばかりが見えるので出さない。
   *
   * 復習で解いているあいだも同じ形にする（2026-12）。戻る先が復習ホームになり、
   * 段の前にセットの何項目目かが付く。
   */
  function renderLessonBar() {
    var review = isReviewing();
    var inLesson = currentView === 'lesson' || review;
    document.body.classList.toggle('view-lesson', inLesson);
    var lesson = inLesson && findLesson(currentId);
    if (!lesson) { return; }
    var chapter = chapterOf(currentId);
    document.getElementById('lessonBackLabel').textContent = review ? reviewBackLabel()
      : '第' + displayChapterNumber(chapter) + '章 ' + chapter.title;
    document.getElementById('lessonBack').title = review ? '復習メニューに戻る' : '章の一覧に戻る';

    var host = document.getElementById('lessonSteps');
    var focused = host.contains(document.activeElement);
    host.setAttribute('aria-label', review ? '復習の進み具合' : 'レッスンの流れ');
    host.innerHTML = (review ? '<span class="review-progress">' + reviewProgressText() + '</span>' : '')
      + lessonSteps(lesson).map(function (step) {
      var on = step.key === lessonStep;
      return '<button type="button" class="lesson-step' + (on ? ' active' : '') + '" data-step="' + esc(step.key) + '"'
        + (on ? ' aria-current="step"' : '') + '>' + esc(step.label) + (step.done ? CHECK_ICON : '') + '</button>';
    }).join('');
    [].forEach.call(host.querySelectorAll('.lesson-step'), function (button) {
      button.addEventListener('click', function () { showLessonStep(button.dataset.step); });
    });
    var active = host.querySelector('.active');
    if (active) {
      if (focused) { active.focus({ preventScroll: true }); }
      host.scrollLeft = Math.max(0, active.offsetLeft - host.offsetLeft - 24);
    }
  }

  /** ヘッダの「‹ 第6章」。学習ホームへ戻り、いまいた章を選んだ状態で見せる。復習中なら復習ホームへ。 */
  function leaveLesson() {
    if (isReviewing()) { endReviewSession(); return; }
    var chapter = currentId && chapterOf(currentId);
    var part = chapter && homePartOf(chapter);
    if (part) {
      activePartId = part.id;
      selectedChapterByPart[part.id] = chapter.id;
    }
    goHome();
  }

  var PREFLIGHT_READY_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

  function preflightStorageKey(lessonId) { return 'jq-preflight-ready-' + lessonId; }

  function preflightRecentlyReady(lessonId) {
    try {
      var checkedAt = Number(localStorage.getItem(preflightStorageKey(lessonId)) || 0);
      return checkedAt > 0 && Date.now() - checkedAt < PREFLIGHT_READY_MAX_AGE;
    } catch (e) { return false; }
  }

  function rememberPreflight(lessonId, ready) {
    try {
      if (ready) localStorage.setItem(preflightStorageKey(lessonId), String(Date.now()));
      else localStorage.removeItem(preflightStorageKey(lessonId));
    } catch (e) { /* 保存できなくても確認そのものは続けられる */ }
  }

  /**
   * 概念レッスンに提出課題が無いことを、その場で書いておく。
   *
   * 何も書かないと「問題が抜けている」と読める。工程名や成果物の対応のように、
   * 提出物にすると測る対象がずれてしまう論点を扱うためだが、その理由までは画面に出さない。
   */
  function renderConceptNote(lesson) {
    var host = document.getElementById('conceptNote');
    if (!host || lesson.type !== 'concept') { return; }
    host.innerHTML = '<div class="card card-concept">' +
      '<div class="concept-head"><div><span class="screen-eyebrow">概念レッスン</span>' +
      '<h2 class="card-h">このレッスンは用語と判断を扱います</h2></div>' +
      '<span class="concept-star">★はクイズ全問正解</span></div>' +
      '<p class="concept-lead">提出するコードはありません。</p>' +
      '</div>';
  }

  function renderPreflight(lesson) {
    var host = document.getElementById('preflight');
    if (!host || lesson.type !== 'preflight') { return; }
    var spec = lesson.preflight;
    host.innerHTML = '<div class="card card-preflight">' +
      '<div class="preflight-head"><div><span class="screen-eyebrow">事前確認</span>' +
      '<h2 class="card-h">ローカル環境を実測する</h2></div>' +
      '<span class="preflight-unscored">★対象外</span></div>' +
      '<p class="preflight-lead">確認するだけで、インストールや設定変更は行いません。</p>' +
      '<ul class="preflight-list">' + spec.checks.map(function (check) {
        return '<li class="preflight-check is-pending" data-check="' + esc(check.id) + '">' +
          '<span class="preflight-mark">○</span><div><strong>' + esc(check.label) + '</strong>' +
          '<span class="preflight-requirement">' + (check.required ? '必須' : '任意') +
          (check.minimumVersion ? ' · ' + esc(check.minimumVersion) + '以上' : '') + '</span>' +
          '<p>未確認</p></div></li>';
      }).join('') + '</ul>' +
      '<div class="preflight-actions"><button class="primary-btn" id="preflightRun">' +
      esc(spec.buttonLabel) + '</button><span id="preflightSummary" aria-live="polite"></span></div>' +
      '</div>';

    document.getElementById('preflightRun').addEventListener('click', function () {
      runPreflight(lesson);
    });
  }

  function runPreflight(lesson) {
    var button = document.getElementById('preflightRun');
    var summary = document.getElementById('preflightSummary');
    if (!button || button.disabled) { return; }
    button.disabled = true;
    button.textContent = '確認中…';
    summary.textContent = 'ツールとポートを確認しています';
    api('preflight', { lessonId: lesson.id }).then(function (res) {
      res.checks.forEach(function (check) {
        var row = document.querySelector('.preflight-check[data-check="' + check.id + '"]');
        if (!row) { return; }
        row.className = 'preflight-check ' + (check.pass ? 'is-pass' : (check.required ? 'is-fail' : 'is-optional'));
        row.querySelector('.preflight-mark').textContent = check.pass ? '✓' : (check.required ? '!' : '△');
        row.querySelector('p').innerHTML = '<strong>' + esc(check.summary) + '</strong>' +
          (check.detail ? '<span>' + esc(check.detail) + '</span>' : '') +
          (!check.pass ? '<span class="preflight-help">対処: ' + esc(check.help) + '</span>' : '');
      });
      rememberPreflight(lesson.id, res.ready);
      summary.className = res.ready ? 'is-ready' : 'is-not-ready';
      summary.textContent = res.ready
        ? '✓ 必須項目は準備できています'
        : '必須項目を直してから、もう一度確認してください';
    }).catch(function (error) {
      summary.className = 'is-not-ready';
      summary.textContent = error.message || String(error);
    }).then(function () {
      button.disabled = false;
      button.textContent = lesson.preflight.buttonLabel;
    });
  }

  /** レッスン全体の末尾に置く、次のページへの導線。 */
  // ------------------------------------------------------------------ 目次

  /*
   * 解説の右に出す目次。押すとその見出しへスクロールし、読んでいる段には印が付く。
   *
   * **出すのは解説の段だけ。**問題とクイズへの移動はヘッダの「レッスンの流れ」が受け持つので、
   * ここには並べない（同じ行き先が2か所にあると、どちらを使えばよいのか迷う）。
   * 窓が狭いときも出さない ―― 柱を足すと本文が縮む。
   *
   * 見出しは**描いたDOMから拾う**（解説のMarkdownを2回解析しない）。`h2` `h3` に id を振る。
   */
  var TOC_READING_WIDTH = 860;   // style.css の --read-w と合わせる
  // #content の余白ぶん（左 32px ＋ 柱との隙間 12px）に、少しの余裕を足した値。
  // 大きすぎると広い窓でも目次が出ず、小さすぎると読む列が縮む。
  var TOC_SPARE = 64;
  var tocLinks = [];          // { button, target } の並び。追従で使う
  var tocScrollRaf = null;

  /**
   * 目次を出せる広さがあるか。
   *
   * 「窓が何px以上か」ではなく **読む列（860px）を狭めずに置けるか** で決める。
   * サイドバーを開いていると使える幅がその分減るので、開閉でも判定が変わる。
   * 寸法は :root から読む（CSSと二重に持たない）。
   */
  function tocFits() {
    var root = getComputedStyle(document.documentElement);
    var tocWidth = parseFloat(root.getPropertyValue('--toc-w')) || 210;
    var sidebar = document.body.classList.contains('sidebar-hidden')
      ? 0
      : (parseFloat(root.getPropertyValue('--sidebar-w')) || 288);
    return window.innerWidth - sidebar >= TOC_READING_WIDTH + tocWidth + TOC_SPARE;
  }

  /** 目次を消す（レッスン以外の画面と、窓が狭いとき）。 */
  function hideToc() {
    var host = document.getElementById('toc');
    if (!host) { return; }
    host.hidden = true;
    host.innerHTML = '';
    tocLinks = [];
    document.body.classList.remove('toc-open');
  }

  /** いま描いてあるレッスンから目次を組み立てて出す。 */
  function renderToc(lesson) {
    var host = document.getElementById('toc');
    if (!host) { return; }
    if (lessonStep !== 'read' || !tocFits()) { hideToc(); return; }

    var entries = [];
    // 解説の見出し（h2 / h3）
    var explain = document.querySelector('.card-explain');
    if (explain) {
      var index = 0;
      // 階層はタグではなく class で見る ―― markdown.js は `##` を h3、`###` を h4 として
      // 描く（見た目の大きさをそろえるため）。`md-h2` / `md-h3` が本文での段の深さである。
      [].forEach.call(explain.querySelectorAll('.md-h2, .md-h3'), function (head) {
        // 折りたたみの補足の中は本筋ではない。閉じていると飛び先も無いので目次へ出さない
        if (head.closest('.md-more')) { return; }
        index += 1;
        if (!head.id) { head.id = 'sec-' + index; }
        entries.push({
          id: head.id,
          text: furigana.plainText(head).trim(),
          sub: head.classList.contains('md-h3')
        });
      });
    }
    // 実行できるサンプル
    var samples = document.getElementById('samples');
    if (samples && samples.children.length) {
      entries.push({ id: 'samples', text: 'サンプル' });
    }
    if (entries.length < 2) { hideToc(); return; }   // 1つだけの目次は案内にならない

    host.innerHTML = '<p class="toc-title">この解説</p><div class="toc-list">'
      + entries.map(function (entry) {
        return '<button class="toc-link'
          + (entry.sub ? ' toc-link-sub' : '')
          + '" type="button" data-target="' + esc(entry.id) + '">' + esc(entry.text)
          + '</button>';
      }).join('') + '</div>';
    host.hidden = false;
    document.body.classList.add('toc-open');

    tocLinks = [].map.call(host.querySelectorAll('.toc-link'), function (button) {
      var target = document.getElementById(button.dataset.target);
      button.addEventListener('click', function () { scrollToSection(target); });
      return { button: button, target: target };
    });
    updateTocCurrent();
  }

  /**
   * その段の先頭へスクロールする。スクロールしているのは #content なので、
   * 窓ではなくその中で動かす（offsetTop は #content 基準になる）。
   */
  function scrollToSection(target) {
    var main = document.getElementById('content');
    if (!target || !main) { return; }
    var top = target.getBoundingClientRect().top - main.getBoundingClientRect().top
      + main.scrollTop - 8;
    // 「動きを控える」設定のときは一気に飛ばす（CSSの @media と同じ扱い）
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    main.scrollTo({ top: Math.max(0, top), behavior: calm ? 'auto' : 'smooth' });
  }

  /** いちばん上に来ている段へ印を移す。 */
  function updateTocCurrent() {
    if (!tocLinks.length) { return; }
    var main = document.getElementById('content');
    if (!main) { return; }
    var line = main.getBoundingClientRect().top + 24;   // この線を越えた最後の段が「いま」
    var current = tocLinks[0];
    tocLinks.forEach(function (link) {
      if (link.target && link.target.getBoundingClientRect().top <= line) { current = link; }
    });
    tocLinks.forEach(function (link) {
      if (link === current) { link.button.setAttribute('aria-current', 'true'); }
      else { link.button.removeAttribute('aria-current'); }
    });
  }

  /** スクロールのたびに走るので、1フレームに1回へ間引く。 */
  function onContentScroll() {
    var hasTour = !!document.getElementById('onboardingTour');
    if (tocScrollRaf || (!tocLinks.length && !hasTour)) { return; }
    tocScrollRaf = requestAnimationFrame(function () {
      tocScrollRaf = null;
      if (tocLinks.length) { updateTocCurrent(); }
      if (document.getElementById('onboardingTour')) { repositionOnboardingTour(); }
    });
  }

  /** レッスンを終えたあとの行き先。次が無ければカフェ。 */
  function goAfterLesson(lessonId) {
    var next = nextLesson(lessonId);
    if (next) { selectLesson(next.id); } else { goCafe(); }
  }

  function renderLessonNext(lesson) {
    var host = document.getElementById('lessonNext');
    var next = nextLesson(lesson.id);
    if (!next) {
      host.innerHTML =
        '<div class="lesson-next-copy"><small>すべてのレッスンが終わりました</small>' +
        '<b>育てたカフェを見にいきましょう</b></div>' +
        '<button class="primary-btn lesson-next-btn" id="lessonNextBtn">カフェへ</button>';
      document.getElementById('lessonNextBtn').addEventListener('click', function () { goAfterLesson(lesson.id); });
      return;
    }

    host.innerHTML =
      '<div class="lesson-next-copy"><small>次のレッスン</small>' +
      '<b><span>' + esc(displayLessonId(next)) + '</span>' + esc(next.title) + '</b></div>' +
      '<button class="primary-btn lesson-next-btn" id="lessonNextBtn">次のレッスンへ</button>';
    document.getElementById('lessonNextBtn').addEventListener('click', function () { goAfterLesson(lesson.id); });
  }

  // ------------------------------------------------------- 練習問題1問ぶん

  /**
   * 練習問題1問（問題文 + エディタ + ヒント + 採点結果）のかたまりを作る。
   *
   * 1レッスンに複数問あるので、DOMのidは問題ごとに接尾辞を付けて衝突させない。
   * エディタも問題ごとに別インスタンスにする（textarea が別なので、書きかけの
   * コードも採点結果も混ざらない）。
   *
   * @param options {review:true} なら復習モード。保存済みの解答ではなくひな形から始め、
   *                苦手度のバッジを見出しに出す（保存を止めるのは {@link scheduleSave}）
   */
  /**
   * 問題ヘッダに出す状態チップ。
   *
   * 文言を2箇所（描くとき・採点で通ったとき）で組み立てていたので、ここへ寄せた。
   *
   * 復習モードでは出さない。あの画面はクリア済みの問題しか出さないので、全部に
   * 「クリア済み」と付けても何も区別しない（復習での状態は苦手度チップと上の帯が担う）。
   */
  function taskStatusHtml(cleared) {
    if (!cleared) { return ''; }
    return '<b class="task-clear-chip">クリア済み</b>';
  }

  /**
   * ボタンの文字。
   *
   * 「試しに実行」と「提出して採点」を分けてある（2026-08-19・利用者の指示）。
   * 分けていなかったあいだの狙い（考えながら書けるように、気軽に走らせる）は
   * <b>試しに実行が引き受ける</b> ―― こちらは記録に何も残らないので、提出より気軽に押せる。
   * 提出の側を塗ったボタンにしてあるのは、押すと記録が動くと分かるようにするため。
   */
  var TRY_BUTTON_LABEL = '試しに実行';
  var SUBMIT_BUTTON_LABEL = '提出する';

  /** 提出ボタンの文字。問題の型で変わる（組み立てと実行中の戻しで同じものを使う）。 */
  function submitButtonLabel(task) {
    if (task && task.type === 'runtime-lab') { return '実環境で実行'; }
    if (task && task.type === 'project') { return 'テストを実行'; }
    if (task && task.type === 'artifact') { return '構成を検証'; }
    return SUBMIT_BUTTON_LABEL;
  }

  /**
   * 「試しに実行」に渡す入力の初期値。見えているケースの入力をそのまま入れておく。
   *
   * <b>隠しケースからは取らない。</b>入力そのものが「どんな入力で試されるか」の
   * 手がかりになるため（→ [[case-fairness-hidden-literals]] と同じ理由）。
   */
  function tryStdinSeed(task) {
    var cases = (task && task.visibleCases) || [];
    for (var i = 0; i < cases.length; i++) {
      if (cases[i].stdin) { return cases[i].stdin; }
    }
    return '';
  }

  /**
   * 「試しに実行」で使う入力欄。<b>入力を使う問題だけ</b>に出す。
   *
   * 入力を読まない問題に空の欄を出すと、書かないと動かないように見える。
   * 書き換えた入力は保存しない（保存する口は自動保存と提出の2つに絞ってある）。
   * レッスンを開き直すとケースの入力に戻る。
   */
  function tryInputHtml(task) {
    var seed = tryStdinSeed(task);
    if (!seed) { return ''; }
    var rows = Math.min(5, Math.max(2, seed.split('\n').length));
    return '    <div class="try-input">' +
      '      <label class="try-input-label" for="tryStdin-' + task.id + '">' +
      '入力<small>「試しに実行」用です。提出には使いません</small></label>' +
      '      <textarea class="try-stdin" id="tryStdin-' + task.id + '" rows="' + rows + '"' +
      ' spellcheck="false" aria-label="試しに実行するときの入力">' + esc(seed) + '</textarea>' +
      '    </div>';
  }

  function buildTaskBlock(lesson, task, index, options) {
    var n = task.id;
    var review = !!(options && options.review);
    var weight = Number(task.reviewWeight || 0);
    var artifact = task.type === 'artifact';
    var project = task.type === 'project';
    var runtimeLab = task.type === 'runtime-lab';
    var sql = task.type === 'sql';
    var multiFile = project || runtimeLab;
    var workspace = runtimeLab ? task.runtimeLab : task.project;
    // コード欄の見出し。エディタのタブと同じで、書いているファイルの名前だけを出す
    var editTitle = multiFile ? esc(workspace.name)
      : '<code>' + (artifact ? esc(task.artifact.path) : (sql ? 'query.sql' : 'Main.java')) + '</code>';
    var submitLabel = submitButtonLabel(task);
    // 採点せずに走らせられるのは単一ファイルのJavaとSQLだけ。artifactは設定ファイルの検証、
    // project / runtime-lab は外の道具を動かすので、1回走らせる意味がない
    var tryable = !artifact && !multiFile;
    // SQLは入力を読まない。用意した表に対して流す
    var tryInput = tryable && !sql ? tryInputHtml(task) : '';
    // キーは省略せずに全部書く。「⇧ を足すと試しに実行」では、Shift だけ押せばよいように読める
    // （2026-12・利用者の指摘）。長くなるぶん、⌘ と Ctrl は使っているパソコンのほうだけを出す。
    // 1つずつ span で包むのは、幅が足りないときに組み合わせの途中で折り返させないため
    var mod = isMacKeys() ? '⌘' : 'Ctrl';
    var shortcut = (multiFile ? [mod + ' + Enter で実行']
      : artifact ? [mod + ' + Enter で検証']
      : (sql ? [] : ['Tab で補完']).concat(mod + ' + Enter で提出', mod + ' + Shift + Enter で試しに実行'))
      .map(function (text) { return '<span>' + text + '</span>'; }).join('　');

    // 復習モードでは緑にしない（→ taskStatusHtml）
    var cleared = !review && !!task.cleared;

    var block = document.createElement('section');
    block.className = 'task-block' + (cleared ? ' is-cleared' : '');
    block.id = 'task-' + n;
    block.innerHTML =
      '<div class="task-block-head">' +
      '  <h2 class="task-no">' + (review ? '問題' : taskName(index)) + '</h2>' +
      '  <span class="task-kind task-kind-' + esc(task.kind) + '">' + esc(task.label) + '</span>' +
      '  <span class="task-lesson">' + lessonPlaceHtml(lesson,
           review && lesson.tasks.length > 1 ? taskName(index) : '') + '</span>' +
      '  <span class="task-head-status" id="taskStatus-' + n + '">' +
           taskStatusHtml(cleared) +
      '  </span>' +
      (review
        ? '  <span class="review-weight" id="reviewWeight-' + n + '" data-level="'
          + reviewWeightLevel(weight) + '">' + esc(reviewWeightText(weight)) + '</span>'
        : '') +
         bookmarkButtonHtml(lesson.id, task) +
      (review ? '  <nav class="review-nav" id="reviewNav" aria-label="復習の進み方"></nav>' : '') +
      '</div>' +

      // 左＝読むもの（課題・ヒント・模範解答）、右＝書くもの（コード・結果）。
      // 狭い窓では1列になり、課題 → コード → 結果 → ヒント → 模範解答 の順に並ぶ
      // （並べ替えは style.css の order。ヒントがコードと結果の間に挟まると、書いたものと
      // 結果を見比べられなくなるため）。
      '<div class="task-block-body">' +
      '  <div class="task-read">' +
      '    <div class="card card-task">' +
      '      <h3 class="sr-only">課題</h3>' +
      '      <div class="task-body">' + renderMarkdown(task.task) + '</div>' +
             renderCasePreview(task) +
      '    </div>' +
      '    <div class="hints" id="hints-' + n + '"></div>' +
      '    <div class="hint-row">' + renderHintButton(task) + '</div>' +
      '    <div class="solution-area" id="solution-' + n + '"></div>' +
      '  </div>' +

      '  <div class="task-work">' +
      '    <div class="card card-code' + (tryInput ? ' has-try-input' : '') + '">' +
      '      <div class="code-head">' +
      '        <h3 class="code-file">' + editTitle + '</h3>' +
      '        <div class="code-head-actions">' +
      '          <button class="code-head-btn" type="button" data-role="restore">ひな形に戻す</button>' +
               taskFocusButtonHtml() +
      '        </div>' +
      '      </div>' +
             (project ? renderProjectHead(task.project) : '') +
             (runtimeLab ? renderRuntimeLabHead(task.runtimeLab) : '') +
      '      <div id="editorHost-' + n + '"></div>' +
             tryInput +
      '      <div class="actions">' +
      '        <span class="shortcut-note">' + shortcut + '</span>' +
               (tryable
                 ? '        <button class="outline-btn" type="button" id="tryBtn-' + n + '">'
                   + TRY_BUTTON_LABEL + '</button>'
                 : '') +
      '        <button class="primary-btn" type="button" id="submitBtn-' + n + '">' + submitLabel + '</button>' +
      '      </div>' +
      '    </div>' +
      '    <div class="result" id="result-' + n + '"></div>' +
      '  </div>' +
      '</div>';

    var editor;
    if (multiFile) {
      editor = new ProjectEditor(block.querySelector('#editorHost-' + n), workspace);
      if (!review && task.savedFiles) { editor.setFiles(task.savedFiles); }
      editor.onSubmit = function () { submit(n); };
      editor.onChange(function () { scheduleSave(n); });
    } else {
      editor = new window.JQEditor(block.querySelector('#editorHost-' + n), {
        language: artifact ? task.artifact.format : (sql ? 'sql' : 'java'),
        ariaLabel: artifact ? task.artifact.path + 'を編集する欄' : (sql ? 'SQLを書く欄' : 'コードを書く欄')
      });
      // 復習は解き直しなので、通した解答が最初から入っていては意味がない。ひな形から始める
      editor.setValue(!review && task.savedCode != null && task.savedCode !== ''
        ? task.savedCode
        : task.starterCode);
      editor.onSubmit = function () { submit(n); };
      if (tryable) { editor.onTryRun = function () { tryRun(n); }; }
      editor.input.addEventListener('input', function () { scheduleSave(n); });
    }
    editors[n] = editor;

    block.querySelector('#submitBtn-' + n).addEventListener('click', function () { submit(n); });
    if (tryable) {
      block.querySelector('#tryBtn-' + n).addEventListener('click', function () { tryRun(n); });
    }
    block.querySelector('[data-role="restore"]').addEventListener('click', function () {
      if (window.confirm((multiFile ? '編集した複数ファイル' : (artifact ? '編集した内容' : (sql ? '書いたSQL' : '書いたコード')))
          + 'を消して、最初のひな形に戻します。よろしいですか？')) {
        if (multiFile) { editor.restore(); } else { editor.setValue(task.starterCode); }
        editor.focus();
        scheduleSave(n);
      }
    });

    var hintBtn = block.querySelector('.hint-btn');
    if (hintBtn) { hintBtn.addEventListener('click', function () { revealNextHint(n); }); }
    bindBookmarkButtons(block);
    block.querySelector('.task-focus-btn').addEventListener('click', function () {
      if (taskFocus) { leaveTaskFocus(true); } else { enterTaskFocus(n); }
    });
    attachTaskReadSplit(block.querySelector('.task-block-body'));

    paintBusy(block);   // 別の問題を採点しているあいだに開いたら、ボタンは止めたまま出す

    // 開示済みヒントの描画は、このかたまりを document に挿してから
    // （renderRevealedHints は id で引くので、繋ぐ前だと見つからない）
    return block;
  }

  /** 通常表示での問題文とコードの横幅比率（%）。ドラッグや矢印キーで調整して覚えておく。 */
  var TASK_READ_SPLIT = { key: 'jq-task-read', css: '--task-read', initial: 38.5, min: 22, max: 64 };

  function attachTaskReadSplit(body) {
    var read = body && body.querySelector('.task-read');
    if (!read) { return; }
    var split = TASK_READ_SPLIT;
    var bar = document.createElement('div');
    bar.className = 'task-split-read';
    bar.tabIndex = 0;
    bar.setAttribute('role', 'separator');
    bar.setAttribute('aria-orientation', 'vertical');
    bar.setAttribute('aria-label', '問題文とコードの幅を調整');
    bar.setAttribute('aria-valuemin', split.min);
    bar.setAttribute('aria-valuemax', split.max);
    bar.title = 'ドラッグで幅を調整（ダブルクリックで元に戻す）';
    body.insertBefore(bar, read.nextSibling);

    var size;
    function clampPct(next, widthPx) {
      var minPct = split.min;
      var maxPct = split.max;
      if (widthPx > 0) {
        minPct = Math.max(minPct, (240 + 8) / widthPx * 100);
        maxPct = Math.min(maxPct, (widthPx - 340 - 8) / widthPx * 100);
        if (maxPct < minPct) { maxPct = minPct; }
      }
      return Math.min(maxPct, Math.max(minPct, next));
    }
    function apply(next, widthPx) {
      size = clampPct(next, widthPx);
      body.style.setProperty(split.css, size.toFixed(1) + '%');
      bar.setAttribute('aria-valuenow', Math.round(size));
    }
    function save() {
      try { localStorage.setItem(split.key, size.toFixed(1)); } catch (e) { /* 使えなくても困らない */ }
      [].forEach.call(document.querySelectorAll('.task-block-body'), function (other) {
        if (other !== body) { other.style.setProperty(split.css, size.toFixed(1) + '%'); }
      });
    }
    apply(focusSplitSize(split));

    bar.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      bar.focus();
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('is-dragging');
      document.body.classList.add('is-col-resizing');
    });
    bar.addEventListener('pointermove', function (e) {
      if (!bar.hasPointerCapture(e.pointerId)) { return; }
      var rect = body.getBoundingClientRect();
      if (rect.width <= 0) { return; }
      apply((e.clientX - rect.left) / rect.width * 100, rect.width);
    });
    bar.addEventListener('lostpointercapture', function () {
      bar.classList.remove('is-dragging');
      document.body.classList.remove('is-col-resizing');
      save();
    });
    bar.addEventListener('dblclick', function () {
      apply(split.initial, body.getBoundingClientRect().width);
      save();
    });
    bar.addEventListener('keydown', function (e) {
      var step = e.key === 'ArrowRight' ? 2 : (e.key === 'ArrowLeft' ? -2 : 0);
      if (!step) { return; }
      e.preventDefault();
      apply(size + step, body.getBoundingClientRect().width);
      save();
    });
  }

  // --------------------------------------------------------- 全画面で解く
  //
  // ふだんの表示でも課題とコードは左右に並ぶが、ヘッダとページのスクロールが残る。
  // 全画面では1問だけを窓いっぱいに広げ、**左に読むもの、右に書くもの**を置いたまま
  // 列ごとに別々にスクロールする。境目と結果の高さはつまみで変えられる。
  //
  // **コード欄は動かさない。**要素を付け替えるとカーソルと取り消し履歴が失われるため、
  // 左右の列（.task-read / .task-work）は通常の表示と同じものをそのまま使い、
  // 足すのはつまみと帯の文字だけにしてある。

  var taskFocus = null;        // 全画面にしている問題 { taskId, block, scroll, inert }
  var reviewInFocus = false;   // 復習で、次の問題も全画面で開くか（自分で畳むと切れる）

  /** 左右（狭い窓では上下）と、結果の段の大きさ。単位は%。つまみで変えて覚えておく。 */
  var FOCUS_SPLITS = {
    read:   { key: 'jq-focus-read',   css: '--focus-read',   initial: 40, min: 22, max: 68 },
    result: { key: 'jq-focus-result', css: '--focus-result', initial: 34, min: 8, max: 70 }
  };

  /**
   * 広げるボタンと戻すボタンは同じ1つで、コード欄の見出しの右端から動かない
   * （押した所をもう一度押せば戻る）。文字と印だけを {@link setTaskFocusButton} が替える。
   */
  function taskFocusButtonHtml() {
    return '<button type="button" class="ghost-btn task-focus-btn" title="' + FOCUS_BUTTON.off.title + '">'
      + '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">'
      + '<path d="' + FOCUS_BUTTON.off.icon + '" fill="none" stroke="currentColor"'
      + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      + '<span>' + FOCUS_BUTTON.off.label + '</span></button>';
  }

  var FOCUS_BUTTON = {
    off: { label: '全画面', title: 'この問題だけを画面いっぱいに広げます',
      icon: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4' },
    on: { label: '元の表示に戻す', title: '元の表示に戻す（コードを書く欄の外なら Esc でも戻ります）',
      icon: 'M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4' }
  };

  function setTaskFocusButton(button, on) {
    var look = on ? FOCUS_BUTTON.on : FOCUS_BUTTON.off;
    button.querySelector('span').textContent = look.label;
    button.querySelector('path').setAttribute('d', look.icon);
    button.title = look.title;
  }

  function focusSplitSize(split) {
    var saved = NaN;
    try { saved = parseFloat(localStorage.getItem(split.key)); } catch (e) { /* 既定で足りる */ }
    return isFinite(saved) ? Math.min(split.max, Math.max(split.min, saved)) : split.initial;
  }

  /**
   * 大きさを変えるつまみ。マウスでも矢印キーでも動かせ、ダブルクリックで既定へ戻る。
   *
   * @param measure 指している位置から、その段が占める割合（%）を返す
   */
  function buildFocusSplit(name, label, body, measure) {
    var split = FOCUS_SPLITS[name];
    var bar = document.createElement('div');
    bar.className = 'task-focus-split task-focus-split-' + name;
    bar.tabIndex = 0;
    bar.setAttribute('role', 'separator');
    bar.setAttribute('aria-label', label);
    bar.setAttribute('aria-valuemin', split.min);
    bar.setAttribute('aria-valuemax', split.max);
    bar.title = 'ドラッグで大きさを変える（ダブルクリックで元に戻す）';

    var size;
    function apply(next) {
      size = Math.min(split.max, Math.max(split.min, next));
      body.style.setProperty(split.css, size + '%');
      bar.setAttribute('aria-valuenow', Math.round(size));
    }
    function save() {
      try { localStorage.setItem(split.key, size.toFixed(1)); } catch (e) { /* 使えなくても困らない */ }
    }
    apply(focusSplitSize(split));

    bar.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      bar.focus();
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('is-dragging');
    });
    bar.addEventListener('pointermove', function (e) {
      if (bar.hasPointerCapture(e.pointerId)) { apply(measure(e, body.getBoundingClientRect())); }
    });
    bar.addEventListener('lostpointercapture', function () {
      bar.classList.remove('is-dragging');
      save();
    });
    bar.addEventListener('dblclick', function () { apply(split.initial); save(); });
    bar.addEventListener('keydown', function (e) {
      // 結果の段は下端が固定なので、上へ動かすと大きくなる
      var grow = name === 'result' ? ['ArrowUp'] : ['ArrowRight', 'ArrowDown'];
      var shrink = name === 'result' ? ['ArrowDown'] : ['ArrowLeft', 'ArrowUp'];
      var step = grow.indexOf(e.key) >= 0 ? 2 : (shrink.indexOf(e.key) >= 0 ? -2 : 0);
      if (!step) { return; }
      e.preventDefault();
      apply(size + step);
      save();
    });
    return bar;
  }

  /**
   * 帯に出す移動。レッスンでは前後の問題へ全画面のまま移れる。
   *
   * 最後の問題では、全画面を畳んで続き（確認クイズか次のレッスン）へ移る ――
   * ここに何も無いと、解き終えたあとの行き先が画面から消える。
   * 復習には出さない。あちらは同じ行に、セットの前後へ移るボタンを初めから持っている。
   */
  function buildFocusNav(lesson, taskId) {
    var nav = document.createElement('span');
    nav.className = 'task-focus-nav';
    var at = lesson.tasks.findIndex(function (task) { return task.id === taskId; });
    function add(className, label, action) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'ghost-btn ' + className;
      button.textContent = label;
      button.addEventListener('click', action);
      nav.appendChild(button);
    }
    var before = lesson.tasks[at - 1];
    var after = lesson.tasks[at + 1];
    if (before) {
      add('task-focus-prev', '← ' + taskName(at - 1), function () { moveTaskFocus(before.id); });
    }
    if (after) {
      add('task-focus-next', taskName(at + 1) + ' →', function () { moveTaskFocus(after.id); });
    } else {
      var quiz = (lesson.quizzes || []).length > 0;
      add('task-focus-next', quiz ? 'クイズへ →' : nextLesson(lesson.id) ? '次のレッスンへ →' : 'カフェへ →', function () {
        leaveTaskFocus();
        if (quiz) { showLessonStep('quiz'); } else { goAfterLesson(lesson.id); }
      });
    }
    return nav;
  }

  /** 1問を画面いっぱいに広げる。 */
  function enterTaskFocus(taskId) {
    var block = document.getElementById('task-' + taskId);
    var lesson = findLesson(currentId);
    if (taskFocus || !block || !lesson) { return; }
    var main = document.getElementById('content');
    var body = block.querySelector('.task-block-body');
    var head = block.querySelector('.task-block-head');
    var review = isReviewing();
    // 狭い窓では #content ではなくページ全体がスクロールするので、両方控える
    var scroll = { main: main.scrollTop, page: window.pageYOffset };

    var read = body.querySelector('.task-read');
    read.classList.add('task-focus-read');
    read.tabIndex = 0;   // キーボードだけでもスクロールできるように
    read.setAttribute('role', 'region');
    read.setAttribute('aria-label', '課題とヒント');

    var stacked = window.matchMedia('(max-width: 900px)');   // style.css と同じ境目
    body.insertBefore(buildFocusSplit('read', '課題とコードの境目', body, function (e, box) {
      return stacked.matches
        ? (e.clientY - box.top) / box.height * 100
        : (e.clientX - box.left) / box.width * 100;
    }), read.nextSibling);
    body.querySelector('.task-work').appendChild(
      buildFocusSplit('result', 'コードと結果の境目', body, function (e, box) {
        return (box.bottom - e.clientY) / box.height * 100;
      }));

    if (!review) {
      head.insertBefore(buildFocusNav(lesson, taskId), head.querySelector('.bookmark-btn'));
    }
    var toggle = block.querySelector('.task-focus-btn');
    setTaskFocusButton(toggle, true);

    // 後ろに隠れたものへ Tab で入れないようにする。パネルから #content まで遡り、
    // 途中の兄弟を止める（パネル自身の祖先を止めると、パネルごと動かなくなる）。
    var inert = [document.querySelector('.topbar'), document.getElementById('sidebar'),
      document.getElementById('toc')];
    for (var node = block; node !== main; node = node.parentNode) {
      [].forEach.call(node.parentNode.children, function (sibling) {
        if (sibling !== node) { inert.push(sibling); }
      });
    }
    inert.forEach(function (el) { el.inert = true; });

    block.classList.add('task-focus');
    document.body.classList.add('task-focus-open');
    taskFocus = { taskId: taskId, block: block, scroll: scroll, inert: inert };
    if (review) { reviewInFocus = true; }
    // コード欄へは入れない。まず課題を読む人の Esc が効かなくなるため
    toggle.focus({ preventScroll: true });
  }

  /**
   * 元の表示へ戻す。広げる前に見ていた位置から続けられる。
   *
   * @param byUser 自分で畳んだなら true（復習で、次の問題からも通常の表示にする）
   */
  function leaveTaskFocus(byUser) {
    if (!taskFocus) { return; }
    var was = taskFocus;
    var block = was.block;
    taskFocus = null;
    if (byUser) { reviewInFocus = false; }

    var read = block.querySelector('.task-read');
    read.classList.remove('task-focus-read');
    ['tabindex', 'role', 'aria-label'].forEach(function (name) { read.removeAttribute(name); });
    [].forEach.call(block.querySelectorAll('.task-focus-split, .task-focus-nav'),
      function (el) { el.remove(); });
    setTaskFocusButton(block.querySelector('.task-focus-btn'), false);

    was.inert.forEach(function (el) { el.inert = false; });
    block.classList.remove('task-focus');
    document.body.classList.remove('task-focus-open');
    document.getElementById('content').scrollTop = was.scroll.main;
    window.scrollTo(0, was.scroll.page);
    updateTocCurrent();
  }

  /** 全画面のまま、同じレッスンの別の問題へ移る。畳んだときはその問題の段に居る。 */
  function moveTaskFocus(taskId) {
    leaveTaskFocus();
    showLessonStep('task-' + taskId);
    enterTaskFocus(taskId);
  }

  /** 左の列に新しく出たもの（ヒント・模範解答）を見える位置まで送る。通常の表示では何もしない。 */
  function showInTaskFocus(el) {
    var read = el && taskFocus && el.closest('.task-focus-read');
    if (!read) { return; }
    read.scrollTop += el.getBoundingClientRect().top - read.getBoundingClientRect().top - 16;
  }

  // Esc で戻る。**文字を打っている最中は効かせない** ―― 補完の窓を閉じるつもりの Esc や
  // 日本語変換の取り消しで、書いている画面の形が変わってしまうため。
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented || !taskFocus || isTextEntry(e.target)) { return; }
    if (!document.getElementById('overlay').hidden) { return; }
    e.preventDefault();
    leaveTaskFocus(true);
  });

  function renderProjectHead(project) {
    return '<div class="project-head">' +
            '<code>' + esc(project.command) + '</code>' +
      '<span>' + project.editableFileCount + '編集 / ' + project.fileCount + '表示</span>' +
      '</div>';
  }

  function renderRuntimeLabHead(lab) {
    var capabilities = (lab.capabilities || []).map(function (name) {
      return '<span class="runtime-capability">' + esc(name) + '</span>';
    }).join('');
    return '<div class="runtime-lab-head">' +
      '<div>' + capabilities + '</div>' +
      '<code>' + esc(lab.command) + '</code>' +
      '<span>' + lab.editableFileCount + '編集 / ' + lab.fileCount + '表示</span>' +
      '</div>';
  }

  var ProjectEditor = window.JQProjectEditor;

  // ------------------------------------------------------- 確認クイズ（4択）

  var CHOICE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

  /**
   * レッスンの最後に置く選択式クイズ。
   *
   * 正解の番号はサーバから送られてこないので、答え合わせは必ず /api/quiz に投げる。
   * 一度答えた問題は state に残っているので、開き直しても結果が見える。
   */
  function renderQuiz(lesson) {
    var host = document.getElementById('quiz');
    if (!host) { return; }
    var quizzes = lesson.quizzes || [];
    if (!quizzes.length) {
      host.innerHTML = '';
      return;
    }

    var results = lesson.quizResults || [];
    var correct = 0;
    var answered = 0;
    results.forEach(function (r) {
      if (r) { answered++; if (r.correct) { correct++; } }
    });

    // チップの条件は答える前に見えていないと意味がないので、注記へ入れる
    // （答え直しの正解にも払うと、表示された正解を押すだけでコインが増えてしまう）
    var note = (lesson.type === 'concept'
      ? '全問正解するとこのレッスンがクリアになります。'
      : '')
      + '1度目の回答で正解すると、カフェにチップが入ります。';

    host.innerHTML =
      '<div class="card card-quiz">' +
      '  <div class="quiz-head">' +
      '    <h2 class="card-h">確認クイズ</h2>' +
      '    <span class="quiz-score">' + correct + ' / ' + quizzes.length + ' 正解' +
             (answered < quizzes.length ? '（未回答 ' + (quizzes.length - answered) + '）' : '') +
      '    </span>' +
      '  </div>' +
      '  <p class="quiz-note">' + note + '</p>' +
      quizzes.map(function (q, i) {
        return quizItemHtml(lesson, q, i, results[i]);
      }).join('') +
      '</div>';

    var buttons = host.getElementsByClassName('quiz-choice');
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.addEventListener('click', function () {
        answerQuiz(Number(btn.dataset.index), Number(btn.dataset.choice));
      });
    });
    bindBookmarkButtons(host);
  }

  function quizItemHtml(lesson, quiz, index, result) {
    var choices = quiz.choices.map(function (text, i) {
      return quizChoiceHtml(text, i, result, 'data-index="' + index + '"');
    }).join('');

    // id はクイズの行を画面内で一意に参照するために付ける
    return '<div class="quiz-item" id="' + quizItemId(index) + '">' +
      '  <div class="quiz-item-head">' +
      '    <div class="quiz-q"><span class="quiz-no">Q' + (index + 1) + '</span>' + renderMarkdown(quiz.question) + '</div>' +
           quizBookmarkButtonHtml(lesson, index) +
      '  </div>' +
      '  <div class="quiz-choices">' + choices + '</div>' +
         quizFeedbackHtml(result) +
      '</div>';
  }

  /** 正誤の印（丸に ✓ / ✕）。色だけに頼らず、形でも当たり外れが分かるようにする。 */
  function quizIconHtml(ok, label) {
    return '<svg class="quiz-icon" viewBox="0 0 24 24" fill="none" stroke-width="2.6"' +
      ' stroke-linecap="round" stroke-linejoin="round" ' +
      (label ? 'role="img" aria-label="' + label + '"' : 'aria-hidden="true"') + '>' +
      '<circle cx="12" cy="12" r="12"/>' +
      '<path d="' + (ok ? 'M6.8 12.4l3.6 3.6 6.8-7.6' : 'M8 8l8 8M16 8l-8 8') + '"/></svg>';
  }

  /**
   * 選択肢1つ。レッスンの確認クイズと復習で共通。
   *
   * 答えたあとは、選んだ選択肢と正解の選択肢の右端に印を出し、残りは控えめにする。
   * 間違えた回だけ、正解の側に「正解」の札を添える（印のある行が2つ並ぶため）。
   */
  function quizChoiceHtml(text, i, result, attrs) {
    var cls = 'quiz-choice';
    var mark = '';
    if (result) {
      if (i === result.choice) {
        cls += result.correct ? ' is-picked-ok' : ' is-picked-ng';
        mark = quizIconHtml(result.correct, result.correct ? '正解' : '不正解');
      } else if (!result.correct && i === result.answer) {
        cls += ' is-answer';
        mark = '<span class="quiz-answer-tag">正解</span>' + quizIconHtml(true);
      } else {
        cls += ' is-rest';
      }
    }
    return '<button class="' + cls + '" data-choice="' + i + '" ' + attrs + '>' +
      '<span class="quiz-mark">' + CHOICE_LABELS[i] + '</span>' +
      '<span class="quiz-choice-text">' + renderMarkdown(text) + '</span>' + mark +
      '</button>';
  }

  function quizFeedbackHtml(result) {
    if (!result) { return ''; }
    var head = '<div class="quiz-verdict">' + quizIconHtml(result.correct) +
      (result.correct
        ? '<span>正解！</span>'
        : '<span>不正解</span><span class="quiz-verdict-answer">正解は '
            + CHOICE_LABELS[result.answer] + '</span>') +
      '</div>';
    return '<div class="quiz-feedback ' + (result.correct ? 'is-ok' : 'is-ng') + '">' + head +
      (result.explanation ? '<div class="quiz-explain">' + renderMarkdown(result.explanation) + '</div>' : '') +
      '</div>';
  }

  function answerQuiz(index, choice) {
    var lessonId = currentId;
    var cafeBefore = cafeLevelSnapshot();
    api('quiz', { lessonId: lessonId, index: index, choice: choice })
      .then(function (res) {
        var unlocked = applyDelta(res.delta);
        renderHeader();
        var lesson = findLesson(lessonId);
        if (lesson && lessonId === currentId) {
          renderQuiz(lesson);
          // 描き直しでクイズのふりがなが消えるので、付け直す（ほかの段に付いた語は動かない）
          furigana.apply(document.getElementById('content'), lessonId);
          renderLessonBar();
        }
        // 概念レッスンは、この回で全問そろうと★が付く。採点結果の1枚が無いので、
        // 報酬・章クリア・次への導線は右上の通知1枚にまとめて出す。
        if (res.newStar) {
          notifyConceptReward(res, lesson, cafeBefore, unlocked);
          celebrate(res, lessonId);
          if (lessonId === currentId) { markLessonCleared(lesson); }
          return;
        }
        if (res.cafeAward && res.cafeAward.cash > 0) {
          showCafeRewardNotification(res.cafeAward, {
            kicker: '確認クイズ正解',
            title: 'チップを獲得しました',
            label: lesson ? lesson.title : '',
            balance: cafeState().cash,
            unlockedItems: unlocked
          });
        } else if (unlocked.length) {
          showUnlockedItemsNotification(unlocked);
        }
        // クイズを答え切って「クリア済み」がそろった瞬間に知らせる。報酬は問題側で払い終えて
        // いるので、金額は出さない（コインの通知と二重にならないよう短い知らせにする）。
        if (res.chapterCleared) {
          celebrate(res, lessonId);
          showChapterClearNotification({
            number: res.chapterNumber, title: res.chapterTitle,
            partTitle: partJustDone(res, lessonId), next: routeJustDone(res, lessonId) ? null : res.next
          });
        } else if (res.lessonCleared) {
          if (lesson && lessonId === currentId) { markLessonCleared(lesson); }
          toast('★ ' + (lesson ? lesson.title : '') + ' をクリアしました（確認クイズまで完了）。');
        }
      })
      .catch(toastError);
  }

  /** 概念レッスンの★と報酬を、右上の通知で知らせる。 */
  function notifyConceptReward(res, lesson, cafeBefore, unlockedItems) {
    if (!res.cafeAward || !(res.cafeAward.cash > 0 || res.cafeAward.cups > 0)) {
      if (unlockedItems && unlockedItems.length) { showUnlockedItemsNotification(unlockedItems); }
      return;
    }
    var cafeAfter = cafeLevelSnapshot();
    showCafeRewardNotification(res.cafeAward, {
      kicker: 'クイズ全問正解',
      title: '★ を獲得しました',
      label: lesson ? lesson.title : '',
      balance: cafeState().cash,
      newStar: true,
      chapterCleared: res.chapterCleared,
      chapterNumber: res.chapterNumber,
      chapterTitle: res.chapterTitle,
      chapterBonusCash: res.chapterBonusCash,
      brandBefore: cafeBefore && cafeBefore.brandBasisPoints,
      brandAfter: cafeAfter.brandBasisPoints,
      partTitle: lesson ? partJustDone(res, lesson.id) : '',
      next: lesson && routeJustDone(res, lesson.id) ? null : res.next,
      unlockedItems: unlockedItems || [],
      levelUp: cafeBefore && cafeAfter.level > cafeBefore.level
        ? { before: cafeBefore, after: cafeAfter }
        : null
    });
  }

  /**
   * 開いているレッスンの見出しへ★のバッジを足す。
   *
   * レッスンごと描き直すと画面の先頭へ戻ってしまい、いま答えたクイズの解説が視界から消える。
   * 変わったのはバッジだけなので、そこだけ足す。
   */
  function markLessonCleared(lesson) {
    var head = document.querySelector('.lesson-h1');
    if (!head || !lesson || !lesson.cleared || head.querySelector('.badge-clear')) { return; }
    var badge = document.createElement('span');
    badge.className = 'badge badge-clear';
    badge.textContent = 'クリア済み';
    head.appendChild(badge);
    renderSidebar();
  }

  /** 行末の空白と前後の空行を落とした文字列。見た目が同じ出力かを比べるのに使う。 */
  function trimLines(text) {
    return String(text || '').replace(/[ \t\r]+$/gm, '').replace(/^\n+|\n+$/g, '');
  }

  /** 問題文の下に置く「どんな入出力が試されるか」の表。 */
  function renderCasePreview(task) {
    if (task.type === 'runtime-lab') {
      var lab = task.runtimeLab;
      var runtimeChecks = (lab.checks || []).map(function (check) {
        return '<li>' + esc(check.label) + '</li>';
      }).join('');
      var requirements = (lab.requiredTools || []).map(function (tool) {
        return tool === 'docker-or-podman'
          ? '<code>Docker</code> または <code>Podman</code>'
          : '<code>' + esc(tool) + '</code>';
      }).join('、');
      if ((lab.requiredImages || []).length) {
        requirements += '、コンテナイメージ ' + lab.requiredImages.map(function (image) {
          return '<code>' + esc(image) + '</code>';
        }).join('、');
      }
      // ツールやビルドを動かすだけのlabはポートを使わない。使わない条件を書くと嘘になる。
      var portless = ['jdk-tool', 'build'];
      var needsPort = (lab.capabilities || []).some(function (name) {
        return portless.indexOf(name) < 0;
      });
      var runNote = needsPort
        ? '提出すると、このパソコンの中だけで使う空きポートを選び、<code>' + esc(lab.command) +
          '</code>で起動・観測・停止まで実行します。'
        : '提出すると一時コピーの中で<code>' + esc(lab.command) +
          '</code>を実行し、生成物とツールの出力を検査します。';
      return '<div class="cases runtime-verification">' +
        '<div class="cases-title">実環境で検証すること（全' + lab.checkCount + '件）</div>' +
        '<ul>' + runtimeChecks + '</ul>' +
        '<p class="case-hidden-note">必要環境: ' + requirements + '。' + runNote +
        '元のファイルは変更しません。</p></div>';
    }
    if (task.type === 'project') {
      return '<div class="cases project-verification">' +
        '<div class="cases-title">完了条件</div>' +
        '<ul><li>' + esc(task.project.verification) + '</li></ul>' +
        '<p class="case-hidden-note">提出すると、一時コピーしたプロジェクトで <code>' +
        esc(task.project.command) + '</code> を実行します。元のファイルは変更しません。</p></div>';
    }
    if (task.type === 'artifact') {
      var requirements = (task.artifact.requirements || []).map(function (message) {
        return '<li>' + mdInline(message) + '</li>';
      }).join('');
      return '<div class="cases artifact-requirements">' +
        '<div class="cases-title">検証すること（全' + task.artifact.checkCount + '件）</div>' +
        '<ul>' + requirements + '</ul></div>';
    }
    if (!task.visibleCases.length && !task.hiddenCaseCount) { return ''; }

    var usesStdin = task.visibleCases.some(function (c) { return c.stdin !== ''; });
    var rows = task.visibleCases.map(function (c) {
      return '<tr>' +
        // 末尾の改行はそのまま `<pre>` へ入れると空行が1本増え、行の高さが不揃いに見える
        (usesStdin ? '<td class="io"><pre>' + esc(String(c.stdin).replace(/\n$/, '')) + '</pre></td>' : '') +
        '<td class="io"><pre>' + esc(c.expected) + '</pre></td>' +
        '</tr>';
    }).join('');

    var hiddenNote = task.hiddenCaseCount
      ? '<p class="case-hidden-note">このほかに <b>' + task.hiddenCaseCount
        + '件</b> の隠しテストがあります。</p>'
      : '';

    // 問題文にもう同じ出力が書いてあるなら、表をくり返さない。ただしスペースを含む出力は、
    // コードの枠（```）で書いてあるときだけ「書いてある」とみなす ―― 文の中の `Java 21.0 ready=true` は
    // 行の折り返しがスペースに当たると、そこにスペースがあることが見えない（2026-12・利用者の指摘）
    var same = !usesStdin && task.type !== 'sql' && task.visibleCases.length === 1
      ? trimLines(task.visibleCases[0].expected) : '';
    var written = /\s/.test(same) ? (task.task.match(/```[\s\S]*?```/g) || []).join('\n') : task.task;
    if (same && trimLines(written).indexOf(same) >= 0) {
      return '<div class="cases cases-same"><p class="case-hidden-note">上の例と同じ出力になれば合格です。</p>' + hiddenNote + '</div>';
    }

    return '<div class="cases">' +
      '<div class="cases-title">試されること（全' + task.totalCaseCount + '件）</div>' +
      '<table class="case-table">' +
      '<thead><tr>' + (usesStdin ? '<th>' + caseInputLabel(task) + '</th>' : '') + '<th>期待する出力</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' +
      hiddenNote +
      '</div>';
  }

  /** ケースの左の列の見出し。SQLの問題では、確かめるために流すSQLが入っている。 */
  function caseInputLabel(task) {
    return task && task.type === 'sql' ? '確かめるSQL' : '入力';
  }

  function renderHintButton(task) {
    if (!task.hintCount) { return ''; }
    var left = task.hintCount - task.hintsRevealed;
    return '<button class="outline-btn hint-btn" type="button"' + (left > 0 ? '' : ' disabled') + '>'
      + hintButtonLabel(left, task.hintCount) + '</button>';
  }

  function hintButtonLabel(left, total) {
    if (left <= 0) { return 'ヒントはすべて表示済み'; }
    return (left === total ? 'ヒントを見る' : '次のヒントを見る') + '（残り' + left + '）';
  }

  function renderSamples(lesson) {
    var host = document.getElementById('samples');
    if (!lesson.samples.length) { return; }

    lesson.samples.forEach(function (sample, index) {
      var box = document.createElement('div');
      box.className = 'card card-sample';
      var isSql = sample.language === 'sql';
      var hasStdin = !isSql && sample.stdin != null && String(sample.stdin) !== '';
      box.innerHTML =
        '<div class="sample-head">' +
        '  <span class="sample-caption">' + esc(sample.caption) + '</span>' +
        '  <div class="sample-actions">' +
        '    <button class="ghost-btn small sample-reset-btn" type="button" hidden>元に戻す</button>' +
        '    <button class="run-btn small sample-run-btn" type="button" data-i="' + index + '">実行する</button>' +
        '  </div>' +
        '</div>' +
        '<div class="sample-editor-host"></div>' +
        (hasStdin
          ? '<label class="sample-stdin-row"><span>入力（stdin）</span><textarea class="sample-stdin-input" rows="2" spellcheck="false"></textarea></label>'
          : '') +
        '<p class="sample-edit-hint">コードはそのまま書き換えて試せます（Ctrl+Enter / ⌘+Enter でも実行）。</p>' +
        '<div class="sample-out" hidden></div>';

      var editorHost = box.querySelector('.sample-editor-host');
      var stdinInput = box.querySelector('.sample-stdin-input');
      var resetBtn = box.querySelector('.sample-reset-btn');
      var runBtn = box.querySelector('.sample-run-btn');
      var out = box.querySelector('.sample-out');

      var editor = new window.JQEditor(editorHost, {
        language: isSql ? 'sql' : 'java',
        ariaLabel: sample.caption ? sample.caption + 'のサンプルコード' : 'サンプルコードの編集'
      });
      editor.setValue(sample.code);
      var initialCode = editor.getValue();

      var initialStdin = '';
      if (stdinInput) {
        stdinInput.value = sample.stdin || '';
        stdinInput.rows = Math.min(6, Math.max(2, String(sample.stdin).split('\n').length));
        initialStdin = stdinInput.value;
      }

      function syncReset() {
        var dirty = editor.getValue() !== initialCode
          || (stdinInput && stdinInput.value !== initialStdin);
        resetBtn.hidden = !dirty;
      }

      function runSample() {
        if (runBtn.disabled) { return; }
        var codeToRun = editor.getValue();
        var stdinToRun = stdinInput ? stdinInput.value : (sample.stdin || '');
        runBtn.disabled = true;
        runBtn.textContent = '実行中…';
        out.hidden = false;
        out.className = 'sample-out';
        out.textContent = '';
        // libLessonId は「同梱ライブラリの引き当て」専用。lessonId を送ると
        // サンプルのコードが1問目の書きかけとして保存されてしまう
        api('run', isSql
          ? { code: codeToRun, language: 'sql', libLessonId: currentId, sampleIndex: index }
          : { code: codeToRun, stdin: stdinToRun, libLessonId: currentId })
          .then(function (res) {
            out.innerHTML = renderRunOutput(res);
          })
          .catch(function (e) {
            out.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
          })
          .then(function () {
            runBtn.disabled = false;
            runBtn.textContent = '実行する';
          });
      }

      editor.onSubmit = runSample;
      editor.input.addEventListener('input', syncReset);
      editor.input.addEventListener('compositionend', syncReset);
      if (stdinInput) {
        stdinInput.addEventListener('input', syncReset);
        stdinInput.addEventListener('keydown', function (e) {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            runSample();
          }
        });
      }
      resetBtn.addEventListener('click', function () {
        editor.setValue(sample.code);
        if (stdinInput) { stdinInput.value = sample.stdin || ''; }
        syncReset();
        editor.focus();
      });
      runBtn.addEventListener('click', runSample);
      host.appendChild(box);
    });
  }

  // -------------------------------------------------------------- 実行結果

  /** 採点なし実行の結果（コンパイルエラー / 出力 / 例外）をHTMLにする。 */
  function renderRunOutput(res) {
    if (!res.compiled) {
      return '<div class="out-label out-label-err">コンパイルできませんでした</div>'
        + renderDiagnostics(res.diagnostics);
    }
    var run = res.run;
    var html = '';
    if (run.timedOut) {
      html += '<div class="out-label out-label-err">5秒を超えたので止めました</div>';
    }
    html += '<div class="out-label">出力</div>'
      + '<pre class="out-pre">' + (run.stdout ? esc(run.stdout) : '<em>（何も出力されていません）</em>')
      + '</pre>';
    if (run.truncated) {
      html += '<div class="out-note">出力が多すぎるため途中で打ち切りました。</div>';
    }
    if (run.stderr) {
      html += '<div class="out-label out-label-err">エラー</div>'
        + '<pre class="out-pre out-pre-err">' + esc(run.stderr) + '</pre>';
    }
    if (res.hint) {
      html += '<div class="hint-box">' + esc(res.hint) + '</div>';
    }
    return html;
  }

  function renderDiagnostics(diagnostics) {
    if (!diagnostics || !diagnostics.length) { return ''; }
    return '<ul class="diag-list">' + diagnostics.map(function (d) {
      return '<li class="diag diag-' + esc(d.kind) + '">' +
        (d.line ? '<span class="diag-loc">' + d.line + '行目</span>' : '') +
        '<span class="diag-msg">' + esc(d.message) + '</span>' +
        (d.hint ? '<span class="diag-hint">' + esc(d.hint) + '</span>' : '') +
        '</li>';
    }).join('') + '</ul>';
  }

  // -------------------------------------------------------------- アクション

  function scheduleSave(taskId) {
    // 復習中は保存しない。ひな形から解き直している途中の中身で、すでに通した解答を
    // 上書きしてしまわないため（提出のときもサーバ側で保存しないようにしている）。
    // ここで止めれば、自動保存・ひな形に戻す・模範解答を入れる、のどれからでも守れる。
    if (isReviewing()) { return; }
    var id = currentId;
    var lesson = findLesson(id);
    var task = lesson && findTask(lesson, taskId);
    var multiFile = task && (task.type === 'project' || task.type === 'runtime-lab');
    var value = multiFile
      ? { files: editors[taskId].getFiles() }
      : { code: editors[taskId].getValue() };
    // 同じ画面セッション内で別レッスンへ移って戻っても、サーバ再取得前のstateが
    // 古いひな形を描かないよう手元の状態も更新する。
    if (multiFile) { task.savedFiles = value.files; }
    else if (task) { task.savedCode = value.code; }
    var payload = { lessonId: id, taskId: taskId };
    Object.keys(value).forEach(function (key) { payload[key] = value[key]; });
    queueSave(payload, SAVE_DELAY_MS);
  }

  var SAVE_DELAY_MS = 800;
  var SAVE_RETRY_MS = 5000;
  var FIRST_DOWNLOAD_NOTE_MS = 20000;

  function queueSave(payload, delay) {
    var key = payload.lessonId + '#' + payload.taskId;
    if (pendingSaves[key]) { clearTimeout(pendingSaves[key].timer); }
    pendingSaves[key] = {
      payload: payload,
      timer: setTimeout(function () { sendSave(key); }, delay)
    };
  }

  function sendSave(key) {
    var payload = pendingSaves[key].payload;
    delete pendingSaves[key];
    return api('save', payload)
      .then(function (res) {
        saveProblem = '';
        state.progress.saveFailed = res.saveFailed;
        renderSaveAlert();
      })
      .catch(function (e) {
        // 4xx は中身が受け付けられなかったとき（長すぎる、など）。同じものを送り直しても通らない
        var rejected = e.cause >= 400 && e.cause < 500;
        saveProblem = rejected ? e.message
          : 'アプリにつながりません。アプリが動いているか確かめてください（つながりしだい保存します）。';
        renderSaveAlert();
        // 待っているあいだに新しい入力があれば、そちらが送られるので積み直さない
        if (!rejected && !pendingSaves[key]) { queueSave(payload, SAVE_RETRY_MS); }
      });
  }

  /**
   * 待っている下書きを今すぐ送り、完了を待つ。エクスポート直前に呼んで取りこぼしを防ぐ。
   */
  function flushPendingSavesNow() {
    var keys = Object.keys(pendingSaves);
    if (!keys.length) { return Promise.resolve(); }
    return Promise.all(keys.map(function (key) {
      clearTimeout(pendingSaves[key].timer);
      return sendSave(key);
    }));
  }

  /**
   * 待っている下書きを、いますぐ送る。画面を離れるときに呼ぶ。
   * ふつうの fetch は画面が消えると取り消されることがあるので、sendBeacon を使う。
   */
  function flushSaves() {
    Object.keys(pendingSaves).forEach(function (key) {
      var pending = pendingSaves[key];
      var body = new Blob([JSON.stringify(pending.payload)], { type: 'application/json' });
      if (navigator.sendBeacon && navigator.sendBeacon('/api/save', body)) {
        // 届いたかどうかは分からない。画面が残っていれば、待ち時間のあとにもう一度送って確かめる
        return;
      }
      // 約64KBを超えるとsendBeaconは断る。間に合わないこともあるが、何もしないよりよい
      clearTimeout(pending.timer);
      sendSave(key);
    });
  }

  /** 保存できていないあいだ、画面の下に出し続ける。書けたら自然に消える。 */
  function renderSaveAlert() {
    var el = document.getElementById('saveAlert');
    var message = saveProblem
      || (state && state.progress.saveFailed
        ? '進捗のファイルに書き込めません。ディスクの空き容量と、フォルダの権限を確かめてください。' : '');
    el.hidden = !message;
    // 同じ文を入れ直すと、読み上げが保存のたびに繰り返される
    var text = message ? '保存できていません。' + message : '';
    if (el.textContent !== text) { el.textContent = text; }
  }

  /**
   * 実行（採点）は1問ずつ。走っているあいだ、ボタンを止める。
   *
   * ボタンが2つあるので<b>両方止める</b>（片方だけだと、採点中に試しに実行を押せてしまい、
   * 先に返った方の結果が後から消される）。文字が変わるのは押した方だけ ―― 押していない
   * 側まで「実行中…」になると、どちらが走っているのか分からなくなる。
   *
   * @param at 走らせる問題（→ taskScreen）
   * @param who 押したボタン（'try' なら試しに実行、それ以外は提出）
   */
  function setBusy(at, on, label, who) {
    busyTask = on ? { at: at, label: label || '実行中…', who: who } : null;
    paintBusy(document);
  }

  /**
   * 実行・採点中かどうかを、ボタンの見た目に合わせる。
   *
   * 走らせられるのは1件だけなので、<b>ほかの問題のボタンも止める</b>。採点中に次の問題へ
   * 移ったとき、そこのボタンが押せる見た目のままだと、押しても何も起きない理由が分からない。
   *
   * @param root ボタンを探す範囲（組み立て中のかたまりは、まだ document に無い）
   */
  function paintBusy(root) {
    var lesson = findLesson(currentId);
    Array.prototype.forEach.call(root.querySelectorAll('[id^="submitBtn-"], [id^="tryBtn-"]'), function (button) {
      var tryButton = button.id.indexOf('tryBtn-') === 0;
      var taskId = button.id.slice(button.id.indexOf('-') + 1);
      var here = busyTask && busyTask.at.taskId === taskId && isTaskScreen(busyTask.at);
      button.disabled = !!busyTask;
      button.title = busyTask && !here ? 'ほかの問題を実行しています。終わると押せるようになります' : '';
      button.textContent = here && tryButton === (busyTask.who === 'try') ? busyTask.label
        : (tryButton ? TRY_BUTTON_LABEL : submitButtonLabel(lesson && findTask(lesson, taskId)));
    });
  }

  /**
   * いま開いている問題の居場所。応答を待つあいだに画面を移れるので、送る前に控える。
   *
   * 問題の番号はレッスンごとに1から振るので、番号だけで結果の枠を引くと、移った先の
   * <b>同じ番号の別の問題</b>に当たる（5-1の結果が5-2に出る）。
   */
  function taskScreen(taskId) {
    return { lessonId: currentId, taskId: taskId, view: currentView, review: isReviewing() };
  }

  /** いまの画面が、控えた問題の画面か。 */
  function isTaskScreen(at) {
    return currentId === at.lessonId && currentView === at.view
      && (!at.review || reviewTaskId === at.taskId);
  }

  /** 控えた問題の結果の枠。その問題を開いていなければ null。 */
  function resultBoxAt(at) {
    return isTaskScreen(at) ? document.getElementById('result-' + at.taskId) : null;
  }

  /**
   * 採点せずに1回だけ走らせる（「▶ 試しに実行」と ⇧⌘/Ctrl + Enter）。
   *
   * <b>記録には何も残らない。</b>★・コイン・苦手度・提出回数（`attempts`）・
   * 忘却曲線の期限はどれも動かない。書いたコードの保存は入力ごとの自動保存に任せる
   * （進捗を書く口は /api/save と /api/submit の2つに絞ってある）。
   *
   * 結果は採点と同じ枠（#result-…）へ出す。1問1枚のパネルに箱を増やすと、どちらが
   * 最後の結果なのか読めなくなるため。入力は欄の中身をそのまま渡す（末尾の改行は
   * サーバ側の JavaRunner が足す）。
   *
   * 出力を見たあとコードへ戻れるように、結果は見出しで折りたためる（畳むと、縮めていた
   * コード欄が元の高さへ戻る → style.css の .card-try）。走らせるたびに開いた形で出す。
   */
  function tryRun(taskId) {
    if (busyTask) { return; }
    var at = taskScreen(taskId);
    var result = document.getElementById('result-' + taskId);
    setBusy(at, true, '実行中…', 'try');
    result.innerHTML = '<div class="card card-result"><div class="spinner">実行中…</div></div>';
    var stdinBox = document.getElementById('tryStdin-' + taskId);
    var lesson = findLesson(currentId);
    var task = lesson && findTask(lesson, taskId);
    api('run', {
      language: task && task.type === 'sql' ? 'sql' : 'java',
      taskId: taskId,
      code: editors[taskId].getValue(),
      stdin: stdinBox ? stdinBox.value : '',
      // libLessonId は同梱ライブラリの引き当て専用の参照ID（採点も保存もしない口）
      libLessonId: currentId
    })
      .then(function (res) {
        var box = resultBoxAt(at);
        if (!box) { return; }   // 記録に残らない実行なので、画面を移ったなら出す相手がいない
        box.innerHTML =
          '<details class="card card-result card-try" open>' +
          '  <summary class="try-result-head"><b>試しに実行した結果</b>' +
          '  <small>採点はしていません</small></summary>' +
          renderRunOutput(res) +
          '</details>';
      })
      .catch(function (e) { showError(e, at); })
      .then(function () {
        setBusy(at, false);
        if (isTaskScreen(at)) { revealResult(taskId); }
      });
  }

  /**
   * サーバーやライブラリを使う問題は、初めて動かすときだけ取得に数分かかる（Open Libertyで
   * 約400MB）。止まったように見えるので、長引いたときだけ理由を出す。2回目からは短いので出ない。
   */
  function noteFirstDownload(result, workspace) {
    if (!workspace || !workspace.downloadsOnFirstRun) { return; }
    setTimeout(function () {
      var spinner = result.querySelector('.spinner');
      if (!spinner) { return; }   // もう終わっている
      spinner.insertAdjacentHTML('afterend', '<p class="result-lead">初めて動かすときは、必要な部品を'
        + 'ダウンロードするので、回線によっては数分かかります。このままお待ちください。</p>');
    }, FIRST_DOWNLOAD_NOTE_MS);
  }

  /**
   * 提出して採点する。
   *
   * 採点には数秒（プロジェクト課題では数分）かかり、そのあいだに別の画面へ移れる。
   * <b>★・報酬・復習の記録は提出した問題のものとして必ず残し、結果の描画はその問題を
   * 開いているときだけ行う</b> ―― 応答が届いた時点の画面を相手にすると、別の問題に
   * 「正解」が付く。移った先にいるあいだは、結果を右上の通知で知らせる。
   */
  function submit(taskId) {
    if (busyTask) { return; }
    var at = taskScreen(taskId);
    var submittedSession = at.review ? reviewSession : null;
    var submittedRun = at.review ? reviewRun : null;
    var result = document.getElementById('result-' + taskId);
    setBusy(at, true, '採点中…');
    result.innerHTML = '<div class="card card-result"><div class="spinner">採点中…</div></div>';

    var lesson = findLesson(at.lessonId);
    var task = lesson && findTask(lesson, taskId);
    var payload = {
      lessonId: at.lessonId,
      taskId: taskId,
      review: at.review
    };
    if (task && (task.type === 'project' || task.type === 'runtime-lab')) {
      payload.files = editors[taskId].getFiles();
      noteFirstDownload(result, task.runtimeLab || task.project);
    } else {
      payload.code = editors[taskId].getValue();
    }

    api('submit', payload)
      .then(function (res) {
        var onScreen = !!resultBoxAt(at);
        var cafeBefore = cafeLevelSnapshot();
        var unlocked = applyDelta(res.delta);
        renderHeader();
        renderSidebar();
        if (onScreen) {
          refreshClearedBadge(at.lessonId);
          refreshTaskStatus(at.lessonId, taskId);
          renderJudgement(res, taskId, true);
        }
        if (at.review) { recordReviewSubmission(at, payload, res, submittedSession, submittedRun); }
        if (!onScreen) { notifyJudgedElsewhere(res, lesson, task); }
        if (res.allPass) {
          // 正解した直後にも、問題ブロック末尾から模範解答を確認できるようにする。
          if (onScreen) { maybeShowSolutionButton(at.lessonId, taskId); }
          if (at.review) {
            notifyReviewReward(res, at.lessonId, taskId, unlocked, cafeBefore, onScreen);
            if (cafeLevelSnapshot().level > cafeBefore.level) { dropConfetti(); }      // 工事が終わって、次の店が開いた
            if (onScreen) { showReviewCleared(taskId); }
          } else {
            notifyTaskReward(res, at.lessonId, taskId, cafeBefore, unlocked, onScreen);
            celebrate(res, at.lessonId);
          }
        } else if (unlocked.length) {
          showUnlockedItemsNotification(unlocked);
        }
      })
      .catch(function (e) { showError(e, at); })
      .then(function () {
        setBusy(at, false);
        if (isTaskScreen(at)) { revealResult(taskId); }
      });
  }

  /** 画面を移っているあいだに届いた採点の結果。報酬の通知が出る回は、それが正解を伝えるので重ねない。 */
  function notifyJudgedElsewhere(res, lesson, task) {
    if (res.allPass && res.cafeAward && res.cafeAward.cash > 0 && rewardToastOn) { return; }
    var name = lesson.title + (lesson.tasks.length > 1 ? '（' + taskName(taskIndexOf(lesson, task)) + '）' : '');
    toast(res.allPass ? '「' + name + '」は正解でした。'
      : '「' + name + '」は通りませんでした。もう一度提出すると、くわしい結果を見られます。');
  }

  /**
   * 出た結果が窓の下へ隠れていたら、見える位置まで送る。
   *
   * コードが長いと、結果はコード欄の下に出るので画面の外になる。押したのに何も起きて
   * いないように見えるため、送る。ただし見せるのは窓の半分まで ―― 結果の先頭が上端へ
   * 来るまで送ると、直したいコードのほうが画面から消える。もう見えていれば動かさない。
   */
  function revealResult(taskId) {
    var result = document.getElementById('result-' + taskId);
    if (!result || taskFocus || !result.offsetParent) { return; }
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var box = result.getBoundingClientRect();
    // 2枚並びの窓では右の枠の中だけが、1列の窓ではページごとスクロールする
    var work = result.closest('.task-work');
    var panel = getComputedStyle(work).overflowY === 'auto' ? work.getBoundingClientRect() : null;
    var nav = document.getElementById('reviewNav');   // 1列の窓では、復習の「次へ」が下端に貼り付いている
    var floor = panel ? panel.bottom : window.innerHeight - 24 - (nav ? nav.offsetHeight : 0);
    var room = panel ? panel.height : window.innerHeight;
    var hidden = Math.min(box.bottom, box.top + room * 0.5) - floor;
    if (hidden <= 0) { return; }
    var main = document.getElementById('content');
    var scroller = panel ? work : main.scrollHeight > main.clientHeight + 1 ? main : window;
    scroller.scrollBy({ top: hidden, behavior: calm ? 'auto' : 'smooth' });
  }

  /**
   * 見出しの「クリア済み」バッジを、いまの state に合わせる。
   *
   * 提出後にレッスン全体を描き直すとエディタの中身と採点結果が消えてしまうので、
   * バッジだけを差し込む。
   */
  function refreshClearedBadge(lessonId) {
    if (lessonId !== currentId || currentView !== 'lesson') { return; }   // 復習ではどれもクリア済み
    var lesson = findLesson(lessonId);
    var head = document.querySelector('.lesson-h1');
    if (!lesson || !head) { return; }
    var badge = head.querySelector('.badge-clear');
    if (lesson.cleared && !badge) {
      badge = document.createElement('span');
      badge.className = 'badge badge-clear';
      badge.textContent = 'クリア済み';
      head.appendChild(badge);
    } else if (!lesson.cleared && badge) {
      badge.remove();
    }
  }

  /**
   * 問題ヘッダの状態（チップ）を、いまの state に合わせる。ヘッダの「レッスンの流れ」の
   * 印は renderHeader が合わせる。
   *
   * ここでレッスンを描き直さないのは、採点結果をこれから読むところだからである。
   * 描き直すと画面の先頭へ戻り、いま出た結果が視界から消える。変わるのは
   * この問題の状態だけなので、そこだけ差し替える。
   */
  function refreshTaskStatus(lessonId, taskId) {
    if (lessonId !== currentId) { return; }
    var lesson = findLesson(lessonId);
    var task = lesson && findTask(lesson, taskId);
    var status = document.getElementById('taskStatus-' + taskId);
    if (!task || !status) { return; }
    var cleared = currentView !== 'reviewTask' && !!task.cleared;
    status.innerHTML = taskStatusHtml(cleared);
    var block = document.getElementById('task-' + taskId);
    if (block) { block.classList.toggle('is-cleared', cleared); }
  }

  /**
   * 合格したときの1枚。判を押した紙と、次へ進むボタンを1つ。
   *
   * 復習では次へ進む道を見出しの行（#reviewNav）が持つので、ここには出さない。代わりに
   * 苦手度がどうなったかのひとことと、「もう理解した」の置き場（→ renderReviewEase）を持つ。
   * 受け取った報酬は showRewardInPanel があとから書き足す。
   *
   * @param fresh いま提出して通ったなら true（判を押す動きを付ける。控えから戻したときは付けない）
   */
  function passPanelHtml(res, taskId, title, fresh) {
    var lesson = findLesson(currentId);
    var task = lesson && findTask(lesson, taskId);
    var review = isReviewing();
    var notes = review ? [reviewClearedLead()] : [];
    if (lesson && lesson.cleared && !review) { notes.push(displayLessonId(lesson) + ' クリア'); }
    if (res.allPass && !res.next && !review) { notes.push('これで全問完了です。おつかれさまでした'); }
    var next = review || !lesson ? null : nextLessonStep(lesson, 'task-' + taskId);
    var label = review ? '' : (next ? next.label + 'へ進む' : (lesson && nextLesson(lesson.id) ? '次のレッスンへ' : 'カフェへ'));
    var showSolBtn = !!(task && task.hasSolution);
    var actions = (showSolBtn
        ? '<button class="outline-btn pass-solution" type="button" data-role="pass-solution" data-task-id="'
          + esc(taskId) + '">解説を見る</button>'
        : '') +
      (label ? '<button class="primary-btn pass-next" type="button" data-role="pass-next"'
        + (next ? ' data-step="' + esc(next.key) + '"' : '') + '>' + esc(label) + '</button>' : '');
    var side = review
      ? '<div class="pass-review-actions">'
        + (actions ? '<div class="pass-actions">' + actions + '</div>' : '')
        + '<div class="review-ease" id="reviewEase"></div>'
        + '</div>'
      : (actions ? '<div class="pass-actions">' + actions + '</div>' : '');
    return '<div class="pass-panel' + (fresh ? ' is-fresh' : '') + '">' +
      '<span class="pass-ring">' + stampHtml(task ? taskIndexOf(lesson, task) : 0) + '</span>' +
      '<div class="pass-copy"><h3>' + esc(title) + '</h3>' +
      (notes.length ? '<p>' + esc(notes.join('　')) + '</p>' : '') + '</div>' +
      side +
      '</div>';
  }

  /** 採点結果の枠へ入れる。合格の1枚にある「次へ」と「解説を見る」も、ここで繋ぐ。 */
  function putResult(result, html) {
    result.innerHTML = html;
    var solBtn = result.querySelector('[data-role="pass-solution"]');
    if (solBtn) {
      solBtn.addEventListener('click', function () {
        openTaskSolution(currentId, solBtn.dataset.taskId, { scroll: true });
      });
    } else if (result && result.id && result.id.indexOf('result-') === 0) {
      maybeShowSolutionButton(currentId, result.id.slice('result-'.length));
    }
    var button = result.querySelector('[data-role="pass-next"]');
    if (!button) { return; }
    button.addEventListener('click', function () {
      if (taskFocus) { leaveTaskFocus(); }
      if (button.dataset.step) { showLessonStep(button.dataset.step); return; }
      goAfterLesson(currentId);
    });
  }

  function renderJudgement(res, taskId, fresh) {
    var result = document.getElementById('result-' + taskId);
    var judgedLesson = findLesson(currentId);
    var judgedTask = judgedLesson && findTask(judgedLesson, taskId);
    var sqlTask = !!judgedTask && judgedTask.type === 'sql';
    var html = '<div class="card card-result ' + (res.allPass ? 'ok' : 'ng') + '">';

    if (res.runtimeLab) {
      if (!res.available || !res.started) {
        html += '<h2 class="card-h">実環境での実行を始められませんでした</h2>' +
          '<p class="result-lead">コードの不正解ではありません。必要なツールをこのパソコンに用意してから、もう一度実行してください。</p>' +
          '<div class="hint-box">' + esc(res.error || '実行環境を起動できませんでした。') + '</div>';
        putResult(result, html + '</div>');
        return;
      }
      html += (res.allPass ? passPanelHtml(res, taskId, '実環境の検証に合格', fresh)
        : '<h2 class="card-h">' + (res.timedOut ? '制限時間を超えたため、実行を止めました'
          : res.checks.length + '件中' + (res.checks.length - res.passedCount) + '件が、条件を満たしていません')
          + '</h2>') +
        '<p class="result-lead">終了コード: ' + res.exitCode + '　·　' + res.durationMs + 'ms</p>' +
        '<ul class="case-results runtime-check-results">';
      (res.checks || []).forEach(function (check) {
        html += '<li class="case-result ' + (check.pass ? 'pass' : 'fail') + '">' +
          '<div class="case-result-head"><span class="case-mark">' + (check.pass ? '通過' : '不一致') + '</span>' +
          '<span class="case-label">' + mdInline(check.message) + '</span></div></li>';
      });
      html += '</ul><div class="out-label">実行したときの出力</div><pre class="out-pre project-output">' +
        (res.output ? esc(res.output) : '<em>（出力はありません）</em>') + '</pre>';
      if (res.truncated) html += '<div class="out-note">出力が長いため、途中で表示を打ち切りました。</div>';
      putResult(result, html + '</div>');
      return;
    }

    if (res.project) {
      if (!res.started) {
        html += '<h2 class="card-h">テストを開始できませんでした</h2>' +
          '<div class="hint-box">' + esc(res.error || '検証コマンドを起動できませんでした。') + '</div>';
        putResult(result, html + '</div>');
        return;
      }
      html += (res.allPass ? passPanelHtml(res, taskId, 'プロジェクトのテストに合格', fresh)
        : '<h2 class="card-h">' + (res.timedOut ? '制限時間を超えたため停止しました' : 'テストが失敗しました') + '</h2>') +
        '<p class="result-lead">終了コード: ' + res.exitCode + '　·　' + res.durationMs + 'ms</p>';
      if (!res.allPass) {
        html += '<p class="result-lead">最初の失敗から読み、変更したファイルと受け入れ条件を対応させましょう。</p>';
      }
      html += '<div class="out-label">ビルド・テスト出力</div>' +
        '<pre class="out-pre project-output">' +
        (res.output ? esc(res.output) : '<em>（出力はありません）</em>') + '</pre>';
      if (res.truncated) html += '<div class="out-note">出力が長いため、途中で表示を打ち切りました。</div>';
      putResult(result, html + '</div>');
      return;
    }

    if (res.artifact) {
      if (!res.syntaxValid) {
        html += '<h2 class="card-h">ファイルを読み取れませんでした</h2>'
          + '<p class="result-lead">まず形式上の誤りを直しましょう。内容の検証は、その後に行います。</p>'
          + '<div class="hint-box">' + esc(res.syntaxError) + '</div>';
        putResult(result, html + '</div>');
        return;
      }
      html += res.allPass ? passPanelHtml(res, taskId, '正解', fresh)
        : '<h2 class="card-h">' + res.checks.length + '件中' + (res.checks.length - res.passedCount)
          + '件が、条件を満たしていません</h2>';
      if (!res.allPass) {
        html += '<p class="result-lead">通らなかった項目を確認し、設定の要素・値・置き場所を見直しましょう。</p>';
      }
      html += '<ul class="case-results artifact-check-results">';
      res.checks.forEach(function (check) {
        html += '<li class="case-result ' + (check.pass ? 'pass' : 'fail') + '">' +
          '<div class="case-result-head"><span class="case-mark">' + (check.pass ? '通過' : '不一致') + '</span>' +
          '<span class="case-label">' + mdInline(check.message) + '</span></div></li>';
      });
      html += '</ul>';
      putResult(result, html + '</div>');
      return;
    }

    if (!res.compiled) {
      html += '<h2 class="card-h">コンパイルできませんでした</h2>'
        + '<p class="result-lead">まだ実行できる形になっていません。'
        + '下のエラーを1つずつ直してみましょう（上のものから直すと連鎖して消えることが多いです）。</p>'
        + renderDiagnostics(res.diagnostics);
      putResult(result, html + '</div>');
      return;
    }

    var total = res.cases.length;
    var sourceFailures = res.sourceFailures || [];
    var outputAllPass = res.passedCount === total;
    html += res.allPass ? passPanelHtml(res, taskId, '正解', fresh)
      : '<h2 class="card-h">' + (sourceFailures.length && outputAllPass
        ? '出力は合っています。書き方を確認しましょう'
        : (total > 1 ? total + '件中' + (total - res.passedCount) + '件で、' : '') + (sqlTask ? '結果' : '出力') + 'が期待と違います')
        + '</h2>';

    if (sourceFailures.length) {
      html += '<div class="hint-box"><strong>問題で指定された書き方を確認してください</strong><ul>'
        + sourceFailures.map(function (message) { return '<li>' + mdInline(message) + '</li>'; }).join('')
        + '</ul></div>';
    }

    // 直す相手（合わなかったケース）だけを開いて見せる。通ったケースは、読んでも次の行動が
    // 変わらないので1行に畳む。
    var failed = res.cases.filter(function (c) { return !c.pass; });
    var passed = res.cases.filter(function (c) { return c.pass; });
    var folded = failed.length > SHOWN_FAILURES ? failed.slice(SHOWN_FAILURES) : [];
    if (failed.length) {
      html += '<ul class="case-results">' + failed.slice(0, SHOWN_FAILURES).map(function (c) {
        return caseResultHtml(c, sqlTask);
      }).join('') + '</ul>';
    }
    if (folded.length) {
      html += '<details class="case-passed"><summary>期待と違ったケース 残り' + folded.length + '件</summary>'
        + '<ul class="case-results">' + folded.map(function (c) { return caseResultHtml(c, sqlTask); }).join('')
        + '</ul></details>';
    }
    // 全部通ったときは出さない。中身はケースの名前だけで、開いても確かめられるものが無い
    if (passed.length && !res.allPass) {
      html += '<details class="case-passed"><summary>合っていたケース ' + passed.length + '件</summary><ul class="case-results">'
        + passed.map(function (c) { return caseResultHtml(c, sqlTask); }).join('') + '</ul></details>';
    }

    putResult(result, html + '</div>');
  }

  // 開いて見せる不一致の数。原因はたいてい共通なので、最初の3件を直せば残りも通る。
  // 全部を開くと、コード欄が画面の外まで押し出される。
  var SHOWN_FAILURES = 3;

  /** テスト1件ぶんの結果。合わなかったときだけ、入力と出力を並べて出す。 */
  function caseResultHtml(c, sqlTask) {
    var html = '<li class="case-result ' + (c.pass ? 'pass' : 'fail') + '">' +
      '<div class="case-result-head">' +
      (c.pass ? CHECK_ICON : '') +
      '  <span class="case-label">' + esc(c.label) + '</span>' +
      (c.hidden ? '<span class="badge badge-hidden">隠しテスト</span>' : '') +
      '</div>';
    if (!c.pass) {
      if (c.timedOut) {
        html += '<div class="case-detail"><div class="out-label out-label-err">'
          + '5秒以内に終わりませんでした</div></div>';
      } else if (c.stderr) {
        html += '<div class="case-detail">'
          + '<div class="out-label out-label-err">実行中にエラーが出ました</div>'
          + '<pre class="out-pre out-pre-err">' + esc(c.stderr) + '</pre></div>';
      } else {
        html += '<div class="case-detail">' + renderDiff(c, sqlTask ? '確かめるSQL' : '入力') + '</div>';
      }
      if (c.hint) { html += '<div class="hint-box">' + esc(c.hint) + '</div>'; }
    }
    return html + '</li>';
  }

  /** 次の問題へ移る。同じレッスン内なら段を切り替えるだけ。 */
  function goToTask(next) {
    if (!next) { return; }
    if (taskFocus) { leaveTaskFocus(); }
    if (next.lessonId !== currentId) {
      selectLesson(next.lessonId);
      return;
    }
    showLessonStep('task-' + next.taskId);
    if (editors[next.taskId]) { editors[next.taskId].focus(); }
  }

  function diffCell(value) {
    if (value === null) { return '<em class="diff-missing">この行が無い</em>'; }
    return value === '' ? '<em class="diff-missing">空行</em>' : esc(value);
  }

  /** 全角スペースだけ視認しやすい印を添える（テキストコピー時は元の文字のまま）。 */
  function escDiffChunk(text) {
    return esc(text).replace(/\u3000/g, '<span class="diff-fullspace" title="全角スペース">　</span>');
  }

  /** 文字が足りない位置に置く空の枠。何が足りないかは、行の下の diffNote が言葉で伝える。 */
  var DIFF_GAP = '<mark class="diff-mark diff-mark-gap"></mark>';

  function diffNote(parts) {
    return '<span class="diff-note">' + esc(parts.join('。')) + '</span>';
  }

  /** 空白の並びを「半角スペース」「全角スペース」「タブ」と呼び分ける。混ざっていれば「空白」。 */
  function spaceName(run) {
    return /^ +$/.test(run) ? '半角スペース'
      : /^\u3000+$/.test(run) ? '全角スペース'
      : /^\t+$/.test(run) ? 'タブ' : '空白';
  }

  /**
   * 空白だけが違う行を、空白の並びごとに比べて示す。空白以外も違うなら null。
   * 空白は目に見えないので、強調に加えて「半角スペースが1つ足りません」と言葉でも書く。
   * 先頭と末尾の一致だけで比べると、`1 2 3` を `123` と出したときに合っている `2` を強調してしまう。
   */
  function spaceDiffHtml(e, a) {
    if (e.replace(/\s+/g, '') !== a.replace(/\s+/g, '')) { return null; }
    // 空白以外の文字は同じ順に並んでいるので、1文字ずつ進めながら、その手前の空白どうしを比べる
    var i = 0;
    var j = 0;
    var html = '';
    var missing = '';
    var extra = '';
    var wrong = [];
    while (i < e.length || j < a.length) {
      var want = /^\s*/.exec(e.slice(i))[0];
      var got = /^\s*/.exec(a.slice(j))[0];
      i += want.length;
      j += got.length;
      if (want === got) {
        html += escDiffChunk(got);
      } else if (want.indexOf(got) === 0) {
        html += escDiffChunk(got) + DIFF_GAP;
        missing += want.slice(got.length);
      } else if (got.indexOf(want) === 0) {
        html += escDiffChunk(want) + '<mark class="diff-mark">' + escDiffChunk(got.slice(want.length)) + '</mark>';
        extra += got.slice(want.length);
      } else {
        html += '<mark class="diff-mark">' + escDiffChunk(got) + '</mark>';
        var message = spaceName(want) + 'が' + spaceName(got) + 'になっています';
        if (spaceName(want) === spaceName(got)) { message = '空白の種類か数が違います'; }
        if (wrong.indexOf(message) < 0) { wrong.push(message); }
      }
      if (i < e.length) { html += esc(a.charAt(j)); i++; j++; }
    }
    var notes = [];
    if (missing) { notes.push(spaceName(missing) + 'が' + missing.length + 'つ足りません'); }
    if (extra) { notes.push(spaceName(extra) + 'が' + extra.length + 'つ多いです'); }
    return '<span class="diff-inline">' + html + '</span>' + diffNote(notes.concat(wrong));
  }

  /**
   * 食い違った1行について、共通する先頭・末尾を残し、異なった箇所だけを <mark> で強調する。
   * 文字が足りないだけのときは、その位置に空の枠を置き、足りない文字を行の下に書く。
   * 完全に別物、または片方が欠けているときは従来どおり行全体を強調する。
   */
  function diffActualHtml(d) {
    if (d.same || d.expected === null || d.actual === null || d.expected === '' || d.actual === '') {
      return '<span>' + diffCell(d.actual) + '</span>';
    }
    var e = d.expected;
    var a = d.actual;
    var spaces = spaceDiffHtml(e, a);
    if (spaces !== null) { return spaces; }
    var minLen = Math.min(e.length, a.length);
    var p = 0;
    while (p < minLen && e.charAt(p) === a.charAt(p)) { p++; }
    var s = 0;
    while (s < minLen - p && e.charAt(e.length - 1 - s) === a.charAt(a.length - 1 - s)) { s++; }
    // 共通部分がまったくない場合は行全体強調に任せる
    if (p === 0 && s === 0) {
      return '<span>' + escDiffChunk(a) + '</span>';
    }
    var head = a.slice(0, p);
    var mid = a.slice(p, a.length - s);
    var tail = s > 0 ? a.slice(a.length - s) : '';
    var marked = mid.length > 0 ? '<mark class="diff-mark">' + escDiffChunk(mid) + '</mark>' : DIFF_GAP;
    return '<span class="diff-inline">' + escDiffChunk(head) + marked + escDiffChunk(tail) + '</span>'
      + (mid.length > 0 ? '' : diffNote(['「' + e.slice(p, e.length - s) + '」が足りません']));
  }

  /** 期待と実際を行単位で並べる。ずれた行は異なる箇所を強調する。 */
  function renderDiff(c, inputLabel) {
    var rows = c.diff.map(function (d) {
      return '<tr class="' + (d.same ? 'same' : 'differ') + '">' +
        '<td class="diff-no">' + d.lineNo + '</td>' +
        '<td class="diff-cell">' + diffCell(d.expected) + '</td>' +
        '<td class="diff-cell">' + diffActualHtml(d) + '</td>' +
        '</tr>';
    }).join('');

    // 入力も出力も1行なら、3つを横に並べた1行の表で足りる。行番号は意味を持たない。
    var only = c.diff.length === 1 && !c.diffTruncated ? c.diff[0] : null;
    if (only && c.stdin != null && String(c.stdin).trim() && String(c.stdin).trim().indexOf('\n') < 0) {
      return '<table class="diff-table diff-line"><thead><tr><th>' + inputLabel + '</th><th>期待する出力</th>' +
        '<th>あなたの出力</th></tr></thead><tbody><tr class="' + (only.same ? 'same' : 'differ') + '">' +
        '<td class="diff-cell">' + esc(String(c.stdin).trim()) + '</td>' +
        '<td class="diff-cell">' + diffCell(only.expected) + '</td>' +
        '<td class="diff-cell">' + diffActualHtml(only) + '</td></tr></tbody></table>';
    }

    // 入力は「試されること」の表と同じ見せ方にそろえる ― 複数行なら行のまま出す。
    // 1行へ詰めて `␤`（U+2424）を挟むと、この記号を持たない等幅フォントでは小さな
    // "NL" に化けて数字と地続きに見え、`2 2 1␤1 2` が一続きの数列に読めてしまう
    // （5-5 の探索問題は入力が表なので、行が分からないと再現できない）。
    // 末尾の改行は落とす。表の側では最後に空行が1本増えて行間が不揃いに見えていた。
    var stdin = String(c.stdin || '').replace(/\n$/, '');
    var inputRow = !stdin ? ''
      : stdin.indexOf('\n') >= 0
        ? '<div class="diff-input">' + inputLabel + '<pre class="diff-stdin">' + esc(stdin) + '</pre></div>'
        : '<div class="diff-input">' + inputLabel + ': <code>' + esc(stdin) + '</code></div>';

    // 出力が長すぎるときはサーバ側で行を切っている。黙って隠すと
    // 「ここから先は合っている」と誤解させるので、切ったことを書いておく
    var truncatedNote = c.diffTruncated
      ? '<div class="out-note">差分が長いため最初の' + c.diff.length
        + '行だけを表示しています。まずはこの範囲を直してみましょう。</div>'
      : '';

    return inputRow +
      '<table class="diff-table">' +
      '<thead><tr><th></th><th>期待する出力</th><th>あなたの出力</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>' + truncatedNote;
  }

  function showError(e, at) {
    var result = resultBoxAt(at);
    if (!result) { toastError(e); return; }
    result.innerHTML = '<div class="card card-result ng"><div class="err">'
      + esc(e.message) + '</div></div>';
  }

  /** 問題に紐づかない操作（クイズの回答・進捗リセット）の失敗。置き場所が無いので通知で出す。 */
  function toastError(e) {
    toast('' + e.message);
  }

  // ------------------------------------------------------------------ ヒント

  function renderRevealedHints(lesson, task) {
    var host = document.getElementById('hints-' + task.id);
    host.innerHTML = '';
    // 開示済みのヒント本文は /api/state に入っているので、開き直しでも通信は要らない
    // 復習では畳んで置く。前に開いた答えが見えたままだと「いま解けるか」を測れない
    // （解説を畳むのと同じ理由。読み直したいときは自分で開ける）。
    (task.revealedHints || []).forEach(function (text, index) {
      appendHint(task.id, index, text, isReviewing() ? 'closed' : null);
    });
    maybeShowSolutionButton(lesson.id, task.id);
  }

  /**
   * 開示済みのヒントを1枚足す。
   *
   * fold に 'closed' / 'open' を渡すと、開き閉じできる形（&lt;details&gt;）で置く。
   * 復習では前に開いたヒントを 'closed'、その場で押して出したヒントを 'open' にする
   * （押した相手はすぐ読みたい。読み終わったら畳める）。
   */
  function appendHint(taskId, index, text, fold) {
    var host = document.getElementById('hints-' + taskId);
    if (host.querySelector('[data-hint="' + index + '"]')) { return; }
    var box = document.createElement(fold ? 'details' : 'div');
    box.className = 'card card-hint' + (fold ? ' card-hint-fold' : '');
    if (fold === 'open') { box.open = true; }
    box.setAttribute('data-hint', String(index));
    var head = fold ? 'summary' : 'div';
    box.innerHTML = '<' + head + ' class="hint-no">ヒント ' + (index + 1) + '</' + head + '>'
      + '<div class="hint-text">' + renderMarkdown(text) + '</div>';
    host.appendChild(box);
  }

  function revealedHintCount(taskId) {
    return document.querySelectorAll('#hints-' + taskId + ' [data-hint]').length;
  }

  function revealNextHint(taskId) {
    var lesson = findLesson(currentId);
    var task = findTask(lesson, taskId);
    var next = revealedHintCount(taskId);
    if (next >= task.hintCount) { return; }
    var at = taskScreen(taskId);
    api('hint', { lessonId: at.lessonId, taskId: taskId, index: next })
      .then(function (res) {
        task.hintsRevealed = res.hintsRevealed;
        // 手元にも残しておく（このレッスンを開き直したときに再取得しないため）
        task.revealedHints = task.revealedHints || [];
        task.revealedHints[res.index] = res.text;
        // 待つあいだに移った先の、同じ番号の別の問題へヒントを出さない
        if (!isTaskScreen(at)) { return; }
        appendHint(taskId, res.index, res.text, isReviewing() ? 'open' : null);
        showInTaskFocus(document.querySelector('#hints-' + taskId + ' [data-hint="' + res.index + '"]'));
        var btn = document.querySelector('#task-' + taskId + ' .hint-btn');
        var left = task.hintCount - res.hintsRevealed;
        btn.textContent = hintButtonLabel(left, task.hintCount);
        btn.disabled = left <= 0;
        if (res.solutionUnlocked) { maybeShowSolutionButton(at.lessonId, taskId); }
      })
      .catch(function (e) { showError(e, at); });
  }

  /** 模範解答カードを見える位置まで送り、必要なら目印のハイライトを1回だけ当てる。 */
  function revealSolutionElement(el, pulse) {
    if (!el) { return; }
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (taskFocus) {
      showInTaskFocus(el);
    } else {
      var read = el.closest('.task-read');
      if (read && getComputedStyle(read).overflowY === 'auto') {
        var top = Math.max(0, read.scrollTop + el.getBoundingClientRect().top - read.getBoundingClientRect().top - 16);
        read.scrollTo({ top: top, behavior: calm ? 'auto' : 'smooth' });
      } else if (el.scrollIntoView) {
        el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      }
    }
    if (pulse) {
      el.classList.remove('is-focus-pulse');
      void el.offsetWidth;
      el.classList.add('is-focus-pulse');
    }
  }

  /** テキストをクリップボードへコピーする（HTTP 環境でも動くフォールバック付き）。 */
  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopyText(text);
      });
    }
    return fallbackCopyText(text);
  }

  function fallbackCopyText(text) {
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        resolve();
      } catch (e) {
        reject(e);
      } finally {
        ta.remove();
      }
    });
  }

  var DIFF_COMMENTS = window.JQDiff.COMMENTS;
  var diffCommentsFor = window.JQDiff.commentsFor;
  var renderSingleDiffBlock = window.JQDiff.renderSingleDiffBlock;

  function renderSolutionDiffView(task, res, taskId, solutionBody) {
    if (task.type === 'project' || task.type === 'runtime-lab') {
      var mineFiles = (editors[taskId] && editors[taskId].getFiles) ? (editors[taskId].getFiles() || {}) : {};
      var paths = Object.keys(res.files || {});
      var anyDiff = false;
      var blocks = paths.map(function (path) {
        var block = renderSingleDiffBlock(mineFiles[path] || '', res.files[path] || '', diffCommentsFor(path));
        if (!block.same) { anyDiff = true; }
        var badge = block.same
          ? '<span class="diff-file-same">一致</span>'
          : '<span class="diff-file-counts">-' + block.delCount + ' / +' + block.addCount + '</span>';
        return '<div class="project-solution-file"><code>' + esc(path) + '</code> ' + badge + '</div>'
          + (block.same ? '' : block.html);
      }).join('');
      if (!anyDiff) {
        return '<div class="solution-diff-same">すべてのファイルが模範解答と一致しています。</div>' + solutionBody;
      }
      return blocks;
    }
    var mine = (editors[taskId] && editors[taskId].getValue) ? editors[taskId].getValue() : '';
    var comments = task.type === 'artifact' ? diffCommentsFor(task.artifact.path)
      : DIFF_COMMENTS[task.type === 'sql' ? 'sql' : 'java'];
    var single = renderSingleDiffBlock(mine, res.solution || '', comments);
    if (single.same) {
      return '<div class="solution-diff-same">自分のコードと模範解答は一致しています。</div>' + solutionBody;
    }
    return single.html;
  }

  /** 左カラムの模範解答と解説を開き、必要ならそこへスクロールして自分のコードと横並びで見比べられるようにする。 */
  function openTaskSolution(lessonId, taskId, opts) {
    var scroll = !!(opts && opts.scroll);
    var lesson = findLesson(lessonId);
    var task = lesson && findTask(lesson, taskId);
    if (!task || !task.hasSolution) { return; }
    var host = document.getElementById('solution-' + taskId);
    if (!host) { return; }
    var row = host.querySelector('.solution-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'solution-row';
      host.appendChild(row);
    }
    var existing = row.querySelector('.card-solution');
    if (existing) {
      revealSolutionElement(existing, scroll);
      return;
    }
    if (row.dataset.loading === '1') { return; }
    row.dataset.loading = '1';
    var at = taskScreen(taskId);
    api('solution', { lessonId: lessonId, taskId: taskId })
      .then(function (res) {
        delete row.dataset.loading;
        var solutionBody;
        var copyPayload;
        if (task.type === 'project' || task.type === 'runtime-lab') {
          var paths = Object.keys(res.files || {});
          solutionBody = paths.map(function (path) {
            var workspace = task.type === 'runtime-lab' ? task.runtimeLab : task.project;
            var file = workspace.files.find(function (item) { return item.path === path; });
            var highlighted = file && file.language === 'java'
              ? hlJava(res.files[path]) : esc(res.files[path]);
            return '<div class="project-solution-file"><code>' + esc(path) + '</code></div>' +
              '<pre class="code"><code>' + highlighted + '</code></pre>';
          }).join('');
          copyPayload = paths.length === 1
            ? (res.files[paths[0]] || '')
            : paths.map(function (path) { return '// === ' + path + ' ===\n' + (res.files[path] || ''); }).join('\n\n');
        } else {
          solutionBody = '<pre class="code"><code>' +
            (task.type === 'artifact' ? esc(res.solution)
              : (task.type === 'sql' ? hlSql : hlJava)(res.solution)) + '</code></pre>';
          copyPayload = res.solution || '';
        }
        var solutionExplain = res.solutionNote
          ? '<div class="solution-explain">'
            + '<div class="solution-explain-head">ポイント・別解</div>'
            + '<div class="solution-explain-body">' + renderMarkdown(res.solutionNote) + '</div>'
            + '</div>'
          : '';
        var COPY_ICON = '<svg class="ui-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor"'
          + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
          + '<rect x="7" y="7" width="9" height="10" rx="1.8"/>'
          + '<path d="M5 13H4.8A1.8 1.8 0 0 1 3 11.2V4.8A1.8 1.8 0 0 1 4.8 3h6.4A1.8 1.8 0 0 1 13 4.8V5"/>'
          + '</svg>';
        var COPIED_ICON = '<svg class="ui-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor"'
          + ' stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
          + '<path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>';
        row.innerHTML = '<div class="card card-solution">'
          + '<div class="solution-head"><span>模範解答</span>'
          + '<div class="solution-head-actions">'
          + '<button class="solution-diff-toggle" type="button" role="switch" data-role="diff" aria-checked="false">'
          + '<span class="solution-diff-toggle-label">差分表示</span>'
          + '<span class="solution-diff-toggle-track" aria-hidden="true"><span class="solution-diff-toggle-knob"></span></span>'
          + '</button>'
          + '<button class="solution-copy-btn" type="button" data-role="copy" aria-label="コピー" title="コピー">'
          + COPY_ICON
          + '</button>'
          + '</div></div>'
          + '<div class="solution-code-area">' + solutionBody + '</div>'
          + solutionExplain
          + '</div>';
        var card = row.querySelector('.card-solution');
        var codeArea = card.querySelector('.solution-code-area');
        var diffToggle = card.querySelector('[data-role="diff"]');
        var copyBtn = card.querySelector('[data-role="copy"]');
        revealSolutionElement(card, scroll);

        var showingDiff = false;
        diffToggle.addEventListener('click', function () {
          showingDiff = !showingDiff;
          diffToggle.setAttribute('aria-checked', showingDiff ? 'true' : 'false');
          codeArea.innerHTML = showingDiff
            ? renderSolutionDiffView(task, res, taskId, solutionBody)
            : solutionBody;
        });

        var copyTimer = null;
        copyBtn.addEventListener('click', function () {
          copyTextToClipboard(copyPayload).then(function () {
            copyBtn.innerHTML = COPIED_ICON;
            copyBtn.setAttribute('aria-label', 'コピーしました');
            copyBtn.setAttribute('title', 'コピーしました');
            copyBtn.classList.add('is-copied');
            if (copyTimer) { clearTimeout(copyTimer); }
            copyTimer = setTimeout(function () {
              copyBtn.innerHTML = COPY_ICON;
              copyBtn.setAttribute('aria-label', 'コピー');
              copyBtn.setAttribute('title', 'コピー');
              copyBtn.classList.remove('is-copied');
              copyTimer = null;
            }, 1800);
          }).catch(function () {
            copyBtn.setAttribute('aria-label', 'コピー失敗');
            copyBtn.setAttribute('title', 'コピー失敗');
          });
        });
      })
      .catch(function (e) {
        delete row.dataset.loading;
        if (!row.querySelector('.card-solution') && !row.querySelector('[data-role="solution"]')) {
          row.remove();
        }
        showError(e, at);
      });
  }

  function maybeShowSolutionButton(lessonId, taskId) {
    var lesson = findLesson(lessonId);
    var task = lesson && findTask(lesson, taskId);
    if (!task || !task.hasSolution) { return; }
    var host = document.getElementById('solution-' + taskId);
    if (!host) { return; }
    if (!task.cleared && revealedHintCount(taskId) < task.hintCount) { return; }

    var existingRow = host.querySelector('.solution-row');
    // すでに解答カードが開いている場合はそのまま残す
    if (existingRow && existingRow.querySelector('.card-solution')) { return; }

    // 合格パネルに「解説を見る」が出ている間は、左下の重複ボタンを出さない
    var hasPassPanel = !!document.querySelector('#result-' + taskId + ' .pass-panel');
    if (hasPassPanel) {
      if (existingRow) { existingRow.remove(); }
      return;
    }

    // 未クリアでヒントを全部見たときは救済用の「答えを見る」、クリア済みで開き直したときは「解説を見る」
    var label = task.cleared ? '解説を見る' : '答えを見る';
    if (existingRow) {
      var btn = existingRow.querySelector('[data-role="solution"]');
      if (btn) { btn.textContent = label; }
      return;
    }

    var row = document.createElement('div');
    row.className = 'solution-row';
    row.innerHTML = '<button class="outline-btn" type="button" data-role="solution">' + esc(label) + '</button>';
    host.appendChild(row);

    row.querySelector('[data-role="solution"]').addEventListener('click', function () {
      openTaskSolution(lessonId, taskId, { scroll: true });
    });
  }

  // ---------------------------------------------------------- 右上通知とお祝い演出

  /**
   * 店構えとブランド倍率を、進捗の差分を適用する前後で比較するための小さなスナップショット。
   *
   * ブランド倍率は「章クリアでどれだけ伸びたか」を通知に出すために持つ。サーバは現在値しか
   * 返さないので、差分を当てる前の値をここで控えておかないと伸び幅が分からない。
   */
  function cafeLevelSnapshot() {
    var cafe = cafeState();
    return {
      level: Number(cafe.level || 1),
      title: cafe.levelTitle || '屋台カフェ',
      brandBasisPoints: Number(cafe.brandMultiplierBasisPoints || 10000)
    };
  }

  /**
   * 初回クリアの報酬と、その瞬間に起きた店構えの変化を、採点結果の1枚へまとめる。
   *
   * @param onScreen その問題をいま開いているか。開いていなければ、右上の通知で出す
   */
  function notifyTaskReward(res, lessonId, taskId, cafeBefore, unlockedItems, onScreen) {
    unlockedItems = unlockedItems || [];
    if (!res.newStar || !res.cafeAward
        || !(res.cafeAward.cash > 0 || res.cafeAward.cups > 0)) {
      if (unlockedItems.length && !(onScreen && showUnlockedItemsInPanel(taskId, unlockedItems))) {
        showUnlockedItemsNotification(unlockedItems);
      }
      return;
    }
    var lesson = findLesson(lessonId);
    var task = lesson && findTask(lesson, taskId);
    var label = lesson ? lesson.title : '';
    if (task && lesson && lesson.taskCount > 1) { label += '（' + task.label + '）'; }
    var cafeAfter = cafeLevelSnapshot();
    var levelUp = cafeBefore && cafeAfter.level > cafeBefore.level
      ? { before: cafeBefore, after: cafeAfter }
      : null;

    showCafeRewardNotification(res.cafeAward, {
      panelTaskId: onScreen ? taskId : null,
      kicker: '注文完了',
      title: '報酬を獲得しました',
      label: label,
      balance: cafeState().cash,
      newStar: true,
      chapterCleared: res.chapterCleared,
      chapterNumber: res.chapterNumber,
      chapterTitle: res.chapterTitle,
      chapterBonusCash: res.chapterBonusCash,
      brandBefore: cafeBefore && cafeBefore.brandBasisPoints,
      brandAfter: cafeAfter.brandBasisPoints,
      partTitle: partJustDone(res, lessonId),
      next: routeJustDone(res, lessonId) ? null : res.next,
      levelUp: levelUp,
      unlockedItems: unlockedItems
    });
  }

  /**
   * 復習で通したときの報酬を、採点結果の1枚に出す。
   *
   * ★は動かないので紙吹雪も「次の問題」も出さない。コインだけを書き足す。
   * 期限が来ていた回は満額、期限前の「早めの復習」は小額（1日の本数を使い切ると
   * サーバが0コインを返す）。**額はサーバが決めるので、ここは0でなければ出す** ――
   * 0の回に額を出すと「もらえる」という約束と食い違うが、逆に入った回を黙ると
   * 復習の実入りが画面のどこにも出ない。
   */
  function notifyReviewReward(res, lessonId, taskId, unlockedItems, cafeBefore, onScreen) {
    unlockedItems = unlockedItems || [];
    var cafeAfter = cafeLevelSnapshot();
    // コインの入らない回でも、次の店の工事が進んだなら知らせる
    if (!res.cafeAward || !(res.cafeAward.cash > 0 || (res.cafeAward.itemEvents || []).length)) {
      if (unlockedItems.length && !(onScreen && showUnlockedItemsInPanel(taskId, unlockedItems))) {
        showUnlockedItemsNotification(unlockedItems);
      }
      return;
    }
    var lesson = findLesson(lessonId);
    var task = lesson && findTask(lesson, taskId);
    var label = lesson ? lesson.title : '';
    if (task && lesson && lesson.taskCount > 1) { label += '（' + task.label + '）'; }
    showCafeRewardNotification(res.cafeAward, {
      panelTaskId: onScreen ? taskId : null,
      kicker: '復習の注文',
      title: '思い出せました',
      label: label,
      balance: cafeState().cash,
      levelUp: cafeAfter.level > cafeBefore.level ? { before: cafeBefore, after: cafeAfter } : null,
      unlockedItems: unlockedItems
    });
  }

  // ── 報酬の通知を出すかどうか（設定パネルの「報酬の通知」）──────────────
  // 既定は表示する。localStorage は保存先としてしか使わず、今の値はこの変数が持つ
  // （読むたびに localStorage を見る形にすると、保存できない環境で「書き込み失敗 →
  // 読み直すと元の値 → 画面が変わらない」になる。theme.js と同じ作り）。
  var REWARD_TOAST_KEY = 'jq-reward-toast';
  var rewardToastOn = true;

  (function () {
    var saved = null;
    try { saved = localStorage.getItem(REWARD_TOAST_KEY); } catch (e) { /* 使えなくても既定で動く */ }
    rewardToastOn = saved !== '0';   // 未設定・読めない＝表示する
  })();

  function setRewardToastOn(on) {
    rewardToastOn = !!on;
    try { localStorage.setItem(REWARD_TOAST_KEY, rewardToastOn ? '1' : '0'); }
    catch (e) { /* 保存できなくても、このセッションのあいだは効く */ }
  }

  /**
   * 金額を主役にした報酬通知。問題文を隠しすぎない短さで出し、ホバー中は時間を止める。
   *
   * 章クリアもこの1枚に載せる（以前は全画面のお祝いで手が止まっていた）。クリア直後は
   * 模範解答を見たりその場に残りたいことがあるので、画面は塞がず、次の章へ進むかどうかも
   * 自分で選べるようにしている。
   *
   * <b>問題を通したときの報酬は、ここでは出さない</b>（2026-12・利用者の指摘「右上の通知と
   * 判の横の両方にコインが出て、どちらを見ればいいか分かりにくい」）。options.panelTaskId を
   * 渡すと、金額は採点結果の1枚（showRewardInPanel）だけに出す。右上に残るのは、その1枚が
   * 無い確認クイズの報酬と、「次の章へ進む」を持つ章クリアである。
   */
  function showCafeRewardNotification(award, options) {
    options = options || {};
    var unlockedItems = options.unlockedItems || [];
    var events = (award.itemEvents || []).slice();
    var chapter = options.chapterCleared
      ? {
        number: options.chapterNumber,
        title: options.chapterTitle || '',
        partTitle: options.partTitle || '',
        bonusCash: Number(options.chapterBonusCash || 0),
        brandBefore: Number(options.brandBefore || 0),
        brandAfter: Number(options.brandAfter || 0),
        next: options.next || null
      }
      : null;
    var notification = {
      type: 'reward',
      kicker: options.kicker || 'Java Café',
      title: options.title || '報酬を獲得',
      label: options.label || '',
      cash: Number(award.cash || 0),
      baseCash: Number(award.baseCash || 0),
      startCash: Number(award.startCash || 0),
      steps: award.steps || [],
      cups: Number(award.cups || 0),
      balance: Number(options.balance || 0),
      newStar: !!options.newStar,
      chapter: chapter,
      levelUp: options.levelUp || null,
      unlockedItems: unlockedItems,
      events: events,
      // 章クリアは節目なので自動では消さない（0=時間で消さない）。それ以外は基本4.5秒、
      // 補足が多い通知は最大7.5秒まで延ばす。読みたいときはホバーで止まる。
      duration: chapter
        ? 0
        : Math.min(7500, 4500 + (events.length + unlockedItems.length) * 550 + (options.levelUp ? 900 : 0))
    };
    // 消えたあとに読み返せるよう、出すのと同じ場所で控えも取る（→ コインの獲得履歴）
    recordCoinLog({
      kicker: notification.kicker,
      label: notification.label,
      cash: notification.cash,
      cups: notification.cups,
      newStar: notification.newStar,
      chapter: notification.chapter,
      events: events.concat(unlockedItems.map(function (item) {
        return '✨ アイテム解放：' + item.name;
      }))
    });
    if (options.panelTaskId && showRewardInPanel(options.panelTaskId, notification)) {
      if (chapter) {
        showChapterClearNotification({
          number: chapter.number,
          title: chapter.title,
          partTitle: chapter.partTitle,
          brandBefore: chapter.brandBefore,
          brandAfter: chapter.brandAfter,
          next: chapter.next
        });
      }
      return;
    }
    // 設定で切れるのは「その場に出す通知」だけ。控えは必ず残す（消しても 📒 で読み返せる）。
    // 章クリアはこの1枚にしか「次の章へ進む」導線が無いので、切っていても出す。
    if (!rewardToastOn && !chapter) {
      if (unlockedItems.length) { showUnlockedItemsNotification(unlockedItems); }
      return;
    }
    enqueueNotification(notification);
  }

  /** 新しく解放されたスペシャルアイテムを知らせる1行。 */
  function unlockedItemText(item) {
    return '✨ スペシャルアイテム「' + item.name + '」が解放されました（カフェ → アイテム）';
  }

  /**
   * 受け取った報酬を、合格の1枚（passPanelHtml）の見出しの下へ書き足す。
   *
   * @return 書き足せたら true。1枚が画面に無ければ false（呼び出し側が右上の通知で出す）
   */
  function showRewardInPanel(taskId, notification) {
    var copy = document.querySelector('#result-' + taskId + ' .pass-panel .pass-copy');
    if (!copy) { return false; }
    var amounts = [];
    if (notification.cash > 0) {
      amounts.push('<span class="pass-coins" title="正確な獲得 ' + numberText(notification.cash) + 'コイン">'
        + '<b class="reward-count">+' + cafeNumberText(notification.cash) + '</b>コイン</span>');
    }
    if (notification.newStar) { amounts.push('<span>★ +1</span>'); }
    if (notification.cups > 0) {
      amounts.push('<span>コーヒー +' + cafeNumberText(notification.cups) + '杯</span>');
    }
    var lines = [];
    var ratio = rewardRatio(notification);
    // この回だけの倍率があるときは、札と「あわせて×N倍」が内訳になる。2つの倍率を並べない
    if (ratio >= 1.15 && !notification.steps.length) { lines.push({ text: '基本 ' + cafeNumberText(notification.baseCash) + ' × 総合 ' + ratioText(ratio) }); }
    if (notification.chapter && notification.chapter.bonusCash > 0 && !notification.steps.length) {
      lines.push({ text: 'うち章制覇ボーナス +' + cafeNumberText(notification.chapter.bonusCash) + 'コイン' });
    }
    rewardPlainEvents(notification).forEach(function (ev) { lines.push({ text: ev }); });
    if (notification.levelUp) { lines.push({ text: '店構えが成長しました　' + levelUpText(notification.levelUp) }); }
    (notification.unlockedItems || []).forEach(function (item) {
      lines.push({ text: unlockedItemText(item), unlock: true });
    });
    copy.insertAdjacentHTML('beforeend',
      (amounts.length ? '<div class="pass-reward">' + amounts.join('') + '</div>' : '') + rewardStepsHtml(notification)
      + (lines.length ? '<ul class="pass-reward-notes">' + lines.map(function (line) {
        return '<li' + (line.unlock ? ' class="pass-reward-unlock"' : '') + '>' + esc(line.text) + '</li>';
      }).join('') + '</ul>' : ''));
    // 判が押し終わってから、倍率を押し始める
    playReward(copy.closest('.pass-panel'), notification, 420);
    return true;
  }

  /** 札になった倍率を除いた、文章で出す効果。同じことを札と文章で2回言わない。 */
  function rewardPlainEvents(notification) {
    return notification.events.filter(function (ev) {
      return !notification.steps.some(function (step) { return step.event === ev; });
    });
  }

  /** この回だけ掛かった倍率の合計。章制覇と重なった回は、大きいほう。 */
  function rewardBoost(notification) {
    var best = 1;
    var now = 1;
    notification.steps.forEach(function (step) {
      now = step.times > 0 ? now * step.times : 1;
      best = Math.max(best, now);
    });
    return best;
  }

  /** 演出の強さ。0=倍率なし、1=札を押すだけ、2=コインが跳ねる、3=紙が光る。 */
  function rewardHeat(notification) {
    if (!notification.steps.length) { return 0; }
    var boost = rewardBoost(notification);
    return boost >= 60 ? 3 : (boost >= 10 ? 2 : 1);
  }

  /** 倍率1つにつき1枚の札と、2つ以上重なったときの「あわせて×N倍」。 */
  function rewardStepsHtml(notification) {
    var steps = notification.steps;
    if (!steps.length) { return ''; }
    var added = steps.some(function (step) { return !(step.times > 0); });
    return '<div class="reward-steps">' + steps.map(function (step, i) {
      var before = i ? steps[i - 1].cash : notification.startCash;
      var hot = /大当たり|連鎖|同時発動/.test(step.name);
      return '<span class="reward-step' + (hot ? ' is-hot' : '') + '">' + esc(step.name) + '<b>'
        + (step.times > 0
          ? '×' + step.times.toLocaleString('ja-JP', { maximumFractionDigits: 2 })
          : '+' + cafeNumberText(step.cash - before)) + '</b></span>';
    }).join('')
      + (steps.length > 1 && !added
        ? '<strong class="reward-total">あわせて ' + ratioText(rewardBoost(notification)) + '</strong>' : '')
      + '</div>';
  }

  /**
   * 倍率の札を1枚ずつ押しながら、金額をそのつど増やす。
   *
   * 中身はすべて置いてから始めるので、途中で枠の高さは変わらない。全体で2.5秒ほどに収め、
   * 札が多い回は1枚あたりを短くする。「次へ」はいつでも押せて、枠を押せばすぐ最後の額になる。
   * 動きを減らす設定と、別のタブを見ている間は、最初から最後の額を出す。
   */
  function playReward(host, notification, delay) {
    var steps = notification.steps;
    var count = host && host.querySelector('.reward-count');
    if (!count || !steps.length || document.hidden
        || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { return; }
    var chips = host.querySelectorAll('.reward-step');
    var finalText = count.textContent;
    var beat = Math.min(430, 1900 / steps.length);
    var shown = 0;
    var start = null;
    var done = false;
    // 額が短いあいだ、右の★や杯数が左へ寄らないようにする
    count.parentNode.style.minWidth = Math.ceil(count.parentNode.getBoundingClientRect().width) + 'px';
    count.textContent = '+' + cafeNumberText(notification.startCash);
    host.classList.add('is-counting');
    host.addEventListener('pointerdown', finish);
    requestAnimationFrame(tick);

    function tick(now) {
      if (done) { return; }
      if (!count.isConnected) { finish(); return; }
      if (start === null) { start = now; }
      var time = now - start - delay;
      while (shown < steps.length && time >= shown * beat) {
        chips[shown].classList.add('on');
        count.classList.remove('bump');
        void count.offsetWidth;   // 続けて掛かったときも、弾む動きを最初からやり直す
        count.classList.add('bump');
        shown++;
      }
      if (shown) {
        var from = shown > 1 ? steps[shown - 2].cash : notification.startCash;
        var to = steps[shown - 1].cash;
        var rate = Math.min(1, (time - (shown - 1) * beat) / (beat * 0.7));
        if (rate >= 1 && shown === steps.length) { finish(); return; }
        // 掛け算なので、額ではなく桁が同じ速さで進むように増やす
        count.textContent = '+' + cafeNumberText(
          Math.round(from > 0 ? from * Math.pow(to / from, rate) : to * rate));
      }
      requestAnimationFrame(tick);
    }

    function finish() {
      if (done) { return; }
      done = true;
      host.removeEventListener('pointerdown', finish);
      if (!count.isConnected) { return; }   // 右上の枠は使い回すので、次の通知には触らない
      count.textContent = finalText;
      count.parentNode.style.minWidth = '';
      host.classList.remove('is-counting');
      var heat = rewardHeat(notification);
      host.classList.add('reward-heat-' + heat);
      if (heat >= 2) { burstCoins(count, heat === 3 ? 26 : 12); }
    }
  }

  /** 金額の所からコインが跳ねる。枠の外へは出ない。 */
  function burstCoins(count, amount) {
    var burst = document.createElement('span');
    burst.className = 'reward-burst';
    burst.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < amount; i++) {
      var coin = document.createElement('i');
      var angle = (-160 + 140 * Math.random()) * Math.PI / 180;
      var far = 50 + Math.random() * 90;
      coin.style.setProperty('--dx', Math.round(Math.cos(angle) * far * 1.6) + 'px');
      coin.style.setProperty('--dy', Math.round(Math.sin(angle) * far * 0.7) + 'px');
      coin.style.animationDelay = Math.round(Math.random() * 140) + 'ms';
      burst.appendChild(coin);
    }
    count.parentNode.appendChild(burst);
    setTimeout(function () { burst.remove(); }, 1400);
  }

  /** 報酬コインが0の回でも、新しく解放されたアイテムがあれば合格の1枚へ書き足す。 */
  function showUnlockedItemsInPanel(taskId, items) {
    var copy = document.querySelector('#result-' + taskId + ' .pass-panel .pass-copy');
    if (!copy || !items || !items.length) { return false; }
    copy.insertAdjacentHTML('beforeend',
      '<ul class="pass-reward-notes">' + items.map(function (item) {
        return '<li class="pass-reward-unlock">' + esc(unlockedItemText(item)) + '</li>';
      }).join('') + '</ul>');
    return true;
  }

  /**
   * 新しく解放されたスペシャルアイテムを知らせる通知。
   * 学習の流れを邪魔しないよう文字の案内だけにし、連続の買い物通知では上書きされない。
   */
  function showUnlockedItemsNotification(items) {
    if (!items || !items.length) { return; }
    enqueueNotification({
      type: 'unlock',
      items: items.map(function (item) {
        return { name: item.name, emoji: item.emoji || '✨', unlockNote: item.unlockNote || '' };
      }),
      duration: Math.min(7500, 5200 + items.length * 700)
    });
  }

  /** 基本の額に対して、実際に受け取った額が何倍か（増えていなければ1）。 */
  function rewardRatio(notification) {
    return (notification.baseCash > 0 && notification.cash > notification.baseCash)
      ? (notification.cash / notification.baseCash) : 1;
  }

  function ratioText(ratio) {
    return '×' + ratio.toLocaleString('ja-JP', { maximumFractionDigits: 1 }) + '倍！';
  }

  function levelUpText(levelUp) {
    return 'Lv.' + numberText(levelUp.before.level) + ' ' + levelUp.before.title
      + ' → Lv.' + numberText(levelUp.after.level) + ' ' + levelUp.after.title;
  }

  /**
   * 金額の無い章クリアのカード。クイズで章が終わった回と、問題で章が終わった回に出す。
   *
   * <p>報酬（★・コイン・章制覇ボーナス）は、前者では問題側で払い終えていて、後者では
   * 採点結果の1枚に出ているので、金額は出さない。
   * それでも**問題で終わったときと同じ見た目**にするのは、お祝いと「次の章へ進む」の導線が
   * 経路によって消えるのを避けるため（2026-08-27・利用者の指摘「クイズで全部終わったときは
   * 演出が出ない」）。以前は1行の短い通知だけで、5秒で消え、次への導線も無かった。</p>
   *
   * <p>「終えた」と言うのは見出しの1回だけ（2026-12・利用者の指摘「情報が重複しているし
   * 文字も小さい」）。以前は「章クリア」「この章を終えました」「第2章クリア！」
   * 「…をすべて終えました」と4回言っていて、肝心の増えたものが小さい字で埋もれていた。</p>
   *
   * <p>コインの獲得履歴（📒）へは、ここでは記録しない（問題で終わった回は、呼び出し側の
   * showCafeRewardNotification が記録し終えている）。</p>
   */
  function showChapterClearNotification(options) {
    enqueueNotification({
      type: 'clear',
      chapter: {
        number: options.number,
        title: options.title || '',
        partTitle: options.partTitle || '',
        brandBefore: Number(options.brandBefore || 0),
        brandAfter: Number(options.brandAfter || 0),
        next: options.next || null
      },
      // 章クリアは節目なので時間では消さない（画面を移れば閉じる → render）
      duration: 0
    });
  }

  /**
   * 復習セットを終えて復習ホームへ戻ったときのまとめ通知。
   *
   * <p>1問ずつの報酬は採点結果の枠に出るが、セットの最後に「セットの結果へ →」を押しても
   * 復習ホームへ戻るだけだと区切りや達成感が薄い。セット全体で何問解いて何コイン獲得したかを
   * 1枚の通知にまとめて出す。</p>
   *
   * <p>コインの獲得履歴（📒）へはここでは記録しない（各問題を解いた時点で
   * showCafeRewardNotification が1問ずつ記録済みなので、重ねると二重になる）。</p>
   */
  function showReviewSummaryNotification(session, setNumber) {
    var totalTasks = Array.isArray(session.queue) ? session.queue.length : 0;
    var clearedTasks = Number(session.cleared || 0);
    var totalQuizzes = Array.isArray(session.quizQueue) ? session.quizQueue.length : 0;
    var quizAnswers = session.quizAnswers || {};
    var answeredQuizzes = 0;
    var correctQuizzes = 0;
    Object.keys(quizAnswers).forEach(function (key) {
      var ans = quizAnswers[key];
      if (!ans) { return; }
      answeredQuizzes++;
      if (ans.correct) { correctQuizzes++; }
    });
    var totalItems = totalTasks + totalQuizzes;
    var solvedCount = clearedTasks + answeredQuizzes;
    var earnedCash = Number(session.earnedCash || 0);
    var empty = solvedCount === 0 && earnedCash <= 0;
    var perfect = totalItems > 0 && clearedTasks >= totalTasks && correctQuizzes >= totalQuizzes;

    var kicker = empty
      ? '復習セット終了'
      : (setNumber > 1 ? '復習 ' + numberText(setNumber) + 'セット目 完了' : '復習セット完了');
    var title;
    if (empty) {
      title = '解いた項目はありませんでした';
    } else if (perfect) {
      title = '全' + numberText(totalItems) + '問クリア！';
    } else if (totalItems > 0) {
      title = numberText(solvedCount) + ' / ' + numberText(totalItems) + '問 解きました！';
    } else {
      title = '復習セットを終えました';
    }

    enqueueNotification({
      type: 'review-summary',
      kicker: kicker,
      title: title,
      perfect: perfect,
      empty: empty,
      totalTasks: totalTasks,
      clearedTasks: clearedTasks,
      totalQuizzes: totalQuizzes,
      answeredQuizzes: answeredQuizzes,
      correctQuizzes: correctQuizzes,
      cash: earnedCash,
      balance: cafeState().cash,
      duration: empty ? 5000 : 8000
    });
  }

  /** 従来の短い操作結果も同じ右上通知へ送り、同時発生時の上書きを防ぐ。 */
  function toast(message) {
    enqueueNotification({ type: 'message', message: String(message), duration: 5000 });
  }

  /**
   * カフェの買い物の結果。続けて買ったときは最後の1件だけを出す。
   * 全部を順番に出すと、あとの大事な通知（報酬など）が何十秒も待たされるため。
   * was は買う前のカフェの状態。いまと比べて、買ったことで上がった効果を並べる。effect は、数字に出ない効果の説明。
   */
  function shopToast(message, was, effect) {
    var gains = cafeGains(was, cafeState());
    notificationQueue = notificationQueue.filter(function (each) { return !each.shop; });
    var last = activeNotification && activeNotification.shop;
    enqueueNotification({ type: 'message', message: String(message), effect: effect || '', gains: gains,
      duration: 5000, shop: true });
    if (last) { dismissNotification(); }
  }

  /**
   * セットボーナスを達成したとき専用のお祝い通知。
   * 連続購入の shopToast とは別枠（shop: false）にするので、続けて別の設備を買っても上書きされない。
   */
  function showSynergyAchievedNotification(upgrade, was, achieved) {
    var gains = cafeGains(was, cafeState());
    notificationQueue = notificationQueue.filter(function (each) { return !each.shop; });
    var lastShop = activeNotification && activeNotification.shop;
    enqueueNotification({
      type: 'synergy',
      rank: achieved.rank,
      before: achieved.before,
      after: achieved.after,
      message: upgrade.emoji + ' 「' + upgrade.name + '」を導入しました',
      gains: gains,
      duration: 6500
    });
    if (lastShop) { dismissNotification(); }
  }

  /** 買う前と買ったあとを比べて、上がった効果だけを返す（{ label, before, after, percent }）。 */
  function cafeGains(was, now) {
    function plusPercent(value) { return '+' + numberText(value) + '%'; }
    function trophy(cafe) {   // 生涯学習トロフィーは、アイテムの数だけ学習報酬を増やす
      var owned = (cafe.items || []).filter(function (item) { return item.owned; });
      return owned.reduce(function (sum, item) {
        return sum + (item.effects || []).filter(function (e) { return e.type === 'item_count_bonus'; })
          .reduce(function (total, e) { return total + e.value * owned.length; }, 0);
      }, 0);
    }
    var gains = [];
    function add(label, before, after, text, percent) {
      before = Number(before || 0);
      after = Number(after || 0);
      if (after <= before) { return; }
      var up = percent && before > 0 ? (after / before - 1) * 100 : 0;
      gains.push({ label: label, before: before > 0 ? text(before) : 'なし', after: text(after),
        percent: up >= 0.1 ? '+' + up.toLocaleString('ja-JP', { maximumFractionDigits: up < 10 ? 1 : 0 }) + '%' : '' });
    }
    add('注文売上', was.salesBonusPercent, now.salesBonusPercent, plusPercent);
    add('1回の杯数', was.extraCups, now.extraCups, function (value) { return '+' + numberText(value) + '杯'; });
    add('章ボーナス', was.chapterBonusPercent, now.chapterBonusPercent, plusPercent);
    add('正解チップ', was.quizTipPercent, now.quizTipPercent, plusPercent);
    add('復習報酬', was.reviewBonusPercent, now.reviewBonusPercent, plusPercent);
    add('セットボーナス', synergyPercent(was.synergyMultiplierBasisPoints), synergyPercent(now.synergyMultiplierBasisPoints), plusPercent);
    add('居心地', was.comfortPercent, now.comfortPercent, plusPercent);
    add('店舗数', was.storeCount, now.storeCount, function (value) { return numberText(value) + '店舗'; });
    add('投資の上乗せ', was.investmentBonusPercent, now.investmentBonusPercent, plusPercent);
    add('トロフィーの上乗せ', trophy(was), trophy(now), plusPercent);
    add('1問売上', was.nextOrderCash, now.nextOrderCash, cafeNumberText, true);
    // 自動売上はふだんの1問の売上に比例し、それは1問売上に比例する。同じ伸びを並べないよう、いちばん元の1つだけを出す
    if (now.nextOrderCash === was.nextOrderCash) {
      if (now.usualTaskCash > was.usualTaskCash) {
        add('ふだんの1問の売上', was.usualTaskCash, now.usualTaskCash, cafeNumberText, true);
      } else {
        add('自動売上 / 分', was.passiveCashPerMinute, now.passiveCashPerMinute, cafeNumberText, true);
      }
    }
    return gains;
  }

  function enqueueNotification(notification) {
    notificationQueue.push(notification);
    // 自動で消さない通知（章クリア）が出たままだと後続がいつまでも待たされる。次が来たら譲る。
    if (activeNotification && !activeNotification.duration) { dismissNotification(); }
    showNextNotification();
  }

  function showNextNotification() {
    if (activeNotification || !notificationQueue.length) { return; }
    activeNotification = notificationQueue.shift();
    notificationRemainingMs = activeNotification.duration;
    renderNotification(activeNotification);

    var el = document.getElementById('toast');
    // classを付ける前の位置を確定し、右から入る動きを毎回発生させる。
    void el.offsetWidth;
    el.classList.add('show');
    if (activeNotification.type === 'reward') { playReward(el, activeNotification, 320); }
    startNotificationTimer();
  }

  /** 章クリアで増えたもの。学習者に効く「これから何%増えるか」を主役にし、倍率は内訳として添える。 */
  function chapterGainHtml(chapter) {
    var gain = brandGainPercentText(chapter.brandBefore, chapter.brandAfter);
    if (!gain) { return ''; }
    return '<div class="toast-chapter-gain"><span>これからもらえるコイン</span>'
      + '<b>+' + gain + '%</b>'
      + '<small>ブランド倍率 ×' + multiplierText(chapter.brandBefore)
      + ' → ×' + multiplierText(chapter.brandAfter) + '</small></div>';
  }

  /** 章クリアで編も終わったときの1行。 */
  function partDoneHtml(chapter) {
    return chapter.partTitle ? '<p class="toast-part-done">' + esc(chapter.partTitle) + 'を制覇！</p>' : '';
  }

  /** 「次の章へ進む」。最後の章では行き先が無いので出さない。ルートを走り終えた回も、行き先はお祝いの画面が持つ。 */
  function chapterNextHtml(chapter) {
    return chapter && chapter.next
      ? '<div class="toast-actions"><button class="primary-btn toast-action" type="button"'
        + ' data-role="next">次の章へ進む</button></div>'
      : '';
  }

  /** 買い物や達成で上がった効果の「前 → 後」一覧。 */
  function toastGainsHtml(gains) {
    if (!gains || !gains.length) { return ''; }
    return '<dl class="toast-gains">' + gains.map(function (gain) {
      return '<div><dt>' + esc(gain.label) + '</dt><dd>' + esc(gain.before) + ' → <b>' + esc(gain.after) + '</b>'
        + (gain.percent ? '<em>' + esc(gain.percent) + '</em>' : '') + '</dd></div>';
    }).join('') + '</dl>';
  }

  function renderNotification(notification) {
    var el = document.getElementById('toast');
    var ratio = rewardRatio(notification);
    // 持っている品でいつも掛かる倍率では光らせない。毎回光ると、本当に当たった回が分からなくなる
    var isJackpot = notification.type === 'reward' && (
      rewardBoost(notification) >= 4
      || notification.events.some(function (ev) { return ev.indexOf('突破！') >= 0; })
    );
    var isPerfectReview = notification.type === 'review-summary' && !!notification.perfect;
    el.className = 'toast toast-' + notification.type
      + (isJackpot ? ' toast-jackpot' : '')
      + (isPerfectReview ? ' toast-review-perfect' : '');
    if (notification.type === 'reward') {
      var stats = [];
      if (notification.newStar) {
        stats.push('<div class="toast-stat"><span aria-hidden="true">★</span>'
          + '<small>スター</small><b>+1</b></div>');
      }
      if (notification.cups > 0) {
        stats.push('<div class="toast-stat"><span aria-hidden="true">☕</span>'
          + '<small>提供したコーヒー</small><b>+' + cafeNumberText(notification.cups) + '杯</b></div>');
      }
      var chapter = notification.chapter;
      var chapterHtml = chapter
        ? '<div class="toast-chapter"><strong>第' + numberText(chapter.number) + '章クリア！</strong>'
          + '<span>' + esc(chapter.title) + '</span>' + partDoneHtml(chapter)
          + (chapter.bonusCash > 0
            ? '<span>うち章制覇ボーナス <b>+' + cafeNumberText(chapter.bonusCash) + 'コイン</b></span>' : '')
          + chapterGainHtml(chapter) + '</div>'
        : '';
      var levelHtml = notification.levelUp
        ? '<div class="toast-level-up"><span>店構えが成長しました</span><b>'
          + esc(levelUpText(notification.levelUp)) + '</b></div>'
        : '';
      var unlockedList = notification.unlockedItems || [];
      var unlockedHtml = unlockedList.length
        ? '<div class="toast-unlocked-items"><span>✨ スペシャルアイテム解放</span>'
          + unlockedList.map(function (item) {
            return '<b>' + esc((item.emoji || '✨') + ' 「' + item.name + '」') + '</b>';
          }).join('')
          + '<small>カフェの「アイテム」から獲得できます</small></div>'
        : '';
      var plainEvents = rewardPlainEvents(notification);
      var eventsHtml = plainEvents.length
        ? '<div class="toast-events">' + plainEvents.map(function (event) {
          return '<span>' + esc(event) + '</span>';
        }).join('') + '</div>'
        : '';
      var multiplierHtml = ratio >= 1.15 && !notification.steps.length
        ? '<div class="toast-multiplier">基本 ' + cafeNumberText(notification.baseCash)
          + ' × <b>総合 ' + ratioText(ratio) + '</b></div>'
        : '';
      var moneyHtml = '<div class="toast-earned" title="正確な獲得 ' + numberText(notification.cash) + 'コイン">'
        + '<span class="toast-earned-icon" aria-hidden="true">' + (isJackpot ? '💥' : '🪙') + '</span>'
        + '<div><small>獲得コイン</small><strong><b class="reward-count" aria-hidden="true">+'
        + cafeNumberText(notification.cash) + '</b><span class="sr-only">+' + cafeNumberText(notification.cash)
        + '</span><span>コイン</span></strong>' + multiplierHtml + '</div></div>'
        + rewardStepsHtml(notification)
        + (stats.length ? '<div class="toast-stats">' + stats.join('') + '</div>' : '');
      var balanceHtml = '<div class="toast-balance" title="正確な残高 ' + numberText(notification.balance) + 'コイン">'
        + '<span>現在の残高</span><b>' + cafeNumberText(notification.balance) + 'コイン</b></div>';
      el.innerHTML = '<div class="toast-head">'
        + '<div class="toast-title"><small>' + esc(notification.kicker)
        + '</small><strong>' + esc(notification.title) + '</strong></div>'
        + toastCloseButtonHtml() + '</div>'
        + (notification.label ? '<p class="toast-label">' + esc(notification.label) + '</p>' : '')
        + moneyHtml
        + chapterHtml + levelHtml + unlockedHtml + eventsHtml
        + balanceHtml
        + chapterNextHtml(chapter);
    } else if (notification.type === 'unlock') {
      var list = notification.items || [];
      var single = list.length === 1 ? list[0] : null;
      el.innerHTML = '<div class="toast-head"><div class="toast-title">'
        + '<small>✨ スペシャルアイテム解放</small>'
        + '<strong>' + (single
          ? esc(single.emoji + ' 「' + single.name + '」')
          : '新しいアイテムが' + numberText(list.length) + '個解放されました') + '</strong>'
        + '</div>' + toastCloseButtonHtml() + '</div>'
        + (single && single.unlockNote
          ? '<p class="toast-unlock-note">達成：' + esc(single.unlockNote) + '</p>' : '')
        + (!single
          ? '<ul class="toast-unlock-list">' + list.map(function (item) {
            return '<li>' + esc(item.emoji) + ' <b>' + esc(item.name) + '</b></li>';
          }).join('') + '</ul>' : '')
        + '<p class="toast-unlock-guide">カフェの「アイテム」から獲得できます</p>';
    } else if (notification.type === 'synergy') {
      el.innerHTML = '<div class="toast-head"><div class="toast-title">'
        + '<small>✦ セットボーナス達成！</small>'
        + '<strong>全5設備が Lv.' + numberText(notification.rank) + ' にそろいました</strong>'
        + '</div>' + toastCloseButtonHtml() + '</div>'
        + '<div class="toast-synergy-gain"><span>すべての売上</span><b>+' + numberText(notification.after) + '%</b>'
        + '<small>' + (notification.before > 0
          ? '+' + numberText(notification.before) + '% → +' + numberText(notification.after) + '% にアップ'
          : 'これから入るすべての売上に掛かります') + '</small></div>'
        + (notification.message ? '<p class="toast-label">' + esc(notification.message) + '</p>' : '')
        + toastGainsHtml(notification.gains);
    } else if (notification.type === 'clear') {
      el.innerHTML = '<div class="toast-head"><div class="toast-title"><strong>第'
        + numberText(notification.chapter.number) + '章クリア！</strong><span>'
        + esc(notification.chapter.title) + '</span></div>' + toastCloseButtonHtml() + '</div>'
        + partDoneHtml(notification.chapter)
        + chapterGainHtml(notification.chapter)
        + chapterNextHtml(notification.chapter);
    } else if (notification.type === 'review-summary') {
      var summaryStats = [];
      if (!notification.empty) {
        if (notification.totalTasks > 0) {
          summaryStats.push('<div class="toast-stat"><span aria-hidden="true">✓</span>'
            + '<small>解いた問題</small><b>' + numberText(notification.clearedTasks)
            + ' / ' + numberText(notification.totalTasks) + '問</b></div>');
        }
        if (notification.totalQuizzes > 0) {
          var quizText = notification.answeredQuizzes === 0
            ? '0 / ' + numberText(notification.totalQuizzes) + '問'
            : notification.answeredQuizzes >= notification.totalQuizzes
              ? numberText(notification.correctQuizzes) + ' / ' + numberText(notification.totalQuizzes) + '問 正解'
              : numberText(notification.answeredQuizzes) + ' / ' + numberText(notification.totalQuizzes)
                + '問（正解 ' + numberText(notification.correctQuizzes) + '問）';
          summaryStats.push('<div class="toast-stat"><span aria-hidden="true">✓</span>'
            + '<small>確認クイズ</small><b>' + quizText + '</b></div>');
        }
      }
      var summaryEarnedHtml = notification.cash > 0
        ? '<div class="toast-earned" title="正確な獲得 ' + numberText(notification.cash) + 'コイン">'
          + '<span class="toast-earned-icon" aria-hidden="true">🪙</span>'
          + '<div><small>合計獲得コイン</small><strong><b>+' + cafeNumberText(notification.cash)
          + '</b><span>コイン</span></strong></div></div>'
        : '';
      var summaryBalanceHtml = notification.cash > 0
        ? '<div class="toast-balance" title="正確な残高 ' + numberText(notification.balance) + 'コイン">'
          + '<span>現在の残高</span><b>' + cafeNumberText(notification.balance) + 'コイン</b></div>'
        : '';
      el.innerHTML = '<div class="toast-head">'
        + '<div class="toast-title"><small>' + esc(notification.kicker)
        + '</small><strong>' + esc(notification.title) + '</strong></div>'
        + toastCloseButtonHtml() + '</div>'
        + summaryEarnedHtml
        + (summaryStats.length ? '<div class="toast-stats">' + summaryStats.join('') + '</div>' : '')
        + summaryBalanceHtml;
    } else if (notification.type === 'sales') {
      el.innerHTML = '<div class="toast-head"><div class="toast-title"><small>' + esc(notification.kicker)
        + '</small><strong>' + esc(notification.title) + '</strong></div>' + toastCloseButtonHtml() + '</div>'
        + '<p class="toast-label">' + esc(notification.label) + '</p>';
    } else {
      el.innerHTML = '<div class="toast-message-body"><span>' + esc(notification.message) + '</span>'
        + toastCloseButtonHtml() + '</div>'
        + (notification.effect ? '<p class="toast-effect">' + esc(notification.effect) + '</p>' : '')
        + toastGainsHtml(notification.gains);
    }
    bindNotificationEvents(el, notification);
  }

  function toastCloseButtonHtml() {
    return '<button class="toast-close" type="button" aria-label="通知を閉じる">×</button>';
  }

  function bindNotificationEvents(el, notification) {
    var close = el.querySelector('.toast-close');
    if (close) { close.addEventListener('click', dismissNotification); }
    var next = el.querySelector('[data-role="next"]');
    if (next) {
      // 行き先は描いた通知から取る（閉じたあとに activeNotification は消えている）
      var target = notification.chapter ? notification.chapter.next : null;
      next.addEventListener('click', function () {
        var chapter = chapterOf(currentId);
        var detour = target && chapter && leavesRoute(currentId, target.lessonId);
        dismissNotification();
        if (detour) { goAfterLesson(chapter.lessons[chapter.lessons.length - 1].id); } else { goToTask(target); }
      });
    }
    // mouseenter だと、指で触れたあとに離れた扱いにならず、止まったまま消えなくなる
    el.onpointerenter = pauseNotificationTimer;
    el.onpointerleave = resumeNotificationTimer;
    el.onfocusin = pauseNotificationTimer;
    el.onfocusout = resumeNotificationTimer;
  }

  function startNotificationTimer() {
    clearTimeout(notificationTimer);
    // 0 は「時間では消さない」。閉じるボタンか、次の通知が来たときだけ消える。
    if (!notificationRemainingMs) { notificationTimer = null; return; }
    notificationStartedAt = Date.now();
    notificationTimer = setTimeout(dismissNotification, notificationRemainingMs);
  }

  function pauseNotificationTimer() {
    if (!activeNotification || !notificationTimer || activeNotification.keepsTime) { return; }
    clearTimeout(notificationTimer);
    notificationTimer = null;
    notificationRemainingMs = Math.max(800,
      notificationRemainingMs - (Date.now() - notificationStartedAt));
  }

  function resumeNotificationTimer() {
    if (activeNotification && !activeNotification.closing && !notificationTimer) {
      startNotificationTimer();
    }
  }

  function dismissNotification() {
    if (!activeNotification || activeNotification.closing) { return; }
    activeNotification.closing = true;
    clearTimeout(notificationTimer);
    notificationTimer = null;
    document.getElementById('toast').classList.remove('show');
    setTimeout(function () {
      activeNotification = null;
      showNextNotification();
    }, 300);
  }

  // ------------------------------------------- コインの獲得履歴（ヘッダのコインを押す）

  /*
   * 報酬の通知は数秒で消える。手を動かしている最中に出るものなので、読む前に消えたり、
   * 次の通知に譲って消えたりする。ヘッダのコイン（🪙）を押せば、いつ・何で・いくら
   * 受け取ったかを新しい順に読み返せるようにしてある。
   *
   * 置き場所は localStorage である。サーバの progress.json が持っているのは残高と累計だけで、
   * 1件ずつの内訳は通知を組み立てるこの画面にしか無い。ここをサーバへ移すと進捗ファイルの形と
   * economyVersion の面倒が増えるいっぽう、読み返すための控えなので、消えても学習の記録は
   * 1つも失われない。だから画面側に置く（＝別のブラウザで開くと履歴は空から始まる）。
   *
   * 使ったコイン（設備・店舗・投資）は入れない。これは出納帳ではなく「獲得の履歴」で、
   * 混ぜると残高の計算に見えてしまう。見出しと末尾の断りでそう分かるようにしてある。
   */

  function loadCoinLog() {
    if (coinLog) { return coinLog; }
    coinLog = [];
    try {
      var saved = JSON.parse(localStorage.getItem(COIN_LOG_KEY) || '[]');
      if (Array.isArray(saved)) {
        coinLog = saved
          .filter(function (entry) { return entry && typeof entry === 'object'; })
          .slice(0, COIN_LOG_LIMIT);
      }
    } catch (e) {
      coinLog = [];   // 壊れていても空から作り直すだけ。学習の記録とは無関係
    }
    return coinLog;
  }

  function saveCoinLog() {
    try { localStorage.setItem(COIN_LOG_KEY, JSON.stringify(coinLog)); }
    catch (e) { /* 保存できなくても、開いている間は読み返せる */ }
  }

  /** 報酬の通知1枚を履歴へ積む。新しいものが先頭。 */
  function recordCoinLog(notification) {
    var log = loadCoinLog();
    log.unshift({
      at: Date.now(),
      reason: notification.kicker || '報酬',
      label: notification.label || '',
      cash: Number(notification.cash || 0),
      cups: Number(notification.cups || 0),
      newStar: !!notification.newStar,
      chapter: notification.chapter ? Number(notification.chapter.number || 0) : 0,
      events: (notification.events || []).slice(0, 4)
    });
    if (log.length > COIN_LOG_LIMIT) { log.length = COIN_LOG_LIMIT; }
    saveCoinLog();
    paintCoinLog();
  }

  /** リセットで残高が0に戻るので、履歴も一緒に捨てる（残っていると勘定が合わない） */
  function clearCoinLog() {
    coinLog = [];
    try { localStorage.removeItem(COIN_LOG_KEY); } catch (e) { /* 同上 */ }
    closeCoinLog();
  }

  /**
   * 1日の区切り（時）。<b>0時ではなく午前4時で切る</b>ので、深夜0〜3時台の学習は
   * 前日ぶんとして数える。
   *
   * 数字はサーバから受け取る（`LearningDay.START_HOUR` → /api/state の dayStartHour）。
   * 画面にも書くと片方だけ動いて「今日」が食い違うため、ここは読むだけにする。
   * 既定の4は、状態を受け取る前に呼ばれたときの受け皿である。
   */
  function dayStartHour() {
    var hour = state && state.progress ? Number(state.progress.dayStartHour) : NaN;
    return isNaN(hour) ? 4 : hour;
  }

  /**
   * 「今日ぶん」を数えるための日付の鍵。
   *
   * 区切りぶん戻してから年月日を読む。こうすると 8/22 の 2:30 は 8/21 の鍵になり、
   * 前の晩に受け取ったぶんと同じ「今日」に入る（連続日数・復習の期限と同じ境目）。
   */
  function coinLogDayKey(date) {
    var shifted = new Date(date.getTime() - dayStartHour() * 3600000);
    return shifted.getFullYear() + '-' + shifted.getMonth() + '-' + shifted.getDate();
  }

  /**
   * 時刻の見せ方。日付を毎行に出すと、その日のうちに何度も受け取る使い方では
   * 同じ日付が並ぶだけで読みにくい。今日と昨日は言葉にして、それより前だけ日付を出す。
   *
   * <b>「今日」も区切り（午前4時）で数える。</b>時刻そのものは時計どおりに出すので、
   * 朝4時を過ぎてから開くと、その晩の 2:30 のぶんは「昨日 2:30」と出る。
   * 昨日を暦の日付から作らないのは、区切りをまたぐと1日ずれるためである。
   */
  function coinLogTimeText(at) {
    var when = new Date(Number(at) || 0);
    if (!Number(at) || isNaN(when.getTime())) { return '時刻不明'; }
    var hm = when.getHours() + ':' + ('0' + when.getMinutes()).slice(-2);
    var now = new Date();
    if (coinLogDayKey(when) === coinLogDayKey(now)) { return '今日 ' + hm; }
    var yesterday = new Date(now.getTime() - 86400000);
    if (coinLogDayKey(when) === coinLogDayKey(yesterday)) { return '昨日 ' + hm; }
    return (when.getMonth() + 1) + '/' + when.getDate() + ' ' + hm;
  }

  function coinLogHtml() {
    var log = loadCoinLog();
    var today = coinLogDayKey(new Date());
    var todayCash = log.reduce(function (sum, entry) {
      return coinLogDayKey(new Date(Number(entry.at) || 0)) === today
        ? sum + Number(entry.cash || 0)
        : sum;
    }, 0);

    var items = log.map(function (entry) {
      var marks = [];
      if (entry.newStar) { marks.push('★ +1'); }
      if (Number(entry.cups) > 0) { marks.push('☕ +' + cafeNumberText(entry.cups) + '杯'); }
      var chapterMark = Number(entry.chapter) > 0
        ? '<span class="coin-log-mark chapter">第' + numberText(entry.chapter) + '章クリア</span>'
        : '';
      var events = (entry.events || []).map(function (event) {
        return '<span>' + esc(String(event)) + '</span>';
      }).join('');
      return '<li class="coin-log-item">'
        + '<div class="coin-log-line">'
        + '<span class="coin-log-when">' + esc(coinLogTimeText(entry.at)) + '</span>'
        + '<b class="coin-log-cash">+' + cafeNumberText(entry.cash) + 'コイン</b>'
        + '</div>'
        + '<div class="coin-log-reason">' + esc(entry.reason || '報酬') + '</div>'
        + (entry.label ? '<p class="coin-log-label">' + esc(entry.label) + '</p>' : '')
        + (marks.length || chapterMark
          ? '<div class="coin-log-marks">'
            + marks.map(function (mark) {
              return '<span class="coin-log-mark">' + esc(mark) + '</span>';
            }).join('') + chapterMark + '</div>'
          : '')
        + (events ? '<div class="coin-log-events">' + events + '</div>' : '')
        + '</li>';
    }).join('');

    return '<div class="coin-log-top">'
      + '<div class="coin-log-title"><small>Java Café</small>'
      + '<strong>コインの獲得履歴</strong></div>'
      + '<button class="coin-log-close" type="button" data-role="close"'
      + ' aria-label="履歴を閉じる">×</button></div>'
      + '<div class="coin-log-sum">'
      + '<div class="coin-log-sum-cell today"><small>今日の獲得</small><b>+'
      + cafeNumberText(todayCash) + 'コイン</b></div>'
      + '<div class="coin-log-sum-cell"><small>現在の残高</small><b>'
      + cafeNumberText(cafeState().cash) + 'コイン</b></div>'
      + '</div>'
      + (log.length
        ? '<ul class="coin-log-list">' + items + '</ul>'
        : '<p class="coin-log-empty">まだ記録がありません。</p>')
      + '<p class="coin-log-note">新しい順に' + numberText(COIN_LOG_LIMIT)
      + '件まで。使ったコインは含みません。</p>';
  }

  /** 開いている履歴を描き直す。閉じているときは何もしない。 */
  function paintCoinLog() {
    var pop = document.getElementById('coinLog');
    if (!pop || pop.hidden) { return; }
    // 開いたまま報酬が来ることもある。中に居たフォーカスは描き直しで消えるので戻す。
    var hadFocus = pop.contains(document.activeElement);
    var scroll = pop.querySelector('.coin-log-list');
    var top = scroll ? scroll.scrollTop : 0;
    pop.innerHTML = coinLogHtml();
    var list = pop.querySelector('.coin-log-list');
    if (list) { list.scrollTop = top; }
    if (hadFocus) {
      var close = pop.querySelector('[data-role="close"]');
      if (close) { close.focus(); }
    }
  }

  /**
   * 進捗を消した跡に控えだけが残っていたら捨てる。リセットは画面のボタンだけでなく
   * `progress.json` を手で削除する道も案内してある（→ docs/guide.md「進捗のリセット」）ので、
   * clearCoinLog を通らずに残高が0へ戻ることがある。累計獲得が0なら1コインも受け取っていない
   * 進捗ということなので、履歴が残っていればそれは前の進捗のものである。
   */
  function dropStaleCoinLog() {
    if (Number(cafeState().lifetimeCash || 0) > 0 || !loadCoinLog().length) { return; }
    clearCoinLog();
  }

  function closeCoinLog() {
    var pop = document.getElementById('coinLog');
    var btn = document.getElementById('statCafe');
    if (pop) { pop.hidden = true; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); }
  }

  /**
   * ヘッダのボタンから開く箱（コインの履歴・用語辞典・設定）を、ボタンの真下へ寄せる。
   * 右端をボタンの右端にそろえ、左右どちらも画面の端から最低8pxは空ける。
   * 右端だけを見ていると、右から2つめのボタンの箱がスマートフォンで左へはみ出す。
   */
  function placeUnderButton(pop, btn) {
    var r = btn.getBoundingClientRect();
    var most = window.innerWidth - pop.offsetWidth - 8;
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.left = 'auto';
    pop.style.right = Math.max(8, Math.min(most, Math.round(window.innerWidth - r.right))) + 'px';
  }

  /**
   * ヘッダのコインを押したときの開閉。箱は body 直下にあるので、位置は自分で測って
   * ボタンの真下へ寄せる（{@link placeUnderButton}）。
   */
  function setupCoinLog() {
    var btn = document.getElementById('statCafe');
    var pop = document.getElementById('coinLog');
    if (!btn || !pop) { return; }

    function isOpen() { return !pop.hidden; }

    function place() { placeUnderButton(pop, btn); }

    function open() {
      closeSettings();         // 同じ列から2枚が重なって出ないように
      closeGlossary();
      pop.innerHTML = coinLogHtml();
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      place();
      var close = pop.querySelector('[data-role="close"]');
      if (close) { close.focus(); }
    }

    btn.addEventListener('click', function (e) {
      e.stopPropagation();   // 直後の document クリックで閉じてしまわないように
      if (isOpen()) { closeCoinLog(); } else { open(); }
    });

    pop.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role="close"]') : null;
      if (!hit) { return; }
      closeCoinLog();
      btn.focus();
    });

    // 外側クリックと Esc で閉じる。中の一覧をスクロールしても閉じないよう、箱の中は除く。
    document.addEventListener('click', function (e) {
      if (isOpen() && !pop.contains(e.target) && !btn.contains(e.target)) { closeCoinLog(); }
    });
    document.addEventListener('keydown', function (e) {
      if (!isOpen() || e.key !== 'Escape') { return; }
      e.preventDefault();
      closeCoinLog();
      btn.focus();
    });
    window.addEventListener('resize', function () { if (isOpen()) { place(); } });
  }

  /**
   * 章クリアのお祝いは報酬通知（showCafeRewardNotification）へ移した。画面を塞ぐのは
   * 大きな区切りの2つ、選んだルートの完走と全問制覇だけにする。クリア直後は模範解答を読み返したり、その問題に
   * 残って考え直したりしたいので、進むかどうかを通知の中から選べればそれで足りる。
   *
   * 紙吹雪は章クリアでも降らせる。操作を邪魔しない層（.confetti）に置いてあるので、
   * 降っている間もそのまま画面を触れる。
   */
  function celebrate(res, lessonId) {
    var route = routeJustDone(res, lessonId);
    // 全問制覇は、初めて達成した瞬間だけ祝う（あとで問題が増えて解き終えたときは、章のお祝いだけにする）
    if (thanksDue) {
      showThanksLetter();
    } else if (route) {
      showRouteDone(route);
    } else if (res.chapterCleared) {
      dropConfetti();
    }
  }

  /**
   * 全問制覇した人への手紙。達成した瞬間に1度だけ出す。
   * 章数・問題数はカリキュラムから取る（章を足しても文言が古びないように）。達成したあとで問題が増えてから初めて読む人には、数を出さない。
   */
  function showThanksLetter() {
    thanksDue = false;
    try { localStorage.setItem(THANKS_READ_KEY, '1'); } catch (e) { /* 次にカフェへ入ったとき、もう一度出るだけ */ }
    var site = cafeState().frontier;
    var close = { label: '閉じる', run: function () { /* いまの画面に残る */ } };
    showOverlay(CafeScene.icon('thanks') || '💌', '全問制覇、おめでとうございます！',
      '<p>' + (tasksLeft() ? 'そのとき公開していた問題を、' : '全' + numberText(state.chapters.length) + '章 ' + numberText(state.totalTasks) + '問、')
      + '最後まで解ききりましたね。おつかれさまでした。</p>'
      + '<p>すぐに解けた問題もあれば、何度も考え直した問題もあったと思います。カフェがここまで大きくなったのは、それを1問ずつ解いてくれたおかげです。</p>'
      + '<p>小さな屋台のころから長いあいだ続けてくださって、本当にありがとうございました。</p>'
      + '<p class="letter-sign">Java Café オーナーより</p>'
      + '<div class="letter-gift"><b>この手紙は、お店の棚に飾っておきます</b>これからは、問題に正解するたびに、持っているコインの'
      + numberText(thanksPercent()) + '%をお礼にお渡しします。復習でも大丈夫です（同じ問題は1日1回）。'
      + (site && !site.building ? '<br>新しい星に、次の店も建てられるようになりました。飾りも増えています。' : '') + '</div>',
      site ? [{ label: '次の店を見る', run: function () {
        if (currentView !== 'cafe') { goCafe(); }
        openCafePanel('record');
      } }, close] : [close], true);
  }

  /** この手紙ができる前に全問制覇していた人には、次にカフェへ入ったときに1度だけ出す。 */
  function greetFinisher() {
    var read = null;
    try { read = localStorage.getItem(THANKS_READ_KEY); } catch (e) { read = '1'; }
    if (!cafeState().allCleared || read) { return; }
    setTimeout(function () {
      if (currentView === 'cafe' && !onboardingTour && document.getElementById('overlay').hidden) { showThanksLetter(); }
    }, 1400);
  }

  /**
   * ルートを走り終えたお祝い。自分で選んだ目標の終わりなので、学んだ量を見せ、次の目標を選べるようにする。
   * コインは付けない（ルートは何度でも変えられるので、付けると切り替えるだけで稼げてしまう）。
   */
  function showRouteDone(route) {
    var parts = routeParts(route);
    var tasks = parts.reduce(function (sum, part) {
      return sum + chaptersOfPart(part).reduce(function (count, ch) { return count + ch.taskCount; }, 0);
    }, 0);
    showOverlay('🏁', 'ルート完走！',
      '「' + route.label + '」の' + chapterTotal(parts) + '章 ' + numberText(tasks) + '問を、すべて終えました。'
      + '自分で決めた目標まで、最後までやり切りました。',
      [
        { label: '次のルートを選ぶ', run: function () {
          goHome();
          toggleRouteMenu(true);
        } },
        { label: 'カフェへ行く', run: goCafe },
        { label: '閉じる', run: function () { /* いまの画面に残る */ } }
      ]);
  }

  /** 全画面のお祝い。choices は押せる行き先（先頭が主役）。渡さなければ「閉じる」だけ。letter なら、絵と本文を HTML で受け取る手紙にする。 */
  function showOverlay(emoji, title, body, choices, letter) {
    var overlay = document.getElementById('overlay');
    overlay.classList.toggle('letter', !!letter);
    choices = choices || [{ label: '閉じる', run: function () { /* いまの画面に残る */ } }];
    document.getElementById('overlayEmoji')[letter ? 'innerHTML' : 'textContent'] = emoji;
    document.getElementById('overlayTitle').textContent = title;
    document.getElementById('overlayBody')[letter ? 'innerHTML' : 'textContent'] = body;

    var close = function (choice) {
      overlay.hidden = true;
      setOnboardingBackgroundInert(false);
      choice.run();
    };
    var host = document.getElementById('overlayActions');
    host.innerHTML = '';
    choices.forEach(function (choice, index) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = index ? 'ghost-btn' : 'primary-btn';
      btn.textContent = choice.label;
      btn.addEventListener('click', function () { close(choice); });
      host.appendChild(btn);
    });
    // Esc は、最後に置いた「閉じる」と同じ
    overlay.onkeydown = function (e) {
      if (e.key !== 'Escape') { return; }
      e.preventDefault();
      close(choices[choices.length - 1]);
    };
    setOnboardingBackgroundInert(true);
    overlay.hidden = false;
    host.firstChild.focus({ preventScroll: true });
    dropConfetti();
  }

  function dropConfetti() {
    var host = document.getElementById('confetti');
    clearTimeout(confettiTimer);
    host.innerHTML = '';
    var colors = ['#f4b942', '#e8734a', '#5aa9e6', '#7ad151', '#c77dff'];
    for (var i = 0; i < 60; i++) {
      var p = document.createElement('i');
      p.style.left = Math.random() * 100 + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
      p.style.animationDuration = (1.6 + Math.random() * 1.2).toFixed(2) + 's';
      p.style.transform = 'rotate(' + Math.floor(Math.random() * 360) + 'deg)';
      host.appendChild(p);
    }
    // 降り終わった紙吹雪は片付ける。全画面のお祝いの中ではなく画面全体にかぶせる層に
    // なったので、置きっぱなしにすると次のお祝いまでDOMに残り続ける。
    // 待つ時間は「最も遅い開始(0.6s) + 最も長い落下(2.8s)」より少しだけ長く。
    confettiTimer = setTimeout(function () { host.innerHTML = ''; }, 3600);
  }

  // ------------------------------------------------------------------ 画面遷移

  /**
   * URLのハッシュから、いま表示すべき画面を決める。知らないIDなら学習ホームに落とす。
   *
   * 復習の1問（#review/3-2/1）は、クリア済みの問題だけ受け付ける。手で書いた
   * URLで未クリアの問題が復習として開くと、ひな形で始まって保存もされない画面に
   * なってしまうため、その場合は復習ホームへ落とす。
   *
   * 確認クイズ（#review/1-3/quiz/1）も同じ考えで、<b>一度答えたクイズだけ</b>受け付ける
   * ―― 未回答は初回学習の機会なので、URLから復習として先回りさせない
   * （→ {@link reviewQuizCandidates}）。番号は画面の「Q1」と同じ<b>1から</b>数える。
   * 区切りを `quiz` の1段にしてあるので、問題IDと取り違えることはない
   * （問題IDには `1` や `x1` が来る）。
   */
  function routeFromHash() {
    if (state && state.progress && state.progress.onboardingRequired) {
      return reviewRoute('menu', null, null, null);
    }
    var hash = location.hash.replace(/^#/, '');
    if (hash === 'cafe') { return reviewRoute('cafe', null, null, null); }
    if (hash === 'review') { return reviewRoute('review', null, null, null); }
    if (hash.indexOf('review/') === 0) {
      var parts = hash.substring('review/'.length).split('/');
      var lesson = findLesson(parts[0]);
      if (parts[1] === 'quiz') {
        var index = Number(parts[2]) - 1;
        var quiz = lesson && index >= 0 ? (lesson.quizzes || [])[index] : null;
        var answered = quiz ? (lesson.quizResults || [])[index] : null;
        if (quiz && answered) {
          return reviewRoute('reviewQuiz', parts[0], null, index);
        }
        return reviewRoute('review', null, null, null);
      }
      var task = lesson && parts[1] ? findTask(lesson, parts[1]) : null;
      if (task && task.cleared) {
        return reviewRoute('reviewTask', parts[0], parts[1], null);
      }
      return reviewRoute('review', null, null, null);
    }
    if (hash && findLesson(hash)) { return reviewRoute('lesson', hash, null, null); }
    return reviewRoute('menu', null, null, null);
  }

  /**
   * 現在地の4つ組。`quizIndex` を省いた形を作らないための組み立て役である
   * ―― 省くと {@code undefined} が入り、hashchange の「同じ現在地か」の比較で
   * null と食い違って描き直しが起きなくなる。
   */
  function reviewRoute(view, id, taskId, quizIndex) {
    return { view: view, id: id, taskId: taskId,
             quizIndex: quizIndex == null ? null : quizIndex };
  }

  /**
   * 復習で1項目を解いている画面か。保存を止めるかどうかの判断にも使う。
   *
   * クイズの画面も含める。あちらにコード欄は無いので保存の判断には効かないが、
   * 「復習中か」を2通りに読める形にすると、あとで足した処理がどちらかを落とす。
   */
  function isReviewing() {
    return currentView === 'reviewTask' || currentView === 'reviewQuiz';
  }

  /**
   * 画面を描き替える前に、レッスンで読んでいた位置を控える。
   *
   * 控える相手は currentId ではなく paintedLessonId（いま画面に出ているレッスン）である。
   * ここへ来た時点で currentId はもう行き先を指しているので、currentId で控えると
   * カフェ（null）や移動先のレッスンの位置として覚えてしまう。
   *
   * 覚えるのは直前に離れた1つだけ。別のレッスンを開けば差し替わるので、読み直したくて
   * 開いたレッスンが途中から始まることはない。
   *
   * 併せて「📚 学習」の帰り先も決める。レッスンから直接カフェへ寄り道したときだけ、
   * そのレッスンへ帰す。自分でホームや復習へ移ったのなら、帰り先はホームのままでよい。
   * <b>復習を解いている途中の寄り道も同じように帰す</b>（2026-08-22）。以前は復習の画面が
   * 目印（paintedLessonId）を置いていなかったので、カフェから「📚 学習」を押すと
   * 学習ホームへ出てしまい、解いていたセットまで自分で辿り直すことになっていた。
   */
  function rememberLessonScroll() {
    var painted = paintedLessonId;
    var review = paintedReview;
    paintedLessonId = null;
    paintedReview = null;
    cafeReturnLessonId = painted && currentView === 'cafe' ? painted : null;
    cafeReturnReview = review && currentView === 'cafe' ? review : null;
    if (!painted) { return; }
    keepStepScroll();
    lessonScroll = { lessonId: painted, step: lessonStep, tops: stepScroll };
  }

  /** 現在の画面状態に合わせて描く。 */
  function render() {
    // 全画面はここで必ず畳む。読んでいた位置も戻るので、次の行が正しい値を控えられる。
    leaveTaskFocus();
    // 描き替えると位置が失われるので、中身を差し替える前に控える。
    rememberLessonScroll();
    // 復習セッション（今回の問題とクイズ）は、復習項目を解いている間だけ生きている。
    // ホームやレッスンへ移ったら捨てる。ブラウザの戻るも必ずここを通るので、
    // 捨てる場所を1つにしておくと「無関係な問題で 3 / 4問 と出る」ような
    // 取り残しが起きない。
    var onboarding = !!(state && state.progress && state.progress.onboardingRequired);
    if (onboarding) {
      currentView = 'menu';
      currentId = null;
      reviewTaskId = null;
      reviewQuizIndex = null;
    }
    if (!isReviewing()) { reviewSession = null; reviewInFocus = false; }
    if (currentView !== 'cafe') { cafeTourWanted = false; }   // 始まる前に店を出たら、次に入ったときへ持ち越さない

    // 画面を移ったら、右上の通知は残さない（2026-08-27・利用者の指摘）。
    // 章クリアの通知は自動で消さない作り（`duration` なし。「次の章へ進む」の導線がここにしか
    // 無いため）なので、閉じずに別の画面へ行くと出たままになっていた。**同じ画面を描き直した
    // ときは閉じない** ―― 採点の直後にも render() を通るので、閉じると章クリアの通知が読めない。
    var screenKey = currentView + '\u0000' + (currentId || '') + '\u0000' + (reviewTaskId || '')
      + '\u0000' + (reviewQuizIndex == null ? '' : reviewQuizIndex);
    if (paintedScreenKey !== null && paintedScreenKey !== screenKey) { dismissNotification(); }
    paintedScreenKey = screenKey;

    // クイズの復習も1項目を解く画面なので、ハブ（ホーム・カフェ・復習ホーム）には
    // 数えない。数えると body.view-menu が付いて、記録の帯と達成リングが問題の復習と食い違う
    var isHub = currentView !== 'lesson' && !isReviewing();
    document.body.classList.toggle('view-menu', isHub);
    document.body.classList.toggle('view-cafe', currentView === 'cafe');
    document.body.classList.toggle('view-onboarding', onboarding);
    document.body.classList.toggle('view-task', isReviewing());   // 問題の段かどうかは paintLessonStep が合わせる
    // 学習ホームではヘッダのコインを隠すので、開いたままだと押した相手が消えた箱が残る
    closeCoinLog();
    renderHeader();
    // 初回案内はホーム上で行う。レッスン用サイドバーだけは不要なので組み立てない。
    // 空にするのは章の一覧だけ。#sidebar ごと消すと検索欄まで無くなる。
    if (onboarding) {
      sidebarTree().innerHTML = '';
    } else {
      // サイドバーはメニュー画面でも描いておく（☰で開けるように）。
      renderSidebar();
    }
    // 目次はレッスン画面だけのもの。ほかの画面へ移る前に消す（renderLesson が出し直す）
    if (currentView !== 'lesson') { hideToc(); }
    if (currentView === 'menu') {
      renderMenu();
    } else if (currentView === 'cafe') {
      renderCafe();
    } else if (currentView === 'review') {
      renderReview();
    } else if (currentView === 'reviewTask') {
      renderReviewTask();
    } else if (currentView === 'reviewQuiz') {
      renderReviewQuizRoute();
    } else {
      renderLesson();
    }
    if (onboarding) {
      mountOnboardingTour(homeTour());
    } else {
      removeOnboardingTour();
    }
    syncCafePassiveMode();
  }

  /** レッスンを開く。step を渡すとその段から（省けば解説から → renderLesson）。 */
  function selectLesson(id, step) {
    if (!findLesson(id)) { return; }
    wantedStep = step || (id === currentId && currentView === 'lesson' ? lessonStep : null);
    currentId = id;
    reviewTaskId = null;
    reviewQuizIndex = null;
    currentView = 'lesson';
    try { localStorage.setItem('jq-last-lesson', id); } catch (e) { /* 使えなくても困らない */ }
    if (location.hash.replace(/^#/, '') !== id) { location.hash = id; }
    render();
  }

  function goHome() {
    currentId = null;
    reviewTaskId = null;
    reviewQuizIndex = null;
    currentView = 'menu';
    if (location.hash !== '#menu') { location.hash = 'menu'; }
    render();
  }

  function goCafe() {
    currentId = null;
    reviewTaskId = null;
    reviewQuizIndex = null;
    currentView = 'cafe';
    if (location.hash !== '#cafe') { location.hash = 'cafe'; }
    render();
  }

  /**
   * ヘッダの「📚 学習」で帰るレッスンID。無ければ null（＝学習ホームへ）。
   *
   * レッスンから直接カフェへ寄り道したときだけ返る（{@code rememberLessonScroll} が決める）。
   * 覚えたあとに章が入れ替わって消えたIDでも困らないよう、ここで実在も確かめる。
   */
  function learningReturnLessonId() {
    if (currentView !== 'cafe' || !cafeReturnLessonId) { return null; }
    return findLesson(cafeReturnLessonId) ? cafeReturnLessonId : null;
  }

  /**
   * 復習を解いている途中でカフェへ寄り道したか（帰り先があるか）。
   *
   * レッスンと違って<b>控え（jq-review-run）が要る</b>。カフェへ移った時点で
   * {@link render} が `reviewSession` を捨てるので、セットの何項目目かは localStorage 側
   * にしか残っていない。控えが無ければ「1問だけ復習していた」ほうなので、その1問へ帰す。
   */
  function learningReturnReview() {
    if (currentView !== 'cafe' || !cafeReturnReview) { return null; }
    var lesson = findLesson(cafeReturnReview.lessonId);
    if (!lesson) { return null; }
    if (cafeReturnReview.quiz) {
      var quiz = (lesson.quizzes || [])[cafeReturnReview.index];
      var result = (lesson.quizResults || [])[cafeReturnReview.index];
      return quiz && result ? cafeReturnReview : null;
    }
    return findTask(lesson, cafeReturnReview.taskId) ? cafeReturnReview : null;
  }

  /**
   * ヘッダの「📚 学習」。
   *
   * 解いている途中でカフェへ寄り道したなら、そこへ1手で帰す ―― レッスンなら読んでいた
   * 位置ごと、復習ならセットの何項目目かごと。それ以外はこれまでどおり学習ホームへ。
   * 章を選び直したいときは、左上のロゴがいつでもホームへ戻す。
   */
  function goLearning() {
    var review = learningReturnReview();
    if (review) { resumeReviewFromCafe(review); return; }
    var back = learningReturnLessonId();
    if (back) { selectLesson(back); return; }
    goHome();
  }

  /**
   * カフェから復習へ帰る。
   *
   * 控えの「いま何項目目か」がカフェへ寄る前と同じ項目（問題もクイズも）を指しているなら、
   * {@link resumeReviewRun} でセットごと戻す（ヘッダの「3 / 7項目」が生きる）。
   * 指していなければ一覧から1問だけ開いていたほうなので、その1問を開く
   * ―― 別のセットの続きを勝手に始めない。
   */
  function resumeReviewFromCafe(review) {
    var saved = loadReviewRun();
    var item = saved && saved.set.items[saved.set.position];
    if (item && item.lessonId === review.lessonId
        && (review.quiz ? item.kind === 'quiz' && item.index === review.index
                        : item.kind === 'task' && item.taskId === review.taskId)) {
      resumeReviewRun();
    } else if (review.quiz) {
      // クイズも自分のURLを持つので、問題と同じくそのまま開き直せる
      selectReviewQuiz(review.lessonId, review.index, review.answered);
    } else {
      selectReviewTask(review.lessonId, review.taskId);
    }
  }

  /** 復習ホームへ。今回のセッションは {@code render} が畳む。 */
  function goReview() {
    currentId = null;
    reviewTaskId = null;
    reviewQuizIndex = null;
    currentView = 'review';
    if (location.hash !== '#review') { location.hash = 'review'; }
    render();
  }

  /**
   * 復習で1問を開く。
   *
   * 「続ける」の行き先（jq-last-lesson）は書き換えない。復習で昔の章を開いたせいで、
   * 次に学習ホームへ戻ったときの続きがそこへ移ってしまわないようにする。
   */
  function selectReviewTask(lessonId, taskId) {
    var lesson = findLesson(lessonId);
    if (!lesson || !findTask(lesson, taskId)) { return; }
    currentId = lessonId;
    reviewTaskId = taskId;
    reviewQuizIndex = null;
    currentView = 'reviewTask';
    var hash = 'review/' + lessonId + '/' + taskId;
    if (location.hash.replace(/^#/, '') !== hash) { location.hash = hash; }
    render();
  }

  /**
   * 復習でクイズを1問開く。<b>問題の {@link selectReviewTask} と同じ形</b>にしてある
   * ―― 自分のURLを持ち、`render()` を通って描かれる。
   *
   * 以前はここが無く、`renderReviewQuiz` を復習ホームの上へ直接塗っていた。現在地が
   * 復習ホームのままなので、ブラウザの戻るが復習の外へ出て、カフェから帰るときには
   * ヘッダの体裁を `goReview()` で手当てする必要があった（2026-09-02に揃えた）。
   */
  function openReviewQuizItem(lessonId, index) {
    currentId = lessonId;
    reviewTaskId = null;
    reviewQuizIndex = index;
    currentView = 'reviewQuiz';
    // 番号は画面の「Q1」と同じ1から数える（→ routeFromHash）
    var hash = 'review/' + lessonId + '/quiz/' + (index + 1);
    if (location.hash.replace(/^#/, '') !== hash) { location.hash = hash; }
    render();
  }

  /**
   * クイズの復習を現在地から描く（`render()` の振り分け先）。
   *
   * セットの途中ならその項目をそのまま描く。URLを直接開いた・読み直したときは
   * セッションが無いので1問だけのセッションを組む ―― 問題側で
   * `#review/3-2/1` を直接開いたときに「1問だけ復習中」になるのと同じ扱いである
   * （セットの控えは消さないので、復習ホームには「続きから」が残る）。
   */
  function renderReviewQuizRoute() {
    var lesson = findLesson(currentId);
    var quiz = lesson && (lesson.quizzes || [])[reviewQuizIndex];
    if (!quiz) { goReview(); return; }
    var item = reviewSession && currentReviewItem();
    if (item && item.kind === 'quiz' && item.lessonId === currentId
        && item.index === reviewQuizIndex) {
      renderReviewQuiz(reviewQuizAnswer(item));
      return;
    }
    reviewRun = null;
    reviewJustFinished = false;
    reviewSession = standaloneQuizSession(currentId, reviewQuizIndex, null);
    renderReviewQuiz(null);
  }

  /**
   * ハッシュから読んだ現在地を画面の状態に反映する。
   *
   * 通常のレッスンを開いたときだけ「最後にいた単元」を控える。これは
   * 「続ける」の行き先と、サイドバーの目印（sidebarFocusId）の両方が見る。
   * 復習では動かさない（昔の章を復習しただけで、どちらも巻き戻らないように）。
   *
   * 起動時とハッシュ変更の2箇所から呼ぶ。以前は片方でしか控えていなかったため、
   * レッスンのURLを直接開いてホームへ戻ると最後にいた単元を見失っていた。
   */
  function applyRoute(route) {
    currentView = route.view;
    currentId = route.id;
    reviewTaskId = route.taskId;
    reviewQuizIndex = route.quizIndex;
    if (currentId && currentView === 'lesson') {
      try { localStorage.setItem('jq-last-lesson', currentId); } catch (e) { /* 使えなくても困らない */ }
    }
  }

  function boot() {
    try {
      var savedFilter = localStorage.getItem('jq-review-filter');
      // 知らない値が入っていると、どのタブも選ばれていない画面になる
      if (savedFilter === 'weak' || savedFilter === 'bookmark' || savedFilter === 'all') {
        reviewFilter = savedFilter;
      }
      var savedKind = localStorage.getItem('jq-review-kind');
      if (savedKind === 'task' || savedKind === 'quiz' || savedKind === 'all') {
        reviewKind = savedKind;
      }
      var savedSort = localStorage.getItem('jq-review-sort');
      if (REVIEW_SORTS.some(function (s) { return s.id === savedSort; })) {
        reviewSort = savedSort;
      }
    } catch (e) { /* 使えなくても困らない */ }
    api('state')
      .then(function (data) {
        setState(data);
        dropStaleCoinLog();
        // 設定パネルに出す環境の情報。設定ボタンを押した時点では手元にある状態にしておく
        loadEnvInfo();
        // 設定ボタンの印は設定を開く前に出したいので、ここで聞いておく（切っていれば何もしない）
        loadUpdateInfo();
        // ハッシュ付きで開いたときだけそのレッスンへ。それ以外はメインメニューから始める
        applyRoute(routeFromHash());
        render();
      })
      .catch(function (e) {
        document.getElementById('content').innerHTML =
          '<div class="card card-result ng"><div class="err">'
          + '読み込みに失敗しました: ' + esc(e.message) + '</div></div>';
      });
  }

  document.getElementById('homeBtn').addEventListener('click', goHome);
  document.getElementById('learningBtn').addEventListener('click', goLearning);
  document.getElementById('reviewNavBtn').addEventListener('click', goReview);
  document.getElementById('cafeBtn').addEventListener('click', goCafe);
  document.getElementById('lessonCafeBtn').addEventListener('click', goCafe);
  document.getElementById('lessonBack').addEventListener('click', leaveLesson);

  // ── サイドバー全体の開閉（既定は閉じる。集中を妨げないため）。開閉は控えておき、次に開いたときも同じにする ─────
  var SIDEBAR_HIDE_KEY = 'jq-sidebar-hidden';
  function isSidebarHidden() {
    try {
      var v = localStorage.getItem(SIDEBAR_HIDE_KEY);
      return v === null ? true : v === '1';   // 未設定なら隠す
    } catch (e) { return true; }
  }
  function applySidebarVisibility() {
    var hidden = isSidebarHidden();
    document.body.classList.toggle('sidebar-hidden', hidden);
    var btn = document.getElementById('sidebarToggle');
    if (btn) { btn.setAttribute('aria-expanded', String(!hidden)); }
  }
  function setSidebarHidden(hidden) {
    try {
      localStorage.setItem(SIDEBAR_HIDE_KEY, hidden ? '1' : '0');
    } catch (e) { /* 使えなくても困らない */ }
    applySidebarVisibility();
    // 開いた瞬間に初めて寸法が測れるようになる。閉じている間の描画ではスクロール
    // できていないので、ここで目印の単元まで寄せる。
    if (!hidden) { scrollSidebarToFocus(); }
    // 使える幅が変わるので、目次を出せるかを見直す（読む列を狭めないのが条件）
    if (currentView === 'lesson') {
      var lesson = findLesson(currentId);
      if (lesson) { renderToc(lesson); } else { hideToc(); }
    }
  }
  document.getElementById('sidebarToggle').addEventListener('click', function () {
    setSidebarHidden(!isSidebarHidden());
  });
  applySidebarVisibility();
  bindSidebarSearch();

  // ── 設定（テーマ / 版 / 実行環境 / 進捗のリセット） ───────────────
  //
  // ヘッダの右端に置く設定ボタンひとつにまとめてある。以前はテーマだけがヘッダのボタンで、
  // 進捗のリセットは学習ホームの最下部にあった。設定と呼べるものが2箇所に分かれていて、
  // しかもリセットは「章を選ぶ」の下まで下がらないと見つからなかった。
  //
  // テーマの読み書きと data-theme の管理は theme.js に置いてある。ここは見た目だけ。
  // 選択肢はパネルに並べず、押すと開く一覧（select）から選ばせる。並べると選択肢が増える
  // たびにパネルが縦に伸び、ふだん見たい「いまの値」が埋もれる。
  var THEME_LABELS = {
    system:   'システムに合わせる',
    light:    'ライト',
    dark:     'ダーク',
    contrast: 'ハイコントラスト'
  };
  var CODE_SIZE_LABELS = { small: '小', normal: '標準', large: '大' };

  // 実行環境（/api/env）。動いているJVMとOSの話なので、開くたびに取り直す必要はない。
  // 起動時に1回だけ取っておき、設定を開いたときには既に手元にある状態にする
  // （設定ボタンを押してから「読み込み中…」が見えるのは、変わらない情報には大げさすぎる）。
  var envInfo = null;
  var envError = null;
  var envPending = false;

  /** まだ持っていなければ取る。失敗しても学習には関係ないので、画面の中だけで知らせる。 */
  function loadEnvInfo() {
    if (envInfo || envPending) { return; }
    envPending = true;
    envError = null;   // 取り直しのあいだは前回の失敗ではなく「読み込み中」を出す
    api('env')
      .then(function (data) { envInfo = data; envError = null; })
      .catch(function (e) { envError = e.message; })
      .then(function () {
        envPending = false;
        repaintSettingsInfo();   // 開いている間に届いたら、その場に差し込む
      });
  }

  // ── 更新の確認（設定パネルの「更新の確認」）────────────────────────
  // このアプリが外へ出る唯一の通信。切っていれば /api/update を呼ばないので、
  // サーバ側は呼ばれたときにしか動かない（→ UpdateCheck）ため、接続そのものが起きない。
  // localStorage を保存先としてしか使わないのは、報酬の通知と同じ理由（→ REWARD_TOAST_KEY）。
  var UPDATE_CHECK_KEY = 'jq-update-check';
  var updateCheckOn = true;
  var updateInfo = null;
  var updatePending = false;
  var updateError = null;

  (function () {
    var saved = null;
    try { saved = localStorage.getItem(UPDATE_CHECK_KEY); } catch (e) { /* 使えなくても既定で動く */ }
    updateCheckOn = saved !== '0';   // 未設定・読めない＝確認する
  })();

  function setUpdateCheckOn(on) {
    updateCheckOn = !!on;
    try { localStorage.setItem(UPDATE_CHECK_KEY, updateCheckOn ? '1' : '0'); }
    catch (e) { /* 保存できなくても、このセッションのあいだは効く */ }
    if (updateCheckOn) {
      loadUpdateInfo();      // 入れた直後に見に行く（次に開くまで空欄で待たせない）
    } else {
      updateInfo = null;     // 切ったら印も消す
      updateError = null;
      paintUpdateBadge();
    }
  }

  /**
   * GitHubに公開されている版を聞く。失敗しても学習には関係ないので、設定パネルの中だけで知らせる。
   * 何度呼んでも取りに行くのは1回きりで、失敗したあとの呼び直しもサーバ側が覚えた失敗を
   * 返すだけなので、GitHubを叩き直すことにはならない（→ UpdateCheck の FAIL_TTL_MS）。
   */
  function loadUpdateInfo() {
    if (!updateCheckOn || updateInfo || updatePending) { return; }
    updatePending = true;
    updateError = null;
    api('update')
      .then(function (data) { updateInfo = data; updateError = null; })
      .catch(function (e) { updateError = e.message; })
      .then(function () {
        updatePending = false;
        paintUpdateBadge();
        repaintSettingsInfo();   // 開いている間に届いたら、その場に差し込む
      });
  }

  /**
   * 新しい版が見つかったときだけ、ヘッダの設定ボタンに印を出す。
   *
   * 印はカフェの新着と同じ `.has-notification` を使い回す（同じ「何かあった」の合図を
   * 2種類の見た目で出さない）。条件付きで出る案内カードは作らない方針なので、
   * 気づく口はこの印と設定パネルの2つに絞る。
   *
   * 印だけでは何の印か分からないので、title と読み上げの名前にも書く。
   * どちらも属性なので、版の文字列がHTMLとして解釈されることはない
   * （サーバ側でも `1.2.3` の形だけを通してある → UpdateCheck）。
   */
  function paintUpdateBadge() {
    var btn = document.getElementById('settingsBtn');
    if (!btn) { return; }
    var found = !!(updateInfo && updateInfo.updateAvailable && updateInfo.latest);
    btn.classList.toggle('has-notification', found);
    btn.title = found ? '設定（新しい版 v' + updateInfo.latest + ' が公開されています）' : '設定';
    btn.setAttribute('aria-label',
      found ? '設定を開く（新しい版が公開されています）' : '設定を開く');
  }

  /** 選択肢から1つを選ぶ1行（テーマ・コードの文字サイズ）。labels は {値: 表示名}。 */
  function settingsSelectHtml(id, label, choices, labels, current) {
    return '<label class="settings-pick"><span>' + esc(label) + '</span>'
      + '<select id="' + id + '">'
      + choices.map(function (key) {
        return '<option value="' + key + '"' + (key === current ? ' selected' : '') + '>'
          + esc(labels[key]) + '</option>';
      }).join('')
      + '</select></label>';
  }

  /**
   * オン/オフの1行（ふりがな・報酬の通知・更新の確認）。切るか入れるかの2つだけなので、
   * テーマのように一覧を開かせず、行そのものをボタンにして右端にスイッチを置く。
   * いまどちらなのかがスイッチの形だけで分かり、区画の見出し（.settings-h）も要らなくなる。
   */
  function settingsSwitchHtml(key, label, on) {
    return '<button class="settings-switch" type="button" role="switch"'
      + ' data-toggle="' + key + '"'
      + ' aria-checked="' + (on ? 'true' : 'false') + '">'
      + '<span class="settings-switch-label">' + esc(label) + '</span>'
      + '<span class="settings-switch-track" aria-hidden="true">'
      + '<span class="settings-switch-knob"></span>'
      + '</span>'
      + '</button>';
  }

  /**
   * 切り替えたときの印。テーマと同じで、押してもパネルは閉じない。
   * ここで innerHTML を作り替えないこと（押したボタンがDOMから消え、続いて document へ
   * 上がるクリックが「外を押した」と判定されて閉じる）。
   */
  function repaintSettingsSwitch(pop, key, on) {
    var el = pop.querySelector('[data-toggle="' + key + '"]');
    if (el) { el.setAttribute('aria-checked', on ? 'true' : 'false'); }
  }

  /** 「最新版」の行。確認しない設定のときは、行そのものを出さない。 */
  function updateRowHtml() {
    if (!updateCheckOn) { return ''; }
    if (updateInfo && updateInfo.checked && updateInfo.latest) {
      return settingsRow('最新版', 'v' + updateInfo.latest);
    }
    // 圏外・GitHub側の都合。利用者にできることは無いので、理由までは書かない
    if (updateError || (updateInfo && !updateInfo.checked)) {
      return settingsRow('最新版', '確認できませんでした');
    }
    return settingsRow('最新版', '確認中…');
  }

  /**
   * 新しい版が出ているときだけ出す案内。**更新そのものは利用者がやる** ――
   * アプリが取ってきたものでファイルを書き換えると、`content/` のJSONは提出コードと
   * 一緒に実行されるので、それはそのまま遠隔からのコード実行になる。
   */
  function updateNoteHtml() {
    if (!updateCheckOn || !updateInfo || !updateInfo.updateAvailable || !updateInfo.latest) {
      return '';
    }
    var url = String(updateInfo.repositoryUrl || '');
    // 出す前に自分で確かめる（サーバ側の定数だが、リンク先は素通しにしない）
    var link = /^https:\/\/github\.com\//.test(url)
      ? ' <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">GitHubで見る</a>'
      : '';
    return '<p class="settings-note settings-note-update">'
      + '<b>新しい版 v' + esc(updateInfo.latest) + ' が公開されています。</b>'
      + 'ダウンロードした場所で <code>git pull</code> を実行すると更新できます'
      + '（ZIPで入れた場合は、あらためてダウンロードしてください）。'
      + '★や書いたコードは、更新しても残ります。'
      + link
      + '</p>';
  }

  /**
   * ラベルと値の1行。値が空なら「不明」（読めなかった項目を空欄で見せない）。
   *
   * ラベルの幅はCSS側で固定してあるので、区画をまたいでも値の左端が1本にそろう。
   * mono を立てるのは道（パス）だけ ―― 折り返しても字の並びで読めるようにするためで、
   * 行の形（左にラベル・右に値）は変えない。
   */
  function settingsRow(label, value, mono) {
    return '<div class="settings-row' + (mono ? ' mono' : '') + '">'
      + '<span>' + esc(label) + '</span>'
      + '<b>' + esc(value ? String(value) : '不明') + '</b></div>';
  }

  /**
   * 「このアプリ」と「実行環境」。版もサーバから受け取る（web側にも書くと、
   * 上げ忘れた方が画面に出る）。
   */
  function settingsInfoHtml() {
    if (envError) {
      return '<h3 class="settings-h">実行環境</h3>'
        + '<p class="settings-note">環境の情報を読めませんでした: ' + esc(envError) + '</p>';
    }
    if (!envInfo) {
      return '<h3 class="settings-h">実行環境</h3>'
        + '<p class="settings-note">読み込み中…</p>';
    }
    var os = envInfo.osName
      ? envInfo.osName + (envInfo.osVersion ? ' ' + envInfo.osVersion : '')
        + (envInfo.osArch ? '（' + envInfo.osArch + '）' : '')
      : '';
    var vm = envInfo.vmName
      ? envInfo.vmName + (envInfo.vmVersion ? ' ' + envInfo.vmVersion : '')
      : '';
    return ''
      + '<h3 class="settings-h">このアプリ</h3>'
      + '<div class="settings-rows">'
      + settingsRow('バージョン', 'v' + (envInfo.appVersion || '?'))
      + updateRowHtml()
      + '</div>'
      + '<h3 class="settings-h settings-h-next">実行環境</h3>'
      + '<div class="settings-rows">'
      + settingsRow('Java', envInfo.javaVersion)
      + settingsRow('配布元', envInfo.javaVendor)
      + settingsRow('VM', vm)
      + settingsRow('コンパイラ',
          envInfo.compilerAvailable ? '利用できます' : '見つかりません（JREで起動しています）')
      + settingsRow('OS', os)
      + settingsRow('JDKの場所', envInfo.javaHome, true)   // 道だけ mono
      + '</div>'
      // 教材のコードはこのJDKで動く。学習者が別に入れたJDKと食い違うことがあるので、
      // どれで動いているのかを名指しで書いておく。
      + '<p class="settings-note">あなたが書いたコードは、上のJDKでコンパイル・実行されます。</p>';
  }

  function settingsStoreHtml() {
    if (!envInfo || !envInfo.progressFile) { return ''; }
    return settingsRow('保存先', envInfo.progressFile, true);
  }

  /** 環境の情報が後から届いたとき、開いているパネルの該当箇所だけ描き替える。 */
  function repaintSettingsInfo() {
    var info = document.getElementById('settingsInfo');
    if (info) { info.innerHTML = settingsInfoHtml(); }
    var store = document.getElementById('settingsStore');
    if (store) { store.innerHTML = settingsStoreHtml(); }
    // 更新の案内はパネルの先頭に別の箱で置いてある（→ settingsHtml）
    var note = document.getElementById('settingsUpdateNote');
    if (note) { note.innerHTML = updateNoteHtml(); }
  }

  function settingsHtml() {
    return ''
      + '<div class="settings-top">'
      + '  <div class="settings-title"><strong>設定</strong></div>'
      + '  <button class="settings-close" type="button" data-role="close"'
      + '          title="閉じる" aria-label="設定を閉じる">×</button>'
      + '</div>'
      + '<div class="settings-body">'
      // 新しい版が出ているときだけ中身が入る。設定ボタンの印は「設定を見て」という合図なので、
      // 開いた人がまずその理由を読める場所に置く（下に置くと、背の低い画面では
      // スクロールするまで見えない）。印の付いていない普段は空のまま何も出ない。
      + '  <div id="settingsUpdateNote">' + updateNoteHtml() + '</div>'
      + (window.JQTheme
        ? '  <section class="settings-group">'
          + settingsSelectHtml('themeSelect', 'テーマ',
            window.JQTheme.CHOICES, THEME_LABELS, window.JQTheme.get())
          + settingsSelectHtml('codeSizeSelect', 'コードの文字サイズ',
            window.JQTheme.CODE_SIZES, CODE_SIZE_LABELS, window.JQTheme.getCodeSize())
          + '  </section>'
        : '')
      + '  <section class="settings-group">'
      + settingsSwitchHtml('furigana', 'ふりがな', furigana.isOn())
      + '    <p class="settings-note">読み方の分かりにくい語が最初に出てくるところに、読みを付けます。</p>'
      + '  </section>'
      + '  <section class="settings-group">'
      + settingsSwitchHtml('toast', '報酬の通知', rewardToastOn)
      + '    <p class="settings-note">確認クイズに正解したときや、カフェに入ったときに出る「+○○コイン」です。切ってもコインは入ります。</p>'
      + '  </section>'
      + '  <section class="settings-group">'
      + settingsSwitchHtml('update', '更新の確認', updateCheckOn)
      + '    <p class="settings-note">GitHubに新しい版が出ていないか確認します。送るものはありません。</p>'
      + '  </section>'
      + '  <section class="settings-group">'
      + '    <h3 class="settings-h">使い方の案内をもう一度見る</h3>'
      + '    <div class="settings-data-actions settings-tours">'
      + '      <button class="ghost-btn settings-data-btn" type="button" data-tour="home">はじめての案内</button>'
      + '      <button class="ghost-btn settings-data-btn" type="button" data-tour="cafe">カフェの案内</button>'
      + '    </div>'
      + '  </section>'
      + '  <section class="settings-group">'
      + '    <details class="settings-fold">'
      + '      <summary>学習の記録</summary>'
      + '      <div class="settings-fold-body">' + learningRecordHtml() + '</div>'
      + '    </details>'
      + '  </section>'
      + '  <section class="settings-group">'
      + '    <details class="settings-fold">'
      + '      <summary>このアプリと実行環境</summary>'
      + '      <div class="settings-fold-body" id="settingsInfo">' + settingsInfoHtml() + '</div>'
      + '    </details>'
      + '  </section>'
      + '  <section class="settings-group">'
      + '    <details class="settings-fold">'
      + '      <summary>学習データとリセット</summary>'
      + '      <div class="settings-fold-body">'
      + '        <div class="settings-rows" id="settingsStore">' + settingsStoreHtml() + '</div>'
      + '        <p class="settings-note">学習の記録はこの端末だけに保存されます。'
      + '別の端末へは、エクスポートしたファイルをインポートすると移せます。</p>'
      + '        <div class="settings-data-actions">'
      + '          <button class="ghost-btn settings-data-btn" id="exportProgressBtn" type="button">エクスポート</button>'
      + '          <button class="ghost-btn settings-data-btn" id="importProgressBtn" type="button">インポート</button>'
      + '        </div>'
      + '        <input type="file" id="importProgressInput" accept=".json,application/json" hidden>'
      + '        <button class="ghost-btn settings-reset" id="resetBtn" type="button">進捗をリセット</button>'
      + '      </div>'
      + '    </details>'
      + '  </section>'
      + '</div>';
  }

  /** 進捗のリセットのように、パネルの外の処理から閉じるための口。 */
  function closeSettings() {
    var pop = document.getElementById('settingsPop');
    var btn = document.getElementById('settingsBtn');
    if (pop) { pop.hidden = true; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); }
  }

  /**
   * 設定ボタンを押したときの開閉。箱は body 直下にあるので、位置は自分で測って
   * ボタンの真下へ寄せる（コインの履歴 setupCoinLog と同じ作り）。
   */
  function setupSettings() {
    var btn = document.getElementById('settingsBtn');
    var pop = document.getElementById('settingsPop');
    if (!btn || !pop) { return; }

    function isOpen() { return !pop.hidden; }

    function place() { placeUnderButton(pop, btn); }

    function open() {
      closeCoinLog();          // 同じ列から2枚が重なって出ないように
      closeGlossary();
      loadEnvInfo();           // 起動時に取れていなかったときの取り直し
      loadUpdateInfo();        // 同じく。失敗していた場合もサーバ側の控えが返るだけ
      pop.innerHTML = settingsHtml();
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      place();
      var close = pop.querySelector('[data-role="close"]');
      if (close) { close.focus(); }
    }

    function close(focusBack) {
      if (!isOpen()) { return; }
      closeSettings();
      if (focusBack) { btn.focus(); }
    }

    btn.addEventListener('click', function (e) {
      e.stopPropagation();   // 直後の document クリックで閉じてしまわないように
      if (isOpen()) { close(false); } else { open(); }
    });

    pop.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role="close"]') : null;
      if (hit) { close(true); return; }
      // オン/オフのスイッチ。押しても閉じない（テーマと同じ手触り）。
      var sw = e.target.closest ? e.target.closest('[data-toggle]') : null;
      if (sw) {
        var turnOn = sw.getAttribute('aria-checked') !== 'true';
        if (sw.getAttribute('data-toggle') === 'toast') {
          setRewardToastOn(turnOn);
          repaintSettingsSwitch(pop, 'toast', rewardToastOn);
        } else if (sw.getAttribute('data-toggle') === 'furigana') {
          furigana.setOn(turnOn);
          repaintSettingsSwitch(pop, 'furigana', furigana.isOn());
        } else {
          setUpdateCheckOn(turnOn);
          repaintSettingsSwitch(pop, 'update', updateCheckOn);
          repaintSettingsInfo();   // 「最新版」の行を出し入れする（スイッチは別の区画）
        }
        return;
      }
      var tour = e.target.closest ? e.target.closest('[data-tour]') : null;
      if (tour) {
        closeSettings();
        if (tour.dataset.tour === 'cafe') { replayCafeTour(); } else { replayHomeTour(); }
        return;
      }
      var exp = e.target.closest ? e.target.closest('#exportProgressBtn') : null;
      if (exp) { exportProgress(); return; }
      var imp = e.target.closest ? e.target.closest('#importProgressBtn') : null;
      if (imp) {
        var input = pop.querySelector('#importProgressInput');
        if (input) {
          input.value = '';
          input.click();
        }
        return;
      }
      var reset = e.target.closest ? e.target.closest('#resetBtn') : null;
      if (reset) { resetProgress(); }
    });

    pop.addEventListener('change', function (e) {
      // テーマと文字サイズは選んでも閉じない。画面に効いたのを見て選び直せるようにする
      if (e.target.id === 'themeSelect') { window.JQTheme.set(e.target.value); return; }
      if (e.target.id === 'codeSizeSelect') { window.JQTheme.setCodeSize(e.target.value); return; }
      if (e.target.id === 'importProgressInput') {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (file) { importProgressFile(file); }
      }
    });

    // 外側クリックと Esc で閉じる。中を触っても閉じないよう、箱の中は除く。
    document.addEventListener('click', function (e) {
      if (isOpen() && !pop.contains(e.target) && !btn.contains(e.target)) { close(false); }
    });
    document.addEventListener('keydown', function (e) {
      if (isOpen() && e.key === 'Escape') { e.preventDefault(); close(true); }
    });

    // 画面を動かすと測った位置がずれるので、開いたまま置いていかない
    window.addEventListener('resize', function () { if (isOpen()) { place(); } });
  }

  function closeGlossary() {
    var pop = document.getElementById('glossaryPop');
    var btn = document.getElementById('glossaryBtn');
    if (pop) { pop.hidden = true; }
    if (btn) { btn.setAttribute('aria-expanded', 'false'); }
  }

  /** 画面内ミニ用語辞典の開閉・絞り込み・レッスン遷移。 */
  function setupGlossary() {
    var btn = document.getElementById('glossaryBtn');
    var pop = document.getElementById('glossaryPop');
    if (!btn || !pop || !window.JQGlossary) { return; }

    var currentQuery = '';
    var currentCat = 'all';

    function isOpen() { return !pop.hidden; }

    function lessonLabel(lessonId) {
      var l = findLesson(lessonId);
      return l ? displayLessonId(l) + ' ' + l.title : lessonId;
    }

    function place() { placeUnderButton(pop, btn); }

    function refreshList() {
      var list = pop.querySelector('#glossaryList');
      if (list) {
        list.innerHTML = window.JQGlossary.renderList(currentQuery, currentCat, lessonLabel);
      }
      [].forEach.call(pop.querySelectorAll('[data-glossary-cat]'), function (tab) {
        tab.setAttribute('aria-checked', String(tab.getAttribute('data-glossary-cat') === currentCat));
      });
      pop.querySelector('#glossaryClear').hidden = !currentQuery;
    }

    function open() {
      closeSettings();
      closeCoinLog();
      pop.innerHTML = window.JQGlossary.panelHtml(currentQuery, currentCat, lessonLabel);
      pop.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      place();
      var input = pop.querySelector('#glossarySearch');
      if (input) { input.focus(); }
    }

    function close(focusBack) {
      if (!isOpen()) { return; }
      closeGlossary();
      if (focusBack) { btn.focus(); }
    }

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (isOpen()) { close(false); } else { open(); }
    });

    pop.addEventListener('click', function (e) {
      var hit = e.target.closest ? e.target.closest('[data-role="close"]') : null;
      if (hit) { close(true); return; }
      if (e.target.closest && e.target.closest('#glossaryClear')) {
        var input = pop.querySelector('#glossarySearch');
        input.value = currentQuery = '';
        refreshList();
        input.focus();
        return;
      }
      var tab = e.target.closest ? e.target.closest('[data-glossary-cat]') : null;
      if (tab) {
        currentCat = tab.getAttribute('data-glossary-cat') || 'all';
        refreshList();
        return;
      }
      var jump = e.target.closest ? e.target.closest('[data-glossary-lesson]') : null;
      if (jump) {
        var targetId = jump.getAttribute('data-glossary-lesson');
        close(false);
        if (targetId && findLesson(targetId)) {
          selectLesson(targetId);
        }
      }
    });

    pop.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'glossarySearch') {
        currentQuery = e.target.value || '';
        refreshList();
      }
    });

    document.addEventListener('click', function (e) {
      if (isOpen() && !pop.contains(e.target) && !btn.contains(e.target)) { close(false); }
    });
    document.addEventListener('keydown', function (e) {
      if (isOpen() && e.key === 'Escape') { e.preventDefault(); close(true); }
    });
    window.addEventListener('resize', function () { if (isOpen()) { place(); } });
  }

  setupSettings();
  setupGlossary();
  setupCoinLog();

  var progressTransferBusy = false;
  var MAX_IMPORT_FILE_BYTES = 16 * 1024 * 1024;

  function applyReplacedProgressState(data, message) {
    // 設定パネルの中から呼ばれるので、先に閉じる。開いたままだと、下で描き直した
    // 学習ホームの上にパネルだけが残る（もう用のない状態で画面を覆ってしまう）。
    closeSettings();
    setState(data);
    sideExpanded = {};
    sideQuery = '';
    sideHitIndex = -1;
    reviewSession = null;
    reviewJustFinished = false;
    reviewRun = null;
    clearReviewRun();   // 出題の元（クリア済み）が変わるので、途中のセットは成り立たない
    try {
      localStorage.removeItem('jq-last-lesson');
      // 「もう見せた」の控えも前の記録のもの。残すと、別の記録を読み込んだだけで開店の演出が出たり、
      // 全問制覇した記録を読み込んでも手紙が出なかったりする
      localStorage.removeItem(CAFE_SEEN_LEVEL_KEY);
      localStorage.removeItem(THANKS_READ_KEY);
    } catch (e) { /* 同上 */ }
    clearCoinLog();
    goHome();
    syncCafePassiveMode();
    toast(message);
  }

  function exportFilename(res) {
    var cd = res.headers && res.headers.get ? res.headers.get('Content-Disposition') : '';
    var m = cd && /filename="([^"]+)"/.exec(cd);
    if (m && m[1]) { return m[1]; }
    // 日付はサーバと同じ学習日（午前4時区切り）で付ける
    var d = new Date(Date.now() - dayStartHour() * 3600000);
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return 'java-cafe-progress-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
  }

  function exportProgress() {
    if (progressTransferBusy) { return; }
    progressTransferBusy = true;
    flushPendingSavesNow()
      .then(function () {
        return fetch('/api/progress/export', { method: 'GET' });
      })
      .then(function (res) {
        return res.text().then(function (body) {
          if (!res.ok) {
            var err = null;
            try { err = body ? JSON.parse(body) : null; } catch (e) { err = null; }
            throw new Error((err && err.error) || ('エクスポートに失敗しました (' + res.status + ')'));
          }
          var blob = new Blob([body], { type: 'application/json;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var link = document.createElement('a');
          link.href = url;
          link.download = exportFilename(res);
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
          toast('進捗をエクスポートしました');
        });
      })
      .catch(toastError)
      .then(function () { progressTransferBusy = false; });
  }

  function importProgressFile(file) {
    if (progressTransferBusy) { return; }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      toastError(new Error('ファイルが大きすぎます（上限 16MB）。'));
      return;
    }
    progressTransferBusy = true;
    file.text()
      .then(function (text) {
        var parsed;
        try {
          parsed = JSON.parse(text);
        } catch (e) {
          throw new Error('JSONファイルとして読めませんでした。progress.json を選んでください。');
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Java Café の進捗ファイルではないようです。');
        }
        var starCount = parsed.cleared && typeof parsed.cleared === 'object' && !Array.isArray(parsed.cleared)
          ? Object.keys(parsed.cleared).filter(function (key) {
            var at = key.indexOf('#');
            var lesson = findLesson(key.slice(0, at));
            var task = lesson && findTask(lesson, key.slice(at + 1));
            // 教材の改訂で無くなった問題は★に数えない（概念レッスンの★は tasks に無い）
            return at < 0 || !!(lesson && (task || lesson.type === 'concept'));
          }).length : null;
        var summary = starCount !== null ? '（★ ' + starCount + ' 個）' : '';
        if (!window.confirm(
            '「' + file.name + '」' + summary + ' で現在の進捗を置き換えます。\n\n'
            + '直前の状態は progress.json.before-import に控えを取ります。'
            + '戻したいときは、アプリを終了してから progress.json へ戻してください'
            + '（動かしたまま戻すと、終了時に上書きされます）。\n\n'
            + 'インポートしますか？')) {
          return null;
        }
        // 待っている下書きが、インポートしたあとに書き戻されないようにする
        Object.keys(pendingSaves).forEach(function (key) { clearTimeout(pendingSaves[key].timer); });
        pendingSaves = {};
        return fetch('/api/progress/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: text
        }).then(function (res) {
          return res.text().then(function (body) {
            var data = null;
            try { data = body ? JSON.parse(body) : null; } catch (e) { data = null; }
            if (!res.ok) {
              throw new Error((data && data.error)
                || ('インポートに失敗しました (' + res.status + ')'));
            }
            if (data === null) {
              throw new Error('サーバの応答を読めませんでした (' + res.status + ')');
            }
            return data;
          });
        });
      })
      .then(function (data) {
        if (!data) { return; }
        applyReplacedProgressState(data, '進捗をインポートしました');
      })
      .catch(toastError)
      .then(function () { progressTransferBusy = false; });
  }

  function resetProgress() {
    // 控えを取ることまで伝える。押し間違いが取り返せると分かっていないと、
    // 「消えた」と思われたまま終わってしまう（控えは ProgressStore.resetAll が取る）。
    if (!window.confirm('★・書いたコード・復習の記録・ブックマーク・カフェのコイン・店舗・設備・アイテムがすべて消えます。\n\n'
        + '直前の状態は progress.json.before-reset に控えを取ります。'
        + '戻したいときは、アプリを終了してから progress.json へ戻してください'
        + '（動かしたまま戻すと、終了時に消えたほうで上書きされます）。\n\n'
        + '本当にリセットしますか？')) { return; }
    // 待っている下書きが、リセットしたあとに書き戻されないようにする
    Object.keys(pendingSaves).forEach(function (key) { clearTimeout(pendingSaves[key].timer); });
    pendingSaves = {};
    api('reset', {})
      .then(function (data) {
        applyReplacedProgressState(data, '進捗をリセットしました');
      })
      .catch(toastError);
  }

  window.addEventListener('hashchange', function () {
    var route = routeFromHash();
    if (route.view === currentView && route.id === currentId
        && route.taskId === reviewTaskId && route.quizIndex === reviewQuizIndex) {
      return;
    }
    applyRoute(route);
    render();
  });
  window.addEventListener('resize', function () {
    requestAnimationFrame(repositionOnboardingTour);
    // 窓の幅が変わったら目次を出し直す（狭くなったら消し、広くなったら戻す）
    if (currentView === 'lesson') {
      var lesson = findLesson(currentId);
      if (lesson) { renderToc(lesson); } else { hideToc(); }
    }
  });
  // 読んでいる段の印を追従させる。#content がスクロールしている要素
  document.getElementById('content').addEventListener('scroll', onContentScroll, { passive: true });

  // カフェで開いた画面は Esc で閉じる。店の絵を押したあとはフォーカスが本文へ抜けるので、画面全体で受ける。
  // 設定やコインの履歴が上に開いていれば、そちらが先に受けて preventDefault している（だから登録は最後）。
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented || currentView !== 'cafe' || !cafePanel) { return; }
    if (!document.getElementById('overlay').hidden) { return; }
    e.preventDefault();
    openCafePanel(null);
  });

  function beaconCafePassiveStop() {
    var sessionId = cafePassiveSessionId;
    cafePassiveSessionId = null;
    cafePassiveBusy = false;
    if (cafePassiveTimer) {
      clearInterval(cafePassiveTimer);
      cafePassiveTimer = null;
    }
    if (!sessionId || !navigator.sendBeacon) { return; }
    var payload = new Blob([JSON.stringify(cafePassiveBody(sessionId))], { type: 'application/json' });
    navigator.sendBeacon('/api/cafe/passive/stop', payload);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      flushSaves();
      beaconCafePassiveStop();
    } else {
      syncCafePassiveMode();
    }
  });
  window.addEventListener('pagehide', function () {
    flushSaves();
    beaconCafePassiveStop();
  });

  boot();
})();
