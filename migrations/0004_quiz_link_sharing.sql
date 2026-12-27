ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS is_link_shared boolean NOT NULL DEFAULT false;
