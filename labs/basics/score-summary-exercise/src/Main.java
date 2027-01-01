import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int k = sc.nextInt();
        Summary summary = new Summary();

        for (int i = 0; i < k; i++) {
            String name = sc.next();
            int score = sc.nextInt();
            // TODO ② Score.check(score) を呼ぶ try-catch を書く
        }

        summary.print();
    }
}
