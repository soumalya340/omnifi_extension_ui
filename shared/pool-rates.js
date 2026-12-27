/**
 * Shared pool helpers for the content scraper and popup.
 * Return estimate: amount * (scraped yield% / 100).
 */
function parseCompactNumber(text) {
  if (text == null) return null;
  const raw = String(text).trim();
  if (!raw) return null;
  const cleaned = raw.replace(/[$,]/g, "").replace(/\s+/g, "");
  const match = cleaned.match(/^(-?\d+(?:\.\d+)?)([kKmMbBtT])?/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const suffix = (match[2] || "").toUpperCase();
  const mul = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[suffix] || 1;
  return value * mul;
}

function parsePercent(text) {
  if (text == null) return null;
  const match = String(text).match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function classifyHeader(text) {
  const t = String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  if (!t || t.length > 48) return null;
  if (t === "pool" || t === "name" || t === "pair" || t === "market") return "name";
  if (t.includes("yield") || /\bapy\b/.test(t) || /\bapr\b/.test(t)) return "apy";
  if (t.includes("volume")) return "volume";
  if (t === "tvl" || t.startsWith("tvl ")) return "tvl";
  if (t.includes("fee tier")) return "ignore";
  if (t.includes("fee")) return "fees";
  if (t.includes("reward")) return "rewards";
  if (t.includes("price") || t.includes("trend")) return "ignore";
  return null;
}

function estimatePoolReturn(amountUsd, pool) {
  if (!Number.isFinite(amountUsd) || amountUsd < 0) return null;
  const rate = Number(pool?.apyPercent);
  if (!Number.isFinite(rate)) return null;
  return amountUsd * (rate / 100);
}

/** The same pair can exist at several fee tiers; each is its own pool. */
function poolKey(pool) {
  return `${String(pool.name).toLowerCase()}|${pool.feePercent ?? ""}`;
}

/**
 * All swap fees the pool made in the last 24h, in USD.
 * Uses the site's fee figure, or volume * fee tier when it shows none.
 */
function poolFees24h(pool) {
  let fees = pool?.fees24h;
  if (fees == null && pool?.volume != null && pool?.feePercent != null) {
    fees = pool.volume * (pool.feePercent / 100);
  }
  return Number.isFinite(fees) ? fees : null;
}

/**
 * Share of the pool's last-24h swap fees for a deposit of amountUsd.
 * Gross: ignores protocol cuts and concentrated-liquidity ranges.
 */
function estimateDailyFees(amountUsd, pool) {
  if (!Number.isFinite(amountUsd) || amountUsd < 0) return null;
  if (!(pool?.tvl > 0)) return null;
  const fees = poolFees24h(pool);
  if (fees == null) return null;
  return fees * (amountUsd / (pool.tvl + amountUsd));
}

if (typeof globalThis !== "undefined") {
  globalThis.poolKey = poolKey;
  globalThis.poolFees24h = poolFees24h;
  globalThis.estimateDailyFees = estimateDailyFees;
  globalThis.parseCompactNumber = parseCompactNumber;
  globalThis.parsePercent = parsePercent;
  globalThis.classifyHeader = classifyHeader;
  globalThis.estimatePoolReturn = estimatePoolReturn;
}
