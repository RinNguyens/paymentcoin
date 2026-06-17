import { customAlphabet } from "nanoid";
import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import type { Order } from "@/lib/db/schema";

// Ticket codes are short and unambiguous (no 0/O/1/I/L).
const generateTicketId = customAlphabet("23456789ABCDEFGHJKMNPQRSTVWXYZ", 10);

export function issueTicket(order: Order) {
  // Idempotent: if a ticket already exists for this order, return it.
  const existing = db
    .select()
    .from(schema.tickets)
    .where(eq(schema.tickets.orderId, order.id))
    .get();
  if (existing) return existing;

  const ticket: typeof schema.tickets.$inferInsert = {
    id: generateTicketId(),
    orderId: order.id,
    email: order.email,
    ticketType: order.ticketType,
    createdAt: Date.now(),
  };
  db.insert(schema.tickets).values(ticket).run();
  return db
    .select()
    .from(schema.tickets)
    .where(eq(schema.tickets.orderId, order.id))
    .get()!;
}
