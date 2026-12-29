import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { sendEmail, resetPasswordEmail } from "@/lib/email";

// POST /api/auth/reset-password — generate recovery link and send via our own SMTP
export async function POST(req: NextRequest) {
  const { email } = await req.json();

  if (!email) {
    return NextResponse.json({ error: "Email required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  // Check if user exists
  const { data: listData } = await supabase.auth.admin.listUsers();
  const user = listData?.users?.find(
    (u) => u.email?.toLowerCase() === email.toLowerCase()
  );

  if (!user) {
    // Don't reveal whether the email exists — always show success
    return NextResponse.json({ success: true });
  }

  // In production use NEXT_PUBLIC_SITE_URL; in local dev use the request origin
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const siteUrl = configuredUrl && !configuredUrl.includes("localhost")
    ? configuredUrl
    : req.headers.get("origin") || req.nextUrl.origin;
  const { data, error } = await supabase.auth.admin.generateLink({
    type: "recovery",
    email: user.email!,
    options: {
      redirectTo: `${siteUrl}/auth/callback?next=/settings`,
    },
  });

  if (error) {
    console.error("[reset-password] generateLink error:", error);
    return NextResponse.json({ error: "Failed to send reset email" }, { status: 500 });
  }

  // Build the confirmation URL using the token hash — handled by a client-side page
  const tokenHash = data.properties?.hashed_token;
  if (!tokenHash) {
    return NextResponse.json({ error: "Failed to generate reset link" }, { status: 500 });
  }

  const resetUrl = `${siteUrl}/auth/confirm?token_hash=${tokenHash}&type=recovery&next=/reset-password`;

  // Send via our own SMTP
  const { subject: emailSubject, html } = resetPasswordEmail({ resetUrl });
  const result = await sendEmail({
    to: email,
    subject: emailSubject,
    html,
  });

  if (!result) {
    return NextResponse.json({ error: "Failed to send email" }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
