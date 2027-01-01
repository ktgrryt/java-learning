class Rect extends Shape {
    private int w;
    private int h;

    Rect(int w, int h) {
        super("四角形");
        this.w = w;
        this.h = h;
    }

    @Override
    int area() {
        return w * h;
    }
}
