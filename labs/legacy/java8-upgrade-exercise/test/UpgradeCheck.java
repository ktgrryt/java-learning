import cafe.old.MenuFile;
import cafe.old.NameCheck;
import cafe.old.TicketCode;

import java.io.File;
import java.nio.charset.Charset;
import java.nio.file.Files;
import java.util.concurrent.Callable;

/** 3つのクラスを、Java 8で動いていたころと同じ結果になるかで確かめる。このファイルは直さない。 */
public class UpgradeCheck {
    private static boolean failed;

    public static void main(String[] args) throws Exception {
        // 古い販売システムが書き出したファイルの代わり。文字コードは Windows-31J、改行は CR LF
        File menu = new File("menu.txt");
        Files.writeString(menu.toPath(), "ブレンド\r\nカフェラテ\r\n季節のケーキ①\r\n", Charset.forName("Windows-31J"));
        check("① 予約番号をBase64にする", "WS0xMjMg56qT5YG0", () -> TicketCode.encode("Y-123 窓側"));
        // 昔のBASE64Encoderは76文字ごとに改行を入れた。メールの件名に入れるので、改行は無いほうがよい
        check("① 長い予約番号でも、途中で改行しない", "1行", () ->
                TicketCode.encode("A".repeat(90)).lines().count() + "行");
        check("② 全角の空白を数える", "2", () -> NameCheck.countWideSpaces("山田\u3000花子\u3000様"));
        check("② 空白が無ければ0", "0", () -> NameCheck.countWideSpaces("Aoi Sato"));
        check("③ Windows-31Jのメニューを読む", "[ブレンド, カフェラテ, 季節のケーキ①]", () -> MenuFile.read(menu));
        System.exit(failed ? 1 : 0);
    }

    private static void check(String label, String expected, Callable<Object> action) {
        String actual;
        try {
            actual = String.valueOf(action.call());
        } catch (Exception e) {
            actual = e.toString();
        }
        if (actual.equals(expected)) {
            System.out.println("  OK   " + label);
        } else {
            System.out.println("  NG   " + label);
            System.out.println("       期待: " + expected);
            System.out.println("       実際: " + actual);
            failed = true;
        }
    }
}
