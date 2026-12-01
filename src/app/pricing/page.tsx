import type { Metadata } from "next";
import { PricingClient } from "@/components/PricingClient";
import { getProPriceDisplay, isStripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing — Popflock",
  description:
    "Free for fast 24-hour flocks and 10 AI Recaps per room. Upgrade to Popflock Pro for multi-day flocks up to 30 days and unlimited AI Recaps.",
};

export default async function PricingPage() {
  const [proPrice, billingConfigured] = await Promise.all([
    getProPriceDisplay(),
    Promise.resolve(isStripeConfigured()),
  ]);

  return (
    <PricingClient
      proPrice={proPrice}
      serverBillingConfigured={billingConfigured}
    />
  );
}
