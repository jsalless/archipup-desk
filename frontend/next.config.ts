import type { NextConfig } from "next";

const PRODUCTION_API_URL = "https://partner-backend-l5w4.onrender.com";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "xawaeyffutdfcjuwoxwz.supabase.co",
        pathname: "/storage/v1/object/public/project-cover-images/**",
      },
    ],
  },
  env: {
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ||
      (process.env.NODE_ENV === "production"
        ? PRODUCTION_API_URL
        : "http://localhost:8000"),
  },
};

export default nextConfig;
