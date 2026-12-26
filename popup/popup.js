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

function renderYields() {
  const amount = parseAmount(document.getElementById("amount-input").value);
  const list = document.getElementById("yields");
  const note = document.getElementById("yield-note");
  list.replaceChildren();

  if (!Number.isFinite(amount) || amount < 0) {
    note.textContent = "Enter an amount to estimate returns.";
    return;
  }

  const pools = lastScan.pools || [];
  if (!pools.length) {
    note.textContent = "No pools scraped on this page yet. Reload the tab.";
    return;
  }

  const estimate =
    typeof globalThis.estimatePoolReturn === "function"
      ? globalThis.estimatePoolReturn
      : () => null;

  let missingApy = 0;
  for (const pool of pools) {
    const li = document.createElement("li");
    li.className = "yield-row";

    const left = document.createElement("div");
    const name = document.createElement("span");
    name.className = "pool-name";
    name.textContent = pool.name;
    const meta = document.createElement("p");
    meta.className = "pool-meta";
    const bits = [];
    if (pool.apyPercent != null) {
      bits.push(`Yield ${formatReadableNumber(pool.apyPercent)}%`);
    }
    if (pool.tvl != null) {
      bits.push(`TVL $${formatReadableNumber(pool.tvl)}`);
    }
    meta.textContent = bits.join(" · ");
    left.append(name);
    if (bits.length) left.append(meta);

    const value = document.createElement("span");
    value.className = "pool-return";
    const result = estimate(amount, pool);
    if (result == null) {
      missingApy += 1;
      value.textContent = "No yield";
    } else {
      value.replaceChildren(document.createTextNode("$"), numberSpan(result));
    }

    li.append(left, value);
    list.append(li);
  }

  if (missingApy === pools.length) {
    note.textContent = "Pools found, but no yield % on the rows.";
  } else {
    note.replaceChildren(
      document.createTextNode("Estimated yearly return on "),
      numberSpan(amount),
      document.createTextNode(" from scraped pool yield.")
    );
  }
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
  document.getElementById("amount-input").addEventListener("input", renderYields);
  bindFormatToggle();
  renderYields();
  refreshScan();
});
