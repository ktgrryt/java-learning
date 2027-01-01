import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int k = sc.nextInt();
        Summary summary = new Summary();

        for (int i = 0; i < k; i++) {
            String name = sc.next();
            int score = sc.nextInt();
            try {
                String grade = Score.grade(Score.check(score));
                System.out.println(name + " " + grade);
                summary.add(grade, score);
            } catch (InvalidScoreException e) {
                System.out.println(name + " " + e.getMessage());
                summary.addInvalid();
            }
        }

        summary.print();
    }
}
