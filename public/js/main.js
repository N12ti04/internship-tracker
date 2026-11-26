import { request, getToken, setToken } from "./api.js";

const STAGES = [
  { id: "wishlist", label: "Wishlist" },
  { id: "applied", label: "Applied" },
  { id: "interview", label: "Interviewing" },
  { id: "offer", label: "Offer" },
  { id: "rejected", label: "Rejected" },
];

const FORM_FIELDS = ["company", "role", "status", "applied_on", "location", "url", "notes"];

const app = document.getElementById("app");
const bar = document.getElementById("bar");
const who = document.getElementById("who");
const editor = document.getElementById("editor");
const editorForm = document.getElementById("editor-form");
const editorTitle = document.getElementById("editor-title");
const editorError = document.getElementById("editor-error");

const state = {
  user: null,
  apps: [],
  stats: null,
  status: "", // active status filter
  q: "", // active search text
  editingId: null,
  authMode: "login",
  filterSelect: null,
  banner: null,
};

let latestLoad = 0; // lets us ignore out-of-date responses while typing in search

// ---------- small helpers ----------

// h("div", { class: "x", onclick: fn }, child, child) builds a DOM element.
// Text goes in as text nodes, so user content can never inject HTML.
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, "");
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function formatDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const isHttpUrl = (value) => typeof value === "string" && /^https?:\/\//i.test(value);

function setBanner(message) {
  if (state.banner) state.banner.textContent = message;
}

// A 401 means the token expired or is invalid, so send the person back to log in.
function handleError(err, onMessage = setBanner) {
  if (err.status === 401) logout("Your session ended. Log in again.");
  else onMessage(err.message);
}

// ---------- auth screen ----------

function showAuth(notice = "") {
  state.user = null;
  bar.hidden = true;
  const isLogin = state.authMode === "login";

  const form = h(
    "form",
    { class: "auth-form", onsubmit: submitAuth },
    h("label", {}, "Email", h("input", { name: "email", type: "email", autocomplete: "email", required: true })),
    h(
      "label",
      {},
      "Password",
      h("input", {
        name: "password",
        type: "password",
        autocomplete: isLogin ? "current-password" : "new-password",
        minlength: isLogin ? null : 8,
        required: true,
      }),
      isLogin ? null : h("span", { class: "hint" }, "At least 8 characters")
    ),
    h("p", { class: "error", role: "alert" }, notice),
    h("button", { class: "primary", type: "submit" }, isLogin ? "Log in" : "Create account")
  );

  const switcher = h(
    "button",
    {
      class: "link",
      type: "button",
      onclick: () => {
        state.authMode = isLogin ? "register" : "login";
        showAuth();
      },
    },
    isLogin ? "New here? Create an account" : "Already have an account? Log in"
  );

  app.replaceChildren(
    h(
      "section",
      { class: "auth" },
      h("h1", {}, "Keep every internship application in one place"),
      h("p", { class: "lede" }, "Add the roles you’re eyeing, then move each one through the stages as you hear back."),
      form,
      switcher
    )
  );
}

async function submitAuth(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector("button[type=submit]");
  const message = form.querySelector(".error");
  button.disabled = true;
  message.textContent = "";

  try {
    const path = state.authMode === "login" ? "/api/auth/login" : "/api/auth/register";
    const { token, user } = await request(path, {
      method: "POST",
      body: { email: data.get("email"), password: data.get("password") },
    });
    setToken(token);
    state.user = user;
    await showDashboard();
  } catch (err) {
    message.textContent = err.message;
    button.disabled = false;
  }
}

function logout(notice = "") {
  if (editor.open) editor.close();
  setToken(null);
  state.apps = [];
  state.stats = null;
  state.authMode = "login";
  showAuth(notice);
}

// ---------- dashboard ----------

async function showDashboard() {
  bar.hidden = false;
  who.textContent = state.user.email;
  state.status = "";
  state.q = "";

  const search = h("input", {
    type: "search",
    placeholder: "Search company or role",
    "aria-label": "Search applications",
    oninput: debounce((event) => {
      state.q = event.target.value;
      refresh();
    }, 250),
  });

  state.filterSelect = h(
    "select",
    {
      "aria-label": "Filter by status",
      onchange: (event) => {
        state.status = event.target.value;
        refresh();
      },
    },
    h("option", { value: "" }, "All statuses"),
    ...STAGES.map((stage) => h("option", { value: stage.id }, stage.label))
  );

  state.banner = h("p", { class: "error banner", role: "alert" });

  app.replaceChildren(
    h(
      "section",
      { class: "dash" },
      h("div", { id: "pipeline" }),
      h(
        "div",
        { class: "toolbar" },
        search,
        state.filterSelect,
        h("button", { class: "primary", type: "button", onclick: () => openEditor() }, "Add application")
      ),
      state.banner,
      h("div", { id: "list" })
    )
  );

  await refresh();
}

async function refresh() {
  const thisLoad = ++latestLoad;
  const params = new URLSearchParams();
  if (state.status) params.set("status", state.status);
  if (state.q.trim()) params.set("q", state.q.trim());

  try {
    const [apps, stats] = await Promise.all([
      request(`/api/applications?${params}`),
      request("/api/stats"),
    ]);
    if (thisLoad !== latestLoad) return; // a newer request already finished
    state.apps = apps;
    state.stats = stats;
    setBanner("");
    renderPipeline();
    renderList();
  } catch (err) {
    handleError(err);
  }
}

function setStatusFilter(status) {
  state.status = status;
  state.filterSelect.value = status;
  refresh();
}

function clearFilters() {
  state.q = "";
  document.querySelector(".toolbar input[type=search]").value = "";
  setStatusFilter("");
}

// The pipeline bar: one segment per stage, wider when it holds more applications.
// Clicking a segment filters the list to that stage.
function renderPipeline() {
  const { total, counts } = state.stats;
  const container = document.getElementById("pipeline");
  if (total === 0) {
    container.replaceChildren();
    return;
  }

  const segments = STAGES.map((stage) => {
    const segment = h(
      "button",
      {
        type: "button",
        class: `seg seg-${stage.id}`,
        "aria-pressed": String(state.status === stage.id),
        onclick: () => setStatusFilter(state.status === stage.id ? "" : stage.id),
      },
      h("span", { class: "seg-count" }, String(counts[stage.id])),
      h("span", { class: "seg-label" }, stage.label)
    );
    segment.style.flexGrow = String(counts[stage.id]);
    return segment;
  });

  container.replaceChildren(
    h("div", { class: "pipeline", role: "group", "aria-label": "Applications by stage" }, ...segments)
  );
}

function renderList() {
  const list = document.getElementById("list");

  if (state.apps.length === 0) {
    const filtering = state.status || state.q.trim();
    list.replaceChildren(
      h(
        "div",
        { class: "empty" },
        h(
          "p",
          {},
          filtering
            ? "No applications match those filters."
            : "No applications yet. Add the first internship you’re eyeing."
        ),
        filtering
          ? h("button", { class: "link", type: "button", onclick: clearFilters }, "Clear filters")
          : h("button", { class: "primary", type: "button", onclick: () => openEditor() }, "Add application")
      )
    );
    return;
  }

  list.replaceChildren(h("ul", { class: "apps" }, ...state.apps.map(renderApplication)));
}

function renderApplication(item) {
  const statusSelect = h(
    "select",
    {
      class: "status-select",
      "aria-label": `Status for ${item.company}`,
      onchange: (event) => changeStatus(item.id, event.target.value),
    },
    ...STAGES.map((stage) => h("option", { value: stage.id, selected: stage.id === item.status }, stage.label))
  );

  return h(
    "li",
    { class: `application stage-${item.status}` },
    h(
      "div",
      { class: "application-main" },
      h("h3", {}, item.company),
      h("p", { class: "role" }, item.role),
      h(
        "p",
        { class: "meta" },
        item.location && h("span", {}, item.location),
        item.applied_on && h("span", {}, `Applied ${formatDate(item.applied_on)}`),
        isHttpUrl(item.url) && h("a", { href: item.url, target: "_blank", rel: "noopener noreferrer" }, "Posting")
      ),
      item.notes && h("p", { class: "notes" }, item.notes)
    ),
    h(
      "div",
      { class: "application-actions" },
      statusSelect,
      h("button", { class: "ghost", type: "button", onclick: () => openEditor(item) }, "Edit"),
      h("button", { class: "ghost danger", type: "button", onclick: () => removeApplication(item) }, "Delete")
    )
  );
}

// ---------- actions ----------

async function changeStatus(id, status) {
  try {
    await request(`/api/applications/${id}`, { method: "PATCH", body: { status } });
    await refresh();
  } catch (err) {
    handleError(err);
    if (err.status !== 401) refresh(); // put the dropdown back to the saved value
  }
}

async function removeApplication(item) {
  if (!confirm(`Delete your ${item.company} application? This can’t be undone.`)) return;
  try {
    await request(`/api/applications/${item.id}`, { method: "DELETE" });
    await refresh();
  } catch (err) {
    handleError(err);
  }
}

// ---------- add / edit dialog ----------

editorForm.elements.status.append(
  ...STAGES.map((stage) => h("option", { value: stage.id }, stage.label))
);

function openEditor(item = null) {
  state.editingId = item ? item.id : null;
  editorTitle.textContent = item ? "Edit application" : "Add application";
  editorError.textContent = "";
  for (const name of FORM_FIELDS) {
    editorForm.elements[name].value = item ? (item[name] ?? "") : name === "status" ? "wishlist" : "";
  }
  editor.showModal();
  editorForm.elements.company.focus();
}

editorForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const editing = state.editingId;
  const body = Object.fromEntries(new FormData(editorForm));
  try {
    await request(editing ? `/api/applications/${editing}` : "/api/applications", {
      method: editing ? "PATCH" : "POST",
      body,
    });
    editor.close();
    await refresh();
  } catch (err) {
    handleError(err, (message) => (editorError.textContent = message));
  }
});

document.getElementById("editor-cancel").addEventListener("click", () => editor.close());
document.getElementById("logout").addEventListener("click", () => logout());

// ---------- start ----------

async function boot() {
  if (!getToken()) return showAuth();
  try {
    const { user } = await request("/api/auth/me");
    state.user = user;
    await showDashboard();
  } catch (err) {
    if (err.status === 401) setToken(null);
    showAuth(err.status === 401 ? "" : err.message);
  }
}

boot();
