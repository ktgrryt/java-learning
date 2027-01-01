/*
 * project / runtime-lab 問題用のファイル一覧と複数ファイルエディタ。
 * app.js から切り出した独立部品（JQHighlight.escapeHtml と JQEditor のみに依存）。
 */
(function (global) {
  'use strict';

  var esc = global.JQHighlight.escapeHtml;

  // ---- ファイル一覧の木（VSCodeのエクスプローラーのような見せ方） ----------

  /**
   * `{path: "src/main/java/App.java", …}` の並びから、フォルダとファイルの木を作る。
   *
   * 並び順はVSCodeに合わせて「フォルダが先、次にファイル」。名前の大小文字は区別しない。
   * サーバが渡してくるのは path のコード順（大文字が先で `README.md` が `pom.xml` より前）
   * なので、ここで並べ替える。
   */
  function buildFileTree(files) {
    var root = { name: '', path: '', dirs: [], files: [] };
    files.forEach(function (file) {
      var parts = file.path.split('/');
      var node = root;
      for (var i = 0; i < parts.length - 1; i++) {
        node = findOrAddDir(node, parts[i]);
      }
      node.files.push({ name: parts[parts.length - 1], file: file });
    });
    sortTree(root);
    // フォルダが1つだけ続く区間は1行にまとめる（VSCodeの compact folders と同じ）。
    // src / main / java / example / greeting と5段字下げしても、
    // 分かることは増えないのに横幅だけ食われる。
    root.dirs.forEach(compactDirs);
    return root;
  }

  function findOrAddDir(node, name) {
    var found = node.dirs.find(function (dir) { return dir.name === name; });
    if (found) { return found; }
    var dir = { name: name, path: node.path ? node.path + '/' + name : name, dirs: [], files: [] };
    node.dirs.push(dir);
    return dir;
  }

  function byName(a, b) {
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.name.localeCompare(b.name);
  }

  function sortTree(node) {
    node.dirs.sort(byName);
    node.files.sort(byName);
    node.dirs.forEach(sortTree);
  }

  function compactDirs(dir) {
    while (dir.dirs.length === 1 && dir.files.length === 0) {
      var only = dir.dirs[0];
      dir.name = dir.name + '/' + only.name;
      dir.path = only.path;
      dir.files = only.files;
      dir.dirs = only.dirs;
    }
    dir.dirs.forEach(compactDirs);
  }

  // ---- ファイル一覧とコードの境目 ------------------------------------------

  /**
   * ファイル一覧の幅（px）。動かすまでは何も入れず、CSSの既定の幅に任せる。
   * 割合ではなくpxで覚えるのは、窓や問題文の幅を変えたときに、増えたぶんをコードへ回すため。
   */
  var LIST_SPLIT = { key: 'jq-project-files', css: '--file-list', min: 100, work: 240, step: 16 };

  function savedListWidth() {
    var saved = NaN;
    try { saved = parseFloat(localStorage.getItem(LIST_SPLIT.key)); } catch (e) { /* 既定で足りる */ }
    return isFinite(saved) ? Math.max(LIST_SPLIT.min, saved) : null;
  }

  /** 幅を変えるつまみ。問題文とコードの境目（app.js の attachTaskReadSplit）と同じ操作にしてある。 */
  function buildListSplit(host) {
    var bar = document.createElement('div');
    bar.className = 'project-file-split';
    bar.tabIndex = 0;
    bar.setAttribute('role', 'separator');
    bar.setAttribute('aria-orientation', 'vertical');
    bar.setAttribute('aria-label', 'ファイル一覧とコードの幅を調整');
    bar.setAttribute('aria-valuemin', 0);
    bar.setAttribute('aria-valuemax', 100);
    bar.title = 'ドラッグで幅を調整（ダブルクリックで元に戻す）';

    var size = savedListWidth();        // null は既定の幅
    function listWidth() { return host.querySelector('.project-file-list').getBoundingClientRect().width; }
    function paint(target) {
      if (size === null) { target.style.removeProperty(LIST_SPLIT.css); }
      else { target.style.setProperty(LIST_SPLIT.css, size + 'px'); }
    }
    function announce() {
      var total = host.clientWidth;
      if (total > 0) { bar.setAttribute('aria-valuenow', Math.round(listWidth() / total * 100)); }
    }
    function resize(next) {
      var max = Math.max(LIST_SPLIT.min, host.clientWidth - LIST_SPLIT.work);
      size = Math.round(Math.min(max, Math.max(LIST_SPLIT.min, next)));
      paint(host);
      announce();
    }
    function save() {
      try {
        if (size === null) { localStorage.removeItem(LIST_SPLIT.key); }
        else { localStorage.setItem(LIST_SPLIT.key, String(size)); }
      } catch (e) { /* 使えなくても困らない */ }
      // 同じレッスンのほかの問題も、もう組み立ててある
      Array.prototype.forEach.call(document.querySelectorAll('.project-editor'), paint);
    }
    paint(host);

    var grab = 0;                       // 掴んだ位置と境目のずれ。足さないと、掴んだだけで動く
    var moved = false;
    bar.addEventListener('focus', announce);
    bar.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      bar.focus();
      bar.setPointerCapture(e.pointerId);
      grab = listWidth() - e.clientX;
      moved = false;
      bar.classList.add('is-dragging');
      document.body.classList.add('is-col-resizing');
    });
    bar.addEventListener('pointermove', function (e) {
      if (!bar.hasPointerCapture(e.pointerId)) { return; }
      moved = true;
      resize(e.clientX + grab);
    });
    bar.addEventListener('lostpointercapture', function () {
      bar.classList.remove('is-dragging');
      document.body.classList.remove('is-col-resizing');
      if (moved) { save(); }
    });
    bar.addEventListener('dblclick', function () {
      size = null;
      save();
      announce();
    });
    bar.addEventListener('keydown', function (e) {
      var step = e.key === 'ArrowRight' ? LIST_SPLIT.step : (e.key === 'ArrowLeft' ? -LIST_SPLIT.step : 0);
      if (!step) { return; }
      e.preventDefault();
      resize(listWidth() + step);
      save();
    });
    return bar;
  }

  /** project問題用のファイルナビゲータと、ファイルごとの軽量エディタ。 */
  function ProjectEditor(host, project) {
    this.host = host;
    this.project = project;
    this.fileEditors = {};
    this.changeHandlers = [];
    this.onSubmit = null;
    this.activePath = null;
    this._build();
  }

  ProjectEditor.prototype._build = function () {
    var self = this;
    this.host.classList.add('project-editor');
    this.host.innerHTML = '<div class="project-file-list" role="tablist" aria-label="プロジェクトのファイル"></div>' +
      '<div class="project-file-work"></div>';
    this.host.insertBefore(buildListSplit(this.host), this.host.lastChild);
    var list = this.host.querySelector('.project-file-list');
    var work = this.host.querySelector('.project-file-work');
    this._renderFileTree(list);

    this.project.files.forEach(function (file, index) {
      var pane = document.createElement('div');
      pane.className = 'project-file-pane';
      pane.setAttribute('data-path', file.path);
      pane.hidden = true;
      pane.innerHTML = '<div class="project-file-bar"><code>' + esc(file.path) + '</code>' +
        '<span>' + (file.editable ? '編集できます' : '参照専用') + '</span></div>' +
        '<div class="project-file-editor-host"></div>';
      work.appendChild(pane);

      var editor = new window.JQEditor(pane.querySelector('.project-file-editor-host'), {
        language: file.language,
        ariaLabel: file.path + (file.editable ? 'を編集する欄' : 'の内容')
      });
      editor.setValue(file.content);
      editor.input.readOnly = !file.editable;
      if (!file.editable) { editor.host.classList.add('is-readonly'); }
      editor.onSubmit = function () { if (self.onSubmit) { self.onSubmit(); } };
      if (file.editable) {
        editor.input.addEventListener('input', function () {
          self.changeHandlers.forEach(function (handler) { handler(); });
        });
      }
      self.fileEditors[file.path] = editor;
      if (index === 0) self.activePath = file.path;
    });

    var firstEditable = this.project.files.find(function (file) { return file.editable; });
    this.show(firstEditable ? firstEditable.path : this.activePath);
  };

  /**
   * ファイル一覧を、フォルダの行とファイルの行を並べて描く。
   *
   * フォルダは場所を示す見出しで、押せない（折りたたみは無い）。押せるのは
   * ファイルの行だけなので、一覧は今までどおり「表示するファイルを選ぶ」ものになる。
   */
  ProjectEditor.prototype._renderFileTree = function (list) {
    var self = this;
    (function walk(node, depth) {
      node.dirs.forEach(function (dir) {
        list.appendChild(self._dirRow(dir, depth));
        walk(dir, depth + 1);
      });
      node.files.forEach(function (entry) {      // ファイルはフォルダのあと
        list.appendChild(self._fileRow(entry, depth));
      });
    })(buildFileTree(this.project.files), 0);
  };

  /**
   * フォルダの見出し。
   *
   * 読み上げからは外す（aria-hidden）。ファイルの行がフルパスを読ませるので、
   * 場所は文字で伝わっており、見出しはその字下げを目で追うためだけにある。
   */
  ProjectEditor.prototype._dirRow = function (dir, depth) {
    var row = this._row('div', 'project-file-dir', depth);
    row.setAttribute('aria-hidden', 'true');
    row.innerHTML = '<span class="project-file-mark"></span>' +
      '<span class="project-file-dirname">' + esc(dir.name) + '</span>';
    return row;
  };

  ProjectEditor.prototype._fileRow = function (entry, depth) {
    var self = this;
    var file = entry.file;
    var row = this._row('button', 'project-file-tab' + (file.editable ? ' is-editable' : ''), depth);
    row.type = 'button';
    row.setAttribute('role', 'tab');
    row.setAttribute('data-path', file.path);
    // 色だけで編集できるかを表さない。読み上げと吹き出しには文字で入れる
    row.setAttribute('aria-label', file.path + (file.editable ? '（編集できます）' : '（参照専用）'));
    row.title = row.getAttribute('aria-label');
    row.innerHTML = '<span class="project-file-mark" aria-hidden="true"></span>' +
      '<span class="project-file-name">' + esc(entry.name) + '</span>' +
      (file.editable ? '<span class="project-file-mode">編集</span>' : '');
    row.addEventListener('click', function () { self.show(file.path); });
    return row;
  };

  ProjectEditor.prototype._row = function (tag, className, depth) {
    var row = document.createElement(tag);
    row.className = 'project-file-row ' + className;
    row.style.setProperty('--depth', String(depth));   // 字下げの段数
    return row;
  };

  ProjectEditor.prototype.show = function (path) {
    this.activePath = path;
    Array.prototype.forEach.call(this.host.querySelectorAll('.project-file-tab'), function (tab) {
      var active = tab.getAttribute('data-path') === path;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    Array.prototype.forEach.call(this.host.querySelectorAll('.project-file-pane'), function (pane) {
      pane.hidden = pane.getAttribute('data-path') !== path;
    });
  };

  ProjectEditor.prototype.getFiles = function () {
    var result = {};
    var self = this;
    this.project.files.forEach(function (file) {
      if (file.editable) result[file.path] = self.fileEditors[file.path].getValue();
    });
    return result;
  };

  ProjectEditor.prototype.setFiles = function (files) {
    var self = this;
    this.project.files.forEach(function (file) {
      if (file.editable && Object.prototype.hasOwnProperty.call(files, file.path)) {
        self.fileEditors[file.path].setValue(files[file.path]);
      }
    });
  };

  ProjectEditor.prototype.restore = function () {
    var initial = {};
    this.project.files.forEach(function (file) { if (file.editable) initial[file.path] = file.content; });
    this.setFiles(initial);
  };

  ProjectEditor.prototype.onChange = function (handler) { this.changeHandlers.push(handler); };
  ProjectEditor.prototype.focus = function () {
    if (this.fileEditors[this.activePath]) this.fileEditors[this.activePath].focus();
  };

  global.JQProjectEditor = ProjectEditor;
})(window);
