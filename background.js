const api = globalThis.browser ?? globalThis.chrome;

const DEFAULT_SETTINGS = {
  enabled: true,
  days: 0,
  hours: 0,
  minutes: 30
};

async function getState() {
  const state = await api.storage.local.get(["settings", "tabOpenedAt", "permanentExceptions"]);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(state.settings || {}) },
    tabOpenedAt: state.tabOpenedAt || {},
    permanentExceptions: Array.isArray(state.permanentExceptions) ? state.permanentExceptions : []
  };
}

async function setState(partial) {
  await api.storage.local.set(partial);
}

async function getTemporaryExceptions() {
  const result = await api.storage.session.get("temporaryExceptions");
  return Array.isArray(result.temporaryExceptions) ? result.temporaryExceptions : [];
}

function tabKey(tab) {
  return tab.url || `tab-id:${tab.id}`;
}

function normalizePageUrl(value) {
  try {
    const url = new URL(value);
    if (!url.protocol.startsWith("http")) return null;
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
    return `${url.protocol}//${url.host}${pathname}`;
  } catch {
    return null;
  }
}

function getDomainKey(value) {
  try {
    const url = new URL(value);
    if (!url.protocol.startsWith("http")) return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

function isPageMatch(tabUrl, pageUrl) {
  try {
    const tab = new URL(tabUrl);
    const page = new URL(pageUrl);
    if (tab.protocol !== page.protocol || tab.host !== page.host) return false;

    const tabPath = tab.pathname.replace(/\/+$/, "") || "/";
    const pagePath = page.pathname.replace(/\/+$/, "") || "/";
    if (pagePath === "/") return tabPath === "/";
    return tabPath === pagePath || tabPath.startsWith(`${pagePath}/`);
  } catch {
    return false;
  }
}

function isExceptionMatch(tabUrl, exception) {
  if (typeof exception === "string") return tabUrl === exception;
  if (!exception || typeof exception.value !== "string") return false;

  if (exception.type === "exact") return tabUrl === exception.value;
  if (exception.type === "domain") return getDomainKey(tabUrl) === exception.value;
  if (exception.type === "page") return isPageMatch(tabUrl, exception.value);
  return false;
}

function isExcepted(tabUrl, exceptions) {
  return exceptions.some((exception) => isExceptionMatch(tabUrl, exception));
}

async function ensureOpenedAtForCurrentTabs() {
  const state = await getState();
  const tabs = await api.tabs.query({});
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
  const permanentExceptions = Array.isArray(refreshed.permanentExceptions)
    ? refreshed.permanentExceptions
    : [];
  const temporaryExceptions = await getTemporaryExceptions();
  const timeoutMs = (
    (state.settings.days * 24 * 60 * 60) +
    (state.settings.hours * 60 * 60) +
    (state.settings.minutes * 60)
  ) * 1000;

  if (timeoutMs <= 0) return;

  const now = Date.now();
  const tabs = await api.tabs.query({});

  for (const tab of tabs) {
    const key = tabKey(tab);
    if (isExcepted(key, permanentExceptions) || isExcepted(key, temporaryExceptions)) continue;

    const openedAt = refreshed.tabOpenedAt[tab.id];
    if (typeof openedAt === "number" && now - openedAt >= timeoutMs) {
      await api.tabs.remove(tab.id);
    }
  }
}

async function scheduleAlarm() {
  await api.alarms.create("tab-scheduler-check", { periodInMinutes: 1 });
}

api.tabs.onCreated.addListener(async (tab) => {
  const state = await getState();
  state.tabOpenedAt[tab.id] = Date.now();
  await setState({ tabOpenedAt: state.tabOpenedAt });
});

api.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  delete state.tabOpenedAt[tabId];
  await setState({ tabOpenedAt: state.tabOpenedAt });
});

api.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url) {
    const state = await getState();
    state.tabOpenedAt[tabId] = Date.now();
    await setState({ tabOpenedAt: state.tabOpenedAt });
  }
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tab-scheduler-check") closeExpiredTabs();
});

api.runtime.onStartup.addListener(async () => {
  await api.storage.session.remove("temporaryExceptions");
  await closeExpiredTabs();
});

api.runtime.onInstalled.addListener(async () => {
  await ensureOpenedAtForCurrentTabs();
  await scheduleAlarm();
});

ensureOpenedAtForCurrentTabs();
scheduleAlarm();
