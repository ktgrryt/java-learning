class Square extends Shape {
    private int s;

    Square(int s) {
        super("正方形");
        this.s = s;
    }

    @Override
    int area() {
        return s * s;
    }
}
