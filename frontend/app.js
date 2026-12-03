// En Render (o con uvicorn en el puerto 8000) el frontend lo sirve el mismo
// backend, así que basta la ruta relativa "/api". Si se abre el HTML como
// archivo o con Live Server, se apunta al backend local en el puerto 8000.
const IS_SEPARATE_LOCAL =
  location.protocol === "file:" ||
  ((location.hostname === "localhost" || location.hostname === "127.0.0.1") && location.port !== "8000");
const API_BASE = IS_SEPARATE_LOCAL ? "http://localhost:8000/api" : "/api";

let allAppointments = [];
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
    populateDropdownsFromData(data);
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

async function populateDropdownsFromData(appointments) {
  const petSelect = document.getElementById("pet-select");
  const vetSelect = document.getElementById("vet-select");

  try {
    const results = await Promise.all([
      fetch(API_BASE + "/pets"),
      fetch(API_BASE + "/veterinarians")
    ]);
    const petsRes = results[0];
    const vetsRes = results[1];

    if (petsRes.ok && vetsRes.ok) {
      const pets = await petsRes.json();
      const vets = await vetsRes.json();
      petSelect.innerHTML = '<option value="">Selecciona una mascota...</option>' +
        pets.map(function (p) {
          return '<option value="' + p.id + '">' + p.name + ' (' + (p.owner_name || "") + ')</option>';
        }).join("");
      vetSelect.innerHTML = '<option value="">Selecciona un veterinario...</option>' +
        vets.map(function (v) {
          return '<option value="' + v.id + '">' + v.name + ' · ' + (v.specialty_name || "") + '</option>';
        }).join("");
      return;
    }
  } catch (e) {}

  if (petSelect.options.length <= 1) {
    const uniquePets = Array.from(new Set(appointments.map(function (a) {
      return a.pet_name + " (" + a.owner_name + ")";
    })));
    petSelect.innerHTML = '<option value="">Selecciona una mascota...</option>' +
      uniquePets.map(function (label, idx) {
        return '<option value="' + (idx + 1) + '">' + label + '</option>';
      }).join("");
  }

  if (vetSelect.options.length <= 1) {
    const uniqueVets = Array.from(new Set(appointments.map(function (a) {
      return a.veterinarian_name + " · " + a.specialty_name;
    })));
    vetSelect.innerHTML = '<option value="">Selecciona un veterinario...</option>' +
      uniqueVets.map(function (label, idx) {
        return '<option value="' + (idx + 1) + '">' + label + '</option>';
      }).join("");
  }
}

function renderTable() {
  const query = searchInput.value.trim().toLowerCase();
  const filtered = allAppointments.filter(function (a) {
    return (
      a.pet_name.toLowerCase().includes(query) ||
      a.owner_name.toLowerCase().includes(query) ||
      a.veterinarian_name.toLowerCase().includes(query) ||
      a.reason.toLowerCase().includes(query)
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
        '<select class="status-select status-' + a.status + '" onchange="handleStatusChange(' + a.id + ', this.value)">' +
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

document.querySelectorAll(".pill").forEach(function (btn) {
  btn.addEventListener("click", function () {
    document.querySelectorAll(".pill").forEach(function (b) { b.classList.remove("active"); });
    btn.classList.add("active");
    currentStatusFilter = btn.dataset.status;
    loadAppointments();
  });
});

searchInput.addEventListener("input", renderTable);

async function handleStatusChange(id, newStatus) {
  try {
    const res = await fetch(API_BASE + "/appointments/" + id + "/status", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: newStatus })
    });

    if (!res.ok) {
      const errData = await res.json().catch(function () { return {}; });
      throw new Error(errData.detail || "Ruta PATCH /api/appointments/" + id + "/status aún no implementada en el backend (HTTP " + res.status + ").");
    }

    showAlert("Estado de la cita #" + id + " actualizado a " + newStatus + ".", "success");
    loadAppointments();
  } catch (err) {
    showAlert(err.message, "error");
    loadAppointments();
  }
}

function openDetail(id) {
  const appt = allAppointments.find(function (a) { return a.id === id; });
  if (!appt) return;

  document.getElementById("detail-id").textContent = "#" + appt.id;
  document.getElementById("detail-body").innerHTML =
    "<p><strong>Mascota:</strong> " + appt.pet_name + "</p>" +
    "<p><strong>Dueño:</strong> " + appt.owner_name + "</p>" +
    "<p><strong>Veterinario:</strong> " + appt.veterinarian_name + " (" + appt.specialty_name + ")</p>" +
    "<p><strong>Fecha y hora:</strong> " + formatDateTime(appt.scheduled_at) + "</p>" +
    "<p><strong>Estado:</strong> " + appt.status + "</p>" +
    "<p><strong>Motivo:</strong> " + appt.reason + "</p>" +
    "<p><strong>Notas clínicas:</strong> " + (appt.notes || "Sin notas adicionales.") + "</p>";
  document.getElementById("detail-modal").classList.remove("hidden");
}

document.getElementById("detail-close").addEventListener("click", function () {
  document.getElementById("detail-modal").classList.add("hidden");
});

function startEdit(id) {
  const appt = allAppointments.find(function (a) { return a.id === id; });
  if (!appt) return;

  document.getElementById("form-title").textContent = "Editar Cita #" + appt.id;
  document.getElementById("appointment-id").value = appt.id;
  document.getElementById("reason-input").value = appt.reason;
  document.getElementById("status-select").value = appt.status;
  document.getElementById("notes-input").value = appt.notes || "";
  if (appt.scheduled_at) {
    document.getElementById("scheduled-at").value = appt.scheduled_at.slice(0, 16);
  }
  document.getElementById("form-panel").scrollIntoView({ behavior: "smooth" });
}

function resetForm() {
  document.getElementById("form-title").textContent = "Nueva Cita";
  document.getElementById("appointment-form").reset();
  document.getElementById("appointment-id").value = "";
}

document.getElementById("btn-reset-form").addEventListener("click", resetForm);
document.getElementById("btn-nueva-cita").addEventListener("click", function () {
  resetForm();
  document.getElementById("pet-select").focus();
});

document.getElementById("appointment-form").addEventListener("submit", async function (e) {
  e.preventDefault();

  const id = document.getElementById("appointment-id").value;
  const petId = Number(document.getElementById("pet-select").value);
  const vetId = Number(document.getElementById("vet-select").value);
  const scheduledAt = document.getElementById("scheduled-at").value;
  const reason = document.getElementById("reason-input").value.trim();
  const status = document.getElementById("status-select").value;
  const notes = document.getElementById("notes-input").value.trim();

  if (!petId || !vetId || !scheduledAt || !reason) {
    showAlert("Por favor completa todos los campos obligatorios (*).", "error");
    return;
  }

  const payload = {
    pet_id: petId,
    veterinarian_id: vetId,
    scheduled_at: scheduledAt,
    reason: reason,
    status: status,
notes: notes || null
};
try {
const url = id ? API_BASE + "/appointments/" + id : API_BASE + "/appointments";
const method = id ? "PUT" : "POST";
const res = await fetch(url, {
method: method,
headers: { "Content-Type": "application/json" },
body: JSON.stringify(payload)
});
if (!res.ok) {
const errData = await res.json().catch(function () { return {}; });
throw new Error(errData.detail || "Error al guardar (HTTP " + res.status + "). Verifica que " + method + " esté implementado en el backend.");
}
showAlert(id ? "Cita #" + id + " actualizada correctamente." : "Cita creada exitosamente.", "success");
resetForm();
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
throw new Error(errData.detail || "No se pudo eliminar (HTTP " + res.status + "). Verifica DELETE en el backend.");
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
