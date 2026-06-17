export type ChainId = "eth" | "bnb" | "sol" | "btc";

export type ChainConfig = {
  id: ChainId;
  name: string;
  symbol: string; // ETH | BNB | SOL | BTC
  decimals: number; // native token decimals
  chainIdEvm?: number; // EVM chain id (for EIP-681 URIs)
  explorerTx: string; // tx explorer url prefix
  explorerApi?: string; // read-only explorer REST root (Blockscout) for EVM detection
  rpcUrl: string;
  depositAddress: string;
  requiredConfirmations: number;
};

function env(key: string, fallback: string): string {
  const v = process.env[key];
  return v && v.trim().length > 0 ? v.trim() : fallback;
}

// Flip to testnet (Sepolia / BSC testnet) for free end-to-end testing.
export const TESTNET =
  process.env.USE_TESTNET === "true" ||
  process.env.NEXT_PUBLIC_USE_TESTNET === "true";

export const CHAINS: Record<ChainId, ChainConfig> = {
  eth: {
    id: "eth",
    name: TESTNET ? "Ethereum Sepolia" : "Ethereum",
    symbol: "ETH",
    decimals: 18,
    chainIdEvm: TESTNET ? 11155111 : 1,
    explorerTx: TESTNET
      ? "https://sepolia.etherscan.io/tx/"
      : "https://etherscan.io/tx/",
    explorerApi: env(
      "ETH_EXPLORER_API",
      TESTNET
        ? "https://eth-sepolia.blockscout.com"
        : "https://eth.blockscout.com",
    ),
    rpcUrl: env(
      "ETH_RPC_URL",
      TESTNET
        ? "https://ethereum-sepolia-rpc.publicnode.com"
        : "https://ethereum-rpc.publicnode.com",
    ),
    depositAddress: env("ETH_DEPOSIT_ADDRESS", ""),
    requiredConfirmations: Number(
      env("ETH_CONFIRMATIONS", TESTNET ? "2" : "12"),
    ),
  },
  bnb: {
    id: "bnb",
    name: TESTNET ? "BSC Testnet" : "BNB Smart Chain",
    symbol: "BNB",
    decimals: 18,
    chainIdEvm: TESTNET ? 97 : 56,
    explorerTx: TESTNET
      ? "https://testnet.bscscan.com/tx/"
      : "https://bscscan.com/tx/",
    explorerApi: env(
      "BNB_EXPLORER_API",
      TESTNET
        ? "https://bsc-testnet.blockscout.com"
        : "https://bsc.blockscout.com",
    ),
    rpcUrl: env(
      "BNB_RPC_URL",
      TESTNET
        ? "https://bsc-testnet-rpc.publicnode.com"
        : "https://bsc-dataseed.binance.org",
    ),
    depositAddress: env("BNB_DEPOSIT_ADDRESS", ""),
    requiredConfirmations: Number(
      env("BNB_CONFIRMATIONS", TESTNET ? "2" : "12"),
    ),
  },
  sol: {
    id: "sol",
    name: "Solana",
    symbol: "SOL",
    decimals: 9,
    explorerTx: "https://solscan.io/tx/",
    rpcUrl: env("SOL_RPC_URL", "https://api.mainnet-beta.solana.com"),
    depositAddress: env("SOL_DEPOSIT_ADDRESS", ""),
    requiredConfirmations: Number(env("SOL_CONFIRMATIONS", "1")),
  },
  btc: {
    id: "btc",
    name: "Bitcoin",
    symbol: "BTC",
    decimals: 8,
    explorerTx: "https://mempool.space/tx/",
    rpcUrl: env("BTC_API_URL", "https://mempool.space/api"),
    depositAddress: env("BTC_DEPOSIT_ADDRESS", ""),
    requiredConfirmations: Number(
      env("BTC_CONFIRMATIONS", TESTNET ? "1" : "3"),
    ),
  },
};

export const CHAIN_LIST = Object.values(CHAINS);

export function getChain(id: string): ChainConfig {
  const c = CHAINS[id as ChainId];
  if (!c) throw new Error(`Unknown chain: ${id}`);
  return c;
}

export function isChainConfigured(c: ChainConfig): boolean {
  return c.depositAddress.length > 0;
}
