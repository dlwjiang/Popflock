import Icon, { size } from "../icon";

export const dynamic = "force-static";

/**
 * Wraps a PNG buffer in a standard single-entry ICO container (PNG-in-ICO,
 * supported by all modern browsers, Google Search, and Vercel's project icon crawler).
 */
function wrapPngAsIco(png: Uint8Array, width: number, height: number): Uint8Array {
  const header = new Uint8Array(22);
  const view = new DataView(header.buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, 1, true); // image count = 1

  // ICONDIRENTRY (16 bytes)
  header[6] = width >= 256 ? 0 : width;
  header[7] = height >= 256 ? 0 : height;
  header[8] = 0; // palette color count
  header[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, png.byteLength, true); // image payload size
  view.setUint32(18, 22, true); // offset to PNG payload

  const ico = new Uint8Array(header.byteLength + png.byteLength);
  ico.set(header, 0);
  ico.set(png, header.byteLength);
  return ico;
}

export async function GET() {
  const pngResponse = Icon();
  const pngBytes = new Uint8Array(await pngResponse.arrayBuffer());
  const icoBytes = wrapPngAsIco(pngBytes, size.width, size.height);

  return new Response(icoBytes.buffer as ArrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": "image/x-icon",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
