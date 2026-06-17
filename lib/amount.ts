// Helpers for converting between human-readable crypto amounts and smallest-unit
// integers (wei / lamports / sats), and for adding a unique "dust" so that two
// concurrent orders never share the same expected payment amount.

export function parseToBaseUnit(display: string, decimals: number): bigint {
  const s = display.trim();
  if (!/^\d*\.?\d*$/.test(s)) throw new Error(`Invalid amount: ${display}`);
  const [whole, frac = ""] = s.split(".");
  const fracPadded = (frac + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(fracPadded || "0");
}

export function formatBaseUnit(base: bigint, decimals: number): string {
  const neg = base < 0n;
  const abs = neg ? -base : abs0(base);
  const divisor = 10n ** BigInt(decimals);
  const whole = abs / divisor;
  const frac = abs % divisor;
  const fracStr = frac.toString().padStart(decimals, "0").replace(/0+$/, "");
  const out = fracStr.length ? `${whole}.${fracStr}` : whole.toString();
  return neg ? `-${out}` : out;
}

function abs0(b: bigint): bigint {
  return b < 0n ? -b : b;
}

// Per-chain dust range: kept visually negligible relative to the smallest unit,
// but as large as possible to minimise amount-collision probability.
//   EVM (18 dec): up to 1e9 wei      ≈ negligible
//   SOL  (9 dec): up to 1e7 lamports ≈ 0.00001 SOL
//   BTC  (8 dec): up to 9999 sats    ≈ $0.006
export function dustRangeFor(decimals: number): { min: number; max: number } {
  if (decimals >= 18) return { min: 1, max: 1_000_000_000 };
  if (decimals >= 9) return { min: 1, max: 10_000_000 };
  return { min: 1, max: 9_999 };
}

// Add a small unique offset (dust) in the smallest unit so each order has a
// globally-unique expected amount.
export function addUniqueDust(baseAmount: bigint, decimals: number): {
  base: bigint;
  display: string;
  dust: number;
} {
  const r = dustRangeFor(decimals);
  const dust = r.min + Math.floor(Math.random() * (r.max - r.min + 1));
  const withDust = baseAmount + BigInt(dust);
  return { base: withDust, display: formatBaseUnit(withDust, decimals), dust };
}

export function shortenAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}
