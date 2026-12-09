ALTER TABLE exam_plans
    ADD COLUMN IF NOT EXISTS scheduled_end_at TIMESTAMPTZ;
