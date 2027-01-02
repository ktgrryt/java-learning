package cafe.invoice;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Enumeration;
import java.util.Hashtable;
import java.util.Vector;

/** 15年前から動いている請求書。いまの動きの見本なので、このファイルは直さない。 */
public class OldInvoice {
    private static final SimpleDateFormat IN = new SimpleDateFormat("yyyy-MM-dd");
    private static final SimpleDateFormat OUT = new SimpleDateFormat("yyyy/MM/dd");
    private static final Hashtable RATES = new Hashtable();
    static {
        RATES.put("GOLD", Integer.valueOf(10));
        RATES.put("SILVER", Integer.valueOf(5));
    }

    public static String text(Order order) {
        Vector lines = new Vector();
        int total = 0;
        for (int i = 0; i < order.items().size(); i++) {
            Order.Item item = (Order.Item) order.items().get(i);
            int amount = item.price() * item.count();
            if (order.rank() != null) {
                int rate = ((Integer) RATES.get(order.rank())).intValue();
                amount = amount - amount * rate / 100;
            }
            total = total + amount;
            lines.addElement(item.name() + " x" + item.count() + " " + amount);
        }

        StringBuffer buffer = new StringBuffer();
        buffer.append(order.customer() + "様 支払期限 " + due(order.date()) + "\n");
        for (Enumeration e = lines.elements(); e.hasMoreElements();) {
            buffer.append((String) e.nextElement()).append("\n");
        }
        buffer.append("合計 " + total);
        return buffer.toString();
    }

    /** 受付日の翌月の末日。 */
    private static String due(String date) {
        try {
            Date accepted = IN.parse(date);
            Calendar calendar = Calendar.getInstance();
            calendar.setTime(accepted);
            calendar.set(Calendar.DATE, 1);
            calendar.add(Calendar.MONTH, 2);
            calendar.add(Calendar.DATE, -1);
            return OUT.format(calendar.getTime());
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
