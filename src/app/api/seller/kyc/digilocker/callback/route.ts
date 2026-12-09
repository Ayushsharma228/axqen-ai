import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { ensureSellerActivation, updateActivation } from "@/lib/activation/engine";
import { reportError } from "@/lib/errors";
import {
  DIGILOCKER_COOKIE, DIGILOCKER_COOKIE_PATH, exchangeCode, fetchAadhaarSummary, readFlowCookie, revokeToken,
} from "@/lib/digilocker";

// DigiLocker sends the seller back here with ?code&state (or ?error). The identity is saved on the seller and the
// KYC goes to the admin queue as SUBMITTED ("Verified with DigiLocker"); approval and activation stay with the admin.
export async function GET(req: NextRequest) {
  const flow = readFlowCookie(req.cookies.get(DIGILOCKER_COOKIE)?.value);
  const home = flow?.back === "profile" ? "/seller/profile" : "/onboarding";
  const done = (result: string) => {
    const res = NextResponse.redirect(new URL(`${home}?digilocker=${result}`, req.url));
    res.cookies.set(DIGILOCKER_COOKIE, "", { path: DIGILOCKER_COOKIE_PATH, maxAge: 0 });
    return res;
  };

  const session = await getRouteSession(req);
  if (!session || session.user.role !== "SELLER") return NextResponse.redirect(new URL("/login", req.url));
  const q = req.nextUrl.searchParams;
  if (!flow || flow.userId !== session.user.id) return done("expired");
  if (q.get("error")) return done("cancelled");
  const code = q.get("code");
  if (!code || q.get("state") !== flow.state) return done("expired");

  let token;
  try {
    token = await exchangeCode(code, flow.verifier);
  } catch (err) {
    await reportError("DigiLocker token", err);
    return done("failed");
  }

  try {
    let aadhaar: { last4: string | null; name: string | null } | null = null;
    if (token.eaadhaar === "Y") {
      try { aadhaar = await fetchAadhaarSummary(token.access_token); }
      catch (err) { await reportError("DigiLocker e-Aadhaar", err); return done("failed"); }
    }
    const verifiedName = (aadhaar?.name || token.name || "").trim().slice(0, 120) || null;
    if (!verifiedName) return done("failed");

    // One DigiLocker identity can verify only one seller account.
    if (token.digilockerid) {
      const other = await prisma.user.findFirst({
        where: { digilockerId: token.digilockerid, id: { not: session.user.id } }, select: { id: true },
      });
      if (other) return done("duplicate");
    }

    const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { kycStatus: true, name: true, email: true } });
    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        kycMethod:       "DIGILOCKER",
        kycVerifiedName: verifiedName,
        kycVerifiedAt:   new Date(),
        digilockerId:    token.digilockerid ?? null,
        ...(aadhaar?.last4 ? { aadhaarNumber: `XXXX XXXX ${aadhaar.last4}` } : {}),
        // An approved seller stays approved; everyone else goes to the admin queue.
        ...(me?.kycStatus === "APPROVED" ? {} : { kycStatus: "SUBMITTED" as const }),
      },
    });

    const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
    if (admins.length) {
      await prisma.notification.createMany({
        data: admins.map(a => ({
          userId: a.id, type: "GENERAL" as const,
          title: "Seller verified with DigiLocker",
          message: `${me?.name ?? me?.email ?? "A seller"} verified their identity with DigiLocker as "${verifiedName}". Review it in KYC.`,
          data: { sellerId: session.user.id },
        })),
      }).catch(() => {});
    }

    setImmediate(async () => {
      try { await ensureSellerActivation(session.user.id); await updateActivation(session.user.id); } catch {}
    });
    return done("ok");
  } finally {
    await revokeToken(token.access_token);
  }
}
