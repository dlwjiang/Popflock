import { HomeClient } from "@/components/HomeClient";
import { JsonLd } from "@/components/JsonLd";
import { getSiteUrl } from "@/lib/site";
import { buildHomeJsonLd, parsePriceNumber } from "@/lib/structured-data";

export default function HomePage() {
  const proPrice =
    parsePriceNumber(process.env.NEXT_PUBLIC_PRO_PRICE_LABEL) ?? 5;
  const homeJsonLd = buildHomeJsonLd(getSiteUrl(), { proPrice });

  return (
    <>
      <JsonLd data={homeJsonLd} id="popflock-home-jsonld" />
      <HomeClient />
    </>
  );
}
