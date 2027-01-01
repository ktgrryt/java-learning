class Triangle extends Shape {
    private int b;
    private int h;

    Triangle(int b, int h) {
        super("三角形");
        this.b = b;
        this.h = h;
    }

    @Override
    int area() {
        return b * h / 2;
    }
}
