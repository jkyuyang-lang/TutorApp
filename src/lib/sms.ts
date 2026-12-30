export { CARRIER_OPTIONS } from "./carriers";

function formatE164(phone: string): string {
  const digits = phone.replace(/\D/g, "").replace(/^1/, "");
  if (digits.length !== 10) throw new Error(`Invalid US phone: ${phone}`);
  return `+1${digits}`;
}

/**
 * Send an SMS via Twilio.
 * Requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER env vars.
 *
 * Falls back to email-to-SMS carrier gateway via nodemailer if Twilio is not configured.
 */
export async function sendSMS({
  phone,
  message,
  carrier,
}: {
  phone: string;
  message: string;
  carrier?: string;
}): Promise<boolean> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_FROM_NUMBER;

  // Primary: Twilio (disabled — re-enable when ready to pay per-message fees)
  // if (accountSid && authToken && fromNumber) {
  //   const twilio = await import("twilio");
  //   const client = twilio.default(accountSid, authToken);
  //   await client.messages.create({
  //     body: message,
  //     from: fromNumber,
  //     to: formatE164(phone),
  //   });
  //   return true;
  // }

  // Fallback: email-to-SMS carrier gateway (disabled — unreliable, many carriers block these)
  // Re-enable Twilio above when ready to pay per-message fees.
  return false;
}
