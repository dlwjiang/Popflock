import type { Metadata } from "next";
import { FlockDemoClient } from "@/components/FlockDemoClient";
import { SITE_NAME } from "@/lib/site";

const FLOCK_DEMO_DESCRIPTION =
  "Interactive mock live feed for testing Popflock's Flock Mode under calm, busy, and storm-level crowd activity.";

export const metadata: Metadata = {
  title: "Flock Mode Live Mock",
  description: FLOCK_DEMO_DESCRIPTION,
  robots: {
    index: false,
    follow: true,
  },
  openGraph: {
    title: `Flock Mode Live Mock | ${SITE_NAME}`,
    description: FLOCK_DEMO_DESCRIPTION,
    url: "/flockDemo",
    type: "website",
  },
};

export default function FlockDemoPage() {
  return <FlockDemoClient />;
}
