import { NextRequest, NextResponse } from "next/server";
import { getOpsSession } from "@/lib/ops";
import { planPaymentRows } from "@/lib/ops-data";

// Read-only plan payment tracker (SOP §6). Recording payments, discounts and due dates stays with Admin.
export async function GET(req: NextRequest) {
  if (!(await getOpsSession(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ sellers: await planPaymentRows() });
}
