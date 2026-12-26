package jq.content;

import java.util.List;

/**
 * SQLを書く問題（{@code type: "sql"}）の、実行のしかた。
 *
 * @param setup 表と、はじめから入っているデータを作るSQL。学習者のSQLより先に毎回流す
 * @param cases {@link Task#cases()} と同じ並びの、ケースごとのSQL
 */
public record SqlSpec(String setup, List<CaseSql> cases) {

    /**
     * 1つのケースで、学習者のSQLの前後に流すSQL。どちらも無ければ空文字。
     *
     * @param data  このケースだけで足すデータ
     * @param after 学習者のSQLのあとに、結果を確かめるSQL
     */
    public record CaseSql(String data, String after) {
    }
}
