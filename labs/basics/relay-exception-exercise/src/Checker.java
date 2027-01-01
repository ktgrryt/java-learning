class Checker {

    static int check(int n) throws TooBigException {
        if (n > 100) {
            throw new TooBigException("大きすぎます: " + n);
        }
        if (n < 0) {
            throw new NegativeException("マイナスです: " + n);
        }
        return n;
    }

    // TODO ① static int relay(int n) を書く（受け止めずに throws で流す）
}
