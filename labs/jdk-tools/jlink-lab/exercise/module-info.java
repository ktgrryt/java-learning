/*
 * 縮小ランタイムに入れるモジュールの宣言。
 *
 * jlinkは、ここに書かれた依存を辿って必要なJDKモジュールだけを集める。
 * Menu.javaが使っているものを宣言していないと、コンパイルの時点で止まる。
 */
module example.tools {
    /* TODO Menu.javaが使うJDKモジュールを `requires モジュール名;` の形で宣言する */
    exports example.tools;
}
