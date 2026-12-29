import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

export async function POST() {
  // Auth check — only tutors and superadmins
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("user_id", user.id)
    .single();
  if (!profile || !["tutor", "superadmin"].includes(profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const host = process.env.IMAP_HOST ?? "imappro.zoho.com";
  const port = Number(process.env.IMAP_PORT ?? "993");
  const imapUser = process.env.SMTP_USER;
  const imapPass = process.env.SMTP_PASS;

  if (!imapUser || !imapPass) {
    return NextResponse.json({ error: "IMAP credentials not configured" }, { status: 500 });
  }

  const admin = createServiceClient();
  let synced = 0;

  const client = new ImapFlow({
    host,
    port,
    secure: true,
    auth: { user: imapUser, pass: imapPass },
    logger: false,
  });

  try {
    await client.connect();

    // Track processed Message-IDs across folders to avoid duplicates
    const processedMessageIds = new Set<string>();

    // Scan INBOX (incoming replies), Sent (Zoho-composed replies), Trash (moved emails)
    const foldersToScan: { folder: string; defaultSenderType: "inquirer" | "tutor" }[] = [
      { folder: "INBOX", defaultSenderType: "inquirer" },
      { folder: "Sent", defaultSenderType: "tutor" },
      { folder: "Trash", defaultSenderType: "inquirer" },
    ];

    for (const { folder, defaultSenderType } of foldersToScan) {
      let lock;
      try {
        lock = await client.getMailboxLock(folder);
      } catch {
        if (folder === "Sent") {
          try { lock = await client.getMailboxLock("Sent Mail"); } catch {
            try { lock = await client.getMailboxLock("INBOX.Sent"); } catch {
              console.log("[sync-replies] Could not open Sent folder, skipping");
              continue;
            }
          }
        } else {
          continue;
        }
      }

      try {
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const uids = await client.search({ since }, { uid: true });
        if (!uids || uids.length === 0) {
          console.log(`[sync-replies] No emails found in ${folder}`);
        } else {
          console.log(`[sync-replies] Found ${uids.length} emails in ${folder}`);
          const uidRange = (uids as number[]).join(",");
          const messages = client.fetch(
            uidRange,
            { source: true, envelope: true, uid: true },
            { uid: true }
          );

          for await (const msg of messages) {
            const subject = msg.envelope?.subject ?? "";
            const idMatch = subject.match(/\[#([a-f0-9]{8})\]/i);
            if (!idMatch) continue;

            // Only process reply emails, skip original notifications
            if (!/^Re:/i.test(subject)) continue;

            if (!msg.source) continue;
            const parsed = await simpleParser(msg.source as Buffer);

            // Skip if we already processed this exact email in another folder
            const messageId = parsed.messageId ?? "";
            if (messageId && processedMessageIds.has(messageId)) continue;
            if (messageId) processedMessageIds.add(messageId);

            const shortId = idMatch[1];
            const senderEmail = parsed.from?.value?.[0]?.address ?? "";
            const senderName = parsed.from?.value?.[0]?.name || senderEmail;
            const isFromUs = senderEmail.toLowerCase() === imapUser.toLowerCase();
            const senderType = isFromUs ? "tutor" : defaultSenderType;

            // Find matching inquiry
            const { data: inquiries } = await admin
              .from("inquiries")
              .select("id, email")
              .gte("id", `${shortId}-0000-0000-0000-000000000000`)
              .lt("id", `${shortId}-ffff-ffff-ffff-ffffffffffff`);

            if (!inquiries || inquiries.length === 0) continue;
            const inquiry = inquiries[0];

            // Extract the reply content — use HTML if available, fall back to text
            let content = "";
            const htmlBody = typeof parsed.html === "string" ? parsed.html : "";

            if (htmlBody) {
              // Extract just the reply portion from HTML
              content = extractHtmlReply(htmlBody);
            }

            // Fall back to plain text if HTML extraction yielded nothing
            if (!content) {
              content = extractTextReply(parsed.text ?? "");
            }

            if (!content) continue;

            // Dedup: check by Message-ID header stored in content, or by timestamp+sender
            const emailDate = parsed.date ?? new Date();
            const windowStart = new Date(emailDate.getTime() - 2 * 60 * 1000).toISOString();
            const windowEnd = new Date(emailDate.getTime() + 2 * 60 * 1000).toISOString();

            // Check by content match
            const { data: byContent } = await admin
              .from("inquiry_messages")
              .select("id")
              .eq("inquiry_id", inquiry.id)
              .eq("sender_type", senderType)
              .eq("content", content)
              .limit(1);
            if (byContent && byContent.length > 0) continue;

            // Check by timestamp window (catches app-sent replies with different formatting)
            const { data: byTime } = await admin
              .from("inquiry_messages")
              .select("id")
              .eq("inquiry_id", inquiry.id)
              .eq("sender_type", senderType)
              .gte("created_at", windowStart)
              .lte("created_at", windowEnd)
              .limit(1);
            if (byTime && byTime.length > 0) continue;

            // Insert new message
            await admin.from("inquiry_messages").insert({
              inquiry_id: inquiry.id,
              sender_type: senderType,
              sender_name: isFromUs ? "Support" : senderName,
              content,
              created_at: emailDate.toISOString(),
            });

            if (senderType === "inquirer") {
              await admin
                .from("inquiries")
                .update({ status: "new" })
                .eq("id", inquiry.id);
            }

            synced++;
            console.log(`[sync-replies] Synced ${senderType} reply for inquiry ${inquiry.id.slice(0, 8)} from ${folder}`);
          }
        }
      } finally {
        lock.release();
      }
    }

    await client.logout();
  } catch (err) {
    console.error("[sync-replies] IMAP error:", err);
    return NextResponse.json({ error: "Failed to sync replies" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, synced });
}

/** Strip quoted content from plain text email reply */
function extractTextReply(text: string): string {
  let t = text;
  // Remove lines starting with >
  t = t.split("\n").filter((line: string) => !line.startsWith(">")).join("\n").trim();
  // Remove "On ... wrote:" and everything after
  t = t.replace(/\n*On .+wrote:[\s\S]*$/m, "").trim();
  // Remove signature blocks (-- \n...)
  t = t.replace(/\n--\s*\n[\s\S]*$/, "").trim();
  // Remove Zoho inline quoted replies (From: ... To: ...)
  t = t.replace(/\n*From:\s+.+\nTo:\s+.+\n[\s\S]*$/m, "").trim();
  // Remove TutoringHive signature block
  t = t.replace(/\n*Tutoring Hive Support[\s\S]*$/m, "").trim();
  // Remove standalone mailto/https lines
  t = t.replace(/\n*(?:mailto:|https?:\/\/)\S+\s*$/m, "").trim();
  // Remove forwarded message blocks
  t = t.replace(/\n*-{2,}\s*(?:Original|Forwarded)[\s\S]*$/m, "").trim();
  return t;
}

/** Extract reply portion from HTML email, preserving formatting */
function extractHtmlReply(html: string): string {
  // Remove everything after common quote markers in HTML
  let h = html;

  // Remove Yahoo quoted section (div with yahoo_quoted class/id)
  h = h.replace(/<div[^>]*(?:yahoo_quoted|yahoo-quoted)[^>]*>[\s\S]*$/i, "").trim();

  // Remove blockquote elements (Gmail/Yahoo quoted replies)
  h = h.replace(/<blockquote[\s\S]*$/i, "").trim();

  // Remove Gmail quoted section (div with gmail_quote class)
  h = h.replace(/<div[^>]*gmail_quote[^>]*>[\s\S]*$/i, "").trim();

  // Remove "On ... wrote:" div and everything after
  h = h.replace(/<div[^>]*>On .+wrote:[\s\S]*$/i, "").trim();

  // Remove Zoho quoted section (div with "From:" header)
  h = h.replace(/<div[^>]*>\s*From:\s+[\s\S]*$/i, "").trim();

  // Remove Zoho signature block (data-sigid attribute)
  h = h.replace(/<div[^>]*data-sigid[^>]*>[\s\S]*$/i, "").trim();

  // Remove hr tags and everything after (common reply separator)
  h = h.replace(/<hr[\s\S]*$/i, "").trim();

  // Remove TutoringHive signature block
  h = h.replace(/Tutoring Hive Support[\s\S]*$/i, "").trim();

  // Remove forwarded message markers
  h = h.replace(/-{2,}\s*(?:Original|Forwarded)[\s\S]*$/i, "").trim();

  // Clean up: strip outer HTML wrapper tags, keep inner formatting
  // Remove <html>, <head>, <body> wrappers
  h = h.replace(/<\/?(?:html|head|body|meta|title|style)[^>]*>/gi, "").trim();
  // Remove style blocks
  h = h.replace(/<style[\s\S]*?<\/style>/gi, "").trim();

  // Convert to clean HTML fragment — keep <p>, <br>, <b>, <i>, <a>, <div>, <span>, <ul>, <li>
  // Strip everything else
  h = h.replace(/<(?!\/?(?:p|br|b|i|strong|em|a|div|span|ul|ol|li|h[1-6])[ >/])[^>]+>/gi, "").trim();

  // Clean up empty tags and excessive whitespace
  h = h.replace(/(<(?:p|div|span)[^>]*>)\s*(<\/(?:p|div|span)>)/gi, "").trim();
  h = h.replace(/\n{3,}/g, "\n\n").trim();

  // If result is very short or empty, return empty to fall back to text
  if (h.length < 2) return "";

  return h;
}
