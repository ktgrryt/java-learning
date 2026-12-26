package org.eclipse.microprofile.health;

/** 1つの確認。 */
public interface HealthCheck {
    HealthCheckResponse call();
}
