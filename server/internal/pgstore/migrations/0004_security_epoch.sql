CREATE TABLE auth_security_epoch (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    epoch bigint NOT NULL CHECK (epoch > 0)
);
INSERT INTO auth_security_epoch (singleton, epoch) VALUES (true, 1);
ALTER TABLE users ADD COLUMN security_epoch bigint NOT NULL DEFAULT 0;
-- NULL marks states written before upgrade or by old servers. They fail closed.
ALTER TABLE oidc_states ADD COLUMN security_epoch bigint;
