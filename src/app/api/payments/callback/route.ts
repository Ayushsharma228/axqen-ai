import { reconcileLegacyPayment } from "@/lib/legacy-plan-payment";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";


// Razorpay POSTs here after redirect-mode payment (success or failure)
export async function POST(req: NextRequest) {
  const base = new URL(req.url).origin;

  let razorpay_payment_id: string | null = null;
  let razorpay_order_id:   string | null = null;
  let razorpay_signature:  string | null = null;

  try {
    const form = await req.formData();
    razorpay_payment_id = form.get("razorpay_payment_id") as string;
    razorpay_order_id   = form.get("razorpay_order_id")   as string;
    razorpay_signature  = form.get("razorpay_signature")  as string;
  } catch {
    return NextResponse.redirect(`${base}/onboarding?payment=failed`, 303);
  }

  if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
    return NextResponse.redirect(`${base}/onboarding?payment=failed`, 303);
  }

  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "SELLER") {
    return NextResponse.redirect(`${base}/login`, 303);
  }

  const status = await reconcileLegacyPayment(session.user.id, razorpay_order_id, razorpay_payment_id, razorpay_signature);
  if (status === 403) return NextResponse.json({ error: "No plan payment required" }, { status });
  return NextResponse.redirect(base + (status === 200 ? "/welcome" : "/onboarding?payment=failed"), 303);
}
