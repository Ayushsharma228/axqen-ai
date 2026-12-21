import { prisma } from "@/lib/prisma";

export const approvalRequired = "Complete identity verification, accept the agreement and obtain account approval before fulfilment or settlement.";

export async function sellerAccess(id: string) {
  const seller = await prisma.user.findUnique({
    where: { id },
    select: { planTier: true, emailVerified: true, accountStatus: true, kycStatus: true, agreementAccepted: true },
  });
  const free = seller?.planTier === "FREE";
  const basic = !!seller && (!free || (!!seller.emailVerified && seller.accountStatus !== "SUSPENDED"));
  const managed = basic && (!free || (seller?.accountStatus === "ACTIVE" && seller.kycStatus === "APPROVED" && seller.agreementAccepted));
  return { free, basic, managed };
}
