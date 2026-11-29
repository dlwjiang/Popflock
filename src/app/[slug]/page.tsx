import { notFound, redirect } from "next/navigation";
import { CacheRoom } from "@/components/CacheRoom";
import { isValidSlug, normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

export default async function CacheSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    notFound();
  }

  const normalized = normalizeSlug(decoded);

  if (!isValidSlug(normalized)) {
    notFound();
  }

  if (rawSlug !== normalized) {
    redirect(`/${normalized}`);
  }

  return <CacheRoom slug={normalized} />;
}
