import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int k = sc.nextInt();

        for (int i = 0; i < k; i++) {
            int n = sc.nextInt();
            try {
                System.out.println("OK " + Checker.relay(n));
            } catch (TooBigException e) {
                System.out.println("検査 " + e.getMessage());
            } catch (NegativeException e) {
                System.out.println("非検査 " + e.getMessage());
            }
        }
    }
}
