import type { Metadata } from "next";
import { JsonLd } from "@/components/JsonLd";
import { TermsClient } from "@/components/TermsClient";
import { LEGAL_EFFECTIVE_DATE, SITE_NAME, getSiteUrl } from "@/lib/site";
import { buildLegalPageJsonLd } from "@/lib/structured-data";

const TERMS_DESCRIPTION =
  "Popflock Terms of Service: rules for pop-up flocks, guest and account usage, user content ownership, AI Agent API guidelines, AI Recaps, and Popflock Pro subscriptions.";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: TERMS_DESCRIPTION,
  alternates: {
    canonical: "/terms",
  },
  openGraph: {
    title: `Terms of Service | ${SITE_NAME}`,
    description: TERMS_DESCRIPTION,
    url: "/terms",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: `Terms of Service | ${SITE_NAME}`,
    description: TERMS_DESCRIPTION,
  },
};

export default function TermsPage() {
  const jsonLd = buildLegalPageJsonLd(getSiteUrl(), {
    slug: "terms",
    name: "Terms of Service",
    description: TERMS_DESCRIPTION,
    dateModified: LEGAL_EFFECTIVE_DATE,
  });

  return (
    <>
      <JsonLd data={jsonLd} />
      <TermsClient />
    </>
  );
}
