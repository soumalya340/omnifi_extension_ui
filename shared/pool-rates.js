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

if (typeof globalThis !== "undefined") {
  globalThis.parseCompactNumber = parseCompactNumber;
  globalThis.parsePercent = parsePercent;
  globalThis.classifyHeader = classifyHeader;
  globalThis.estimatePoolReturn = estimatePoolReturn;
}
