import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { maskAadhaar } from "@/lib/encrypt";
import { namesMatch } from "@/lib/digilocker";

export async function GET(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || session.user.role !== "ADMIN")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = req.nextUrl;
  const status = searchParams.get("status") ?? "SUBMITTED";

  const sellers = await prisma.user.findMany({
    where:   { role: "SELLER", kycStatus: status as never },
    select:  {
      id: true, name: true, email: true, brandName: true, businessName: true,
      phone: true, gstNumber: true, aadhaarNumber: true, aadhaarDocUrl: true,
      kycStatus: true, onboardingDone: true, accountStatus: true, createdAt: true, plan: true, planTier: true, paymentConfirmed: true,
      businessAddress: true, pincode: true,
      kycMethod: true, kycVerifiedName: true, kycVerifiedAt: true,
      bankName: true, bankHolder: true, bankIfsc: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const counts = await prisma.user.groupBy({
    by:    ["kycStatus"],
    where: { role: "SELLER" },
    _count: { id: true },
  });

  // Only the last 4 Aadhaar digits are ever sent to the browser.
  return NextResponse.json({
    sellers: sellers.map(s => ({
      ...s, aadhaarNumber: maskAadhaar(s.aadhaarNumber),
      // DigiLocker name vs the name on the AXQEN account, for the reviewer.
      kycNameMatches: s.kycMethod === "DIGILOCKER" ? namesMatch(s.kycVerifiedName, s.name) || namesMatch(s.kycVerifiedName, s.bankHolder) : null,
    })),
    counts,
  });
}
