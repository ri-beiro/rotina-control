import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // permite gerar um build separado sem interferir no servidor de desenvolvimento
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // pptxgenjs e exceljs rodam no servidor (exportação e importação)
  serverExternalPackages: ["pptxgenjs", "exceljs"],
  experimental: {
    // logotipo (até 2 MB) e importação de planilhas passam por Server Actions
    serverActions: { bodySizeLimit: "26mb" },
  },
};

export default nextConfig;
