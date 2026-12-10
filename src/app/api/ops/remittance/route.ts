import { NextRequest, NextResponse } from "next/server";
import { getOpsSession } from "@/lib/ops";
import { remittanceRows } from "@/lib/ops-data";

// Read-only remittance status per seller (SOP §5). Creating or paying remittances stays with Admin.
export async function GET(req: NextRequest) {
  if (!(await getOpsSession(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ sellers: await remittanceRows() });
}
