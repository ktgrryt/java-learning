/*
 * 自分のコードと模範解答の行単位差分（コメント行を無視した LCS 比較とHTML描画）。
 * app.js から切り出した独立部品（JQHighlight.escapeHtml のみに依存）。
 */
(function (global) {
  'use strict';

  var esc = global.JQHighlight.escapeHtml;

  // コメントと、コメントの記号を中に含みうる文字列を拾う。文字列を先に食わせるので、
  // "http://..." の // をコメントと取り違えない。1番のグループに入ったものだけがコメント
  var DIFF_COMMENTS = {
    java: /"{3}(?:\\[\s\S]|[^\\])*?(?:"{3}|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)/g,
    sql: /'[^']*(?:'|$)|"[^"\n]*"?|(\/\*[\s\S]*?(?:\*\/|$)|--[^\n]*)/g,
    xml: /(<!--[\s\S]*?(?:-->|$))/g,
    // 行の途中の # は値の一部かもしれないので、行頭のものだけをコメントとみなす
    hash: /^([ \t]*#[^\n]*)/gm
  };
  var DIFF_COMMENTS_BY_EXT = {
    java: 'java', jsh: 'java', sql: 'sql', xml: 'xml',
    properties: 'hash', options: 'hash', yml: 'hash', yaml: 'hash', dockerfile: 'hash'
  };

  /** ファイル名から、差分で無視するコメントの書き方を選ぶ（JSONやMarkdownには無い）。 */
  function diffCommentsFor(path) {
    return DIFF_COMMENTS[DIFF_COMMENTS_BY_EXT[String(path).split(/[./]/).pop().toLowerCase()]] || null;
  }

  /**
   * 差分に使う行へ分ける。text は画面に出す元の行、code はコメントを除いた比較用の行、
   * comment はコメントしか書かれていない行か。
   */
  function diffLines(source, comments) {
    var text = String(source || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (text === '') { return []; }
    // コメントは改行を残して目印に置き換える（行の対応を保ち、ただの空行と区別するため）
    var marked = comments
      ? text.replace(comments, function (match, comment) {
        return comment === undefined ? match : comment.replace(/[^\n]+/g, '\u0000').replace(/^$/gm, '\u0000');
      })
      : text;
    var codes = marked.split('\n');
    return text.split('\n').map(function (line, i) {
      var code = codes[i].replace(/\u0000/g, '');
      var commented = code !== codes[i];
      return {
        text: line,
        code: commented ? code.replace(/\s+$/, '') : code,
        comment: commented && code.trim() === ''
      };
    });
  }

  /**
   * 自分のコード（mineText）と模範解答（solText）の行単位差分（LCS）を作る。
   *
   * コメントの違いは数えない。ひな形のコメントは「ここに書こう」という作業の指示で、模範解答には
   * 無いのがふつうなので、数えると正しく書けたコードにも赤い行が並んでしまう。自分のコメントだけの行は
   * 出さず、模範解答のコメントだけの行は、読む価値があるので色を付けずに残す。
   */
  function buildLineDiff(mineText, solText, comments) {
    var isCode = function (line) { return !line.comment; };
    var solLines = diffLines(solText, comments);
    var a = diffLines(mineText, comments).filter(isCode);
    var b = solLines.filter(isCode);
    var same = function (x, y) { return x.code === y.code; };
    var start = 0;
    while (start < a.length && start < b.length && same(a[start], b[start])) { start++; }
    var endA = a.length - 1;
    var endB = b.length - 1;
    while (endA >= start && endB >= start && same(a[endA], b[endB])) { endA--; endB--; }

    var ops = [];
    for (var p = 0; p < start; p++) { ops.push({ op: 'eq', line: b[p].text }); }

    var midA = a.slice(start, endA + 1);
    var midB = b.slice(start, endB + 1);
    var delCount = 0;
    var addCount = 0;

    if (midA.length * midB.length <= 200000) {
      var m = midA.length;
      var n = midB.length;
      var dp = new Array(m + 1);
      for (var i = 0; i <= m; i++) { dp[i] = new Int32Array(n + 1); }
      for (var i2 = m - 1; i2 >= 0; i2--) {
        for (var j2 = n - 1; j2 >= 0; j2--) {
          dp[i2][j2] = same(midA[i2], midB[j2])
            ? dp[i2 + 1][j2 + 1] + 1
            : (dp[i2 + 1][j2] >= dp[i2][j2 + 1] ? dp[i2 + 1][j2] : dp[i2][j2 + 1]);
        }
      }
      var x = 0;
      var y = 0;
      while (x < m && y < n) {
        if (same(midA[x], midB[y])) {
          ops.push({ op: 'eq', line: midB[y].text });
          x++; y++;
        } else if (dp[x + 1][y] >= dp[x][y + 1]) {
          ops.push({ op: 'del', line: midA[x].text });
          delCount++; x++;
        } else {
          ops.push({ op: 'add', line: midB[y].text });
          addCount++; y++;
        }
      }
      while (x < m) { ops.push({ op: 'del', line: midA[x++].text }); delCount++; }
      while (y < n) { ops.push({ op: 'add', line: midB[y++].text }); addCount++; }
    } else {
      for (var k = 0; k < midA.length; k++) { ops.push({ op: 'del', line: midA[k].text }); delCount++; }
      for (var l = 0; l < midB.length; l++) { ops.push({ op: 'add', line: midB[l].text }); addCount++; }
    }

    for (var s = endB + 1; s < b.length; s++) { ops.push({ op: 'eq', line: b[s].text }); }

    // 外しておいた模範解答のコメント行を、元の場所（次に来る模範解答の行の直前）へ戻す
    var shown = [];
    var next = 0;
    var takeComments = function () {
      while (next < solLines.length && solLines[next].comment) {
        shown.push({ op: 'eq', line: solLines[next++].text });
      }
    };
    ops.forEach(function (item) {
      if (item.op !== 'del') { takeComments(); next++; }
      shown.push(item);
    });
    takeComments();
    return { ops: shown, delCount: delCount, addCount: addCount };
  }

  function renderSingleDiffBlock(mineText, solText, comments) {
    var diff = buildLineDiff(mineText, solText, comments);
    if (diff.delCount === 0 && diff.addCount === 0) {
      return { same: true, delCount: 0, addCount: 0, html: '' };
    }
    var linesHtml = diff.ops.map(function (item) {
      var cls = item.op === 'del' ? 'is-del' : (item.op === 'add' ? 'is-add' : 'is-eq');
      var sign = item.op === 'del' ? '-' : (item.op === 'add' ? '+' : ' ');
      return '<span class="solution-diff-line ' + cls + '">'
        + '<span class="diff-sign" aria-hidden="true">' + sign + '</span>'
        + '<span class="diff-text">' + (item.line === '' ? ' ' : esc(item.line)) + '</span>'
        + '</span>';
    }).join('');
    return {
      same: false,
      delCount: diff.delCount,
      addCount: diff.addCount,
      html: '<div class="solution-diff-wrap"><pre class="solution-diff">' + linesHtml + '</pre></div>'
    };
  }

  global.JQDiff = {
    COMMENTS: DIFF_COMMENTS,
    commentsFor: diffCommentsFor,
    diffLines: diffLines,
    buildLineDiff: buildLineDiff,
    renderSingleDiffBlock: renderSingleDiffBlock
  };
})(window);
