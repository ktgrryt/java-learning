package cafe.invoice;

import java.util.List;

/**
 * 請求書にする注文1件。
 *
 * @param date  受付日（2026-08-13 の形）
 * @param rank  会員の種類（GOLD / SILVER）。会員でなければ null
 * @param items 明細（1件以上）
 */
public record Order(String customer, String date, String rank, List<Item> items) {
    public record Item(String name, int price, int count) { }
}
