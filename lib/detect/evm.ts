import type { DetectResult } from "./index";

type Input = {
  explorerApi: string; // read-only explorer REST root, e.g. https://eth-sepolia.blockscout.com
  depositAddress: string;
  expectedAmountBase: bigint;
  requiredConfirmations: number;
};

type ExplorerTx = {
  hash: string;
  value: string; // wei, decimal string
  result: string | null; // "success" | "failed" | ...
  confirmations: number | string | null;
  from: { hash: string } | null;
  to: { hash: string } | null;
  block: number | null;
};

// Detect an incoming transfer to the deposit address equal to the expected
// amount, using a read-only explorer REST API (Blockscout, free, no key). This
// is one request and is far more reliable than scanning blocks.
export async function detectEvm(input: Input): Promise<DetectResult> {
  const base = input.explorerApi.replace(/\/$/, "");
  const addr = input.depositAddress.toLowerCase();

  const res = await fetch(`${base}/api/v2/addresses/${input.depositAddress}/transactions`, {
    headers: { accept: "application/json" },
    next: { revalidate: 0 },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`explorer ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { items?: ExplorerTx[] };

  let best: DetectResult = { status: "none", confirmations: 0 };

  for (const t of json.items ?? []) {
    const toAddr = t.to?.hash?.toLowerCase();
    if (toAddr !== addr) continue;
    if (BigInt(t.value) !== input.expectedAmountBase) continue;

    const success = t.result === "success";
    const confirmations = Number(t.confirmations ?? 0);
    const status: DetectResult["status"] =
      success && confirmations >= input.requiredConfirmations
        ? "confirmed"
        : "detected";

    if (status === "confirmed" || confirmations > best.confirmations) {
      best = {
        status,
        txHash: t.hash,
        fromAddress: t.from?.hash ?? undefined,
        confirmations,
      };
    }
    if (status === "confirmed") return best;
  }

  return best;
}
