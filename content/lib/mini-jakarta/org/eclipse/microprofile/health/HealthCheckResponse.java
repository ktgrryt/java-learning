package org.eclipse.microprofile.health;

/** 1つの確認の結果。 */
public final class HealthCheckResponse {

    public enum Status { UP, DOWN }

    private final String name;
    private final Status status;

    private HealthCheckResponse(String name, Status status) {
        this.name = name;
        this.status = status;
    }

    public static HealthCheckResponse up(String name) {
        return new HealthCheckResponse(name, Status.UP);
    }

    public static HealthCheckResponse down(String name) {
        return new HealthCheckResponse(name, Status.DOWN);
    }

    public String getName() {
        return name;
    }

    public Status getStatus() {
        return status;
    }
}
