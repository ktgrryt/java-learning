import java.util.Scanner;

public class Main {
    static String format(User user) {
        if (user == null) {
            return "ゲスト";
        }
        return user.name;
    }

    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        String input = sc.next();
        User u = input.equals("-") ? null : new User(input);
        System.out.println(format(u));
    }
}
