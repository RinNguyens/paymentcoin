"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import { Loader2, Wallet } from "lucide-react";
import { getChain } from "@/lib/chains";
import { getTicketType } from "@/lib/tickets";
import { shortenAddress } from "@/lib/amount";

type WalletTarget = {
  chainId: string;
  chainName: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrls: string[];
  blockExplorerUrls: string[];
};

type PublicOrder = {
  id: string;
  status: "pending" | "detected" | "paid" | "expired" | "failed";
  chain: string;
  cryptoSymbol: string;
  displayAmount: string;
  cryptoAmountBase: string;
  depositAddress: string;
  qrPayload: string;
  explorerTx: string;
  confirmations: number;
  requiredConfirmations: number;
  txHash: string | null;
  fromAddress: string | null;
  note: string | null;
  ticketId: string | null;
  expiresAt: number;
  paidAt: number | null;
  fiatAmountCents: number;
  ticketType: string;
  walletTarget: WalletTarget | null;
};

type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<unknown>;
};

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

const POLL_MS = 8_000;

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [remaining, setRemaining] = useState<number>(0);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [txSent, setTxSent] = useState<string | null>(null);
  const [hasWallet, setHasWallet] = useState(false);
  const stoppedRef = useRef(false);

  // Detect an EIP-1193 wallet (MetaMask / injected).
  useEffect(() => {
    setHasWallet(typeof window !== "undefined" && !!window.ethereum);
  }, []);

  const fetchOrder = useCallback(async () => {
    const res = await fetch(`/api/orders/${id}`, { cache: "no-store" });
    if (!res.ok) throw new Error("not found");
    return (await res.json()) as PublicOrder;
  }, [id]);

  const check = useCallback(async () => {
    const res = await fetch(`/api/orders/${id}/check`, {
      method: "POST",
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicOrder;
  }, [id]);

  useEffect(() => {
    stoppedRef.current = false;
    (async () => {
      try {
        const initial = await fetchOrder();
        setOrder(initial);
      } catch {
        setLoadError("Order not found.");
        return;
      }
      // Poll until terminal.
      const tick = async () => {
        if (stoppedRef.current) return;
        try {
          const updated = await check();
          if (updated) setOrder(updated);
        } catch {
          /* ignore transient errors */
        }
        if (stoppedRef.current) return;
        const current = await fetchOrder().catch(() => null);
        if (current && current.status !== "paid" && current.status !== "expired") {
          setTimeout(tick, POLL_MS);
        }
      };
      setTimeout(tick, POLL_MS);
    })();
    return () => {
      stoppedRef.current = true;
    };
  }, [fetchOrder, check]);

  // QR code generation.
  useEffect(() => {
    if (!order) return;
    QRCode.toDataURL(order.qrPayload, {
      margin: 1,
      width: 320,
      color: { dark: "#0a0a0a", light: "#ffffff" },
    })
      .then(setQr)
      .catch(() => setQr(null));
  }, [order?.qrPayload]);

  // Countdown.
  useEffect(() => {
    if (!order) return;
    const update = () =>
      setRemaining(Math.max(0, order.expiresAt - Date.now()));
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [order?.expiresAt]);

  // One-time success alert: play a short beep the moment payment confirms.
  const paidAlertedRef = useRef(false);
  useEffect(() => {
    if (order?.status !== "paid" || paidAlertedRef.current) return;
    paidAlertedRef.current = true;
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.type = "sine";
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
      o.start();
      o.stop(ctx.currentTime + 0.5);
      o.onended = () => ctx.close();
    } catch {
      /* audio not available */
    }
  }, [order?.status]);

  // Reorg watch: after payment confirms, keep verifying for a few minutes in
  // case the tx gets orphaned. If status flips away from "paid" (e.g. failed),
  // the component re-renders to the failed screen.
  useEffect(() => {
    if (order?.status !== "paid" || !order.paidAt) return;
    if (Date.now() - order.paidAt > 5 * 60 * 1000) return; // only recent
    let stopped = false;
    const interval = setInterval(async () => {
      const r = await check().catch(() => null);
      if (stopped || !r) return;
      if (r.status !== "paid") setOrder(r);
    }, 30_000);
    const timeout = setTimeout(() => {
      stopped = true;
      clearInterval(interval);
    }, 5 * 60 * 1000);
    return () => {
      stopped = true;
      clearInterval(interval);
      clearTimeout(timeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.status, order?.paidAt]);


  function copyAmount() {
    if (!order) return;
    navigator.clipboard.writeText(order.displayAmount).then(() => {
      setCopiedAmount(true);
      setTimeout(() => setCopiedAmount(false), 1500);
    });
  }

  async function payWithWallet() {
    if (!order) return;
    const eth = window.ethereum;
    setPayError(null);
    if (!eth) {
      setPayError(
        "No wallet detected. Install MetaMask, or send manually using the address + amount above.",
      );
      return;
    }
    setPaying(true);
    try {
      const accounts = (await eth.request({
        method: "eth_requestAccounts",
      })) as string[];
      const from = accounts?.[0];
      if (!from) throw new Error("No account available");

      // Switch to the correct chain (add it first if MetaMask doesn't know it).
      if (order.walletTarget) {
        try {
          await eth.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: order.walletTarget.chainId }],
          });
        } catch (err) {
          const code = (err as { code?: number }).code;
          // 4902 = chain not added to MetaMask; 4001 = user rejected.
          if (code === 4902) {
            await eth.request({
              method: "wallet_addEthereumChain",
              params: [order.walletTarget],
            });
          } else if (code === 4001) {
            throw new Error("Request rejected in wallet.");
          }
        }
      }

      const value = "0x" + BigInt(order.cryptoAmountBase).toString(16);
      const txHash = (await eth.request({
        method: "eth_sendTransaction",
        params: [{ from, to: order.depositAddress, value }],
      })) as string;
      setTxSent(txHash);
    } catch (err) {
      const e = err as { code?: number; message?: string };
      if (e.code === 4001) {
        setPayError("Transaction rejected in wallet.");
      } else {
        setPayError(e.message ?? "Wallet payment failed.");
      }
    } finally {
      setPaying(false);
    }
  }

  function copy() {
    if (!order) return;
    navigator.clipboard.writeText(order.depositAddress).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-5 text-center">
        <h1 className="text-xl font-semibold text-zinc-100">{loadError}</h1>
      </main>
    );
  }
  if (!order) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg items-center justify-center px-5">
        <p className="text-zinc-400">Loading order…</p>
      </main>
    );
  }

  const chain = getChain(order.chain);
  const ticket = getTicketType(order.ticketType);
  const mins = Math.floor(remaining / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);

  if (order.status === "paid") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-5 py-12">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-8 text-center">
          <div className="relative flex size-14 items-center justify-center">
            <span className="absolute inline-flex size-14 animate-ping rounded-full bg-primary opacity-30" />
            <span className="relative flex size-14 items-center justify-center rounded-full bg-primary text-3xl text-primary-foreground">
              ✓
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-foreground">
            Payment confirmed!
          </h1>
          <p className="text-sm text-muted-foreground">
            {order.displayAmount} {order.cryptoSymbol} received ·{" "}
            {ticket?.name ?? "Ticket"} issued.
          </p>
        </div>

        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6">
          <span className="text-xs uppercase tracking-widest text-muted-foreground">
            Your ticket
          </span>
          <code className="break-all rounded-lg bg-muted px-4 py-3 text-center font-mono text-lg tracking-[0.2em] text-primary">
            {order.ticketId}
          </code>
          {order.txHash && (
            <a
              href={`${order.explorerTx}${order.txHash}`}
              target="_blank"
              rel="noreferrer"
              className="text-center text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              View transaction on explorer ↗
            </a>
          )}
        </div>

        <a
          href="/"
          className="flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground transition hover:bg-primary/90"
        >
          Buy another ticket
        </a>
      </main>
    );
  }

  if (order.status === "expired") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-5 text-center">
        <h1 className="text-2xl font-semibold text-zinc-100">Order expired</h1>
        <a href="/" className="text-emerald-300 underline">
          Create a new order
        </a>
      </main>
    );
  }

  if (order.status === "failed") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 px-5 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/20 text-2xl text-destructive">
          !
        </div>
        <h1 className="text-2xl font-semibold text-foreground">
          Payment could not be verified
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          {order.note ?? "This transaction was already used for another order."}
        </p>
        <a href="/" className="text-primary underline">
          Create a new order
        </a>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-6 px-5 py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
          Send {order.cryptoSymbol}
        </h1>
        <p className="text-sm text-zinc-400">
          Pay exactly the amount below to the deposit address. We confirm
          on-chain, then issue your ticket.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-zinc-800 bg-white p-3">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="Payment QR code" className="size-44" />
          ) : (
            <div className="size-44 animate-pulse bg-zinc-200" />
          )}
          <span className="text-xs text-zinc-500">Scan to pay</span>
        </div>

        <div className="flex flex-col gap-4">
          <Field label="Amount">
            <button
              onClick={copyAmount}
              className="flex items-center gap-2 text-left"
              title="Copy exact amount"
            >
              <span className="font-mono text-lg font-semibold text-zinc-50">
                {order.displayAmount} {order.cryptoSymbol}
              </span>
              <span className="text-xs text-emerald-300">
                {copiedAmount ? "Copied!" : "Copy"}
              </span>
            </button>
            <span className="text-xs text-zinc-500">
              ≈ ${(order.fiatAmountCents / 100).toFixed(2)} ·{" "}
              {order.requiredConfirmations} confirmation
              {order.requiredConfirmations === 1 ? "" : "s"} required
            </span>
          </Field>

          <Field label={`${chain.name} deposit address`}>
            <button
              onClick={copy}
              className="flex items-center gap-2 text-left"
              title="Copy address"
            >
              <code className="break-all font-mono text-sm text-zinc-100">
                {order.depositAddress}
              </code>
              <span className="shrink-0 text-xs text-emerald-300">
                {copied ? "Copied!" : "Copy"}
              </span>
            </button>
          </Field>
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
        <StatusRow order={order} mins={mins} secs={secs} />
      </div>

      {order.walletTarget && (
        <div className="flex flex-col gap-2">
          {hasWallet ? (
            <button
              onClick={payWithWallet}
              disabled={paying || !!txSent}
              className="flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
            >
              {paying ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Opening wallet…
                </>
              ) : txSent ? (
                <>Transaction sent — waiting for confirmation…</>
              ) : (
                <>
                  <Wallet className="size-4" />
                  Pay {order.cryptoSymbol} with MetaMask
                </>
              )}
            </button>
          ) : (
            <a
              href="https://metamask.io/download/"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl border border-border px-4 py-3 font-medium text-foreground transition hover:bg-accent/40"
            >
              <Wallet className="size-4" /> Install MetaMask to pay in one click
            </a>
          )}
          {payError && (
            <p className="text-center text-sm text-destructive">{payError}</p>
          )}
          {txSent && (
            <p className="text-center text-xs text-muted-foreground">
              Transaction broadcast. Keep this page open — it confirms
              automatically.
            </p>
          )}
        </div>
      )}

      <p className="text-xs leading-relaxed text-zinc-500">
        Send the exact amount from any wallet. A small dust value is included so
        your payment is matched to this order. Don&apos;t reuse this address for
        other orders.
      </p>

      <a href="/" className="text-center text-sm text-zinc-500 hover:text-zinc-300">
        ← Cancel and start over
      </a>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs uppercase tracking-widest text-zinc-500">
        {label}
      </span>
      <div className="flex flex-col">{children}</div>
    </div>
  );
}

function StatusRow({
  order,
  mins,
  secs,
}: {
  order: PublicOrder;
  mins: number;
  secs: number;
}) {
  const detecting = order.status === "detected";
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span
          className={`inline-block size-2.5 rounded-full ${
            detecting
              ? "bg-amber-400"
              : "bg-zinc-500 animate-pulse"
          }`}
        />
        <span className="text-sm text-zinc-200">
          {detecting
            ? `Payment detected · ${order.confirmations}/${order.requiredConfirmations} confirmations`
            : "Waiting for payment…"}
        </span>
      </div>
      <span className="font-mono text-sm text-zinc-400">
        {mins}:{secs.toString().padStart(2, "0")}
      </span>
    </div>
  );
}
