import type { DetectResult } from "./index";

type Input = {
  apiUrl: string; // mempool.space REST root, e.g. https://mempool.space/api
  depositAddress: string;
  expectedSats: bigint;
  requiredConfirmations: number;
};

type MempoolTx = {
  txid: string;
  status: { confirmed: boolean; block_height?: number };
  vout: { scriptpubkey_address?: string; value: number }[];
  vin: {
    prevout?: { scriptpubkey_address?: string };
    scriptsig_address?: string;
  }[];
};

// Use the mempool.space REST API (free, no key, read-only) to list transactions
// for the deposit address and match one whose received output total equals the
// expected amount in sats.
export async function detectBtc(input: Input): Promise<DetectResult> {
  const base = input.apiUrl.replace(/\/$/, "");

  const res = await fetch(`${base}/address/${input.depositAddress}/txs`, {
    headers: { accept: "application/json" },
    next: { revalidate: 0 },
  });
  if (!res.ok) throw new Error(`mempool.space ${res.status}`);
  const txs = (await res.json()) as MempoolTx[];

  let tipHeight: number | undefined;
  let best: DetectResult = { status: "none", confirmations: 0 };

  for (const tx of txs) {
    let received = 0;
    for (const v of tx.vout) {
      if (v.scriptpubkey_address === input.depositAddress) received += v.value;
    }
    if (BigInt(received) !== input.expectedSats) continue;

    if (!tx.status.confirmed) {
      if (best.status === "none") {
        const sender =
          tx.vin?.[0]?.prevout?.scriptpubkey_address ??
          tx.vin?.[0]?.scriptsig_address ??
          undefined;
        best = { status: "detected", txHash: tx.txid, fromAddress: sender, confirmations: 0 };
      }
      continue;
    }

    if (tipHeight === undefined) {
      const tipRes = await fetch(`${base}/blocks/tip/height`, { next: { revalidate: 0 } });
      tipHeight = Number(await tipRes.text());
    }
    const confirmations = tipHeight - (tx.status.block_height ?? tipHeight) + 1;
    const status: DetectResult["status"] =
      confirmations >= input.requiredConfirmations ? "confirmed" : "detected";
    if (status === "confirmed" || confirmations > best.confirmations) {
      const sender =
        tx.vin?.[0]?.prevout?.scriptpubkey_address ??
        tx.vin?.[0]?.scriptsig_address ??
        undefined;
      best = {
        status,
        txHash: tx.txid,
        fromAddress: sender,
        confirmations,
      };
    }
    if (status === "confirmed") return best;
  }

  return best;
}
