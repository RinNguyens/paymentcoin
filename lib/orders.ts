import { nanoid } from "nanoid";
import { db, schema } from "@/lib/db";
import type { Order } from "@/lib/db/schema";
import { getChain } from "@/lib/chains";
import { getTicketType, ticketPriceCents } from "@/lib/tickets";
import { fiatCentsToCryptoDisplay } from "@/lib/price";
import { addUniqueDust, parseToBaseUnit } from "@/lib/amount";
import { detectPayment } from "@/lib/detect";
import { isSanctioned } from "@/lib/sanctions";
import { issueTicket } from "@/lib/ticket";
import { eq } from "drizzle-orm";

export const ORDER_TTL_MS = 30 * 60 * 1000; // 30 minutes to pay
const REORG_WATCH_MS = 30 * 60 * 1000; // re-verify paid orders for 30 min

export class OrderError extends Error {}

type CreateInput = {
  email: string;
  ticketType: string;
  chain: string;
};

export async function createOrder(input: CreateInput) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new OrderError("Invalid email");
  }
  const ticket = getTicketType(input.ticketType);
  if (!ticket) throw new OrderError("Unknown ticket type");
  const priceCents = ticketPriceCents(ticket);

  const chain = getChain(input.chain);
  if (!chain.depositAddress) {
    throw new OrderError(`Chain ${chain.id} has no deposit address configured`);
  }

  const displayAmount = await fiatCentsToCryptoDisplay(priceCents, chain);
  const baseAmount = parseToBaseUnit(displayAmount, chain.decimals);
  const { base, display, dust } = addUniqueDust(baseAmount, chain.decimals);

  const id = nanoid(12);
  const now = Date.now();

  const order: typeof schema.orders.$inferInsert = {
    id,
    email,
    ticketType: ticket.id,
    fiatAmountCents: priceCents,
    fiatCurrency: "USD",
    chain: chain.id,
    cryptoSymbol: chain.symbol,
    cryptoAmount: base.toString(),
    displayAmount: display,
    depositAddress: chain.depositAddress,
    requiredConfirmations: chain.requiredConfirmations,
    status: "pending",
    confirmations: 0,
    createdAt: now,
    expiresAt: now + ORDER_TTL_MS,
  };

  db.insert(schema.orders).values(order).run();
  return getOrder(id)!;
}

export function getOrder(id: string): Order | undefined {
  return db.select().from(schema.orders).where(eq(schema.orders.id, id)).get();
}

export function getTicketForOrder(orderId: string) {
  return db
    .select()
    .from(schema.tickets)
    .where(eq(schema.tickets.orderId, orderId))
    .get();
}

// Run detection for an order and persist the updated status. Issues a ticket
// automatically once the payment reaches the required confirmations.
export async function checkAndUpdateOrder(id: string) {
  const order = getOrder(id);
  if (!order) throw new OrderError("Order not found");
  // Terminal states — no further work.
  if (order.status === "failed") return order;
  // Paid: re-verify recent payments in case of a chain reorg.
  if (order.status === "paid") return verifyPaidOrder(order);

  const expired = Date.now() > order.expiresAt;
  if (expired) {
    db.update(schema.orders)
      .set({ status: "expired" })
      .where(eq(schema.orders.id, id))
      .run();
    return getOrder(id)!;
  }

  const result = await detectPayment(order);

  if (result.status === "confirmed") {
    // ── Sanctions screening: reject known-bad senders. ──
    if (isSanctioned(result.fromAddress)) {
      db.update(schema.orders)
        .set({
          status: "failed",
          note: "sender address is sanctioned / blocked",
          txHash: result.txHash,
          fromAddress: result.fromAddress ?? null,
          confirmations: result.confirmations,
        })
        .where(eq(schema.orders.id, id))
        .run();
      return getOrder(id)!;
    }

    // ── Atomic claim: one ticket per transaction. ──
    // Insert into `payments` with a composite PK (chain, txHash). If another
    // order already claimed this tx, the insert is a no-op → this order fails.
    const claimed =
      db
        .insert(schema.payments)
        .values({
          txHash: result.txHash!,
          chain: order.chain,
          orderId: order.id,
          fromAddress: result.fromAddress ?? null,
          amount: order.cryptoAmount,
          createdAt: Date.now(),
        })
        .onConflictDoNothing()
        .run().changes > 0;

    if (claimed) {
      db.update(schema.orders)
        .set({
          status: "paid",
          txHash: result.txHash,
          fromAddress: result.fromAddress ?? null,
          confirmations: result.confirmations,
          paidAt: Date.now(),
        })
        .where(eq(schema.orders.id, id))
        .run();
      const ticket = issueTicket(order);
      db.update(schema.orders)
        .set({ ticketId: ticket.id })
        .where(eq(schema.orders.id, id))
        .run();
    } else {
      // Tx already consumed by a different order → dust collision / replay.
      db.update(schema.orders)
        .set({
          status: "failed",
          note: "payment matched another order (possible collision)",
          txHash: result.txHash,
          fromAddress: result.fromAddress ?? null,
        })
        .where(eq(schema.orders.id, id))
        .run();
    }
  } else if (result.status === "detected") {
    db.update(schema.orders)
      .set({
        status: "detected",
        txHash: result.txHash ?? order.txHash,
        fromAddress: result.fromAddress ?? order.fromAddress,
        confirmations: result.confirmations,
      })
      .where(eq(schema.orders.id, id))
      .run();
  }

  return getOrder(id)!;
}

// Re-verify a recently-paid order's transaction to detect chain reorgs. If the
// tx that paid this order is no longer confirmed, the order is marked failed.
async function verifyPaidOrder(order: Order) {
  if (!order.paidAt || Date.now() - order.paidAt > REORG_WATCH_MS) return order;
  let result;
  try {
    result = await detectPayment(order);
  } catch {
    return order; // don't flap on transient RPC errors
  }
  const stillConfirmed =
    result.status === "confirmed" && result.txHash === order.txHash;
  if (!stillConfirmed) {
    db.update(schema.orders)
      .set({ status: "failed", note: "payment reorged after confirmation" })
      .where(eq(schema.orders.id, order.id))
      .run();
  }
  return getOrder(order.id)!;
}
export function publicOrder(order: ReturnType<typeof getOrder>) {
  if (!order) return null;
  const chain = getChain(order.chain);
  const qrPayload = buildQrPayload(chain, order.depositAddress, order.cryptoAmount);

  // For EVM chains, include the params MetaMask needs to switch chain + send.
  const walletTarget =
    chain.chainIdEvm != null
      ? {
          chainId: "0x" + chain.chainIdEvm.toString(16),
          chainName: chain.name,
          nativeCurrency: {
            name: chain.symbol,
            symbol: chain.symbol,
            decimals: chain.decimals,
          },
          rpcUrls: [chain.rpcUrl],
          blockExplorerUrls: [chain.explorerTx.replace(/\/tx\/$/, "")],
        }
      : null;

  return {
    id: order.id,
    status: order.status,
    chain: order.chain,
    cryptoSymbol: order.cryptoSymbol,
    displayAmount: order.displayAmount,
    cryptoAmountBase: order.cryptoAmount,
    depositAddress: order.depositAddress,
    qrPayload,
    explorerTx: chain.explorerTx,
    confirmations: order.confirmations,
    requiredConfirmations: order.requiredConfirmations,
    txHash: order.txHash,
    fromAddress: order.fromAddress,
    note: order.note,
    ticketId: order.ticketId,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt,
    fiatAmountCents: order.fiatAmountCents,
    ticketType: order.ticketType,
    walletTarget,
  };
}

function buildQrPayload(
  chain: ReturnType<typeof getChain>,
  address: string,
  cryptoAmountBase: string,
): string {
  switch (chain.id) {
    case "eth":
    case "bnb":
      // EIP-681: ethereum:<addr>@<chainId>?value=<wei>
      return `ethereum:${address}@${chain.chainIdEvm}?value=${cryptoAmountBase}`;
    case "sol":
      return `solana:${address}?amount=${formatBaseForQr(cryptoAmountBase, chain.decimals)}`;
    case "btc":
      // BIP-21
      return `bitcoin:${address}?amount=${formatBaseForQr(cryptoAmountBase, chain.decimals)}`;
  }
}

function formatBaseForQr(baseStr: string, decimals: number): string {
  const base = BigInt(baseStr);
  const divisor = 10n ** BigInt(decimals);
  const whole = base / divisor;
  const frac = base % divisor;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  return fracStr ? `${whole}.${fracStr}` : whole.toString();
}
