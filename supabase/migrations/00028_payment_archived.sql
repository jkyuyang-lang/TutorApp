-- Add archived flag to payments for super admin archive/restore
ALTER TABLE payments ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
