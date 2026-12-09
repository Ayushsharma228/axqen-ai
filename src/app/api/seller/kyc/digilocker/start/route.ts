import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { DIGILOCKER_COOKIE, DIGILOCKER_COOKIE_PATH, digilockerConfigured, startAuth } from "@/lib/digilocker";

// GET /api/seller/kyc/digilocker/start?back=onboarding|profile
// Sends the signed-in seller to DigiLocker's consent page. The PKCE verifier stays in a signed httpOnly cookie.
export async function GET(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || session.user.role !== "SELLER") return NextResponse.redirect(new URL("/login", req.url));

  const back = req.nextUrl.searchParams.get("back") === "profile" ? "profile" : "onboarding";
  const home = back === "profile" ? "/seller/profile" : "/onboarding";
  if (!digilockerConfigured()) return NextResponse.redirect(new URL(`${home}?digilocker=unavailable`, req.url));

  const { url, cookie } = startAuth(session.user.id, back);
  const res = NextResponse.redirect(url);
  res.cookies.set(DIGILOCKER_COOKIE, cookie, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: DIGILOCKER_COOKIE_PATH, maxAge: 600,
  });
  return res;
}
