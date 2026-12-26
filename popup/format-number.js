/**
 * Compact ON: < 1000 plain; >= 1000 → K / M / B / T.
 * Compact OFF: full digits, no abbreviation (comma grouped).
 */
const COMPACT_NUMBERS_KEY = "compactNumbers";

let compactNumbersEnabled = true;

function isCompactNumbersEnabled() {
  return compactNumbersEnabled;
}

function setCompactNumbersEnabled(enabled) {
  compactNumbersEnabled = !!enabled;
}

function formatFullNumber(abs, sign) {
  if (Number.isInteger(abs)) return sign + abs.toLocaleString("en-US");
  return (
    sign +
    abs.toLocaleString("en-US", {
      maximumFractionDigits: 4,
      minimumFractionDigits: 0,
    })
  );
}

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

  if (!compactNumbersEnabled) {
    return formatFullNumber(abs, sign);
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

  return formatFullNumber(abs, sign);
}

function formatUsdc(value) {
  const abs = Math.abs(value);
  if (abs >= 1000 && compactNumbersEnabled) return `${formatReadableNumber(value)} USDC`;
  if (abs > 0 && abs < 0.000001) return "<0.000001 USDC";
  const digits = value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: abs < 1 ? 6 : 2,
  });
  return `${digits} USDC`;
}

/** Typed text -> "1,250,000.50": digits, commas, at most 6 decimals. */
function formatUsdcInput(text) {
  const [whole, ...rest] = String(text).replace(/[^\d.]/g, "").split(".");
  const grouped = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+$)/g, ",");
  if (!rest.length) return grouped;
  return `${grouped || "0"}.${rest.join("").slice(0, 6)}`;
}

function formatPageNumberMatch(match) {
  const hasDollar = match.includes("$");
  const n = Number(String(match).replace(/[$,]/g, ""));
  if (!Number.isFinite(n) || Math.abs(n) < 1000) return match;
  return `${hasDollar ? "$" : ""}${formatReadableNumber(n)}`;
}

function rewriteLongNumbersInText(text) {
  if (!text || !/\d/.test(text)) return text;
  if (!compactNumbersEnabled) return text;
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

function loadCompactNumbersSetting(callback) {
  const done = (enabled) => {
    setCompactNumbersEnabled(enabled);
    if (typeof callback === "function") callback(enabled);
  };
  if (!globalThis.chrome?.storage?.local) {
    done(true);
    return;
  }
  chrome.storage.local.get({ [COMPACT_NUMBERS_KEY]: true }, (result) => {
    done(result[COMPACT_NUMBERS_KEY] !== false);
  });
}

function saveCompactNumbersSetting(enabled, callback) {
  setCompactNumbersEnabled(enabled);
  if (!globalThis.chrome?.storage?.local) {
    if (typeof callback === "function") callback();
    return;
  }
  chrome.storage.local.set({ [COMPACT_NUMBERS_KEY]: !!enabled }, callback);
}

if (typeof globalThis !== "undefined") {
  globalThis.COMPACT_NUMBERS_KEY = COMPACT_NUMBERS_KEY;
  globalThis.formatReadableNumber = formatReadableNumber;
  globalThis.formatUsdc = formatUsdc;
  globalThis.formatUsdcInput = formatUsdcInput;
  globalThis.rewriteLongNumbersInText = rewriteLongNumbersInText;
  globalThis.isCompactNumbersEnabled = isCompactNumbersEnabled;
  globalThis.setCompactNumbersEnabled = setCompactNumbersEnabled;
  globalThis.loadCompactNumbersSetting = loadCompactNumbersSetting;
  globalThis.saveCompactNumbersSetting = saveCompactNumbersSetting;
}
