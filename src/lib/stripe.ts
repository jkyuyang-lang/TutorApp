import Stripe from "stripe";
import { createServiceClient } from "@/lib/supabase/admin";

const API_VERSION = "2026-09-30.endive" as const;

// Cached instances to avoid recreating on every call
let testStripe: Stripe | null = null;
let liveStripe: Stripe | null = null;

function getTestStripe(): Stripe {
  if (!testStripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    testStripe = new Stripe(key, { apiVersion: API_VERSION, typescript: true });
  }
  return testStripe;
}

function getLiveStripe(): Stripe {
  if (!liveStripe) {
    const key = process.env.STRIPE_LIVE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_LIVE_SECRET_KEY is not set");
    liveStripe = new Stripe(key, { apiVersion: API_VERSION, typescript: true });
  }
  return liveStripe;
}

/**
 * Get the current Stripe mode from app_settings.
 * Returns "test" or "live". Defaults to "test".
 */
export async function getStripeMode(): Promise<"test" | "live"> {
  try {
    const supabase = createServiceClient();
    const { data } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", "stripe_mode")
      .single();
    if (data?.value === "live") return "live";
  } catch {}
  return "test";
}

/**
 * Get the Stripe instance for the current mode (reads from app_settings).
 * Use this for all API routes that need Stripe.
 */
export async function getStripe(): Promise<Stripe> {
  const mode = await getStripeMode();
  return mode === "live" ? getLiveStripe() : getTestStripe();
}

/**
 * Get the publishable key for the current mode.
 */
export async function getStripePublishableKey(): Promise<string> {
  const mode = await getStripeMode();
  if (mode === "live") {
    return process.env.STRIPE_LIVE_PUBLISHABLE_KEY || "";
  }
  return process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";
}

/**
 * Get the webhook secret for the current mode.
 */
export async function getStripeWebhookSecret(): Promise<string | undefined> {
  const mode = await getStripeMode();
  if (mode === "live") {
    return process.env.STRIPE_LIVE_WEBHOOK_SECRET;
  }
  return process.env.STRIPE_WEBHOOK_SECRET;
}

/**
 * Get the profile column name for Stripe customer ID based on current mode.
 */
export async function getStripeCustomerIdField(): Promise<"stripe_customer_id" | "stripe_live_customer_id"> {
  const mode = await getStripeMode();
  return mode === "live" ? "stripe_live_customer_id" : "stripe_customer_id";
}

/**
 * Legacy default export — uses test keys.
 * Prefer getStripe() for mode-aware usage.
 */
export const stripe = getTestStripe();
