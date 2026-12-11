// Configuración de API
const IS_SEPARATE_LOCAL =
  location.protocol === "file:" ||
  ((location.hostname === "localhost" || location.hostname === "127.0.0.1") && location.port !== "8000");
const API_BASE_URL = IS_SEPARATE_LOCAL ? "http://localhost:8000/api" : "/api";

// Configuraciones
const APPOINTMENTS_PER_PAGE = 6; // Regla: máximo 6 citas por página
const REPORT_ROWS_PER_PAGE = 5;  // Regla: 5 filas por página en reportes
const STATUS_NAMES = ["Programada", "Completada", "Cancelada"];
const STATUS_COLORS = { Programada: "#0284c7", Completada: "#15803d", Cancelada: "#dc2626" };
const CHART_COLORS = ["#178578", "#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#64748b", "#0ea5e9", "#84cc16"];
const WEEKDAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Estados globales
let allAppointments = [];
let allPets = [];
let availableServices = [];
let currentStatusFilter = "";
let appointmentsPage = 1;
let pendingDeleteId = null;
let isSavingAppointment = false;

// Estados de filtros avanzados (Vista Citas)
let advancedFilters = { dateFrom: "", dateTo: "", veterinarian: "", specialty: "", pet: "" };

// Estado de reportes
let reportData = null;
let currentReport = "agenda";
let reportPage = 1;
let reportFilters = { dateFrom: "", dateTo: "", veterinarian: "", pet: "", searchPets: "", specialty: "", searchVet: "" };

// Elementos del DOM
const appointmentsTableBody = document.getElementById("appointments-tbody");
const searchInput = document.getElementById("search-input");
const alertBox = document.getElementById("alert-box");
const alertMessage = document.getElementById("alert-message");

/* ---------- Funciones de Ayuda ---------- */
function addElement(parent, tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

function addOption(select, value, label) {
  const option = addElement(select, "option", label);
  option.value = value;
  return option;
}

function normalizeText(value) {
  return String(value === null || value === undefined ? "" : value)
    .toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function matchesText(query, values) {
  return query === "" || normalizeText(values.join(" ")).includes(query);
}

function pluralize(amount, singular, plural) {
  return amount + " " + (amount === 1 ? singular : plural);
}

function formatPercentage(value, total) {
  return (total > 0 ? Math.round((value / total) * 100) : 0) + "%";
}

function showAlert(message, type = "success") {
  alertBox.className = "alert alert-" + type;
  alertMessage.textContent = message;
  alertBox.classList.remove("hidden");
  setTimeout(() => alertBox.classList.add("hidden"), 5000);
}
document.getElementById("alert-close").addEventListener("click", () => alertBox.classList.add("hidden"));

function formatDateTime(isoString) {
  if (!isoString) return "—";
  return new Date(isoString).toLocaleString("es-CO", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function formatTime(isoString) {
  if (!isoString) return "—";
  return new Date(isoString).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
}

function formatCurrency(amount) {
  return Number(amount).toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 2 });
}

function getDateKey(isoString) {
  return String(isoString || "").slice(0, 10);
}

function formatDayHeading(dateKey) {
  const dateParts = dateKey.split("-").map(Number);
  const day = new Date(dateParts[0], dateParts[1] - 1, dateParts[2]);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dayDifference = Math.round((day.getTime() - today.getTime()) / 86400000);

  let fullDate = `${WEEKDAY_NAMES[day.getDay()]} ${day.getDate()} de ${MONTH_NAMES[day.getMonth()]}`;
  if (day.getFullYear() !== today.getFullYear()) fullDate += ` de ${day.getFullYear()}`;

  if (dayDifference === 0) return { title: "📅 Hoy", detail: fullDate };
  if (dayDifference === 1) return { title: "📆 Mañana", detail: fullDate };
  return { title: fullDate, detail: "" };
}

function renderPagination(container, currentPage, totalItems, pageSize, onPageChange) {
  container.innerHTML = "";
  if (totalItems === 0) return;

  const totalPages = Math.ceil(totalItems / pageSize);
  const firstItem = (currentPage - 1) * pageSize + 1;
  const lastItem = Math.min(currentPage * pageSize, totalItems);
  addElement(container, "span", `Mostrando ${firstItem}–${lastItem} de ${totalItems}`);

  const controls = addElement(container, "div", undefined, "pagination-controls");
  const previousButton = addElement(controls, "button", "‹ Anterior", "page-button");
  previousButton.type = "button";
  previousButton.disabled = currentPage <= 1;
  previousButton.addEventListener("click", () => onPageChange(currentPage - 1));

  addElement(controls, "span", `Página ${currentPage} de ${totalPages}`, "page-label");

  const nextButton = addElement(controls, "button", "Siguiente ›", "page-button");
  nextButton.type = "button";
  nextButton.disabled = currentPage >= totalPages;
  nextButton.addEventListener("click", () => onPageChange(currentPage + 1));
}

const FIELD_LABELS = {
  pet_id: "Mascota",
  veterinarian_id: "Veterinario",
  scheduled_at: "Fecha y hora",
  reason: "Motivo",
  status: "Estado",
  notes: "Notas",
  services: "Servicios",
  service_id: "Servicio",
  quantity: "Cantidad"
};

// La API responde "detail" como texto (400, 404, 503) o como una lista de
// errores de validación (422). Devuelve siempre un mensaje legible en español.
function getErrorMessage(errorData, fallback) {
  const detail = errorData.detail;
  if (!Array.isArray(detail)) return detail || fallback;
  return detail.map(err => {
    const field = err.loc[err.loc.length - 1];
    const label = FIELD_LABELS[field] || field;
    const ctx = err.ctx || {};
    if (err.type === "value_error") return err.msg.replace("Value error, ", "") + ".";
    if (err.type === "missing" || err.type === "string_too_short") return `${label}: es obligatorio.`;
    if (err.type === "string_too_long") return `${label}: máximo ${ctx.max_length} caracteres.`;
    if (err.type === "greater_than") return `${label}: debe ser mayor que ${ctx.gt}.`;
    return `${label}: el valor no es válido.`;
  }).join(" ");
}

// Idempotencia: cada cita nueva lleva una llave (Idempotency-Key). Si el mismo
// envío se repite (doble clic, conexión lenta, reintento), se manda la MISMA
// llave y la API crea la cita una sola vez. Si cambian los datos, llave nueva.
let pendingCreation = null;

function createIdempotencyKey() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  // Respaldo para navegadores sin randomUUID (páginas sin https).
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, digit =>
    (digit ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (digit / 4)))).toString(16)
  );
}

function getIdempotencyKey(requestBody) {
  if (!pendingCreation || pendingCreation.body !== requestBody) {
    pendingCreation = { key: createIdempotencyKey(), body: requestBody };
  }
  return pendingCreation.key;
}

/* ---------- Citas: Carga y Filtros ---------- */
async function loadAppointments() {
  try {
    const response = await fetch(API_BASE_URL + "/appointments");
    if (!response.ok) throw new Error("Error al cargar citas.");
    
    allAppointments = await response.json();
    await loadSearchResults();
    await populateDropdownsFromData();
  } catch (error) {
    appointmentsTableBody.innerHTML = `<tr><td colspan="6" class="empty-state">⚠️ ${error.message}</td></tr>`;
    showAlert("No se pudo conectar con la API.", "error");
  }
}

// Búsqueda en SQL: el texto se manda a la API (?search=) y PostgreSQL filtra
// con LIKE. Mientras no haya texto, se usa la lista completa.
let searchResults = null;
let searchRequestNumber = 0;
let searchTimer = null;

async function loadSearchResults() {
  const text = searchInput.value.trim();
  const requestNumber = ++searchRequestNumber;

  if (text === "") {
    searchResults = null;
    renderTable();
    return;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/appointments?search=${encodeURIComponent(text)}`);
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(getErrorMessage(errorData, "No se pudo buscar."));
    }
    const results = await response.json();
    // Si mientras tanto se escribió otra cosa, se ignora esta respuesta vieja.
    if (requestNumber !== searchRequestNumber) return;
    searchResults = results;
    renderTable();
  } catch (error) {
    if (requestNumber !== searchRequestNumber) return;
    showAlert(error.name === "TypeError" ? "No hubo conexión con el servidor." : error.message, "error");
  }
}

function updateCounters(appointments) {
  document.getElementById("count-todas").textContent = appointments.length;
  document.getElementById("count-programada").textContent = appointments.filter(a => a.status === "Programada").length;
  document.getElementById("count-completada").textContent = appointments.filter(a => a.status === "Completada").length;
  document.getElementById("count-cancelada").textContent = appointments.filter(a => a.status === "Cancelada").length;
}

async function populateDropdownsFromData() {
  try {
    const [petsRes, vetsRes, servicesRes] = await Promise.all([
      fetch(API_BASE_URL + "/pets"), fetch(API_BASE_URL + "/veterinarians"), fetch(API_BASE_URL + "/services")
    ]);
    
    const pets = await petsRes.json();
    const vets = await vetsRes.json();
    allPets = pets;
    availableServices = await servicesRes.json();

    // Formulario Modal
    const petSelect = document.getElementById("pet-select");
    petSelect.innerHTML = '<option value="">Selecciona una mascota...</option>';
    pets.forEach(p => addOption(petSelect, p.id, `${p.name} (${p.owner_name})`));

    const vetSelect = document.getElementById("vet-select");
    vetSelect.innerHTML = '<option value="">Selecciona un veterinario...</option>';
    vets.forEach(v => addOption(vetSelect, v.id, `${v.name} · ${v.specialty_name}`));

    // Filtros Avanzados Citas
    const vetFilter = document.getElementById("vet-filter");
    vetFilter.innerHTML = '<option value="">Todos</option>';
    vets.forEach(v => addOption(vetFilter, v.name, v.name));
    vetFilter.value = advancedFilters.veterinarian;

    const specialtyFilter = document.getElementById("filter-specialty");
    const specialties = [...new Set(vets.map(v => v.specialty_name))].sort();
    specialtyFilter.innerHTML = '<option value="">Todas</option>';
    specialties.forEach(s => addOption(specialtyFilter, s, s));
    specialtyFilter.value = advancedFilters.specialty;

    const petFilter = document.getElementById("filter-pet");
    petFilter.innerHTML = '<option value="">Todas</option>';
    pets.forEach(p => addOption(petFilter, p.name, `${p.name} (${p.owner_name})`));
    petFilter.value = advancedFilters.pet;

    // Filtros de Reportes
    const reportVetFilter = document.getElementById("report-vet-filter");
    if (reportVetFilter) {
      reportVetFilter.innerHTML = '<option value="">Todos los veterinarios</option>';
      vets.forEach(v => addOption(reportVetFilter, v.name, v.name));
    }
    const reportPetFilter = document.getElementById("report-pet-filter");
    if (reportPetFilter) {
      reportPetFilter.innerHTML = '<option value="">Todas las mascotas</option>';
      pets.forEach(p => addOption(reportPetFilter, p.name, p.name));
    }
    const reportSpecialty = document.getElementById("report-specialty-filter");
    if (reportSpecialty) {
      reportSpecialty.innerHTML = '<option value="">Todas las especialidades</option>';
      specialties.forEach(s => addOption(reportSpecialty, s, s));
    }

    renderServiceOptions(availableServices);
  } catch (error) {
    showAlert("Error al cargar catálogos.", "error");
  }
}

/* Lógica de Filtros Avanzados */
document.getElementById("btn-toggle-filters").addEventListener("click", () => {
  document.getElementById("advanced-filters-panel").classList.toggle("hidden");
});

function updateFilterCount() {
  let count = 0;
  if (advancedFilters.dateFrom) count++;
  if (advancedFilters.dateTo) count++;
  if (advancedFilters.veterinarian) count++;
  if (advancedFilters.specialty) count++;
  if (advancedFilters.pet) count++;
  
  const badge = document.getElementById("filter-count");
  badge.textContent = count;
  badge.classList.toggle("hidden", count === 0);
}

function readAdvancedFilters() {
  advancedFilters.dateFrom = document.getElementById("filter-date-from").value;
  advancedFilters.dateTo = document.getElementById("filter-date-to").value;
  advancedFilters.veterinarian = document.getElementById("vet-filter").value;
  advancedFilters.specialty = document.getElementById("filter-specialty").value;
  advancedFilters.pet = document.getElementById("filter-pet").value;
  updateFilterCount();
  appointmentsPage = 1;
  renderTable();
}

["filter-date-from", "filter-date-to", "vet-filter", "filter-specialty", "filter-pet"].forEach(id => {
  document.getElementById(id).addEventListener("change", readAdvancedFilters);
});

document.getElementById("btn-clear-filters").addEventListener("click", () => {
  document.getElementById("filter-date-from").value = "";
  document.getElementById("filter-date-to").value = "";
  document.getElementById("vet-filter").value = "";
  document.getElementById("filter-specialty").value = "";
  document.getElementById("filter-pet").value = "";
  readAdvancedFilters();
});

/* Renderizado de la Tabla */
function filterAppointments() {
  // La búsqueda de texto ya la hizo la API; aquí solo se aplican estado y filtros.
  const baseList = searchResults || allAppointments;

  return baseList.filter(a => {
    // Filtro por píldoras de estado
    if (currentStatusFilter && a.status !== currentStatusFilter) return false;
    
    // Filtros avanzados
    if (advancedFilters.veterinarian && a.veterinarian_name !== advancedFilters.veterinarian) return false;
    if (advancedFilters.specialty && a.specialty_name !== advancedFilters.specialty) return false;
    if (advancedFilters.pet && a.pet_name !== advancedFilters.pet) return false;
    
    const dateKey = getDateKey(a.scheduled_at);
    if (advancedFilters.dateFrom && dateKey < advancedFilters.dateFrom) return false;
    if (advancedFilters.dateTo && dateKey > advancedFilters.dateTo) return false;

    return true;
  });
}

function renderTable() {
  const matching = filterAppointments();
  updateCounters(allAppointments); // Contadores siempre muestran el total real

  // Regla estricta: Programadas primero, luego ascendente por fecha
  matching.sort((a, b) => {
    if (a.status === "Programada" && b.status !== "Programada") return -1;
    if (b.status === "Programada" && a.status !== "Programada") return 1;
    return new Date(a.scheduled_at) - new Date(b.scheduled_at);
  });

  const paginationContainer = document.getElementById("appointments-pagination");
  appointmentsTableBody.innerHTML = "";

  if (matching.length === 0) {
    appointmentsTableBody.innerHTML = `<tr><td colspan="6" class="empty-state">No se encontraron citas.</td></tr>`;
    paginationContainer.innerHTML = "";
    return;
  }

  const totalPages = Math.ceil(matching.length / APPOINTMENTS_PER_PAGE);
  if (appointmentsPage > totalPages) appointmentsPage = totalPages;
  if (appointmentsPage < 1) appointmentsPage = 1;

  const appointmentsPerDate = {};
  matching.forEach(a => {
    const k = getDateKey(a.scheduled_at);
    appointmentsPerDate[k] = (appointmentsPerDate[k] || 0) + 1;
  });

  const firstIndex = (appointmentsPage - 1) * APPOINTMENTS_PER_PAGE;
  const pageData = matching.slice(firstIndex, firstIndex + APPOINTMENTS_PER_PAGE);

  let prevDateKey = null;
  pageData.forEach(a => {
    const dateKey = getDateKey(a.scheduled_at);
    if (dateKey !== prevDateKey) {
      const heading = formatDayHeading(dateKey);
      const row = addElement(appointmentsTableBody, "tr", undefined, "date-row");
      const cell = addElement(row, "td");
      cell.colSpan = 6;
      const content = addElement(cell, "div", undefined, "date-heading");
      const title = addElement(content, "span", heading.title);
      if (heading.detail) addElement(title, "span", heading.detail, "date-detail");
      addElement(content, "span", pluralize(appointmentsPerDate[dateKey], "cita", "citas"), "badge");
      prevDateKey = dateKey;
    }
    appendAppointmentRow(a);
  });

  renderPagination(paginationContainer, appointmentsPage, matching.length, APPOINTMENTS_PER_PAGE, p => {
    appointmentsPage = p;
    renderTable();
  });
}

function appendAppointmentRow(a) {
  const row = addElement(appointmentsTableBody, "tr");
  addElement(row, "td", formatTime(a.scheduled_at), "time-cell");

  const petCell = addElement(row, "td");
  addElement(petCell, "strong", a.pet_name);
  addElement(petCell, "span", a.owner_name, "subtext");

  const vetCell = addElement(row, "td");
  addElement(vetCell, "strong", a.veterinarian_name);
  addElement(vetCell, "span", a.specialty_name, "subtext");

  addElement(row, "td", a.reason, "reason-cell");

  const statusCell = addElement(row, "td");
  const select = addElement(statusCell, "select", undefined, `status-select status-${a.status}`);
  STATUS_NAMES.forEach(s => addOption(select, s, s));
  select.value = a.status;
  select.addEventListener("change", () => handleStatusChange(a.id, select.value, select));

  const actionsCell = addElement(row, "td");
  const actions = addElement(actionsCell, "div", undefined, "actions-cell");

  const btnDetail = addElement(actions, "button", "👁️", "action-btn action-primary");
  btnDetail.title = "Ver detalle";
  btnDetail.addEventListener("click", () => openDetail(a.id));

  const btnEdit = addElement(actions, "button", "✏️", "action-btn");
  btnEdit.title = "Editar cita";
  btnEdit.addEventListener("click", () => startEdit(a.id));

  const btnDelete = addElement(actions, "button", "🗑️", "action-btn action-danger");
  btnDelete.title = "Eliminar cita";
  btnDelete.addEventListener("click", () => askDelete(a.id, a.pet_name));
}

/* Eventos de búsqueda y píldoras */
searchInput.addEventListener("input", () => {
  appointmentsPage = 1;
  // Espera a que se deje de escribir 300 ms para no consultar la base en cada tecla.
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadSearchResults, 300);
});
document.querySelectorAll(".pill").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pill").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    currentStatusFilter = btn.dataset.status;
    appointmentsPage = 1;
    renderTable();
  });
});

/* ---------- CRUD y Modales ---------- */
async function handleStatusChange(id, newStatus, selectElement) {
  try {
    const res = await fetch(`${API_BASE_URL}/appointments/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: newStatus })
    });
    if (!res.ok) throw new Error("Error al actualizar estado.");
    showAlert(`Cita #${id} actualizada a ${newStatus}.`);
    await loadAppointments();
  } catch (err) {
    const oldApp = allAppointments.find(a => a.id === id);
    if (oldApp) selectElement.value = oldApp.status;
    showAlert(err.message, "error");
  }
}

function openDetail(id) {
  const a = allAppointments.find(x => x.id === id);
  if (!a) return;

  // Encabezado
  document.getElementById("detail-id").textContent = `#${a.id}`;
  const badge = document.getElementById("detail-status-badge");
  badge.textContent = a.status;
  badge.className = `status-badge status-${a.status}`;

  // Banner Fecha
  const dateObj = new Date(a.scheduled_at);
  const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  const dateStr = dateObj.toLocaleDateString("es-CO", options);
  document.getElementById("detail-date-banner").textContent = `${dateStr.charAt(0).toUpperCase() + dateStr.slice(1)} — ${formatTime(a.scheduled_at)}`;

  // Columna Izquierda
  document.getElementById("detail-pet").textContent = a.pet_name;
  document.getElementById("detail-owner").textContent = a.owner_name;
  document.getElementById("detail-vet").textContent = `${a.veterinarian_name} (${a.specialty_name})`;
  document.getElementById("detail-reason").textContent = a.reason;
  document.getElementById("detail-notes").textContent = a.notes || "Sin notas adicionales.";

  // Columna Derecha (Servicios)
  const tbody = document.getElementById("detail-services-body");
  tbody.innerHTML = "";
  let total = 0;
  
  if (!a.services || a.services.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" class="empty-state" style="padding:1rem;">Sin servicios asociados.</td></tr>`;
  } else {
    a.services.forEach(s => {
      const sub = Number(s.unit_price) * s.quantity;
      total += sub;
      const tr = addElement(tbody, "tr");
      addElement(tr, "td", s.name);
      addElement(tr, "td", s.quantity);
      addElement(tr, "td", formatCurrency(sub));
    });
  }
  document.getElementById("detail-total").textContent = `Total Estimado: ${formatCurrency(total)}`;

  // Configurar botones del modal
  document.getElementById("detail-edit-btn").onclick = () => {
    document.getElementById("detail-modal").classList.add("hidden");
    startEdit(a.id);
  };

  document.getElementById("detail-modal").classList.remove("hidden");
}

document.getElementById("detail-close").addEventListener("click", () => document.getElementById("detail-modal").classList.add("hidden"));
document.getElementById("detail-close-btn").addEventListener("click", () => document.getElementById("detail-modal").classList.add("hidden"));

function openFormModal() {
  document.getElementById("form-modal").classList.remove("hidden");
  document.getElementById("form-panel").scrollTop = 0;
}

function closeFormModal() {
  document.getElementById("form-modal").classList.add("hidden");
  resetForm();
}

document.getElementById("form-close").addEventListener("click", closeFormModal);

function startEdit(id) {
  const a = allAppointments.find(x => x.id === id);
  if (!a) return;

  resetForm();
  document.getElementById("form-title").textContent = `Editar Cita #${a.id}`;
  document.getElementById("appointment-id").value = a.id;
  document.getElementById("pet-select").value = a.pet_id;
  document.getElementById("vet-select").value = a.veterinarian_id;
  document.getElementById("reason-input").value = a.reason;
  
  const statusSelect = document.getElementById("status-select");
  statusSelect.disabled = false;
  statusSelect.value = a.status;
  
  document.getElementById("notes-input").value = a.notes || "";
  selectAppointmentServices(a.services || []);
  
  if (a.scheduled_at) {
    document.getElementById("scheduled-at").value = a.scheduled_at.slice(0, 16);
  }
  openFormModal();
}

function resetForm() {
  pendingCreation = null;
  document.getElementById("form-title").textContent = "Nueva Cita";
  document.getElementById("appointment-form").reset();
  document.getElementById("appointment-id").value = "";
  const statusSelect = document.getElementById("status-select");
  statusSelect.disabled = true;
  statusSelect.value = "Programada";
  
  const now = new Date();
  now.setSeconds(0, 0);
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById("scheduled-at").min = now.toISOString().slice(0, 16);
  
  clearAppointmentServices();
}

document.getElementById("btn-reset-form").addEventListener("click", resetForm);
document.getElementById("btn-nueva-cita").addEventListener("click", () => { resetForm(); openFormModal(); });

function askDelete(id, petName) {
  pendingDeleteId = id;
  document.getElementById("delete-text").textContent = `¿Eliminar la cita #${id} de ${petName}?`;
  document.getElementById("delete-modal").classList.remove("hidden");
}

document.getElementById("delete-cancel").addEventListener("click", () => {
  pendingDeleteId = null;
  document.getElementById("delete-modal").classList.add("hidden");
});

document.getElementById("delete-confirm").addEventListener("click", async () => {
  if (!pendingDeleteId) return;
  try {
    const res = await fetch(`${API_BASE_URL}/appointments/${pendingDeleteId}`, { method: "DELETE" });
    if (!res.ok) throw new Error("No se pudo eliminar.");
    showAlert("Cita eliminada.");
    loadAppointments();
    if (reportData) loadReports(); // Recargar reportes si están abiertos
  } catch (err) {
    showAlert(err.message, "error");
  } finally {
    pendingDeleteId = null;
    document.getElementById("delete-modal").classList.add("hidden");
  }
});

/* Lógica de servicios en el formulario */
function renderServiceOptions(services) {
  const list = document.getElementById("services-list");
  list.innerHTML = "";
  services.forEach(s => {
    const row = document.createElement("div");
    row.className = "service-option";
    const label = document.createElement("label");
    label.className = "service-choice";
    
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "service-checkbox";
    checkbox.value = s.id;
    checkbox.dataset.price = s.price;
    
    const desc = document.createElement("span");
    desc.innerHTML = `${s.name} <span class="service-price">${formatCurrency(s.price)}</span>`;
    
    label.appendChild(checkbox);
    label.appendChild(desc);
    
    const qty = document.createElement("input");
    qty.type = "number";
    qty.className = "service-quantity";
    qty.min = "1";
    qty.value = "1";
    qty.disabled = true;
    
    checkbox.addEventListener("change", () => { qty.disabled = !checkbox.checked; updateServiceTotal(); });
    qty.addEventListener("input", updateServiceTotal);
    
    row.appendChild(label);
    row.appendChild(qty);
    list.appendChild(row);
  });
  updateServiceTotal();
}

function selectAppointmentServices(services) {
  document.querySelectorAll(".service-checkbox").forEach(cb => cb.checked = false);
  document.querySelectorAll(".service-quantity").forEach(q => { q.value = 1; q.disabled = true; });

  services.forEach(s => {
    const cb = document.querySelector(`.service-checkbox[value="${s.service_id}"]`);
    if (cb) {
      cb.checked = true;
      const qty = cb.closest(".service-option").querySelector(".service-quantity");
      qty.disabled = false;
      qty.value = s.quantity;
    }
  });
  updateServiceTotal();
}

function clearAppointmentServices() {
  renderServiceOptions(availableServices);
}

function updateServiceTotal() {
  let total = 0;
  document.querySelectorAll(".service-checkbox:checked").forEach(cb => {
    const qty = Number(cb.closest(".service-option").querySelector(".service-quantity").value);
    total += Number(cb.dataset.price) * qty;
  });
  document.getElementById("services-total").textContent = formatCurrency(total);
}

function getSelectedServices() {
  return Array.from(document.querySelectorAll(".service-checkbox:checked")).map(cb => ({
    service_id: Number(cb.value),
    quantity: Number(cb.closest(".service-option").querySelector(".service-quantity").value)
  }));
}

/* Guardar Cita */
document.getElementById("appointment-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isSavingAppointment) return;

  const id = document.getElementById("appointment-id").value;
  const payload = {
    pet_id: Number(document.getElementById("pet-select").value),
    veterinarian_id: Number(document.getElementById("vet-select").value),
    scheduled_at: document.getElementById("scheduled-at").value,
    reason: document.getElementById("reason-input").value.trim(),
    status: id ? document.getElementById("status-select").value : "Programada",
    notes: document.getElementById("notes-input").value.trim() || null,
    services: getSelectedServices()
  };

  if (!payload.pet_id || !payload.veterinarian_id || !payload.scheduled_at || !payload.reason) {
    return showAlert("Completa todos los campos obligatorios.", "error");
  }

  const btn = e.target.querySelector('button[type="submit"]');
  isSavingAppointment = true;
  btn.disabled = true;
  btn.textContent = "Guardando...";

  try {
    const url = id ? `${API_BASE_URL}/appointments/${id}` : `${API_BASE_URL}/appointments`;
    const method = id ? "PATCH" : "POST";
    const body = JSON.stringify(payload);
    const headers = { "Content-Type": "application/json" };
    if (!id) headers["Idempotency-Key"] = getIdempotencyKey(body);
    const res = await fetch(url, { method, headers, body });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(getErrorMessage(errData, "Error al guardar la cita."));
    }

    showAlert(id ? "Cita actualizada." : "Cita creada exitosamente.");
    closeFormModal();
    loadAppointments();
    if (reportData) loadReports(); // Recargar reportes si están activos
  } catch (err) {
    // fetch lanza TypeError cuando no hay conexión (no llegó ninguna respuesta).
    const message = err.name === "TypeError"
      ? "No hubo conexión con el servidor. Vuelve a presionar Guardar sin cambiar los datos: la cita no se duplicará."
      : err.message;
    showAlert(message, "error");
  } finally {
    isSavingAppointment = false;
    btn.disabled = false;
    btn.textContent = "Guardar Cita";
  }
});

/* ---------- Vistas Principales (Navegación) ---------- */
document.querySelectorAll(".nav-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
    tab.classList.add("active");
    const view = tab.dataset.view;
    document.getElementById("view-citas").classList.toggle("hidden", view !== "citas");
    document.getElementById("view-reportes").classList.toggle("hidden", view !== "reportes");
    if (view === "reportes") loadReports();
  });
});

/* ---------- Reportes ---------- */
const REPORT_DEFINITIONS = {
  agenda: {
    title: "Agenda detallada",
    describe: (data) => `${data.agenda.length} citas más recientes.`,
    columns: [
      { label: "Fecha y hora", render: (td, row) => { td.innerHTML = `<strong>${formatDateTime(row.scheduled_at)}</strong>`; } },
      { label: "Mascota", text: r => r.pet_name },
      { label: "Dueño", text: r => r.owner_name },
      { label: "Veterinario", text: r => r.veterinarian_name },
      { label: "Especialidad", text: r => r.specialty_name },
      { label: "Estado", render: (td, row) => { td.innerHTML = `<span class="status-badge status-${row.status}">${row.status}</span>`; } }
    ]
  },
  pets_without_appointments: {
    title: "Mascotas sin citas",
    describe: () => "Pacientes registrados que no tienen citas programadas.",
    columns: [
      { label: "Mascota", text: r => r.pet_name },
      { label: "Dueño", text: r => r.owner_name },
      { label: "Teléfono", text: r => r.phone || "—" },
      { label: "Acción", render: (td, row) => {
          const btn = addElement(td, "button", "+ Agendar", "btn btn-primary btn-sm");
          btn.style.padding = "0.2rem 0.5rem";
          btn.style.fontSize = "0.8rem";
          btn.addEventListener("click", () => {
            resetForm();
            openFormModal();
            const petSelect = document.getElementById("pet-select");
            const option = Array.from(petSelect.options).find(o => o.textContent.includes(row.pet_name) && o.textContent.includes(row.owner_name));
            if (option) petSelect.value = option.value;
            document.getElementById("vet-select").focus();
          });
        } 
      }
    ]
  },
  by_veterinarian: {
    title: "Rendimiento por veterinario",
    describe: () => "Citas de cada profesional (todos los estados).",
    columns: [
      { label: "Veterinario", text: r => r.veterinarian_name },
      { label: "Especialidad", text: r => r.specialty_name },
      { label: "Citas", text: r => r.total }
    ]
  },
    high_demand: {
    title: "Alta demanda",
    describe: () => "Profesionales que superan el umbral de citas.",
    columns: [
      { label: "Veterinario", text: r => r.veterinarian_name },
      { label: "Especialidad", text: r => r.specialty_name },
      { label: "Citas", text: r => r.total }
    ]
  }
};

function getMinimumAppointments() {
  return Math.max(0, parseInt(document.getElementById("min-appointments").value, 10) || 0);
}

function getVeterinarianGrandTotal() {
  return reportData ? reportData.by_veterinarian.reduce((acc, row) => acc + row.total, 0) : 0;
}

// Filtros dinámicos según el reporte activo
function getFilteredReportRows() {
  if (!reportData) return [];
  
  if (currentReport === "agenda") {
    return reportData.agenda.filter(row => {
      if (reportFilters.veterinarian && row.veterinarian_name !== reportFilters.veterinarian) return false;
      if (reportFilters.pet && row.pet_name !== reportFilters.pet) return false;
      const dateKey = getDateKey(row.scheduled_at);
      if (reportFilters.dateFrom && dateKey < reportFilters.dateFrom) return false;
      if (reportFilters.dateTo && dateKey > reportFilters.dateTo) return false;
      return true;
    });
  }
  
  if (currentReport === "pets_without_appointments") {
    const query = normalizeText(reportFilters.searchPets);
    return reportData.pets_without_appointments.filter(row => 
      matchesText(query, [row.pet_name, row.owner_name])
    );
  }
  
  if (currentReport === "by_veterinarian") {
    const query = normalizeText(reportFilters.searchVet);
    return reportData.by_veterinarian.filter(row => {
      if (reportFilters.specialty && row.specialty_name !== reportFilters.specialty) return false;
      return matchesText(query, [row.veterinarian_name]);
    });
  }
  
  if (currentReport === "high_demand") {
    const threshold = getMinimumAppointments();
    return reportData.high_demand.filter(row => row.total > threshold);
  }
  
  return [];
}

// Control de visibilidad de los filtros al cambiar de pestaña
function updateReportControls() {
  document.querySelectorAll(".report-filter-group").forEach(group => {
    if (!group.dataset.reports) return;
    const visible = group.dataset.reports.split(" ").includes(currentReport);
    group.classList.toggle("hidden", !visible);
  });
  
  document.querySelectorAll(".segment").forEach(seg => {
    seg.classList.toggle("active", seg.dataset.report === currentReport);
  });
}

// --- Generación de Gráficos SVG (Puro) ---

function createSvgElement(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
  return el;
}

function createDonutChart(slices, centerValue, centerCaption) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const total = slices.reduce((acc, s) => acc + s.value, 0);
  const gap = slices.filter(s => s.value > 0).length > 1 ? 2 : 0;

  const svg = createSvgElement("svg", { viewBox: "0 0 200 200", class: "donut-svg" });
  svg.appendChild(createSvgElement("circle", { cx: 100, cy: 100, r: radius, fill: "none", stroke: "#eef2f6", "stroke-width": 28 }));

  let accLen = 0;
  slices.forEach(s => {
    if (s.value <= 0 || total === 0) return;
    const len = (s.value / total) * circumference;
    const drawLen = Math.max(len - gap, 0);
    svg.appendChild(createSvgElement("circle", {
      cx: 100, cy: 100, r: radius, fill: "none", stroke: s.color, "stroke-width": 28,
      "stroke-dasharray": `${drawLen} ${circumference - drawLen}`,
      "stroke-dashoffset": -accLen, transform: "rotate(-90 100 100)"
    }));
    accLen += len;
  });

  const textVal = createSvgElement("text", { x: 100, y: 102, "text-anchor": "middle", class: "donut-value" });
  textVal.textContent = centerValue;
  svg.appendChild(textVal);

  const textCap = createSvgElement("text", { x: 100, y: 124, "text-anchor": "middle", class: "donut-caption" });
  textCap.textContent = centerCaption;
  svg.appendChild(textCap);
  
  return svg;
}

function createLegend(slices) {
  const total = slices.reduce((acc, s) => acc + s.value, 0);
  const ul = document.createElement("ul");
  ul.className = "legend";
  slices.forEach(s => {
    const li = addElement(ul, "li", undefined, "legend-item");
    addElement(li, "span", undefined, "legend-dot").style.background = s.color;
    addElement(li, "span", s.label);
    addElement(li, "span", s.value, "legend-count");
    addElement(li, "span", formatPercentage(s.value, total), "legend-percent");
  });
  return ul;
}

function createBarList(items, maxVal, threshold) {
  const div = document.createElement("div");
  div.className = "bar-list";
  items.forEach(item => {
    const row = addElement(div, "div", undefined, "bar-row");
    addElement(row, "span", item.label, "bar-label").title = item.label;
    
    const track = addElement(row, "div", undefined, "bar-track");
    const fill = addElement(track, "div", undefined, "bar-fill");
    fill.style.width = (maxVal > 0 ? (item.value / maxVal) * 100 : 0) + "%";
    if (item.color) fill.style.background = item.color;
    
    if (threshold !== undefined && maxVal > 0) {
      addElement(track, "div", undefined, "threshold-line").style.left = (threshold / maxVal) * 100 + "%";
    }
    
    addElement(row, "span", item.value, "bar-value");
  });
  return div;
}

// --- Renderizado de la vista de reportes ---

function renderReportChart() {
  const chart = document.getElementById("report-chart");
  const insight = document.getElementById("report-insight");
  const titleEl = document.getElementById("report-chart-title");
  const subtitleEl = document.getElementById("report-chart-subtitle");
  
  chart.innerHTML = "";
  insight.textContent = "";

  if (!reportData) return;
  const rows = getFilteredReportRows();

  if (currentReport === "agenda") {
    titleEl.textContent = "Distribución por estado";
    subtitleEl.textContent = "Citas de la agenda según su estado actual.";
    const slices = STATUS_NAMES.map(name => ({
      label: name + "s",
      value: rows.filter(r => r.status === name).length,
      color: STATUS_COLORS[name]
    }));
    const total = rows.length;
    
    if (total > 0) {
      const layout = document.createElement("div");
      layout.className = "donut-layout";
      layout.appendChild(createDonutChart(slices, total, "citas"));
      layout.appendChild(createLegend(slices));
      chart.appendChild(layout);
      insight.textContent = `🗓 ${pluralize(slices[0].value, "cita programada pendiente", "citas programadas pendientes")} de atender.`;
    } else {
      addElement(chart, "p", "No hay citas para graficar.", "empty-state");
    }
  } 
  
  else if (currentReport === "pets_without_appointments") {
    titleEl.textContent = "Resumen de Mascotas sin Cita";
    subtitleEl.textContent = "Pacientes Activos vs. Sin Citas";
    const totalWithout = reportData.pets_without_appointments.length;
    const totalPets = Math.max(allPets.length, totalWithout);
    
    if (totalPets > 0) {
      const slices = [
        { label: "Con citas", value: totalPets - totalWithout, color: "#178578" },
        { label: "Sin citas", value: totalWithout, color: "#dc2626" }
      ];
      const layout = document.createElement("div");
      layout.className = "donut-layout";
      layout.appendChild(createDonutChart(slices, totalWithout, "sin citas"));
      layout.appendChild(createLegend(slices));
      chart.appendChild(layout);
      insight.textContent = totalWithout > 0 
        ? `⚠ ${pluralize(totalWithout, "mascota pendiente", "mascotas pendientes")} por su primera consulta.`
        : "✔ Todas las mascotas registradas ya tienen citas.";
    } else {
      addElement(chart, "p", "No hay datos suficientes.", "empty-state");
    }
  } 
  
  else if (currentReport === "by_veterinarian") {
    titleEl.textContent = "Citas por Especialidad";
    subtitleEl.textContent = "Distribución del volumen de consultas.";
    const totalsBySpecialty = {};
    rows.forEach(r => {
      totalsBySpecialty[r.specialty_name] = (totalsBySpecialty[r.specialty_name] || 0) + r.total;
    });
    
    const slices = Object.keys(totalsBySpecialty)
      .map(k => ({ label: k, value: totalsBySpecialty[k] }))
      .sort((a, b) => b.value - a.value);
      
    slices.forEach((s, i) => s.color = CHART_COLORS[i % CHART_COLORS.length]);
    
    const grandTotal = slices.reduce((acc, s) => acc + s.value, 0);
    if (grandTotal > 0) {
      const layout = document.createElement("div");
      layout.className = "donut-layout";
      layout.appendChild(createDonutChart(slices, grandTotal, "citas"));
      layout.appendChild(createLegend(slices));
      chart.appendChild(layout);
      
      if (slices.length > 0) {
        insight.textContent = `★ Especialidad más utilizada: ${slices[0].label} (${pluralize(slices[0].value, "cita", "citas")}).`;
      }
    } else {
      addElement(chart, "p", "No hay citas para graficar.", "empty-state");
    }
  } 
  
  else if (currentReport === "high_demand") {
    titleEl.textContent = "Veterinarios con alta demanda";
    subtitleEl.textContent = "Citas frente al umbral definido.";
    const threshold = getMinimumAppointments();
    
    if (rows.length > 0) {
      const note = addElement(chart, "div", undefined, "threshold-note");
      addElement(note, "span", undefined, "threshold-sample");
      addElement(note, "span", `Umbral: más de ${threshold} citas`);
      
      const highest = Math.max(...rows.map(r => r.total));
      const items = rows.map(r => ({ label: r.veterinarian_name, value: r.total }));
      
      chart.appendChild(createBarList(items, Math.max(highest, threshold), threshold));
      insight.textContent = `🔥 ${pluralize(rows.length, "veterinario supera", "veterinarios superan")} el umbral.`;
    } else {
      addElement(chart, "p", `Ningún veterinario supera las ${threshold} citas.`, "empty-state");
    }
  }
}

function renderReportTable() {
  const def = REPORT_DEFINITIONS[currentReport];
  const table = document.getElementById("report-table");
  const paginationContainer = document.getElementById("report-pagination");
  
  table.innerHTML = "";
  paginationContainer.innerHTML = "";
  document.getElementById("report-table-title").textContent = def.title;
  document.getElementById("report-description").textContent = def.describe(reportData);
  
  if (!reportData) return;
  const rows = getFilteredReportRows();

  const thead = addElement(table, "thead");
  const trHead = addElement(thead, "tr");
  def.columns.forEach(c => addElement(trHead, "th", c.label));

  const tbody = addElement(table, "tbody");
  if (rows.length === 0) {
    const tr = addElement(tbody, "tr");
    const td = addElement(tr, "td", "No hay datos para mostrar.", "empty-state");
    td.colSpan = def.columns.length;
    return;
  }

  // Paginación en la parte superior (Regla estricta)
  const totalPages = Math.ceil(rows.length / REPORT_ROWS_PER_PAGE);
  if (reportPage > totalPages) reportPage = totalPages;
  if (reportPage < 1) reportPage = 1;
  
  renderPagination(paginationContainer, reportPage, rows.length, REPORT_ROWS_PER_PAGE, p => {
    reportPage = p;
    renderReportTable();
  });

  const start = (reportPage - 1) * REPORT_ROWS_PER_PAGE;
  rows.slice(start, start + REPORT_ROWS_PER_PAGE).forEach(r => {
    const tr = addElement(tbody, "tr");
    def.columns.forEach(col => {
      const td = addElement(tr, "td");
      if (col.render) col.render(td, r);
      else td.textContent = col.text(r);
    });
  });
}

function renderReports() {
  updateReportControls();
  renderReportChart();
  renderReportTable();
}

async function loadReports() {
  try {
    const res = await fetch(`${API_BASE_URL}/reports?min_appointments=${getMinimumAppointments()}`);
    if (!res.ok) throw new Error("Error al cargar reportes.");
    reportData = await res.json();
    renderReports();
  } catch (err) {
    showAlert(err.message, "error");
  }
}

/* --- Eventos de Filtros y Pestañas de Reportes --- */

document.querySelectorAll(".segment").forEach(seg => {
  seg.addEventListener("click", () => {
    currentReport = seg.dataset.report;
    reportPage = 1;
    
    // Limpiar filtros al cambiar de pestaña
    reportFilters = { dateFrom: "", dateTo: "", veterinarian: "", pet: "", searchPets: "", specialty: "", searchVet: "" };
    document.getElementById("report-date-from").value = "";
    document.getElementById("report-date-to").value = "";
    document.getElementById("report-vet-filter").value = "";
    document.getElementById("report-pet-filter").value = "";
    document.getElementById("report-search-pets").value = "";
    document.getElementById("report-specialty-filter").value = "";
    document.getElementById("report-search-vet").value = "";
    
    renderReports();
  });
});

// Conectar inputs de filtros de reportes
const connectFilter = (id, filterKey, eventType) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener(eventType, (e) => {
    reportFilters[filterKey] = e.target.value;
    reportPage = 1;
    renderReports();
  });
};

connectFilter("report-date-from", "dateFrom", "change");
connectFilter("report-date-to", "dateTo", "change");
connectFilter("report-vet-filter", "veterinarian", "change");
connectFilter("report-pet-filter", "pet", "change");
connectFilter("report-search-pets", "searchPets", "input");
connectFilter("report-specialty-filter", "specialty", "change");
connectFilter("report-search-vet", "searchVet", "input");

document.getElementById("min-appointments").addEventListener("change", () => {
  reportPage = 1;
  loadReports(); // Recarga desde el backend si cambia el umbral
});

/* --- Exportar a CSV --- */

function escapeCsvValue(value) {
  let text = String(value === null || value === undefined ? "" : value);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

document.getElementById("btn-export").addEventListener("click", () => {
  if (!reportData) return;
  const def = REPORT_DEFINITIONS[currentReport];
  const rows = getFilteredReportRows();
  
  if (rows.length === 0) {
    showAlert("No hay datos para exportar.", "error");
    return;
  }

  const lines = [def.columns.map(c => escapeCsvValue(c.label)).join(";")];
  rows.forEach(r => {
    lines.push(def.columns.map(c => {
      const text = c.text ? c.text(r) : ""; // Solo exporta texto plano
      return escapeCsvValue(text);
    }).join(";"));
  });

  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `reporte-${currentReport}-${new Date().toLocaleDateString("en-CA")}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  showAlert("Reporte exportado correctamente.");
});

/* ---------- Inicio ---------- */
// La fecha mínima del formulario la pone resetForm() al abrir "Nueva Cita".
loadAppointments();