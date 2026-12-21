import { reconcileLegacyPayment } from "@/lib/legacy-plan-payment";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";


export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "SELLER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await req.json().catch(() => ({})) ?? {};
  const status = await reconcileLegacyPayment(session.user.id, razorpay_order_id, razorpay_payment_id, razorpay_signature);
  return status === 200 ? NextResponse.json({ ok: true }) :
    NextResponse.json({ error: status === 409 ? "Payment requires manual reconciliation" : "Unable to verify payment" }, { status });
}
