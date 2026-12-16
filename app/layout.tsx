import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "sonner";
import { ClientErrorReporter } from "@/components/client-error-reporter";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Danone | Gestão Integrada", template: "%s · Danone | Gestão Integrada" },
  description: "Gestão integrada de Segurança, Qualidade e Canhotos",
  robots: { index: false, follow: false },
  icons: { icon: "/brand/danone-logo.png" },
};

export const viewport: Viewport = { themeColor: "#005EB8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body className="min-h-screen">
        <ClientErrorReporter />
        {children}
        <Toaster position="bottom-right" richColors closeButton toastOptions={{ className: "font-sans" }} />
      </body>
    </html>
  );
}
