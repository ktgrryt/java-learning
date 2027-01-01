package cafe.ai;

/** 1件の注文。price は支払った金額（円）。 */
public record CafeOrder(long id, String customer, String item, int price) { }
