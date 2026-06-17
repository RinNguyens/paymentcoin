import type { Order } from "@/lib/db/schema";
import { getChain } from "@/lib/chains";
import { detectEvm } from "./evm";
import { detectSol } from "./sol";
import { detectBtc } from "./btc";

export type DetectResult = {
  status: "none" | "detected" | "confirmed";
  txHash?: string;
  fromAddress?: string;
  confirmations: number;
};

// Inspect the deposit address for a matching incoming payment. Returns the best
// match found (most-confirmations tx that equals the order's expected amount).
export async function detectPayment(order: Order): Promise<DetectResult> {
  const chain = getChain(order.chain);
  const expected = BigInt(order.cryptoAmount);

  switch (chain.id) {
    case "eth":
    case "bnb":
      return detectEvm({
        explorerApi: chain.explorerApi!,
        depositAddress: order.depositAddress,
        expectedAmountBase: expected,
        requiredConfirmations: chain.requiredConfirmations,
      });
    case "sol":
      return detectSol({
        rpcUrl: chain.rpcUrl,
        depositAddress: order.depositAddress,
        expectedLamports: expected,
        requiredConfirmations: chain.requiredConfirmations,
      });
    case "btc":
      return detectBtc({
        apiUrl: chain.rpcUrl,
        depositAddress: order.depositAddress,
        expectedSats: expected,
        requiredConfirmations: chain.requiredConfirmations,
      });
  }
}
