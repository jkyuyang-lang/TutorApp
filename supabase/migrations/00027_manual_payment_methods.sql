-- Add payment_info to tutors for Zelle/Venmo/PayPal details
-- Example: {"zelle": "email@example.com", "venmo": "@handle", "paypal": "email@example.com"}
ALTER TABLE tutors ADD COLUMN IF NOT EXISTS payment_info jsonb DEFAULT '{}';

-- Add payment_method to payments to track how payment was made
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method text DEFAULT 'card';
