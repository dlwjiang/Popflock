import type { Metadata } from "next";
import { PrivacyClient } from "@/components/PrivacyClient";
import { JsonLd } from "@/components/JsonLd";
import { LEGAL_EFFECTIVE_DATE, SITE_NAME, getSiteUrl } from "@/lib/site";
import { buildLegalPageJsonLd } from "@/lib/structured-data";

const PRIVACY_DESCRIPTION =
  "Popflock Privacy Policy and GDPR compliance guide: what data we collect, exact cookies and localStorage inventory, subprocessors, international transfers, and self-service data export and account erasure.";

export const metadata: Metadata = {
  title: "Privacy Policy & GDPR",
  description: PRIVACY_DESCRIPTION,
  alternates: {
    canonical: "/privacy",
  },
  openGraph: {
    title: `Privacy Policy & GDPR | ${SITE_NAME}`,
    description: PRIVACY_DESCRIPTION,
    url: "/privacy",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: `Privacy Policy & GDPR | ${SITE_NAME}`,
    description: PRIVACY_DESCRIPTION,
  },
};

export default function PrivacyPage() {
  const jsonLd = buildLegalPageJsonLd(getSiteUrl(), {
    slug: "privacy",
    name: "Privacy Policy",
    description: PRIVACY_DESCRIPTION,
    dateModified: LEGAL_EFFECTIVE_DATE,
  });

  return (
    <>
      <JsonLd data={jsonLd} />
      <PrivacyClient />
    </>
  );
}
