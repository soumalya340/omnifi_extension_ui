/** Pool fees controls, remembered between popups. */
const DEFAULT_VIEW = {
  checkFees: true,
  calculatorOpen: true,
  filtersOpen: false,
  minTvl: 0,
  minFees24h: 0,
  sortBy: "yours",
  feesAscending: false,
};
const view = { ...DEFAULT_VIEW };
// Ask the page itself only: hidden wallet iframes can reply first with no pools.
const TOP_FRAME = { frameId: 0 };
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

/** Orders rows by one of their numbers; rows without that number always go last. */
function sortRows(rows, key, ascending) {
  return [...rows].sort((a, b) => {
    if (a[key] == null || b[key] == null) return (a[key] == null) - (b[key] == null);
    return ascending ? a[key] - b[key] : b[key] - a[key];
  });
}

/** With a minimum set, a pool whose figure is unknown is left out. */
function passesFilters(row) {
  return (
    (!view.minTvl || (row.tvl != null && row.tvl >= view.minTvl)) &&
    (!view.minFees24h || (row.total != null && row.total >= view.minFees24h))
  );
}

/** What the closed Filters box says, e.g. "TVL $1M+ · Fees $1K+ · Sort: TVL ↓". */
function filterSummary({ minTvl, minFees24h, sortBy }) {
  const label = (select) => select.selectedOptions[0]?.textContent ?? "";
  const parts = [];
  if (view.minTvl) parts.push(`TVL ${label(minTvl)}`);
  if (view.minFees24h) parts.push(`Fees ${label(minFees24h)}`);
  parts.push(`Sort: ${label(sortBy)} ${view.feesAscending ? "↑" : "↓"}`);
  return parts.join(" · ");
}

function bindViewControls() {
  const storage = globalThis.chrome?.storage?.local;
  const toggle = document.getElementById("fees-toggle");
  const calculator = document.getElementById("calculator-toggle");
  const filters = document.getElementById("filters-toggle");
  const sortButton = document.getElementById("sort-button");
  const selects = {
    minTvl: document.getElementById("tvl-filter"),
    minFees24h: document.getElementById("fees-filter"),
    sortBy: document.getElementById("sort-by"),
  };

  const show = () => {
    toggle.checked = view.checkFees;
    document.getElementById("fees-body").hidden = !view.checkFees;
    calculator.setAttribute("aria-expanded", String(view.calculatorOpen));
    document.getElementById("calculator-body").hidden = !view.calculatorOpen;
    for (const [key, select] of Object.entries(selects)) select.value = String(view[key]);
    // "Your fees" only exists while the calculator is open.
    selects.sortBy.querySelector('[value="yours"]').disabled = !view.calculatorOpen;
    if (!view.calculatorOpen && view.sortBy === "yours") selects.sortBy.value = "total";
    sortButton.textContent = view.feesAscending ? "↑" : "↓";
    filters.setAttribute("aria-expanded", String(view.filtersOpen));
    document.getElementById("filters-body").hidden = !view.filtersOpen;
    document.getElementById("filters-summary").textContent = view.filtersOpen
      ? ""
      : filterSummary(selects);
    const order = view.feesAscending ? "Lowest first" : "Highest first";
    sortButton.title = order;
    sortButton.setAttribute("aria-label", `Sort order: ${order.toLowerCase()}`);
    renderYields();
  };
  const update = (change) => {
    Object.assign(view, change);
    storage?.set(change);
    show();
  };

  storage?.get(DEFAULT_VIEW, (saved) => {
    Object.assign(view, saved);
    show();
  });
  toggle.addEventListener("change", () => update({ checkFees: toggle.checked }));
  calculator.addEventListener("click", () => update({ calculatorOpen: !view.calculatorOpen }));
  filters.addEventListener("click", () => update({ filtersOpen: !view.filtersOpen }));
  sortButton.addEventListener("click", () => update({ feesAscending: !view.feesAscending }));
  selects.minTvl.addEventListener("change", (e) => update({ minTvl: Number(e.target.value) }));
  selects.minFees24h.addEventListener("change", (e) =>
    update({ minFees24h: Number(e.target.value) })
  );
  selects.sortBy.addEventListener("change", (e) => update({ sortBy: e.target.value }));
}

function formatUsd(value) {
  return `$${formatReadableNumber(Number(value.toFixed(2)))}`;
}

/** Uniswap only lists pools under /explore/pools. */
function isUniswapWithoutPools(url) {
  if (!URL.canParse(url || "")) return false;
  const { hostname, pathname } = new URL(url);
  return hostname === "app.uniswap.org" && !pathname.startsWith("/explore/pools");
}

function renderYields() {
  const list = document.getElementById("yields");
  const note = document.getElementById("yield-note");
  list.replaceChildren();
  if (!view.checkFees) return;

  const pools = lastScan.pools || [];
  if (!pools.length) {
    note.textContent = isUniswapWithoutPools(lastScan.url)
      ? "This Uniswap page has no pool list. Open Explore, then Pools."
      : "No pools scraped on this page yet. Reload the tab.";
    return;
  }

  const amount = parseAmount(document.getElementById("amount-input").value);
  const hasAmount = view.calculatorOpen && Number.isFinite(amount) && amount > 0;
  const rows = pools.map((pool) => ({
    pool,
    tvl: pool.tvl ?? null,
    total: poolFees24h(pool),
    yours: hasAmount ? estimateDailyFees(amount, pool) : null,
  }));
  const shown = rows.filter(passesFilters);

  // Without an amount there is no share to rank, so use the total fees on show.
  const sortKey = view.sortBy === "yours" && !hasAmount ? "total" : view.sortBy;
  for (const row of sortRows(shown, sortKey, view.feesAscending)) {
    list.append(poolRow(row, hasAmount ? amount : null));
  }

  if (!shown.length) {
    note.textContent = "No pools match these filters. Try a lower minimum.";
    return;
  }
  const count =
    shown.length === rows.length ? "" : `${shown.length} of ${rows.length} pools. `;
  note.textContent =
    count +
    (hasAmount
      ? "Your 24h estimate, before protocol cut."
      : view.calculatorOpen
        ? "Enter an amount to see your share."
        : "Total fees each pool made in 24h.");
}

/** One pool. With no amount, the right side shows the pool's total fees instead. */
function poolRow({ pool, total, yours }, amount) {
  const li = document.createElement("li");
  li.className = "yield-row";

  const left = document.createElement("div");
  const name = document.createElement("span");
  name.className = "pool-name";
  name.textContent = pool.name;
  left.append(name);
  if (pool.feePercent != null) {
    const tier = document.createElement("span");
    tier.className = "pool-tier";
    tier.title = "Fee tier";
    tier.textContent = `${pool.feePercent}%`;
    left.append(tier);
  }
  const bits = [];
  if (pool.tvl != null) bits.push(`TVL ${formatUsd(pool.tvl)}`);
  if (amount != null && total != null) bits.push(`24h fees ${formatUsd(total)}`);
  if (bits.length) left.append(metaLine(bits.join(" · ")));

  const right = document.createElement("div");
  right.className = "pool-result";
  const value = document.createElement("span");
  value.className = "pool-return";
  right.append(value);
  if (amount == null && total != null) {
    value.classList.add("is-total");
    value.textContent = formatUsd(total);
    right.append(metaLine("24h fees"));
  } else if (amount == null || yours == null) {
    value.classList.add("is-empty");
    value.textContent = "No fee data";
  } else {
    value.textContent = `${formatUsdc(yours)}/day`;
  }
  const yearly =
    amount == null || pool.yieldIsDaily ? null : estimatePoolReturn(amount, pool);
  if (pool.apyPercent != null && yearly != null) {
    right.append(metaLine(`${formatUsdc(yearly)}/yr at ${pool.apyPercent}% APR`));
  }

  li.append(left, right);
  return li;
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
  renderCurrencyNote();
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

  document.getElementById("status").dataset.state = pools.length ? "live" : "idle";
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
        "content/annotate.js",
      ],
    },
    () => {
      // Browser pages refuse injection; the GET_SCAN fallback below covers them.
      chrome.scripting
        .insertCSS({ target: { tabId }, files: ["content/annotate.css"] })
        .catch(() => {});
      chrome.tabs.sendMessage(tabId, { type: "RESCAN" }, TOP_FRAME, (response) => {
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
    chrome.tabs.sendMessage(tab.id, { type: "RESCAN" }, TOP_FRAME, (response) => {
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

/** Switches the content script reads from storage to mark up the DEX page. */
function bindPageToggles() {
  const storage = globalThis.chrome?.storage?.local;
  const toggles = {
    lowLiquidityWarning: document.getElementById("low-liquidity-toggle"),
    showPageFees: document.getElementById("page-fees-toggle"),
  };
  for (const [key, toggle] of Object.entries(toggles)) {
    storage?.get({ [key]: true }, (saved) => {
      toggle.checked = saved[key];
    });
    toggle.addEventListener("change", () => storage?.set({ [key]: toggle.checked }));
  }
}

/** The $100K limit and the popup's figures only work on dollar prices. */
function renderCurrencyNote() {
  const note = document.getElementById("currency-note");
  const { currency } = lastScan;
  note.hidden = !currency || currency === "$";
  note.textContent = note.hidden
    ? ""
    : `This site shows prices in ${currency}. Switch it to USD for the low liquidity warning.`;
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("amount-input").addEventListener("input", onAmountInput);
  bindFormatToggle();
  bindPageToggles();
  bindViewControls();
  renderYields();
  refreshScan();
});