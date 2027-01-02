package cafe.invoice;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** OldInvoice と同じ文字列を返す、新しい請求書。 */
public class NewInvoice {
    private static final Map<String, Integer> RATES = Map.of("GOLD", 10, "SILVER", 5);
    private static final DateTimeFormatter OUT = DateTimeFormatter.ofPattern("uuuu/MM/dd");

    public static String text(Order order) {
        int rate = order.rank() == null ? 0 : RATES.get(order.rank());
        List<String> lines = new ArrayList<>();
        lines.add(order.customer() + "様 支払期限 " + due(order.date()));

        int total = 0;
        for (Order.Item item : order.items()) {
            int amount = item.price() * item.count();
            amount -= amount * rate / 100;      // 割引は、明細ごとに切り捨ててから引く
            total += amount;
            lines.add(item.name() + " x" + item.count() + " " + amount);
        }
        lines.add("合計 " + total);
        return String.join("\n", lines);
    }

    /** 受付日の翌月の末日。 */
    private static String due(String date) {
        return YearMonth.from(LocalDate.parse(date)).plusMonths(1).atEndOfMonth().format(OUT);
    }
}
