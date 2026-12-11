// Configuración de API
const IS_USING_SEPARATE_LOCAL_API =
  location.protocol === "file:" ||
  ((location.hostname === "localhost" || location.hostname === "127.0.0.1") && location.port !== "8000");
const API_BASE_URL = IS_USING_SEPARATE_LOCAL_API ? "http://localhost:8000/api" : "/api";

// Configuraciones
const APPOINTMENTS_PER_PAGE = 10;
const REPORT_ROWS_PER_PAGE = 5;  
const STATUS_NAMES = ["Programada", "Completada", "Cancelada"];
const CHART_COLORS = ["#178578", "#3b82f6", "#f59e0b", "#8b5cf6", "#ec4899", "#64748b", "#0ea5e9", "#84cc16"];
const WEEKDAY_NAMES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Estados globales
let allAppointments = [];
let activePets = [];
let availableServices = [];
let currentStatusFilter = "";
let appointmentsPage = 1;
let pendingDeletionAppointmentId = null;
let isSavingAppointment = false;

// Estados de filtros avanzados (Vista Citas)
let advancedFilters = { dateFrom: "", dateTo: "", veterinarian: "", specialty: "", pet: "" };

// Estado de reportes
let reportData = null;
let currentReport = "service_revenue";
let reportPage = 1;
let reportFilters = { service: "", searchPets: "", specialty: "", searchVeterinarian: "" };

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

function matchesText(searchQuery, candidateValues) {
  return searchQuery === "" || normalizeText(candidateValues.join(" ")).includes(searchQuery);
}

function pluralize(amount, singular, plural) {
  return amount + " " + (amount === 1 ? singular : plural);
}

function formatPercentage(partValue, totalValue) {
  return (totalValue > 0 ? Math.round((partValue / totalValue) * 100) : 0) + "%";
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

function formatDate(isoString) {
  if (!isoString) return "—";
  return new Date(isoString).toLocaleDateString("es-CO", {
    day: "2-digit", month: "2-digit", year: "numeric"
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
  return detail.map(validationError => {
    const field = validationError.loc[validationError.loc.length - 1];
    const label = FIELD_LABELS[field] || field;
    const validationContext = validationError.ctx || {};
    if (validationError.type === "value_error") return validationError.msg.replace("Value error, ", "") + ".";
    if (validationError.type === "missing" || validationError.type === "string_too_short") return `${label}: es obligatorio.`;
    if (validationError.type === "string_too_long") return `${label}: máximo ${validationContext.max_length} caracteres.`;
    if (validationError.type === "greater_than") return `${label}: debe ser mayor que ${validationContext.gt}.`;
    return `${label}: el valor no es válido.`;
  }).join(" ");
}

// Idempotencia: cada cita nueva lleva una llave (Idempotency-Key). Si el mismo
// envío se repite (doble clic, conexión lenta, reintento), se manda la MISMA
// llave y la API crea la cita una sola vez. Si cambian los datos, llave nueva.
let pendingAppointmentCreation = null;

function createIdempotencyKey() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  // Respaldo para navegadores sin randomUUID (páginas sin https).
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, digit =>
    (digit ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (digit / 4)))).toString(16)
  );
}

function getIdempotencyKey(requestBody) {
  if (!pendingAppointmentCreation || pendingAppointmentCreation.body !== requestBody) {
    pendingAppointmentCreation = { key: createIdempotencyKey(), body: requestBody };
  }
  return pendingAppointmentCreation.key;
}

/* ---------- Citas: Carga y Filtros ---------- */
// Carga las citas, refresca el resumen y la tabla, y después prepara los catálogos.
async function loadAppointments() {
  try {
    const response = await fetch(API_BASE_URL + "/appointments");
    if (!response.ok) throw new Error("Error al cargar citas.");
    
    allAppointments = await response.json();
    renderSummaryCards(); // Renderiza las 3 tarjetas superiores
    renderTable();        // Renderiza la tabla y actualiza las píldoras
    await populateDropdownsFromData();
  } catch (error) {
    appointmentsTableBody.innerHTML = `<tr><td colspan="7" class="empty-state">⚠️ ${error.message}</td></tr>`;
    showAlert("No se pudo conectar con la API.", "error");
  }
}

// Muestra el total global de citas por estado, sin aplicar filtros de la tabla.
function renderSummaryCards() {
  document.getElementById("summary-programada").textContent = allAppointments.filter(appointment => appointment.status === "Programada").length;
  document.getElementById("summary-completada").textContent = allAppointments.filter(appointment => appointment.status === "Completada").length;
  document.getElementById("summary-cancelada").textContent = allAppointments.filter(appointment => appointment.status === "Cancelada").length;
}

async function populateDropdownsFromData() {
  // Usa los catálogos de la API para llenar los selectores de citas y reportes.
  try {
    const [petsResponse, veterinariansResponse, servicesResponse] = await Promise.all([
      fetch(API_BASE_URL + "/pets"), fetch(API_BASE_URL + "/veterinarians"), fetch(API_BASE_URL + "/services")
    ]);
    
    const pets = await petsResponse.json();
    const veterinarians = await veterinariansResponse.json();
    activePets = pets;
    availableServices = await servicesResponse.json();
    populateRevenueServiceFilter();

    // Formulario Modal
    const petSelect = document.getElementById("pet-select");
    petSelect.innerHTML = '<option value="">Selecciona una mascota...</option>';
    pets.forEach(pet => addOption(petSelect, pet.id, `${pet.name} (${pet.owner_name})`));

    const veterinarianSelect = document.getElementById("vet-select");
    veterinarianSelect.innerHTML = '<option value="">Selecciona un veterinario...</option>';
    veterinarians.forEach(veterinarian => addOption(veterinarianSelect, veterinarian.id, `${veterinarian.name} · ${veterinarian.specialty_name}`));

    // Filtros Avanzados Citas
    const veterinarianFilter = document.getElementById("vet-filter");
    veterinarianFilter.innerHTML = '<option value="">Todos</option>';
    veterinarians.forEach(veterinarian => addOption(veterinarianFilter, veterinarian.name, veterinarian.name));
    veterinarianFilter.value = advancedFilters.veterinarian;

    const specialtyFilter = document.getElementById("filter-specialty");
    const specialties = [...new Set(veterinarians.map(veterinarian => veterinarian.specialty_name))].sort();
    specialtyFilter.innerHTML = '<option value="">Todas</option>';
    specialties.forEach(specialty => addOption(specialtyFilter, specialty, specialty));
    specialtyFilter.value = advancedFilters.specialty;

    const petFilter = document.getElementById("filter-pet");
    petFilter.innerHTML = '<option value="">Todas</option>';
    pets.forEach(pet => addOption(petFilter, pet.name, `${pet.name} (${pet.owner_name})`));
    petFilter.value = advancedFilters.pet;

    // Filtros de Reportes
    const reportSpecialty = document.getElementById("report-specialty-filter");
    if (reportSpecialty) {
      reportSpecialty.innerHTML = '<option value="">Especialidad: Todas</option>';
      specialties.forEach(specialty => addOption(reportSpecialty, specialty, specialty));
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
  let activeFilterCount = 0;
  if (advancedFilters.dateFrom) activeFilterCount++;
  if (advancedFilters.dateTo) activeFilterCount++;
  if (advancedFilters.veterinarian) activeFilterCount++;
  if (advancedFilters.specialty) activeFilterCount++;
  if (advancedFilters.pet) activeFilterCount++;
  
  const filterCountBadge = document.getElementById("filter-count");
  filterCountBadge.textContent = activeFilterCount;
  filterCountBadge.classList.toggle("hidden", activeFilterCount === 0);
}

function readAdvancedFilters() {
  // Guarda los filtros elegidos, vuelve a la primera página y actualiza la lista.
  advancedFilters.dateFrom = document.getElementById("filter-date-from").value;
  advancedFilters.dateTo = document.getElementById("filter-date-to").value;
  advancedFilters.veterinarian = document.getElementById("vet-filter").value;
  advancedFilters.specialty = document.getElementById("filter-specialty").value;
  advancedFilters.pet = document.getElementById("filter-pet").value;
  updateFilterCount();
  appointmentsPage = 1;
  renderTable();
}

["filter-date-from", "filter-date-to", "vet-filter", "filter-specialty", "filter-pet"].forEach(elementId => {
  document.getElementById(elementId).addEventListener("change", readAdvancedFilters);
});

document.getElementById("btn-clear-filters").addEventListener("click", () => {
  document.getElementById("filter-date-from").value = "";
  document.getElementById("filter-date-to").value = "";
  document.getElementById("vet-filter").value = "";
  document.getElementById("filter-specialty").value = "";
  document.getElementById("filter-pet").value = "";
  readAdvancedFilters();
});

document.querySelectorAll(".pill").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".pill").forEach(pill => pill.classList.remove("active"));
    button.classList.add("active");
    currentStatusFilter = button.dataset.status;
    appointmentsPage = 1;
    renderTable();
  });
});

searchInput.addEventListener("input", () => {
  appointmentsPage = 1;
  renderTable();
});

/* Renderizado de la Tabla */
function filterAppointments() {
  // Combina estado, filtros avanzados y búsqueda para decidir qué citas mostrar.
  const searchQuery = normalizeText(searchInput.value.trim());
  
  return allAppointments.filter(appointment => {
    if (currentStatusFilter && appointment.status !== currentStatusFilter) return false;
    
    if (advancedFilters.veterinarian && appointment.veterinarian_name !== advancedFilters.veterinarian) return false;
    if (advancedFilters.specialty && appointment.specialty_name !== advancedFilters.specialty) return false;
    if (advancedFilters.pet && appointment.pet_name !== advancedFilters.pet) return false;
    
    const appointmentDate = getDateKey(appointment.scheduled_at);
    if (advancedFilters.dateFrom && appointmentDate < advancedFilters.dateFrom) return false;
    if (advancedFilters.dateTo && appointmentDate > advancedFilters.dateTo) return false;
    
    return matchesText(searchQuery, [appointment.pet_name, appointment.owner_name, appointment.veterinarian_name, appointment.reason]);
  });
}

function renderTable() {
  // Ordena las citas coincidentes por fecha y dibuja solo la página actual.
  const matchingAppointments = filterAppointments();

  matchingAppointments.sort((firstAppointment, secondAppointment) => {
    const dateDifference = new Date(secondAppointment.scheduled_at) - new Date(firstAppointment.scheduled_at);
    if (dateDifference !== 0) return currentStatusFilter ? -dateDifference : dateDifference;
    return secondAppointment.id - firstAppointment.id;
  });

  const paginationContainer = document.getElementById("appointments-pagination");
  appointmentsTableBody.innerHTML = "";

  if (matchingAppointments.length === 0) {
    appointmentsTableBody.innerHTML = `<tr><td colspan="7" class="empty-state">No se encontraron citas.</td></tr>`;
    paginationContainer.innerHTML = "";
    return;
  }

  const totalPages = Math.ceil(matchingAppointments.length / APPOINTMENTS_PER_PAGE);
  if (appointmentsPage > totalPages) appointmentsPage = totalPages;
  if (appointmentsPage < 1) appointmentsPage = 1;

  const firstIndex = (appointmentsPage - 1) * APPOINTMENTS_PER_PAGE;
  const appointmentsOnCurrentPage = matchingAppointments.slice(firstIndex, firstIndex + APPOINTMENTS_PER_PAGE);

  appointmentsOnCurrentPage.forEach(appointment => {
    appendAppointmentRow(appointment);
  });

  renderPagination(paginationContainer, appointmentsPage, matchingAppointments.length, APPOINTMENTS_PER_PAGE, pageNumber => {
    appointmentsPage = pageNumber;
    renderTable();
  });
}

function appendAppointmentRow(appointment) {
  const appointmentTableRow = addElement(appointmentsTableBody, "tr");
  
  addElement(appointmentTableRow, "td", formatDate(appointment.scheduled_at), "date-cell");
  addElement(appointmentTableRow, "td", formatTime(appointment.scheduled_at), "time-cell");

  const petCell = addElement(appointmentTableRow, "td");
  addElement(petCell, "strong", appointment.pet_name);
  addElement(petCell, "span", appointment.owner_name, "subtext");

  const veterinarianCell = addElement(appointmentTableRow, "td");
  addElement(veterinarianCell, "strong", appointment.veterinarian_name);
  addElement(veterinarianCell, "span", appointment.specialty_name, "subtext");

  addElement(appointmentTableRow, "td", appointment.reason, "reason-cell");

  const statusCell = addElement(appointmentTableRow, "td");
  const statusSelect = addElement(statusCell, "select", undefined, `status-select status-${appointment.status}`);
  STATUS_NAMES.forEach(statusName => {
    const statusOption = addOption(statusSelect, statusName, statusName);
    if (appointment.status === "Completada" && statusName === "Cancelada") {
      statusOption.disabled = true;
      statusOption.title = "No se puede cancelar una cita completada.";
    }
  });
  statusSelect.value = appointment.status;
  statusSelect.addEventListener("change", () => handleStatusChange(appointment.id, statusSelect.value, statusSelect));

  const actionsCell = addElement(appointmentTableRow, "td");
  const actions = addElement(actionsCell, "div", undefined, "actions-cell");

  const detailButton = addElement(actions, "button", "👁️", "action-btn action-primary");
  detailButton.title = "Ver detalle";
  detailButton.addEventListener("click", () => openDetail(appointment.id));

  const editButton = addElement(actions, "button", "✏️", "action-btn");
  editButton.title = "Editar cita";
  editButton.addEventListener("click", () => startEdit(appointment.id));

  if (appointment.status !== "Completada") {
    const deleteButton = addElement(actions, "button", "🗑️", "action-btn action-danger");
    deleteButton.title = "Eliminar cita";
    deleteButton.addEventListener("click", () => askDelete(appointment.id, appointment.pet_name));
  }
}


/* ---------- CRUD y Modales ---------- */
async function handleStatusChange(appointmentId, newStatus, statusSelect) {
  // Guarda el nuevo estado; si la API falla, restaura el valor anterior.
  try {
    const response = await fetch(`${API_BASE_URL}/appointments/${appointmentId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: newStatus })
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(getErrorMessage(errorData, "Error al actualizar estado."));
    }
    showAlert(`Cita #${appointmentId} actualizada a ${newStatus}.`);
    await loadAppointments();
  } catch (error) {
    const existingAppointment = allAppointments.find(appointment => appointment.id === appointmentId);
    if (existingAppointment) statusSelect.value = existingAppointment.status;
    showAlert(error.message, "error");
  }
}

function openDetail(appointmentId) {
  // Muestra los datos de la cita y calcula el total con los precios guardados.
  const appointment = allAppointments.find(candidate => candidate.id === appointmentId);
  if (!appointment) return;

  document.getElementById("detail-id").textContent = `#${appointment.id}`;
  const appointmentStatusBadge = document.getElementById("detail-status-badge");
  appointmentStatusBadge.textContent = appointment.status;
  appointmentStatusBadge.className = `status-badge status-${appointment.status}`;

  const appointmentDate = new Date(appointment.scheduled_at);
  const dateFormatOptions = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  const formattedDate = appointmentDate.toLocaleDateString("es-CO", dateFormatOptions);
  document.getElementById("detail-date-banner").textContent = `${formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1)} — ${formatTime(appointment.scheduled_at)}`;

  document.getElementById("detail-pet").textContent = appointment.pet_name;
  document.getElementById("detail-owner").textContent = appointment.owner_name;
  document.getElementById("detail-vet").textContent = `${appointment.veterinarian_name} (${appointment.specialty_name})`;
  document.getElementById("detail-reason").textContent = appointment.reason;
  document.getElementById("detail-notes").textContent = appointment.notes || "Sin notas adicionales.";

  const servicesTableBody = document.getElementById("detail-services-body");
  servicesTableBody.innerHTML = "";
  let totalServiceCost = 0;
  
  if (!appointment.services || appointment.services.length === 0) {
    servicesTableBody.innerHTML = `<tr><td colspan="3" class="empty-state" style="padding:1rem;">Sin servicios asociados.</td></tr>`;
  } else {
    appointment.services.forEach(service => {
      const lineTotal = Number(service.unit_price) * service.quantity;
      totalServiceCost += lineTotal;
      const serviceRow = addElement(servicesTableBody, "tr");
      addElement(serviceRow, "td", service.name);
      addElement(serviceRow, "td", service.quantity);
      addElement(serviceRow, "td", formatCurrency(lineTotal));
    });
  }
  document.getElementById("detail-total").textContent = `Total Estimado: ${formatCurrency(totalServiceCost)}`;

  document.getElementById("detail-modal").classList.remove("hidden");
}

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

function startEdit(appointmentId) {
  // Carga los datos existentes en el formulario para editar la cita seleccionada.
  const appointment = allAppointments.find(candidate => candidate.id === appointmentId);
  if (!appointment) return;

  resetForm();
  document.getElementById("form-title").textContent = `Editar Cita #${appointment.id}`;
  document.getElementById("appointment-id").value = appointment.id;
  document.getElementById("pet-select").value = appointment.pet_id;
  document.getElementById("vet-select").value = appointment.veterinarian_id;
  document.getElementById("reason-input").value = appointment.reason;
  
  document.getElementById("notes-input").value = appointment.notes || "";
  selectAppointmentServices(appointment.services || []);
  
  if (appointment.scheduled_at) {
    document.getElementById("scheduled-at").value = appointment.scheduled_at.slice(0, 16);
  }
  openFormModal();
}

function resetForm() {
  // Restablece campos, servicios y fecha mínima antes de abrir el formulario.
  pendingAppointmentCreation = null;
  document.getElementById("form-title").textContent = "Nueva Cita";
  document.getElementById("appointment-form").reset();
  document.getElementById("appointment-id").value = "";
  
  const now = new Date();
  now.setSeconds(0, 0);
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById("scheduled-at").min = now.toISOString().slice(0, 16);
  
  clearAppointmentServices();
}

document.getElementById("btn-nueva-cita").addEventListener("click", () => { resetForm(); openFormModal(); });

function askDelete(appointmentId, petName) {
  pendingDeletionAppointmentId = appointmentId;
  document.getElementById("delete-text").textContent = `¿Eliminar la cita #${appointmentId} de ${petName}?`;
  document.getElementById("delete-modal").classList.remove("hidden");
}

document.getElementById("delete-cancel").addEventListener("click", () => {
  pendingDeletionAppointmentId = null;
  document.getElementById("delete-modal").classList.add("hidden");
});

document.getElementById("delete-confirm").addEventListener("click", async () => {
  if (!pendingDeletionAppointmentId) return;
  try {
    const response = await fetch(`${API_BASE_URL}/appointments/${pendingDeletionAppointmentId}`, { method: "DELETE" });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(getErrorMessage(errorData, "No se pudo eliminar."));
    }
    showAlert("Cita eliminada.");
    loadAppointments();
    if (reportData) loadReports();
  } catch (error) {
    showAlert(error.message, "error");
  } finally {
    pendingDeletionAppointmentId = null;
    document.getElementById("delete-modal").classList.add("hidden");
  }
});

/* Lógica de servicios en el formulario */
function renderServiceOptions(services) {
  // Crea una casilla y un campo de cantidad para cada servicio disponible.
  const list = document.getElementById("services-list");
  list.innerHTML = "";
  services.forEach(service => {
    const serviceOption = document.createElement("div");
    serviceOption.className = "service-option";
    const serviceLabel = document.createElement("label");
    serviceLabel.className = "service-choice";
    
    const serviceCheckbox = document.createElement("input");
    serviceCheckbox.type = "checkbox";
    serviceCheckbox.className = "service-checkbox";
    serviceCheckbox.value = service.id;
    serviceCheckbox.dataset.price = service.price;
    
    const serviceDescription = document.createElement("span");
    serviceDescription.innerHTML = `${service.name} <span class="service-price">${formatCurrency(service.price)}</span>`;
    
    serviceLabel.appendChild(serviceCheckbox);
    serviceLabel.appendChild(serviceDescription);
    
    const quantityInput = document.createElement("input");
    quantityInput.type = "number";
    quantityInput.className = "service-quantity";
    quantityInput.min = "1";
    quantityInput.value = "1";
    quantityInput.disabled = true;
    
    serviceCheckbox.addEventListener("change", () => { quantityInput.disabled = !serviceCheckbox.checked; updateServiceTotal(); });
    quantityInput.addEventListener("input", updateServiceTotal);
    
    serviceOption.appendChild(serviceLabel);
    serviceOption.appendChild(quantityInput);
    list.appendChild(serviceOption);
  });
  updateServiceTotal();
}

function selectAppointmentServices(services) {
  // Marca los servicios de la cita y carga sus cantidades al editarla.
  document.querySelectorAll(".service-checkbox").forEach(serviceCheckbox => serviceCheckbox.checked = false);
  document.querySelectorAll(".service-quantity").forEach(quantityInput => { quantityInput.value = 1; quantityInput.disabled = true; });

  services.forEach(service => {
    const serviceCheckbox = document.querySelector(`.service-checkbox[value="${service.service_id}"]`);
    if (serviceCheckbox) {
      serviceCheckbox.checked = true;
      const quantityInput = serviceCheckbox.closest(".service-option").querySelector(".service-quantity");
      quantityInput.disabled = false;
      quantityInput.value = service.quantity;
    }
  });
  updateServiceTotal();
}

function clearAppointmentServices() {
  renderServiceOptions(availableServices);
}

function updateServiceTotal() {
  // Actualiza el total estimado usando precio actual por cantidad seleccionada.
  let totalServiceCost = 0;
  document.querySelectorAll(".service-checkbox:checked").forEach(serviceCheckbox => {
    const quantity = Number(serviceCheckbox.closest(".service-option").querySelector(".service-quantity").value);
    totalServiceCost += Number(serviceCheckbox.dataset.price) * quantity;
  });
  document.getElementById("services-total").textContent = formatCurrency(totalServiceCost);
}

function getSelectedServices() {
  return Array.from(document.querySelectorAll(".service-checkbox:checked")).map(serviceCheckbox => ({
    service_id: Number(serviceCheckbox.value),
    quantity: Number(serviceCheckbox.closest(".service-option").querySelector(".service-quantity").value)
  }));
}

/* Guardar Cita */
// Envía POST para crear o PATCH para editar; el POST usa llave para evitar duplicados.
document.getElementById("appointment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSavingAppointment) return;

  const appointmentId = document.getElementById("appointment-id").value;
  const appointmentPayload = {
    pet_id: Number(document.getElementById("pet-select").value),
    veterinarian_id: Number(document.getElementById("vet-select").value),
    scheduled_at: document.getElementById("scheduled-at").value,
    reason: document.getElementById("reason-input").value.trim(),
    notes: document.getElementById("notes-input").value.trim() || null,
    services: getSelectedServices()
  };
  if (!appointmentId) appointmentPayload.status = "Programada";

  if (!appointmentPayload.pet_id || !appointmentPayload.veterinarian_id || !appointmentPayload.scheduled_at || !appointmentPayload.reason) {
    return showAlert("Completa todos los campos obligatorios.", "error");
  }

  const submitButton = event.target.querySelector('button[type="submit"]');
  isSavingAppointment = true;
  submitButton.disabled = true;
  submitButton.textContent = "Guardando...";

  try {
    const endpointUrl = appointmentId ? `${API_BASE_URL}/appointments/${appointmentId}` : `${API_BASE_URL}/appointments`;
    const requestMethod = appointmentId ? "PATCH" : "POST";
    const requestBody = JSON.stringify(appointmentPayload);
    const requestHeaders = { "Content-Type": "application/json" };
    if (!appointmentId) requestHeaders["Idempotency-Key"] = getIdempotencyKey(requestBody);
    const response = await fetch(endpointUrl, { method: requestMethod, headers: requestHeaders, body: requestBody });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(getErrorMessage(errorData, "Error al guardar la cita."));
    }

    showAlert(appointmentId ? "Cita actualizada." : "Cita creada exitosamente.");
    closeFormModal();
    loadAppointments();
    if (reportData) loadReports();
  } catch (error) {
    // fetch lanza TypeError cuando no hay conexión (no llegó ninguna respuesta).
    const message = error.name === "TypeError"
      ? "No hubo conexión con el servidor. Vuelve a presionar Guardar sin cambiar los datos: la cita no se duplicará."
      : error.message;
    showAlert(message, "error");
  } finally {
    isSavingAppointment = false;
    submitButton.disabled = false;
    submitButton.textContent = "Guardar Cita";
  }
});

/* ---------- Vistas Principales (Navegación) ---------- */
document.querySelectorAll(".nav-tab").forEach(navigationTab => {
  navigationTab.addEventListener("click", () => {
    document.querySelectorAll(".nav-tab").forEach(tab => tab.classList.remove("active"));
    navigationTab.classList.add("active");
    const currentView = navigationTab.dataset.view;
    document.getElementById("view-citas").classList.toggle("hidden", currentView !== "citas");
    document.getElementById("view-reportes").classList.toggle("hidden", currentView !== "reportes");
    document.getElementById("btn-nueva-cita").classList.toggle("hidden", currentView !== "citas");
    if (currentView === "reportes") loadReports();
  });
});

/* ---------- Reportes ---------- */
// Define las columnas y descripciones que cada pestaña usa para dibujar su tabla.
const REPORT_DEFINITIONS = {
  service_revenue: {
    title: "Ingresos por servicio",
    describe: () => `${getFilteredReportRows().length} servicios con ingresos en el período seleccionado.`,
    columns: [
      { label: "Servicio", text: serviceRevenueRow => serviceRevenueRow.service_name },
      { label: "Unidades", text: serviceRevenueRow => serviceRevenueRow.units },
      { label: "Citas completadas", text: serviceRevenueRow => serviceRevenueRow.appointment_count },
      { label: "Ingresos", text: serviceRevenueRow => formatCurrency(serviceRevenueRow.revenue) }
    ]
  },
  pets_without_appointments: {
    title: "Mascotas sin citas",
    describe: () => "Pacientes registrados que no tienen citas programadas.",
    columns: [
      { label: "Mascota", text: petRow => petRow.pet_name },
      { label: "Dueño", text: petRow => petRow.owner_name },
      { label: "Teléfono", text: petRow => petRow.phone || "—" }
    ]
  },
  by_veterinarian: {
    title: "Rendimiento por Veterinario",
    describe: () => "Resumen detallado de actividad por profesional.",
    columns: [
      { label: "Veterinario", text: veterinarianRow => veterinarianRow.veterinarian_name },
      { label: "Especialidad", text: veterinarianRow => veterinarianRow.specialty_name },
      { label: "Total Citas", text: veterinarianRow => veterinarianRow.total },
      { label: "Completadas", text: veterinarianRow => veterinarianRow.completed },
      {
        label: "Estado",
        render: (tableCell, veterinarianRow) => {
          const isActive = veterinarianRow.is_active;
          addElement(tableCell, "span", isActive ? "Activo" : "Inactivo", `status-badge status-${isActive ? "active" : "inactive"}`);
        }
      }
    ]
  },
  high_demand: {
    title: "Alta demanda",
    describe: () => "Profesionales que superan el umbral de citas.",
    columns: [
      { label: "Veterinario", text: highDemandRow => highDemandRow.veterinarian_name },
      { label: "Especialidad", text: highDemandRow => highDemandRow.specialty_name },
      { label: "Citas", text: highDemandRow => highDemandRow.total }
    ]
  }
};

function getMinimumAppointments() {
  const minimumAppointmentCount = parseInt(document.getElementById("min-appointments").value, 10) || 0;
  return Math.max(0, minimumAppointmentCount);
}

// Filtros dinámicos según el reporte activo
function getFilteredReportRows() {
  if (!reportData) return [];
  
  if (currentReport === "service_revenue") {
    return reportFilters.service
      ? reportData.service_revenue.filter(serviceRevenueRow => serviceRevenueRow.service_name === reportFilters.service)
      : reportData.service_revenue;
  }
  
  if (currentReport === "pets_without_appointments") {
    const petSearchQuery = normalizeText(reportFilters.searchPets);
    return reportData.pets_without_appointments.filter(petRow =>
      matchesText(petSearchQuery, [petRow.pet_name, petRow.owner_name])
    );
  }
  
  if (currentReport === "by_veterinarian") {
    const veterinarianSearchQuery = normalizeText(reportFilters.searchVeterinarian);
    return reportData.by_veterinarian.filter(veterinarianRow => {
      if (reportFilters.specialty && veterinarianRow.specialty_name !== reportFilters.specialty) return false;
      return matchesText(veterinarianSearchQuery, [veterinarianRow.veterinarian_name]);
    });
  }
  
  if (currentReport === "high_demand") {
    const threshold = getMinimumAppointments();
    return reportData.high_demand.filter(veterinarianRow => veterinarianRow.total > threshold);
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
  
  document.querySelectorAll(".segment").forEach(reportTab => {
    reportTab.classList.toggle("active", reportTab.dataset.report === currentReport);
  });
}

// --- Generación de Gráficos SVG (Puro) ---

function createSvgElement(elementTag, attributes) {
  const svgElement = document.createElementNS("http://www.w3.org/2000/svg", elementTag);
  Object.keys(attributes).forEach(attributeName => svgElement.setAttribute(attributeName, attributes[attributeName]));
  return svgElement;
}

function createDonutChart(slices, centerValue, centerCaption) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const gap = slices.filter(slice => slice.value > 0).length > 1 ? 2 : 0;

  const svg = createSvgElement("svg", { viewBox: "0 0 200 200", class: "donut-svg" });
  svg.appendChild(createSvgElement("circle", { cx: 100, cy: 100, r: radius, fill: "none", stroke: "#eef2f6", "stroke-width": 28 }));

  let accumulatedLength = 0;
  slices.forEach(slice => {
    if (slice.value <= 0 || total === 0) return;
    const sliceLength = (slice.value / total) * circumference;
    const drawLength = Math.max(sliceLength - gap, 0);
    svg.appendChild(createSvgElement("circle", {
      cx: 100, cy: 100, r: radius, fill: "none", stroke: slice.color, "stroke-width": 28,
      "stroke-dasharray": `${drawLength} ${circumference - drawLength}`,
      "stroke-dashoffset": -accumulatedLength, transform: "rotate(-90 100 100)"
    }));
    accumulatedLength += sliceLength;
  });

  const centerValueElement = createSvgElement("text", { x: 100, y: 102, "text-anchor": "middle", class: "donut-value" });
  centerValueElement.textContent = centerValue;
  svg.appendChild(centerValueElement);

  const centerCaptionElement = createSvgElement("text", { x: 100, y: 124, "text-anchor": "middle", class: "donut-caption" });
  centerCaptionElement.textContent = centerCaption;
  svg.appendChild(centerCaptionElement);
  
  return svg;
}

function createLegend(slices) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const legendList = document.createElement("ul");
  legendList.className = "legend";
  slices.forEach(slice => {
    const legendItem = addElement(legendList, "li", undefined, "legend-item");
    addElement(legendItem, "span", undefined, "legend-dot").style.background = slice.color;
    addElement(legendItem, "span", slice.label);
    addElement(legendItem, "span", slice.value, "legend-count");
    addElement(legendItem, "span", formatPercentage(slice.value, total), "legend-percent");
  });
  return legendList;
}

function createBarList(barItems, maximumBarValue, thresholdValue) {
  const barList = document.createElement("div");
  barList.className = "bar-list";
  barItems.forEach(barItem => {
    const barRow = addElement(barList, "div", undefined, "bar-row");
    if (barItem.displayValue !== undefined) barRow.classList.add("bar-row-currency");
    addElement(barRow, "span", barItem.label, "bar-label").title = barItem.label;
    
    const barTrack = addElement(barRow, "div", undefined, "bar-track");
    const barFill = addElement(barTrack, "div", undefined, "bar-fill");
    barFill.style.width = (maximumBarValue > 0 ? (barItem.value / maximumBarValue) * 100 : 0) + "%";
    if (barItem.color) barFill.style.background = barItem.color;
    
    if (thresholdValue !== undefined && maximumBarValue > 0) {
      addElement(barTrack, "div", undefined, "threshold-line").style.left = (thresholdValue / maximumBarValue) * 100 + "%";
    }
    
    addElement(barRow, "span", barItem.displayValue === undefined ? barItem.value : barItem.displayValue, "bar-value");
  });
  return barList;
}

// --- Renderizado de la vista de reportes ---

function renderReportChart() {
  const chart = document.getElementById("report-chart");
  const insight = document.getElementById("report-insight");
  const chartTitleElement = document.getElementById("report-chart-title");
  const chartSubtitleElement = document.getElementById("report-chart-subtitle");
  
  chart.innerHTML = "";
  insight.textContent = "";

  if (!reportData) return;
  const filteredReportRows = getFilteredReportRows();

  if (currentReport === "service_revenue") {
    chartTitleElement.textContent = "Ingresos por servicio";
    chartSubtitleElement.textContent = "Facturación en citas completadas durante el período seleccionado.";
    const topRevenueRows = filteredReportRows.filter(row => Number(row.revenue) > 0).slice(0, 5);
    const totalRevenue = filteredReportRows.reduce((sum, row) => sum + Number(row.revenue), 0);

    if (topRevenueRows.length > 0) {
      const barColors = ["#178578", "#239b8e", "#37b3a5", "#5bc5b7", "#7dd3c7"];
      const revenueBarItems = topRevenueRows.map((row, index) => ({
        label: row.service_name,
        value: Number(row.revenue),
        displayValue: formatCurrency(row.revenue),
        color: barColors[index]
      }));
      chart.appendChild(createBarList(revenueBarItems, Math.max(...revenueBarItems.map(item => item.value))));
      insight.textContent = `Ingresos totales del período: ${formatCurrency(totalRevenue)}.`;
    } else {
      addElement(chart, "p", "No hay ingresos de citas completadas para mostrar.", "empty-state");
    }
  } 
  
  else if (currentReport === "pets_without_appointments") {
    chartTitleElement.textContent = "Resumen de Mascotas sin Cita";
    chartSubtitleElement.textContent = "Pacientes Activos vs. Sin Citas";
    const petsWithoutAppointmentsCount = reportData.pets_without_appointments.length;
    const totalActivePets = Math.max(activePets.length, petsWithoutAppointmentsCount);
    
    if (totalActivePets > 0) {
      const slices = [
        { label: "Con citas", value: totalActivePets - petsWithoutAppointmentsCount, color: "#178578" },
        { label: "Sin citas", value: petsWithoutAppointmentsCount, color: "#dc2626" }
      ];
      const layout = document.createElement("div");
      layout.className = "donut-layout";
      layout.appendChild(createDonutChart(slices, petsWithoutAppointmentsCount, "sin citas"));
      layout.appendChild(createLegend(slices));
      chart.appendChild(layout);
      insight.textContent = petsWithoutAppointmentsCount > 0
        ? `⚠ ${pluralize(petsWithoutAppointmentsCount, "mascota pendiente", "mascotas pendientes")} por su primera consulta.`
        : "✔ Todas las mascotas registradas ya tienen citas.";
    } else {
      addElement(chart, "p", "No hay datos suficientes.", "empty-state");
    }
  } 
  
  else if (currentReport === "by_veterinarian") {
    chartTitleElement.textContent = "Citas por Veterinario - Distribución";
    chartSubtitleElement.textContent = "Total de citas atendidas en el periodo actual.";
    const topVeterinarianRows = filteredReportRows.filter(row => row.total > 0).slice(0, 5);
    if (topVeterinarianRows.length > 0) {
      const barColors = ["#178578", "#239b8e", "#37b3a5", "#5bc5b7", "#7dd3c7"];
      const veterinarianBarItems = topVeterinarianRows.map((row, index) => ({
        label: row.veterinarian_name,
        value: row.total,
        color: barColors[index]
      }));
      chart.appendChild(createBarList(veterinarianBarItems, Math.max(...veterinarianBarItems.map(item => item.value))));
    } else {
      addElement(chart, "p", "No hay citas en el período seleccionado.", "empty-state");
    }
  } 
  
  else if (currentReport === "high_demand") {
    chartTitleElement.textContent = "Veterinarios con alta demanda";
    chartSubtitleElement.textContent = "Citas frente al umbral definido.";
    const threshold = getMinimumAppointments();
    
    if (filteredReportRows.length > 0) {
      const thresholdNote = addElement(chart, "div", undefined, "threshold-note");
      addElement(thresholdNote, "span", undefined, "threshold-sample");
      addElement(thresholdNote, "span", `Umbral: más de ${threshold} citas`);
      
      const highestAppointmentCount = Math.max(...filteredReportRows.map(veterinarianRow => veterinarianRow.total));
      const veterinarianBarItems = filteredReportRows.map(veterinarianRow => ({
        label: veterinarianRow.veterinarian_name,
        value: veterinarianRow.total
      }));
      
      chart.appendChild(createBarList(veterinarianBarItems, Math.max(highestAppointmentCount, threshold), threshold));
      insight.textContent = `🔥 ${pluralize(filteredReportRows.length, "veterinario supera", "veterinarios superan")} el umbral.`;
    } else {
      addElement(chart, "p", `Ningún veterinario supera las ${threshold} citas.`, "empty-state");
    }
  }
}

function renderReportTable() {
  const reportDefinition = REPORT_DEFINITIONS[currentReport];
  const reportTable = document.getElementById("report-table");
  const paginationContainer = document.getElementById("report-pagination");
  
  reportTable.innerHTML = "";
  paginationContainer.innerHTML = "";
  document.getElementById("report-table-title").textContent = reportDefinition.title;
  document.getElementById("report-description").textContent = reportDefinition.describe(reportData);
  
  if (!reportData) return;
  const filteredReportRows = getFilteredReportRows();

  const tableHeader = addElement(reportTable, "thead");
  const headerRow = addElement(tableHeader, "tr");
  reportDefinition.columns.forEach(column => addElement(headerRow, "th", column.label));

  const tableBody = addElement(reportTable, "tbody");
  if (filteredReportRows.length === 0) {
    const emptyRow = addElement(tableBody, "tr");
    const emptyCell = addElement(emptyRow, "td", "No hay datos para mostrar.", "empty-state");
    emptyCell.colSpan = reportDefinition.columns.length;
    return;
  }

  // Paginación en la parte superior (Regla estricta)
  const totalPages = Math.ceil(filteredReportRows.length / REPORT_ROWS_PER_PAGE);
  if (reportPage > totalPages) reportPage = totalPages;
  if (reportPage < 1) reportPage = 1;
  
  renderPagination(paginationContainer, reportPage, filteredReportRows.length, REPORT_ROWS_PER_PAGE, pageNumber => {
    reportPage = pageNumber;
    renderReportTable();
  });

  const start = (reportPage - 1) * REPORT_ROWS_PER_PAGE;
  filteredReportRows.slice(start, start + REPORT_ROWS_PER_PAGE).forEach(reportRow => {
    const tableRow = addElement(tableBody, "tr");
    reportDefinition.columns.forEach(column => {
      const tableCell = addElement(tableRow, "td");
      if (column.render) column.render(tableCell, reportRow);
      else tableCell.textContent = column.text(reportRow);
    });
  });
}

function renderReports() {
  // Mantiene sincronizados los filtros, el gráfico y la tabla del reporte seleccionado.
  updateReportControls();
  renderReportChart();
  renderReportTable();
}

async function loadReports() {
  // Solicita los reportes y sus períodos a la API, luego actualiza los selectores y la vista.
  try {
    const reportQueryParameters = new URLSearchParams({
      min_appointments: String(getMinimumAppointments()),
      revenue_period_days: document.getElementById("report-revenue-period-filter").value,
      veterinarian_period_days: document.getElementById("report-period-filter").value
    });
    const response = await fetch(`${API_BASE_URL}/reports?${reportQueryParameters}`);
    if (!response.ok) throw new Error("Error al cargar reportes.");
    reportData = await response.json();
    populateRevenueServiceFilter();
    renderReports();
  } catch (error) {
    showAlert(error.message, "error");
  }
}

function populateRevenueServiceFilter() {
  // Combina el catálogo activo con servicios que tuvieron ingresos en el período.
  const serviceFilter = document.getElementById("report-service-filter");
  const selectedService = reportFilters.service;
  const serviceNames = new Set(availableServices.map(service => service.name));
  if (reportData) {
    reportData.service_revenue.forEach(serviceRevenueRow => serviceNames.add(serviceRevenueRow.service_name));
  }
  const allServiceNames = [...serviceNames].sort((firstName, secondName) => firstName.localeCompare(secondName, "es"));

  serviceFilter.innerHTML = '<option value="">Todos los servicios</option>';
  allServiceNames.forEach(serviceName => addOption(serviceFilter, serviceName, serviceName));
  serviceFilter.value = allServiceNames.includes(selectedService) ? selectedService : "";
  reportFilters.service = serviceFilter.value;
}

/* --- Eventos de Filtros y Pestañas de Reportes --- */

document.querySelectorAll(".segment").forEach(reportTab => {
  reportTab.addEventListener("click", () => {
    currentReport = reportTab.dataset.report;
    reportPage = 1;
    
    // Limpiar filtros al cambiar de pestaña
    reportFilters = { service: "", searchPets: "", specialty: "", searchVeterinarian: "" };
    document.getElementById("report-service-filter").value = "";
    document.getElementById("report-search-pets").value = "";
    document.getElementById("report-specialty-filter").value = "";
    document.getElementById("report-search-vet").value = "";
    
    renderReports();
  });
});

// Conectar inputs de filtros de reportes
const connectFilter = (elementId, filterKey, eventType) => {
  const inputElement = document.getElementById(elementId);
  if (inputElement) inputElement.addEventListener(eventType, (event) => {
    reportFilters[filterKey] = event.target.value;
    reportPage = 1;
    renderReports();
  });
};

connectFilter("report-service-filter", "service", "change");
connectFilter("report-search-pets", "searchPets", "input");
connectFilter("report-specialty-filter", "specialty", "change");
connectFilter("report-search-vet", "searchVeterinarian", "input");

document.getElementById("report-period-filter").addEventListener("change", () => {
  reportPage = 1;
  loadReports();
});

document.getElementById("report-revenue-period-filter").addEventListener("change", () => {
  reportPage = 1;
  loadReports();
});

document.getElementById("min-appointments").addEventListener("change", () => {
  reportPage = 1;
  loadReports(); // Recarga desde el backend si cambia el umbral
});

/* ---------- Inicio ---------- */

loadAppointments();