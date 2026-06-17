import { NextResponse } from "next/server";
import { checkAndUpdateOrder, publicOrder, OrderError } from "@/lib/orders";

// Trigger a single on-chain detection pass for this order and return the
// updated status. The client polls this endpoint.
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const order = await checkAndUpdateOrder(id);
    return NextResponse.json(publicOrder(order));
  } catch (e) {
    if (e instanceof OrderError) {
      return NextResponse.json({ error: e.message }, { status: 404 });
    }
    console.error("checkOrder failed", e);
    return NextResponse.json({ error: "Detection failed" }, { status: 500 });
  }
}
