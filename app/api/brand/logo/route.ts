import { NextResponse } from "next/server";
import { readLogo } from "@/lib/server/settings";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const logo = await readLogo();
    if (!logo) return NextResponse.redirect(new URL("/brand/danone-logo.png", req.url));
    return new NextResponse(new Uint8Array(logo.data), {
      headers: { "Content-Type": logo.mime, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return NextResponse.redirect(new URL("/brand/danone-logo.png", req.url));
  }
}
