"use strict";

const CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycby0EcWEH93x-asBKgly3HHLZ-QvaVhjWx9ovKw-DOsFA0PgzoRNAXq86cSvXwmRzm9G/exec",
  CACHE_KEY: "control_operativo_360_cache_v1",
  TABLES: ["Checklists", "Personal", "Lugares", "Tareas", "Categorías", "Problemas"]
};

const state = {
  view: "dashboard",
  loading: true,
  syncing: false,
  online: navigator.onLine,
  data: emptyData(),
  detail: null,
  filters: {
    checklists: { fecha: "", lugar: "", responsable: "", estado: "", texto: "" },
    problemas: { estado: "", lugar: "", categoria: "", responsable: "", texto: "" }
  }
};

const VIEW_META = {
  dashboard: ["Panel operativo", "Dashboard"],
  checklists: ["Control diario", "Checklists"],
  problemas: ["Incidencias", "Problemas"],
  personal: ["Equipo", "Personal"],
  lugares: ["Ubicaciones", "Lugares"],
  tareas: ["Catálogo operativo", "Tareas"],
  categorias: ["Clasificación", "Categorías"]
};

const app = document.getElementById("app");
const syncBtn = document.getElementById("syncBtn");
const connectionStatus = document.getElementById("connectionStatus");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalForm = document.getElementById("modalForm");
const modalTitle = document.getElementById("modalTitle");
const modalClose = document.getElementById("modalClose");
const toastWrap = document.getElementById("toastWrap");

document.addEventListener("DOMContentLoaded", init);

function init() {
  bindChromeEvents();
  loadCache();
  render();
  loadData();
}

function bindChromeEvents() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.view));
  });

  syncBtn.addEventListener("click", () => loadData(true));
  modalClose.addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", (event) => {
    if (event.target === modalBackdrop) closeModal();
  });

  window.addEventListener("online", () => {
    state.online = true;
    updateConnection();
    showToast("Conexión restablecida", "success");
  });

  window.addEventListener("offline", () => {
    state.online = false;
    updateConnection();
    showToast("Sin conexión. Se usará el cache local.", "error");
  });
}

async function loadData(manual = false) {
  state.syncing = true;
  updateConnection();
  if (manual) showToast("Sincronizando datos...");

  try {
    const payload = await apiGetSync();
    if (!payload.ok || !payload.data) throw new Error(payload.error || "Respuesta inválida");
    state.data = normalizeData(payload.data);
    state.online = true;
    saveCache();
    showToast("Datos sincronizados", "success");
  } catch (error) {
    state.online = navigator.onLine ? state.online : false;
    if (!loadCache()) state.data = emptyData();
    showToast("No se pudo sincronizar. Mostrando datos guardados.", "error");
    console.error(error);
  } finally {
    state.loading = false;
    state.syncing = false;
    updateConnection();
    render();
  }
}

function saveCache() {
  localStorage.setItem(CONFIG.CACHE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), data: state.data }));
}

function loadCache() {
  try {
    const raw = localStorage.getItem(CONFIG.CACHE_KEY);
    if (!raw) return false;
    const cached = JSON.parse(raw);
    state.data = normalizeData(cached.data || {});
    state.loading = false;
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

async function apiGetSync() {
  const response = await fetch(`${CONFIG.API_URL}?action=sync`, { method: "GET" });
  return response.json();
}

async function apiPost(payload) {
  const response = await fetch(CONFIG.API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!data.ok) throw new Error(data.error || "Error de guardado");
  return data;
}

function render() {
  updateConnection();
  updateActiveNav();
  const [eyebrow, title] = VIEW_META[state.view] || VIEW_META.dashboard;
  document.getElementById("viewEyebrow").textContent = eyebrow;
  document.getElementById("viewTitle").textContent = title;

  if (state.loading) {
    app.innerHTML = `<section class="loading-state"><div class="skeleton wide"></div><div class="skeleton-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div></section>`;
    return;
  }

  const renderers = {
    dashboard: renderDashboard,
    checklists: renderChecklists,
    problemas: renderProblemas,
    personal: renderPersonal,
    lugares: renderLugares,
    tareas: renderTareas,
    categorias: renderCategorias
  };
  app.innerHTML = renderers[state.view]();
  bindViewEvents();
}

function renderDashboard() {
  const checklists = table("Checklists");
  const problemas = table("Problemas");
  const personal = table("Personal");
  const completed = checklists.filter((item) => asBool(item.Completado)).length;
  const pending = checklists.length - completed;
  const pct = checklists.length ? Math.round((completed / checklists.length) * 100) : 0;
  const pPend = problemas.filter((item) => item.Estado === "Pendiente").length;
  const pCurso = problemas.filter((item) => item.Estado === "En curso").length;
  const pRes = problemas.filter((item) => item.Estado === "Resuelto").length;
  const activePeople = personal.filter((item) => asBool(item.Activo)).length;
  const recentChecks = sortByDate(checklists, "Fecha").slice(0, 6);
  const recentProblems = sortByDate(problemas, "Fecha").slice(0, 6);
  const responsibleRank = rank(checklists.filter((item) => !asBool(item.Completado)), "Responsable", getPersonalName);
  const responsibleCheckRank = rank(checklists, "Responsable", getPersonalName);
  const responsibleProblemRank = rank(problemas, "Responsable", getPersonalName);
  const placeRank = rank(problemas, "Lugar", getLugarName);
  const statusDistribution = rank(problemas, "Estado", (value) => value || "Sin estado");
  const areaDistribution = rank(personal, "Area", (value) => value || "Sin área");

  return `
    <section class="kpi-grid">
      ${kpi("Total de checklists", checklists.length, "Registros cargados")}
      ${kpi("Checklists completados", completed, "Tareas cerradas")}
      ${kpi("Checklists pendientes", pending, "Requieren atención")}
      ${kpi("Cumplimiento", `${pct}%`, "Sobre total")}
      ${kpi("Problemas pendientes", pPend, "Estado inicial")}
      ${kpi("Problemas en curso", pCurso, "En tratamiento")}
      ${kpi("Problemas resueltos", pRes, "Cerrados")}
      ${kpi("Personal activo", activePeople, "Disponibles")}
    </section>
    <section class="dashboard-grid">
      ${panel("Últimos checklists cargados", miniList(recentChecks, (item) => `${escapeHtml(getTareaName(item.Tarea))}<small>${escapeHtml(formatDate(item.Fecha))} · ${escapeHtml(getLugarName(item.Lugar))}</small>`))}
      ${panel("Últimos problemas", miniList(recentProblems, (item) => `${escapeHtml(item.Descripción || "Sin descripción")}<small>${escapeHtml(formatDate(item.Fecha))} · ${escapeHtml(item.Estado || "Sin estado")}</small>`))}
      ${panel("Top responsables con más checklists", miniRank(responsibleCheckRank))}
      ${panel("Top responsables con más problemas", miniRank(responsibleProblemRank))}
      ${panel("Responsables con más tareas pendientes", miniRank(responsibleRank))}
      ${panel("Lugares con más problemas", miniRank(placeRank))}
      ${panel("Distribución por estados", miniDistribution(statusDistribution, problemas.length))}
      ${panel("Distribución por áreas", miniDistribution(areaDistribution, personal.length))}
    </section>
  `;
}

function renderChecklists() {
  const filters = state.filters.checklists;
  const items = filteredChecklists();
  return `
    <section class="section-head">
      <div><h2>Checklists diarios</h2><p class="meta">${items.length} registros encontrados</p></div>
      <button class="btn" data-action="new-checklist" type="button">Nuevo checklist</button>
    </section>
    ${renderChecklistFilters(filters)}
    <section class="group-stack">${items.length ? renderChecklistGroups(items) : empty("No hay checklists para mostrar")}</section>
  `;
}

function renderChecklistFilters(filters) {
  return `
    <div class="filter-bar" data-filter-scope="checklists">
      ${field("Fecha", `<input class="input" data-filter="fecha" type="date" value="${escapeAttr(filters.fecha)}">`)}
      ${field("Lugar", selectHtml("lugar", filters.lugar, table("Lugares"), "IDLugar", "Lugar", "Todos"))}
      ${field("Responsable", selectHtml("responsable", filters.responsable, table("Personal"), "IDPersonal", "Nombre", "Todos"))}
      ${field("Estado", `<select class="select" data-filter="estado"><option value="">Todos</option><option value="completado" ${selected(filters.estado, "completado")}>Completado</option><option value="pendiente" ${selected(filters.estado, "pendiente")}>Pendiente</option></select>`)}
      ${field("Buscar", `<input class="input" data-filter="texto" type="search" value="${escapeAttr(filters.texto)}" placeholder="Tarea, lugar o responsable">`, "grow")}
    </div>
  `;
}

function checklistCard(item) {
  const done = asBool(item.Completado);
  return `
    <article class="card">
      <div class="card-head">
        <h3 class="card-title">${escapeHtml(getTareaName(item.Tarea))}</h3>
        <span class="badge ${done ? "done" : "pending"}">${done ? "Completado" : "Pendiente"}</span>
      </div>
      <div class="details">
        <span><strong>Fecha:</strong> ${escapeHtml(formatDate(item.Fecha))}</span>
        <span><strong>Horario:</strong> ${escapeHtml(formatTime(item.Horario))}</span>
        <span><strong>Lugar:</strong> ${escapeHtml(getLugarName(item.Lugar))}</span>
        <span><strong>Responsable:</strong> ${escapeHtml(getPersonalName(item.Responsable))}</span>
      </div>
      ${photoHtml(item.Foto)}
      <button class="btn secondary" data-action="toggle-checklist" data-id="${escapeAttr(item.IDCheck)}" type="button">${done ? "Marcar pendiente" : "Marcar completado"}</button>
    </article>
  `;
}

function renderProblemas() {
  const filters = state.filters.problemas;
  const items = filteredProblemas();
  return `
    <section class="section-head">
      <div><h2>Problemas e incidencias</h2><p class="meta">${items.length} registros encontrados</p></div>
      <button class="btn" data-action="new-problema" type="button">Nuevo problema</button>
    </section>
    ${renderProblemFilters(filters)}
    <section class="group-stack">${items.length ? renderProblemGroups(items) : empty("No hay problemas para mostrar")}</section>
  `;
}

function renderProblemFilters(filters) {
  return `
    <div class="filter-bar" data-filter-scope="problemas">
      ${field("Estado", `<select class="select" data-filter="estado"><option value="">Todos</option>${["Pendiente", "En curso", "Resuelto"].map((value) => `<option value="${value}" ${selected(filters.estado, value)}>${value}</option>`).join("")}</select>`)}
      ${field("Lugar", selectHtml("lugar", filters.lugar, table("Lugares"), "IDLugar", "Lugar", "Todos"))}
      ${field("Categoría", selectHtml("categoria", filters.categoria, table("Categorías"), "IDCategorias", "Categoría", "Todas"))}
      ${field("Responsable", selectHtml("responsable", filters.responsable, table("Personal"), "IDPersonal", "Nombre", "Todos"))}
      ${field("Buscar", `<input class="input" data-filter="texto" type="search" value="${escapeAttr(filters.texto)}" placeholder="Descripción, lugar o responsable">`, "grow")}
    </div>
  `;
}

function problemCard(item) {
  return `
    <article class="card">
      <div class="card-head">
        <h3 class="card-title">${escapeHtml(item.Descripción || "Sin descripción")}</h3>
        <span class="badge ${statusClass(item.Estado)}">${escapeHtml(item.Estado || "Sin estado")}</span>
      </div>
      <div class="details">
        <span><strong>Fecha:</strong> ${escapeHtml(formatDate(item.Fecha))}</span>
        <span><strong>Lugar:</strong> ${escapeHtml(getLugarName(item.Lugar))}</span>
        <span><strong>Categoría:</strong> ${escapeHtml(getCategoriaName(item.Categoría))}</span>
        <span><strong>Responsable:</strong> ${escapeHtml(getPersonalName(item.Responsable))}</span>
      </div>
      ${photoHtml(item.Foto)}
      <button class="btn secondary" data-action="next-problem-state" data-id="${escapeAttr(item.IDProblemas)}" type="button">Avanzar estado</button>
    </article>
  `;
}

function renderPersonalGroups(items) {
  return groupBy(items, (item) => item.Area || "Sin área").map((group) => `
    <details class="group-card" open>
      <summary class="group-summary">
        <span class="chevron">›</span>
        <strong>${escapeHtml(group.label)}</strong>
        <span class="chip">${group.items.length}</span>
      </summary>
      <div class="group-list compact-list">
        ${group.items.map(personalRow).join("")}
      </div>
    </details>
  `).join("");
}

function personalRow(item) {
  return `
    <article class="related-row clickable" data-action="detail-personal" data-id="${escapeAttr(item.IDPersonal)}">
      <div>
        <strong>${escapeHtml(item.Nombre || "Sin nombre")}</strong>
        <span>${escapeHtml(item.Teléfono || "-")}</span>
      </div>
      <div class="row">
        ${activeBadge(item.Activo)}
        <span class="chip">${countBy("Checklists", "Responsable", item.IDPersonal)} checklists</span>
        <span class="chip">${countBy("Problemas", "Responsable", item.IDPersonal)} problemas</span>
        <button class="btn secondary small" data-action="edit-personal" data-id="${escapeAttr(item.IDPersonal)}" type="button">Editar</button>
      </div>
    </article>
  `;
}

function renderProblemGroups(items) {
  const order = ["Pendiente", "En curso", "Resuelto"];
  return order.map((status) => {
    const groupItems = items.filter((item) => (item.Estado || "Pendiente") === status).sort((a, b) => compareText(getPersonalName(a.Responsable), getPersonalName(b.Responsable)));
    return `
      <details class="group-card state-${statusClass(status)}" open>
        <summary class="group-summary">
          <span class="chevron">›</span>
          <strong>${escapeHtml(status)}</strong>
          <span class="chip">${groupItems.length}</span>
        </summary>
        <div class="group-grid">${groupItems.length ? groupItems.map(problemCard).join("") : empty("Sin problemas en este estado")}</div>
      </details>
    `;
  }).join("");
}

function renderChecklistGroups(items) {
  const byResponsible = groupBy(items, (item) => getPersonalName(item.Responsable)).sort((a, b) => compareText(a.label, b.label));
  return byResponsible.map((responsibleGroup) => {
    const byTask = groupBy(sortByDate(responsibleGroup.items, "Fecha"), (item) => getTareaName(item.Tarea)).sort((a, b) => compareText(a.label, b.label));
    return `
      <details class="group-card group-level-1" open>
        <summary class="group-summary">
          <span class="chevron">›</span>
          <strong>${escapeHtml(responsibleGroup.label)}</strong>
          <span class="chip">${responsibleGroup.items.length}</span>
        </summary>
        <div class="nested-groups">
          ${byTask.map((taskGroup) => `
            <details class="group-card group-level-2" open>
              <summary class="group-summary">
                <span class="chevron">›</span>
                <strong>${escapeHtml(taskGroup.label)}</strong>
                <span class="chip">${taskGroup.items.length}</span>
              </summary>
              <div class="group-grid">${taskGroup.items.map(checklistCard).join("")}</div>
            </details>
          `).join("")}
        </div>
      </details>
    `;
  }).join("");
}

function renderPersonal() {
  const items = [...table("Personal")].sort((a, b) => compareText(a.Nombre, b.Nombre));
  return `
    <section class="section-head">
      <div><h2>Personal</h2><p class="meta">${items.length} registros cargados agrupados por área</p></div>
      <button class="btn" data-action="new-personal" type="button">Nuevo registro</button>
    </section>
    <section class="group-stack">${items.length ? renderPersonalGroups(items) : empty("No hay personal cargado")}</section>
  `;
}

function renderLugares() {
  return renderMaster({
    tableName: "Lugares",
    title: "Lugares",
    action: "new-lugar",
    emptyText: "No hay lugares cargados",
    card: (item) => `
      <article class="card clickable" data-action="detail-lugar" data-id="${escapeAttr(item.IDLugar)}">
        <div class="card-head"><h3 class="card-title">${escapeHtml(item.Lugar || "Sin lugar")}</h3>${activeBadge(item.Activo)}</div>
        <p class="meta">${escapeHtml(item.Descripción || "Sin descripción")}</p>
        <div class="row">
          <span class="badge neutral">${countBy("Checklists", "Lugar", item.IDLugar)} checklists</span>
          <span class="badge neutral">${countBy("Problemas", "Lugar", item.IDLugar)} problemas</span>
        </div>
        <button class="btn secondary" data-action="edit-lugar" data-id="${escapeAttr(item.IDLugar)}" type="button">Editar</button>
      </article>`
  });
}

function renderTareas() {
  return renderMaster({
    tableName: "Tareas",
    title: "Tareas",
    action: "new-tarea",
    emptyText: "No hay tareas cargadas",
    card: (item) => `
      <article class="card clickable" data-action="detail-tarea" data-id="${escapeAttr(item.IDTareas)}">
        <div class="card-head"><h3 class="card-title">${escapeHtml(item.Tarea || "Sin tarea")}</h3>${activeBadge(item.Activo)}</div>
        <p class="meta">${escapeHtml(item.Descripción || "Sin descripción")}</p>
        <span class="badge neutral">${countBy("Checklists", "Tarea", item.IDTareas)} checklists asociados</span>
        <button class="btn secondary" data-action="edit-tarea" data-id="${escapeAttr(item.IDTareas)}" type="button">Editar</button>
      </article>`
  });
}

function renderCategorias() {
  return renderMaster({
    tableName: "Categorías",
    title: "Categorías",
    action: "new-categoria",
    emptyText: "No hay categorías cargadas",
    card: (item) => `
      <article class="card clickable" data-action="detail-categoria" data-id="${escapeAttr(item.IDCategorias)}">
        <div class="card-head"><h3 class="card-title">${escapeHtml(item.Categoría || "Sin categoría")}</h3>${activeBadge(item.Activo)}</div>
        <p class="meta">${escapeHtml(item.Descripción || "Sin descripción")}</p>
        <span class="badge neutral">${countBy("Problemas", "Categoría", item.IDCategorias)} problemas asociados</span>
        <button class="btn secondary" data-action="edit-categoria" data-id="${escapeAttr(item.IDCategorias)}" type="button">Editar</button>
      </article>`
  });
}

function renderMaster(config) {
  const items = table(config.tableName);
  return `
    <section class="section-head">
      <div><h2>${escapeHtml(config.title)}</h2><p class="meta">${items.length} registros cargados</p></div>
      <button class="btn" data-action="${config.action}" type="button">Nuevo registro</button>
    </section>
    <section class="card-grid">${items.length ? items.map(config.card).join("") : empty(config.emptyText)}</section>
  `;
}

function bindViewEvents() {
  app.querySelectorAll("[data-action]").forEach((element) => {
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      handleAction(element.dataset.action, element.dataset.id);
    });
  });

  app.querySelectorAll("[data-filter-scope]").forEach((bar) => {
    const scope = bar.dataset.filterScope;
    bar.querySelectorAll("[data-filter]").forEach((control) => {
      control.addEventListener("input", () => {
        state.filters[scope][control.dataset.filter] = control.value;
        render();
      });
      control.addEventListener("change", () => {
        state.filters[scope][control.dataset.filter] = control.value;
        render();
      });
    });
  });
}

function handleAction(action, id) {
  const actions = {
    "new-checklist": () => openChecklistForm(),
    "toggle-checklist": () => toggleChecklist(id),
    "new-problema": () => openProblemForm(),
    "next-problem-state": () => nextProblemState(id),
    "new-personal": () => openPersonalForm(),
    "edit-personal": () => openPersonalForm(findById("Personal", "IDPersonal", id)),
    "new-lugar": () => openLugarForm(),
    "edit-lugar": () => openLugarForm(findById("Lugares", "IDLugar", id)),
    "detail-lugar": () => openDetail("lugar", id),
    "new-tarea": () => openTareaForm(),
    "edit-tarea": () => openTareaForm(findById("Tareas", "IDTareas", id)),
    "detail-tarea": () => openDetail("tarea", id),
    "new-categoria": () => openCategoriaForm(),
    "edit-categoria": () => openCategoriaForm(findById("Categorías", "IDCategorias", id)),
    "detail-categoria": () => openDetail("categoria", id),
    "detail-personal": () => openDetail("personal", id)
  };
  if (actions[action]) actions[action]();
}

function openChecklistForm(record) {
  const isEdit = Boolean(record);
  openModal(isEdit ? "Editar checklist" : "Nuevo checklist", [
    inputField("Fecha", "Fecha", "date", toDateInput(record?.Fecha || new Date())),
    selectField("Tarea", "Tarea", record?.Tarea || "", activeRows("Tareas"), "IDTareas", "Tarea"),
    selectField("Lugar", "Lugar", record?.Lugar || "", activeRows("Lugares"), "IDLugar", "Lugar"),
    inputField("Horario", "Horario", "time", toTimeInput(record?.Horario || "")),
    selectField("Responsable", "Responsable", record?.Responsable || "", activeRows("Personal"), "IDPersonal", "Nombre"),
    selectField("Completado", "Completado", String(asBool(record?.Completado)), [{ id: "false", label: "Pendiente" }, { id: "true", label: "Completado" }], "id", "label"),
    inputField("Foto", "Foto", "text", record?.Foto || "", "full", "Ruta de imagen opcional")
  ], async (values) => {
    const data = { Fecha: values.Fecha, Tarea: values.Tarea, Lugar: values.Lugar, Horario: values.Horario, Responsable: values.Responsable, Completado: values.Completado === "true", Foto: values.Foto };
    await saveRecord("Checklists", "IDCheck", isEdit ? record.IDCheck : nextId("Checklists", "IDCheck", "CHE"), data, isEdit);
  });
}

function openProblemForm(record) {
  const isEdit = Boolean(record);
  openModal(isEdit ? "Editar problema" : "Nuevo problema", [
    inputField("Fecha", "Fecha", "date", toDateInput(record?.Fecha || new Date())),
    inputField("Descripción", "Descripción", "textarea", record?.Descripción || "", "full"),
    selectField("Lugar", "Lugar", record?.Lugar || "", activeRows("Lugares"), "IDLugar", "Lugar"),
    selectField("Categoría", "Categoría", record?.Categoría || "", activeRows("Categorías"), "IDCategorias", "Categoría"),
    selectField("Responsable", "Responsable", record?.Responsable || "", activeRows("Personal"), "IDPersonal", "Nombre"),
    selectField("Estado", "Estado", record?.Estado || "Pendiente", ["Pendiente", "En curso", "Resuelto"].map((value) => ({ id: value, label: value })), "id", "label"),
    inputField("Foto", "Foto", "text", record?.Foto || "", "full", "Ruta de imagen opcional")
  ], async (values) => {
    const data = { Fecha: values.Fecha, Descripción: values.Descripción, Lugar: values.Lugar, Categoría: values.Categoría, Responsable: values.Responsable, Estado: values.Estado, Foto: values.Foto };
    await saveRecord("Problemas", "IDProblemas", isEdit ? record.IDProblemas : nextId("Problemas", "IDProblemas", "Pro"), data, isEdit);
  });
}

function openPersonalForm(record) {
  const isEdit = Boolean(record);
  openModal(isEdit ? "Editar personal" : "Nuevo personal", [
    inputField("Nombre", "Nombre", "text", record?.Nombre || ""),
    inputField("Teléfono", "Teléfono", "tel", record?.Teléfono || ""),
    inputField("Area", "Area", "text", record?.Area || ""),
    selectField("Activo", "Activo", String(record ? asBool(record.Activo) : true), [{ id: "true", label: "Activo" }, { id: "false", label: "Inactivo" }], "id", "label")
  ], async (values) => {
    const data = { Nombre: values.Nombre, Teléfono: values.Teléfono, Activo: values.Activo === "true", Area: values.Area };
    await saveRecord("Personal", "IDPersonal", isEdit ? record.IDPersonal : nextId("Personal", "IDPersonal", "Per"), data, isEdit);
  });
}

function openLugarForm(record) {
  const isEdit = Boolean(record);
  openModal(isEdit ? "Editar lugar" : "Nuevo lugar", [
    inputField("Lugar", "Lugar", "text", record?.Lugar || ""),
    inputField("Descripción", "Descripción", "textarea", record?.Descripción || "", "full"),
    selectField("Activo", "Activo", String(record ? asBool(record.Activo) : true), [{ id: "true", label: "Activo" }, { id: "false", label: "Inactivo" }], "id", "label")
  ], async (values) => {
    const data = { Lugar: values.Lugar, Descripción: values.Descripción, Activo: values.Activo === "true" };
    await saveRecord("Lugares", "IDLugar", isEdit ? record.IDLugar : nextId("Lugares", "IDLugar", "Lug"), data, isEdit);
  });
}

function openTareaForm(record) {
  const isEdit = Boolean(record);
  openModal(isEdit ? "Editar tarea" : "Nueva tarea", [
    inputField("Tarea", "Tarea", "text", record?.Tarea || ""),
    inputField("Descripción", "Descripción", "textarea", record?.Descripción || "", "full"),
    selectField("Activo", "Activo", String(record ? asBool(record.Activo) : true), [{ id: "true", label: "Activo" }, { id: "false", label: "Inactivo" }], "id", "label")
  ], async (values) => {
    const data = { Tarea: values.Tarea, Descripción: values.Descripción, Activo: values.Activo === "true" };
    await saveRecord("Tareas", "IDTareas", isEdit ? record.IDTareas : nextId("Tareas", "IDTareas", "TAR"), data, isEdit);
  });
}

function openCategoriaForm(record) {
  const isEdit = Boolean(record);
  openModal(isEdit ? "Editar categoría" : "Nueva categoría", [
    inputField("Categoría", "Categoría", "text", record?.Categoría || ""),
    inputField("Descripción", "Descripción", "textarea", record?.Descripción || "", "full"),
    selectField("Activo", "Activo", String(record ? asBool(record.Activo) : true), [{ id: "true", label: "Activo" }, { id: "false", label: "Inactivo" }], "id", "label")
  ], async (values) => {
    const data = { Categoría: values.Categoría, Descripción: values.Descripción, Activo: values.Activo === "true" };
    await saveRecord("Categorías", "IDCategorias", isEdit ? record.IDCategorias : nextId("Categorías", "IDCategorias", "Cat"), data, isEdit);
  });
}

function openModal(title, fields, onSubmit) {
  modalTitle.textContent = title;
  modalForm.innerHTML = `${fields.join("")}<div class="form-actions"><button class="btn ghost" type="button" data-modal-cancel>Cancelar</button><button class="btn" type="submit">Guardar</button></div>`;
  modalBackdrop.classList.remove("hidden");
  modalForm.querySelector("[data-modal-cancel]").addEventListener("click", closeModal);
  modalForm.onsubmit = async (event) => {
    event.preventDefault();
    const submit = modalForm.querySelector("[type='submit']");
    submit.disabled = true;
    try {
      const values = Object.fromEntries(new FormData(modalForm).entries());
      await onSubmit(values);
      closeModal();
    } catch (error) {
      showToast(error.message || "No se pudo guardar", "error");
    } finally {
      submit.disabled = false;
    }
  };
  const first = modalForm.querySelector("input,select,textarea");
  if (first) first.focus();
}

function closeModal() {
  modalBackdrop.classList.add("hidden");
  modalBackdrop.classList.remove("drawer-mode");
  modalForm.innerHTML = "";
  modalForm.onsubmit = null;
}

function openDetail(type, id) {
  const detail = buildDetail(type, id);
  if (!detail) return;
  modalTitle.textContent = detail.title;
  modalForm.innerHTML = detail.html;
  modalForm.onsubmit = null;
  modalBackdrop.classList.add("drawer-mode");
  modalBackdrop.classList.remove("hidden");
}

function buildDetail(type, id) {
  const builders = {
    personal: () => {
      const item = findById("Personal", "IDPersonal", id);
      if (!item) return null;
      const checks = related("Checklists", "Responsable", id);
      const problems = related("Problemas", "Responsable", id);
      return {
        title: item.Nombre || "Personal",
        html: detailShell([
          detailField("Teléfono", item.Teléfono || "-"),
          detailField("Área", item.Area || "-"),
          detailField("Estado", asBool(item.Activo) ? "Activo" : "Inactivo")
        ], checks, problems)
      };
    },
    lugar: () => {
      const item = findById("Lugares", "IDLugar", id);
      if (!item) return null;
      const checks = related("Checklists", "Lugar", id);
      const problems = related("Problemas", "Lugar", id);
      return {
        title: item.Lugar || "Lugar",
        html: detailShell([
          detailField("Descripción", item.Descripción || "-"),
          detailField("Estado", asBool(item.Activo) ? "Activo" : "Inactivo")
        ], checks, problems)
      };
    },
    tarea: () => {
      const item = findById("Tareas", "IDTareas", id);
      if (!item) return null;
      const checks = related("Checklists", "Tarea", id);
      return {
        title: item.Tarea || "Tarea",
        html: detailShell([
          detailField("Descripción", item.Descripción || "-"),
          detailField("Estado", asBool(item.Activo) ? "Activo" : "Inactivo")
        ], checks, [])
      };
    },
    categoria: () => {
      const item = findById("Categorías", "IDCategorias", id);
      if (!item) return null;
      const problems = related("Problemas", "Categoría", id);
      return {
        title: item.Categoría || "Categoría",
        html: detailShell([
          detailField("Descripción", item.Descripción || "-"),
          detailField("Estado", asBool(item.Activo) ? "Activo" : "Inactivo")
        ], [], problems)
      };
    }
  };
  return builders[type] ? builders[type]() : null;
}

function detailShell(fields, checklists, problemas) {
  return `
    <section class="detail-body full">
      <div class="detail-fields">${fields.join("")}</div>
      <div class="related-block">
        <h3>Checklists asociados <span class="chip">${checklists.length}</span></h3>
        ${checklists.length ? checklists.slice(0, 30).map(relatedChecklistRow).join("") : empty("Sin checklists relacionados")}
      </div>
      <div class="related-block">
        <h3>Problemas asociados <span class="chip">${problemas.length}</span></h3>
        ${problemas.length ? problemas.slice(0, 30).map(relatedProblemRow).join("") : empty("Sin problemas relacionados")}
      </div>
    </section>
  `;
}

function detailField(label, value) {
  return `<div class="detail-field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

function related(tableName, column, value) {
  return sortByDate(table(tableName).filter((item) => String(item[column]) === String(value)), "Fecha");
}

function relatedChecklistRow(item) {
  return `
    <article class="related-row">
      <div>
        <strong>${escapeHtml(getTareaName(item.Tarea))}</strong>
        <span>${escapeHtml(formatDate(item.Fecha))} · ${escapeHtml(getLugarName(item.Lugar))}</span>
      </div>
      <span class="badge ${asBool(item.Completado) ? "done" : "pending"}">${asBool(item.Completado) ? "Completado" : "Pendiente"}</span>
    </article>
  `;
}

function relatedProblemRow(item) {
  return `
    <article class="related-row">
      <div>
        <strong>${escapeHtml(item.Descripción || "Sin descripción")}</strong>
        <span>${escapeHtml(formatDate(item.Fecha))} · ${escapeHtml(getLugarName(item.Lugar))}</span>
      </div>
      <span class="badge ${statusClass(item.Estado)}">${escapeHtml(item.Estado || "Sin estado")}</span>
    </article>
  `;
}

async function saveRecord(tableName, idColumn, id, record, isEdit) {
  const payloadRecord = { [idColumn]: id, ...record };
  if (isEdit) {
    await apiPost({ action: "update", table: tableName, idColumn, id, record: payloadRecord });
    const index = state.data[tableName].findIndex((item) => item[idColumn] === id);
    if (index >= 0) state.data[tableName][index] = { ...state.data[tableName][index], ...payloadRecord };
  } else {
    await apiPost({ action: "create", table: tableName, record: payloadRecord });
    state.data[tableName].push(payloadRecord);
  }
  saveCache();
  render();
  showToast("Registro guardado", "success");
}

async function toggleChecklist(id) {
  const record = findById("Checklists", "IDCheck", id);
  if (!record) return;
  await saveRecord("Checklists", "IDCheck", id, { ...record, Completado: !asBool(record.Completado) }, true);
}

async function nextProblemState(id) {
  const record = findById("Problemas", "IDProblemas", id);
  if (!record) return;
  const order = ["Pendiente", "En curso", "Resuelto"];
  const current = Math.max(0, order.indexOf(record.Estado));
  const next = order[Math.min(current + 1, order.length - 1)];
  await saveRecord("Problemas", "IDProblemas", id, { ...record, Estado: next }, true);
}

function filteredChecklists() {
  const filters = state.filters.checklists;
  return sortByDate(table("Checklists"), "Fecha").filter((item) => {
    const text = [getTareaName(item.Tarea), getLugarName(item.Lugar), getPersonalName(item.Responsable)].join(" ").toLowerCase();
    return (!filters.fecha || toDateInput(item.Fecha) === filters.fecha)
      && (!filters.lugar || item.Lugar === filters.lugar)
      && (!filters.responsable || item.Responsable === filters.responsable)
      && (!filters.estado || (filters.estado === "completado") === asBool(item.Completado))
      && (!filters.texto || text.includes(filters.texto.toLowerCase()));
  });
}

function filteredProblemas() {
  const filters = state.filters.problemas;
  return sortByDate(table("Problemas"), "Fecha").filter((item) => {
    const text = [item.Descripción, getLugarName(item.Lugar), getCategoriaName(item.Categoría), getPersonalName(item.Responsable)].join(" ").toLowerCase();
    return (!filters.estado || item.Estado === filters.estado)
      && (!filters.lugar || item.Lugar === filters.lugar)
      && (!filters.categoria || item.Categoría === filters.categoria)
      && (!filters.responsable || item.Responsable === filters.responsable)
      && (!filters.texto || text.includes(filters.texto.toLowerCase()));
  });
}

function getTareaName(id) {
  return lookup("Tareas", "IDTareas", id, "Tarea");
}

function getLugarName(id) {
  return lookup("Lugares", "IDLugar", id, "Lugar");
}

function getPersonalName(id) {
  return lookup("Personal", "IDPersonal", id, "Nombre");
}

function getCategoriaName(id) {
  return lookup("Categorías", "IDCategorias", id, "Categoría");
}

function lookup(tableName, idColumn, id, labelColumn) {
  const row = table(tableName).find((item) => String(item[idColumn]) === String(id));
  if (row && row[labelColumn]) return row[labelColumn];
  return id ? `${id} (sin referencia)` : "Sin asignar";
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function formatTime(value) {
  if (!value) return "-";
  if (/^\d{2}:\d{2}/.test(String(value))) return String(value).slice(0, 5);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

function toDateInput(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function toTimeInput(value) {
  if (!value) return "";
  if (/^\d{2}:\d{2}/.test(String(value))) return String(value).slice(0, 5);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function emptyData() {
  return Object.fromEntries(CONFIG.TABLES.map((name) => [name, []]));
}

function normalizeData(data) {
  const normalized = emptyData();
  CONFIG.TABLES.forEach((name) => {
    normalized[name] = Array.isArray(data[name]) ? data[name] : [];
  });
  return normalized;
}

function table(name) {
  return state.data[name] || [];
}

function activeRows(name) {
  return table(name).filter((item) => asBool(item.Activo));
}

function asBool(value) {
  return value === true || value === "true" || value === "TRUE" || value === 1 || value === "1";
}

function findById(tableName, idColumn, id) {
  return table(tableName).find((item) => String(item[idColumn]) === String(id));
}

function nextId(tableName, idColumn, prefix) {
  const max = table(tableName).reduce((highest, item) => {
    const value = String(item[idColumn] || "");
    const number = Number(value.replace(prefix, ""));
    return Number.isFinite(number) ? Math.max(highest, number) : highest;
  }, -1);
  return `${prefix}${String(max + 1).padStart(4, "0")}`;
}

function sortByDate(items, column) {
  return [...items].sort((a, b) => new Date(b[column] || 0) - new Date(a[column] || 0));
}

function countBy(tableName, column, value) {
  return table(tableName).filter((item) => String(item[column]) === String(value)).length;
}

function rank(items, column, resolver) {
  const counts = new Map();
  items.forEach((item) => {
    const key = item[column] || "";
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return [...counts.entries()].map(([id, total]) => ({ label: resolver(id), total })).sort((a, b) => b.total - a.total).slice(0, 6);
}

function groupBy(items, resolver) {
  const groups = new Map();
  items.forEach((item) => {
    const label = resolver(item) || "Sin agrupar";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  });
  return [...groups.entries()].map(([label, groupItems]) => ({ label, items: groupItems }));
}

function compareText(a, b) {
  return String(a || "").localeCompare(String(b || ""), "es", { sensitivity: "base" });
}

function miniDistribution(items, total) {
  if (!items.length) return empty("Sin datos para distribución");
  return `<div class="distribution-list">${items.map((item) => {
    const pct = total ? Math.round((item.total / total) * 100) : 0;
    return `
      <div class="distribution-row">
        <div class="mini-row"><strong>${escapeHtml(item.label)}</strong><span>${item.total} · ${pct}%</span></div>
        <div class="meter"><i style="width:${pct}%"></i></div>
      </div>
    `;
  }).join("")}</div>`;
}

function statusClass(status) {
  return String(status || "").toLowerCase().replace(/\s+/g, "-") || "neutral";
}

function setView(view) {
  state.view = view;
  render();
  app.focus();
}

function updateActiveNav() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view);
  });
}

function updateConnection() {
  connectionStatus.classList.toggle("online", state.online && !state.syncing);
  connectionStatus.classList.toggle("offline", !state.online);
  connectionStatus.innerHTML = `<i></i> ${state.syncing ? "Sincronizando" : state.online ? "Online" : "Offline"}`;
  syncBtn.disabled = state.syncing;
}

function showToast(message, type = "") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  toastWrap.appendChild(toast);
  setTimeout(() => toast.remove(), 3600);
}

function kpi(label, value, hint) {
  return `<article class="kpi-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(hint)}</small></article>`;
}

function panel(title, content) {
  return `<article class="panel"><h2>${escapeHtml(title)}</h2>${content}</article>`;
}

function miniList(items, mapper) {
  if (!items.length) return empty("Sin registros");
  return `<div class="table-like">${items.map((item) => `<div class="mini-row"><strong>${mapper(item)}</strong></div>`).join("")}</div>`;
}

function miniRank(items) {
  if (!items.length) return empty("Sin datos para ranking");
  return `<div class="table-like">${items.map((item) => `<div class="mini-row"><strong>${escapeHtml(item.label)}</strong><span>${item.total}</span></div>`).join("")}</div>`;
}

function empty(text) {
  return `<div class="empty">${escapeHtml(text)}</div>`;
}

function field(label, control, extraClass = "") {
  return `<label class="field ${extraClass}"><span>${escapeHtml(label)}</span>${control}</label>`;
}

function selected(actual, value) {
  return String(actual) === String(value) ? "selected" : "";
}

function selectHtml(name, value, rows, idColumn, labelColumn, emptyLabel = "Seleccionar") {
  return `<select class="select" data-filter="${escapeAttr(name)}"><option value="">${escapeHtml(emptyLabel)}</option>${rows.map((row) => `<option value="${escapeAttr(row[idColumn])}" ${selected(value, row[idColumn])}>${escapeHtml(row[labelColumn] || row[idColumn])}</option>`).join("")}</select>`;
}

function inputField(label, name, type, value = "", extraClass = "", placeholder = "") {
  if (type === "textarea") {
    return field(label, `<textarea class="textarea" name="${escapeAttr(name)}" placeholder="${escapeAttr(placeholder)}">${escapeHtml(value)}</textarea>`, extraClass);
  }
  return field(label, `<input class="input" name="${escapeAttr(name)}" type="${escapeAttr(type)}" value="${escapeAttr(value)}" placeholder="${escapeAttr(placeholder)}">`, extraClass);
}

function selectField(label, name, value, rows, idColumn, labelColumn, extraClass = "") {
  const options = rows.map((row) => `<option value="${escapeAttr(row[idColumn])}" ${selected(value, row[idColumn])}>${escapeHtml(row[labelColumn] || row[idColumn])}</option>`).join("");
  return field(label, `<select class="select" name="${escapeAttr(name)}" required>${options}</select>`, extraClass);
}

function activeBadge(value) {
  return `<span class="badge ${asBool(value) ? "active" : "inactive"}">${asBool(value) ? "Activo" : "Inactivo"}</span>`;
}

function photoHtml(path) {
  if (!path) return "";
  const src = String(path);
  return `<img class="photo" src="${escapeAttr(src)}" alt="Foto asociada" loading="lazy" onerror="this.style.display='none'">`;
}
