/**
 * < 1000 → full number, no suffix (999 stays 999).
 * >= 1000 → always abbreviated: K, M, B (T for 1e12+ so digits never run on).
 */
function formatReadableNumber(value) {
  if (value == null || value === "") return "--";
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(n)) return "--";
  if (n === 0) return "0";

  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);

  if (abs < 1000) {
    if (Number.isInteger(abs)) return sign + String(abs);
    return sign + String(Number(abs.toFixed(4)));
  }

  const units = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];

  for (const [threshold, suffix] of units) {
    if (abs >= threshold) {
      const scaled = abs / threshold;
      const digits = scaled >= 100 ? 0 : 1;
      const pretty = Number(scaled.toFixed(digits)).toString();
      return `${sign}${pretty}${suffix}`;
    }
  }

  return sign + String(abs);
}

function formatPageNumberMatch(match) {
  const hasDollar = match.includes("$");
  const n = Number(String(match).replace(/[$,]/g, ""));
  if (!Number.isFinite(n) || Math.abs(n) < 1000) return match;
  return `${hasDollar ? "$" : ""}${formatReadableNumber(n)}`;
}

function rewriteLongNumbersInText(text) {
  if (!text || !/\d/.test(text)) return text;
  if (/(?:[$\d][\d,]*)\.\d+[KMBT]\b|\d+[KMBT]\b/.test(text) && !/\d{1,3}(?:,\d{3})+/.test(text)) {
    return text;
  }
  return text.replace(
    /\$?-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|\$?-?\d{7,}(?:\.\d+)?/g,
    formatPageNumberMatch
  );
}

function numberSpan(value) {
  const span = document.createElement("span");
  span.className = "num";
  span.textContent = formatReadableNumber(value);
  span.dataset.raw = String(value);
  return span;
}

if (typeof globalThis !== "undefined") {
  globalThis.formatReadableNumber = formatReadableNumber;
  globalThis.rewriteLongNumbersInText = rewriteLongNumbersInText;
}
