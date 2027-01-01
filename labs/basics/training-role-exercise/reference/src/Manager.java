class Manager extends Employee implements Bonusable, Trainable {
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

    @Override
    public String train() {
        return name + "は研修を企画";
    }
}
