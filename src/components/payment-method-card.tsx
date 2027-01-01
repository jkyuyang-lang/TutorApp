"use client";

import { useCallback, useEffect, useState } from "react";
import { loadStripe } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { CollapsibleCard } from "@/components/collapsible-card";
import { CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Trash2, Plus, CreditCard } from "lucide-react";

const stripePromise = fetch("/api/stripe/mode")
  .then((r) => r.json())
  .then((d) => loadStripe(d.publishableKey))
  .catch(() => loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!));

interface SavedMethod {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

function brandLabel(brand: string) {
  const brands: Record<string, string> = {
    visa: "Visa",
    mastercard: "Mastercard",
    amex: "Amex",
    discover: "Discover",
    diners: "Diners Club",
    jcb: "JCB",
    unionpay: "UnionPay",
  };
  return brands[brand] || brand.charAt(0).toUpperCase() + brand.slice(1);
}

function SetupForm({
  onSuccess,
  onCancel,
}: {
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;

    setSaving(true);
    setError(null);

    const { error: setupError } = await stripe.confirmSetup({
      elements,
      confirmParams: {
        return_url: window.location.href,
      },
      redirect: "if_required",
    });

    if (setupError) {
      setError(setupError.message ?? "Failed to save card.");
      setSaving(false);
    } else {
      setSaved(true);
      onSuccess();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 relative">
      {saving && (
        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-lg bg-white/80">
          <p className="text-sm text-muted-foreground">
            {saved ? "Saving payment method..." : "Processing..."}
          </p>
        </div>
      )}
      <PaymentElement
        options={{
          layout: "tabs",
        }}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={saving || !stripe}>
          {saving ? "Saving..." : "Save card"}
        </Button>
      </div>
    </form>
  );
}

export function PaymentMethodCard({ sectionId }: { sectionId?: string }) {
  const [methods, setMethods] = useState<SavedMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const loadMethods = useCallback(async () => {
    const res = await fetch("/api/payment-methods");
    if (res.ok) {
      const data = await res.json();
      setMethods(data.paymentMethods);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadMethods();
  }, [loadMethods]);

  async function startAdding() {
    setAdding(true);
    try {
      const res = await fetch("/api/payment-methods", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setClientSecret(data.clientSecret);
      } else {
        setAdding(false);
      }
    } catch {
      setAdding(false);
    }
  }

  async function handleSuccess() {
    // Keep the form area visible (shows "Saving payment method..." via SetupForm)
    // Poll until Stripe finishes attaching the payment method
    const prevCount = methods.length;
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const res = await fetch("/api/payment-methods");
      if (res.ok) {
        const data = await res.json();
        if (data.paymentMethods.length > prevCount) {
          setMethods(data.paymentMethods);
          setAdding(false);
          setClientSecret(null);
          return;
        }
      }
    }
    // Fallback: load whatever we have and close the form
    await loadMethods();
    setAdding(false);
    setClientSecret(null);
  }

  function handleCancel() {
    setAdding(false);
    setClientSecret(null);
  }

  async function removeMethod(id: string) {
    setDeleting(id);
    await fetch("/api/payment-methods", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentMethodId: id }),
    });
    setDeleting(null);
    await loadMethods();
  }

  return (
    <CollapsibleCard
      id={sectionId}
      title="Payment method"
      description="Manage your saved payment methods."
      defaultOpen
    >
      <CardContent className="space-y-4">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading...</p>
        ) : (
          <>
            {methods.length === 0 && !adding && (
              <p className="text-sm text-muted-foreground">
                No saved payment methods. Add a card to speed up future
                bookings.
              </p>
            )}

            {methods.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-lg border px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <CreditCard className="size-5 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">
                      {brandLabel(m.brand)} •••• {m.last4}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Expires {String(m.exp_month).padStart(2, "0")}/
                      {m.exp_year}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                  disabled={deleting === m.id}
                  onClick={() => removeMethod(m.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}

            {adding && clientSecret ? (
              <Elements
                stripe={stripePromise}
                options={{
                  clientSecret,
                  appearance: { theme: "stripe" },
                }}
              >
                <SetupForm
                  onSuccess={handleSuccess}
                  onCancel={handleCancel}
                />
              </Elements>
            ) : (
              !adding && (
                <button
                  type="button"
                  onClick={startAdding}
                  className="w-full rounded-lg border-2 border-dashed border-muted p-4 text-sm text-muted-foreground hover:border-gold-400/30 hover:text-foreground transition-colors flex items-center justify-center gap-2"
                >
                  <Plus className="size-4" />
                  Add a payment method
                </button>
              )
            )}

            {adding && !clientSecret && (
              <p className="text-sm text-muted-foreground text-center py-4">
                Loading payment form...
              </p>
            )}
          </>
        )}
      </CardContent>
    </CollapsibleCard>
  );
}
