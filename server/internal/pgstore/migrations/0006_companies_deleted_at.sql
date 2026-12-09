ALTER TABLE companies ADD COLUMN deleted_at timestamptz;
CREATE INDEX companies_deleted_at ON companies (deleted_at) WHERE deleted_at IS NOT NULL;
