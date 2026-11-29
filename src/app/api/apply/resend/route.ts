import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";

export async function POST(req: Request) {
  const { id, email } = await req.json();

  if (!id || !email) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const supabase = createServiceClient();

  const { data: app } = await supabase
    .from("tutor_applications")
    .select("id, first_name, email_verified")
    .eq("id", id)
    .eq("email", email)
    .single();

  if (!app) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  if (app.email_verified) {
    return NextResponse.json({ error: "Email already verified" }, { status: 400 });
  }

  // Generate new OTP
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await supabase
    .from("tutor_applications")
    .update({ otp_code: otp, otp_expires_at: otpExpiresAt })
    .eq("id", id);

  await sendEmail({
    to: email,
    subject: "Your new verification code — TutorApp Application",
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #111; margin: 0 0 8px;">New verification code</h2>
        <p style="color: #555; font-size: 15px; line-height: 1.5;">
          Hi ${app.first_name}, here is your new code:
        </p>
        <div style="background: #f7f7f7; border-radius: 8px; padding: 20px; margin: 20px 0; text-align: center;">
          <span style="font-size: 32px; font-weight: bold; letter-spacing: 0.3em; color: #111; font-family: monospace;">${otp}</span>
        </div>
        <p style="color: #888; font-size: 13px;">This code expires in 10 minutes.</p>
      </div>
    `,
  });

  return NextResponse.json({ success: true });
}
