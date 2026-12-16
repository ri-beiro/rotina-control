import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // permite gerar um build separado sem interferir no servidor de desenvolvimento
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // exceljs roda como pacote externo no servidor. pptxgenjs é empacotado pelo bundler:
  // o arquivo ESM dele não declara "type": "module" e falha como pacote externo em Node recente.
  serverExternalPackages: ["exceljs"],
  experimental: {
    // logotipo (até 2 MB) e importação de planilhas passam por Server Actions
    serverActions: { bodySizeLimit: "26mb" },
  },
};

export default nextConfig;
