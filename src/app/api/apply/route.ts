import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { sendEmail, tutorApplicationReceivedEmail } from "@/lib/email";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();

    const firstName = formData.get("first_name") as string;
    const lastName = formData.get("last_name") as string;
    const email = formData.get("email") as string;
    const phone = formData.get("phone") as string;
    const college = formData.get("college") as string;
    const degreeLevel = formData.get("degree_level") as string;
    const linkedinUrl = formData.get("linkedin_url") as string | null;
    const whyGoodFit = formData.get("why_good_fit") as string | null;
    const resume = formData.get("resume") as File | null;

    // Validate required fields
    if (!firstName || !lastName || !email || !phone || !college || !degreeLevel || !resume) {
      return NextResponse.json({ error: "All required fields must be filled" }, { status: 400 });
    }

    const supabase = createServiceClient();

    // Upload resume
    const ext = resume.name.split(".").pop() || "pdf";
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from("resumes")
      .upload(filename, resume, {
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json({ error: "Failed to upload resume" }, { status: 500 });
    }

    const { data: urlData } = supabase.storage
      .from("resumes")
      .getPublicUrl(filename);

    // Generate OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 min

    // Insert application with OTP (unverified)
    const { data: application, error: insertError } = await supabase
      .from("tutor_applications")
      .insert({
        first_name: firstName,
        last_name: lastName,
        email,
        phone,
        college,
        degree_level: degreeLevel,
        resume_url: urlData.publicUrl,
        linkedin_url: linkedinUrl || null,
        why_good_fit: whyGoodFit || null,
        otp_code: otp,
        otp_expires_at: otpExpiresAt,
        email_verified: false,
      })
      .select("id")
      .single();

    if (insertError || !application) {
      return NextResponse.json({ error: "Failed to submit application" }, { status: 500 });
    }

    // Send OTP verification email
    await sendEmail({
      to: email,
      subject: "Verify your email — TutorApp Application",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #111; margin: 0 0 8px;">Verify your email</h2>
          <p style="color: #555; font-size: 15px; line-height: 1.5;">
            Hi ${firstName}, enter this code to complete your tutor application:
          </p>
          <div style="background: #f7f7f7; border-radius: 8px; padding: 20px; margin: 20px 0; text-align: center;">
            <span style="font-size: 32px; font-weight: bold; letter-spacing: 0.3em; color: #111; font-family: monospace;">${otp}</span>
          </div>
          <p style="color: #888; font-size: 13px;">This code expires in 10 minutes.</p>
        </div>
      `,
    });

    return NextResponse.json({ success: true, id: application.id });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
