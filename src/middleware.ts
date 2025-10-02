import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(req: NextRequest) {
  return new NextResponse("Middleware activo 🚨", { status: 401 });
}

export const config = {
  matcher: ["/:path*"],
};
