// TODO ② implements Trainable を足す
class Senior extends Employee {
    Senior(String name, int salary) {
        super(name, salary);
    }

    @Override
    String role() {
        return "先輩";
    }

    // TODO ② train() を実装する
}
