-- Change history: one row per changed section or journal entry, written in the
-- same transaction as the company document. Rows live and die with the company.
CREATE TABLE company_changes (
    id bigserial PRIMARY KEY,
    company_id text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    user_id text NOT NULL,
    at timestamptz NOT NULL DEFAULT now(),
    action text NOT NULL,
    section text NOT NULL,
    entry_key text NOT NULL DEFAULT '',
    before jsonb,
    after jsonb,
    truncated boolean NOT NULL DEFAULT false
);
CREATE INDEX company_changes_company_at ON company_changes (company_id, id DESC);
