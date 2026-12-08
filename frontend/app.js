// En Render (o con uvicorn en el puerto 8000) el frontend lo sirve el mismo
// backend, así que basta la ruta relativa "/api". Si se abre el HTML como
// archivo o con Live Server, se apunta al backend local en el puerto 8000.
const IS_SEPARATE_LOCAL =
  location.protocol === "file:" ||
  ((location.hostname === "localhost" || location.hostname === "127.0.0.1") && location.port !== "8000");
const API_BASE = IS_SEPARATE_LOCAL ? "http://localhost:8000/api" : "/api";

let allAppointments = [];
let availableServices = [];
let currentStatusFilter = "";
let pendingDeleteId = null;

const tbody = document.getElementById("appointments-tbody");
const searchInput = document.getElementById("search-input");
const alertBox = document.getElementById("alert-box");
const alertMessage = document.getElementById("alert-message");

function showAlert(message, type) {
  const kind = type || "success";
  alertBox.className = "alert alert-" + kind;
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
function getErrorMessage(errData, fallback) {
  const detail = errData.detail;
  if (!Array.isArray(detail)) return detail || fallback;

  return detail.map(function (error) {
    const field = error.loc[error.loc.length - 1];
    const label = FIELD_LABELS[field] || field;
    const ctx = error.ctx || {};
    if (error.type === "value_error") return error.msg.replace("Value error, ", "") + ".";
    if (error.type === "missing" || error.type === "string_too_short") return label + ": es obligatorio.";
    if (error.type === "string_too_long") return label + ": máximo " + ctx.max_length + " caracteres.";
    if (error.type === "greater_than") return label + ": debe ser mayor que " + ctx.gt + ".";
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
    const url = currentStatusFilter
      ? API_BASE + "/appointments?status=" + encodeURIComponent(currentStatusFilter)
      : API_BASE + "/appointments";

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error("Error " + res.status + ": No se pudieron obtener las citas.");
    }

    const data = await res.json();
    allAppointments = data;
    updateCounters(data);
    await populateDropdownsFromData();
    renderTable();
  } catch (err) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">⚠️ ' + err.message + '</td></tr>';
    showAlert("No se pudo conectar con la API en " + API_BASE + ". Verifica que el backend esté encendido (en Render puede tardar ~1 minuto en despertar).", "error");
  }
}

function updateCounters(items) {
  if (currentStatusFilter !== "") return;
  document.getElementById("count-programada").textContent =
    items.filter(function (a) { return a.status === "Programada"; }).length;
  document.getElementById("count-completada").textContent =
    items.filter(function (a) { return a.status === "Completada"; }).length;
  document.getElementById("count-cancelada").textContent =
    items.filter(function (a) { return a.status === "Cancelada"; }).length;
}

async function populateDropdownsFromData() {
  const petSelect = document.getElementById("pet-select");
  const vetSelect = document.getElementById("vet-select");

  try {
    const results = await Promise.all([
      fetch(API_BASE + "/pets"),
      fetch(API_BASE + "/veterinarians"),
      fetch(API_BASE + "/services")
    ]);
    const petsRes = results[0];
    const vetsRes = results[1];
    const servicesRes = results[2];

    if (!petsRes.ok || !vetsRes.ok || !servicesRes.ok) {
      throw new Error("No se pudieron cargar las mascotas, los veterinarios y los servicios.");
    }

    const pets = await petsRes.json();
    const vets = await vetsRes.json();
    availableServices = await servicesRes.json();
    petSelect.innerHTML = '<option value="">Selecciona una mascota...</option>' +
      pets.map(function (p) {
        return '<option value="' + p.id + '">' + p.name + ' (' + p.owner_name + ')</option>';
      }).join("");
    vetSelect.innerHTML = '<option value="">Selecciona un veterinario...</option>' +
      vets.map(function (v) {
        return '<option value="' + v.id + '">' + v.name + ' · ' + v.specialty_name + '</option>';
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
    .reduce(function (sum, checkbox) {
      const quantity = Number(
        checkbox.closest(".service-option").querySelector(".service-quantity").value
      );
      return sum + Number(checkbox.dataset.unitPrice) * quantity;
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
  const filtered = allAppointments.filter(function (a) {
    return (
      a.pet_name.toLowerCase().includes(query) ||
      a.owner_name.toLowerCase().includes(query) ||
      a.veterinarian_name.toLowerCase().includes(query) ||
      a.reason.toLowerCase().includes(query) ||
      (a.services || []).some(function (service) {
        return service.name.toLowerCase().includes(query);
      })
    );
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No se encontraron citas con ese criterio.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(function (a) {
    return '<tr>' +
      '<td>' + formatDateTime(a.scheduled_at) + '</td>' +
      '<td><strong>' + a.pet_name + '</strong><span class="subtext">' + a.owner_name + '</span></td>' +
      '<td><strong>' + a.veterinarian_name + '</strong><span class="badge">' + a.specialty_name + '</span></td>' +
      '<td>' + a.reason + '</td>' +
      '<td>' +
        '<select class="status-select status-' + a.status + '" onchange="handleStatusChange(' + a.id + ', this.value, this)">' +
          '<option value="Programada"' + (a.status === "Programada" ? " selected" : "") + '>Programada</option>' +
          '<option value="Completada"' + (a.status === "Completada" ? " selected" : "") + '>Completada</option>' +
          '<option value="Cancelada"' + (a.status === "Cancelada" ? " selected" : "") + '>Cancelada</option>' +
        '</select>' +
      '</td>' +
      '<td>' +
        '<div class="actions-cell">' +
          '<button class="icon-btn" title="Ver detalle" onclick="openDetail(' + a.id + ')">👁️</button>' +
          '<button class="icon-btn" title="Editar" onclick="startEdit(' + a.id + ')">✏️</button>' +
          '<button class="icon-btn" title="Eliminar" onclick="askDelete(' + a.id + ', \'' + a.pet_name.replace(/'/g, "") + '\')">🗑️</button>' +
        '</div>' +
      '</td>' +
    '</tr>';
  }).join("");
}

document.querySelectorAll(".pill:not(.report-pill)").forEach(function (btn) {
  btn.addEventListener("click", function () {
    document.querySelectorAll(".pill:not(.report-pill)").forEach(function (b) { b.classList.remove("active"); });
    btn.classList.add("active");
    currentStatusFilter = btn.dataset.status;
    loadAppointments();
  });
});

searchInput.addEventListener("input", renderTable);

async function handleStatusChange(id, newStatus, statusSelect) {
  const appointment = allAppointments.find(function (item) { return item.id === id; });

  try {
    const res = await fetch(API_BASE + "/appointments/" + id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus })
    });

    if (!res.ok) {
      const errData = await res.json().catch(function () { return {}; });
      throw new Error(getErrorMessage(errData, "No se pudo actualizar el estado (HTTP " + res.status + ")."));
    }

    showAlert("Estado de la cita #" + id + " actualizado a " + newStatus + ".", "success");
    await loadAppointments();
  } catch (err) {
    if (appointment && statusSelect) {
      statusSelect.value = appointment.status;
    }
    showAlert(err.message, "error");
  }
}

function openDetail(id) {
  const appt = allAppointments.find(function (a) { return a.id === id; });
  if (!appt) return;

  document.getElementById("detail-id").textContent = "#" + appt.id;
  const detailBody = document.getElementById("detail-body");
  detailBody.innerHTML =
    "<p><strong>Mascota:</strong> " + appt.pet_name + "</p>" +
    "<p><strong>Dueño:</strong> " + appt.owner_name + "</p>" +
    "<p><strong>Veterinario:</strong> " + appt.veterinarian_name + " (" + appt.specialty_name + ")</p>" +
    "<p><strong>Fecha y hora:</strong> " + formatDateTime(appt.scheduled_at) + "</p>" +
    "<p><strong>Estado:</strong> " + appt.status + "</p>" +
    "<p><strong>Motivo:</strong> " + appt.reason + "</p>" +
    "<p><strong>Notas clínicas:</strong> " + (appt.notes || "Sin notas adicionales.") + "</p>";

  const servicesHeading = document.createElement("p");
  const servicesLabel = document.createElement("strong");
  servicesLabel.textContent = "Servicios:";
  servicesHeading.appendChild(servicesLabel);
  detailBody.appendChild(servicesHeading);

  const services = appt.services || [];
  if (services.length === 0) {
    const emptyServices = document.createElement("p");
    emptyServices.textContent = "Sin servicios asociados.";
    detailBody.appendChild(emptyServices);
  } else {
    const serviceList = document.createElement("ul");
    const total = services.reduce(function (sum, service) {
      const lineTotal = Number(service.unit_price) * service.quantity;
      const item = document.createElement("li");
      item.textContent = service.name + " × " + service.quantity + " — " + formatCurrency(lineTotal);
      serviceList.appendChild(item);
      return sum + lineTotal;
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

function startEdit(id) {
  const appt = allAppointments.find(function (a) { return a.id === id; });
  if (!appt) return;

  resetForm();
  document.getElementById("form-title").textContent = "Editar Cita #" + appt.id;
  document.getElementById("appointment-id").value = appt.id;
  document.getElementById("pet-select").value = appt.pet_id;
  document.getElementById("vet-select").value = appt.veterinarian_id;
  document.getElementById("reason-input").value = appt.reason;
  const statusSelect = document.getElementById("status-select");
  statusSelect.disabled = false;
  statusSelect.value = appt.status;
  document.getElementById("notes-input").value = appt.notes || "";
  selectAppointmentServices(appt.services || []);
  if (appt.scheduled_at) {
    document.getElementById("scheduled-at").value = appt.scheduled_at.slice(0, 16);
  }
  document.getElementById("scheduled-at").min = "";
  openFormModal();
}

function resetForm() {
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

document.getElementById("appointment-form").addEventListener("submit", async function (e) {
  e.preventDefault();

  const id = document.getElementById("appointment-id").value;
  const petId = Number(document.getElementById("pet-select").value);
  const vetId = Number(document.getElementById("vet-select").value);
  const scheduledAt = document.getElementById("scheduled-at").value;
  const reason = document.getElementById("reason-input").value.trim();
  const status = id ? document.getElementById("status-select").value : "Programada";
  const notes = document.getElementById("notes-input").value.trim();
  const services = getSelectedServices();

  if (!petId || !vetId || !scheduledAt || !reason) {
    showAlert("Por favor completa todos los campos obligatorios (*).", "error");
    return;
  }

  if (!id && new Date(scheduledAt).getTime() <= Date.now()) {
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
    pet_id: petId,
    veterinarian_id: vetId,
    scheduled_at: scheduledAt,
    reason: reason,
    status: status,
    notes: notes || null,
    services: services
};
try {
const url = id ? API_BASE + "/appointments/" + id : API_BASE + "/appointments";
const method = id ? "PATCH" : "POST";
const res = await fetch(url, {
method: method,
headers: { "Content-Type": "application/json" },
body: JSON.stringify(payload)
});
if (!res.ok) {
const errData = await res.json().catch(function () { return {}; });
throw new Error(getErrorMessage(errData, "No se pudo guardar la cita (HTTP " + res.status + ")."));
}
showAlert(id ? "Cita #" + id + " actualizada correctamente." : "Cita creada exitosamente.", "success");
if (!id) {
  currentStatusFilter = "";
  searchInput.value = "";
  document.querySelectorAll(".pill:not(.report-pill)").forEach(function (button) {
    button.classList.toggle("active", button.dataset.status === "");
  });
}
closeFormModal();
loadAppointments();
} catch (err) {
showAlert(err.message, "error");
}
});
function askDelete(id, petName) {
pendingDeleteId = id;
document.getElementById("delete-text").textContent =
"¿Estás segura de que deseas eliminar la cita #" + id + " de " + petName + "? Esta acción no se puede deshacer.";
document.getElementById("delete-modal").classList.remove("hidden");
}
document.getElementById("delete-cancel").addEventListener("click", function () {
pendingDeleteId = null;
document.getElementById("delete-modal").classList.add("hidden");
});
document.getElementById("delete-confirm").addEventListener("click", async function () {
if (!pendingDeleteId) return;
const id = pendingDeleteId;
document.getElementById("delete-modal").classList.add("hidden");
try {
const res = await fetch(API_BASE + "/appointments/" + id, {
method: "DELETE"
});
if (!res.ok) {
const errData = await res.json().catch(function () { return {}; });
throw new Error(getErrorMessage(errData, "No se pudo eliminar la cita (HTTP " + res.status + ")."));
}
showAlert("Cita #" + id + " eliminada correctamente.", "success");
loadAppointments();
} catch (err) {
showAlert(err.message, "error");
} finally {
pendingDeleteId = null;
}
});
document.querySelectorAll(".nav-tab").forEach(function (tab) {
tab.addEventListener("click", function () {
document.querySelectorAll(".nav-tab").forEach(function (t) { t.classList.remove("active"); });
tab.classList.add("active");
const view = tab.dataset.view;
document.getElementById("view-citas").classList.toggle("hidden", view !== "citas");
document.getElementById("view-reportes").classList.toggle("hidden", view !== "reportes");
});
});
loadAppointments();

/* ---------- Reportes ---------- */
let reportData = null;
let currentReport = "agenda";

const REPORTS = {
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
  const report = REPORTS[currentReport];
  const rows = reportData[currentReport];
  document.getElementById("report-description").textContent = report.description;
  document.getElementById("demand-filter").classList.toggle("hidden", currentReport !== "high_demand");

  const chart = document.getElementById("report-chart");
  chart.innerHTML = "";
  if (currentReport === "by_veterinarian") {
    const max = Math.max(1, ...rows.map(function (r) { return r.total; }));
    rows.forEach(function (r) {
      const line = addElement(chart, "div", undefined, "bar-row");
      addElement(line, "span", r.veterinarian_name);
      const track = addElement(line, "div", undefined, "bar-track");
      addElement(track, "div", undefined, "bar").style.width = (r.total / max * 90) + "%";
      addElement(track, "strong", r.total);
    });
  }

  const table = document.getElementById("report-table");
  table.innerHTML = "";
  const header = addElement(table, "tr");
  report.columns.forEach(function (column) { addElement(header, "th", column[1]); });
  rows.forEach(function (row) {
    const tr = addElement(table, "tr");
    report.columns.forEach(function (column) {
      const value = row[column[0]];
      addElement(tr, "td", column[0] === "scheduled_at" ? formatDateTime(value) : value);
    });
  });
  if (rows.length === 0) {
    const cell = addElement(addElement(table, "tr"), "td", "No hay datos para este reporte.", "empty-state");
    cell.colSpan = report.columns.length;
  }
}

async function loadReports() {
  const min = Math.max(0, parseInt(document.getElementById("min-appointments").value, 10) || 0);
  try {
    const res = await fetch(API_BASE + "/reports?min_appointments=" + min);
    if (!res.ok) throw new Error("No se pudieron cargar los reportes (HTTP " + res.status + ").");
    reportData = await res.json();
    const vets = reportData.by_veterinarian;
    document.getElementById("report-total").textContent =
      vets.reduce(function (sum, v) { return sum + v.total; }, 0);
    document.getElementById("report-no-visits").textContent = reportData.pets_without_appointments.length;
    document.getElementById("report-top-vet").textContent =
      vets.length && vets[0].total ? vets[0].veterinarian_name : "—";
    renderReport();
  } catch (err) {
    showAlert(err.message, "error");
  }
}

document.querySelectorAll(".report-pill").forEach(function (button) {
  button.addEventListener("click", function () {
    document.querySelectorAll(".report-pill").forEach(function (b) { b.classList.remove("active"); });
    button.classList.add("active");
    currentReport = button.dataset.report;
    renderReport();
  });
});
document.getElementById("min-appointments").addEventListener("change", loadReports);
document.querySelector('.nav-tab[data-view="reportes"]').addEventListener("click", loadReports);
