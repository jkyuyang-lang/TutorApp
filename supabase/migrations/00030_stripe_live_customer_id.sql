-- Add separate stripe_live_customer_id for live mode
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS stripe_live_customer_id text UNIQUE;
