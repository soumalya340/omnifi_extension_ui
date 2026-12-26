importScripts("shared/pool-rates.js");

const resultsByTab = new Map();

chrome.tabs.onRemoved.addListener((tabId) => {
  resultsByTab.delete(tabId);
});

function completeness(pool) {
  return ["apyPercent", "tvl", "volume", "fees24h"].filter(
    (key) => pool?.[key] != null
  ).length;
}

function mergePools(lists) {
  const byName = new Map();
  for (const list of lists) {
    for (const pool of list || []) {
      if (!pool?.name) continue;
      const key = poolKey(pool);
      const prev = byName.get(key);
      if (!prev || completeness(pool) >= completeness(prev)) {
        byName.set(key, pool);
      }
    }
  }
  return [...byName.values()];
}

function mergeTabResult(tabId, frameId, message, tabUrl) {
  const prev = resultsByTab.get(tabId) || { frames: {}, framePools: {} };
  const frames = { ...prev.frames, [frameId]: message.matches || [] };
  const framePools = { ...prev.framePools, [frameId]: message.pools || [] };
  resultsByTab.set(tabId, {
    frames,
    framePools,
    url: tabUrl || message.url || prev.url || "",
    matches: [...new Set(Object.values(frames).flat())],
    pools: mergePools(Object.values(framePools)),
    scannedAt: Date.now(),
    protocolCount: message.protocolCount ?? prev.protocolCount ?? 0,
  });
}

function publicResult(stored, tab) {
  if (!stored) {
    return {
      url: tab?.url || "",
      matches: [],
      pools: [],
      scannedAt: null,
      protocolCount: 0,
      pending: true,
    };
  }
  return {
    url: stored.url || tab?.url || "",
    matches: stored.matches || [],
    pools: stored.pools || [],
    scannedAt: stored.scannedAt,
    protocolCount: stored.protocolCount,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "SCAN_RESULTS" && sender.tab?.id != null) {
    mergeTabResult(
      sender.tab.id,
      sender.frameId ?? 0,
      message,
      sender.tab.url || message.url
    );
    return;
  }

  if (message?.type === "GET_SCAN") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      sendResponse(
        publicResult(tab?.id != null ? resultsByTab.get(tab.id) : null, tab)
      );
    });
    return true;
  }
});
