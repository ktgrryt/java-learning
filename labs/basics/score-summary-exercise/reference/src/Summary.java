import java.util.TreeMap;

/** 集計の結果を持つ。 */
class Summary {
    private final TreeMap<String, Integer> grades = new TreeMap<>();
    private int max = -1;
    private int min = 101;
    private int invalid = 0;

    /** 有効な点数を1人ぶん加える。 */
    void add(String grade, int score) {
        grades.put(grade, grades.getOrDefault(grade, 0) + 1);
        max = Math.max(max, score);
        min = Math.min(min, score);
    }

    /** 範囲外だった人を1人加える。 */
    void addInvalid() {
        invalid++;
    }

    void print() {
        System.out.println("評価 " + grades);
        System.out.println("最高 " + (max < 0 ? "なし" : String.valueOf(max)));
        System.out.println("最低 " + (min > 100 ? "なし" : String.valueOf(min)));
        System.out.println("無効 " + invalid);
    }
}
