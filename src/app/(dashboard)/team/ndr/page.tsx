"use client";

import { NdrBoard } from "@/components/ndr/ndr-board";

// Same desk as Admin → NDR: call the buyer, then re-attempt or return.
export default function TeamNdrPage() {
  return <NdrBoard mode="admin" />;
}
