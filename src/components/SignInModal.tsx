"use client";

import React from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/lib/auth-context";

const SignInModalDialog = dynamic(
  () => import("./SignInModalDialog").then((m) => m.SignInModalDialog),
  { ssr: false }
);

export function SignInModal() {
  const { signInModalOpen, user } = useAuth();
  if (!signInModalOpen || user) return null;
  return <SignInModalDialog />;
}
