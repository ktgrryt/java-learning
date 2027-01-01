package cafe.ai;

import java.util.LinkedHashMap;
import java.util.Map;

/** 返金の窓口。申請を受け付け、店員が承認すると返金する。 */
public class RefundDesk {
    private final Map<Long, Integer> waiting = new LinkedHashMap<>();
    private final Map<Long, Integer> paid = new LinkedHashMap<>();

    /** 返金を申請する。まだ返金はしない。同じ注文の申請や返金が済んでいれば false。 */
    public boolean request(long orderId, int amount) {
        if (waiting.containsKey(orderId) || paid.containsKey(orderId)) {
            return false;
        }
        waiting.put(orderId, amount);
        return true;
    }

    /** 店員が、画面で中身を見てから押す。 */
    public void approve(long orderId) {
        Integer amount = waiting.remove(orderId);
        if (amount != null) {
            payBack(orderId, amount);
        }
    }

    /** 実際にお金を返す。取り消せない。 */
    public void payBack(long orderId, int amount) {
        paid.merge(orderId, amount, Integer::sum);
    }

    public Map<Long, Integer> waiting() {
        return Map.copyOf(waiting);
    }

    public Map<Long, Integer> paid() {
        return Map.copyOf(paid);
    }
}
