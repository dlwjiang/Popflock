import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/avatars/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/:slug([a-z]{2,20}-[a-z]{2,20}).json",
        destination: "/api/caches/:slug?format=json",
      },
      {
        source: "/:slug([a-z]{2,20}-[a-z]{2,20}).md",
        destination: "/api/caches/:slug?format=md",
      },
      {
        source: "/:slug([a-z]{2,20}-[a-z]{2,20}).txt",
        destination: "/api/caches/:slug?format=txt",
      },
    ];
  },
};

export default nextConfig;
