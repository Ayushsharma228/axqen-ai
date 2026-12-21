import { sellerAccess } from "@/lib/seller-access";
import { NextRequest, NextResponse } from "next/server";
import { getRouteSession } from "@/lib/session";
import Razorpay from "razorpay";

export async function POST(req: NextRequest) {
  const session = await getRouteSession(req);
  if (!session || session.user.role !== "SELLER")
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if ((await sellerAccess(session.user.id)).free) return NextResponse.json({ error: "Advertising is funded directly with the provider." }, { status: 403 });
  const { amount } = await req.json();
  if (!amount || isNaN(Number(amount)) || Number(amount) < 100)
    return NextResponse.json({ error: "Minimum recharge is ₹100" }, { status: 400 });

  const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID!, key_secret: process.env.RAZORPAY_KEY_SECRET! });
  const order = await razorpay.orders.create({
    amount:   Math.round(Number(amount) * 100), // paise
    currency: "INR",
    notes:    { sellerId: session.user.id, purpose: "meta_ad_recharge" },
  });

  return NextResponse.json({ orderId: order.id, amount: order.amount, currency: order.currency });
}
