import type { NextConfig } from "next";

const API_URL = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001").replace(/\/$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The browser only talks to this app; /api/* is forwarded to thrive-api, so the team session cookie is first-party
  // here and no CORS is needed. thrive-api sends team sign-in links to TEAM_WEB_URL, which must be this app.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
