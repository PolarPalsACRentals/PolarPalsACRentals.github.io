import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const defaultConfig = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};

const config = { ...defaultConfig, ...(window.POLAR_PALS_CONFIG || {}) };
const hasLiveConfig =
  config.supabaseUrl &&
  config.supabaseAnonKey &&
  !config.supabaseUrl.includes("YOUR_PROJECT_REF") &&
  !config.supabaseAnonKey.includes("YOUR_SUPABASE_ANON_KEY");

const supabase = hasLiveConfig
  ? createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;

const state = {
  session: null,
  isAdmin: false,
  customers: [],
  requests: [],
  selectedCustomerId: null,
  map: null,
  markers: []
};

const $ = (selector) => document.querySelector(selector);

const elements = {
  setupBanner: $("#adminSetupBanner"),
  signInForm: $("#adminSignInForm"),
  signOutButton: $("#adminSignOutButton"),
  gate: $("#adminGate"),
  app: $("#adminApp"),
  totalCustomers: $("#totalCustomers"),
  activeSubscriptions: $("#activeSubscriptions"),
  openRequests: $("#openRequests"),
  refreshButton: $("#refreshAdminButton"),
  customersTableBody: $("#customersTableBody"),
  customerSearch: $("#customerSearch"),
  statusFilter: $("#statusFilter"),
  detailTitle: $("#detail-title"),
  customerDetail: $("#customerDetail"),
  customerForm: $("#adminCustomerForm"),
  serviceStatus: $("#adminServiceStatus"),
  adminNotes: $("#adminNotes"),
  openIdentityButton: $("#openIdentityButton"),
  requestsList: $("#requestsList"),
  geocodeButton: $("#geocodeButton"),
  mapStatus: $("#mapStatus"),
  toast: $("#adminToast")
};

function showToast(message, tone = "info") {
  elements.toast.textContent = message;
  elements.toast.dataset.tone = tone;
  elements.toast.classList.add("visible");
  window.clearTimeout(showToast.timeout);
  showToast.timeout = window.setTimeout(() => {
    elements.toast.classList.remove("visible");
  }, 5200);
}

function setBusy(isBusy) {
  document.querySelectorAll("button").forEach((button) => {
    button.disabled = isBusy;
  });
}

function requireSupabase() {
  if (!supabase) {
    showToast("Add Supabase values in config.js before using the admin dashboard.", "warning");
    return false;
  }
  return true;
}

function formatStatus(status) {
  return String(status || "unknown").replace(/_/g, " ");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(value) {
  if (!value) return "None";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}

function fullAddress(customer) {
  return [
    customer.address_line1,
    customer.address_line2,
    customer.city,
    customer.region,
    customer.postal_code
  ]
    .filter(Boolean)
    .join(", ");
}

function selectedCustomer() {
  return state.customers.find((customer) => customer.id === state.selectedCustomerId) || null;
}

function renderShell() {
  elements.setupBanner.hidden = hasLiveConfig;
  elements.signOutButton.hidden = !state.session;
  elements.gate.hidden = Boolean(state.session && state.isAdmin);
  elements.app.hidden = !(state.session && state.isAdmin);
}

function filteredCustomers() {
  const search = elements.customerSearch.value.trim().toLowerCase();
  const status = elements.statusFilter.value;

  return state.customers.filter((customer) => {
    const matchesStatus = !status || customer.service_status === status;
    const haystack = [
      customer.full_name,
      customer.email,
      customer.phone,
      fullAddress(customer),
      customer.subscription_status,
      customer.service_status
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return matchesStatus && (!search || haystack.includes(search));
  });
}

function renderStats() {
  const activeStatuses = ["active", "trialing", "past_due"];
  const openRequestStatuses = ["pending", "reviewed", "approved"];

  elements.totalCustomers.textContent = String(state.customers.length);
  elements.activeSubscriptions.textContent = String(
    state.customers.filter((customer) => activeStatuses.includes(customer.subscription_status)).length
  );
  elements.openRequests.textContent = String(
    state.requests.filter((request) => openRequestStatuses.includes(request.status)).length
  );
}

function renderCustomers() {
  const rows = filteredCustomers();
  elements.customersTableBody.innerHTML = rows
    .map((customer) => {
      const selected = customer.id === state.selectedCustomerId ? " selected" : "";
      return `
        <tr class="admin-table-row${selected}" data-customer-id="${customer.id}">
          <td>
            <strong>${escapeHtml(customer.full_name || "Unnamed customer")}</strong>
            <span>${escapeHtml(customer.email || "")}</span>
            <small>${escapeHtml(fullAddress(customer) || "No address")}</small>
          </td>
          <td>${escapeHtml(customer.unit_quantity || 1)}</td>
          <td><span class="status-chip">${escapeHtml(formatStatus(customer.subscription_status || "not started"))}</span></td>
          <td><span class="status-chip service">${escapeHtml(formatStatus(customer.service_status))}</span></td>
        </tr>
      `;
    })
    .join("");
}

function renderSelectedCustomer() {
  const customer = selectedCustomer();

  if (!customer) {
    elements.detailTitle.textContent = "Customer";
    elements.customerDetail.textContent = "Select a customer.";
    elements.customerForm.hidden = true;
    elements.openIdentityButton.disabled = true;
    return;
  }

  elements.detailTitle.textContent = customer.full_name || "Customer";
  elements.openIdentityButton.disabled = !customer.id_document_path;
  elements.serviceStatus.value = customer.service_status || "lead";
  elements.adminNotes.value = customer.admin_notes || "";
  elements.customerForm.hidden = false;
  elements.customerDetail.innerHTML = `
    <dl>
      <div><dt>Email</dt><dd>${escapeHtml(customer.email || "Not saved")}</dd></div>
      <div><dt>Phone</dt><dd>${escapeHtml(customer.phone || "Not saved")}</dd></div>
      <div><dt>Date of birth</dt><dd>${escapeHtml(customer.date_of_birth || "Not saved")}</dd></div>
      <div><dt>Address</dt><dd>${escapeHtml(fullAddress(customer) || "Not saved")}</dd></div>
      <div><dt>Units</dt><dd>${escapeHtml(customer.unit_quantity || 1)}</dd></div>
      <div><dt>Subscription</dt><dd>${escapeHtml(formatStatus(customer.subscription_status || "not started"))}</dd></div>
      <div><dt>Renewal date</dt><dd>${escapeHtml(formatDate(customer.current_period_end))}</dd></div>
    </dl>
  `;
}

function renderRequests() {
  if (!state.requests.length) {
    elements.requestsList.innerHTML = '<div class="empty-state compact">No cancellation requests.</div>';
    return;
  }

  elements.requestsList.innerHTML = state.requests
    .map((request) => {
      const customer = request.customer_profiles || {};
      return `
        <article class="request-item" data-request-id="${request.id}">
          <div>
            <strong>${escapeHtml(customer.full_name || "Customer")}</strong>
            <span>${escapeHtml(customer.email || "")}</span>
            <small>${escapeHtml(formatDate(request.created_at))}${request.preferred_end_date ? ` | requested end ${escapeHtml(request.preferred_end_date)}` : ""}</small>
          </div>
          <p>${escapeHtml(request.reason || "No notes provided.")}</p>
          <label>
            Status
            <select class="request-status-select">
              ${["pending", "reviewed", "approved", "denied", "completed", "cancelled"]
                .map(
                  (status) =>
                    `<option value="${status}"${request.status === status ? " selected" : ""}>${escapeHtml(formatStatus(status))}</option>`
                )
                .join("")}
            </select>
          </label>
          <label>
            Admin notes
            <textarea class="request-notes" rows="2">${escapeHtml(request.admin_notes || "")}</textarea>
          </label>
          <button class="button button-secondary request-save-button" type="button">Save request</button>
        </article>
      `;
    })
    .join("");
}

function initMap() {
  if (state.map || !window.L) return;

  state.map = window.L.map("customerMap", {
    scrollWheelZoom: false
  }).setView([39.5, -98.35], 4);

  window.L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(state.map);
}

function renderMap() {
  if (!(state.session && state.isAdmin)) return;
  initMap();
  if (!state.map) return;
  window.setTimeout(() => state.map.invalidateSize(), 50);

  state.markers.forEach((marker) => marker.remove());
  state.markers = [];

  const mappedCustomers = state.customers.filter((customer) => customer.latitude && customer.longitude);
  mappedCustomers.forEach((customer) => {
    const marker = window.L.marker([Number(customer.latitude), Number(customer.longitude)]).addTo(state.map);
    marker.bindPopup(`
      <strong>${escapeHtml(customer.full_name || "Customer")}</strong><br>
      ${escapeHtml(fullAddress(customer) || "")}<br>
      ${escapeHtml(customer.unit_quantity || 1)} A/C unit${customer.unit_quantity === 1 ? "" : "s"}
    `);
    state.markers.push(marker);
  });

  if (state.markers.length) {
    const group = window.L.featureGroup(state.markers);
    state.map.fitBounds(group.getBounds().pad(0.18));
  }

  const missing = state.customers.length - mappedCustomers.length;
  elements.mapStatus.textContent = `${mappedCustomers.length} mapped, ${missing} missing coordinates.`;
}

function renderAll() {
  renderShell();
  renderStats();
  renderCustomers();
  renderSelectedCustomer();
  renderRequests();
  renderMap();
}

async function checkAdminAccess() {
  if (!state.session?.user) {
    state.isAdmin = false;
    return;
  }

  const { data, error } = await supabase
    .from("admin_users")
    .select("id")
    .eq("id", state.session.user.id)
    .maybeSingle();

  if (error) throw error;
  state.isAdmin = Boolean(data);
}

async function loadCustomers() {
  const { data, error } = await supabase
    .from("customer_profiles")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  state.customers = data || [];
  if (!state.selectedCustomerId && state.customers[0]) {
    state.selectedCustomerId = state.customers[0].id;
  }
}

async function loadRequests() {
  const { data, error } = await supabase
    .from("cancellation_requests")
    .select(
      "*, customer_profiles(full_name, email, phone, address_line1, address_line2, city, region, postal_code, unit_quantity, subscription_status, service_status)"
    )
    .order("created_at", { ascending: false });

  if (error) throw error;
  state.requests = data || [];
}

async function loadAdminData() {
  if (!requireSupabase()) return;
  await checkAdminAccess();

  if (!state.isAdmin) {
    renderAll();
    showToast("This account is not listed in admin_users.", "warning");
    return;
  }

  await Promise.all([loadCustomers(), loadRequests()]);
  renderAll();
}

async function signIn(event) {
  event.preventDefault();
  if (!requireSupabase()) return;

  setBusy(true);
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: $("#adminEmail").value.trim(),
      password: $("#adminPassword").value
    });
    if (error) throw error;
    state.session = data.session;
    await loadAdminData();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function signOut() {
  if (!requireSupabase()) return;

  setBusy(true);
  try {
    await supabase.auth.signOut();
    state.session = null;
    state.isAdmin = false;
    state.customers = [];
    state.requests = [];
    state.selectedCustomerId = null;
    renderAll();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function saveSelectedCustomer(event) {
  event.preventDefault();
  const customer = selectedCustomer();
  if (!customer) return;

  setBusy(true);
  try {
    const { error } = await supabase
      .from("customer_profiles")
      .update({
        service_status: elements.serviceStatus.value,
        admin_notes: elements.adminNotes.value.trim() || null
      })
      .eq("id", customer.id);

    if (error) throw error;
    showToast("Customer saved.", "success");
    await loadCustomers();
    renderAll();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function openIdentityDocument() {
  const customer = selectedCustomer();
  if (!customer?.id_document_path) return;

  setBusy(true);
  try {
    const { data, error } = await supabase.storage
      .from("identity-documents")
      .createSignedUrl(customer.id_document_path, 120);

    if (error) throw error;
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function saveRequest(button) {
  const item = button.closest(".request-item");
  if (!item) return;

  const requestId = item.dataset.requestId;
  const status = item.querySelector(".request-status-select").value;
  const notes = item.querySelector(".request-notes").value.trim() || null;

  setBusy(true);
  try {
    const { error } = await supabase
      .from("cancellation_requests")
      .update({
        status,
        admin_notes: notes
      })
      .eq("id", requestId);

    if (error) throw error;
    showToast("Cancellation request updated.", "success");
    await Promise.all([loadRequests(), loadCustomers()]);
    renderAll();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function geocodeCustomers() {
  setBusy(true);
  try {
    const { data, error } = await supabase.functions.invoke("geocode-customers", {
      body: {
        limit: 10
      }
    });

    if (error) throw error;
    showToast(`Geocoded ${data.updated} customer location${data.updated === 1 ? "" : "s"}.`, "success");
    await loadCustomers();
    renderAll();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

function bindEvents() {
  elements.signInForm.addEventListener("submit", signIn);
  elements.signOutButton.addEventListener("click", signOut);
  elements.refreshButton.addEventListener("click", async () => {
    setBusy(true);
    try {
      await loadAdminData();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  });

  elements.customerSearch.addEventListener("input", renderCustomers);
  elements.statusFilter.addEventListener("change", renderCustomers);
  elements.customerForm.addEventListener("submit", saveSelectedCustomer);
  elements.openIdentityButton.addEventListener("click", openIdentityDocument);
  elements.geocodeButton.addEventListener("click", geocodeCustomers);

  elements.customersTableBody.addEventListener("click", (event) => {
    const row = event.target.closest("[data-customer-id]");
    if (!row) return;
    state.selectedCustomerId = row.dataset.customerId;
    renderCustomers();
    renderSelectedCustomer();
  });

  elements.requestsList.addEventListener("click", (event) => {
    const button = event.target.closest(".request-save-button");
    if (!button) return;
    saveRequest(button);
  });
}

async function init() {
  bindEvents();
  renderShell();

  if (!supabase) {
    renderShell();
    return;
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    showToast(error.message, "error");
    return;
  }

  state.session = data.session;

  if (state.session) {
    await loadAdminData();
  } else {
    renderAll();
  }
}

init().catch((error) => {
  showToast(error.message, "error");
});
