"use client";

import { useEffect } from "react";

let lastLoggedMessage: string | null = null;

export function AgentConsoleHint({ message }: { message: string }) {
  useEffect(() => {
    if (lastLoggedMessage === message) return;
    lastLoggedMessage = message;
    console.info(`[Popflock] ${message}`);
  }, [message]);

  return null;
}
