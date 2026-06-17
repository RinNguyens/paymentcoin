# PaymentCoin

On-chain crypto ticketing MVP. Users buy a ticket by sending native **ETH, BNB,
SOL, or BTC** directly to your wallet — no payment gateway, no custodian. The app
detects the payment on-chain and issues a ticket when it reaches the required
confirmations.

## How it works

1. User picks a ticket + chain and enters an email → an **order** is created.
2. Each order gets a **unique expected amount** (ticket price in crypto + a small
   random "dust" offset in the smallest unit). This makes every order matchable
   to a single transaction without per-order key derivation.
3. The app scans the deposit address for an incoming tx matching that exact
   amount, waits for N confirmations, then marks the order **paid** and issues a
   ticket code.

## Stack

- **Next.js 16** (App Router) + **TypeScript** + **Tailwind v4**
- **SQLite** + **Drizzle ORM** (zero external DB service)
- **viem** for EVM (ETH/BNB) — block scanning, no explorer API key
- **@solana/web3.js** for Solana — signature history
- **mempool.space** REST for Bitcoin — free, no key
- **CoinGecko** for fiat→crypto conversion
- **zod** validation, **nanoid** IDs, **qrcode** QR codes

## Setup

```bash
pnpm install
cp .env.example .env      # then fill in your deposit wallet addresses
pnpm db:push              # create the SQLite tables
pnpm dev                  # http://localhost:3000
```

> **Important:** set at least one `*_DEPOSIT_ADDRESS` in `.env`. Chains without a
> deposit address are disabled in the UI. These are wallets **you control** —
> funds go straight to you.

## Configuration

| Env var | Purpose |
|---|---|
| `*_DEPOSIT_ADDRESS` | Receiving wallet per chain (yours) |
| `*_RPC_URL` | RPC endpoint (defaults are public; use your own / Alchemy / Helius for production) |
| `*_CONFIRMATIONS` | Confirmations required before `paid` (ETH/BNB default 3, SOL/BTC 1) |
| `DATABASE_PATH` | SQLite file path |

Edit ticket types and prices in `lib/tickets.ts`.

## API

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/orders` | `{ email, ticketType, chain }` → creates an order |
| `GET` | `/api/orders/:id` | Order status + deposit info |
| `POST` | `/api/orders/:id/check` | Runs one detection pass, returns updated status |

## Project layout

```
lib/
  chains.ts          chain config (RPC, deposit addr, confirmations)
  price.ts           CoinGecko fiat→crypto
  amount.ts          unit conversion + unique-dust logic
  detect/            per-chain payment detectors (evm, sol, btc)
  orders.ts          create/check/update orders
  ticket.ts          issue ticket codes
  db/                Drizzle schema + client
app/
  page.tsx           buy form
  order/[id]/        payment page (QR + polling + success)
  api/orders/        REST handlers
```

## MVP limitations & next steps

- Detection is **poll-based** (client triggers `/check`). For production add a
  background worker / cron that scans continuously.
- EVM detection scans a bounded block window from order creation (~128 blocks).
  For very slow payers, add Alchemy/QuickNode `assetTransfers` for full history.
- No auth / no email sending yet — ticket is shown on-screen.
- Amount matching uses unique dust; for higher throughput, switch to per-order
  HD-derived addresses.
