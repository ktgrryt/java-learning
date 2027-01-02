package cafe.legacy;

/** 画面に出す注文1件。 */
public record Order(Long id, String customer, String status, Integer total) { }
