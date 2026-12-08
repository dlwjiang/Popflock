"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/lib/auth-context";

const UpgradeModalDialog = dynamic(
  () => import("./UpgradeModalDialog").then((m) => m.UpgradeModalDialog),
  { ssr: false }
);

export function UpgradeModal() {
  const { upgradeModalOpen } = useAuth();
  if (!upgradeModalOpen) return null;
  return <UpgradeModalDialog />;
}
