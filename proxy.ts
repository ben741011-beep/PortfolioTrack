import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { getAutoLoginCredentials } from "@/lib/auto-login-config";

const privatePaths = [
  "/inventory",
  "/transactions",
  "/dividends",
  "/performance",
  "/family",
  "/us-inventory",
];

export function proxy(request: NextRequest) {
  if (getAutoLoginCredentials()) {
    if (request.nextUrl.pathname === "/login" || request.nextUrl.pathname === "/register") {
      return NextResponse.redirect(new URL("/inventory", request.url));
    }
    return NextResponse.next();
  }
  const isPrivatePath = privatePaths.some(
    (path) =>
      request.nextUrl.pathname === path ||
      request.nextUrl.pathname.startsWith(`${path}/`),
  );

  if (isPrivatePath && !getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/login",
    "/register",
    "/inventory/:path*",
    "/transactions/:path*",
    "/dividends/:path*",
    "/performance/:path*",
    "/family/:path*",
    "/us-inventory/:path*",
  ],
};
