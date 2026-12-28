-- TODO: 全列に NOT NULL、主キー・外部キー、email に UNIQUE、
--       status IN ('NEW', 'PAID', 'CANCELLED')、total >= 0 の CHECK を付ける
CREATE TABLE customers (
    id BIGINT,
    name VARCHAR(100),
    email VARCHAR(255)
);

CREATE TABLE orders (
    id BIGINT,
    customer_id BIGINT,
    status VARCHAR(20),
    total DECIMAL(12, 2),
    created_at TIMESTAMP WITH TIME ZONE
);
