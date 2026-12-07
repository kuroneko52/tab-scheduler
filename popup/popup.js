const api = globalThis.browser ?? globalThis.chrome;
let currentTab;

function tabKey(tab) {
  return tab.url || `tab-id:${tab.id}`;
}

function parseHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function normalizePageUrl(value) {
  const url = parseHttpUrl(value);
  if (!url) return null;
  const pathname = url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "");
  return `${url.protocol}//${url.hostname}${pathname}`;
}

function exceptionFromTab(tab, scope) {
  const url = tabKey(tab);
  if (scope === "exact") return { type: "exact", value: url };

  const parsed = parseHttpUrl(url);
  if (!parsed) return null;
  if (scope === "domain") return { type: "domain", value: parsed.hostname.toLowerCase() };
  if (scope === "page") {
    const value = normalizePageUrl(url);
    return value ? { type: "page", value } : null;
  }
  return null;
}

function legacyDomainException(value) {
  const url = parseHttpUrl(value);
  if (!url || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) return null;
  return { type: "domain", value: url.hostname.toLowerCase() };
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
  return list.some((item) => item?.type === value.type && item?.value === value.value)
    ? list
    : [...list, value];
}

async function addException(scope, persistence) {
  if (!currentTab) return;
  const exception = exceptionFromTab(currentTab, scope);
  if (!exception) return;

  const state = await getState();
  if (persistence === "temporary") {
    await api.storage.session.set({
      temporaryExceptions: addUnique(state.temporaryExceptions, exception)
    });
  } else {
    await api.storage.local.set({
      permanentExceptions: addUnique(state.permanentExceptions, exception)
    });
  }
  await render();
}

function exceptionLabel(exception) {
  if (typeof exception === "string") return `${exception}（完全一致・旧形式）`;
  const labels = { exact: "完全一致", domain: "ドメイン", page: "ページ配下" };
  return `${exception.value}（${labels[exception.type] || exception.type}）`;
}

async function convertLegacyToDomain(value, values, storageArea, storageKey) {
  const converted = legacyDomainException(value);
  if (!converted) return;
  const next = values.filter((item) => item !== value);
  const updated = addUnique(next, converted);
  await storageArea.set({ [storageKey]: updated });
  await render();
}

async function renderList(elementId, values, storageArea, storageKey) {
  const list = document.querySelector(`#${elementId}`);
  list.replaceChildren();

  for (const value of values) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = exceptionLabel(value);
    name.title = typeof value === "string" ? value : value.value;

    const actions = document.createElement("div");
    actions.className = "exception-actions";

    if (typeof value === "string" && legacyDomainException(value)) {
      const convert = document.createElement("button");
      convert.type = "button";
      convert.textContent = "ドメイン化";
      convert.title = "この旧形式のURL例外を同じホスト全体に適用します";
      convert.addEventListener("click", () => convertLegacyToDomain(value, values, storageArea, storageKey));
      actions.append(convert);
    }

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "解除";
    remove.addEventListener("click", async () => {
      const next = values.filter((item) => item !== value);
      await storageArea.set({ [storageKey]: next });
      await render();
    });

    actions.append(remove);
    item.append(name, actions);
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
for (const scope of ["domain", "page", "exact"]) {
  for (const persistence of ["permanent", "temporary"]) {
    const button = document.querySelector(`#${persistence}${scope[0].toUpperCase()}${scope.slice(1)}`);
    button.addEventListener("click", () => addException(scope, persistence));
  }
}

render();
