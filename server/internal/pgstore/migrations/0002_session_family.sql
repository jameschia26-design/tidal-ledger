ALTER TABLE sessions ADD COLUMN family_id text;
UPDATE sessions SET family_id = token_hash;
ALTER TABLE sessions ALTER COLUMN family_id SET NOT NULL;

-- Legacy INSERTs omit family_id; rotations explicitly supply the existing family.
CREATE FUNCTION sessions_default_family() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.family_id IS NULL THEN
    NEW.family_id := NEW.token_hash;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sessions_default_family BEFORE INSERT ON sessions
  FOR EACH ROW EXECUTE FUNCTION sessions_default_family();
CREATE INDEX sessions_family_idx ON sessions (family_id);
