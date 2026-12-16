import Image from "next/image";
import { redirect } from "next/navigation";
import { AccessForm } from "./form";

export const metadata = { title: "Acesso" };

export default async function AccessPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (process.env.ALLOW_PUBLIC_ACCESS === "true") redirect("/dashboard");
  return (
    <div className="grid min-h-screen place-items-center bg-[linear-gradient(180deg,#f2f7fc_0%,#ffffff_60%)] px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-8 shadow-[0_12px_40px_rgba(0,94,184,0.08)]">
        <Image src="/brand/danone-logo.png" alt="Danone" width={88} height={90} className="mx-auto h-[90px] w-auto" priority />
        <h1 className="mt-5 text-center text-lg font-semibold">Gestão Integrada</h1>
        <p className="mt-1 text-center text-sm text-ink-muted">Informe a chave de acesso para continuar.</p>
        <AccessForm next={next && next.startsWith("/") && !next.startsWith("//") && next !== "/" ? next : "/dashboard"} />
        <p className="mt-6 text-center text-[11px] leading-relaxed text-ink-subtle">
          Chave compartilhada de proteção do ambiente. Não há cadastro de usuários; as alterações são registradas como “sistema-local”.
        </p>
      </div>
    </div>
  );
}
