import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const defaultConfig = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  authRedirectUrl: "",
  calendlyUrl: "",
  unitPriceLabel: "$129/mo per unit",
  unitPriceCents: 12900,
  contactLine: "Call or text 757-555-COOL",
  maxUnits: 8
};

const config = { ...defaultConfig, ...(window.POLAR_PALS_CONFIG || {}) };
const hasLiveConfig =
  config.supabaseUrl &&
  config.supabaseAnonKey &&
  !config.supabaseUrl.includes("YOUR_PROJECT_REF") &&
  !config.supabaseAnonKey.includes("YOUR_SUPABASE_ANON_KEY");

const hasCalendlyConfig =
  config.calendlyUrl &&
  !config.calendlyUrl.includes("YOUR_CALENDLY_USER") &&
  config.calendlyUrl.startsWith("https://calendly.com/");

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
  profile: null,
  cancellationRequests: [],
  loading: false,
  calendlyReady: false
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const elements = {
  setupBanner: $("#setupBanner"),
  signUpForm: $("#signUpForm"),
  signInForm: $("#signInForm"),
  profilePanel: $("#profilePanel"),
  profileForm: $("#profileForm"),
  signOutButton: $("#signOutButton"),
  saveProfileButton: $("#saveProfileButton"),
  checkoutButton: $("#checkoutButton"),
  portalButton: $("#portalButton"),
  quantityButton: $("#quantityButton"),
  cancellationForm: $("#cancellationForm"),
  cancellationButton: $("#cancellationButton"),
  cancellationStatus: $("#cancellationStatus"),
  unitQuantity: $("#unitQuantity"),
  dashboardQuantity: $("#dashboardQuantity"),
  authStatus: $("#authStatus"),
  summaryUnits: $("#summaryUnits"),
  summaryTotal: $("#summaryTotal"),
  toast: $("#toast"),
  calendlyWidget: $("#calendlyWidget"),
  calendlyFallbackLink: $("#calendlyFallbackLink")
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
  state.loading = isBusy;
  $$("button").forEach((button) => {
    button.disabled = isBusy || button.dataset.locked === "true";
  });
}

function formatCurrencyFromCents(cents) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(cents / 100);
}

function maxUnits() {
  const parsed = Number.parseInt(String(config.maxUnits || "8"), 10);
  if (!Number.isFinite(parsed)) return 8;
  return Math.min(Math.max(parsed, 1), 8);
}

function clampUnits(value) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return 1;
  return Math.min(Math.max(parsed, 1), maxUnits());
}

function populateUnitOptions() {
  [elements.unitQuantity, elements.dashboardQuantity].forEach((select) => {
    const current = clampUnits(select.value || 1);
    select.innerHTML = "";

    for (let units = 1; units <= maxUnits(); units += 1) {
      const option = document.createElement("option");
      option.value = String(units);
      option.textContent = `${units} A/C unit${units === 1 ? "" : "s"}`;
      select.append(option);
    }

    select.value = String(current);
  });
}

function updatePlanSummary() {
  const units = clampUnits(elements.unitQuantity.value || elements.dashboardQuantity.value || 1);
  elements.summaryUnits.textContent = String(units);
  elements.summaryTotal.textContent = `${formatCurrencyFromCents(units * config.unitPriceCents)}/mo`;
}

function applyConfigText() {
  $$("[data-config='unitPriceLabel']").forEach((node) => {
    node.textContent = config.unitPriceLabel;
  });
  $$("[data-config='contactLine']").forEach((node) => {
    node.textContent = config.contactLine;
  });
}

function requireSupabase() {
  if (!supabase) {
    showToast("Add Supabase values in config.js before using live accounts.", "warning");
    return false;
  }
  return true;
}

function currentAuthRedirectUrl() {
  return config.authRedirectUrl || `${window.location.origin}${window.location.pathname}`;
}

function renderAuthState() {
  const signedIn = Boolean(state.session?.user);
  elements.authStatus.textContent = signedIn ? "Signed in" : "Signed out";
  elements.authStatus.dataset.status = signedIn ? "active" : "idle";
  elements.profilePanel.classList.toggle("locked", !signedIn);
  elements.signOutButton.hidden = !signedIn;
  $("#customerEmail").textContent = signedIn ? state.session.user.email : "Signed out";

  elements.portalButton.dataset.locked = signedIn ? "false" : "true";
  elements.quantityButton.dataset.locked = signedIn ? "false" : "true";
  elements.checkoutButton.dataset.locked = signedIn ? "false" : "true";
  elements.cancellationButton.dataset.locked = signedIn ? "false" : "true";
}

function profilePayloadFromForm(idDocumentPath) {
  const currentUnits = hasManageableSubscription()
    ? state.profile?.unit_quantity || 1
    : clampUnits(elements.unitQuantity.value);

  return {
    email: state.session.user.email,
    full_name: $("#fullName").value.trim(),
    phone: $("#phone").value.trim(),
    date_of_birth: $("#dateOfBirth").value || null,
    address_line1: $("#addressLine1").value.trim(),
    address_line2: $("#addressLine2").value.trim() || null,
    city: $("#city").value.trim(),
    region: $("#region").value.trim().toUpperCase(),
    postal_code: $("#postalCode").value.trim(),
    unit_quantity: currentUnits,
    id_document_path: idDocumentPath || state.profile?.id_document_path || null,
    install_notes: $("#installNotes").value.trim() || null
  };
}

function fillProfileForm(profile) {
  $("#fullName").value = profile?.full_name || "";
  $("#phone").value = profile?.phone || "";
  $("#dateOfBirth").value = profile?.date_of_birth || "";
  $("#addressLine1").value = profile?.address_line1 || "";
  $("#addressLine2").value = profile?.address_line2 || "";
  $("#city").value = profile?.city || "";
  $("#region").value = profile?.region || "";
  $("#postalCode").value = profile?.postal_code || "";
  $("#installNotes").value = profile?.install_notes || "";
  elements.unitQuantity.value = profile?.unit_quantity || 1;
  elements.dashboardQuantity.value = profile?.unit_quantity || 1;
  $("#idUploadStatus").textContent = profile?.id_document_path ? "File saved" : "No file uploaded";
  updatePlanSummary();
}

function formatDate(seconds) {
  if (!seconds) return "Pending checkout";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(seconds));
}

function renderProfile() {
  const profile = state.profile;
  fillProfileForm(profile);

  $("#subscriptionStatus").textContent = profile?.subscription_status || "Not started";
  $("#currentUnits").textContent = String(profile?.unit_quantity || 1);
  $("#renewalDate").textContent = profile?.current_period_end
    ? formatDate(profile.current_period_end)
    : "Pending checkout";
  $("#customerAddress").textContent = profile?.address_line1
    ? `${profile.address_line1}, ${profile.city}, ${profile.region} ${profile.postal_code}`
    : "Not saved";
  $("#identityStatus").textContent = profile?.id_document_path ? "Saved" : "Required";

  const hasCustomer = Boolean(profile?.stripe_customer_id);
  const hasSubscription = hasManageableSubscription(profile);
  elements.portalButton.disabled = !hasCustomer;
  elements.portalButton.dataset.locked = hasCustomer ? "false" : "true";
  elements.quantityButton.disabled = !hasSubscription;
  elements.quantityButton.dataset.locked = hasSubscription ? "false" : "true";
  elements.cancellationButton.disabled = !hasSubscription || hasOpenCancellationRequest();
  elements.cancellationButton.dataset.locked =
    hasSubscription && !hasOpenCancellationRequest() ? "false" : "true";
  elements.checkoutButton.disabled = hasSubscription;
  elements.checkoutButton.dataset.locked = hasSubscription ? "true" : "false";
  elements.checkoutButton.textContent = hasSubscription ? "Subscription active" : "Start subscription";
}

function hasOpenCancellationRequest() {
  const openStatuses = ["pending", "reviewed", "approved"];
  return state.cancellationRequests.some((request) => openStatuses.includes(request.status));
}

function hasManageableSubscription(profile = state.profile) {
  if (!profile?.stripe_subscription_id) return false;
  const terminalStatuses = ["canceled", "unpaid", "incomplete_expired"];
  return !terminalStatuses.includes(profile.subscription_status || "");
}

async function loadProfile() {
  if (!requireSupabase() || !state.session?.user) return;

  const { data, error } = await supabase
    .from("customer_profiles")
    .select("*")
    .eq("id", state.session.user.id)
    .maybeSingle();

  if (error) throw error;
  state.profile = data;
  renderProfile();
}

function formatRequestStatus(status) {
  return String(status || "pending").replace(/_/g, " ");
}

function renderCancellationRequests() {
  const latest = state.cancellationRequests[0];
  const activeSubscription = hasManageableSubscription();

  if (!latest) {
    elements.cancellationStatus.textContent = activeSubscription
      ? "No cancellation requests"
      : "Available after subscription starts";
  } else {
    const created = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(new Date(latest.created_at));
    elements.cancellationStatus.textContent = `Latest request: ${formatRequestStatus(latest.status)} on ${created}`;
  }

  elements.cancellationButton.disabled = !activeSubscription || hasOpenCancellationRequest();
  elements.cancellationButton.dataset.locked =
    activeSubscription && !hasOpenCancellationRequest() ? "false" : "true";
}

async function loadCancellationRequests() {
  if (!requireSupabase() || !state.session?.user) return;

  const { data, error } = await supabase
    .from("cancellation_requests")
    .select("*")
    .eq("user_id", state.session.user.id)
    .order("created_at", { ascending: false })
    .limit(5);

  if (error) throw error;
  state.cancellationRequests = data || [];
  renderCancellationRequests();
}

function validateProfile(payload) {
  const required = [
    ["full_name", "full name"],
    ["phone", "phone number"],
    ["date_of_birth", "date of birth"],
    ["address_line1", "street address"],
    ["city", "city"],
    ["region", "state"],
    ["postal_code", "ZIP code"]
  ];

  const missing = required.find(([key]) => !payload[key]);
  if (missing) {
    throw new Error(`Please add your ${missing[1]}.`);
  }

  if (!payload.id_document_path) {
    throw new Error("Please upload a driver's license or identification document.");
  }
}

function safeFileName(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

async function uploadIdentityDocument() {
  const fileInput = $("#identityDocument");
  const file = fileInput.files?.[0];

  if (!file) return state.profile?.id_document_path || null;
  if (!state.session?.user) throw new Error("Please sign in before uploading identification.");

  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) throw new Error("Identification upload must be 10 MB or smaller.");

  const allowedTypes = ["image/png", "image/jpeg", "image/heic", "image/heif", "application/pdf"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Upload a PNG, JPG, HEIC, HEIF, or PDF identification file.");
  }

  const path = `${state.session.user.id}/${Date.now()}-${safeFileName(file.name)}`;
  const { error } = await supabase.storage.from("identity-documents").upload(path, file, {
    cacheControl: "3600",
    contentType: file.type,
    upsert: false
  });

  if (error) throw error;
  $("#idUploadStatus").textContent = "File saved";
  return path;
}

async function saveProfile({ silent = false } = {}) {
  if (!requireSupabase() || !state.session?.user) return null;

  const idDocumentPath = await uploadIdentityDocument();
  const payload = profilePayloadFromForm(idDocumentPath);
  validateProfile(payload);

  const { data, error } = await supabase
    .from("customer_profiles")
    .upsert({ id: state.session.user.id, ...payload }, { onConflict: "id" })
    .select()
    .single();

  if (error) throw error;
  state.profile = data;
  renderProfile();
  if (!silent) showToast("Profile saved.", "success");
  return data;
}

async function createCheckoutSession() {
  const profile = await saveProfile({ silent: true });
  if (!profile) return;

  const { data, error } = await supabase.functions.invoke("create-checkout-session", {
    body: {
      quantity: clampUnits(elements.unitQuantity.value),
      profile
    }
  });

  if (error) throw error;
  if (!data?.url) throw new Error("Stripe checkout did not return a URL.");
  window.location.assign(data.url);
}

async function openBillingPortal() {
  if (!requireSupabase()) return;

  const { data, error } = await supabase.functions.invoke("create-portal-session", {
    body: {}
  });

  if (error) {
    let message = "Unable to open billing. Please try again or contact Polar Pals for help.";
    try {
      const details = await error.context?.json();
      if (typeof details?.error === "string") message = details.error;
      else if (typeof details?.message === "string") message = details.message;
    } catch {
      // Gateway and network failures may not have a JSON response.
    }
    throw new Error(message);
  }
  if (!data?.url) throw new Error("Stripe portal did not return a URL.");
  window.location.assign(data.url);
}

async function updateSubscriptionQuantity() {
  if (!requireSupabase()) return;

  const quantity = clampUnits(elements.dashboardQuantity.value);
  const { data, error } = await supabase.functions.invoke("update-unit-quantity", {
    body: { quantity }
  });

  if (error) throw error;
  showToast(`Plan updated to ${data.quantity} A/C unit${data.quantity === 1 ? "" : "s"}.`, "success");
  await loadProfile();
}

async function requestCancellation(event) {
  event.preventDefault();
  if (!requireSupabase() || !state.session?.user) return;

  if (!hasManageableSubscription()) {
    throw new Error("A subscription is required before requesting cancellation.");
  }

  if (hasOpenCancellationRequest()) {
    throw new Error("You already have a cancellation request under review.");
  }

  const reason = $("#cancellationReason").value.trim() || null;
  const preferredEndDate = $("#preferredEndDate").value || null;

  const { error } = await supabase.from("cancellation_requests").insert({
    user_id: state.session.user.id,
    reason,
    preferred_end_date: preferredEndDate
  });

  if (error) throw error;

  $("#cancellationReason").value = "";
  $("#preferredEndDate").value = "";
  showToast("Cancellation request sent. Polar Pals will review it before ending service.", "success");
  await loadCancellationRequests();
  await loadProfile();
}

async function signUp(event) {
  event.preventDefault();
  if (!requireSupabase()) return;

  const email = $("#signupEmail").value.trim();
  const password = $("#signupPassword").value;
  setBusy(true);

  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: currentAuthRedirectUrl()
      }
    });
    if (error) throw error;

    if (data.session) {
      state.session = data.session;
      renderAuthState();
      await loadProfile();
      showToast("Account created. Add your rental details next.", "success");
    } else {
      showToast("Check your email to confirm your account, then sign in.", "success");
    }
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

async function signIn(event) {
  event.preventDefault();
  if (!requireSupabase()) return;

  const email = $("#signinEmail").value.trim();
  const password = $("#signinPassword").value;
  setBusy(true);

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;

    state.session = data.session;
    renderAuthState();
    await loadProfile();
    showToast("Signed in.", "success");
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
    state.profile = null;
    state.cancellationRequests = [];
    renderAuthState();
    renderProfile();
    renderCancellationRequests();
    showToast("Signed out.", "success");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    setBusy(false);
  }
}

function handleCheckoutReturn() {
  const params = new URLSearchParams(window.location.search);
  const checkout = params.get("checkout");
  if (!checkout) return;

  if (checkout === "success") {
    showToast("Subscription checkout complete. Your dashboard will update after Stripe syncs.", "success");
  }

  if (checkout === "cancelled") {
    showToast("Checkout canceled. Your profile is still saved.", "warning");
  }

  params.delete("checkout");
  const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params}` : ""}${window.location.hash}`;
  window.history.replaceState({}, "", cleanUrl);
}

function initCalendly() {
  if (!hasCalendlyConfig) {
    elements.calendlyWidget.innerHTML = '<div class="empty-state">Add your Calendly scheduling URL in config.js.</div>';
    elements.calendlyFallbackLink.hidden = true;
    return;
  }

  elements.calendlyFallbackLink.href = config.calendlyUrl;

  const startWidget = () => {
    if (state.calendlyReady || !window.Calendly) return;
    state.calendlyReady = true;
    window.Calendly.initInlineWidget({
      url: `${config.calendlyUrl}?hide_gdpr_banner=1&primary_color=0b74d1`,
      parentElement: elements.calendlyWidget
    });
  };

  const interval = window.setInterval(() => {
    startWidget();
    if (state.calendlyReady) window.clearInterval(interval);
  }, 250);

  window.setTimeout(() => window.clearInterval(interval), 6000);
}

async function recordCalendlyEvent(payload) {
  if (!supabase || !state.session?.user) return;

  await supabase.from("installation_appointments").insert({
    user_id: state.session.user.id,
    calendly_event_uri: payload?.event?.uri || null,
    calendly_invitee_uri: payload?.invitee?.uri || null,
    payload
  });

  showToast("Installation appointment saved.", "success");
}

function listenForCalendlyEvents() {
  window.addEventListener("message", (event) => {
    if (event.origin !== "https://calendly.com") return;
    if (event.data?.event !== "calendly.event_scheduled") return;

    recordCalendlyEvent(event.data.payload).catch((error) => {
      showToast(error.message, "error");
    });
  });
}

function bindEvents() {
  elements.signUpForm.addEventListener("submit", signUp);
  elements.signInForm.addEventListener("submit", signIn);
  elements.signOutButton.addEventListener("click", signOut);

  elements.profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await saveProfile();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  });

  elements.checkoutButton.addEventListener("click", async () => {
    setBusy(true);
    try {
      await createCheckoutSession();
    } catch (error) {
      showToast(error.message, "error");
      setBusy(false);
    }
  });

  elements.portalButton.addEventListener("click", async () => {
    setBusy(true);
    try {
      await openBillingPortal();
    } catch (error) {
      showToast(error.message, "error");
      setBusy(false);
    }
  });

  elements.quantityButton.addEventListener("click", async () => {
    setBusy(true);
    try {
      await updateSubscriptionQuantity();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  });

  elements.cancellationForm.addEventListener("submit", async (event) => {
    setBusy(true);
    try {
      await requestCancellation(event);
    } catch (error) {
      event.preventDefault();
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  });

  [elements.unitQuantity, elements.dashboardQuantity].forEach((input) => {
    input.addEventListener("change", () => {
      const units = clampUnits(input.value);
      elements.unitQuantity.value = units;
      elements.dashboardQuantity.value = units;
      updatePlanSummary();
    });
  });
}

async function initAuth() {
  renderAuthState();
  renderProfile();
  renderCancellationRequests();

  if (!supabase) return;

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    showToast(error.message, "error");
    return;
  }

  state.session = data.session;
  renderAuthState();

  if (state.session?.user) {
    await loadProfile();
    await loadCancellationRequests();
  }

  supabase.auth.onAuthStateChange(async (_event, session) => {
    state.session = session;
    renderAuthState();
    if (session?.user) {
      await loadProfile();
      await loadCancellationRequests();
    }
  });
}

function initSetupBanner() {
  elements.setupBanner.hidden = hasLiveConfig;

  if (!hasLiveConfig) {
    $$("#signUpForm input, #signInForm input, #profileForm input, #profileForm select, #profileForm textarea").forEach((input) => {
      input.disabled = true;
    });
    $$("button").forEach((button) => {
      button.disabled = true;
    });
  }
}

async function init() {
  populateUnitOptions();
  applyConfigText();
  bindEvents();
  initSetupBanner();
  initCalendly();
  listenForCalendlyEvents();
  handleCheckoutReturn();
  updatePlanSummary();

  try {
    await initAuth();
  } catch (error) {
    showToast(error.message, "error");
  }
}

init();
