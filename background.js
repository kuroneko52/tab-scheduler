const DEFAULT_SETTINGS = {
  enabled: true,
  days: 0,
  hours: 0,
  minutes: 30
};

async function getState() {
  const state = await browser.storage.local.get(["settings", "tabOpenedAt", "permanentExceptions"]);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(state.settings || {}) },
    tabOpenedAt: state.tabOpenedAt || {},
    permanentExceptions: state.permanentExceptions || []
  };
}

async function setState(partial) {
  await browser.storage.local.set(partial);
}

async function getTemporaryExceptions() {
  const result = await browser.storage.session.get("temporaryExceptions");
  return result.temporaryExceptions || [];
}

async function getExceptionKeys() {
  const state = await getState();
  const temporaryExceptions = await getTemporaryExceptions();
  return {
    permanent: new Set(state.permanentExceptions),
    temporary: new Set(temporaryExceptions)
  };
}

function tabKey(tab) {
  return tab.url || `tab-id:${tab.id}`;
}

async function ensureOpenedAtForCurrentTabs() {
  const state = await getState();
  const tabs = await browser.tabs.query({});
  const now = Date.now();

  for (const tab of tabs) {
    if (typeof state.tabOpenedAt[tab.id] !== "number") {
      state.tabOpenedAt[tab.id] = now;
    }
  }

  const currentIds = new Set(tabs.map((tab) => String(tab.id)));
  for (const id of Object.keys(state.tabOpenedAt)) {
    if (!currentIds.has(id)) delete state.tabOpenedAt[id];
  }

  await setState({ tabOpenedAt: state.tabOpenedAt });
}

async function closeExpiredTabs() {
  const state = await getState();
  if (!state.settings.enabled) return;

  await ensureOpenedAtForCurrentTabs();
  const refreshed = await getState();
  const exceptions = await getExceptionKeys();
  const timeoutMs = (
    (state.settings.days * 24 * 60 * 60) +
    (state.settings.hours * 60 * 60) +
    (state.settings.minutes * 60)
  ) * 1000;

  if (timeoutMs <= 0) return;

  const now = Date.now();
  const tabs = await browser.tabs.query({});

  for (const tab of tabs) {
    const key = tabKey(tab);
    if (exceptions.permanent.has(key) || exceptions.temporary.has(key)) continue;

    const openedAt = refreshed.tabOpenedAt[tab.id];
    if (typeof openedAt === "number" && now - openedAt >= timeoutMs) {
      await browser.tabs.remove(tab.id);
    }
  }
}

async function scheduleAlarm() {
  await browser.alarms.create("tab-scheduler-check", { periodInMinutes: 1 });
}

browser.tabs.onCreated.addListener(async (tab) => {
  const state = await getState();
  state.tabOpenedAt[tab.id] = Date.now();
  await setState({ tabOpenedAt: state.tabOpenedAt });
});

browser.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  delete state.tabOpenedAt[tabId];
  await setState({ tabOpenedAt: state.tabOpenedAt });
});

browser.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url) {
    const state = await getState();
    state.tabOpenedAt[tabId] = Date.now();
    await setState({ tabOpenedAt: state.tabOpenedAt });
  }
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tab-scheduler-check") closeExpiredTabs();
});

browser.runtime.onStartup.addListener(async () => {
  await browser.storage.session.remove("temporaryExceptions");
  await closeExpiredTabs();
});

browser.runtime.onInstalled.addListener(async () => {
  await ensureOpenedAtForCurrentTabs();
  await scheduleAlarm();
});

ensureOpenedAtForCurrentTabs();
scheduleAlarm();
