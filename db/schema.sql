CREATE TABLE IF NOT EXISTS jobs (
  id           SERIAL PRIMARY KEY,
  title        TEXT NOT NULL,
  company      TEXT NOT NULL,
  category     TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('Full-time','Part-time','Contract')),
  location     TEXT NOT NULL,
  salary       TEXT NOT NULL DEFAULT 'Salary not listed',
  description  TEXT NOT NULL,
  requirements TEXT[] NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS applications (
  id         SERIAL PRIMARY KEY,
  job_id     INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  cv_url     TEXT,
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (job_id, email)
);

CREATE INDEX IF NOT EXISTS jobs_category_idx ON jobs (category);
CREATE INDEX IF NOT EXISTS jobs_created_idx ON jobs (created_at DESC);

-- Admin accounts (passwords are stored as bcrypt hashes, never in plain text)
CREATE TABLE IF NOT EXISTS admins (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- CV file details (the file itself is stored on disk, outside the public folder)
ALTER TABLE applications ADD COLUMN IF NOT EXISTS cv_name TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS cv_file TEXT;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS cv_size INTEGER;

-- Admin decision on each application
ALTER TABLE applications ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'
  CHECK (status IN ('pending','accepted','rejected'));

-- Application deadline (last day to apply). Jobs created before this column existed get 30 days.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS deadline DATE;
UPDATE jobs SET deadline = CURRENT_DATE + 30 WHERE deadline IS NULL;
ALTER TABLE jobs ALTER COLUMN deadline SET NOT NULL;
