import { Connection, PublicKey } from "@solana/web3.js";
import type { DetectResult } from "./index";

type Input = {
  rpcUrl: string;
  depositAddress: string;
  expectedLamports: bigint;
  requiredConfirmations: number;
};

// Look at the most recent signature activity on the deposit address and check
// for a System Program transfer of exactly the expected amount.
export async function detectSol(input: Input): Promise<DetectResult> {
  const connection = new Connection(input.rpcUrl, "confirmed");
  const address = new PublicKey(input.depositAddress);

  let signatures: { signature: string; err: unknown; confirmationStatus?: string }[];
  try {
    signatures = await connection.getSignaturesForAddress(address, { limit: 25 });
  } catch (e) {
    throw new Error(`SOL RPC error: ${(e as Error).message}`);
  }

  let best: DetectResult = { status: "none", confirmations: 0 };

  for (const s of signatures) {
    if (s.err) continue;
    const tx = await connection.getParsedTransaction(s.signature, {
      maxSupportedTransactionVersion: 0,
    });
    if (!tx) continue;

    for (const ix of tx.transaction.message.instructions) {
      const parsed = "parsed" in ix ? (ix as { parsed?: unknown }).parsed : undefined;
      if (!parsed || typeof parsed !== "object") continue;
      const p = parsed as {
        type?: string;
        info?: {
          source?: string;
          destination?: string;
          lamports?: string | number;
        };
      };
      if (p.type !== "transfer") continue;
      const dest = p.info?.destination;
      const lamports = p.info?.lamports;
      if (!dest || lamports === undefined) continue;
      if (dest !== input.depositAddress) continue;
      if (BigInt(lamports) !== input.expectedLamports) continue;

      const status = s.confirmationStatus;
      // Solana finality is fast. Treat "confirmed" as good enough for >=1 conf.
      const confirmations =
        status === "finalized" ? 32 : status === "confirmed" ? 1 : 0;
      const result: DetectResult["status"] =
        confirmations >= input.requiredConfirmations ? "confirmed" : "detected";
      if (result === "confirmed" || confirmations > best.confirmations) {
        best = {
          status: result,
          txHash: s.signature,
          fromAddress: p.info?.source ?? undefined,
          confirmations,
        };
      }
      if (result === "confirmed") return best;
    }
  }

  return best;
}
