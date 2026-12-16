import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // logotipo (até 2 MB) e importação de planilhas passam por Server Actions
    serverActions: { bodySizeLimit: "12mb" },
  },
};

export default nextConfig;
