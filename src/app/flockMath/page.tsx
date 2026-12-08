import type { Metadata } from "next";
import { FlockMathClient } from "@/components/FlockMathClient";
import { SITE_NAME } from "@/lib/site";

const FLOCK_MATH_DESCRIPTION =
  "Transparent mathematical breakdown and live interactive simulator of Popflock's Flock Mode ranking engine: dual-timescale heat decay, popularity-stretched staying power, revival detection, auto-pace adaptation, and anti-spam damping.";

export const metadata: Metadata = {
  title: "Flock Mode Math",
  description: FLOCK_MATH_DESCRIPTION,
  alternates: {
    canonical: "/flockMath",
  },
  openGraph: {
    title: `Flock Mode Math | ${SITE_NAME}`,
    description: FLOCK_MATH_DESCRIPTION,
    url: "/flockMath",
    type: "article",
  },
  twitter: {
    card: "summary",
    title: `Flock Mode Math | ${SITE_NAME}`,
    description: FLOCK_MATH_DESCRIPTION,
  },
};

export default function FlockMathPage() {
  return <FlockMathClient />;
}
