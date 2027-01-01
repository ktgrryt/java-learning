/** 点数のきまり。 */
class Score {

    static int check(int score) throws InvalidScoreException {
        if (score < 0 || score > 100) {
            throw new InvalidScoreException("範囲外: " + score);
        }
        return score;
    }

    static String grade(int score) {
        return switch (score / 10) {
            case 10, 9 -> "A";
            case 8, 7 -> "B";
            case 6 -> "C";
            default -> "D";
        };
    }
}
