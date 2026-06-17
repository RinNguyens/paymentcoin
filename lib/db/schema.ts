import {
  sqliteTable,
  text,
  integer,
  primaryKey,
} from "drizzle-orm/sqlite-core";

export const orders = sqliteTable("orders", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  ticketType: text("ticket_type").notNull(),

  fiatAmountCents: integer("fiat_amount_cents").notNull(),
  fiatCurrency: text("fiat_currency").notNull().default("USD"),

  chain: text("chain").notNull(), // eth | bnb | sol | btc
  cryptoSymbol: text("crypto_symbol").notNull(), // ETH | BNB | SOL | BTC
  cryptoAmount: text("crypto_amount").notNull(), // expected amount, smallest unit, bigint as string
  displayAmount: text("display_amount").notNull(), // human readable e.g. 0.02941176
  depositAddress: text("deposit_address").notNull(),
  fromBlock: text("from_block"), // legacy, unused (kept to avoid destructive migrations)
  requiredConfirmations: integer("required_confirmations").notNull(),

  status: text("status").notNull().default("pending"), // pending | detected | paid | expired | failed
  txHash: text("tx_hash"),
  fromAddress: text("from_address"), // payer address, for audit / AML
  confirmations: integer("confirmations").notNull().default(0),
  note: text("note"), // e.g. failure reason

  ticketId: text("ticket_id"),

  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  paidAt: integer("paid_at"),
});

export const tickets = sqliteTable("tickets", {
  id: text("id").primaryKey(), // short human-readable ticket code
  orderId: text("order_id").notNull(),
  email: text("email").notNull(),
  ticketType: text("ticket_type").notNull(),
  createdAt: integer("created_at").notNull(),
});

// Consumed payments: enforces one-ticket-per-transaction. A tx hash + chain can
// only ever be bound to a single order, preventing double-claim fraud.
export const payments = sqliteTable(
  "payments",
  {
    txHash: text("tx_hash").notNull(),
    chain: text("chain").notNull(),
    orderId: text("order_id").notNull(),
    fromAddress: text("from_address"),
    amount: text("amount").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.chain, t.txHash] })],
);

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
export type Ticket = typeof tickets.$inferSelect;
export type Payment = typeof payments.$inferSelect;
