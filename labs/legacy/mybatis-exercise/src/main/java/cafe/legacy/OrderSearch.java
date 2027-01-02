package cafe.legacy;

import java.util.List;

/**
 * 検索画面で入力された条件。入力が無い欄は null か空文字になる。
 *
 * @param customer 顧客名の一部
 * @param minTotal この金額以上
 * @param statuses 選ばれた状態（1つも選ばなければ空のリスト）
 * @param sort     並べ方。"total" なら金額の高い順、ほかは番号順
 */
public record OrderSearch(String customer, Integer minTotal, List<String> statuses, String sort) { }
