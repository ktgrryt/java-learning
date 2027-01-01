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

    static int relay(int n) throws TooBigException {
        return check(n) * 2;
    }
}
