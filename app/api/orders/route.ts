import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createOrder, publicOrder, OrderError } from "@/lib/orders";
import { CHAIN_LIST } from "@/lib/chains";
import { rateLimit, getClientIp } from "@/lib/rateLimit";

const validChainIds = CHAIN_LIST.map((c) => c.id) as [string, ...string[]];

const Body = z.object({
  email: z.string().email(),
  ticketType: z.string().min(1),
  chain: z.enum(validChainIds),
});

// Per-IP + per-email caps to stop order spam / dust-collision farming.
const MAX_ORDERS = 10;
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const ipLimit = rateLimit(`order:ip:${ip}`, MAX_ORDERS, WINDOW_MS);
  if (!ipLimit.ok) {
    return NextResponse.json(
      { error: "Too many orders. Please slow down and try again later." },
      { status: 429, headers: { "retry-after": String(Math.ceil((ipLimit.resetAt - Date.now()) / 1000)) } },
    );
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  // Also cap per email to prevent farming from one IP across many emails.
  const emailLimit = rateLimit(
    `order:email:${parsed.data.email.toLowerCase()}`,
    MAX_ORDERS,
    WINDOW_MS,
  );
  if (!emailLimit.ok) {
    return NextResponse.json(
      { error: "Too many orders for this email. Try again later." },
      { status: 429 },
    );
  }

  try {
    const order = await createOrder(parsed.data);
    return NextResponse.json(publicOrder(order), { status: 201 });
  } catch (e) {
    if (e instanceof OrderError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    console.error("createOrder failed", e);
    return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
  }
}
