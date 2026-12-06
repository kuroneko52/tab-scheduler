const api = globalThis.browser ?? globalThis.chrome;
let currentTab;

function tabKey(tab) {
  return tab.url || `tab-id:${tab.id}`;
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
    permanentExceptions: stored.permanentExceptions || [],
    temporaryExceptions: session.temporaryExceptions || []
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
  return list.includes(value) ? list : [...list, value];
}

async function addTemporary() {
  const state = await getState();
  const key = tabKey(currentTab);
  await api.storage.session.set({
    temporaryExceptions: addUnique(state.temporaryExceptions, key)
  });
  await render();
}

async function addPermanent() {
  const state = await getState();
  const key = tabKey(currentTab);
  await api.storage.local.set({
    permanentExceptions: addUnique(state.permanentExceptions, key)
  });
  await render();
}

async function renderList(elementId, values, storageArea, storageKey) {
  const list = document.querySelector(`#${elementId}`);
  list.replaceChildren();

  for (const value of values) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = value;
    name.title = value;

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
document.querySelector("#temporaryAdd").addEventListener("click", addTemporary);
document.querySelector("#permanentAdd").addEventListener("click", addPermanent);

render();
