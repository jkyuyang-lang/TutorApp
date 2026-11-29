-- Add OTP verification columns to tutor_applications
ALTER TABLE tutor_applications ADD COLUMN IF NOT EXISTS otp_code text;
ALTER TABLE tutor_applications ADD COLUMN IF NOT EXISTS otp_expires_at timestamptz;
ALTER TABLE tutor_applications ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
