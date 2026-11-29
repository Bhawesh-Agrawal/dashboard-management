import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: [
    "googleapis",
    "pg",
    "@prisma/client",
    "@prisma/adapter-pg",
    "prisma",
    "tesseract.js",
    "web-push",
  ],
  async redirects() {
    return [
      {
        source: "/notifications/digest",
        destination: "/brief",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
