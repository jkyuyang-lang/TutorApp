"use client";

import { useState, useRef, useCallback } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { OtpInput } from "@/components/otp-input";

const DEGREE_LEVELS = [
  "Associate's",
  "Bachelor's",
  "Master's",
  "Doctorate / PhD",
  "Professional (JD, MD, etc.)",
];

export default function ApplyPage() {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [degreeLevel, setDegreeLevel] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [resending, setResending] = useState(false);
  const [applicationId, setApplicationId] = useState<string | null>(null);

  const handleFile = useCallback((file: File) => {
    const allowed = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
    if (!allowed.includes(file.type)) {
      setError("Please upload a PDF, DOC, or DOCX file.");
      return;
    }
    setResumeFile(file);
    setError(null);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const form = e.currentTarget;
    const formData = new FormData(form);
    formData.set("degree_level", degreeLevel);

    // Validate
    if (!degreeLevel) {
      setError("Please select your level of degree.");
      setSubmitting(false);
      return;
    }

    if (!resumeFile) {
      setError("Please upload your resume.");
      setSubmitting(false);
      return;
    }
    formData.set("resume", resumeFile);

    try {
      const res = await fetch("/api/apply", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong. Please try again.");
        setSubmitting(false);
        return;
      }

      setApplicationId(data.id ?? null);
      setSubmittedEmail(formData.get("email") as string);
      setSubmitted(true);
    } catch {
      setError("Something went wrong. Please try again.");
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp() {
    setOtpError(null);
    setVerifying(true);
    try {
      const res = await fetch("/api/apply/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: applicationId, email: submittedEmail, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOtpError(data.error || "Invalid code. Please try again.");
        setVerifying(false);
        return;
      }
      setOtpVerified(true);
    } catch {
      setOtpError("Something went wrong. Please try again.");
      setVerifying(false);
    }
  }

  async function handleResendOtp() {
    setResending(true);
    setOtpError(null);
    try {
      const res = await fetch("/api/apply/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: applicationId, email: submittedEmail }),
      });
      if (!res.ok) {
        const data = await res.json();
        setOtpError(data.error || "Failed to resend code.");
      }
    } catch {
      setOtpError("Failed to resend code.");
    }
    setResending(false);
  }

  if (submitted && !otpVerified) {
    return (
      <Card>
        <CardHeader className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-muted mb-2">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground">
              <rect width="20" height="16" x="2" y="4" rx="2" />
              <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
            </svg>
          </div>
          <CardTitle>Verify your email</CardTitle>
          <CardDescription>
            We&apos;ve sent a 6-digit code to your email. Enter it below to complete your application.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {otpError && (
            <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">{otpError}</p>
          )}
          <div className="flex items-center justify-center gap-3">
            <Label required className="whitespace-nowrap">Verification code</Label>
            <OtpInput length={6} value={otpCode} onChange={setOtpCode} />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button
            className="w-full"
            disabled={verifying || otpCode.length !== 6}
            onClick={handleVerifyOtp}
          >
            {verifying ? "Verifying..." : "Verify & Submit"}
          </Button>
          <button
            type="button"
            onClick={handleResendOtp}
            disabled={resending}
            className="text-sm text-muted-foreground hover:underline"
          >
            {resending ? "Resending..." : "Didn\u2019t receive a code? Resend"}
          </button>
        </CardFooter>
      </Card>
    );
  }

  if (otpVerified) {
    return (
      <Card>
        <CardContent className="py-16 text-center space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600"><path d="m5 12 5 5L20 7" /></svg>
          </div>
          <h1 className="text-2xl font-bold">Application submitted!</h1>
          <p className="text-muted-foreground">
            Your email has been verified. Thank you for your interest in joining our tutoring team. Someone from our team will be in touch soon.
          </p>
          <Button render={<Link href="/" />}>Back to Home</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle>Apply to Become a Tutor</CardTitle>
        <CardDescription>
          Join our team of expert tutors. Fill out the form below and we&apos;ll review your application.
        </CardDescription>
      </CardHeader>
      <form ref={formRef} onSubmit={handleSubmit}>
        <CardContent className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="first_name" required>First Name</Label>
              <Input id="first_name" name="first_name" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="last_name" required>Last Name</Label>
              <Input id="last_name" name="last_name" required />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email" required>Email</Label>
            <Input id="email" name="email" type="email" required />
            <p className="text-xs text-muted-foreground">A verification code will be sent to this email to complete your application.</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone" required>Phone Number</Label>
            <Input id="phone" name="phone" type="tel" required />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="college" required>College / University</Label>
            <Input id="college" name="college" required />
          </div>

          <div className="space-y-1.5">
            <Label required>Level of Degree</Label>
            <Select value={degreeLevel} onValueChange={(v) => setDegreeLevel(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="Select degree level" />
              </SelectTrigger>
              <SelectContent>
                {DEGREE_LEVELS.map((level) => (
                  <SelectItem key={level} value={level}>{level}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label required>Resume</Label>
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onClick={() => fileInputRef.current?.click()}
              className={`relative flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 cursor-pointer transition-all ${
                dragging
                  ? "border-gold-400 bg-gold-400/10 scale-[1.01]"
                  : resumeFile
                    ? "border-green-400 bg-green-50"
                    : "border-muted-foreground/30 hover:border-gold-400 hover:bg-gold-400/5"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
              />
              {resumeFile ? (
                <>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100 mb-3">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600">
                      <path d="m5 12 5 5L20 7" />
                    </svg>
                  </div>
                  <p className="text-sm font-semibold">{resumeFile.name}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {(resumeFile.size / 1024).toFixed(0)} KB ·{" "}
                    <button type="button" onClick={(e) => { e.stopPropagation(); setResumeFile(null); }} className="text-destructive hover:underline font-medium">
                      Remove
                    </button>
                  </p>
                </>
              ) : (
                <>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted mb-3">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" x2="12" y1="3" y2="15" />
                    </svg>
                  </div>
                  <p className="text-sm">
                    <span className="font-semibold text-primary underline underline-offset-4">Click to browse</span>
                    <span className="text-muted-foreground"> or drag and drop</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-1.5">PDF, DOC, or DOCX (max 10 MB)</p>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="linkedin_url">LinkedIn Profile URL</Label>
            <Input id="linkedin_url" name="linkedin_url" type="url" placeholder="https://linkedin.com/in/..." />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="why_good_fit">Why would you be a good fit? (optional)</Label>
            <Textarea id="why_good_fit" name="why_good_fit" rows={4} placeholder="Tell us about your teaching experience, areas of expertise, and what makes you a great tutor..." />
          </div>

          {error && (
            <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">{error}</p>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "Submitting..." : "Submit application"}
          </Button>
          <Link href="/" className="text-sm text-muted-foreground hover:underline">
            Back to home
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}
