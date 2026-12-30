package jq.judge;

import jq.content.TestCase;
import jq.runner.ErrorTranslator;
import jq.runner.RunResult;

import java.util.ArrayList;
import java.util.List;

/**
 * 実行結果と期待出力を突き合わせて合否を決める。
 *
 * 判定は「見た目が同じなら合格」を狙う。行末の空白と末尾の空行は初心者が
 * 気づきにくく、学習の本題でもないので無視する。それ以外は完全一致を求める。
 */
public final class Judge {

    /**
     * 画面に並べる差分の行数の上限。
     *
     * 出力は20,000バイトまで受け取るので、ループの中の println が暴走すると
     * 数千行になる。全部返すと応答が膨らみ、1行1行が表の行になってブラウザも重くなる。
     * ずれの原因は先頭の数十行を見れば分かるので、そこで打ち切って
     * 「まだ続きがある」ことを画面に伝える（{@link CaseResult#diffTruncated()}）。
     */
    private static final int MAX_DIFF_LINES = 200;

    private Judge() {
    }

    public static CaseResult judge(TestCase testCase, RunResult run) {
        String hint;
        if (run.timedOut()) {
            hint = "5秒以内に終わりませんでした。ループが終わらなくなっていないか、"
                    + "条件やカウンタの増やし忘れを確かめましょう。";
        } else {
            hint = ErrorTranslator.forRuntimeError(run.stderr());
        }
        return judge(testCase, run, hint);
    }

    /** @param hint エラーの直し方。Java以外（SQL）は、実行した側が決めて渡す */
    public static CaseResult judge(TestCase testCase, RunResult run, String hint) {
        String expected = normalize(testCase.expected());
        String actual = normalize(run.stdout());

        boolean pass = !run.timedOut() && !run.crashed() && expected.equals(actual);
        List<CaseResult.DiffLine> allDiff = pass ? List.of() : diff(expected, actual);
        boolean diffTruncated = allDiff.size() > MAX_DIFF_LINES;
        List<CaseResult.DiffLine> diff = diffTruncated
                ? List.copyOf(allDiff.subList(0, MAX_DIFF_LINES))
                : allDiff;

        String resolvedHint = hint == null ? "" : hint;
        if (!pass && !run.timedOut() && !run.crashed() && resolvedHint.isEmpty()) {
            resolvedHint = mismatchHint(expected, actual);
        }

        return new CaseResult(
                testCase.label(),
                testCase.hidden(),
                pass,
                testCase.stdin(),
                expected,
                actual,
                diff,
                diffTruncated,
                run.stderr(),
                resolvedHint,
                run.timedOut());
    }

    /**
     * 期待出力と実出力が食い違ったとき、見た目では気づきにくい代表的なズレを1行で案内する。
     * 該当しなければ空文字を返す（本質的なロジックの違いに余計な推測を足さない）。
     */
    static String mismatchHint(String expected, String actual) {
        if (actual.isEmpty() && !expected.isEmpty()) {
            return "何も出力されていません。出力する処理や分岐の条件が通っているか確かめましょう。";
        }
        if (actual.contains("\u3000") && !expected.contains("\u3000")) {
            return "出力に全角スペース（　）が混ざっています。半角スペースに直しましょう。";
        }
        if (toHalfWidthAscii(expected).equals(toHalfWidthAscii(actual))) {
            return "文字はほぼ合っていますが、全角と半角の違いがあります（記号・数字・スペースなどを見比べてみましょう）。";
        }
        if (expected.equalsIgnoreCase(actual)) {
            return "文字は合っていますが、大文字と小文字が違います。";
        }
        if (collapseLineSpaces(expected).equals(collapseLineSpaces(actual))) {
            return "文字は合っていますが、スペースの数や位置が違います（先頭や途中の空白を見比べてみましょう）。";
        }
        if (expected.replace("\n", "").equals(actual.replace("\n", ""))) {
            return "文字は合っていますが、改行の位置や空行の数が違います。";
        }
        return "";
    }

    /** 全角スペースと全角ASCII（！〜～）を半角へ寄せて比較するための正規化。 */
    private static String toHalfWidthAscii(String text) {
        StringBuilder sb = new StringBuilder(text.length());
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '\u3000') {
                sb.append(' ');
            } else if (c >= '\uFF01' && c <= '\uFF5E') {
                sb.append((char) (c - 0xFEE0));
            } else {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    /** 行ごとの前後空白を落とし、連続する半角空白・タブを1つにまとめる。 */
    private static String collapseLineSpaces(String text) {
        String[] lines = text.split("\n", -1);
        for (int i = 0; i < lines.length; i++) {
            lines[i] = lines[i].trim().replaceAll("[ \\t]+", " ");
        }
        return String.join("\n", lines);
    }

    /** 行末の空白を除去し、CRLF を LF にそろえ、末尾の空行を落とす。 */
    public static String normalize(String text) {
        if (text == null) {
            return "";
        }
        String[] lines = text.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
        List<String> stripped = new ArrayList<>(lines.length);
        for (String line : lines) {
            stripped.add(stripTrailing(line));
        }
        int end = stripped.size();
        while (end > 0 && stripped.get(end - 1).isEmpty()) {
            end--;
        }
        return String.join("\n", stripped.subList(0, end));
    }

    private static String stripTrailing(String line) {
        int end = line.length();
        while (end > 0 && Character.isWhitespace(line.charAt(end - 1))) {
            end--;
        }
        return line.substring(0, end);
    }

    /** 期待と実際を行単位で並べる。行数が違う場合は足りない側を null にする。 */
    static List<CaseResult.DiffLine> diff(String expected, String actual) {
        String[] e = expected.isEmpty() ? new String[0] : expected.split("\n", -1);
        String[] a = actual.isEmpty() ? new String[0] : actual.split("\n", -1);
        int max = Math.max(e.length, a.length);
        List<CaseResult.DiffLine> lines = new ArrayList<>(max);
        for (int i = 0; i < max; i++) {
            String ev = i < e.length ? e[i] : null;
            String av = i < a.length ? a[i] : null;
            lines.add(new CaseResult.DiffLine(i + 1, ev, av, ev != null && ev.equals(av)));
        }
        return List.copyOf(lines);
    }
}
