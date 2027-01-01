package jq.runner;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * javac / JVM のエラーを初心者向けの日本語ヒントに置き換える。
 *
 * 「何が起きたか」より「次に何を直せばいいか」を書くことを優先する。
 *
 * 判定には {@code javax.tools.Diagnostic#getCode()} の診断コードを使う。
 * javac のメッセージ本文は実行環境のロケールで変わってしまうため、
 * 文字列マッチだけに頼ると英語環境で効かなくなる。診断コードは変わらない。
 * メッセージ本文は、記号名や変数名のような「細部」を拾うためだけに見る
 * （引用符に囲まれたトークンや識別子はロケールに関係なく同じ形で現れる）。
 */
public final class ErrorTranslator {

    private ErrorTranslator() {
    }

    /** メッセージ中の 'x' のように引用符で囲まれたトークン。日本語でも英語でも同じ形で出る。 */
    private static final Pattern QUOTED = Pattern.compile("'([^']{1,20})'");

    /** クラス名らしい形（大文字始まり）。import を勧めるかどうかの入口の判定に使う。 */
    private static final Pattern CLASS_NAME = Pattern.compile("[A-Z][A-Za-z0-9_]*");

    /**
     * import が要るクラスを探すパッケージ。<b>先に見つかったものを使う</b>ので並び順が意味を持つ
     * （`java.util.Date` と `java.sql.Date` のように同名のクラスがある）。教材が使うものを、
     * 基礎編から順に並べてある。{@code java.lang} は import が要らないので入れない。
     *
     * <p>表にクラス名を持たず、JDKへ {@code Class.forName} で問い合わせる。教材が新しい
     * クラスを使い始めても書き足す必要がなく、パッケージ名を書き間違えたまま
     * 「`import java.util.LocalDate;`」と勧めてしまうこともない。
     */
    private static final String[] IMPORTABLE_PACKAGES = {
        "java.util", "java.util.function", "java.util.stream",
        "java.time", "java.time.format", "java.time.temporal",
        "java.io", "java.nio.file", "java.nio.charset",
        "java.math", "java.util.regex", "java.text",
        "java.util.concurrent", "java.util.concurrent.atomic", "java.sql",
    };

    /**
     * コンパイルエラーへのヒント。該当がなければ空文字を返す（UIは元のメッセージだけを出す）。
     *
     * @param code    診断コード（例 {@code compiler.err.expected}）
     * @param message javac のメッセージ本文
     */
    public static String forCompileError(String code, String message) {
        if (code == null) {
            code = "";
        }
        String msg = message == null ? "" : message;

        switch (code) {
            case "compiler.err.expected", "compiler.err.expected1", "compiler.err.expected2",
                 "compiler.err.expected3" -> {
                return forMissingToken(msg);
            }
            case "compiler.err.expected4" -> {
                return "波かっこ } が多すぎるようです。クラスの外にコードがはみ出していないか、"
                        + "{ と } の数が合っているか数えてみましょう。";
            }
            case "compiler.err.premature.eof" -> {
                return "コードが途中で終わっています。閉じ忘れた } や \" がないか、"
                        + "いちばん下から順に確かめてみましょう。";
            }
            case "compiler.err.cant.resolve", "compiler.err.cant.resolve.args",
                 "compiler.err.cant.resolve.location", "compiler.err.cant.resolve.location.args" -> {
                String name = symbolName(msg);
                String typoHint = commonTypoHint(name);
                if (typoHint != null) {
                    return typoHint;
                }
                String importable = importPackageOf(name);
                if (importable != null) {
                    return "「" + name + "」を使うには import が必要です。いちばん上（`class` より前）へ"
                            + " `import " + importable + "." + name + ";` を書き足しましょう。";
                }
                String subject = name != null ? "「" + name + "」" : "この名前";
                return subject + " が見つかりません。つづりが合っているか、使う前に値を用意できているか、"
                        + "大文字と小文字が合っているかを確かめましょう（Javaは大文字と小文字を区別します）。";
            }
            case "compiler.err.illegal.char" -> {
                if (msg.contains("\\u3000")) {
                    return "全角スペース（　）が混ざっています。見た目は空白ですが Java ではエラーになります。"
                            + "半角スペースに打ち直しましょう。";
                }
                return "Java のコードに使えない文字（全角の記号 `；` `（` `）` `”` や全角スペースなど）が混ざっています。"
                        + "半角で打ち直しましょう。";
            }
            case "compiler.err.cant.assign.val.to.var", "compiler.err.cant.assign.val.to.final.var" -> {
                return "`final` を付けた変数は、最初の1回を入れたあとに書き換えられません。"
                        + "後から値を変えたい変数なら `final` を外しましょう。";
            }
            case "compiler.err.unreported.exception.need.to.catch.or.throw" -> {
                return "失敗するかもしれない処理（検査例外）の備えが必要です。"
                        + "`try { ... } catch (...) { ... }` で受け止めるか、メソッド宣言に `throws ...` を付けましょう。";
            }
            case "compiler.err.method.does.not.override.superclass" -> {
                return "`@Override` を付けたメソッドが、親クラスやインターフェースの宣言と一致していません。"
                        + "メソッド名・引数の型と数・戻り値の型を見比べましょう。";
            }
            case "compiler.err.prob.found.req", "compiler.err.prob.found.req.1" -> {
                if (msg.contains("double") && msg.contains("int")) {
                    return "小数（double）を整数（int）にそのままは入れられません。"
                            + "小数のまま使うなら左側を `double` にし、整数として使うなら右側を整数にしましょう。";
                }
                if (msg.contains("String") && msg.contains("int")) {
                    return "文字列と整数は別の型です。`\"123\"` は文字列、`123` は整数です。"
                            + "クォートの有無と、左側に書いた型を確かめましょう。";
                }
                if (msg.contains("Optional")) {
                    return "`Optional<T>` は値そのものではなく「入っているかもしれない箱」です。"
                            + "中身を取り出すなら `orElse(...)` や `orElseThrow()` を使いましょう。";
                }
                if (msg.contains("BigDecimal")) {
                    return "`BigDecimal` と `int` / `double` は別の型です。"
                            + "`new BigDecimal(\"...\")` や `BigDecimal.valueOf(...)` で変換しましょう。";
                }
                return "型が合っていません。左側の箱の型と、右側の値の型が同じか確かめましょう。";
            }
            case "compiler.err.var.might.not.have.been.initialized" -> {
                return "変数を宣言しただけで、まだ値を入れていません。使う前に値を代入しましょう。"
                        + "例: `int sum = 0;`";
            }
            case "compiler.err.already.defined" -> {
                return "同じ名前をもう一度宣言しています。2回目は型（`int` など）を書かず、"
                        + "代入だけにしましょう。例: 2行目は `n = 2;`";
            }
            case "compiler.err.missing.ret.stmt" -> {
                return "戻り値のあるメソッドなのに `return` がありません。"
                        + "どの分岐を通っても必ず `return` するようにしましょう。";
            }
            case "compiler.err.unclosed.str.lit" -> {
                return "文字列のダブルクォート \" が閉じられていません。\" は必ず2つで挟みます。";
            }
            case "compiler.err.unclosed.char.lit" -> {
                return "シングルクォート ' が閉じられていません。"
                        + "文字列には ' ではなくダブルクォート \" を使います（' は1文字だけのとき）。";
            }
            case "compiler.err.unclosed.comment" -> {
                return "コメントの `/*` が `*/` で閉じられていません。";
            }
            case "compiler.err.operator.cant.be.applied", "compiler.err.operator.cant.be.applied.1" -> {
                String op = firstQuoted(msg);
                String opText = op != null ? "演算子 `" + op + "` " : "その演算子";
                if (msg.contains("String")) {
                    return opText + "はこの文字列には使えません。記号と左右の値の型を確かめましょう。";
                }
                return opText + "はこの型どうしでは使えません。左右の値の型を確かめましょう。";
            }
            case "compiler.err.non-static.cant.be.ref" -> {
                return "`main` は static なので、static でないものを直接は使えません。"
                        + "そのメソッドや変数に `static` を付けるか、`new` でオブジェクトを作ってから使いましょう。";
            }
            case "compiler.err.cant.apply.symbol", "compiler.err.cant.apply.symbols" -> {
                return "メソッドに渡した引数の数か型が合っていません。カッコの中身を見直しましょう。";
            }
            case "compiler.err.unreachable.stmt" -> {
                return "`return` や `break` の後ろに、絶対に実行されないコードがあります。";
            }
            case "compiler.err.not.stmt" -> {
                return "文として成り立っていません。`=` の左に変数名があるか、"
                        + "`int = 5;` のように名前を書き忘れていないか確かめましょう。";
            }
            case "compiler.err.illegal.start.of.expr", "compiler.err.illegal.start.of.type" -> {
                return "式の書き方が崩れています。ひとつ上の行に `;` や `}` の抜けがないか確かめましょう。";
            }
            case "compiler.err.class.public.should.be.in.file" -> {
                // このアプリは「最初に見つかった public 型」の名前でファイルを保存するので、
                // クラス名が Main でなくても通る。ここに来るのは public な型が2つ以上あるとき。
                return "1つのファイルに `public` なクラスは1つだけ置けます。"
                        + "補助のクラスからは `public` を外しましょう"
                        + "（`public class Dog` → `class Dog`）。";
            }
            case "compiler.err.doesnt.exist" -> {
                return "その `import` のパッケージが見つかりません。つづりを確かめましょう。"
                        + "Scanner なら `import java.util.Scanner;` です。";
            }
            case "compiler.err.cant.deref" -> {
                return "`int` や `double` のような基本の型には `.` でメソッドを呼べません。";
            }
            case "compiler.err.void.not.allowed.here" -> {
                return "何も返さない（void の）メソッドの結果を使おうとしています。";
            }
            case "compiler.err.no.suitable.method.found" -> {
                return "その名前のメソッドはありますが、渡した引数に合うものがありません。引数の型と数を見直しましょう。";
            }
            case "compiler.err.invalid.meth.decl.ret.type.req" -> {
                return "メソッドの戻り値の型がありません。`void` か `int` などを名前の前に書きます。";
            }
            case "compiler.err.abstract.cant.be.instantiated",
                 "compiler.err.new.abstract.cant.be.instantiated" -> {
                return "抽象クラスやインタフェースは `new` で直接作れません。";
            }
            case "compiler.err.cant.ref.non.effectively.final.var" -> {
                return "ラムダ式や匿名クラスの中から使う外側のローカル変数は、あとから書き換えられません（実質的 final）。"
                        + "外側の変数を書き換える代わりに、Stream の集計メソッド（`sum` / `count` / `reduce` など）を使うか、"
                        + "別の構造へ変えましょう。";
            }
            case "compiler.err.not.exhaustive" -> {
                return "`switch` 式ですべてのパターンを網羅できていません。"
                        + "足りない `case` を書き足すか、`default -> ...` を追加しましょう。";
            }
            case "compiler.err.cant.apply.diamond", "compiler.err.cant.infer.local.var.type" -> {
                return "右辺だけでは型を推論できませんでした。"
                        + "ジェネリクスの型引数（`<String>` など）や変数の型を明示して書きましょう。";
            }
            case "compiler.err.override.weaker.access" -> {
                return "オーバーライドしたメソッドの公開範囲が親より狭くなっています。"
                        + "インターフェースや親クラスと同じ公開範囲（例: `public`）を付けましょう。";
            }
            case "compiler.err.does.not.override.abstract" -> {
                return "抽象クラスやインターフェースで約束されたメソッドを実装しきれていません。"
                        + "足りないメソッド名・引数・戻り値の型を確認して書き足しましょう。";
            }
            default -> {
                return "";
            }
        }
    }

    /** 初学者がよく打ち間違える代表的な識別子へのピンポイント案内。 */
    private static String commonTypoHint(String name) {
        if (name == null) {
            return null;
        }
        return switch (name) {
            case "string" -> "文字列の型は先頭が大文字の `String` です（小文字の `string` は使えません）。";
            case "system" -> "`System` は先頭が大文字です（`System.out.println(...)`）。";
            case "bool" -> "Java の真偽値の型は `bool` ではなく `boolean` です。";
            case "printline", "pritln", "prinltn", "prinln" -> "画面出力のメソッド名は `println`（print + ln）です。";
            case "lenght", "lenth" -> "長さは `length`（配列は `.length`、文字列は `.length()`）とつづります。";
            default -> null;
        };
    }

    /** `';' expected` 系のヒント。足りない記号ごとに言い方を変える。 */
    private static String forMissingToken(String message) {
        String token = firstQuoted(message);
        if (token == null) {
            return "記号が足りません。この行とひとつ上の行を見比べてみましょう。";
        }
        return switch (token) {
            case ";" -> "文の終わりのセミコロン `;` が足りません。"
                    + "この行か、ひとつ上の行の末尾に `;` を足してみましょう。";
            case ")" -> "閉じカッコ `)` が足りません。`(` と `)` の数が同じか数えてみましょう。";
            case "(" -> "開きカッコ `(` が足りません。";
            case "}" -> "閉じ波かっこ `}` が足りません。`{` と `}` の数が同じか数えてみましょう。";
            case "{" -> "開き波かっこ `{` が足りません。";
            case "]" -> "閉じ角かっこ `]` が足りません。";
            case "=" -> "代入の `=` が足りません。";
            default -> "`" + token + "` が足りません。この行の書き方を見直しましょう。";
        };
    }

    /** 実行時例外（stderr）へのヒント。 */
    public static String forRuntimeError(String stderr) {
        if (stderr == null || stderr.isEmpty()) {
            return "";
        }
        if (stderr.contains("ArrayIndexOutOfBoundsException")) {
            return "配列の範囲外を見ています。添字は `0` から `長さ - 1` までです。"
                    + "ループの条件が `<=` になっていないか確かめましょう。";
        }
        if (stderr.contains("StringIndexOutOfBoundsException")) {
            return "文字列の範囲外を見ています。`charAt` の添字は `0` から `length() - 1` までです。";
        }
        if (stderr.contains("IndexOutOfBoundsException")) {
            return "リストなどの範囲外の番号を見ています。添字は `0` から `size() - 1` までです。";
        }
        if (stderr.contains("NullPointerException")) {
            return "まだ何も入っていない（null の）変数を使おうとしています。"
                    + "`new` や代入を忘れていないか確かめましょう。";
        }
        if (stderr.contains("ArithmeticException") && stderr.contains("/ by zero")) {
            return "0 で割り算をしています。割る数が 0 でないかを先に確かめましょう。";
        }
        if (stderr.contains("NumberFormatException")) {
            return "数値に変換できない文字列を変換しようとしています。"
                    + "余分な空白や文字が混ざっていないか確かめましょう。";
        }
        if (stderr.contains("InputMismatchException")) {
            return "入力の形が想定と違います。`nextInt()` で読むところに数値以外が来ていませんか。";
        }
        if (stderr.contains("NoSuchElementException")) {
            return "読む入力が足りません。`Scanner` で読む回数と、与えられた入力の数が合っているか確かめましょう。";
        }
        if (stderr.contains("ConcurrentModificationException")) {
            return "拡張 `for` ループで回している途中にリストを追加・削除しています。"
                    + "`removeIf` を使うか、別のリストへ集めてから処理しましょう。";
        }
        if (stderr.contains("UnsupportedOperationException")) {
            return "変更できないリストやマップ（`List.of(...)` / `Map.of(...)` など）を書き換えようとしています。"
                    + "変更したいときは `new ArrayList<>(...)` などで作り直しましょう。";
        }
        if (stderr.contains("StackOverflowError")) {
            return "メソッドが自分自身を呼び続けています。再帰が止まる条件があるか確かめましょう。";
        }
        if (stderr.contains("OutOfMemoryError")) {
            return "メモリを使い切りました。ループの中で配列やリストを増やし続けていないか確かめましょう。";
        }
        if (stderr.contains("ClassCastException")) {
            return "別の型に無理に変換しようとしています。";
        }
        if (stderr.contains("NegativeArraySizeException")) {
            return "配列の長さにマイナスの数を指定しています。";
        }
        if (stderr.contains("DateTimeParseException")) {
            return "日付や時刻の書式が想定と合っていません。区切り文字・桁数・`DateTimeFormatter` のパターン（`yyyy-MM-dd` など）を確かめましょう。";
        }
        if (stderr.contains("DateTimeException")) {
            return "日付や時刻の値が正しくありません。存在しない日付（例: 2月30日）や範囲外の時刻になっていないか確かめましょう。";
        }
        if (stderr.contains("NoSuchFileException") || stderr.contains("FileNotFoundException")) {
            return "指定したファイルが見つかりません。ファイル名やパスのつづり、先にファイルが作られているかを確かめましょう。";
        }
        if (stderr.contains("PatternSyntaxException")) {
            return "正規表現の書き方に誤りがあります。かっこの対応やエスケープ（`\\` の数）を確かめましょう。";
        }
        // printf / String.format の書式の間違い。どれも IllegalArgumentException の仲間だが、
        // stderr に出る名前は別なので、ここで見ないとヒントが付かない
        if (stderr.contains("IllegalFormatConversionException")) {
            return "`printf` や `String.format` の書式と、渡した値の型が合っていません。"
                    + "整数は `%d`、小数は `%f`（`%.1f` など）、文字列は `%s` です。";
        }
        if (stderr.contains("MissingFormatArgumentException")) {
            return "`printf` や `String.format` に渡した値が足りません。"
                    + "`%d` や `%s` の数だけ、後ろに値を並べましょう（`%n` には要りません）。";
        }
        if (stderr.contains("UnknownFormatConversionException")) {
            return "`%` の後ろが、使える書式になっていません。`%d`・`%s` などのつづりを確かめましょう。"
                    + "`%` という文字そのものを出すときは `%%` と書きます。";
        }
        if (stderr.contains("IllegalFormatPrecisionException")) {
            return "小数点以下の桁数（`%.1f` の `.1`）は、整数の `%d` には付けられません。"
                    + "整数なら `%d`、小数なら `%.1f` のように書きましょう。";
        }
        if (stderr.contains("IllegalArgumentException")) {
            return "メソッドに渡した引数の値が不正です。範囲や条件（負の数・空文字・書式など）を確かめましょう。";
        }
        if (stderr.contains("IllegalStateException")) {
            return "今の状態ではこの操作を呼べません。事前の準備や呼び出す順番（すでに閉じたあとなど）を確かめましょう。";
        }
        return "";
    }

    // ------------------------------------------------------------- 細部の抽出

    /** メッセージ中で最初に引用符で囲まれたトークン。 */
    private static String firstQuoted(String message) {
        Matcher m = QUOTED.matcher(message);
        return m.find() ? m.group(1) : null;
    }

    /**
     * 「シンボルを見つけられません」系のメッセージから識別子名を取り出す。
     *
     * javac は次の形で複数行を返す（英語環境でも構造は同じ）。
     * <pre>
     *   シンボルを見つけられません
     *     シンボル:   変数 nam         ← ここの最後の語が欲しい
     *     場所: クラス Main
     * </pre>
     */
    private static String symbolName(String message) {
        String[] lines = message.split("\n");
        if (lines.length < 2) {
            return null;
        }
        String[] words = lines[1].strip().split("\\s+");
        if (words.length == 0) {
            return null;
        }
        String last = words[words.length - 1];
        int paren = last.indexOf('(');   // メソッドは printline(java.lang.String) の形で出る
        if (paren > 0) {
            last = last.substring(0, paren);
        }
        return last.isEmpty() ? null : last;
    }

    /**
     * 見つからなかった名前が「import すれば使えるJDKのクラス」なら、そのパッケージ名。
     * 違えば null（自作クラスの書き忘れや、変数名のつづり間違いはこちらへ落ちる）。
     *
     * <p>javacのメッセージに書かれた種別（「クラス」「変数」）では判定しない。
     * {@code Files.writeString(...)} の import 忘れは、javacからは
     * <b>「シンボル: 変数 Files」</b>として届く（フィールド参照に見えるため）。
     * 大文字始まりであることと、そのパッケージに実物があることだけで決める。
     */
    private static String importPackageOf(String name) {
        if (name == null || !CLASS_NAME.matcher(name).matches()) {
            return null;
        }
        ClassLoader loader = ErrorTranslator.class.getClassLoader();
        for (String pkg : IMPORTABLE_PACKAGES) {
            try {
                Class.forName(pkg + "." + name, false, loader);
                return pkg;
            } catch (ClassNotFoundException | LinkageError ignored) {
                // このパッケージには無い。次を試す
            }
        }
        return null;
    }
}
