import cafe.invoice.NewInvoice;
import cafe.invoice.OldInvoice;
import cafe.invoice.Order;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** 同じ注文を新旧の両方に渡し、結果を比べる。このファイルは直さない。 */
public class CompareOldAndNew {
    private static boolean failed;

    public static void main(String[] args) throws Exception {
        compare("会員ではない注文", 300, null, "2026-01-01", 700, false);
        compare("会員の割引", 300, "GOLD,SILVER", "2026-01-01", 700, false);
        compare("月末・うるう年・年末の支払期限", 300, null, "2027-10-01", 200, true);
        together();

        System.exit(failed ? 1 : 0);
    }

    private static void compare(String label, int count, String ranks, String from, int days, boolean monthEnd)
            throws Exception {
        int same = 0;
        String difference = null;
        for (Order order : orders(count, ranks, LocalDate.parse(from), days, monthEnd)) {
            String expected = OldInvoice.text(order);
            String actual = newText(order);
            if (expected.equals(actual)) {
                same++;
            } else if (difference == null) {
                difference = "注文: " + order + "\n旧:\n" + expected + "\n新:\n" + actual;
            }
        }
        report(label + "（" + same + "/" + count + "件が同じ）", same == count, difference);
    }

    /** 8人が同時に使っても、1人ずつ使ったときと同じ結果になるか。 */
    private static void together() throws Exception {
        List<Order> orders = orders(4000, null, LocalDate.parse("2026-01-01"), 700, false);
        List<Callable<String>> tasks = new ArrayList<>();
        List<String> expected = new ArrayList<>();
        for (Order order : orders) {
            expected.add(OldInvoice.text(order));     // 1人ずつなら、旧も正しい
            tasks.add(() -> newText(order));
        }
        int same = 0;
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            List<Future<String>> results = pool.invokeAll(tasks);
            for (int i = 0; i < results.size(); i++) {
                if (expected.get(i).equals(results.get(i).get())) {
                    same++;
                }
            }
        }
        report("8人が同時に使う（" + same + "/" + orders.size() + "件が同じ）", same == orders.size(),
                "日付を読み書きする部品を、全員で使い回していないか調べてください");
    }

    private static String newText(Order order) {
        try {
            return NewInvoice.text(order);
        } catch (RuntimeException e) {
            return "例外 " + e;
        }
    }

    private static List<Order> orders(int count, String ranks, LocalDate from, int days, boolean monthEnd) {
        Random random = new Random(20260813);         // いつ動かしても同じ注文になる
        String[] names = {"山田", "佐藤", "Aoi"};
        String[] menu = {"ブレンド", "ラテ", "ケーキ"};
        List<Order> orders = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            List<Order.Item> items = new ArrayList<>();
            for (int n = 1 + random.nextInt(3); n > 0; n--) {
                items.add(new Order.Item(menu[random.nextInt(3)], 101 + random.nextInt(900), 1 + random.nextInt(5)));
            }
            LocalDate date = from.plusDays(random.nextInt(days));
            if (monthEnd) {
                date = date.withDayOfMonth(date.lengthOfMonth());
            }
            String rank = ranks == null ? null : ranks.split(",")[random.nextInt(2)];
            orders.add(new Order(names[random.nextInt(3)], date.toString(), rank, items));
        }
        return orders;
    }

    private static void report(String label, boolean ok, String detail) {
        System.out.println((ok ? "  OK   " : "  NG   ") + label);
        if (!ok) {
            failed = true;
            detail.lines().forEach(line -> System.out.println("       " + line));
        }
    }
}
