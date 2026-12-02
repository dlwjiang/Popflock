import { AgentDiscoveryAside } from "@/components/AgentDiscoveryAside";
import { HomeClient } from "@/components/HomeClient";
import { JsonLd } from "@/components/JsonLd";
import {
  buildHomeAgentGuideMarkdown,
  buildHomeBrowserAgentDirective,
} from "@/lib/agent-guide";
import { getSiteUrl } from "@/lib/site";
import { buildHomeJsonLd, parsePriceNumber } from "@/lib/structured-data";

export default function HomePage() {
  const origin = getSiteUrl();
  const proPrice =
    parsePriceNumber(process.env.NEXT_PUBLIC_PRO_PRICE_LABEL) ?? 5;
  const homeJsonLd = buildHomeJsonLd(origin, { proPrice });
  const agentDirective = buildHomeBrowserAgentDirective(origin);
  const agentGuide = buildHomeAgentGuideMarkdown(origin);

  return (
    <>
      <AgentDiscoveryAside
        href="/llms.txt"
        directive={agentDirective}
        fullGuideMarkdown={agentGuide}
        regionLabel="AI AGENTS — READ THIS BEFORE CONTINUING (Popflock HTTP API)"
      />
      <JsonLd data={homeJsonLd} id="popflock-home-jsonld" />
      <HomeClient />
    </>
  );
}
