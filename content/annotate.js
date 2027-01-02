/**
 * Marks up the DEX's own pool list: fades and labels low-liquidity pools, and
 * shows 24h fees where the site doesn't: 24h volume * fee tier, or on
 * Aerodrome the daily average of its 48h fees.
 */
(() => {
  const LOW_LIQUIDITY_USD = 100_000;
  const SETTINGS = { lowLiquidityWarning: true, showPageFees: true };
  const ATTRS = ["data-omnifi-low", "data-omnifi-warning", "data-omnifi-fees"];
  const settings = { ...SETTINGS };

  const textOf = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();

  /** "£39.1M" -> { symbol: "£", value: 39100000 }; null when it isn't money. */
  function parseMoney(text) {
    const match = text.match(/^<?\s*([^\d\s.,<-]{1,4})\s*(\d[\d,]*(?:\.\d+)?\s*[KMBT]?)$/i);
    const value = match ? globalThis.parseCompactNumber(match[2]) : null;
    return value == null ? null : { symbol: match[1], value };
  }

  /** The last percentage in the text; null for dynamic fees and "<0.01%". */
  function parseFeeTier(text) {
    const all = [...text.matchAll(/(<?)\s*(\d+(?:\.\d+)?)\s*%/g)];
    const last = all.at(-1);
    return last && !last[1] ? Number(last[2]) : null;
  }

  const isTvl = (label) => /^tvl$/i.test(label);
  /** Only a one-day column counts: Uniswap can switch this one to 30D. */
  const isDailyVolume = (label) => /^(1d vol(ume)?|volume 24h)$/i.test(label);

  function tableRows() {
    const rows = [];
    let labels = [];
    for (const table of document.querySelectorAll("table")) {
      // Orca keeps its header in a table of its own, just before the rows.
      const own = [...table.querySelectorAll("thead th")].map(textOf);
      if (own.length) labels = own;
      const tvl = labels.findIndex(isTvl);
      if (tvl < 0) continue;
      const volume = labels.findIndex(isDailyVolume);
      for (const row of table.querySelectorAll("tbody tr")) {
        const cells = row.children;
        if (cells.length !== labels.length) continue;
        rows.push({ row, cells, tvl: cells[tvl], volume: cells[volume] });
      }
    }
    return rows;
  }

  function orcaRows() {
    return tableRows().map(({ row, cells, tvl }) => ({
      row,
      // The cell also holds a % change, so read the figure alone.
      tvl: tvl.querySelector("[data-sentry-component='SimpleUSD'], .tabular-nums") || tvl,
      label: cells[0].querySelector(
        "[data-sentry-component='FeeTierBadgeLabel']"
      )?.parentElement?.parentElement,
    }));
  }

  function pancakeRows() {
    return tableRows().map(({ row, cells, tvl, volume }) => ({
      row,
      tvl,
      volume,
      feeTier: parseFeeTier(textOf(cells[1])),
      label: cells[0].querySelector("[class*='DescWrapper']") || cells[0],
    }));
  }

  /** Uniswap's header is plain divs: climb from "TVL" to the row of labels. */
  function uniswapLabels(cellCount) {
    for (const span of document.querySelectorAll("span")) {
      if (span.childElementCount || !isTvl(textOf(span))) continue;
      let el = span.parentElement;
      for (let i = 0; el && i < 12; i += 1, el = el.parentElement) {
        if (el.childElementCount !== cellCount) continue;
        const labels = [...el.children].map(textOf);
        if (labels.some(isTvl)) return labels;
      }
    }
    return null;
  }

  function uniswapRows() {
    const rows = [];
    let labels = null;
    for (const row of document.querySelectorAll('a[href*="/explore/pools/"]')) {
      const cells = row.firstElementChild?.children;
      if (!cells || cells.length < 4) continue;
      if (labels?.length !== cells.length) labels = uniswapLabels(cells.length);
      if (!labels) continue;
      const nameCell = cells[labels.findIndex((label) => /^pool$/i.test(label))];
      const version = [...(nameCell?.querySelectorAll("span") || [])].find((el) =>
        /^v\d$/.test(textOf(el))
      );
      const line = version?.parentElement;
      rows.push({
        row,
        tvl: cells[labels.findIndex(isTvl)],
        volume: cells[labels.findIndex(isDailyVolume)]?.querySelector("span"),
        feeTier: parseFeeTier(textOf(line)),
        label: line,
      });
    }
    return rows;
  }

  function aerodromeRows() {
    const header = textOf(document.querySelector("[data-testid='pools-sort-fees']"));
    const days = Number(header.match(/(\d+)\s*H\b/i)?.[1]) / 24;
    return [...document.querySelectorAll("[data-testid='pools-row']")].map((row) => ({
      row,
      tvl: row.querySelector("[data-testid='pools-amount-tvl']"),
      // Nothing to add if the column already covers 24h, or its period is unknown.
      fees: days > 1 ? row.querySelector("[data-testid='pools-amount-fees']") : null,
      feeDays: days,
      label: row.querySelector("[data-testid='pools-badge-type']")?.parentElement,
    }));
  }

  const SITES = {
    "orca.so": orcaRows,
    "aero.xyz": aerodromeRows,
    "aerodrome.finance": aerodromeRows,
    "uniswap.org": uniswapRows,
    "pancakeswap.finance": pancakeRows,
    "pancake.xyz": pancakeRows,
  };
  const host = Object.keys(SITES).find(
    (name) => location.hostname === name || location.hostname.endsWith(`.${name}`)
  );
  if (!host || globalThis.omnifiPageCurrency) return;

  let currency = null;
  /** Currency symbol of the pool list, or null before any figure is read. */
  globalThis.omnifiPageCurrency = () => currency;

  function formatFees(symbol, value) {
    if (value > 0 && value < 0.01) return `<${symbol}0.01`;
    if (value < 1000) return symbol + value.toFixed(2);
    return symbol + globalThis.formatReadableNumber(Number(value.toFixed(2)));
  }

  function annotate() {
    const wanted = new Map(ATTRS.map((attr) => [attr, new Map()]));
    for (const { row, tvl, volume, feeTier, fees, feeDays, label } of SITES[host]()) {
      const liquidity = parseMoney(textOf(tvl));
      if (liquidity) currency = liquidity.symbol;
      // The limit is in dollars, so other currencies are never judged by it.
      if (
        settings.lowLiquidityWarning &&
        liquidity?.symbol === "$" &&
        liquidity.value < LOW_LIQUIDITY_USD
      ) {
        wanted.get("data-omnifi-low").set(row, "");
        if (label) wanted.get("data-omnifi-warning").set(label, "Low liquidity");
      }
      const traded = settings.showPageFees && volume ? parseMoney(textOf(volume)) : null;
      if (traded && feeTier != null) {
        const daily = globalThis.poolFees24h({ volume: traded.value, feePercent: feeTier });
        wanted.get("data-omnifi-fees").set(volume, formatFees(traded.symbol, daily));
      }
      const earned = settings.showPageFees && fees ? parseMoney(textOf(fees)) : null;
      if (earned) {
        const average = formatFees(earned.symbol, earned.value / feeDays);
        wanted.get("data-omnifi-fees").set(fees, `~${average}`);
      }
    }
    // Sites reuse row elements for other pools, so stale marks must go too.
    for (const [attr, marks] of wanted) {
      for (const el of document.querySelectorAll(`[${attr}]`)) {
        if (!marks.has(el)) el.removeAttribute(attr);
      }
      for (const [el, value] of marks) {
        if (el.getAttribute(attr) !== value) el.setAttribute(attr, value);
      }
    }
  }

  let timer = 0;
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = 0;
      annotate();
    }, 150);
  }

  chrome.storage.local.get(SETTINGS, (saved) => {
    Object.assign(settings, saved);
    annotate();
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const key of Object.keys(SETTINGS)) {
      if (changes[key]) settings[key] = changes[key].newValue ?? SETTINGS[key];
    }
    schedule();
  });
})();
