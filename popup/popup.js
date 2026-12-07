const api = globalThis.browser ?? globalThis.chrome;
let currentTab;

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

function exceptionFromTab(tab, scope) {
  const exact = tabKey(tab);
  if (scope === "exact") return { type: "exact", value: exact };
  if (scope === "domain") {
    const value = getDomainKey(exact);
    return value ? { type: "domain", value } : null;
  }
  if (scope === "page") {
    const value = normalizePageUrl(exact);
    return value ? { type: "page", value } : null;
  }
  return null;
}

async function getState() {
  const stored = await api.storage.local.get(["settings", "permanentExceptions"]);
  const session = await api.storage.session.get("temporaryExceptions");
  return {
    settings: {
      enabled: stored.settings?.enabled ?? true,
      days: stored.settings?.days ?? 0,
      hours: stored.settings?.hours ?? 0,
      minutes: stored.settings?.minutes ?? 30
    },
    permanentExceptions: Array.isArray(stored.permanentExceptions) ? stored.permanentExceptions : [],
    temporaryExceptions: Array.isArray(session.temporaryExceptions) ? session.temporaryExceptions : []
  };
}

async function saveSettings() {
  await api.storage.local.set({
    settings: {
      enabled: document.querySelector("#enabled").checked,
      days: Math.max(0, Number(document.querySelector("#days").value) || 0),
      hours: Math.max(0, Number(document.querySelector("#hours").value) || 0),
      minutes: Math.max(0, Number(document.querySelector("#minutes").value) || 0)
    }
  });
}

function addUnique(list, value) {
  return list.some((item) => item.type === value.type && item.value === value.value)
    ? list
    : [...list, value];
}

async function addTemporary(scope) {
  if (!currentTab) return;
  const exception = exceptionFromTab(currentTab, scope);
  if (!exception) return;
  const state = await getState();
  await api.storage.session.set({
    temporaryExceptions: addUnique(state.temporaryExceptions, exception)
  });
  await render();
}

async function addPermanent(scope) {
  if (!currentTab) return;
  const exception = exceptionFromTab(currentTab, scope);
  if (!exception) return;
  const state = await getState();
  await api.storage.local.set({
    permanentExceptions: addUnique(state.permanentExceptions, exception)
  });
  await render();
}

function exceptionLabel(exception) {
  if (typeof exception === "string") {
    return `${exception}（完全一致・旧形式）`;
  }
  const labels = { exact: "完全一致", domain: "ドメイン", page: "ページ配下" };
  return `${exception.value}（${labels[exception.type] || exception.type}）`;
}

async function renderList(elementId, values, storageArea, storageKey) {
  const list = document.querySelector(`#${elementId}`);
  list.replaceChildren();

  for (const value of values) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = exceptionLabel(value);
    name.title = typeof value === "string" ? value : value.value;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "解除";
    remove.addEventListener("click", async () => {
      const next = values.filter((item) => item !== value);
      await storageArea.set({ [storageKey]: next });
      await render();
    });

    item.append(name, remove);
    list.append(item);
  }
}

async function render() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;

  const state = await getState();
  document.querySelector("#enabled").checked = state.settings.enabled;
  document.querySelector("#days").value = state.settings.days;
  document.querySelector("#hours").value = state.settings.hours;
  document.querySelector("#minutes").value = state.settings.minutes;
  document.querySelector("#currentTab").textContent = tab?.title || tab?.url || "タブなし";

  await renderList("permanentList", state.permanentExceptions, api.storage.local, "permanentExceptions");
  await renderList("temporaryList", state.temporaryExceptions, api.storage.session, "temporaryExceptions");
}

document.querySelector("#enabled").addEventListener("change", saveSettings);
for (const id of ["days", "hours", "minutes"]) {
  document.querySelector(`#${id}`).addEventListener("change", saveSettings);
}
document.querySelector("#temporaryExact").addEventListener("click", () => addTemporary("exact"));
document.querySelector("#permanentExact").addEventListener("click", () => addPermanent("exact"));
document.querySelector("#temporaryDomain").addEventListener("click", () => addTemporary("domain"));
document.querySelector("#permanentDomain").addEventListener("click", () => addPermanent("domain"));
document.querySelector("#temporaryPage").addEventListener("click", () => addTemporary("page"));
document.querySelector("#permanentPage").addEventListener("click", () => addPermanent("page"));

render();
