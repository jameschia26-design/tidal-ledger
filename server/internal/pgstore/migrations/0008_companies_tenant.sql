-- Companies are shared by a workspace (tenant), not by one user. owner_user_id
-- stays as created_by. Existing rows join the owner's workspace: their lowest
-- active admin tenant, else their lowest active tenant. An owner with no active
-- membership gets a personal workspace plus an active admin membership.
ALTER TABLE companies ADD COLUMN tenant_id text;

UPDATE companies c SET tenant_id = COALESCE(
    (SELECT m.tenant_id FROM memberships m
      WHERE m.user_id = c.owner_user_id AND m.active AND m.role = 'admin'
      ORDER BY m.tenant_id LIMIT 1),
    (SELECT m.tenant_id FROM memberships m
      WHERE m.user_id = c.owner_user_id AND m.active
      ORDER BY m.tenant_id LIMIT 1)
)
WHERE c.tenant_id IS NULL;

INSERT INTO memberships (user_id, tenant_id, role, active)
SELECT DISTINCT c.owner_user_id, 'personal-' || c.owner_user_id, 'admin', true
  FROM companies c WHERE c.tenant_id IS NULL
ON CONFLICT (user_id, tenant_id) DO NOTHING;

UPDATE companies c SET tenant_id = 'personal-' || c.owner_user_id WHERE c.tenant_id IS NULL;

ALTER TABLE companies ALTER COLUMN tenant_id SET NOT NULL;
CREATE INDEX companies_tenant_updated ON companies (tenant_id, updated_at DESC);
