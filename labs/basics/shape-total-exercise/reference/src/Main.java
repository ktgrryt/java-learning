import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int k = sc.nextInt();
        Shape[] shapes = new Shape[k];

        for (int i = 0; i < k; i++) {
            String type = sc.next();
            if (type.equals("S")) {
                int side = sc.nextInt();
                shapes[i] = new Square(side);
            } else {
                int a = sc.nextInt();
                int b = sc.nextInt();
                if (type.equals("R")) {
                    shapes[i] = new Rect(a, b);
                } else {
                    shapes[i] = new Triangle(a, b);
                }
            }
        }

        int total = Shapes.totalArea(shapes);
        int triangles = 0;
        for (Shape s : shapes) {
            if (s instanceof Triangle) {
                triangles++;
            }
        }

        System.out.println("合計 " + total);
        System.out.println("平均 " + (total / k));
        System.out.println("最小 " + Shapes.smallest(shapes).getName());
        System.out.println("三角形の数 " + triangles);
    }
}
