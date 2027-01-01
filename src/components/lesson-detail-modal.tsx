"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BookButton } from "@/components/book-button";
import { Label } from "@/components/ui/label";

import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MessageCircle, Paperclip, X, CheckCircle, MinusCircle, Clock } from "lucide-react";
import { RescheduleChain, type ChainEntry } from "@/components/reschedule-chain";
import { calculateRefund, calculateReschedule, type CancellationPolicy } from "@/lib/refund-policy";

interface Attachment {
  name: string;
  url: string;
  type: string;
}

interface ChatMessage {
  id: string;
  sender_id: string;
  content: string;
  attachments: Attachment[];
  created_at: string;
  read_at: string | null;
}

interface LessonNote {
  id?: string;
  covered: string | null;
  homework: string | null;
  next_steps: string | null;
  status: string;
}

interface LessonDetailModalProps {
  lessonId: string | null;
  onClose: () => void;
  /** User role — controls tab labels, links, and lesson notes editing */
  userRole?: "parent" | "tutor" | "superadmin";
  /** Callback after lesson notes are saved (e.g., to refresh parent data) */
  onNoteSaved?: () => void;
}


export function LessonDetailModal({ lessonId, onClose, userRole = "parent", onNoteSaved }: LessonDetailModalProps) {
  const router = useRouter();
  const [profileId, setProfileId] = useState<string | null>(null);
  const [lesson, setLesson] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  // Chat state
  const [activeTab, setActiveTab] = useState("details");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatText, setChatText] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [chatAttachments, setChatAttachments] = useState<File[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Lesson notes state (tutor/superadmin)
  const [noteText, setNoteText] = useState("");
  const [noteHomework, setNoteHomework] = useState("");
  const [noteNextSteps, setNoteNextSteps] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteMessage, setNoteMessage] = useState<string | null>(null);

  // Reschedule chain state
  const [chainIds, setChainIds] = useState<string[]>([]);
  const [chainLessons, setChainLessons] = useState<Record<string, Record<string, unknown>>>({});
  const [displayLessonId, setDisplayLessonId] = useState<string | null>(null);


  const isTutorSide = userRole === "tutor" || userRole === "superadmin";

  const loadLesson = useCallback(async () => {
    if (!lessonId) return;
    setLoading(true);
    setActiveTab("details");
    setChatMessages([]);
    setConversationId(null);
    setUnreadCount(0);
    setNoteMessage(null);
    setChainIds([]);
    setChainLessons({});
    setDisplayLessonId(null);

    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("user_id", user.id)
      .single();
    if (!profile) return;
    setProfileId(profile.id);

    const { data: lessonData } = await supabase
      .from("lessons")
      .select(`
        *,
        subjects(name),
        learners(full_name),
        tutors(id, slug, profile_id, meeting_link, cancellation_policy, profiles(full_name)),
        lesson_notes(id, covered, homework, next_steps, status),
        payments(amount_cents, status, refunds(amount_cents, reason))
      `)
      .eq("id", lessonId)
      .single();

    if (!lessonData) { setLoading(false); return; }

    // Discover reschedule chain
    let finalLessonData = lessonData as Record<string, unknown>;
    const allChainIds: string[] = [lessonId];

    // Walk backwards to find chain origin
    let walkId: string = lessonId;
    let safety = 10;
    while (safety-- > 0) {
      const { data: prevs } = await supabase
        .from("lessons")
        .select("id")
        .eq("rescheduled_to", walkId)
        .limit(1);
      if (prevs && prevs.length > 0) {
        allChainIds.unshift(prevs[0].id);
        walkId = prevs[0].id;
      } else break;
    }

    // Walk forwards from current lesson
    safety = 10;
    let nextRescheduleId = lessonData.rescheduled_to as string | null;
    while (nextRescheduleId && safety-- > 0) {
      allChainIds.push(nextRescheduleId);
      const { data: nextData } = await supabase
        .from("lessons")
        .select("rescheduled_to")
        .eq("id", nextRescheduleId)
        .single();
      nextRescheduleId = (nextData?.rescheduled_to as string) ?? null;
    }

    const uniqueChainIds = [...new Set(allChainIds)];

    if (uniqueChainIds.length > 1) {
      const otherIds = uniqueChainIds.filter((id) => id !== lessonId);
      const { data: otherLessons } = await supabase
        .from("lessons")
        .select(`
          *,
          subjects(name),
          learners(full_name),
          tutors(id, slug, profile_id, meeting_link, cancellation_policy, profiles(full_name)),
          lesson_notes(id, covered, homework, next_steps, status),
          payments(amount_cents, status, refunds(amount_cents, reason))
        `)
        .in("id", otherIds);

      const chainMap: Record<string, Record<string, unknown>> = {};
      chainMap[lessonId] = lessonData as Record<string, unknown>;
      for (const ol of (otherLessons ?? [])) {
        chainMap[ol.id] = ol as Record<string, unknown>;
      }

      setChainIds(uniqueChainIds);
      setChainLessons(chainMap);

      // Default to latest (last in chain)
      const latestId = uniqueChainIds[uniqueChainIds.length - 1];
      setDisplayLessonId(latestId);
      finalLessonData = chainMap[latestId];
      setLesson(finalLessonData);
    } else {
      setDisplayLessonId(lessonId);
      setLesson(lessonData as Record<string, unknown>);
    }

    // Initialize lesson notes from displayed lesson
    if (isTutorSide) {
      const rawNotes = finalLessonData.lesson_notes;
      const notesList = Array.isArray(rawNotes) ? rawNotes : rawNotes ? [rawNotes] : [];
      const existingNote = notesList[0] as LessonNote | undefined;
      setNoteText(existingNote?.covered ?? "");
      setNoteHomework(existingNote?.homework ?? "");
      setNoteNextSteps(existingNote?.next_steps ?? "");
    }

    // Check unread count
    const tutorId = (lessonData.tutors as { id: string })?.id;
    if (tutorId) {
      // For client: look up conversation by account_holder_id = profile.id
      // For tutor/admin: look up conversation by tutor_id and account_holder_id = booked_by
      let convQuery;
      if (isTutorSide) {
        convQuery = supabase
          .from("conversations")
          .select("id")
          .eq("tutor_id", tutorId)
          .eq("account_holder_id", lessonData.booked_by)
          .single();
      } else {
        convQuery = supabase
          .from("conversations")
          .select("id")
          .eq("tutor_id", tutorId)
          .eq("account_holder_id", profile.id)
          .single();
      }

      const { data: conv } = await convQuery;
      if (conv) {
        const { count } = await supabase
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("conversation_id", conv.id)
          .or(`lesson_id.eq.${lessonId},lesson_id.is.null`)
          .neq("sender_id", profile.id)
          .is("read_at", null);
        setUnreadCount(count ?? 0);
      }
    }

    setLoading(false);
  }, [lessonId, isTutorSide]);

  useEffect(() => {
    if (lessonId) loadLesson();
  }, [lessonId, loadLesson]);

  function selectChainLesson(id: string) {
    if (!chainLessons[id]) return;
    setDisplayLessonId(id);
    setLesson(chainLessons[id]);
    if (isTutorSide) {
      const rawNotes = chainLessons[id].lesson_notes;
      const notesList = Array.isArray(rawNotes) ? rawNotes : rawNotes ? [rawNotes] : [];
      const existingNote = notesList[0] as LessonNote | undefined;
      setNoteText(existingNote?.covered ?? "");
      setNoteHomework(existingNote?.homework ?? "");
      setNoteNextSteps(existingNote?.next_steps ?? "");
    }
  }

  async function loadChat() {
    if (!profileId || !lesson || !lessonId) return;
    setChatLoading(true);
    const supabase = createClient();
    const tutorId = (lesson.tutors as { id: string })?.id;
    if (!tutorId) { setChatLoading(false); return; }

    const accountHolderId = isTutorSide ? (lesson.booked_by as string) : profileId;

    const { data: existing } = await supabase
      .from("conversations")
      .select("id")
      .eq("tutor_id", tutorId)
      .eq("account_holder_id", accountHolderId)
      .single();

    let convId = existing?.id;
    if (!convId) {
      const { data: created } = await supabase
        .from("conversations")
        .insert({ tutor_id: tutorId, account_holder_id: accountHolderId })
        .select("id")
        .single();
      convId = created?.id;
    }

    if (!convId) { setChatLoading(false); return; }
    setConversationId(convId);

    const { data: msgs } = await supabase
      .from("messages")
      .select("id, sender_id, content, attachments, created_at, read_at, lesson_id")
      .eq("conversation_id", convId)
      .or(`lesson_id.eq.${lessonId},lesson_id.is.null`)
      .order("created_at", { ascending: true });

    setChatMessages((msgs ?? []).map((m) => ({
      ...m,
      attachments: (m.attachments as unknown as Attachment[]) ?? [],
    })));

    await supabase
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", convId)
      .or(`lesson_id.eq.${lessonId},lesson_id.is.null`)
      .neq("sender_id", profileId)
      .is("read_at", null);

    setUnreadCount(0);
    setChatLoading(false);
  }

  // Realtime subscription
  useEffect(() => {
    if (!conversationId || !profileId || !lessonId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`modal-chat:${conversationId}:${lessonId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const newMsg = payload.new as ChatMessage & { lesson_id?: string | null };
          if (newMsg.lesson_id !== null && newMsg.lesson_id !== lessonId) return;
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, { ...newMsg, attachments: (newMsg.attachments as unknown as Attachment[]) ?? [] }];
          });
          if (newMsg.sender_id !== profileId) {
            supabase.from("messages").update({ read_at: new Date().toISOString() }).eq("id", newMsg.id);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [conversationId, profileId, lessonId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  async function handleChatSend() {
    if ((!chatText.trim() && chatAttachments.length === 0) || !conversationId || !profileId) return;
    setChatSending(true);
    const supabase = createClient();
    const attachmentData: Attachment[] = [];

    for (const file of chatAttachments) {
      const filePath = `${conversationId}/${Date.now()}-${file.name}`;
      const { error } = await supabase.storage.from("message-attachments").upload(filePath, file);
      if (!error) {
        const { data: urlData } = supabase.storage.from("message-attachments").getPublicUrl(filePath);
        attachmentData.push({ name: file.name, url: urlData.publicUrl, type: file.type });
      }
    }

    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: profileId,
      content: chatText.trim() || (attachmentData.length > 0 ? `Sent ${attachmentData.length} attachment(s)` : ""),
      attachments: attachmentData.length > 0 ? attachmentData : [],
      lesson_id: lessonId,
    });

    if (!error) {
      const sentContent = chatText.trim() || (attachmentData.length > 0 ? `Sent ${attachmentData.length} attachment(s)` : "");
      setChatText("");
      setChatAttachments([]);
      await supabase.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
      fetch("/api/messages/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversationId, content: sentContent }),
      }).catch(() => {});
    }
    setChatSending(false);
  }

  function handleChatKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleChatSend(); }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setChatAttachments((prev) => [...prev, ...Array.from(e.target.files ?? [])]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleNoteSave(publish: boolean) {
    const targetLessonId = displayLessonId || lessonId;
    if (!lesson || !targetLessonId || !profileId) return;
    setNoteSaving(true);
    setNoteMessage(null);

    const supabase = createClient();

    const { data: tutor } = await supabase
      .from("tutors").select("id").eq("profile_id", profileId).single();
    if (!tutor) { setNoteSaving(false); return; }

    const noteData = {
      covered: noteText || null,
      homework: noteHomework || null,
      next_steps: noteNextSteps || null,
      status: publish ? "published" : "draft",
      published_at: publish ? new Date().toISOString() : null,
    };

    const rawNotes = lesson.lesson_notes;
    const notesList = Array.isArray(rawNotes) ? rawNotes : rawNotes ? [rawNotes] : [];
    const existingNoteId = (notesList[0] as LessonNote | undefined)?.id;

    if (existingNoteId) {
      const { error } = await supabase
        .from("lesson_notes").update(noteData).eq("id", existingNoteId);
      if (error) { setNoteMessage(`Error: ${error.message}`); }
      else { setNoteMessage(publish ? "Notes published!" : "Draft saved."); }
    } else {
      const { error } = await supabase.from("lesson_notes").insert({
        lesson_id: targetLessonId,
        tutor_id: tutor.id,
        ...noteData,
      });
      if (error) { setNoteMessage(`Error: ${error.message}`); }
      else { setNoteMessage(publish ? "Notes published!" : "Draft saved."); }
    }

    if (publish) {
      await supabase
        .from("lessons")
        .update({ status: "completed" })
        .eq("id", targetLessonId)
        .in("status", ["confirmed"]);
    }

    setNoteSaving(false);
    onNoteSaved?.();
  }

  if (!lessonId) return null;

  const renderContent = () => {
    if (loading || !lesson) {
      return <p className="py-12 text-center text-sm text-muted-foreground">Loading...</p>;
    }

    const start = new Date(lesson.starts_at as string);
    const end = new Date(lesson.ends_at as string);
    const now = new Date();
    const isNotCanceled = !["canceled", "late_cancel"].includes(lesson.status as string);
    const isUpcoming = start > now && isNotCanceled;
    const tutorData = lesson.tutors as { id: string; slug: string | null; profile_id: string; meeting_link: string | null; profiles: { full_name: string } } | null;
    const tutorProfile = tutorData?.profiles;
    const rawNotes = lesson.lesson_notes;
    const notes = Array.isArray(rawNotes) ? rawNotes as LessonNote[] : rawNotes ? [rawNotes as LessonNote] : [];
    const payments = lesson.payments as { amount_cents: number; status: string; refunds?: { amount_cents: number; reason: string | null }[] }[] | null;
    const rawPayment = payments?.[0];
    const refundTotal = rawPayment?.refunds?.reduce((sum, r) => sum + r.amount_cents, 0) || 0;
    const isCanceled = ["canceled", "late_cancel"].includes(lesson.status as string);
    const cancellationPolicy = (lesson.tutors as { cancellation_policy?: CancellationPolicy })?.cancellation_policy;

    // Use stored refund data if available, otherwise reconstruct from cancellation policy
    let paymentRefundReason: string | null = rawPayment?.refunds?.[0]?.reason ?? null;
    let paymentRefundCents = refundTotal;
    let paymentChargeCents = refundTotal > 0 ? (rawPayment?.amount_cents ?? 0) - refundTotal : 0;

    if (isCanceled && rawPayment && rawPayment.amount_cents > 0 && refundTotal === 0 && cancellationPolicy) {
      // No refund record but lesson is canceled — reconstruct from policy
      const isRescheduled = lesson.cancel_reason === "Rescheduled";
      const refundCalc = isRescheduled
        ? calculateReschedule(cancellationPolicy, start, rawPayment.amount_cents)
        : calculateRefund(cancellationPolicy, start, rawPayment.amount_cents);
      paymentRefundReason = refundCalc.reason;
      paymentRefundCents = refundCalc.refund_amount_cents;
      paymentChargeCents = refundCalc.charge_amount_cents;
    }

    const payment = rawPayment ? {
      amount_cents: rawPayment.amount_cents,
      status: rawPayment.status,
      refund_amount_cents: paymentRefundCents,
      refund_reason: paymentRefundReason,
      charge_amount_cents: paymentChargeCents,
    } : undefined;

    // Determine links based on role
    let learnerName = (lesson.learners as { full_name: string })?.full_name;
    let tutorHref: string | null = null;

    if (userRole === "parent") {
      tutorHref = tutorData ? `/tutor/${tutorData.slug || tutorData.id}` : null;
    }

    const hasChain = chainIds.length > 1;

    // Helper: compute payment/refund for a chain lesson entry
    function computeEntryPayment(entry: Record<string, unknown>) {
      const entryPayments = entry.payments as { amount_cents: number; status: string; refunds?: { amount_cents: number; reason: string | null }[] }[] | null;
      const entryRawPayment = entryPayments?.[0];
      if (!entryRawPayment) return undefined;
      const entryRefundTotal = entryRawPayment.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0;
      let refundCents = entryRefundTotal;
      let refundReason: string | null = entryRawPayment.refunds?.[0]?.reason ?? null;
      let chargeCents = entryRefundTotal > 0 ? entryRawPayment.amount_cents - entryRefundTotal : 0;
      const entryIsCanceled = ["canceled", "late_cancel"].includes(entry.status as string);
      const entryPolicy = (entry.tutors as { cancellation_policy?: CancellationPolicy })?.cancellation_policy;
      if (entryIsCanceled && entryRawPayment.amount_cents > 0 && entryRefundTotal === 0 && entryPolicy) {
        const isResch = entry.cancel_reason === "Rescheduled";
        const calc = isResch
          ? calculateReschedule(entryPolicy, new Date(entry.starts_at as string), entryRawPayment.amount_cents)
          : calculateRefund(entryPolicy, new Date(entry.starts_at as string), entryRawPayment.amount_cents);
        refundReason = calc.reason;
        refundCents = calc.refund_amount_cents;
        chargeCents = calc.charge_amount_cents;
      }
      return { amount_cents: entryRawPayment.amount_cents, status: entryRawPayment.status, refund_amount_cents: refundCents, refund_reason: refundReason, charge_amount_cents: chargeCents };
    }

    // Shared content blocks
    const lessonNotesEditing = isTutorSide && end <= now ? (
      <div className="border-t pt-4 space-y-3">
        <p className="text-sm font-medium">Lesson Notes</p>
        {noteMessage && (
          <div className={`rounded-md p-2 text-xs ${noteMessage.startsWith("Error") ? "bg-destructive/10 text-destructive" : "bg-green-500/10 text-green-700"}`}>
            {noteMessage}
          </div>
        )}
        <div className="space-y-2">
          <Label className="text-xs">What we covered</Label>
          <Textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={2} placeholder="Topics and concepts covered..." />
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Homework / Practice</Label>
          <Textarea value={noteHomework} onChange={(e) => setNoteHomework(e.target.value)} rows={2} placeholder="Assignments or practice recommendations..." />
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Next steps</Label>
          <Textarea value={noteNextSteps} onChange={(e) => setNoteNextSteps(e.target.value)} rows={2} placeholder="Plan for the next session..." />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => handleNoteSave(false)} disabled={noteSaving}>Save draft</Button>
          <Button size="sm" onClick={() => handleNoteSave(true)} disabled={noteSaving} className="flex-1">
            {noteSaving ? "Saving..." : notes[0]?.status === "published" ? "Update & publish" : "Publish to family"}
          </Button>
        </div>
      </div>
    ) : null;

    const rescheduleButtons = isUpcoming && lesson.status === "confirmed" ? (
      <div className="flex gap-2 pt-3">
        <Button size="sm" variant="outline" onClick={() => { onClose(); router.push(`/lessons/${displayLessonId || lessonId}/reschedule`); }}>Reschedule</Button>
        <Button size="sm" variant="destructive" onClick={() => { onClose(); router.push(`/lessons/${displayLessonId || lessonId}/cancel`); }}>Cancel lesson</Button>
      </div>
    ) : null;

    const bookAgainButton = userRole === "parent" && ["completed", "canceled", "late_cancel", "no_show"].includes(lesson.status as string) ? (
      <BookButton className="w-full mt-2" href={`/book?tutor_id=${lesson.tutor_id}`}>Book another lesson</BookButton>
    ) : null;

    let detailsContent: React.ReactNode;

    if (hasChain) {
      // Shared info + card-based layout
      const firstEntry = chainLessons[chainIds[0]];
      const sharedSubject = (firstEntry?.subjects as { name: string })?.name;
      const sharedLearner = (firstEntry?.learners as { full_name: string })?.full_name;
      const sharedTutorData = firstEntry?.tutors as { id: string; slug: string | null; profile_id: string; profiles: { full_name: string } } | null;
      const sharedFormat = firstEntry?.format as string;
      const sharedDuration = firstEntry ? `${Math.round((new Date(firstEntry.ends_at as string).getTime() - new Date(firstEntry.starts_at as string).getTime()) / 60000)} min` : null;
      const sharedFocusNotes = (firstEntry?.focus_notes as string | null) || null;

      detailsContent = (
        <div className="space-y-3 py-2">
          {/* Shared info */}
          <div className="space-y-3 text-sm">
            {sharedSubject && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Subject</span><span className="font-medium">{sharedSubject}</span></div>}
            {sharedDuration && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Duration</span><span className="font-medium">{sharedDuration}</span></div>}
            {sharedLearner && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Learner</span><span className="font-medium capitalize">{sharedLearner}</span></div>}
            {sharedTutorData && (userRole === "parent" || userRole === "superadmin") && (
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Tutor</span>
                {userRole === "parent" ? (
                  <Link href={`/tutor/${sharedTutorData.slug || sharedTutorData.id}`} className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600">{sharedTutorData.profiles?.full_name || "—"}</Link>
                ) : (
                  <Link href={`/admin/users/${sharedTutorData.profile_id}`} className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600">{sharedTutorData.profiles?.full_name || "—"}</Link>
                )}
              </div>
            )}
            {sharedFormat && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Format</span><span className="font-medium capitalize">{sharedFormat}</span></div>}
            {sharedFocusNotes && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Notes for tutor</span><span className="font-medium">{sharedFocusNotes}</span></div>}
          </div>

          {/* Booking cards */}
          {(() => {
            // Build chain entries with pre-computed payment data
            const chainEntries: ChainEntry[] = chainIds.map((id, idx) => {
              const entry = chainLessons[id];
              if (!entry) return null;
              const ep = computeEntryPayment(entry);
              // For rescheduled entries, the reschedule reason is stored as focus_notes on the cancelled lesson itself
              const isRescheduled = (entry.cancel_reason as string) === "Rescheduled";
              const rescheduleReason = isRescheduled ? (entry.focus_notes as string | null) : null;
              return {
                id,
                starts_at: entry.starts_at as string,
                ends_at: entry.ends_at as string,
                status: entry.status as string,
                cancel_reason: (entry.cancel_reason as string) ?? null,
                amount_cents: ep?.amount_cents ?? 0,
                refund_amount_cents: ep?.refund_amount_cents ?? 0,
                refund_reason: ep?.refund_reason ?? null,
                reschedule_reason: rescheduleReason,
              };
            }).filter(Boolean) as ChainEntry[];

            // Build active card children from the active/completed entry
            const activeEntry = chainIds.find((id) => {
              const entry = chainLessons[id];
              if (!entry) return false;
              const isRescheduled = (entry.cancel_reason as string) === "Rescheduled";
              return !isRescheduled && !["canceled", "late_cancel"].includes(entry.status as string);
            });
            const activeData = activeEntry ? chainLessons[activeEntry] : null;
            const activeChildren = activeData ? (() => {
              const entryTutorData = activeData.tutors as { meeting_link: string | null } | null;
              const entryNotes = (() => { const rn = activeData.lesson_notes; return Array.isArray(rn) ? rn as LessonNote[] : rn ? [rn as LessonNote] : []; })();
              const entryStart = activeData.starts_at as string;
              const entryEnd = activeData.ends_at as string;
              const entryStatus = activeData.status as string;
              const entryIsUpcoming = new Date(entryStart) > now && !["canceled", "late_cancel"].includes(entryStatus);
              const entryIsInProgress = entryStatus === "confirmed" && now >= new Date(entryStart) && now <= new Date(entryEnd);
              const showCountdown = entryIsUpcoming || entryIsInProgress;
              const entryMeetingLink = (activeData.meeting_link as string) || entryTutorData?.meeting_link || null;
              const publishedNote = entryNotes.find((n) => n.status === "published");
              return (
                <>
                  {userRole === "parent" && publishedNote && (
                    <div className="border-t pt-2 mt-1 space-y-2 text-sm">
                      <p className="font-medium">Lesson Notes</p>
                      {publishedNote.covered && <div><p className="text-xs font-medium text-muted-foreground">What we covered</p><p>{publishedNote.covered}</p></div>}
                      {publishedNote.homework && <div><p className="text-xs font-medium text-muted-foreground">Homework</p><p>{publishedNote.homework}</p></div>}
                      {publishedNote.next_steps && <div><p className="text-xs font-medium text-muted-foreground">Next steps</p><p>{publishedNote.next_steps}</p></div>}
                    </div>
                  )}
                  {showCountdown && <ModalCountdown startsAt={entryStart} endsAt={entryEnd} meetingLink={entryMeetingLink} />}
                  {!showCountdown && <ModalStatusIndicator status={entryStatus} />}
                  {lessonNotesEditing}
                  {entryIsUpcoming && entryStatus === "confirmed" && rescheduleButtons}
                  {bookAgainButton}
                </>
              );
            })() : (() => {
              // No active entry — last entry is cancelled/late_cancel
              const lastEntry = chainLessons[chainIds[chainIds.length - 1]];
              const lastStatus = lastEntry ? (lastEntry.status as string) : "";
              return (
                <>
                  <ModalStatusIndicator status={lastStatus} />
                  {bookAgainButton}
                </>
              );
            })();

            return (
              <RescheduleChain
                entries={chainEntries}
                collapsible
                activeCardChildren={activeChildren}
                cancelledBg="bg-[#F9EDDD]/50"
                completedBg="bg-[#F9EDDD]/50"
              />
            );
          })()}
        </div>
      );
    } else {
      // Single booking — same shared info + card layout
      const subjectName = (lesson.subjects as { name: string })?.name;
      const lessonFormat = lesson.format as string;
      const lessonDuration = `${Math.round((end.getTime() - start.getTime()) / 60000)} min`;
      const meetingLink = (lesson.meeting_link as string) || tutorData?.meeting_link || null;
      const publishedNote = notes.find((n) => n.status === "published");

      const singleEntry: ChainEntry[] = [{
        id: lesson.id as string,
        starts_at: lesson.starts_at as string,
        ends_at: lesson.ends_at as string,
        status: lesson.status as string,
        cancel_reason: (lesson.cancel_reason as string) ?? null,
        amount_cents: payment?.amount_cents ?? 0,
        refund_amount_cents: payment?.refund_amount_cents ?? 0,
        refund_reason: payment?.refund_reason ?? null,
      }];

      const singleChildren = (
        <>
          {userRole === "parent" && publishedNote && (
            <div className="border-t pt-2 mt-1 space-y-2 text-sm">
              <p className="font-medium">Lesson Notes</p>
              {publishedNote.covered && <div><p className="text-xs font-medium text-muted-foreground">What we covered</p><p>{publishedNote.covered}</p></div>}
              {publishedNote.homework && <div><p className="text-xs font-medium text-muted-foreground">Homework</p><p>{publishedNote.homework}</p></div>}
              {publishedNote.next_steps && <div><p className="text-xs font-medium text-muted-foreground">Next steps</p><p>{publishedNote.next_steps}</p></div>}
            </div>
          )}
          {(isUpcoming || (lesson.status === "confirmed" && now >= start && now <= end)) && <ModalCountdown startsAt={lesson.starts_at as string} endsAt={lesson.ends_at as string} meetingLink={meetingLink} />}
          {!isUpcoming && !(lesson.status === "confirmed" && now >= start && now <= end) && <ModalStatusIndicator status={lesson.status as string} />}
          {lessonNotesEditing}
          {rescheduleButtons}
          {bookAgainButton}
        </>
      );

      detailsContent = (
        <div className="space-y-3 py-2">
          {/* Shared info */}
          <div className="space-y-3 text-sm">
            {subjectName && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Subject</span><span className="font-medium">{subjectName}</span></div>}
            <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Duration</span><span className="font-medium">{lessonDuration}</span></div>
            {learnerName && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Learner</span><span className="font-medium capitalize">{learnerName}</span></div>}
            {tutorData && (userRole === "parent" || userRole === "superadmin") && (
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Tutor</span>
                {userRole === "parent" ? (
                  <Link href={`/tutor/${tutorData.slug || tutorData.id}`} className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600">{tutorProfile?.full_name || "—"}</Link>
                ) : (
                  <Link href={`/admin/users/${tutorData.profile_id}`} className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600">{tutorProfile?.full_name || "—"}</Link>
                )}
              </div>
            )}
            {lessonFormat && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Format</span><span className="font-medium capitalize">{lessonFormat}</span></div>}
            {(lesson.focus_notes as string | null) && <div className="flex gap-4"><span className="text-muted-foreground w-28 shrink-0">Notes for tutor</span><span className="font-medium">{lesson.focus_notes as string}</span></div>}
          </div>

          <RescheduleChain
            entries={singleEntry}
            collapsible={false}
            activeCardChildren={singleChildren}
            cancelledBg="bg-[#F9EDDD]/50"
            completedBg="bg-[#F9EDDD]/50"
          />
        </div>
      );
    }

    const messageTabLabel = isTutorSide ? "Message Client" : "Message Tutor";
    const emptyMessage = isTutorSide
      ? "No messages yet. Start the conversation!"
      : "No messages yet. Start the conversation with your tutor!";

    return (
      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          setActiveTab(v as string);
          if (v === "messages" && !conversationId) loadChat();
        }}
      >
        <TabsList>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="messages" className="gap-1.5">
            <MessageCircle className="size-4" />
            {messageTabLabel}
            {unreadCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">{unreadCount}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="details">
          {detailsContent}
        </TabsContent>

        <TabsContent value="messages" className="mt-2">
          <div className="flex flex-col border border-border/30 rounded-lg p-3 bg-neutral-50" style={{ height: "400px" }}>
            {chatLoading ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Loading messages...</p>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto space-y-2 min-h-0">
                  {chatMessages.length === 0 && (
                    <p className="text-center text-sm text-muted-foreground py-8">
                      {emptyMessage}
                    </p>
                  )}
                  {chatMessages.map((msg) => {
                    const isMine = userRole === "superadmin"
                      ? msg.sender_id !== tutorData?.profile_id
                      : msg.sender_id === profileId;
                    const isTutorMsg = msg.sender_id === tutorData?.profile_id;
                    const senderLabel = userRole === "superadmin"
                      ? (isTutorMsg ? tutorProfile?.full_name ?? "Tutor" : learnerName ?? "Client")
                      : (isMine ? "You" : (isTutorMsg ? tutorProfile?.full_name ?? "Tutor" : learnerName ?? "Client"));
                    return (
                      <div key={msg.id} className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}>
                        <p className={`text-[10px] font-medium text-muted-foreground mb-0.5 ${isMine ? "pr-1" : "pl-1"}`}>{senderLabel}</p>
                        <div
                          className={`max-w-[80%] rounded-2xl px-3 py-2 ${
                            isMine ? "bg-primary text-primary-foreground rounded-br-md" : "bg-muted rounded-bl-md"
                          }`}
                        >
                          <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="mt-1 space-y-1">
                              {msg.attachments.map((att, i) => (
                                <a
                                  key={i}
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`flex items-center gap-1 text-xs underline ${isMine ? "text-primary-foreground/80" : "text-primary"}`}
                                >
                                  <Paperclip className="size-3" />
                                  {att.name}
                                </a>
                              ))}
                            </div>
                          )}
                          <p className={`mt-1 text-[10px] ${isMine ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                            {new Date(msg.created_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>

                {chatAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 px-1 py-1 border-t">
                    {chatAttachments.map((file, i) => (
                      <div key={i} className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
                        <Paperclip className="size-3" />
                        <span className="max-w-[120px] truncate">{file.name}</span>
                        <button type="button" onClick={() => setChatAttachments((prev) => prev.filter((_, idx) => idx !== i))} className="text-muted-foreground hover:text-foreground">
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="border-t pt-2 space-y-1">
                  <div className="flex gap-2">
                    <Button type="button" variant="ghost" size="sm" className="shrink-0 px-2" onClick={() => fileInputRef.current?.click()}>
                      <Paperclip className="size-4" />
                    </Button>
                    <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileSelect} />
                    <Textarea
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      onKeyDown={handleChatKeyDown}
                      placeholder="Type a message..."
                      rows={1}
                      className="min-h-[36px] resize-none text-sm"
                    />
                    <Button
                      size="sm"
                      onClick={handleChatSend}
                      disabled={chatSending || (!chatText.trim() && chatAttachments.length === 0)}
                    >
                      Send
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Enter to send, Shift+Enter for new line</p>
                </div>
              </>
            )}
          </div>
        </TabsContent>
      </Tabs>
    );
  };

  return (
    <Dialog open={!!lessonId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Lesson Details</DialogTitle>
        </DialogHeader>
        {renderContent()}
      </DialogContent>
    </Dialog>
  );
}

function ModalStatusIndicator({ status }: { status: string }) {
  if (!["completed", "canceled", "late_cancel", "no_show"].includes(status)) return null;
  return (
    <div className="rounded-xl px-4 py-3 flex items-center justify-center" style={{ minHeight: "7.5rem", backgroundColor: "#d5d0c8" }}>
      {status === "completed" ? (
        <CheckCircle className="size-12 text-white" />
      ) : status === "no_show" ? (
        <Clock className="size-12 text-white" />
      ) : (
        <MinusCircle className="size-12 text-white" />
      )}
    </div>
  );
}

function ModalCountdown({ startsAt, endsAt, meetingLink }: { startsAt: string; endsAt: string; meetingLink: string | null }) {
  const [countdown, setCountdown] = useState("");
  const [isActive, setIsActive] = useState(false);
  const [canJoin, setCanJoin] = useState(false);

  useEffect(() => {
    const start = new Date(startsAt).getTime();
    const end = new Date(endsAt).getTime();
    function update() {
      const now = Date.now();
      const diff = start - now;
      const active = now >= start && now <= end;
      setIsActive(active);
      setCanJoin(active || (diff > 0 && diff < 15 * 60 * 1000));
      if (active) { setCountdown("Now"); return; }
      if (diff <= 0) { setCountdown(""); return; }
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      if (days > 0) setCountdown(`${days}d ${hours}h ${minutes}m`);
      else if (hours > 0) setCountdown(`${hours}h ${minutes}m ${seconds}s`);
      else setCountdown(`${minutes}m ${seconds}s`);
    }
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startsAt, endsAt]);

  if (!countdown) return null;

  return (
    <div className={`rounded-xl p-6 text-center space-y-2 ${isActive ? "bg-purple-700" : "bg-green-700"}`}>
      <p className={`text-xs font-semibold uppercase tracking-widest ${isActive ? "text-purple-200" : "text-green-200"}`}>
        {isActive ? "In progress" : "Starts in"}
      </p>
      <p className="text-3xl font-extrabold tracking-tight text-white leading-tight">
        {isActive ? "Lesson time!" : countdown}
      </p>
      {!canJoin && (
        <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground text-center">
          Join button will appear 15 minutes before the lesson starts.
        </div>
      )}
      {canJoin && meetingLink && (
        <a
          href={meetingLink}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 w-full rounded-lg bg-black text-gold-400 hover:bg-black/90 py-2.5 text-sm font-semibold transition-colors mt-2"
        >
          Join lesson
        </a>
      )}
    </div>
  );
}
