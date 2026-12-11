// En Render (o con uvicorn en el puerto 8000) el frontend lo sirve el mismo
// backend, así que basta la ruta relativa "/api". Si se abre el HTML como
// archivo o con Live Server, se apunta al backend local en el puerto 8000.
const IS_SEPARATE_LOCAL =
  location.protocol === "file:" ||
  ((location.hostname === "localhost" || location.hostname === "127.0.0.1") && location.port !== "8000");
const API_BASE_URL = IS_SEPARATE_LOCAL ? "http://localhost:8000/api" : "/api";

let allAppointments = [];
let availableServices = [];
let currentStatusFilter = "";
let pendingDeleteId = null;

const appointmentsTableBody = document.getElementById("appointments-tbody");
const searchInput = document.getElementById("search-input");
const alertBox = document.getElementById("alert-box");
const alertMessage = document.getElementById("alert-message");

function showAlert(message, type) {
  const alertType = type || "success";
  alertBox.className = "alert alert-" + alertType;
  alertMessage.textContent = message;
  alertBox.classList.remove("hidden");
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
// errores de validación (422). Devuelve siempre un mensaje legible.
function getErrorMessage(errorData, fallback) {
  const detail = errorData.detail;
  if (!Array.isArray(detail)) return detail || fallback;

  return detail.map(function (validationError) {
    const field = validationError.loc[validationError.loc.length - 1];
    const label = FIELD_LABELS[field] || field;
    const errorContext = validationError.ctx || {};
    if (validationError.type === "value_error") return validationError.msg.replace("Value error, ", "") + ".";
    if (validationError.type === "missing" || validationError.type === "string_too_short") return label + ": es obligatorio.";
    if (validationError.type === "string_too_long") return label + ": máximo " + errorContext.max_length + " caracteres.";
    if (validationError.type === "greater_than") return label + ": debe ser mayor que " + errorContext.gt + ".";
    return label + ": el valor no es válido.";
  }).join(" ");
}

document.getElementById("alert-close").addEventListener("click", function () {
  alertBox.classList.add("hidden");
});

function formatDateTime(isoString) {
  if (!isoString) return "—";
  const date = new Date(isoString);
  return date.toLocaleString("es-CO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatCurrency(amount) {
  return Number(amount).toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 2
  });
}

async function loadAppointments() {
  try {
    const requestUrl = currentStatusFilter
      ? API_BASE_URL + "/appointments?status=" + encodeURIComponent(currentStatusFilter)
      : API_BASE_URL + "/appointments";

    const response = await fetch(requestUrl);
    if (!response.ok) {
      throw new Error("Error " + response.status + ": No se pudieron obtener las citas.");
    }

    const data = await response.json();
    allAppointments = data;
    updateCounters(data);
    await populateDropdownsFromData();
    renderTable();
  } catch (error) {
    appointmentsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">⚠️ ' + error.message + '</td></tr>';
    showAlert("No se pudo conectar con la API en " + API_BASE_URL + ". Verifica que el backend esté encendido (en Render puede tardar ~1 minuto en despertar).", "error");
  }
}

function updateCounters(appointments) {
  if (currentStatusFilter !== "") return;
  document.getElementById("count-programada").textContent =
    appointments.filter(function (appointment) { return appointment.status === "Programada"; }).length;
  document.getElementById("count-completada").textContent =
    appointments.filter(function (appointment) { return appointment.status === "Completada"; }).length;
  document.getElementById("count-cancelada").textContent =
    appointments.filter(function (appointment) { return appointment.status === "Cancelada"; }).length;
}

async function populateDropdownsFromData() {
  const petSelect = document.getElementById("pet-select");
  const veterinarianSelect = document.getElementById("vet-select");

  try {
    const results = await Promise.all([
      fetch(API_BASE_URL + "/pets"),
      fetch(API_BASE_URL + "/veterinarians"),
      fetch(API_BASE_URL + "/services")
    ]);
    const petsResponse = results[0];
    const veterinariansResponse = results[1];
    const servicesResponse = results[2];

    if (!petsResponse.ok || !veterinariansResponse.ok || !servicesResponse.ok) {
      throw new Error("No se pudieron cargar las mascotas, los veterinarios y los servicios.");
    }

    const pets = await petsResponse.json();
    const veterinarians = await veterinariansResponse.json();
    availableServices = await servicesResponse.json();
    petSelect.innerHTML = '<option value="">Selecciona una mascota...</option>' +
      pets.map(function (pet) {
        return '<option value="' + pet.id + '">' + pet.name + ' (' + pet.owner_name + ')</option>';
      }).join("");
    veterinarianSelect.innerHTML = '<option value="">Selecciona un veterinario...</option>' +
      veterinarians.map(function (veterinarian) {
        return '<option value="' + veterinarian.id + '">' + veterinarian.name + ' · ' + veterinarian.specialty_name + '</option>';
      }).join("");
    renderServiceOptions(availableServices);
  } catch (error) {
    showAlert(error.message, "error");
  }
}

function appendServiceOption(service, existingOnly) {
  const row = document.createElement("div");
  row.className = "service-option";
  row.dataset.currentAppointmentOnly = existingOnly ? "true" : "false";

  const label = document.createElement("label");
  label.className = "service-choice";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "service-checkbox";
  checkbox.value = service.id;
  checkbox.dataset.unitPrice = service.price;
  checkbox.addEventListener("change", function () {
    quantity.disabled = !checkbox.checked;
    updateServiceTotal();
  });

  const description = document.createElement("span");
  const name = document.createElement("span");
  name.textContent = service.name + (existingOnly ? " (asociado)" : "");
  const price = document.createElement("span");
  price.className = "service-price";
  price.textContent = formatCurrency(service.price);
  description.appendChild(name);
  description.appendChild(price);
  label.appendChild(checkbox);
  label.appendChild(description);

  const quantity = document.createElement("input");
  quantity.type = "number";
  quantity.className = "service-quantity";
  quantity.min = "1";
  quantity.step = "1";
  quantity.value = "1";
  quantity.disabled = true;
  quantity.setAttribute("aria-label", "Cantidad de " + service.name);
  quantity.addEventListener("input", updateServiceTotal);

  row.appendChild(label);
  row.appendChild(quantity);
  document.getElementById("services-list").appendChild(row);
}

function renderServiceOptions(services) {
  const servicesList = document.getElementById("services-list");
  servicesList.innerHTML = "";
  if (services.length === 0) {
    servicesList.innerHTML = '<span class="field-hint">No hay servicios activos disponibles.</span>';
    updateServiceTotal();
    return;
  }

  services.forEach(function (service) {
    appendServiceOption(service, false);
  });
  updateServiceTotal();
}

function selectAppointmentServices(services) {
  const servicesList = document.getElementById("services-list");
  services.forEach(function (service) {
    let checkbox = Array.from(servicesList.querySelectorAll(".service-checkbox"))
      .find(function (option) { return Number(option.value) === service.service_id; });

    if (!checkbox) {
      appendServiceOption({
        id: service.service_id,
        name: service.name,
        price: service.unit_price
      }, true);
      checkbox = servicesList.querySelector(
        '.service-checkbox[value="' + service.service_id + '"]'
      );
    }

    checkbox.checked = true;
    const quantity = checkbox.closest(".service-option").querySelector(".service-quantity");
    quantity.disabled = false;
    quantity.value = service.quantity;
  });
  updateServiceTotal();
}

function clearAppointmentServices() {
  renderServiceOptions(availableServices);
}

function updateServiceTotal() {
  const total = Array.from(document.querySelectorAll(".service-checkbox:checked"))
    .reduce(function (accumulatedTotal, checkbox) {
      const quantity = Number(
        checkbox.closest(".service-option").querySelector(".service-quantity").value
      );
      return accumulatedTotal + Number(checkbox.dataset.unitPrice) * quantity;
    }, 0);
  document.getElementById("services-total").textContent = formatCurrency(total);
}

function getSelectedServices() {
  return Array.from(document.querySelectorAll(".service-checkbox:checked"))
    .map(function (checkbox) {
      return {
        service_id: Number(checkbox.value),
        quantity: Number(
          checkbox.closest(".service-option").querySelector(".service-quantity").value
        )
      };
    });
}

function renderTable() {
  const query = searchInput.value.trim().toLowerCase();
  const filtered = allAppointments.filter(function (appointment) {
    return (
      appointment.pet_name.toLowerCase().includes(query) ||
      appointment.owner_name.toLowerCase().includes(query) ||
      appointment.veterinarian_name.toLowerCase().includes(query) ||
      appointment.reason.toLowerCase().includes(query) ||
      (appointment.services || []).some(function (service) {
        return service.name.toLowerCase().includes(query);
      })
    );
  });

  if (filtered.length === 0) {
    appointmentsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">No se encontraron citas con ese criterio.</td></tr>';
    return;
  }

  appointmentsTableBody.innerHTML = filtered.map(function (appointment) {
    return '<tr>' +
      '<td>' + formatDateTime(appointment.scheduled_at) + '</td>' +
      '<td><strong>' + appointment.pet_name + '</strong><span class="subtext">' + appointment.owner_name + '</span></td>' +
      '<td><strong>' + appointment.veterinarian_name + '</strong><span class="badge">' + appointment.specialty_name + '</span></td>' +
      '<td>' + appointment.reason + '</td>' +
      '<td>' +
        '<select class="status-select status-' + appointment.status + '" onchange="handleStatusChange(' + appointment.id + ', this.value, this)">' +
          '<option value="Programada"' + (appointment.status === "Programada" ? " selected" : "") + '>Programada</option>' +
          '<option value="Completada"' + (appointment.status === "Completada" ? " selected" : "") + '>Completada</option>' +
          '<option value="Cancelada"' + (appointment.status === "Cancelada" ? " selected" : "") + '>Cancelada</option>' +
        '</select>' +
      '</td>' +
      '<td>' +
        '<div class="actions-cell">' +
          '<button class="icon-btn" title="Ver detalle" onclick="openDetail(' + appointment.id + ')">👁️</button>' +
          '<button class="icon-btn" title="Editar" onclick="startEdit(' + appointment.id + ')">✏️</button>' +
          '<button class="icon-btn" title="Eliminar" onclick="askDelete(' + appointment.id + ', \'' + appointment.pet_name.replace(/'/g, "") + '\')">🗑️</button>' +
        '</div>' +
      '</td>' +
    '</tr>';
  }).join("");
}

document.querySelectorAll(".pill:not(.report-pill)").forEach(function (button) {
  button.addEventListener("click", function () {
    document.querySelectorAll(".pill:not(.report-pill)").forEach(function (otherButton) { otherButton.classList.remove("active"); });
    button.classList.add("active");
    currentStatusFilter = button.dataset.status;
    loadAppointments();
  });
});

searchInput.addEventListener("input", renderTable);

async function handleStatusChange(appointmentId, newStatus, statusSelect) {
  const appointment = allAppointments.find(function (currentAppointment) { return currentAppointment.id === appointmentId; });

  try {
    const response = await fetch(API_BASE_URL + "/appointments/" + appointmentId, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus })
    });

    if (!response.ok) {
      const errorData = await response.json().catch(function () { return {}; });
      throw new Error(getErrorMessage(errorData, "No se pudo actualizar el estado (HTTP " + response.status + ")."));
    }

    showAlert("Estado de la cita #" + appointmentId + " actualizado a " + newStatus + ".", "success");
    await loadAppointments();
  } catch (error) {
    if (appointment && statusSelect) {
      statusSelect.value = appointment.status;
    }
    showAlert(error.message, "error");
  }
}

function openDetail(appointmentId) {
  const appointment = allAppointments.find(function (currentAppointment) { return currentAppointment.id === appointmentId; });
  if (!appointment) return;

  document.getElementById("detail-id").textContent = "#" + appointment.id;
  const detailBody = document.getElementById("detail-body");
  detailBody.innerHTML =
    "<p><strong>Mascota:</strong> " + appointment.pet_name + "</p>" +
    "<p><strong>Dueño:</strong> " + appointment.owner_name + "</p>" +
    "<p><strong>Veterinario:</strong> " + appointment.veterinarian_name + " (" + appointment.specialty_name + ")</p>" +
    "<p><strong>Fecha y hora:</strong> " + formatDateTime(appointment.scheduled_at) + "</p>" +
    "<p><strong>Estado:</strong> " + appointment.status + "</p>" +
    "<p><strong>Motivo:</strong> " + appointment.reason + "</p>" +
    "<p><strong>Notas clínicas:</strong> " + (appointment.notes || "Sin notas adicionales.") + "</p>";

  const servicesHeading = document.createElement("p");
  const servicesLabel = document.createElement("strong");
  servicesLabel.textContent = "Servicios:";
  servicesHeading.appendChild(servicesLabel);
  detailBody.appendChild(servicesHeading);

  const services = appointment.services || [];
  if (services.length === 0) {
    const emptyServices = document.createElement("p");
    emptyServices.textContent = "Sin servicios asociados.";
    detailBody.appendChild(emptyServices);
  } else {
    const serviceList = document.createElement("ul");
    const total = services.reduce(function (accumulatedTotal, service) {
      const lineTotal = Number(service.unit_price) * service.quantity;
      const item = document.createElement("li");
      item.textContent = service.name + " × " + service.quantity + " — " + formatCurrency(lineTotal);
      serviceList.appendChild(item);
      return accumulatedTotal + lineTotal;
    }, 0);
    detailBody.appendChild(serviceList);

    const totalLine = document.createElement("p");
    totalLine.textContent = "Total de servicios: " + formatCurrency(total);
    detailBody.appendChild(totalLine);
  }

  document.getElementById("detail-modal").classList.remove("hidden");
}

document.getElementById("detail-close").addEventListener("click", function () {
  document.getElementById("detail-modal").classList.add("hidden");
});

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
  const appointment = allAppointments.find(function (currentAppointment) { return currentAppointment.id === appointmentId; });
  if (!appointment) return;

  resetForm();
  document.getElementById("form-title").textContent = "Editar Cita #" + appointment.id;
  document.getElementById("appointment-id").value = appointment.id;
  document.getElementById("pet-select").value = appointment.pet_id;
  document.getElementById("vet-select").value = appointment.veterinarian_id;
  document.getElementById("reason-input").value = appointment.reason;
  const statusSelect = document.getElementById("status-select");
  statusSelect.disabled = false;
  statusSelect.value = appointment.status;
  document.getElementById("notes-input").value = appointment.notes || "";
  selectAppointmentServices(appointment.services || []);
  if (appointment.scheduled_at) {
    document.getElementById("scheduled-at").value = appointment.scheduled_at.slice(0, 16);
  }
  document.getElementById("scheduled-at").min = "";
  openFormModal();
}

// Idempotencia: cada cita nueva lleva una llave (Idempotency-Key). Si el mismo
// envío se repite (doble clic, conexión lenta, reintento), se manda la MISMA
// llave y la API crea la cita una sola vez. Si se cambian los datos, se usa
// una llave nueva, porque ya es otra petición.
let pendingCreation = null;

function createIdempotencyKey() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  // Respaldo para navegadores sin randomUUID (páginas sin https).
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (digit) {
    return (digit ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (digit / 4)))).toString(16);
  });
}

function getIdempotencyKey(requestBody) {
  if (!pendingCreation || pendingCreation.body !== requestBody) {
    pendingCreation = { key: createIdempotencyKey(), body: requestBody };
  }
  return pendingCreation.key;
}

function resetForm() {
  pendingCreation = null;
  document.getElementById("form-title").textContent = "Nueva Cita";
  document.getElementById("appointment-form").reset();
  document.getElementById("appointment-id").value = "";
  const statusSelect = document.getElementById("status-select");
  statusSelect.disabled = true;
  statusSelect.value = "Programada";
  setScheduledAtMinimum();
  clearAppointmentServices();
}

function setScheduledAtMinimum() {
  const scheduledAtInput = document.getElementById("scheduled-at");
  const now = new Date();
  now.setSeconds(0, 0);
  const timezoneOffset = now.getTimezoneOffset() * 60000;
  scheduledAtInput.min = new Date(now.getTime() - timezoneOffset)
    .toISOString()
    .slice(0, 16);
}

setScheduledAtMinimum();

document.getElementById("btn-reset-form").addEventListener("click", resetForm);
document.getElementById("btn-nueva-cita").addEventListener("click", function () {
  resetForm();
  openFormModal();
  document.getElementById("pet-select").focus();
});

document.getElementById("appointment-form").addEventListener("submit", async function (event) {
  event.preventDefault();

  const appointmentId = document.getElementById("appointment-id").value;
  const selectedPetId = Number(document.getElementById("pet-select").value);
  const selectedVeterinarianId = Number(document.getElementById("vet-select").value);
  const scheduledAt = document.getElementById("scheduled-at").value;
  const reason = document.getElementById("reason-input").value.trim();
  const status = appointmentId ? document.getElementById("status-select").value : "Programada";
  const notes = document.getElementById("notes-input").value.trim();
  const services = getSelectedServices();

  if (!selectedPetId || !selectedVeterinarianId || !scheduledAt || !reason) {
    showAlert("Por favor completa todos los campos obligatorios (*).", "error");
    return;
  }

  if (!appointmentId && new Date(scheduledAt).getTime() <= Date.now()) {
    showAlert("La fecha y hora de la cita debe ser futura.", "error");
    return;
  }

  if (services.some(function (service) {
    return !Number.isInteger(service.quantity) || service.quantity < 1;
  })) {
    showAlert("La cantidad de cada servicio debe ser un número entero mayor que cero.", "error");
    return;
  }

  const payload = {
    pet_id: selectedPetId,
    veterinarian_id: selectedVeterinarianId,
    scheduled_at: scheduledAt,
    reason: reason,
    status: status,
    notes: notes || null,
    services: services
};
const submitButton = document.getElementById("btn-save-appointment");
if (submitButton.disabled) return;
// Mientras se guarda, el botón no responde: evita enviar la cita varias veces.
submitButton.disabled = true;
submitButton.textContent = "Guardando...";
try {
const requestUrl = appointmentId ? API_BASE_URL + "/appointments/" + appointmentId : API_BASE_URL + "/appointments";
const method = appointmentId ? "PATCH" : "POST";
const requestBody = JSON.stringify(payload);
const requestHeaders = { "Content-Type": "application/json" };
if (!appointmentId) {
  requestHeaders["Idempotency-Key"] = getIdempotencyKey(requestBody);
}
const response = await fetch(requestUrl, {
method: method,
headers: requestHeaders,
body: requestBody
});
if (!response.ok) {
const errorData = await response.json().catch(function () { return {}; });
throw new Error(getErrorMessage(errorData, "No se pudo guardar la cita (HTTP " + response.status + ")."));
}
showAlert(appointmentId ? "Cita #" + appointmentId + " actualizada correctamente." : "Cita creada exitosamente.", "success");
if (!appointmentId) {
  currentStatusFilter = "";
  searchInput.value = "";
  document.querySelectorAll(".pill:not(.report-pill)").forEach(function (button) {
    button.classList.toggle("active", button.dataset.status === "");
  });
}
closeFormModal();
loadAppointments();
} catch (error) {
// fetch lanza TypeError cuando no hay conexión (no llegó ninguna respuesta).
const message = error.name === "TypeError"
  ? "No hubo conexión con el servidor. Vuelve a presionar Guardar sin cambiar los datos: la cita no se duplicará."
  : error.message;
showAlert(message, "error");
} finally {
submitButton.disabled = false;
submitButton.textContent = "Guardar Cita";
}
});
function askDelete(appointmentId, petName) {
pendingDeleteId = appointmentId;
document.getElementById("delete-text").textContent =
"¿Estás segura de que deseas eliminar la cita #" + appointmentId + " de " + petName + "? Esta acción no se puede deshacer.";
document.getElementById("delete-modal").classList.remove("hidden");
}
document.getElementById("delete-cancel").addEventListener("click", function () {
pendingDeleteId = null;
document.getElementById("delete-modal").classList.add("hidden");
});
document.getElementById("delete-confirm").addEventListener("click", async function () {
if (!pendingDeleteId) return;
const appointmentId = pendingDeleteId;
document.getElementById("delete-modal").classList.add("hidden");
try {
const response = await fetch(API_BASE_URL + "/appointments/" + appointmentId, {
method: "DELETE"
});
if (!response.ok) {
const errorData = await response.json().catch(function () { return {}; });
throw new Error(getErrorMessage(errorData, "No se pudo eliminar la cita (HTTP " + response.status + ")."));
}
showAlert("Cita #" + appointmentId + " eliminada correctamente.", "success");
loadAppointments();
} catch (error) {
showAlert(error.message, "error");
} finally {
pendingDeleteId = null;
}
});
document.querySelectorAll(".nav-tab").forEach(function (navigationTab) {
navigationTab.addEventListener("click", function () {
document.querySelectorAll(".nav-tab").forEach(function (otherTab) { otherTab.classList.remove("active"); });
navigationTab.classList.add("active");
const view = navigationTab.dataset.view;
document.getElementById("view-citas").classList.toggle("hidden", view !== "citas");
document.getElementById("view-reportes").classList.toggle("hidden", view !== "reportes");
});
});
loadAppointments();

/* ---------- Reportes ---------- */
let reportData = null;
let currentReport = "agenda";

const REPORT_DEFINITIONS = {
  agenda: {
    description: "Las 50 citas más recientes con mascota, dueño, veterinario y especialidad.",
    columns: [["scheduled_at", "Fecha y hora"], ["pet_name", "Mascota"], ["owner_name", "Dueño"],
      ["veterinarian_name", "Veterinario"], ["specialty_name", "Especialidad"], ["status", "Estado"]]
  },
  pets_without_appointments: {
    description: "Pacientes registrados que todavía no han tenido una cita.",
    columns: [["pet_name", "Mascota"], ["owner_name", "Dueño"], ["phone", "Teléfono"]]
  },
  by_veterinarian: {
    description: "Cuántas citas tiene cada profesional (todos los estados).",
    columns: [["veterinarian_name", "Veterinario"], ["specialty_name", "Especialidad"], ["total", "Total de citas"]]
  },
  high_demand: {
    description: "Profesionales con muchas citas programadas o completadas.",
    columns: [["veterinarian_name", "Veterinario"], ["specialty_name", "Especialidad"], ["total", "Citas"]]
  }
};

function addElement(parent, tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  parent.appendChild(element);
  return element;
}

function renderReport() {
  if (!reportData) return;
  const report = REPORT_DEFINITIONS[currentReport];
  const rows = reportData[currentReport];
  document.getElementById("report-description").textContent = report.description;
  document.getElementById("demand-filter").classList.toggle("hidden", currentReport !== "high_demand");

  const chart = document.getElementById("report-chart");
  chart.innerHTML = "";
  if (currentReport === "by_veterinarian") {
    const highestTotal = Math.max(1, ...rows.map(function (reportRow) { return reportRow.total; }));
    rows.forEach(function (reportRow) {
      const line = addElement(chart, "div", undefined, "bar-row");
      addElement(line, "span", reportRow.veterinarian_name);
      const track = addElement(line, "div", undefined, "bar-track");
      addElement(track, "div", undefined, "bar").style.width = (reportRow.total / highestTotal * 90) + "%";
      addElement(track, "strong", reportRow.total);
    });
  }

  const table = document.getElementById("report-table");
  table.innerHTML = "";
  const header = addElement(table, "tr");
  report.columns.forEach(function (column) { addElement(header, "th", column[1]); });
  rows.forEach(function (row) {
    const tableRow = addElement(table, "tr");
    report.columns.forEach(function (column) {
      const value = row[column[0]];
      addElement(tableRow, "td", column[0] === "scheduled_at" ? formatDateTime(value) : value);
    });
  });
  if (rows.length === 0) {
    const cell = addElement(addElement(table, "tr"), "td", "No hay datos para este reporte.", "empty-state");
    cell.colSpan = report.columns.length;
  }
}

async function loadReports() {
  const minimumAppointments = Math.max(0, parseInt(document.getElementById("min-appointments").value, 10) || 0);
  try {
    const response = await fetch(API_BASE_URL + "/reports?min_appointments=" + minimumAppointments);
    if (!response.ok) throw new Error("No se pudieron cargar los reportes (HTTP " + response.status + ").");
    reportData = await response.json();
    const veterinarians = reportData.by_veterinarian;
    document.getElementById("report-total").textContent =
      veterinarians.reduce(function (accumulatedTotal, veterinarian) { return accumulatedTotal + veterinarian.total; }, 0);
    document.getElementById("report-no-visits").textContent = reportData.pets_without_appointments.length;
    document.getElementById("report-top-vet").textContent =
      veterinarians.length && veterinarians[0].total ? veterinarians[0].veterinarian_name : "—";
    renderReport();
  } catch (error) {
    showAlert(error.message, "error");
  }
}

document.querySelectorAll(".report-pill").forEach(function (button) {
  button.addEventListener("click", function () {
    document.querySelectorAll(".report-pill").forEach(function (otherButton) { otherButton.classList.remove("active"); });
    button.classList.add("active");
    currentReport = button.dataset.report;
    renderReport();
  });
});
document.getElementById("min-appointments").addEventListener("change", loadReports);
document.querySelector('.nav-tab[data-view="reportes"]').addEventListener("click", loadReports);
