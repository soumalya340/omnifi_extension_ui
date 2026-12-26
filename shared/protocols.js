/**
 * Protocols to detect in page text and URL-bearing attributes.
 * Add items as { id, name, needles } — any needle match counts as a hit.
 */
const PROTOCOLS_TO_SCAN = [
  {
    id: "orca",
    name: "Orca",
    needles: ["orca.so", "orca"],
    urls: ["https://www.orca.so/pools"],
  },
  {
    id: "aerodrome",
    name: "Aerodrome",
    needles: ["aero.xyz", "aerodrome"],
    urls: ["https://app.aero.xyz/liquidity/pools"],
  },
  {
    id: "uniswap",
    name: "Uniswap",
    needles: ["uniswap.org", "uniswap"],
    urls: ["https://app.uniswap.org/"],
  },
  {
    id: "pancakeswap",
    name: "PancakeSwap",
    needles: ["pancake.xyz", "pancakeswap", "pancake swap"],
    urls: [
      "https://pancake.xyz/liquidity/pools?chain=bsc&network=56&network=1&network=324&network=42161&network=59144&network=8453&network=204&network=143&network=4663&network=5042&network=8000001001",
    ],
  },
];

if (typeof globalThis !== "undefined") {
  globalThis.PROTOCOLS_TO_SCAN = PROTOCOLS_TO_SCAN;
}
