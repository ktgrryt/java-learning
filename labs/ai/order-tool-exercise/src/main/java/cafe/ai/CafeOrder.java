package cafe.ai;

/** 1件の注文。 */
public record CafeOrder(long id, String customer, String item, String status) { }
