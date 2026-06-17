"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { TICKET_TYPES, ticketPriceCents } from "@/lib/tickets";
import { CHAIN_LIST } from "@/lib/chains";
import { cn } from "@/lib/utils";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [ticketType, setTicketType] = useState(TICKET_TYPES[0].id);
  const [chain, setChain] = useState(CHAIN_LIST[0].id);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, ticketType, chain }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to create order");
      router.push(`/order/${data.id}`);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  const allChainsReady = CHAIN_LIST.every((c) => c.depositAddress);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-4 py-10">
      <Card className="border-border/60 shadow-lg shadow-black/20">
        <CardHeader>
          <CardTitle className="text-2xl tracking-tight">
            Buy a ticket with crypto
          </CardTitle>
          <CardDescription>
            Pay native ETH, BNB, SOL or BTC directly to a wallet. We detect the
            payment on-chain and issue your ticket — no custodian.
          </CardDescription>
          <CardAction>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
              </span>
              On-chain
            </span>
          </CardAction>
        </CardHeader>

        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-6" id="buy-form">
            <section className="flex flex-col gap-2">
              <label className="text-sm font-medium text-foreground">Ticket</label>
              <div className="grid gap-2.5">
                {TICKET_TYPES.map((t) => {
                  const active = ticketType === t.id;
                  return (
                    <Card
                      key={t.id}
                      onClick={() => setTicketType(t.id)}
                      className={cn(
                        "cursor-pointer gap-0 py-0 transition-colors",
                        active
                          ? "border-primary ring-1 ring-primary"
                          : "hover:border-border hover:bg-accent/40",
                      )}
                    >
                      <CardHeader className="grid grid-cols-[1fr_auto] items-center gap-2 p-4">
                        <div className="flex flex-col gap-0.5">
                          <CardTitle className="text-base">{t.name}</CardTitle>
                          <CardDescription>{t.description}</CardDescription>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-semibold text-foreground">
                            ${(ticketPriceCents(t) / 100).toFixed(2)}
                          </span>
                          <span
                            className={cn(
                              "flex size-5 items-center justify-center rounded-full border transition-colors",
                              active
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-muted-foreground/40",
                            )}
                          >
                            {active && <Check className="size-3.5" />}
                          </span>
                        </div>
                      </CardHeader>
                    </Card>
                  );
                })}
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <label className="text-sm font-medium text-foreground">Pay with</label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {CHAIN_LIST.map((c) => {
                  const active = chain === c.id;
                  const ready = !!c.depositAddress;
                  return (
                    <button
                      type="button"
                      key={c.id}
                      disabled={!ready}
                      onClick={() => setChain(c.id)}
                      className={cn(
                        "relative flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors",
                        active
                          ? "border-primary ring-1 ring-primary"
                          : "hover:border-border hover:bg-accent/40",
                        !ready && "cursor-not-allowed opacity-40",
                      )}
                      title={ready ? c.name : `${c.name} not configured`}
                    >
                      {active && (
                        <Check className="absolute top-2 right-2 size-3.5 text-primary" />
                      )}
                      <span className="font-semibold text-foreground">
                        {c.symbol}
                      </span>
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {c.name}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!allChainsReady && (
                <p className="text-xs text-amber-400/80">
                  Some chains are disabled until you add deposit addresses in{" "}
                  <code className="rounded bg-muted px-1 py-0.5">.env</code>.
                </p>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <label
                htmlFor="email"
                className="text-sm font-medium text-foreground"
              >
                Email (for your ticket)
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none"
              />
            </section>

            {error && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
          </form>
        </CardContent>

        <CardFooter>
          <Button
            type="submit"
            form="buy-form"
            disabled={loading}
            size="lg"
            className="w-full"
          >
            {loading ? (
              <>
                <Loader2 className="animate-spin" />
                Creating order…
              </>
            ) : (
              <>
                Continue to payment
                <ArrowRight />
              </>
            )}
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
