import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Timesheet attachments are uploaded through server actions — capped a bit above the real
    // 3MB file limit (src/lib/files.ts) to leave room for multipart/form overhead.
    serverActions: { bodySizeLimit: "4mb" },
  },
  serverExternalPackages: ["pdf-lib", "nodemailer", "bcryptjs"],
  devIndicators: false,
};

export default nextConfig;
