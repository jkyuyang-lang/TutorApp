import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { sendEmail, tutorApplicationReceivedEmail } from "@/lib/email";

export async function POST(req: Request) {
  const { id, email, code } = await req.json();

  if (!id || !email || !code) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const supabase = createServiceClient();

  const { data: app } = await supabase
    .from("tutor_applications")
    .select("id, first_name, otp_code, otp_expires_at, email_verified")
    .eq("id", id)
    .eq("email", email)
    .single();

  if (!app) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  if (app.email_verified) {
    return NextResponse.json({ error: "Email already verified" }, { status: 400 });
  }

  if (app.otp_code !== code) {
    return NextResponse.json({ error: "Invalid verification code" }, { status: 400 });
  }

  if (new Date(app.otp_expires_at) < new Date()) {
    return NextResponse.json({ error: "Code has expired. Please request a new one." }, { status: 400 });
  }

  // Mark as verified
  await supabase
    .from("tutor_applications")
    .update({ email_verified: true, otp_code: null, otp_expires_at: null })
    .eq("id", id);

  // Send confirmation email now that email is verified
  const emailContent = tutorApplicationReceivedEmail({ firstName: app.first_name });
  await sendEmail({
    to: email,
    subject: emailContent.subject,
    html: emailContent.html,
  });

  return NextResponse.json({ success: true });
}
