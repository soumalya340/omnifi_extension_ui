(() => {
  const protocols = Array.isArray(globalThis.PROTOCOLS_TO_SCAN)
    ? globalThis.PROTOCOLS_TO_SCAN
    : [];
  const parseNumber =
    typeof globalThis.parseCompactNumber === "function"
      ? globalThis.parseCompactNumber
      : () => null;
  const parsePct =
    typeof globalThis.parsePercent === "function"
      ? globalThis.parsePercent
      : () => null;
  const headerKey =
    typeof globalThis.classifyHeader === "function"
      ? globalThis.classifyHeader
      : () => null;

  const ATTRS = ["href", "src", "action", "cite", "poster", "data", "srcset"];
  const PAIR_RE = /^[A-Za-z0-9]{1,16}\s*\/\s*[A-Za-z0-9]{1,16}$/;
  const poolsByName = new Map();

  // Order of the dollar columns in each site's pool rows.
  const DOLLAR_COLUMNS = {
    "orca.so": ["volume", "tvl", "fees24h", "rewards24h"],
    "aerodrome.finance": ["volume", "fees24h", "tvl"],
    "uniswap.org": ["tvl", "volume"],
    "pancakeswap.finance": ["tvl", "volume"],
    "pancake.xyz": ["tvl", "volume"],
  };
  const siteHost = Object.keys(DOLLAR_COLUMNS).find(
    (host) => location.hostname === host || location.hostname.endsWith(`.${host}`)
  );
  const dollarColumns = DOLLAR_COLUMNS[siteHost] || ["volume", "tvl"];

  function needlesFor(entry) {
    if (typeof entry === "string") return [entry];
    const fromNeedles = Array.isArray(entry.needles) ? entry.needles : [];
    const extras = [entry.name, entry.id].filter(Boolean);
    return [...fromNeedles, ...extras];
  }

  function labelFor(entry) {
    if (typeof entry === "string") return entry;
    return entry.name || entry.id || String(entry);
  }

  function matchesFromHost() {
    const host = (location.hostname || "").replace(/^www\./, "").toLowerCase();
    const href = (location.href || "").toLowerCase();
    const found = [];
    for (const entry of protocols) {
      const hit = needlesFor(entry).some((raw) => {
        const needle = String(raw).trim().toLowerCase();
        if (!needle) return false;
        if (needle.includes(".")) {
          return host.includes(needle.replace(/^www\./, "")) || href.includes(needle);
        }
        return host.includes(needle) || href.includes(needle);
      });
      if (hit) found.push(labelFor(entry));
    }
    return found;
  }

  function collectHaystack(root) {
    const parts = [];
    if (root.innerText) parts.push(root.innerText);
    const nodes = root.querySelectorAll("*");
    for (const el of nodes) {
      for (const name of ATTRS) {
        const value = el.getAttribute?.(name);
        if (value) parts.push(value);
      }
      for (const attr of el.attributes || []) {
        if (attr.name.startsWith("data-") && attr.value) parts.push(attr.value);
      }
    }
    return parts.join("\n");
  }

  function findMatches(haystack) {
    const found = new Set(matchesFromHost());
    if (!protocols.length || !haystack) return [...found];
    const lower = haystack.toLowerCase();
    for (const entry of protocols) {
      const hit = needlesFor(entry).some((raw) => {
        const needle = String(raw).trim().toLowerCase();
        return needle && lower.includes(needle);
      });
      if (hit) found.add(labelFor(entry));
    }
    return [...found];
  }

  function firstLine(text) {
    return String(text || "")
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) || "";
  }

  function cellChildren(row) {
    const cells = [
      ...row.querySelectorAll(':scope > [role="cell"], :scope > [role="gridcell"], :scope > td, :scope > th'),
    ];
    if (cells.length) return cells;
    return [...row.children];
  }

  function parseNamedRow(name, apyText, volumeText, tvlText, feesText, rewardsText, extra) {
    const pool = {
      name,
      apyPercent: parsePct(apyText),
      volume: parseNumber(volumeText),
      tvl: parseNumber(tvlText),
      fees24h: parseNumber(feesText),
      rewards24h: parseNumber(rewardsText),
    };
    if (extra && Object.keys(extra).length) pool.extra = extra;
    return pool;
  }

  function scrapeMappedRows(headerEls, rowEls) {
    const keys = headerEls.map((el) => headerKey(el.innerText));
    if (!keys.includes("name") && !keys.includes("apy") && !keys.includes("tvl")) {
      return [];
    }
    const pools = [];
    for (const row of rowEls) {
      const cells = cellChildren(row);
      if (!cells.length) continue;
      const byKey = {};
      const extra = {};
      cells.forEach((cell, i) => {
        const key = keys[i];
        const text = cell.innerText.trim();
        if (!key || key === "ignore") return;
        if (key === "name") byKey.name = firstLine(text);
        else if (key === "apy") byKey.apy = text;
        else if (key === "volume") byKey.volume = text;
        else if (key === "tvl") byKey.tvl = text;
        else if (key === "fees") byKey.fees = text;
        else if (key === "rewards") byKey.rewards = text;
        else extra[key] = text;
      });
      const name = byKey.name || firstLine(row.innerText);
      if (!name || name.length > 80) continue;
      if (/^pool$/i.test(name) || headerKey(name)) continue;
      pools.push(
        parseNamedRow(
          name,
          byKey.apy,
          byKey.volume,
          byKey.tvl,
          byKey.fees,
          byKey.rewards,
          extra
        )
      );
    }
    return pools;
  }

  function scrapeTables(root) {
    const pools = [];
    const tables = root.querySelectorAll("table, [role='table'], [role='grid']");
    for (const table of tables) {
      const headerRow =
        table.querySelector("thead tr, [role='row']:has([role='columnheader']), tr");
      if (!headerRow) continue;
      const headers = cellChildren(headerRow);
      const bodyRows = [...table.querySelectorAll("tbody tr, [role='row']")].filter(
        (row) => row !== headerRow && !row.querySelector("[role='columnheader'], th")
      );
      pools.push(...scrapeMappedRows(headers, bodyRows));
    }
    return pools;
  }

  function scrapeHeaderFollowedByRows(root) {
    const leaves = [...root.querySelectorAll("div, span, p, th, button")];
    const hits = [];
    for (const el of leaves) {
      if (el.children.length > 2) continue;
      const key = headerKey(el.innerText);
      if (key) hits.push({ el, key, text: el.innerText.trim() });
    }
    const byParent = new Map();
    for (const hit of hits) {
      const parent = hit.el.parentElement;
      if (!parent) continue;
      const list = byParent.get(parent) || [];
      list.push(hit);
      byParent.set(parent, list);
    }
    let best = null;
    for (const [parent, list] of byParent) {
      const keys = new Set(list.map((item) => item.key));
      if (keys.size < 3) continue;
      if (!best || keys.size > best.keys) best = { parent, list, keys: keys.size };
    }
    if (!best) return [];
    const headerRow = best.parent;
    const headers = cellChildren(headerRow);
    const container = headerRow.parentElement;
    if (!container) return [];
    const rows = [...container.children].filter((child) => child !== headerRow);
    return scrapeMappedRows(headers, rows);
  }

  function climbRow(el) {
    let cur = el;
    for (let i = 0; i < 10 && cur; i += 1) {
      const text = cur.innerText || "";
      const percents = text.match(/[\d,.]+%/g) || [];
      const dollars = text.match(/\$[\d,]+(?:\.\d+)?/g) || [];
      if (percents.length && dollars.length && text.length < 800) return cur;
      cur = cur.parentElement;
    }
    return el.parentElement;
  }

  function scrapePairRows(root) {
    const pools = [];
    const seen = new Set();
    const nodes = root.querySelectorAll("a, div, span, p, td");
    for (const el of nodes) {
      if (el.children.length > 4) continue;
      const name = firstLine(el.innerText);
      if (!PAIR_RE.test(name) || /\b(TVL|Farms)\b/i.test(name)) continue;
      const row = el.closest("tr, [role='row'], a") || climbRow(el);
      if (!row || seen.has(row)) continue;
      seen.add(row);
      const text = row.innerText || "";
      const percents = [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*%/g)].map((m) =>
        Number(m[1])
      );
      const dollars = [...text.matchAll(/\$\d[\d,]*(?:\.\d+)?(?:[KMBT]\b)?/gi)].map((m) =>
        parseNumber(m[0])
      );
      let feePercent = null;
      let apyPercent = percents[0] ?? null;
      if (percents.length >= 2 && percents[0] <= 5) {
        feePercent = percents[0];
        apyPercent = percents[1];
      } else if (siteHost === "aerodrome.finance") {
        // A lone percent here is the fee tier; the APR columns read N/A.
        feePercent = percents[0] ?? null;
        apyPercent = null;
      }
      const amounts = {};
      dollarColumns.forEach((key, i) => {
        amounts[key] = dollars[i] ?? null;
      });
      pools.push({
        name,
        feePercent,
        apyPercent: Number.isFinite(apyPercent) ? apyPercent : null,
        // Orca's "Yield / TVL" column covers 24h, not a year.
        yieldIsDaily: siteHost === "orca.so",
        volume: null,
        tvl: null,
        fees24h: null,
        rewards24h: null,
        ...amounts,
      });
    }
    return pools;
  }

  function remember(pools) {
    for (const pool of pools) {
      if (!pool?.name) continue;
      const key = globalThis.poolKey(pool);
      const prev = poolsByName.get(key);
      if (!prev || completeness(pool) >= completeness(prev)) {
        poolsByName.set(key, pool);
      }
    }
  }

  function completeness(pool) {
    return ["apyPercent", "tvl", "volume", "fees24h"].filter(
      (key) => pool[key] != null
    ).length;
  }

  function scrape(root) {
    // Biggest pool last, so it wins when pair and fee tier are both equal.
    const pairs = scrapePairRows(root).sort((a, b) => (a.tvl ?? 0) - (b.tvl ?? 0));
    const pairNames = new Set(pairs.map((pool) => pool.name.toLowerCase()));
    const mapped = [...scrapeTables(root), ...scrapeHeaderFollowedByRows(root)];
    remember(mapped.filter((pool) => !pairNames.has(pool.name.toLowerCase())));
    remember(pairs);
    return [...poolsByName.values()];
  }

  function payload() {
    const root = document.documentElement || document.body;
    const matches = root ? findMatches(collectHaystack(root)) : matchesFromHost();
    const pools = root ? scrape(root) : [...poolsByName.values()];
    return {
      type: "SCAN_RESULTS",
      url: location.href,
      matches,
      pools,
      currency: globalThis.omnifiPageCurrency?.() ?? null,
      protocolCount: protocols.length,
    };
  }

  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "CODE",
    "PRE",
  ]);

  // Text node -> { raw: the site's text, shown: what we last wrote }.
  const pageNumberOriginals = new WeakMap();

  function formatPageNumbers(root) {
    const rewrite = globalThis.rewriteLongNumbersInText;
    if (typeof rewrite !== "function" || !root) return;
    const compact =
      typeof globalThis.isCompactNumbersEnabled === "function"
        ? globalThis.isCompactNumbersEnabled()
        : true;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || SKIP_TAGS.has(parent.tagName)) {
          return NodeFilter.FILTER_REJECT;
        }
        if (parent.closest("input, textarea, [contenteditable='true']")) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!node.nodeValue || !/\d/.test(node.nodeValue)) {
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const saved = pageNumberOriginals.get(node);
      // If the text isn't what we wrote, the site updated it: use the new value.
      const raw = saved && saved.shown === node.nodeValue ? saved.raw : node.nodeValue;
      const next = compact ? rewrite(raw) : raw;
      pageNumberOriginals.set(node, { raw, shown: next });
      if (next !== node.nodeValue) node.nodeValue = next;
    }
  }

  function report() {
    const data = payload();
    formatPageNumbers(document.body || document.documentElement);
    chrome.runtime.sendMessage(data);
    return data;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "RESCAN") {
      sendResponse(payload());
    }
  });

  if (typeof globalThis.loadCompactNumbersSetting === "function") {
    globalThis.loadCompactNumbersSetting(() => report());
  } else {
    report();
  }

  if (globalThis.chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      const key = globalThis.COMPACT_NUMBERS_KEY || "compactNumbers";
      if (area !== "local" || !changes[key]) return;
      if (typeof globalThis.setCompactNumbersEnabled === "function") {
        globalThis.setCompactNumbersEnabled(changes[key].newValue !== false);
      }
      formatPageNumbers(document.body || document.documentElement);
    });
  }

  let timer = 0;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(report, 500);
  });

  const start = () => {
    if (!document.documentElement) return;
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
