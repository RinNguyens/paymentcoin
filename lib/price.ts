import type { ChainConfig } from "./chains";

// Map our chain symbol -> CoinGecko coin id.
const COINGECKO_ID: Record<string, string> = {
  ETH: "ethereum",
  BNB: "binancecoin",
  SOL: "solana",
  BTC: "bitcoin",
};

const priceCache = new Map<string, { price: number; expiresAt: number }>();
const CACHE_MS = 30_000;

export async function getCryptoPriceUsd(symbol: string): Promise<number> {
  const cgId = COINGECKO_ID[symbol];
  if (!cgId) throw new Error(`No CoinGecko id for ${symbol}`);

  const cached = priceCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) return cached.price;

  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`;
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    // Next.js cache, refreshed every 60s at most.
    next: { revalidate: 60 },
  });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { [id: string]: { usd: number } };
  const price = json[cgId]?.usd;
  if (typeof price !== "number") throw new Error("Missing price from CoinGecko");

  priceCache.set(symbol, { price, expiresAt: Date.now() + CACHE_MS });
  return price;
}

// Convert a fiat amount (in cents) to a human-readable native crypto amount
// string for the given chain. Rounds to a sensible number of significant digits.
export async function fiatCentsToCryptoDisplay(
  fiatCents: number,
  chain: ChainConfig,
): Promise<string> {
  const usd = fiatCents / 100;
  const price = await getCryptoPriceUsd(chain.symbol);
  const cryptoAmount = usd / price;
  if (cryptoAmount <= 0) return "0";

  // Pick precision: enough significant digits to be unique but readable.
  let decimals: number;
  if (cryptoAmount >= 1) decimals = Math.min(8, chain.decimals);
  else if (cryptoAmount >= 0.01) decimals = Math.min(8, chain.decimals);
  else decimals = chain.decimals;

  return cryptoAmount.toFixed(decimals);
}
