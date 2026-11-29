import { HomeClient } from "@/components/HomeClient";
import { isAiConfigured } from "@/lib/ai";
import { isSupabaseServerConfigured } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <HomeClient
      storageMode={isSupabaseServerConfigured() ? "supabase" : "local"}
      aiConfigured={isAiConfigured()}
    />
  );
}
