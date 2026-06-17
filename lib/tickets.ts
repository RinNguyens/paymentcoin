import { TESTNET } from "./chains";

export type TicketType = {
  id: string;
  name: string;
  priceCents: number; // USD
  description: string;
};

// MVP ticket catalog. Edit prices here.
export const TICKET_TYPES: TicketType[] = [
  {
    id: "general",
    name: "General Admission",
    priceCents: 5000,
    description: "Standard entry to the event.",
  },
  {
    id: "vip",
    name: "VIP Pass",
    priceCents: 15000,
    description: "Priority entry + backstage access.",
  },
];

// In testnet mode, scale prices way down so testing needs only a trivial
// amount of faucet ETH (faucets rarely give more than ~0.5 SEPETH).
export function ticketPriceCents(t: TicketType): number {
  return TESTNET ? Math.max(1, Math.round(t.priceCents / 1000)) : t.priceCents;
}

export function getTicketType(id: string): TicketType | undefined {
  return TICKET_TYPES.find((t) => t.id === id);
}
