import {
  FREE_AI_CALLS_PER_FLOCK,
  FREE_MAX_TTL_HOURS,
  PRO_MAX_TTL_HOURS,
} from "./plans";
import {
  LANDING_FAQS,
  POPFLOCK_DEFINITION,
  POPFLOCK_FEATURE_LIST,
  PRICING_FAQS,
  type FaqItem,
} from "./seo-content";

export interface StructuredDataOptions {
  proPrice?: number;
  proCurrency?: string;
}

const PRO_MAX_DAYS = Math.round(PRO_MAX_TTL_HOURS / 24);

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

/**
 * Extracts a numeric price from a formatted currency label (e.g. "$5" -> 5)
 * without requiring callers to import Stripe helpers.
 */
export function parsePriceNumber(formatted?: string | null): number | undefined {
  if (!formatted) return undefined;
  const match = formatted.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function buildOffers(origin: string, options?: StructuredDataOptions) {
  const currency = (options?.proCurrency || "USD").toUpperCase();
  const pricingUrl = `${origin}/pricing`;

  const freeOffer: Record<string, unknown> = {
    "@type": "Offer",
    name: "Popflock Free",
    price: "0",
    priceCurrency: currency,
    availability: "https://schema.org/InStock",
    url: pricingUrl,
    description: `Instant no-signup two-word flocks up to ${FREE_MAX_TTL_HOURS} hours with unlimited participants, polls, screenshots, Agent API access, and ${FREE_AI_CALLS_PER_FLOCK} free AI Recaps per flock.`,
  };

  const proOffer: Record<string, unknown> = {
    "@type": "Offer",
    name: "Popflock Pro",
    priceCurrency: currency,
    availability: "https://schema.org/InStock",
    url: pricingUrl,
    description: `Multi-day flocks up to ${PRO_MAX_DAYS} days, Permanent rooms, anytime flock reopening, account-synced host controls, and unlimited AI Recaps.`,
  };

  if (
    typeof options?.proPrice === "number" &&
    Number.isFinite(options.proPrice) &&
    options.proPrice >= 0
  ) {
    proOffer.price = String(options.proPrice);
  }

  return [freeOffer, proOffer];
}

function buildWebApplicationNode(
  origin: string,
  options?: StructuredDataOptions
) {
  return {
    "@type": "WebApplication",
    "@id": `${origin}/#app`,
    name: "Popflock",
    url: origin,
    description: POPFLOCK_DEFINITION.en,
    applicationCategory: "CommunicationApplication",
    operatingSystem: "All",
    browserRequirements: "Requires JavaScript. Modern web browser.",
    inLanguage: ["en", "zh-Hans"],
    publisher: { "@id": `${origin}/#organization` },
    featureList: [...POPFLOCK_FEATURE_LIST],
    offers: buildOffers(origin, options),
  };
}

function buildFaqPageNode(id: string, faqs: readonly FaqItem[]) {
  return {
    "@type": "FAQPage",
    "@id": id,
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q.en,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a.en,
      },
    })),
  };
}

/**
 * Builds the schema.org `@graph` JSON-LD for Popflock's home page (`/`).
 * Deliberately omits deprecated `SearchAction` and any unverified `AggregateRating`.
 */
export function buildHomeJsonLd(
  origin: string,
  options?: StructuredDataOptions
): Record<string, unknown> {
  const cleanOrigin = normalizeOrigin(origin);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${cleanOrigin}/#organization`,
        name: "Popflock",
        url: cleanOrigin,
        logo: {
          "@type": "ImageObject",
          url: `${cleanOrigin}/icon.svg`,
        },
        description: POPFLOCK_DEFINITION.en,
        parentOrganization: {
          "@type": "Organization",
          name: "Theory A LLC",
          url: "https://www.theory-a.com",
        },
      },
      {
        "@type": "WebSite",
        "@id": `${cleanOrigin}/#website`,
        name: "Popflock",
        url: cleanOrigin,
        inLanguage: ["en", "zh-Hans"],
        publisher: { "@id": `${cleanOrigin}/#organization` },
      },
      buildWebApplicationNode(cleanOrigin, options),
      buildFaqPageNode(`${cleanOrigin}/#faq`, LANDING_FAQS),
    ],
  };
}

/**
 * Builds the schema.org `@graph` JSON-LD for Popflock's pricing page (`/pricing`).
 */
export function buildPricingJsonLd(
  origin: string,
  options?: StructuredDataOptions
): Record<string, unknown> {
  const cleanOrigin = normalizeOrigin(origin);
  const pricingUrl = `${cleanOrigin}/pricing`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${pricingUrl}#webpage`,
        url: pricingUrl,
        name: "Pricing — Popflock",
        description: `Free for fast ${FREE_MAX_TTL_HOURS}-hour flocks and ${FREE_AI_CALLS_PER_FLOCK} AI Recaps per room. Upgrade to Popflock Pro for multi-day flocks up to ${PRO_MAX_DAYS} days, Permanent rooms, and unlimited AI Recaps.`,
        inLanguage: ["en", "zh-Hans"],
        isPartOf: { "@id": `${cleanOrigin}/#website` },
        breadcrumb: { "@id": `${pricingUrl}#breadcrumb` },
        mainEntity: { "@id": `${cleanOrigin}/#app` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${pricingUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${cleanOrigin}/`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Pricing",
            item: pricingUrl,
          },
        ],
      },
      buildWebApplicationNode(cleanOrigin, options),
      buildFaqPageNode(`${pricingUrl}#faq`, PRICING_FAQS),
    ],
  };
}

/**
 * Builds schema.org `@graph` JSON-LD for legal pages (`/privacy`, `/terms`).
 */
export function buildLegalPageJsonLd(
  origin: string,
  page: {
    slug: "privacy" | "terms";
    name: string;
    description: string;
    dateModified: string;
  }
): Record<string, unknown> {
  const cleanOrigin = normalizeOrigin(origin);
  const pageUrl = `${cleanOrigin}/${page.slug}`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${pageUrl}#webpage`,
        url: pageUrl,
        name: `${page.name} — Popflock`,
        description: page.description,
        dateModified: page.dateModified,
        inLanguage: ["en", "zh-Hans"],
        isPartOf: { "@id": `${cleanOrigin}/#website` },
        breadcrumb: { "@id": `${pageUrl}#breadcrumb` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${pageUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${cleanOrigin}/`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: page.name,
            item: pageUrl,
          },
        ],
      },
    ],
  };
}
