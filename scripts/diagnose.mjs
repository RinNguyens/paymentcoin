import Database from "better-sqlite3";
import { createPublicClient, http, formatUnits } from "viem";
import { sepolia } from "viem/chains";

const DEPOSIT = "0xEF3d073E1DFC3882Cd4b7EBF18E61aE780c9950A";
const RPC = process.env.ETH_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

const db = new Database("./data/paymentcoin.db");
const orders = db.prepare("select * from orders order by created_at desc limit 5").all();

console.log("=== recent orders ===");
for (const o of orders) {
  console.log({
    id: o.id,
    chain: o.chain,
    status: o.status,
    expected_wei: o.crypto_amount,
    display: o.display_amount,
    fromBlock: o.from_block,
    txHash: o.tx_hash,
    confirmations: o.confirmations,
    createdAt: new Date(o.created_at).toISOString(),
  });
}

const pending = orders.find((o) => o.chain === "eth" && o.status === "pending");
if (!pending) {
  console.log("\nno pending ETH order found");
  process.exit(0);
}

const client = createPublicClient({
  chain: sepolia,
  transport: http(RPC, { timeout: 30_000 }),
});

const latest = await client.getBlockNumber();
const start = BigInt(pending.from_block || (latest - 128n));
console.log(
  "\nlatest block:",
  latest.toString(),
  "| fromBlock:",
  pending.from_block,
  "| window:",
  (latest - start + 1n).toString(),
  "blocks",
);
console.log("expected amount (wei):", pending.crypto_amount);
console.log("scanning for ANY tx to", DEPOSIT, "...\n");

let found = 0;
for (let n = latest; n >= start; n--) {
  const block = await client.getBlock({ blockNumber: n, includeTransactions: true });
  for (const tx of block.transactions) {
    if (typeof tx === "string") continue;
    if (tx.to?.toLowerCase() === DEPOSIT.toLowerCase()) {
      found++;
      const match = tx.value === BigInt(pending.crypto_amount);
      console.log(
        "TX",
        tx.hash,
        "\n  value wei:",
        tx.value.toString(),
        "(" + formatUnits(tx.value, 18) + " ETH)",
        "\n  block:",
        n.toString(),
        "| confirmations so far:",
        (latest - n + 1n).toString(),
        "\n  EXPECTED:",
        pending.crypto_amount,
        "(" + pending.display_amount + ")",
        "\n  MATCH:",
        match ? "✅ YES" : "❌ NO — amount differs (this is why it's not confirming)",
      );
    }
  }
}
console.log("\ntotal txs to deposit in window:", found);
db.close();
