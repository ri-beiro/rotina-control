import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, verifyAccessToken } from "@/lib/access-token";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|acesso|robots.txt|api/health$|api/client-error$).*)"],
};

export async function middleware(req: NextRequest) {
  const res = await guard(req);
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

async function guard(req: NextRequest): Promise<NextResponse> {
  // A raiz sempre abre o painel (antes do controle de acesso, para que "next" já aponte para /dashboard).
  if (req.nextUrl.pathname === "/") {
    const url = req.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }
  if (process.env.ALLOW_PUBLIC_ACCESS === "true") return NextResponse.next();

  const password = process.env.ACCESS_PASSWORD;
  const secret = process.env.ACCESS_SECRET;
  if (!password || !secret) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    // Falha fechada: em produção, sem chave de acesso configurada, nada é servido.
    return new NextResponse(
      "Acesso bloqueado: configure ACCESS_PASSWORD e ACCESS_SECRET (ou ALLOW_PUBLIC_ACCESS=true, não recomendado).",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }

  if (await verifyAccessToken(req.cookies.get(ACCESS_COOKIE)?.value, secret)) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Acesso não autorizado." }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/acesso";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}
