// TODO ① implements に Trainable を足す
class Manager extends Employee implements Bonusable {
    Manager(String name, int salary) {
        super(name, salary);
    }

    @Override
    String role() {
        return "管理職";
    }

    @Override
    public int bonus() {
        return salary / 10;
    }

    // TODO ① train() を実装する
}
