import { NextResponse } from "next/server";
import { getStripeMode, getStripePublishableKey } from "@/lib/stripe";

/**
 * GET /api/stripe/mode
 * Returns the current Stripe mode and publishable key.
 * No auth required — publishable keys are safe to expose.
 */
export async function GET() {
  const mode = await getStripeMode();
  const publishableKey = await getStripePublishableKey();

  return NextResponse.json({ mode, publishableKey });
}
