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
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  return `${url.protocol}//${url.host}${pathname}`;
}

function exceptionFromTab(tab, scope) {
  const exact = tabKey(tab);
  if (scope === "exact") return { type: "exact", value: exact };

  const url = parseHttpUrl(exact);
  if (!url) return null;
  if (scope === "domain") return { type: "domain", value: url.hostname.toLowerCase() };
  if (scope === "page") {
    const value = normalizePageUrl(exact);
    return value ? { type: "page", value } : null;
  }
  return null;
}

function legacyDomainException(value) {
  const url = parseHttpUrl(value);
  if (!url || !url.hostname) return null;
  return { type: "domain", value: url.hostname.replace(/\.$/, "").toLowerCase() };
}

function domainExceptionFromEntry(value) {
  if (typeof value === "string") return legacyDomainException(value);
  if (!value || typeof value.value !== "string") return null;
  if (value.type !== "exact" && value.type !== "page") return null;
  return legacyDomainException(value.value);
}

function normalizeDomainException(exception) {
  if (!exception || typeof exception !== "object" || exception.type !== "domain" || typeof exception.value !== "string") {
    return exception;
  }

  try {
    const url = new URL(exception.value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return exception;
    const hostname = url.hostname.replace(/\.$/, "").toLowerCase();
    return hostname ? { ...exception, value: hostname } : exception;
  } catch {
    return exception;
  }
}

async function getState() {
  const stored = await api.storage.local.get(["settings", "permanentExceptions"]);
  const session = await api.storage.session.get("temporaryExceptions");
  const storedPermanent = Array.isArray(stored.permanentExceptions) ? stored.permanentExceptions : [];
  const storedTemporary = Array.isArray(session.temporaryExceptions) ? session.temporaryExceptions : [];
  const permanentExceptions = storedPermanent.map(normalizeDomainException);
  const temporaryExceptions = storedTemporary.map(normalizeDomainException);

  if (JSON.stringify(permanentExceptions) !== JSON.stringify(storedPermanent)) {
    await api.storage.local.set({ permanentExceptions });
  }
  if (JSON.stringify(temporaryExceptions) !== JSON.stringify(storedTemporary)) {
    await api.storage.session.set({ temporaryExceptions });
  }

  return {
    settings: {
      enabled: stored.settings?.enabled ?? true,
      days: stored.settings?.days ?? 0,
      hours: stored.settings?.hours ?? 0,
      minutes: stored.settings?.minutes ?? 30
    },
    permanentExceptions,
    temporaryExceptions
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

function sameException(left, right) {
  return left && typeof left === "object" &&
    left.type === right.type && left.value === right.value;
}

function sameStoredException(left, right) {
  if (typeof left !== typeof right) return false;
  return typeof left === "string" ? left === right : sameException(left, right);
}

function addUnique(list, value) {
  return list.some((item) => sameException(item, value)) ? list : [...list, value];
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
  if (!exception || typeof exception.value !== "string") return "無効な例外";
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
    name.title = typeof value === "string" ? value : value?.value || "";
    item.append(name);

    const domainException = domainExceptionFromEntry(value);
    if (domainException) {
      const convert = document.createElement("button");
      convert.type = "button";
      convert.textContent = "ドメイン化";
      convert.title = `このURLのホスト全体（${domainException.value}）に適用する例外へ変更`;
      convert.addEventListener("click", async () => {
        const latest = await getState();
        const current = latest[storageKey];
        const next = current.filter((entry) => !sameStoredException(entry, value));
        await storageArea.set({ [storageKey]: addUnique(next, domainException) });
        await render();
      });
      item.append(convert);
    }

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "解除";
    remove.addEventListener("click", async () => {
      const latest = storageKey === "permanentExceptions"
        ? (await getState()).permanentExceptions
        : (await getState()).temporaryExceptions;
      const next = latest.filter((entry) => !sameStoredException(entry, value));
      await storageArea.set({ [storageKey]: next });
      await render();
    });

    item.append(remove);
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
