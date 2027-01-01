"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { loadStripe } from "@stripe/stripe-js";
import { Elements, PaymentElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { GradeLevelSelect } from "@/components/grade-level-select";
import { Badge } from "@/components/ui/badge";

const stripePromise = fetch("/api/stripe/mode")
  .then((r) => r.json())
  .then((d) => loadStripe(d.publishableKey))
  .catch(() => loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!));

type Step = "subject" | "slot" | "learner" | "review";

interface Learner {
  id: string;
  full_name: string;
  is_self: boolean;
}

interface TutorSubject {
  id: string;
  subject_id: string;
  levels: string[];
  format: string;
  durations: number[];
  prices: Record<string, number>;
  subjects: { name: string; category: string };
}

interface AvailableTutor {
  tutor_id: string;
  tutor_subject_id: string;
  tutor_name: string;
  tutor_slug: string;
  avatar_url: string | null;
  bio: string | null;
  education: string | null;
  credentials: string | null;
  years_experience: number | null;
  all_subjects: string[];
  levels: string[];
  durations: number[];
  prices: Record<string, number>;
  format: string;
}

interface AvailableSubject {
  subject_id: string;
  name: string;
  category: string;
  tutors: AvailableTutor[];
}

interface SlotOption {
  starts_at: string;
  ends_at: string;
  format: string;
}

function TutorCard({
  tutor,
  subjectName,
  selected,
  onBook,
}: {
  tutor: AvailableTutor;
  subjectName: string;
  selected: boolean;
  onBook: () => void;
}) {
  const initials = tutor.tutor_name
    .split(" ")
    .map((n) => n[0])
    .join("");
  const hourlyPrice = tutor.prices["60"] ?? null;
  const otherSubjects = tutor.all_subjects.filter((s) => s !== subjectName);

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row gap-6">
          {/* Avatar + name + price */}
          <div className="flex flex-col items-center sm:items-start gap-3 sm:w-48 shrink-0">
            {tutor.avatar_url ? (
              <img src={tutor.avatar_url} alt={tutor.tutor_name} className="h-20 w-20 rounded-full object-cover" />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-2xl font-bold text-primary">
                {initials}
              </div>
            )}
            <div className="text-center sm:text-left">
              <h3 className="text-lg font-bold">{tutor.tutor_name}</h3>
              {tutor.years_experience != null && (
                <p className="text-xs text-muted-foreground">
                  {tutor.years_experience}+ years experience
                </p>
              )}
              {hourlyPrice != null && (
                <p className="text-3xl font-bold mt-1">
                  ${hourlyPrice}<span className="text-base font-normal text-muted-foreground">/hr</span>
                </p>
              )}
            </div>
          </div>

          {/* Details */}
          <div className="flex-1 min-w-0">
            {tutor.bio && (
              <div className="flex gap-6 py-3 border-b">
                <span className="w-28 shrink-0 text-sm font-medium text-muted-foreground pt-0.5">Bio</span>
                <p className="text-sm leading-relaxed">{tutor.bio}</p>
              </div>
            )}

            {tutor.education && (
              <div className="flex gap-6 py-3 border-b">
                <span className="w-28 shrink-0 text-sm font-medium text-muted-foreground">Education</span>
                <p className="text-sm">{tutor.education}</p>
              </div>
            )}

            {tutor.credentials && (
              <div className="flex gap-6 py-3 border-b">
                <span className="w-28 shrink-0 text-sm font-medium text-muted-foreground pt-0.5">Credentials</span>
                <p className="text-sm">{tutor.credentials}</p>
              </div>
            )}

            {tutor.levels.length > 0 && (
              <div className="flex gap-6 py-3 border-b">
                <span className="w-28 shrink-0 text-sm font-medium text-muted-foreground">Levels</span>
                <p className="text-sm">{tutor.levels.join(", ")}</p>
              </div>
            )}

            {otherSubjects.length > 0 && (
              <div className="flex gap-6 py-3 border-b">
                <span className="w-28 shrink-0 text-sm font-medium text-muted-foreground">Also teaches</span>
                <p className="text-sm">{otherSubjects.join(", ")}</p>
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-wrap gap-3 pt-4">
              <Button size="sm" onClick={onBook}>
                Book a lesson
              </Button>
              <Button
                variant="outline"
                size="sm"
                render={<Link href={`/tutor/${tutor.tutor_slug}?subject=${subjectName}`} />}
              >
                View profile
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function BookingPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [step, setStep] = useState<Step>("subject");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Data
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string>("");
  const [profileId, setProfileId] = useState<string | null>(null);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [availableSubjects, setAvailableSubjects] = useState<AvailableSubject[]>([]);
  const [bookingMode, setBookingMode] = useState<"single" | "multi">("multi");
  const [tutorSubjects, setTutorSubjects] = useState<TutorSubject[]>([]);
  const [tutorId, setTutorId] = useState<string>("");
  const [tutorName, setTutorName] = useState<string | null>(null);
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  // Selections
  const [selectedLearner, setSelectedLearner] = useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(""); // subjects table ID
  const [selectedSubject, setSelectedSubject] = useState<string>(""); // tutor_subjects ID
  const [selectedDuration, setSelectedDuration] = useState<number>(0);
  const [selectedSlot, setSelectedSlot] = useState<SlotOption | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [calendarMonthOffset, setCalendarMonthOffset] = useState(0);
  const [focusNotes, setFocusNotes] = useState("");

  // Add learner inline
  const [showAddLearner, setShowAddLearner] = useState(false);
  const [newLearnerName, setNewLearnerName] = useState("");
  const [newLearnerGrade, setNewLearnerGrade] = useState("");
  const [addingLearner, setAddingLearner] = useState(false);

  // Hold state
  const [holdLessonId, setHoldLessonId] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<Date | null>(null);
  const [countdown, setCountdown] = useState<number>(0);

  // Payment state
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [paymentAmountCents, setPaymentAmountCents] = useState(0);
  const [isFreeLesson, setIsFreeLesson] = useState(false);
  const [savePaymentMethod, setSavePaymentMethod] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"card" | "zelle" | "venmo" | "paypal">("card");
  const [platformPaymentInfo, setPlatformPaymentInfo] = useState<Record<string, string>>({});
  const [savedCards, setSavedCards] = useState<{ id: string; brand: string; last4: string; exp_month: number; exp_year: number }[]>([]);
  const [selectedSavedCard, setSelectedSavedCard] = useState<string | null>(null);
  const [savedCardProcessing, setSavedCardProcessing] = useState(false);

  // Track whether we need to restore slots after tutorId loads
  const [pendingRestore, setPendingRestore] = useState<{ duration: number } | null>(null);
  // Track auth-dependent step to apply after login confirmed
  const [pendingStep, setPendingStep] = useState<Step | null>(null);
  const [isTutorBlocked, setIsTutorBlocked] = useState(false);
  // Track whether booking state was restored from sessionStorage
  const restoredFromSession = useRef(false);
  const restoredTutorIdRef = useRef("");

  // Restore booking state from sessionStorage (survives auth redirects)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("bookingState");
      if (!saved) return;
      const state = JSON.parse(saved);
      restoredFromSession.current = true;
      if (state.tutorId) {
        setTutorId(state.tutorId);
        restoredTutorIdRef.current = state.tutorId;
      }
      if (state.selectedSubject) setSelectedSubject(state.selectedSubject);
      if (state.selectedDuration) setSelectedDuration(state.selectedDuration);
      if (state.selectedSlot) setSelectedSlot(state.selectedSlot);
      if (state.selectedDate) setSelectedDate(state.selectedDate);
      if (state.focusNotes) setFocusNotes(state.focusNotes);
      if (state.selectedLearner) setSelectedLearner(state.selectedLearner);
      // Only restore steps that don't require auth immediately;
      // auth-dependent steps (learner, review) are deferred to loadInitialData
      if (state.step === "subject" || state.step === "slot") {
        setStep(state.step);
      } else if (state.step === "learner" || state.step === "review") {
        setPendingStep(state.step);
      }
      if (state.selectedDuration) setPendingRestore({ duration: state.selectedDuration });
      sessionStorage.removeItem("bookingState");
    } catch {}
  }, []);

  // Reload slots once tutorId is available after restore
  const restoredSlotRef = useRef<typeof selectedSlot>(null);
  useEffect(() => {
    if (tutorId && pendingRestore) {
      // Save the restored slot before loadSlotsForTutor clears it
      restoredSlotRef.current = selectedSlot;
      loadSlotsForTutor(tutorId, pendingRestore.duration).then(() => {
        if (restoredSlotRef.current) {
          setSelectedSlot(restoredSlotRef.current);
          restoredSlotRef.current = null;
        }
      });
      setPendingRestore(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorId, pendingRestore]);

  // Save booking state before auth redirect
  function saveBookingState() {
    try {
      sessionStorage.setItem(
        "bookingState",
        JSON.stringify({
          selectedSubject,
          selectedDuration,
          selectedSlot,
          selectedDate,
          focusNotes,
          selectedLearner,
          tutorId,
          step: "learner",
        })
      );
    } catch {}
  }

  const loadInitialData = useCallback(async () => {
    const supabase = createClient();

    const paramTutorId = searchParams.get("tutor_id");
    const paramSubjectId = searchParams.get("subject_id");

    // Load all subjects with tutor names via API (bypasses profiles RLS)
    const bookingRes = await fetch("/api/booking-subjects");
    const bookingData = await bookingRes.json();
    const availSubjects: AvailableSubject[] = bookingData.subjects ?? [];
    setAvailableSubjects(availSubjects);
    const mode = (bookingData.bookingMode as "single" | "multi") || "multi";
    setBookingMode(mode);

    // Load tutor_subjects for downstream use (tutor-specific data for steps 2-4)
    const { data: allTS } = await supabase
      .from("tutor_subjects")
      .select("id, tutor_id, subject_id, levels, format, durations, prices, subjects(id, name, category)")
      .eq("active", true);

    // If a specific tutor_id is provided, scope to that tutor
    if (paramTutorId) {
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paramTutorId);
      const { data: tutorData } = await supabase.from("tutors").select("id").eq(isUUID ? "id" : "slug", paramTutorId).single();
      if (tutorData) {
        setTutorId(tutorData.id);
        fetch(`/api/tutor-info?id=${encodeURIComponent(paramTutorId)}`)
          .then((r) => r.json())
          .then((d) => { if (d.name) setTutorName(d.name); })
          .catch(() => {});

        // Filter tutorSubjects to this tutor
        const tsList = ((allTS ?? []) as unknown as (TutorSubject & { tutor_id: string })[]).filter((ts) => ts.tutor_id === tutorData.id);
        setTutorSubjects(tsList);

        if (!restoredFromSession.current) {
          const match = paramSubjectId
            ? tsList.find((ts) => ts.subject_id === paramSubjectId)
            : null;
          const resolved = match ?? (tsList.length === 1 ? tsList[0] : null);
          if (resolved) {
            setSelectedSubject(resolved.id);
            // Subject known — advance directly to step 2 (slot picking)
            const dur = resolved.durations.includes(60) ? 60 : (resolved.durations[0] ?? 60);
            setSelectedDuration(dur);
            loadSlotsForTutor(tutorData.id, dur);
            setStep("slot");
          }
        }
      }
    } else if (restoredFromSession.current && restoredTutorIdRef.current) {
      // Session restored with a tutor — load their subjects so downstream steps work
      const rTutorId = restoredTutorIdRef.current;
      const tsList = ((allTS ?? []) as unknown as (TutorSubject & { tutor_id: string })[]).filter((ts) => ts.tutor_id === rTutorId);
      setTutorSubjects(tsList);
      // Also fetch tutor name
      fetch(`/api/tutor-info?id=${encodeURIComponent(rTutorId)}`)
        .then((r) => r.json())
        .then((d) => { if (d.name) setTutorName(d.name); })
        .catch(() => {});
    } else if (!restoredFromSession.current && paramSubjectId) {
      // In single-tutor mode, auto-select the tutor and skip to slot picking
      if (mode === "single") {
        const subjectEntry = availSubjects.find((s) => s.subject_id === paramSubjectId);
        if (subjectEntry && subjectEntry.tutors.length > 0) {
          const t = subjectEntry.tutors[0];
          // Inline tutor selection (same as selectTutorForBooking)
          setTutorId(t.tutor_id);
          setTutorName(t.tutor_name);
          setSelectedSubject("");
          const { data: tsData } = await supabase
            .from("tutor_subjects")
            .select("*, subjects(name, category)")
            .eq("tutor_id", t.tutor_id)
            .eq("active", true);
          if (tsData) {
            setTutorSubjects(tsData as TutorSubject[]);
            const match = tsData.find((ts: { subject_id: string }) => ts.subject_id === paramSubjectId);
            const resolved = match ?? (tsData.length === 1 ? tsData[0] : null);
            if (resolved) {
              setSelectedSubject(resolved.id);
              const dur = resolved.durations.includes(60) ? 60 : (resolved.durations[0] ?? 60);
              setSelectedDuration(dur);
              loadSlotsForTutor(t.tutor_id, dur);
              setStep("slot");
            }
          }
        } else {
          setSelectedSubjectId(paramSubjectId);
        }
      } else {
        setSelectedSubjectId(paramSubjectId);
      }
    }

    // Load platform payment methods (Zelle/Venmo/PayPal)
    supabase
      .from("app_settings")
      .select("value")
      .eq("key", "payment_methods")
      .single()
      .then(({ data: pmData }) => {
        if (pmData?.value && typeof pmData.value === "object") {
          const info: Record<string, string> = {};
          const v = pmData.value as Record<string, string>;
          if (v.zelle) info.zelle = v.zelle;
          if (v.venmo) info.venmo = v.venmo;
          if (v.paypal) info.paypal = v.paypal;
          setPlatformPaymentInfo(info);
        }
      });

    setLoading(false);

    // Load user-specific data if logged in and email verified
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user && user.email_confirmed_at) {
      // Check if user is a tutor — block booking
      const { data: roleData } = await supabase
        .from("profiles")
        .select("role")
        .eq("user_id", user.id)
        .single();
      if (roleData?.role === "tutor") {
        setIsTutorBlocked(true);
        return;
      }
      setUserEmail(user.email || "");
      // Use server-side API to find or create profile (bypasses RLS issues)
      const profileRes = await fetch("/api/auth/ensure-profile", { method: "POST" });
      if (!profileRes.ok) {
        console.error("Failed to ensure profile");
        return;
      }
      const { profile_id, learners: learnersData } = await profileRes.json();

      setProfileId(profile_id);
      setIsAuthenticated(true);
      setLearners(learnersData ?? []);
      if (learnersData?.length > 0) {
        setSelectedLearner((prev) => {
          // Keep restored selection if it matches a loaded learner
          if (prev && learnersData.some((l: Learner) => l.id === prev)) return prev;
          return learnersData[0].id;
        });
      }

      // Apply deferred step now that auth is confirmed
      setPendingStep((prev) => {
        if (prev) setStep(prev);
        return null;
      });
    }
  }, [searchParams, router]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Fetch slots via API (works for both authenticated and anonymous users)
  async function loadSlotsForTutor(forTutorId: string, durationMinutes: number) {
    setSlotsLoading(true);
    setSlots([]);
    setSelectedSlot(null);

    try {
      const res = await fetch(`/api/slots?tutor_id=${forTutorId}&duration=${durationMinutes}`, { cache: "no-store" });
      const data = await res.json();
      setSlots(data.slots ?? []);
    } catch {
      setSlots([]);
    }
    setSlotsLoading(false);
  }

  // Countdown timer for hold
  useEffect(() => {
    if (!holdExpiresAt) return;
    const interval = setInterval(() => {
      const remaining = Math.max(
        0,
        Math.floor((holdExpiresAt.getTime() - Date.now()) / 1000)
      );
      setCountdown(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        // Cancel the expired hold in the database
        if (holdLessonId) {
          fetch(`/api/lessons/${holdLessonId}/cancel`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason: "Hold expired" }),
          }).catch(() => {});
        }
        setError("Your hold has expired. Please start over.");
        setHoldLessonId(null);
        setHoldExpiresAt(null);
        setClientSecret(null);
        setStep("subject");
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [holdExpiresAt]);

  async function handleAddLearner() {
    if (!newLearnerName.trim()) return;
    setAddingLearner(true);
    setError(null);
    if (!profileId) { setAddingLearner(false); return; }

    const supabase = createClient();
    const { data: newLearner, error: insertErr } = await supabase
      .from("learners")
      .insert({
        account_holder_id: profileId,
        full_name: newLearnerName.trim(),
        grade_level: newLearnerGrade.trim() || null,
        is_self: false,
      })
      .select("id, full_name, is_self")
      .single();

    if (insertErr) {
      setError(insertErr.message);
      setAddingLearner(false);
      return;
    }

    if (newLearner) {
      setLearners((prev) => [...prev, newLearner]);
      setSelectedLearner(newLearner.id);
      setNewLearnerName("");
      setNewLearnerGrade("");
      setShowAddLearner(false);
    }
    setAddingLearner(false);
  }

  async function handleHoldAndReview() {
    if (!selectedSlot) return;
    setSubmitting(true);
    setError(null);

    // Re-validate that the selected slot is still available
    try {
      const checkRes = await fetch(
        `/api/slots?tutor_id=${tutorId}&duration=${selectedDuration}`,
        { cache: "no-store" }
      );
      const checkData = await checkRes.json();
      const freshSlots: { starts_at: string; ends_at: string }[] = checkData.slots ?? [];
      const stillAvailable = freshSlots.some(
        (s) => s.starts_at === selectedSlot.starts_at && s.ends_at === selectedSlot.ends_at
      );
      if (!stillAvailable) {
        setError("This time slot is no longer available. Please choose another.");
        setSlots(freshSlots as typeof slots);
        setSelectedSlot(null);
        setStep("slot");
        setSubmitting(false);
        return;
      }
    } catch {
      // If re-validation fails, let the hold API handle it
    }

    // If tutorSubjects lost sync (e.g. HMR, auth redirect), reload from DB
    let holdTutorId = tutorId;
    let subjectId = selectedTutorSubject?.subject_id;
    let tutorSubjectId = selectedTutorSubject?.id;
    if ((!subjectId || !holdTutorId) && selectedSubject) {
      const supabase = createClient();
      const { data } = await supabase
        .from("tutor_subjects")
        .select("id, subject_id, tutor_id")
        .eq("id", selectedSubject)
        .single();
      if (data) {
        subjectId = data.subject_id;
        tutorSubjectId = data.id;
        if (!holdTutorId) holdTutorId = data.tutor_id;
      }
    }

    const res = await fetch("/api/book/hold", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tutor_id: holdTutorId,
        learner_id: selectedLearner,
        subject_id: subjectId,
        tutor_subject_id: tutorSubjectId,
        starts_at: selectedSlot.starts_at,
        ends_at: selectedSlot.ends_at,
        format: selectedSlot.format,
        focus_notes: focusNotes || null,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to hold slot");
      // If slot is unavailable, refresh slots and go back to slot selection
      if (res.status === 409 || data.error?.toLowerCase().includes("no longer available")) {
        try {
          const refreshRes = await fetch(
            `/api/slots?tutor_id=${tutorId}&duration=${selectedDuration}`,
            { cache: "no-store" }
          );
          const refreshData = await refreshRes.json();
          setSlots(refreshData.slots ?? []);
        } catch {}
        setSelectedSlot(null);
        setStep("slot");
      }
      setSubmitting(false);
      return;
    }

    setHoldLessonId(data.lesson_id);
    setHoldExpiresAt(new Date(data.hold_expires_at));
    setClientSecret(null);
    setIsFreeLesson(false);
    setStep("review");
    setSubmitting(false);
  }

  // Fetch saved payment methods and initialize payment when entering review step
  useEffect(() => {
    if (step === "review" && holdLessonId) {
      // Fetch saved cards
      fetch("/api/book/payment-methods")
        .then((r) => r.json())
        .then((data) => {
          if (data.payment_methods?.length) {
            setSavedCards(data.payment_methods);
            setSelectedSavedCard(data.payment_methods[0].id);
          }
        })
        .catch(() => {});

      // Initialize Stripe payment intent (card only)
      if (!clientSecret && !isFreeLesson && paymentMethod === "card") {
        initPayment();
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, holdLessonId, paymentMethod]);

  // Create payment intent when entering review step
  async function initPayment() {
    if (!holdLessonId) return;
    setError(null);

    try {
      const res = await fetch("/api/book/create-payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lesson_id: holdLessonId }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to initialize payment");
        return;
      }

      if (data.free) {
        setIsFreeLesson(true);
      } else {
        setClientSecret(data.clientSecret);
        setPaymentAmountCents(data.amount || 0);
      }
    } catch {
      setError("Failed to connect to payment service. Please try again.");
    }
  }

  // Pay with a saved card
  async function handleSavedCardPayment() {
    if (!holdLessonId || !selectedSavedCard) return;
    setSavedCardProcessing(true);
    setError(null);

    try {
      // Create payment intent with saved card — server confirms it immediately
      const res = await fetch("/api/book/create-payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lesson_id: holdLessonId, payment_method_id: selectedSavedCard }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Payment failed. Please try another card.");
        setSavedCardProcessing(false);
        return;
      }

      if (data.confirmed) {
        // Payment succeeded — confirm the booking
        const confirmRes = await fetch("/api/book/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lesson_id: holdLessonId, payment_intent_id: data.payment_intent_id }),
        });

        const confirmData = await confirmRes.json();
        if (!confirmRes.ok) {
          setError(confirmData.error || "Payment succeeded but booking confirmation failed.");
          setSavedCardProcessing(false);
          return;
        }

        router.push(`/book/confirmation/${holdLessonId}`);
      } else {
        // Fallback: requires additional confirmation (e.g., 3DS)
        setClientSecret(data.clientSecret);
        setPaymentAmountCents(data.amount || 0);
        setSelectedSavedCard(null);
        setSavedCardProcessing(false);
      }
    } catch {
      setError("Failed to process payment. Please try again.");
      setSavedCardProcessing(false);
    }
  }

  async function handleManualPaymentConfirm() {
    if (!holdLessonId) return;
    setSubmitting(true);
    setError(null);

    const confirmRes = await fetch("/api/book/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lesson_id: holdLessonId, payment_method: paymentMethod }),
    });

    const confirmData = await confirmRes.json();
    if (!confirmRes.ok) {
      setError(confirmData.error || "Failed to confirm booking");
      setSubmitting(false);
      return;
    }

    router.push(`/book/confirmation/${holdLessonId}`);
  }

  async function handleFreeConfirm() {
    if (!holdLessonId) return;
    setSubmitting(true);
    setError(null);

    const confirmRes = await fetch("/api/book/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lesson_id: holdLessonId }),
    });

    const confirmData = await confirmRes.json();
    if (!confirmRes.ok) {
      setError(confirmData.error || "Failed to confirm booking");
      setSubmitting(false);
      return;
    }

    router.push(`/book/confirmation/${holdLessonId}`);
  }

  // Advance to slot step: load tutor subjects if needed, then load slots
  async function advanceToSlotStep(forTutorId: string, forSubjectId: string, forDuration?: number) {
    // Load tutor subjects and wait for result before advancing
    const supabase = createClient();
    const { data } = await supabase
      .from("tutor_subjects")
      .select("*, subjects(name, category)")
      .eq("tutor_id", forTutorId)
      .eq("active", true);
    if (data) setTutorSubjects(data as TutorSubject[]);

    setSelectedSlot(null);
    setSelectedDate(null);
    // Find matching tutor subject to get durations
    const matchTS = availableSubjects
      .flatMap((s) => s.tutors)
      .find((t) => t.tutor_id === forTutorId && t.tutor_subject_id === forSubjectId);
    const durations = matchTS?.durations ?? [60];
    const dur = forDuration || (durations.includes(60) ? 60 : durations[0]);
    setSelectedDuration(dur);
    loadSlotsForTutor(forTutorId, dur);
    setStep("slot");
  }

  // Select a tutor from browse view — advance to step 2 if subject is known, else step 1
  async function selectTutorForBooking(forTutorId: string, forTutorName: string, forSubjectId?: string) {
    setTutorId(forTutorId);
    setTutorName(forTutorName);
    setSelectedSubject("");
    // Load this tutor's subjects and wait for result
    const supabase = createClient();
    const { data } = await supabase
      .from("tutor_subjects")
      .select("*, subjects(name, category)")
      .eq("tutor_id", forTutorId)
      .eq("active", true);
    if (data) {
      setTutorSubjects(data as TutorSubject[]);
      // Auto-select the subject carried over from browse, or single subject
      const match = forSubjectId
        ? data.find((ts: { subject_id: string }) => ts.subject_id === forSubjectId)
        : null;
      const resolved = match ?? (data.length === 1 ? data[0] : null);
      if (resolved) {
        setSelectedSubject(resolved.id);
        // Subject known — advance directly to step 2 (slot picking)
        const dur = resolved.durations.includes(60) ? 60 : (resolved.durations[0] ?? 60);
        setSelectedDuration(dur);
        loadSlotsForTutor(forTutorId, dur);
        setStep("slot");
        return;
      }
    }
    // Multiple subjects, no match — stay on step 1 so user can pick
    setStep("subject");
  }

  const selectedTutorSubject = tutorSubjects.find(
    (ts) => ts.id === selectedSubject
  );
  const price = selectedTutorSubject?.prices?.[String(selectedDuration)] ?? 0;

  // Available durations for the selected subject
  const availableDurations = selectedTutorSubject?.durations ?? [];

  if (loading) {
    return (
      <p className="py-12 text-center text-muted-foreground">Loading...</p>
    );
  }

  // Group slots by ISO date key (YYYY-MM-DD)
  const slotsByDate = slots.reduce<Record<string, SlotOption[]>>((acc, slot) => {
    const d = new Date(slot.starts_at);
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (!acc[dateKey]) acc[dateKey] = [];
    acc[dateKey].push(slot);
    return acc;
  }, {});

  // Available dates for the calendar
  const availableDates = new Set(Object.keys(slotsByDate));

  if (isTutorBlocked) {
    return (
      <Dialog open onOpenChange={() => router.push("/tutor-lessons")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Booking unavailable</DialogTitle>
            <DialogDescription>
              You cannot book your own lesson. Please log in with a client account to book a lesson.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => router.push("/tutor-lessons")}>
              Go to my lessons
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back button — always visible */}
      {step === "subject" && !tutorId && !selectedSubjectId && (
        <button
          type="button"
          onClick={() => router.back()}
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
          Back
        </button>
      )}

      {/* Show booking header + progress when in booking flow (tutor selected) */}
      {(step !== "subject" || tutorId) && (
        <>
          <button
            type="button"
            onClick={() => {
              if (step === "subject") {
                router.back();
              } else if (step === "slot") {
                if (selectedSubjectId && !searchParams.get("tutor_id")) {
                  // Came from browse view — go back to tutor list
                  setTutorId("");
                  setTutorName(null);
                  setSelectedSubject("");
                  setTutorSubjects([]);
                  setStep("subject");
                } else {
                  setStep("subject");
                }
              }
              else if (step === "learner") setStep("slot");
              else if (step === "review") setStep("learner");
            }}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            Back
          </button>
          <div>
            <h1 className="text-2xl font-bold">{tutorName ? `Book a lesson with ${tutorName}` : "Book a Lesson"}</h1>
            {step !== "subject" && (
              <>
                <p className="text-muted-foreground">
                  Step {stepNumber(step)} of 3 &mdash; {stepLabel(step)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Times shown in {Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ")} timezone
                </p>
              </>
            )}
          </div>

          {/* Progress bar */}
          {step !== "subject" && (
          <div className="flex gap-1">
            {BOOKING_STEPS.map(
              (s, i) => (
                <div
                  key={s}
                  className={`h-1.5 flex-1 rounded-full ${
                    i <= stepIndex(step) ? "bg-primary" : "bg-muted"
                  }`}
                />
              )
            )}
          </div>
          )}
        </>
      )}

      {error && (
        <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Step 1: Select Subject & Tutor */}
      {step === "subject" && (() => {
        const preSelectedSubject = availableSubjects.find((s) => s.subject_id === selectedSubjectId);
        const showTutorPickerOnly = !!preSelectedSubject && !searchParams.get("tutor_id") && !tutorId;

        // When subject is pre-selected, show standalone tutor cards (like /browse page)
        if (showTutorPickerOnly) {
          return (
            <div className="space-y-6">
              <button
                type="button"
                onClick={() => router.back()}
                className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                Back
              </button>
              <div>
                <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-1">
                  {preSelectedSubject.category}
                </p>
                <h2 className="text-3xl font-bold">{preSelectedSubject.name}</h2>
                <p className="mt-2 text-muted-foreground">
                  Find a tutor for {preSelectedSubject.name} and book a one-on-one lesson.
                </p>
              </div>
              {preSelectedSubject.tutors.length === 0 ? (
                <Card><CardContent className="p-6">
                  <p className="text-sm text-muted-foreground text-center">No tutors available for this subject.</p>
                </CardContent></Card>
              ) : (
                preSelectedSubject.tutors.map((t) => (
                  <TutorCard
                    key={t.tutor_id}
                    tutor={t}
                    subjectName={preSelectedSubject.name}
                    selected={tutorId === t.tutor_id}
                    onBook={() => selectTutorForBooking(t.tutor_id, t.tutor_name, preSelectedSubject.subject_id)}
                  />
                ))
              )}
            </div>
          );
        }

        // When subject is selected via chips, show tutor cards below the subject picker
        const inlineSubjectEntry = selectedSubjectId
          ? availableSubjects.find((s) => s.subject_id === selectedSubjectId)
          : null;

        return (
        <>
        <Card>
          <CardHeader className="text-center">
            <CardTitle>Choose a subject</CardTitle>
            <CardDescription>What would you like to study?</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {tutorId && tutorSubjects.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">Loading subjects...</p>
            ) : availableSubjects.length === 0 && tutorSubjects.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No subjects available right now.
              </p>
            ) : tutorId && tutorSubjects.length > 0 ? (
              /* Tutor selected — show their subjects */
              tutorSubjects.map((ts) => (
                <button
                  key={ts.id}
                  type="button"
                  onClick={() => {
                    setSelectedSubject(ts.id);
                    if (!ts.durations.includes(selectedDuration)) {
                      setSelectedDuration(ts.durations.includes(60) ? 60 : (ts.durations[0] ?? 60));
                    }
                  }}
                  className={`w-full rounded-lg border-2 p-4 text-left transition-colors ${
                    selectedSubject === ts.id
                      ? "border-gold-400 bg-gold-400/20"
                      : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{ts.subjects.name}</span>
                  </div>
                  {ts.levels.length > 0 && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {ts.levels.join(", ")}
                    </p>
                  )}
                </button>
              ))
            ) : (
              /* Show all subjects as rows grouped by category */
              Object.entries(
                availableSubjects.reduce<Record<string, AvailableSubject[]>>((acc, s) => {
                  const cat = s.category || "Other";
                  if (!acc[cat]) acc[cat] = [];
                  acc[cat].push(s);
                  return acc;
                }, {})
              ).map(([category, subjects]) => (
                <div key={category}>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">{category}</p>
                  <div className="space-y-2 mb-4">
                    {subjects.map((s) => (
                      <button
                        key={s.subject_id}
                        type="button"
                        onClick={() => {
                          setSelectedSubjectId(s.subject_id);
                          setTutorId("");
                          setTutorName(null);
                          setSelectedSubject("");
                        }}
                        className="w-full flex items-center justify-between rounded-lg border-2 border-muted px-4 py-3 text-left transition-colors hover:bg-gold-400/10 hover:border-gold-400/30"
                      >
                        <span className="font-medium">{s.name}</span>
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground"><path d="m9 18 6-6-6-6"/></svg>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </CardContent>
          {/* Only show Continue for tutor_id-preselected flow */}
          {tutorName && tutorSubjects.length > 0 && (
            <CardFooter>
              <Button
                onClick={() => advanceToSlotStep(tutorId, selectedSubject, selectedDuration || undefined)}
                disabled={!selectedSubject || !tutorId}
                size="md" className="w-full"
              >
                Continue
              </Button>
            </CardFooter>
          )}
        </Card>

        {/* Tutor cards shown below subject picker when a subject chip is selected */}
        {inlineSubjectEntry && inlineSubjectEntry.tutors.length > 0 && (
          <div className="space-y-6 mt-6">
            <h2 className="text-xl font-bold">Available tutors for {inlineSubjectEntry.name}</h2>
            {inlineSubjectEntry.tutors.map((t) => (
              <TutorCard
                key={t.tutor_id}
                tutor={t}
                subjectName={inlineSubjectEntry.name}
                selected={tutorId === t.tutor_id}
                onBook={() => selectTutorForBooking(t.tutor_id, t.tutor_name, inlineSubjectEntry.subject_id)}
              />
            ))}
          </div>
        )}
        </>
        );
      })()}

      {/* Step 2: Pick a time — Calendar View */}
      {step === "slot" && (
        <Card>
          <CardHeader>
            {selectedTutorSubject && (
              <Badge className="w-fit text-sm px-3 py-1 mb-1">{selectedTutorSubject.subjects.name}</Badge>
            )}
            <CardTitle>Pick a time</CardTitle>
            <CardDescription>
              Choose your session length, then select a date and time.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Duration selector */}
            <div className="flex items-center gap-3">
              <Label className="shrink-0 text-sm">Duration</Label>
              <div className="flex gap-2">
                {availableDurations.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setSelectedDuration(d);
                      setSelectedSlot(null);
                      setSelectedDate(null);
                      if (tutorId) loadSlotsForTutor(tutorId, d);
                    }}
                    className={`rounded-lg border-2 px-3 py-1.5 text-sm transition-colors ${
                      selectedDuration === d
                        ? "border-gold-400 bg-gold-400/20"
                        : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                    }`}
                  >
                    {d} min
                    {selectedTutorSubject?.prices[String(d)] != null && (
                      <span className="ml-1 text-xs font-bold opacity-75">
                        ${selectedTutorSubject.prices[String(d)]}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {slotsLoading ? (
              <p className="py-8 text-center text-muted-foreground">
                Finding available times...
              </p>
            ) : Object.keys(slotsByDate).length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">
                No available slots found. Try a different duration or check back later.
              </p>
            ) : (
              <div className="space-y-4">
                {/* Month calendar */}
                <MiniCalendar
                  monthOffset={calendarMonthOffset}
                  onMonthChange={setCalendarMonthOffset}
                  availableDates={availableDates}
                  selectedDate={selectedDate}
                  onSelectDate={(d) => {
                    setSelectedDate(d);
                    setSelectedSlot(null);
                  }}
                />

                {/* Time slots for selected date */}
                {selectedDate && slotsByDate[selectedDate] && (
                  <div>
                    <p className="mb-2 text-sm font-medium text-muted-foreground">
                      {new Date(selectedDate + "T00:00:00").toLocaleDateString(undefined, {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                      })}
                    </p>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {slotsByDate[selectedDate].map((slot, i) => {
                        const isSelected = selectedSlot?.starts_at === slot.starts_at;
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`rounded-lg border-2 px-2 py-2 text-sm transition-colors ${
                              isSelected
                                ? "border-gold-400 bg-gold-400/20"
                                : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                            }`}
                          >
                            {new Date(slot.starts_at).toLocaleTimeString(undefined, {
                              hour: "numeric",
                              minute: "2-digit",
                              timeZoneName: "short",
                            })}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedDate && !slotsByDate[selectedDate] && (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    No available times on this date.
                  </p>
                )}
              </div>
            )}

            {selectedSlot && (
              <div className="space-y-3 border-t pt-4">
                <Label>Notes for tutor (optional)</Label>
                <Textarea
                  value={focusNotes}
                  onChange={(e) => setFocusNotes(e.target.value)}
                  placeholder="What would you like to work on in this session?"
                  rows={3}
                />
              </div>
            )}
          </CardContent>
          <CardFooter className="flex gap-2">
            {isAuthenticated ? (
              <Button
                onClick={() => setStep("learner")}
                disabled={!selectedSlot}
                size="md" className="flex-1"
              >
                Continue
              </Button>
            ) : (
              <Button
                onClick={() => {
                  saveBookingState();
                  const params = new URLSearchParams();
                  const paramTutorId = searchParams.get("tutor_id");
                  if (paramTutorId) params.set("tutor_id", paramTutorId);
                  const paramSubjectId = searchParams.get("subject_id");
                  if (paramSubjectId) params.set("subject_id", paramSubjectId);
                  const bookUrl = params.toString() ? `/book?${params.toString()}` : "/book";
                  sessionStorage.setItem("authRedirect", bookUrl);
                  window.location.href = `/signup?redirect=${encodeURIComponent(bookUrl)}`;
                }}
                disabled={!selectedSlot}
                size="md" className="flex-1"
              >
                Sign up to book
              </Button>
            )}
          </CardFooter>
          {!isAuthenticated && (
            <p className="pb-4 text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => {
                  saveBookingState();
                  const params = new URLSearchParams();
                  const paramTutorId = searchParams.get("tutor_id");
                  if (paramTutorId) params.set("tutor_id", paramTutorId);
                  const paramSubjectId = searchParams.get("subject_id");
                  if (paramSubjectId) params.set("subject_id", paramSubjectId);
                  const bookUrl = params.toString() ? `/book?${params.toString()}` : "/book";
                  sessionStorage.setItem("authRedirect", bookUrl);
                  window.location.href = `/login?redirect=${encodeURIComponent(bookUrl)}`;
                }}
                className="underline underline-offset-4 hover:text-blue-600"
              >
                Log in
              </button>
            </p>
          )}
        </Card>
      )}

      {/* Step 3: Select Learner */}
      {step === "learner" && (
        <Card>
          <CardHeader>
            <CardTitle>Who is this lesson for?</CardTitle>
            <CardDescription>Select the learner for this session.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {learners.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No learners found. Add a learner to continue.
              </p>
            ) : (
              learners.map((learner) => (
                <button
                  key={learner.id}
                  type="button"
                  onClick={() => setSelectedLearner(learner.id)}
                  className={`w-full rounded-lg border-2 p-4 text-left transition-colors ${
                    selectedLearner === learner.id
                      ? "border-gold-400 bg-gold-400/20"
                      : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                  }`}
                >
                  <span className="font-medium">{learner.full_name}</span>
                  {learner.is_self && (
                    <span className="ml-2 text-sm text-muted-foreground">
                      (myself)
                    </span>
                  )}
                </button>
              ))
            )}

            {!showAddLearner ? (
              <button
                type="button"
                onClick={() => setShowAddLearner(true)}
                className="w-full rounded-lg border-2 border-dashed border-muted p-4 text-sm text-muted-foreground hover:border-gold-400/30 hover:text-foreground transition-colors"
              >
                {learners.length === 0 ? "+ Add a Learner" : "+ Add Another Learner"}
              </button>
            ) : (
              <div className="rounded-lg border-2 border-muted p-4 space-y-3">
                <p className="text-sm font-medium">Add a learner</p>
                <div className="space-y-2">
                  <Label className="text-xs" required>Name</Label>
                  <Input
                    value={newLearnerName}
                    onChange={(e) => setNewLearnerName(e.target.value)}
                    placeholder="Full name"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">Grade level (optional)</Label>
                  <GradeLevelSelect
                    value={newLearnerGrade}
                    onChange={setNewLearnerGrade}
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={handleAddLearner}
                    disabled={!newLearnerName.trim() || addingLearner}
                  >
                    {addingLearner ? "Adding..." : "Add learner"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowAddLearner(false);
                      setNewLearnerName("");
                      setNewLearnerGrade("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex gap-2">
            <Button
              onClick={handleHoldAndReview}
              disabled={!selectedLearner || submitting}
              size="md" className="flex-1"
            >
              {submitting ? "Reserving..." : "Reserve & Review"}
            </Button>
          </CardFooter>
        </Card>
      )}

      {/* Step 4: Review & Confirm */}
      {step === "review" && selectedSlot && selectedTutorSubject && (
        <Card>
          <CardHeader>
            <CardTitle>Review & Confirm</CardTitle>
            {holdExpiresAt && countdown > 0 && (
              <CardDescription>
                Slot held for{" "}
                <span className="font-medium text-foreground">
                  {Math.floor(countdown / 60)}:{String(countdown % 60).padStart(2, "0")}
                </span>
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg bg-gold-400/10 p-4 space-y-3">
              <div className="flex gap-4 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">Learner</span>
                <span className="font-medium">
                  {learners.find((l) => l.id === selectedLearner)?.full_name}
                </span>
              </div>
              <div className="flex gap-4 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">Subject</span>
                <span className="font-medium">
                  {selectedTutorSubject.subjects.name}
                </span>
              </div>
              <div className="flex gap-4 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">Duration</span>
                <span className="font-medium">{selectedDuration} minutes</span>
              </div>
              <div className="flex gap-4 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">Date</span>
                <span className="font-medium">
                  {new Date(selectedSlot.starts_at).toLocaleDateString(
                    undefined,
                    { weekday: "long", month: "long", day: "numeric" }
                  )}
                </span>
              </div>
              <div className="flex gap-4 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">Time</span>
                <span className="font-medium">
                  {new Date(selectedSlot.starts_at).toLocaleTimeString(
                    undefined,
                    { hour: "numeric", minute: "2-digit" }
                  )}{" "}
                  &ndash;{" "}
                  {new Date(selectedSlot.ends_at).toLocaleTimeString(
                    undefined,
                    { hour: "numeric", minute: "2-digit", timeZoneName: "short" }
                  )}
                </span>
              </div>
              <div className="flex gap-4 text-sm">
                <span className="text-muted-foreground w-28 shrink-0">Format</span>
                <span className="font-medium capitalize">
                  {selectedSlot.format}
                </span>
              </div>
              {focusNotes && (
                <div className="flex gap-4 text-sm">
                  <span className="text-muted-foreground w-28 shrink-0">Notes for tutor</span>
                  <span>{focusNotes}</span>
                </div>
              )}
              {price > 0 && (
                <div className="flex items-center gap-4 border-t pt-3 mt-1">
                  <span className="font-medium w-28 shrink-0">Total</span>
                  <span className="text-xl font-bold">${price}</span>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              By confirming, you agree to the tutor&apos;s cancellation policy.
            </p>

            {/* Payment method selector */}
            {!isFreeLesson && (platformPaymentInfo.zelle || platformPaymentInfo.venmo || platformPaymentInfo.paypal) && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Payment method</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("card")}
                    className={`rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-colors ${
                      paymentMethod === "card"
                        ? "border-gold-400 bg-gold-400/20"
                        : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                    }`}
                  >
                    Card
                  </button>
                  {platformPaymentInfo.zelle && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("zelle")}
                      className={`rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-colors ${
                        paymentMethod === "zelle"
                          ? "border-gold-400 bg-gold-400/20"
                          : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                      }`}
                    >
                      Zelle
                    </button>
                  )}
                  {platformPaymentInfo.venmo && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("venmo")}
                      className={`rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-colors ${
                        paymentMethod === "venmo"
                          ? "border-gold-400 bg-gold-400/20"
                          : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                      }`}
                    >
                      Venmo
                    </button>
                  )}
                  {platformPaymentInfo.paypal && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod("paypal")}
                      className={`rounded-lg border-2 px-3 py-1.5 text-sm font-medium transition-colors ${
                        paymentMethod === "paypal"
                          ? "border-gold-400 bg-gold-400/20"
                          : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                      }`}
                    >
                      PayPal
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Card payment — saved cards + new card form */}
            {paymentMethod === "card" && !isFreeLesson && (
              <div className="space-y-4">
                {/* Saved cards */}
                {savedCards.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Saved cards</p>
                    <div className="space-y-2">
                      {savedCards.map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => setSelectedSavedCard(card.id)}
                          className={`w-full flex items-center gap-3 rounded-lg border-2 px-4 py-3 text-sm transition-colors text-left ${
                            selectedSavedCard === card.id
                              ? "border-gold-400 bg-gold-400/20"
                              : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                          }`}
                        >
                          <span className="font-medium capitalize">{card.brand}</span>
                          <span className="text-muted-foreground">····</span>
                          <span className="font-medium">{card.last4}</span>
                          <span className="text-muted-foreground ml-auto text-xs">
                            {String(card.exp_month).padStart(2, "0")}/{card.exp_year}
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSelectedSavedCard(null)}
                        className={`w-full flex items-center gap-3 rounded-lg border-2 px-4 py-3 text-sm transition-colors text-left ${
                          selectedSavedCard === null
                            ? "border-gold-400 bg-gold-400/20"
                            : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                        }`}
                      >
                        <span className="font-medium">Use a new card</span>
                      </button>
                    </div>

                    {/* Pay with saved card button */}
                    {selectedSavedCard && (
                      <Button
                        onClick={handleSavedCardPayment}
                        disabled={savedCardProcessing}
                        size="md"
                        className="w-full"
                      >
                        {savedCardProcessing ? "Processing..." : "Pay & Confirm"}
                      </Button>
                    )}
                  </div>
                )}

                {/* New card form (shown when no saved card selected, or no saved cards at all) */}
                {selectedSavedCard === null && clientSecret && (
                  <Elements
                    stripe={stripePromise}
                    options={{
                      clientSecret,
                      ...(userEmail ? { defaultValues: { billingDetails: { email: userEmail } } } : {}),
                      appearance: {
                        theme: "stripe",
                        variables: {
                          colorPrimary: "oklch(0.10 0.02 225)",
                          colorBackground: "#ffffff",
                          colorText: "oklch(0.10 0.02 225)",
                          colorTextPlaceholder: "oklch(0.75 0.005 220)",
                          colorDanger: "oklch(0.62 0.19 18)",
                          fontFamily: '"Rubik", ui-sans-serif, system-ui, sans-serif',
                          fontSizeBase: "14px",
                          borderRadius: "8px",
                          spacingUnit: "4px",
                          spacingGridRow: "16px",
                          spacingGridColumn: "16px",
                        },
                        rules: {
                          ".Input": {
                            border: "1px solid oklch(0.82 0.15 70)",
                            boxShadow: "none",
                            padding: "8px 10px",
                            transition: "border-color 0.2s, box-shadow 0.2s",
                          },
                          ".Input:focus": {
                            border: "1px solid oklch(0.78 0.11 110)",
                            boxShadow: "0 0 0 3px oklch(0.78 0.11 110 / 0.5)",
                          },
                          ".Label": {
                            color: "oklch(0.10 0.02 225)",
                            fontWeight: "500",
                            fontSize: "14px",
                            marginBottom: "4px",
                          },
                          ".Tab": {
                            border: "1px solid oklch(0.82 0.15 70)",
                            boxShadow: "none",
                          },
                          ".Tab:hover": {
                            backgroundColor: "oklch(0.97 0.04 80)",
                            border: "1px solid oklch(0.82 0.15 70)",
                          },
                          ".Tab--selected": {
                            border: "1px solid oklch(0.10 0.02 225)",
                            boxShadow: "none",
                            backgroundColor: "#ffffff",
                          },
                        },
                      },
                    }}
                  >
                    <CheckoutForm
                      lessonId={holdLessonId!}
                      savePaymentMethod={savePaymentMethod}
                      onSavePaymentMethodChange={setSavePaymentMethod}
                      onSuccess={(lessonId) => router.push(`/book/confirmation/${lessonId}`)}
                      onError={(msg) => setError(msg)}
                    />
                  </Elements>
                )}

                {selectedSavedCard === null && !clientSecret && (
                  <div className="flex items-center justify-center py-4 text-sm text-muted-foreground">
                    Loading payment form...
                  </div>
                )}
              </div>
            )}

            {/* Manual payment (Zelle / Venmo / PayPal) */}
            {paymentMethod !== "card" && !isFreeLesson && (
              <div className="space-y-4">
                <div className="rounded-lg border bg-white p-4 space-y-3">
                  <p className="text-sm font-medium">
                    Send <span className="font-bold">${price}</span> via{" "}
                    {paymentMethod === "zelle" ? "Zelle" : paymentMethod === "venmo" ? "Venmo" : "PayPal"}
                  </p>
                  <div className="rounded-lg bg-muted/30 px-4 py-3">
                    <p className="text-xs text-muted-foreground mb-1">
                      {paymentMethod === "zelle" ? "Zelle recipient" : paymentMethod === "venmo" ? "Venmo username" : "PayPal address"}
                    </p>
                    <p className="text-sm font-medium select-all">
                      {platformPaymentInfo[paymentMethod]}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    After sending the payment, click &ldquo;Confirm booking&rdquo; below.
                    Your lesson will be confirmed and the tutor will verify receipt of payment.
                  </p>
                </div>
                <Button
                  onClick={handleManualPaymentConfirm}
                  disabled={submitting}
                  size="md" className="w-full"
                >
                  {submitting ? "Confirming..." : "Confirm booking"}
                </Button>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex gap-2">
            {isFreeLesson && (
              <Button
                onClick={handleFreeConfirm}
                disabled={submitting}
                size="md" className="flex-1"
              >
                {submitting ? "Confirming..." : "Confirm booking"}
              </Button>
            )}
          </CardFooter>
        </Card>
      )}
    </div>
  );
}

function BookingSubjectSearch({
  tutorSubjects,
  selectedSubject,
  onSelect,
}: {
  tutorSubjects: TutorSubject[];
  selectedSubject: string;
  onSelect: (tsId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const lowerQuery = query.toLowerCase();
  const filtered = query.length > 0
    ? tutorSubjects.filter(
        (ts) =>
          ts.subjects.name.toLowerCase().includes(lowerQuery) ||
          ts.subjects.category.toLowerCase().includes(lowerQuery)
      )
    : tutorSubjects;

  // Group by category
  const grouped: Record<string, TutorSubject[]> = {};
  for (const ts of filtered) {
    const cat = ts.subjects.category;
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(ts);
  }

  const selectedTs = tutorSubjects.find((ts) => ts.id === selectedSubject);

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { if (selectedTs) { setQuery(""); } setOpen(true); }}
          placeholder={selectedTs ? selectedTs.subjects.name : "Search for a subject..."}
          className="h-10 w-full rounded-lg border border-input bg-white pl-10 pr-4 text-sm placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </div>

      {open && filtered.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 max-h-72 overflow-y-auto rounded-lg bg-white shadow-xl ring-1 ring-black/10 z-50">
          {Object.entries(grouped).map(([category, items]) => (
            <div key={category}>
              <div className="px-4 py-2 text-xs font-semibold text-navy-400 uppercase tracking-wider bg-gray-50 sticky top-0">
                {category}
              </div>
              {items.map((ts) => (
                <button
                  key={ts.id}
                  type="button"
                  onClick={() => {
                    onSelect(ts.id);
                    setQuery(ts.subjects.name);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-4 py-2.5 text-sm transition-colors cursor-pointer ${
                    selectedSubject === ts.id
                      ? "bg-gold-50 font-medium"
                      : "hover:bg-gold-50"
                  }`}
                >
                  <span>{ts.subjects.name}</span>
                  {ts.levels.length > 0 && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {ts.levels.join(", ")}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      {open && query.length > 0 && filtered.length === 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 rounded-lg bg-white shadow-xl ring-1 ring-black/10 z-50 px-4 py-6 text-center text-sm text-muted-foreground">
          No subjects found matching &ldquo;{query}&rdquo;
        </div>
      )}
    </div>
  );
}

function CheckoutForm({
  lessonId,
  savePaymentMethod,
  onSavePaymentMethodChange,
  onSuccess,
  onError,
}: {
  lessonId: string;
  savePaymentMethod: boolean;
  onSavePaymentMethodChange: (val: boolean) => void;
  onSuccess: (lessonId: string) => void;
  onError: (msg: string) => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [processing, setProcessing] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;

    setProcessing(true);

    const { error, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: {
        return_url: `${window.location.origin}/book/confirmation/${lessonId}`,
      },
      redirect: "if_required",
    });

    if (error) {
      onError(error.message || "Payment failed. Please try again.");
      setProcessing(false);
      return;
    }

    if (paymentIntent && paymentIntent.status === "succeeded") {
      const confirmRes = await fetch("/api/book/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lesson_id: lessonId,
          payment_intent_id: paymentIntent.id,
        }),
      });

      const confirmData = await confirmRes.json();
      if (!confirmRes.ok) {
        onError(confirmData.error || "Payment succeeded but booking confirmation failed.");
        setProcessing(false);
        return;
      }

      onSuccess(lessonId);
    } else {
      setProcessing(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 relative">
      {processing && (
        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-white/80">
          <p className="text-sm text-muted-foreground">Processing payment...</p>
        </div>
      )}
      <PaymentElement options={{ layout: "tabs" }} />

      <label className="flex items-center gap-2 text-sm cursor-pointer">
        <input
          type="checkbox"
          checked={savePaymentMethod}
          onChange={(e) => onSavePaymentMethodChange(e.target.checked)}
          className="size-4 rounded border-input accent-primary cursor-pointer"
        />
        <span className="text-muted-foreground">Save payment method for future bookings</span>
      </label>
      <Button
        type="submit"
        disabled={!stripe || processing}
        size="md" className="w-full"
      >
        {processing ? "Processing..." : "Pay & Confirm"}
      </Button>
    </form>
  );
}

const BOOKING_STEPS: Step[] = ["slot", "learner", "review"];

function stepIndex(step: Step): number {
  return BOOKING_STEPS.indexOf(step);
}

function stepNumber(step: Step): number {
  return stepIndex(step) + 1;
}

function stepLabel(step: Step): string {
  const labels: Record<Step, string> = {
    subject: "Choose subject",
    slot: "Pick a time",
    learner: "Select learner",
    review: "Review & confirm",
  };
  return labels[step];
}

function MiniCalendar({
  monthOffset,
  onMonthChange,
  availableDates,
  selectedDate,
  onSelectDate,
}: {
  monthOffset: number;
  onMonthChange: (offset: number) => void;
  availableDates: Set<string>;
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
}) {
  const today = new Date();
  const viewMonth = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();

  const monthName = viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  // First day of month and number of days
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Build grid
  const cells: Array<{ day: number; dateKey: string } | null> = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ day: d, dateKey });
  }

  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  return (
    <div>
      {/* Month navigation */}
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => onMonthChange(monthOffset - 1)}
          disabled={monthOffset <= 0}
          className="rounded-md p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <span className="text-sm font-semibold">{monthName}</span>
        <button
          type="button"
          onClick={() => onMonthChange(monthOffset + 1)}
          className="rounded-md p-1 text-muted-foreground hover:text-foreground"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
      </div>

      {/* Day headers */}
      <div className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground mb-1">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="py-1">{d}</div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell, i) => {
          if (!cell) return <div key={`empty-${i}`} />;
          const hasSlots = availableDates.has(cell.dateKey);
          const isSelected = selectedDate === cell.dateKey;
          const isToday = cell.dateKey === todayKey;
          const isPast = cell.dateKey < todayKey;

          return (
            <button
              key={cell.dateKey}
              type="button"
              disabled={!hasSlots || isPast}
              onClick={() => onSelectDate(cell.dateKey)}
              className={`relative flex h-10 items-center justify-center rounded-md text-sm transition-colors ${
                isSelected
                  ? "bg-primary text-primary-foreground font-semibold"
                  : hasSlots && !isPast
                    ? "hover:bg-primary/10 font-medium"
                    : "text-muted-foreground/40"
              } ${isToday && !isSelected ? "text-[oklch(0.45_0.12_360)] font-bold" : ""}`}
            >
              {cell.day}
              {hasSlots && !isPast && !isSelected && (
                <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-primary" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
