import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import {
  sendEmail,
  tutorFromAddress,
  lessonBookedEmail,
  lessonCanceledEmail,
  lessonChangedEmail,
  newMessageEmail,
} from "@/lib/email";
import { sendSMS } from "@/lib/sms";

/**
 * Fire-and-forget notification endpoint.
 * POST { type, payload }
 *
 * Types:
 *   - lesson_booked:   { lesson_id }
 *   - lesson_canceled: { lesson_id, canceled_by_profile_id, reason?, is_late_cancel }
 *   - lesson_changed:  { lesson_id, changed_by_profile_id, change_description }
 *   - new_message:     { conversation_id, sender_profile_id, content }
 */
export async function POST(req: NextRequest) {
  // Verify this is an internal call (simple shared secret or same-origin)
  const authHeader = req.headers.get("x-notify-secret");
  const secret = process.env.NOTIFY_SECRET;
  if (secret && authHeader !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { type, payload } = await req.json();
  console.log("[notify] Received:", type, JSON.stringify(payload));
  const supabase = createServiceClient();

  try {
    switch (type) {
      case "lesson_booked": {
        const { lesson_id } = payload;
        const { data: lesson } = await supabase
          .from("lessons")
          .select("id, starts_at, ends_at, booked_by, tutor_id, subjects(name), tutors(email_alias, profiles(full_name, user_id, time_zone))")
          .eq("id", lesson_id)
          .single();
        if (!lesson) break;

        const booker = await getProfile(supabase, lesson.booked_by);
        const tutorData = lesson.tutors as unknown as { email_alias: string | null; profiles: { full_name: string; user_id: string; time_zone: string | null } };
        const subjectName = (lesson.subjects as unknown as { name: string })?.name ?? "Tutoring";
        const start = new Date(lesson.starts_at);
        const end = new Date(lesson.ends_at);

        const fromTutor = tutorFromAddress(tutorData.email_alias, tutorData.profiles.full_name);
        const tutorTz = tutorData.profiles.time_zone;
        const bookerTz = booker?.time_zone;

        // Email the tutor
        const tutorEmail = await getUserEmail(supabase, tutorData.profiles.user_id);
        if (tutorEmail) {
          const email = lessonBookedEmail({
            recipientName: tutorData.profiles.full_name,
            otherPartyName: booker?.full_name ?? "A student",
            subject: subjectName,
            date: formatDate(start, tutorTz),
            time: formatTimeRange(start, end, tutorTz),
            lessonId: lesson_id,
            isForTutor: true,
          });
          await sendEmail({ to: tutorEmail, ...email }).catch((err) =>
            console.error("[notify] Tutor email failed:", err)
          );
        }

        // SMS the tutor
        await notifySMS(supabase, tutorData.profiles.user_id,
          `New lesson booked! ${booker?.full_name ?? "A student"} - ${subjectName} on ${formatDate(start, tutorTz)} at ${formatTimeRange(start, end, tutorTz)}`);

        // SMS the client
        if (booker) {
          await notifySMS(supabase, booker.user_id,
            `Lesson booked! ${subjectName} with ${tutorData.profiles.full_name} on ${formatDate(start, bookerTz)} at ${formatTimeRange(start, end, bookerTz)}`);
        }

        // Email the booker (from tutor's address)
        if (booker) {
          const bookerEmail = await getUserEmail(supabase, booker.user_id);
          if (bookerEmail) {
            const email = lessonBookedEmail({
              recipientName: booker.full_name,
              otherPartyName: tutorData.profiles.full_name,
              subject: subjectName,
              date: formatDate(start, bookerTz),
              time: formatTimeRange(start, end, bookerTz),
              lessonId: lesson_id,
              isForTutor: false,
            });
            await sendEmail({ to: bookerEmail, from: fromTutor, ...email });
          }
        }

        // Notify support
        const supportEmail = process.env.SUPPORT_EMAIL ?? "support@tutoringhive.com";
        {
          const email = lessonBookedEmail({
            recipientName: "Support",
            otherPartyName: booker?.full_name ?? "A student",
            subject: subjectName,
            date: formatDate(start),
            time: formatTimeRange(start, end),
            lessonId: lesson_id,
            isForTutor: true,
          });
          await sendEmail({ to: supportEmail, ...email }).catch((err) =>
            console.error("[notify] Support email failed:", err)
          );
        }
        break;
      }

      case "lesson_canceled": {
        const { lesson_id, canceled_by_profile_id, reason, is_late_cancel } = payload;
        const { data: lesson } = await supabase
          .from("lessons")
          .select("id, starts_at, ends_at, booked_by, tutor_id, subjects(name), tutors(email_alias, profiles(full_name, user_id, time_zone))")
          .eq("id", lesson_id)
          .single();
        if (!lesson) break;

        const canceledBy = await getProfile(supabase, canceled_by_profile_id);
        const tutorData = lesson.tutors as unknown as { email_alias: string | null; profiles: { full_name: string; user_id: string; time_zone: string | null } };
        const subjectName = (lesson.subjects as unknown as { name: string })?.name ?? "Tutoring";
        const start = new Date(lesson.starts_at);
        const end = new Date(lesson.ends_at);
        const tutorTz = tutorData.profiles.time_zone;

        const fromTutor = tutorFromAddress(tutorData.email_alias, tutorData.profiles.full_name);
        const isCanceledByTutor = canceled_by_profile_id !== lesson.booked_by;

        // Email the client
        const booker = await getProfile(supabase, lesson.booked_by);
        if (booker) {
          const bookerTz = booker.time_zone;
          const bookerEmail = await getUserEmail(supabase, booker.user_id);
          if (bookerEmail) {
            const email = lessonCanceledEmail({
              recipientName: booker.full_name,
              canceledByName: isCanceledByTutor
                ? (canceledBy?.full_name ?? "Your tutor")
                : "You",
              subject: subjectName,
              date: formatDate(start, bookerTz),
              time: formatTimeRange(start, end, bookerTz),
              reason,
              isLateCancel: is_late_cancel,
            });
            await sendEmail({ to: bookerEmail, from: fromTutor, ...email }).catch((err) =>
              console.error("[notify] Client cancel email failed:", err)
            );
          }
        }

        // Email the tutor
        const tutorEmail = await getUserEmail(supabase, tutorData.profiles.user_id);
        if (tutorEmail) {
          const email = lessonCanceledEmail({
            recipientName: tutorData.profiles.full_name,
            canceledByName: isCanceledByTutor
              ? "You"
              : (canceledBy?.full_name ?? "A student"),
            subject: subjectName,
            date: formatDate(start, tutorTz),
            time: formatTimeRange(start, end, tutorTz),
            reason,
            isLateCancel: is_late_cancel,
          });
          await sendEmail({ to: tutorEmail, ...email }).catch((err) =>
            console.error("[notify] Tutor cancel email failed:", err)
          );
        }

        // SMS the tutor (if canceled by client)
        if (!isCanceledByTutor) {
          await notifySMS(supabase, tutorData.profiles.user_id,
            `Lesson canceled: ${canceledBy?.full_name ?? "A student"} - ${subjectName} on ${formatDate(start, tutorTz)} at ${formatTimeRange(start, end, tutorTz)}`);
        }

        // SMS the client (if canceled by tutor)
        if (isCanceledByTutor && booker) {
          await notifySMS(supabase, booker.user_id,
            `Lesson canceled: ${subjectName} with ${tutorData.profiles.full_name} on ${formatDate(start, booker.time_zone)} at ${formatTimeRange(start, end, booker.time_zone)}`);
        }
        break;
      }

      case "lesson_changed": {
        const { lesson_id, changed_by_profile_id, change_description } = payload;
        const { data: lesson } = await supabase
          .from("lessons")
          .select("id, starts_at, ends_at, booked_by, tutor_id, subjects(name), tutors(email_alias, profiles(full_name, user_id, time_zone))")
          .eq("id", lesson_id)
          .single();
        if (!lesson) break;

        const changedBy = await getProfile(supabase, changed_by_profile_id);
        const tutorData = lesson.tutors as unknown as { email_alias: string | null; profiles: { full_name: string; user_id: string; time_zone: string | null } };
        const subjectName = (lesson.subjects as unknown as { name: string })?.name ?? "Tutoring";
        const start = new Date(lesson.starts_at);
        const end = new Date(lesson.ends_at);
        const tutorTz = tutorData.profiles.time_zone;

        const fromTutor = tutorFromAddress(tutorData.email_alias, tutorData.profiles.full_name);

        // Notify the other party
        const isChangedByTutor = changed_by_profile_id !== lesson.booked_by;

        if (isChangedByTutor) {
          // Tutor changed → email + SMS client
          const booker = await getProfile(supabase, lesson.booked_by);
          if (booker) {
            const bookerTz = booker.time_zone;
            const bookerEmail = await getUserEmail(supabase, booker.user_id);
            if (bookerEmail) {
              const email = lessonChangedEmail({
                recipientName: booker.full_name,
                changedByName: changedBy?.full_name ?? "Your tutor",
                subject: subjectName,
                date: formatDate(start, bookerTz),
                time: formatTimeRange(start, end, bookerTz),
                changeDescription: change_description,
                lessonId: lesson_id,
              });
              await sendEmail({ to: bookerEmail, from: fromTutor, ...email });
            }
            await notifySMS(supabase, booker.user_id,
              `Lesson rescheduled: ${subjectName} with ${tutorData.profiles.full_name} - now ${formatDate(start, bookerTz)} at ${formatTimeRange(start, end, bookerTz)}`);
          }
        } else {
          // Client changed → email + SMS tutor
          const tutorEmail = await getUserEmail(supabase, tutorData.profiles.user_id);
          if (tutorEmail) {
            const email = lessonChangedEmail({
              recipientName: tutorData.profiles.full_name,
              changedByName: changedBy?.full_name ?? "A student",
              subject: subjectName,
              date: formatDate(start, tutorTz),
              time: formatTimeRange(start, end, tutorTz),
              changeDescription: change_description,
              lessonId: lesson_id,
            });
            await sendEmail({ to: tutorEmail, ...email });
          }
          await notifySMS(supabase, tutorData.profiles.user_id,
            `Lesson rescheduled: ${changedBy?.full_name ?? "A student"} - ${subjectName} now ${formatDate(start, tutorTz)} at ${formatTimeRange(start, end, tutorTz)}`);
        }
        break;
      }

      case "new_message": {
        const { conversation_id, sender_profile_id, content } = payload;

        const { data: conv } = await supabase
          .from("conversations")
          .select("id, account_holder_id, tutor_id, tutors(email_alias, profiles(full_name, user_id))")
          .eq("id", conversation_id)
          .single();
        if (!conv) break;

        const sender = await getProfile(supabase, sender_profile_id);
        const tutorData = conv.tutors as unknown as { email_alias: string | null; profiles: { full_name: string; user_id: string } };

        const client = await getProfile(supabase, conv.account_holder_id as string);
        const fromTutor = tutorFromAddress(tutorData.email_alias, tutorData.profiles.full_name);
        const senderName = sender?.full_name ?? "Someone";

        // Notify the tutor (if message is from client)
        const isSentByClient = sender_profile_id === conv.account_holder_id;
        const tutorEmail = await getUserEmail(supabase, tutorData.profiles.user_id);
        if (tutorEmail) {
          const email = newMessageEmail({
            recipientName: tutorData.profiles.full_name,
            senderName: isSentByClient ? senderName : "You",
            preview: content,
            conversationId: conversation_id,
          });
          await sendEmail({ to: tutorEmail, ...email });
        }
        if (isSentByClient) {
          await notifySMS(supabase, tutorData.profiles.user_id,
            `New message from ${senderName}: ${content.length > 100 ? content.slice(0, 100) + "…" : content}`);
        }

        // Notify the client (if message is from tutor)
        if (client) {
          const clientEmail = await getUserEmail(supabase, client.user_id);
          if (clientEmail) {
            const email = newMessageEmail({
              recipientName: client.full_name,
              senderName: !isSentByClient ? senderName : "You",
              preview: content,
              conversationId: conversation_id,
            });
            await sendEmail({ to: clientEmail, from: fromTutor, ...email });
          }
          if (!isSentByClient) {
            await notifySMS(supabase, client.user_id,
              `New message from ${senderName}: ${content.length > 100 ? content.slice(0, 100) + "…" : content}`);
          }
        }
        break;
      }
    }
  } catch (err) {
    console.error("[notify] Error:", err);
  }

  return NextResponse.json({ ok: true });
}

// --- Helpers ---

async function getProfile(supabase: ReturnType<typeof createServiceClient>, profileId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, user_id, time_zone")
    .eq("id", profileId)
    .single();
  return data;
}

async function getUserEmail(supabase: ReturnType<typeof createServiceClient>, userId: string) {
  const { data } = await supabase.auth.admin.getUserById(userId);
  return data?.user?.email ?? null;
}

function formatDate(d: Date, tz?: string | null) {
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(tz ? { timeZone: tz } : {}),
  });
}

function formatTimeRange(start: Date, end: Date, tz?: string | null) {
  const opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", timeZoneName: "short" };
  if (tz) opts.timeZone = tz;
  const fmt = (d: Date) => d.toLocaleTimeString("en-US", opts);
  return `${fmt(start)} – ${fmt(end)}`;
}

async function notifySMS(supabase: ReturnType<typeof createServiceClient>, userId: string, message: string) {
  try {
    const { data } = await supabase
      .from("profiles")
      .select("phone, phone_carrier")
      .eq("user_id", userId)
      .single();
    if (data?.phone) {
      const sent = await sendSMS({
        phone: data.phone,
        message,
        carrier: data.phone_carrier ?? undefined,
      });
      console.log("[notify] SMS sent to", userId, ":", sent);
    }
  } catch (err) {
    console.error("[notify] SMS failed for", userId, ":", err);
  }
}
