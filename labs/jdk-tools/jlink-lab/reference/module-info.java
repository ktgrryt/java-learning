/*
 * 縮小ランタイムに入れるモジュールの宣言。
 *
 * jlinkは、ここに書かれた依存を辿って必要なJDKモジュールだけを集める。
 * java.net.httpを宣言すると、出来るイメージはjava.base + java.net.http + このモジュールになる。
 */
module example.tools {
    requires java.net.http;
    exports example.tools;
}
