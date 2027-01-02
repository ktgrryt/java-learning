/*
 * 起動に要る /api/state を、ほかのファイルを待たずに頼んでおく。
 *
 * <head> のいちばん上で読む。app.js（本文の末尾）が頼むと、画面のファイルを全部読み終えてから
 * サーバが組み立て始めることになり、そのぶん最初の画面が遅れる。受け取るのは app.js の boot。
 */
window.JQFirstState = fetch('/api/state');
// 失敗は boot が画面に出す。ここでは「誰も受け取らなかった失敗」の記録だけを防ぐ
window.JQFirstState.catch(function () {});
