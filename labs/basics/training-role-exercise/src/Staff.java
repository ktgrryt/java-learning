class Staff extends Employee {
    Staff(String name, int salary) {
        super(name, salary);
    }

    @Override
    String role() {
        return "一般";
    }
}
