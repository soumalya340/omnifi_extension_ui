const SORT_KEY = "feesAscending";
let feesAscending = false;
let lastScan = { pools: [], matches: [], pending: true };

function setUrl(url) {
  const el = document.getElementById("page-url");
  try {
    el.textContent = url ? new URL(url).hostname : "This page";
  } catch {
    el.textContent = url || "This page";
  }
}

function setStatus(parts) {
  const status = document.getElementById("status");
  status.replaceChildren();
  for (const part of parts) {
    if (part && typeof part === "object" && part.kind === "number") {
      status.append(numberSpan(part.value));
    } else {
      status.append(document.createTextNode(String(part)));
    }
  }
}

function parseAmount(raw) {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[$,\s]/g, "");
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/** Orders { pool, fees } rows by fees; pools without fee data always go last. */
function sortByFees(rows, ascending) {
  return [...rows].sort((a, b) => {
    if (a.fees == null || b.fees == null) return (a.fees == null) - (b.fees == null);
    return ascending ? a.fees - b.fees : b.fees - a.fees;
  });
}

function bindSortButton() {
  const button = document.getElementById("sort-button");
  const apply = (ascending) => {
    feesAscending = ascending;
    button.textContent = ascending ? "Fees: low to high ↑" : "Fees: high to low ↓";
    renderYields();
  };
  const storage = globalThis.chrome?.storage?.local;
  storage?.get({ [SORT_KEY]: false }, (saved) => apply(saved[SORT_KEY] === true));
  button.addEventListener("click", () => {
    apply(!feesAscending);
    storage?.set({ [SORT_KEY]: feesAscending });
  });
}

function renderYields() {
  const amount = parseAmount(document.getElementById("amount-input").value);
  const list = document.getElementById("yields");
  const note = document.getElementById("yield-note");
  const sortButton = document.getElementById("sort-button");
  list.replaceChildren();
  sortButton.hidden = true;

  if (!Number.isFinite(amount) || amount < 0) {
    note.textContent = "Enter a USDC amount to estimate fees.";
    return;
  }

  const pools = lastScan.pools || [];
  if (!pools.length) {
    note.textContent = "No pools scraped on this page yet. Reload the tab.";
    return;
  }

  let missingFees = 0;
  const rows = pools.map((pool) => ({ pool, fees: estimateDailyFees(amount, pool) }));
  for (const { pool, fees } of sortByFees(rows, feesAscending)) {
    const li = document.createElement("li");
    li.className = "yield-row";

    const left = document.createElement("div");
    const name = document.createElement("span");
    name.className = "pool-name";
    name.textContent = pool.name;
    left.append(name);
    const bits = [];
    if (pool.feePercent != null) bits.push(`Fee tier ${pool.feePercent}%`);
    if (pool.tvl != null) bits.push(`TVL $${formatReadableNumber(pool.tvl)}`);
    if (bits.length) left.append(metaLine(bits.join(" · ")));

    const right = document.createElement("div");
    right.className = "pool-result";
    const value = document.createElement("span");
    value.className = "pool-return";
    if (fees == null) {
      missingFees += 1;
      value.textContent = "No fee data";
    } else {
      value.textContent = `${formatUsdc(fees)}/day`;
    }
    right.append(value);
    const yearly = pool.yieldIsDaily ? null : estimatePoolReturn(amount, pool);
    if (pool.apyPercent != null && yearly != null) {
      right.append(metaLine(`${formatUsdc(yearly)} / year at ${pool.apyPercent}% APR`));
    }

    li.append(left, right);
    list.append(li);
  }

  sortButton.hidden = pools.length - missingFees < 2;
  note.textContent =
    missingFees === pools.length
      ? "Pools found, but no fee data on the rows."
      : "Estimated fees per 24h, before any protocol cut.";
}

function metaLine(text) {
  const meta = document.createElement("p");
  meta.className = "pool-meta";
  meta.textContent = text;
  return meta;
}

/** Adds commas while typing and keeps the caret beside the same digit. */
function onAmountInput(event) {
  const input = event.target;
  const before = input.value.slice(0, input.selectionStart).replace(/[^\d.]/g, "").length;
  const fromEnd = input.value.length - input.selectionStart;
  input.value = formatUsdcInput(input.value);
  let caret = 0;
  if (fromEnd === 0) {
    caret = input.value.length;
  } else {
    for (let seen = 0; caret < input.value.length && seen < before; caret += 1) {
      if (input.value[caret] !== ",") seen += 1;
    }
  }
  input.setSelectionRange(caret, caret);
  renderYields();
}

function render(result) {
  lastScan = result || lastScan;
  const list = document.getElementById("matches");
  list.replaceChildren();

  const pools = lastScan.pools || [];
  const matches = lastScan.matches || [];

  if (lastScan.pending && !pools.length && !matches.length) {
    setStatus(["Reload this tab so OmniFi can scan the pools."]);
    list.hidden = true;
    renderYields();
    return;
  }

  if (pools.length) {
    setStatus([
      { kind: "number", value: pools.length },
      pools.length === 1 ? " pool scraped" : " pools scraped",
    ]);
  } else if (matches.length) {
    setStatus([
      { kind: "number", value: matches.length },
      matches.length === 1 ? " protocol found" : " protocols found",
      ", no pool rows yet.",
    ]);
  } else {
    setStatus(["No pools found on this page."]);
  }

  list.hidden = !matches.length;
  for (const name of matches) {
    const li = document.createElement("li");
    li.textContent = name;
    list.append(li);
  }
  renderYields();
}

function injectAndRescan(tabId) {
  chrome.scripting.executeScript(
    {
      target: { tabId },
      files: [
        "shared/protocols.js",
        "shared/pool-rates.js",
        "popup/format-number.js",
        "content/scan.js",
      ],
    },
    () => {
      chrome.tabs.sendMessage(tabId, { type: "RESCAN" }, (response) => {
        if (chrome.runtime.lastError || !response) {
          chrome.runtime.sendMessage({ type: "GET_SCAN" }, render);
          return;
        }
        render(response);
      });
    }
  );
}

function refreshScan() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab?.id) {
      setStatus(["No active tab."]);
      return;
    }
    setUrl(tab.url);
    chrome.tabs.sendMessage(tab.id, { type: "RESCAN" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        injectAndRescan(tab.id);
        return;
      }
      render(response);
    });
  });
}

function bindFormatToggle() {
  const toggle = document.getElementById("format-toggle");
  const apply = (enabled) => {
    toggle.checked = enabled;
    if (typeof globalThis.setCompactNumbersEnabled === "function") {
      globalThis.setCompactNumbersEnabled(enabled);
    }
    render(lastScan);
  };

  if (typeof globalThis.loadCompactNumbersSetting === "function") {
    globalThis.loadCompactNumbersSetting(apply);
  }

  toggle.addEventListener("change", () => {
    const enabled = toggle.checked;
    if (typeof globalThis.saveCompactNumbersSetting === "function") {
      globalThis.saveCompactNumbersSetting(enabled, () => apply(enabled));
    } else {
      apply(enabled);
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("amount-input").addEventListener("input", onAmountInput);
  bindFormatToggle();
  bindSortButton();
  renderYields();
  refreshScan();
});
