import { initAnalytics } from "./analytics-admin.js?v=20261205c";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const defaultConfig = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  maxUnits: 8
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

const DEFAULT_MAP_CENTER = [39.5, -98.35];
const DEFAULT_MAP_ZOOM = 4;

const state = {
  session: null,
  isAdmin: false,
  customers: [],
  requests: [],
  cancellations: [],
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
  fullName: $("#adminFullName"),
  customerEmail: $("#adminCustomerEmail"),
  phone: $("#adminPhone"),
  dateOfBirth: $("#adminDateOfBirth"),
  unitQuantity: $("#adminUnitQuantity"),
  addressLine1: $("#adminAddressLine1"),
  addressLine2: $("#adminAddressLine2"),
  city: $("#adminCity"),
  region: $("#adminRegion"),
  postalCode: $("#adminPostalCode"),
  installNotes: $("#adminInstallNotes"),
  serviceStatus: $("#adminServiceStatus"),
  adminNotes: $("#adminNotes"),
  openIdentityButton: $("#openIdentityButton"),
  syncSubscriptionButton: $("#syncSubscriptionButton"),
  remapCustomerButton: $("#remapCustomerButton"),
  requestsList: $("#requestsList"),
  cancelServiceForm: $("#adminCancelServiceForm"),
  cancellationReason: $("#adminCancellationReason"),
  customerCancellationReason: $("#customerCancellationReason"),
  geocodeButton: $("#geocodeButton"),
  mapStatus: $("#mapStatus"),
  toast: $("#adminToast")
};

const analytics = initAnalytics(supabase, { toast: showToast });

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

function billingStatus(customer) {
  if (!customer.subscription_status) return "Not synced — use Sync from Stripe";
  if (customer.subscription_status === "not_started") return "No rental subscription found";
  return formatStatus(customer.subscription_status);
}

function serviceStage(status) {
  if (status === "ended") return "Previous customer";
  return !status || status === "lead" ? "Not scheduled" : formatStatus(status);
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

function maxUnits() {
  const parsed = Number.parseInt(String(config.maxUnits || "8"), 10);
  if (!Number.isFinite(parsed)) return 8;
  return Math.min(Math.max(parsed, 1), 8);
}

function clampUnits(value) {
  const parsed = Number.parseInt(String(value || "1"), 10);
  if (Number.isNaN(parsed)) return 1;
  return Math.min(Math.max(parsed, 1), maxUnits());
}

function populateUnitOptions() {
  elements.unitQuantity.innerHTML = "";

  for (let units = 1; units <= maxUnits(); units += 1) {
    const option = document.createElement("option");
    option.value = String(units);
    option.textContent = `${units} A/C unit${units === 1 ? "" : "s"}`;
    elements.unitQuantity.append(option);
  }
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

function hasAddress(customer) {
  return Boolean(fullAddress(customer));
}

function hasCoordinates(customer) {
  const latitude = Number(customer.latitude);
  const longitude = Number(customer.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude);
}

function formatCoordinates(customer) {
  if (!hasCoordinates(customer)) return "";
  return `${Number(customer.latitude).toFixed(5)}, ${Number(customer.longitude).toFixed(5)}`;
}

function formatGeocodePrecision(value) {
  const precision = String(value || "unknown");
  if (precision === "address") return "Address match";
  if (precision === "street") return "Street match";
  if (precision === "city") return "Approximate city match";
  if (precision === "postal") return "Approximate ZIP match";
  return "Map match";
}

function selectedCustomer() {
  return state.customers.find((customer) => customer.id === state.selectedCustomerId) || null;
}

function adminPayloadFromForm(customer) {
  return {
    customerId: customer.id,
    full_name: elements.fullName.value.trim(),
    email: elements.customerEmail.value.trim(),
    phone: elements.phone.value.trim(),
    date_of_birth: elements.dateOfBirth.value || null,
    unit_quantity: clampUnits(elements.unitQuantity.value),
    address_line1: elements.addressLine1.value.trim(),
    address_line2: elements.addressLine2.value.trim() || null,
    city: elements.city.value.trim(),
    region: elements.region.value.trim().toUpperCase(),
    postal_code: elements.postalCode.value.trim(),
    install_notes: elements.installNotes.value.trim() || null,
    service_status: elements.serviceStatus.value,
    admin_notes: elements.adminNotes.value.trim() || null
  };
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
          <td><span class="status-chip">${escapeHtml(billingStatus(customer))}</span></td>
          <td><span class="status-chip service">${escapeHtml(serviceStage(customer.service_status))}</span></td>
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
    elements.cancelServiceForm.hidden = true;
    elements.openIdentityButton.disabled = true;
    elements.remapCustomerButton.disabled = true;
    return;
  }

  elements.detailTitle.textContent = customer.full_name || "Customer";
  elements.openIdentityButton.disabled = !customer.id_document_path;
  elements.remapCustomerButton.disabled = !hasAddress(customer);
  elements.fullName.value = customer.full_name || "";
  elements.customerEmail.value = customer.email || "";
  elements.phone.value = customer.phone || "";
  elements.dateOfBirth.value = customer.date_of_birth || "";
  elements.unitQuantity.value = String(clampUnits(customer.unit_quantity || 1));
  elements.addressLine1.value = customer.address_line1 || "";
  elements.addressLine2.value = customer.address_line2 || "";
  elements.city.value = customer.city || "";
  elements.region.value = customer.region || "";
  elements.postalCode.value = customer.postal_code || "";
  elements.installNotes.value = customer.install_notes || "";
  elements.serviceStatus.value = customer.service_status || "lead";
  elements.adminNotes.value = customer.admin_notes || "";
  elements.customerForm.hidden = false;
  elements.cancelServiceForm.hidden = !customer.stripe_subscription_id ||
    state.cancellations.some((entry) => entry.stripe_subscription_id === customer.stripe_subscription_id);
  elements.cancellationReason.value = "";
  const request = state.requests.find((entry) => entry.user_id === customer.id && ["pending", "reviewed", "approved"].includes(entry.status));
  elements.customerCancellationReason.textContent = request
    ? `Customer's request reason: ${request.reason || "No reason provided."}${request.preferred_end_date ? ` Requested end date: ${request.preferred_end_date}.` : ""}`
    : "No open customer cancellation request. You can still cancel service here.";
  const history = state.cancellations.filter((entry) => entry.user_id === customer.id);
  const mapPin = hasCoordinates(customer)
    ? `${formatCoordinates(customer)} (${formatGeocodePrecision(customer.geocode_precision)})`
    : hasAddress(customer)
      ? "Not mapped yet"
      : "No address saved";
  elements.customerDetail.innerHTML = `
    <dl>
      <div><dt>Email</dt><dd>${escapeHtml(customer.email || "Not saved")}</dd></div>
      <div><dt>Phone</dt><dd>${escapeHtml(customer.phone || "Not saved")}</dd></div>
      <div><dt>Date of birth</dt><dd>${escapeHtml(customer.date_of_birth || "Not saved")}</dd></div>
      <div><dt>Address</dt><dd>${escapeHtml(fullAddress(customer) || "Not saved")}</dd></div>
      <div><dt>Map pin</dt><dd>${escapeHtml(mapPin)}</dd></div>
      <div><dt>Units</dt><dd>${escapeHtml(customer.unit_quantity || 1)}</dd></div>
      <div><dt>Stripe billing (synced)</dt><dd>${escapeHtml(billingStatus(customer))}</dd></div>
      <div><dt>${customer.subscription_status === "canceled" ? "Billing ended" : "Renewal date"}</dt><dd>${escapeHtml(formatDate(customer.subscription_status === "canceled" ? history.find((entry) => entry.stripe_subscription_id === customer.stripe_subscription_id)?.ended_at || customer.current_period_end : customer.current_period_end))}</dd></div>
    </dl>
    ${history.length ? `<h3>Cancellation history</h3>${history.map((entry) => `
      <p><strong>${escapeHtml(formatDate(entry.ended_at))}</strong>: ${escapeHtml(entry.reason || "No reason provided.")}</p>
      ${entry.customer_reason && entry.customer_reason !== entry.reason ? `<p>Customer's note: ${escapeHtml(entry.customer_reason)}</p>` : ""}
    `).join("")}` : ""}
  `;
}

function renderRequests() {
  if (!state.requests.length) {
    elements.requestsList.innerHTML = '<div class="empty-state compact">No cancellation requests.</div>';
    return;
  }

  elements.requestsList.innerHTML = state.requests
    .map((request) => {
      const customer = state.customers.find((profile) => profile.id === request.user_id) || {};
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
          <p>Saving a request status does not stop Stripe billing. Select the customer and use Cancel service to end billing.</p>
          <button class="button button-secondary request-save-button" type="button">Save request</button>
        </article>
      `;
    })
    .join("");
}

function initMap() {
  if (state.map) return;

  if (!window.L) {
    elements.mapStatus.textContent = "The map library did not load. Refresh the page and check your connection.";
    return;
  }

  state.map = window.L.map("customerMap", {
    doubleClickZoom: true,
    dragging: true,
    scrollWheelZoom: true,
    touchZoom: true,
    wheelPxPerZoomLevel: 80,
    zoomControl: true
  }).setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);

  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    keepBuffer: 3,
    maxZoom: 19,
    subdomains: ["a", "b", "c"],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(state.map);

  invalidateMapSoon();
}

function invalidateMapSoon() {
  if (!state.map) return;

  [0, 80, 250, 700].forEach((delay) => {
    window.setTimeout(() => {
      if (state.map) {
        state.map.invalidateSize({ animate: false, pan: false });
      }
    }, delay);
  });
}

function renderMap() {
  if (!(state.session && state.isAdmin)) return;
  initMap();
  if (!state.map) return;
  invalidateMapSoon();

  state.markers.forEach((marker) => marker.remove());
  state.markers = [];

  const mappedCustomers = state.customers.filter(hasCoordinates);
  mappedCustomers.forEach((customer) => {
    const marker = window.L.marker([Number(customer.latitude), Number(customer.longitude)]).addTo(state.map);
    const precision = customer.geocode_precision
      ? `<br><small>${escapeHtml(formatGeocodePrecision(customer.geocode_precision))}</small>`
      : "";
    marker.bindPopup(`
      <strong>${escapeHtml(customer.full_name || "Customer")}</strong><br>
      ${escapeHtml(fullAddress(customer) || "")}<br>
      ${escapeHtml(customer.unit_quantity || 1)} A/C unit${customer.unit_quantity === 1 ? "" : "s"}${precision}
    `);
    state.markers.push(marker);
  });

  if (state.markers.length) {
    const group = window.L.featureGroup(state.markers);
    state.map.fitBounds(group.getBounds().pad(0.18), {
      maxZoom: 14
    });
  } else {
    state.map.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
  }

  const withAddresses = state.customers.filter(hasAddress).length;
  const needGeocoding = state.customers.filter((customer) => hasAddress(customer) && !hasCoordinates(customer)).length;
  const approximate = mappedCustomers.filter((customer) => ["city", "postal"].includes(customer.geocode_precision)).length;
  const withoutAddresses = state.customers.length - withAddresses;
  const addressCopy = needGeocoding === 1 ? "address needs mapping" : "addresses need mapping";
  const approximateCopy = approximate ? ` ${approximate} approximate.` : "";
  const noAddressCopy = withoutAddresses ? ` ${withoutAddresses} customer${withoutAddresses === 1 ? "" : "s"} have no saved address.` : "";
  elements.mapStatus.textContent = `${mappedCustomers.length} mapped.${approximateCopy} ${needGeocoding} ${addressCopy}.${noAddressCopy}`;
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
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  state.requests = data || [];
}

async function loadCancellations() {
  const { data, error } = await supabase.from("service_cancellations").select("*").order("ended_at", { ascending: false });
  if (error) throw error;
  state.cancellations = data || [];
}

async function loadAdminData() {
  if (!requireSupabase()) return;
  await checkAdminAccess();

  if (!state.isAdmin) {
    renderAll();
    showToast("This account is not listed in admin_users.", "warning");
    return;
  }

  await loadCustomers();
  await loadRequests();
  await loadCancellations();
  renderAll();
  await analytics.load(state.customers);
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
    analytics.reset();
    state.session = null;
    state.isAdmin = false;
    state.customers = [];
    state.requests = [];
    state.cancellations = [];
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
    const { error } = await supabase.functions.invoke("admin-update-customer", {
      body: adminPayloadFromForm(customer)
    });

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

async function geocodeCustomers(options = {}) {
  setBusy(true);
  try {
    const body = options.customerId
      ? {
          customerId: options.customerId
        }
      : {
          limit: 10
        };
    elements.mapStatus.textContent = options.customerId
      ? "Remapping the selected customer address..."
      : "Mapping up to 10 saved addresses...";
    const { data, error } = await supabase.functions.invoke("geocode-customers", {
      body
    });

    if (error) throw error;
    const updated = data?.updated || 0;
    const checked = data?.checked || 0;
    const tone = updated ? "success" : "warning";
    showToast(`Mapped ${updated} of ${checked} checked address${checked === 1 ? "" : "es"}.`, tone);
    await loadCustomers();
    renderAll();
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function remapSelectedCustomer() {
  const customer = selectedCustomer();
  if (!customer) return;
  if (!hasAddress(customer)) {
    showToast("This customer does not have an address to map.", "warning");
    return;
  }

  await geocodeCustomers({
    customerId: customer.id
  });
}

async function syncSelectedSubscription() {
  const customer = selectedCustomer();
  if (!customer || !requireSupabase()) return;
  setBusy(true);
  try {
    const { error } = await supabase.functions.invoke("admin-sync-subscription", {
      body: { customerId: customer.id }
    });
    if (error) {
      let message = "Unable to sync billing. Please try again.";
      try {
        const details = await error.context?.json();
        if (typeof details?.error === "string") message = details.error;
      } catch { /* Network errors may not have JSON. */ }
      throw new Error(message);
    }
    await loadCustomers();
    renderAll();
    showToast("Billing refreshed from Stripe. Service stage was not changed.", "success");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function cancelSelectedService(event) {
  event.preventDefault();
  const customer = selectedCustomer();
  if (!customer?.stripe_subscription_id || !requireSupabase()) return;
  const reason = elements.cancellationReason.value.trim() || null;
  if (!window.confirm(`Cancel service for ${customer.full_name || customer.email}? This immediately stops the monthly Stripe subscription, ends service, and saves them as a previous customer. No automatic refund is issued.`)) return;
  setBusy(true);
  try {
    const { error } = await supabase.functions.invoke("admin-cancel-service", {
      body: { customerId: customer.id, subscriptionId: customer.stripe_subscription_id, reason }
    });
    if (error) {
      let message = "Unable to confirm cancellation. Refresh and retry; do not assume billing has stopped.";
      try {
        const details = await error.context?.json();
        if (typeof details?.error === "string") message = details.error;
      } catch { /* Network errors may not have JSON. */ }
      throw new Error(message);
    }
    await Promise.all([loadCustomers(), loadRequests(), loadCancellations()]);
    renderAll();
    showToast("Monthly billing stopped. Previous customer and cancellation history saved.", "success");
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
  elements.cancelServiceForm.addEventListener("submit", cancelSelectedService);
  elements.openIdentityButton.addEventListener("click", openIdentityDocument);
  elements.syncSubscriptionButton.addEventListener("click", syncSelectedSubscription);
  elements.remapCustomerButton.addEventListener("click", remapSelectedCustomer);
  elements.geocodeButton.addEventListener("click", geocodeCustomers);
  window.addEventListener("resize", invalidateMapSoon);
  document.querySelector('a[href="#map"]')?.addEventListener("click", invalidateMapSoon);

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
  populateUnitOptions();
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
