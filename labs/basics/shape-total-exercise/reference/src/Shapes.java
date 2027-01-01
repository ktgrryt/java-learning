/** 図形をまとめて調べるメソッド。引数が親の型なので、どの図形にも使える。 */
class Shapes {

    static int totalArea(Shape[] shapes) {
        int total = 0;
        for (Shape s : shapes) {
            total += s.area();
        }
        return total;
    }

    static Shape smallest(Shape[] shapes) {
        Shape min = shapes[0];
        for (Shape s : shapes) {
            if (s.area() < min.area()) {
                min = s;
            }
        }
        return min;
    }
}
