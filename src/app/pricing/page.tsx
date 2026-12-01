import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { PricingClient } from "@/components/PricingClient";
import { SITE_NAME, getSiteUrl } from "@/lib/site";
import { getProPriceDisplay, isStripeConfigured } from "@/lib/stripe";
import { buildPricingJsonLd, parsePriceNumber } from "@/lib/structured-data";

export const dynamic = "force-dynamic";

const PRICING_TITLE = "Pricing — Free & Pro Pop-Up Group Rooms";
const PRICING_SOCIAL_TITLE = `${PRICING_TITLE} | ${SITE_NAME}`;
const PRICING_DESCRIPTION =
  "Free forever for 24-hour pop-up group rooms and 10 AI Recaps per room. Upgrade to Popflock Pro for 30-day or Permanent rooms and unlimited AI Recaps.";

export const metadata: Metadata = {
  title: PRICING_TITLE,
  description: PRICING_DESCRIPTION,
  alternates: {
    canonical: "/pricing",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    alternateLocale: ["zh_CN"],
    url: "/pricing",
    siteName: SITE_NAME,
    title: PRICING_SOCIAL_TITLE,
    description: PRICING_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: PRICING_SOCIAL_TITLE,
    description: PRICING_DESCRIPTION,
  },
};

export default async function PricingPage() {
  const [proPrice, billingConfigured] = await Promise.all([
    getProPriceDisplay(),
    Promise.resolve(isStripeConfigured()),
  ]);

  const pricingJsonLd = buildPricingJsonLd(getSiteUrl(), {
    proPrice: parsePriceNumber(
      proPrice?.formattedAmount ?? process.env.NEXT_PUBLIC_PRO_PRICE_LABEL
    ),
    proCurrency: proPrice?.currency,
  });

  return (
    <>
      <JsonLd data={pricingJsonLd} id="popflock-pricing-jsonld" />
      <PricingClient
        proPrice={proPrice}
        serverBillingConfigured={billingConfigured}
      />
    </>
  );
}
