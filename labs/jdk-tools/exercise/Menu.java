package example.tools;

import java.util.List;

/**
 * ビルドしたクラスを、実行環境の版と依存モジュールの両面から観察するための小さなプログラム。
 *
 * 出力は次の2行にします。
 *   first=espresso last=mocha
 *   path=/menu
 */
public final class Menu {
    public static void main(String[] args) {
        List<String> drinks = List.of("espresso", "latte", "mocha");
        /* TODO Java 21で追加されたSequencedCollectionのメソッド getFirst() / getLast() で先頭と末尾を取り出す */
        String first = drinks.get(0);
        String last = drinks.get(drinks.size() - 1);
        System.out.println("first=" + first + " last=" + last);
        /*
         * TODO java.net.URI と java.net.http.HttpRequest をインポートし、
         *      HttpRequest request = HttpRequest.newBuilder(URI.create("http://example.com/menu")).build();
         *      のように組み立てて、request.uri().getPath() を使って path=/menu と表示する
         */
    }
}
