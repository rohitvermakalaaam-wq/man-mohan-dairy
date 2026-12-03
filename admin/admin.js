// MAN MOHAN DAIRY - ADMIN DASHBOARD
// Supabase publishable key only. Never use service_role key in frontend.

const SUPABASE_URL = "https://cscjphfjksvskdvcwrmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_sEY2QAom4NSLIFuZo6Z78g_2WOgNhXP";
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let products = [];
let orders = [];
let customers = [];
let orderItems = [];
let currentAdmin = null;
let selectedOrder = null;
let adminOrdersChannel = null;

const $ = id => document.getElementById(id);

// ---------------- COMMON HELPERS ----------------

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function money(value) {
  return "₹" + Number(value || 0).toFixed(2);
}

function showMessage(message, isError = false) {
  const el = $("appMessage");
  if (!el) return;
  el.textContent = message;
  el.style.color = isError ? "#b42318" : "#174b35";
}

function showLoginMessage(message, isError = true) {
  const el = $("loginMessage");
  if (!el) return;
  el.textContent = message;
  el.style.color = isError ? "#b42318" : "#174b35";
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN");
}

function getLocalDateString(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);

  if (Number.isNaN(d.getTime())) return "";

  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0")
  ].join("-");
}

function getCustomer(userId) {
  return customers.find(customer =>
    String(customer.user_id ?? customer.id) === String(userId)
  );
}

function getOrderItems(orderId) {
  return orderItems.filter(item =>
    String(item.order_id) === String(orderId)
  );
}

// Load all pages from Supabase.
async function fetchAllRows(
  table,
  columns = "*",
  orderColumn = "id",
  ascending = true
) {
  const pageSize = 1000;
  let start = 0;
  let allRows = [];

  while (true) {
    let query = db
      .from(table)
      .select(columns)
      .order(orderColumn, { ascending });

    if (table === "orders") {
      query = query.order("id", { ascending: false });
    }

    const { data, error } = await query.range(
      start,
      start + pageSize - 1
    );

    if (error) throw error;

    allRows = allRows.concat(data || []);

    if (!data || data.length < pageSize) break;

    start += pageSize;
  }

  return allRows;
}

// ---------------- AUTHENTICATION ----------------

async function verifyAdmin(user) {
  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) throw error;

  if (!data) {
    throw new Error("This account is not authorised as an admin.");
  }

  currentAdmin = user;
}

async function openAdmin(user) {
  try {
    await verifyAdmin(user);

    $("loginScreen").hidden = true;
    $("adminApp").hidden = false;
    $("adminEmailLabel").textContent = user.email || "";

    addOperationalCards();

    showMessage("Admin login successful.");

    await loadDashboard();
    startAdminOrderAlerts();
  } catch (error) {
    await db.auth.signOut();

    currentAdmin = null;

    $("loginScreen").hidden = false;
    $("adminApp").hidden = true;

    showLoginMessage(error.message);
  }
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const button = $("loginButton");

  button.disabled = true;
  showLoginMessage("Signing in...", false);

  try {
    const email = $("adminEmail").value.trim();
    const password = $("adminPassword").value;

    const { data, error } = await db.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    await openAdmin(data.user);
  } catch (error) {
    showLoginMessage(error.message);
  } finally {
    button.disabled = false;
  }
});

$("logoutButton").addEventListener("click", async () => {
  if (adminOrdersChannel) {
    await db.removeChannel(adminOrdersChannel);
    adminOrdersChannel = null;
  }

  await db.auth.signOut();

  currentAdmin = null;

  $("adminApp").hidden = true;
  $("loginScreen").hidden = false;
  $("loginForm").reset();

  showLoginMessage("You have been signed out.", false);
});

db.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT") {
    if (adminOrdersChannel) {
      db.removeChannel(adminOrdersChannel);
      adminOrdersChannel = null;
    }

    currentAdmin = null;

    if ($("adminApp")) $("adminApp").hidden = true;
    if ($("loginScreen")) $("loginScreen").hidden = false;
  }
});

async function restoreSession() {
  const { data, error } = await db.auth.getSession();

  if (error) {
    showLoginMessage(error.message);
    return;
  }

  if (data.session?.user) {
    await openAdmin(data.session.user);
  }
}

// ---------------- OPERATIONAL DASHBOARD CARDS ----------------

function addOperationalCards() {
  if ($("todayOrders")) return;

  const dashboard = $("dashboard");
  if (!dashboard) return;

  const cards = document.createElement("div");
  cards.className = "analytics-grid";

  cards.innerHTML = `
    <article class="analytics-card">
      <span>Today's Orders</span>
      <strong id="todayOrders">—</strong>
      <small>Orders placed today</small>
    </article>

    <article class="analytics-card">
      <span>Pending Orders</span>
      <strong id="pendingOrders">—</strong>
      <small>Awaiting confirmation</small>
    </article>

    <article class="analytics-card">
      <span>Today's Milk Collection</span>
      <strong id="todayMilkCollection">—</strong>
      <small>Milk collected today</small>
    </article>

    <article class="analytics-card">
      <span>Available Milk Stock</span>
      <strong id="availableMilkStock">—</strong>
      <small>Current milk balance</small>
    </article>

    <article class="analytics-card">
      <span>Total Deliveries</span>
      <strong id="deliveryTotal">—</strong>
      <small>Delivery records</small>
    </article>

    <article class="analytics-card">
      <span>Not Assigned</span>
      <strong id="deliveryNotAssigned">—</strong>
      <small>Awaiting delivery assignment</small>
    </article>

    <article class="analytics-card">
      <span>Assigned</span>
      <strong id="deliveryAssigned">—</strong>
      <small>Assigned to delivery</small>
    </article>

    <article class="analytics-card">
      <span>Picked Up</span>
      <strong id="deliveryPickedUp">—</strong>
      <small>Picked up for delivery</small>
    </article>

    <article class="analytics-card">
      <span>Out for Delivery</span>
      <strong id="deliveryOutForDelivery">—</strong>
      <small>Currently on the way</small>
    </article>

    <article class="analytics-card">
      <span>Delivered</span>
      <strong id="deliveryDelivered">—</strong>
      <small>Successfully delivered</small>
    </article>

    <article class="analytics-card">
      <span>Delivery Failed</span>
      <strong id="deliveryFailed">—</strong>
      <small>Needs follow-up</small>
    </article>
  `;

  const stats = dashboard.querySelector(".stats-grid");

  if (stats) {
    stats.insertAdjacentElement("afterend", cards);
  }
}

async function loadOperationalOverview() {
  const today = getLocalDateString();

  const todayOrders = orders.filter(order =>
    order.created_at &&
    getLocalDateString(order.created_at) === today
  );

  $("todayOrders").textContent = todayOrders.length;

  $("pendingOrders").textContent = orders.filter(order =>
    order.status === "Pending"
  ).length;

  // Today's milk collection
  try {
    let totalMilk = 0;
    let start = 0;
    const pageSize = 1000;

    while (true) {
      const { data, error } = await db
        .from("milk_collections")
        .select("quantity_litres")
        .eq("collection_date", today)
        .range(start, start + pageSize - 1);

      if (error) throw error;

      totalMilk += (data || []).reduce(
        (sum, row) => sum + Number(row.quantity_litres || 0),
        0
      );

      if (!data || data.length < pageSize) break;

      start += pageSize;
    }

    $("todayMilkCollection").textContent =
      totalMilk.toFixed(2) + " L";
  } catch (error) {
    $("todayMilkCollection").textContent = "Unavailable";
    console.error("Milk collection error:", error);
  }

  // Current milk stock
  try {
    const { data, error } = await db
      .from("milk_stock_balance")
      .select("quantity_litres")
      .eq("id", 1)
      .maybeSingle();

    if (error) throw error;

    $("availableMilkStock").textContent =
      Number(data?.quantity_litres || 0).toFixed(2) + " L";
  } catch (error) {
    $("availableMilkStock").textContent = "Unavailable";
    console.error("Milk stock error:", error);
  }

  // Live delivery overview
  const deliveryCardIds = [
    "deliveryTotal",
    "deliveryNotAssigned",
    "deliveryAssigned",
    "deliveryPickedUp",
    "deliveryOutForDelivery",
    "deliveryDelivered",
    "deliveryFailed"
  ];

  try {
    let deliveries = [];
    let start = 0;
    const pageSize = 1000;

    while (true) {
      const { data, error } = await db
        .from("deliveries")
        .select("delivery_status")
        .order("id", { ascending: true })
        .range(start, start + pageSize - 1);

      if (error) throw error;

      const page = data || [];
      deliveries = deliveries.concat(page);

      if (page.length < pageSize) break;
      start += pageSize;
    }

    const counts = {
      "Not Assigned": 0,
      "Assigned": 0,
      "Picked Up": 0,
      "Out for Delivery": 0,
      "Delivered": 0,
      "Delivery Failed": 0
    };

    deliveries.forEach(row => {
      if (Object.prototype.hasOwnProperty.call(counts, row.delivery_status)) {
        counts[row.delivery_status] += 1;
      }
    });

    $("deliveryTotal").textContent = deliveries.length;
    $("deliveryNotAssigned").textContent = counts["Not Assigned"];
    $("deliveryAssigned").textContent = counts["Assigned"];
    $("deliveryPickedUp").textContent = counts["Picked Up"];
    $("deliveryOutForDelivery").textContent = counts["Out for Delivery"];
    $("deliveryDelivered").textContent = counts["Delivered"];
    $("deliveryFailed").textContent = counts["Delivery Failed"];
  } catch (error) {
    deliveryCardIds.forEach(id => {
      const element = $(id);
      if (element) element.textContent = "Unavailable";
    });
    console.error("Delivery overview error:", error);
  }
}

// ---------------- STOCK ALERTS ----------------

function renderStockAlerts() {
  const container = $("stockAlerts");
  if (!container) return;

  const trackedProducts = products.filter(product =>
    product.track_stock === true ||
    product.track_stock === "true" ||
    product.track_stock === 1
  );

  if (!trackedProducts.length) {
    container.innerHTML = `
      <div class="analytics-empty">
              No products currently have stock tracking enabled.
        Open Stock Management to enable tracking for products.
      </div>
    `;
    return;
  }

  const alerts = trackedProducts.map(product => {
    const quantity = Number(product.stock_quantity || 0);
    const threshold = Number(product.low_stock_threshold || 0);

    let status = "In Stock";
    let statusClass = "ok";

    if (quantity <= 0) {
      status = "Out of Stock";
      statusClass = "out";
    } else if (quantity <= threshold) {
      status = "Low Stock";
      statusClass = "low";
    }

    return {
      product,
      quantity,
      threshold,
      status,
      statusClass,
      needsAttention: statusClass !== "ok"
    };
  });

  const attention = alerts
    .filter(item => item.needsAttention)
    .sort((a, b) => {
      if (a.statusClass === "out" && b.statusClass !== "out") return -1;
      if (b.statusClass === "out" && a.statusClass !== "out") return 1;
      return a.quantity - b.quantity;
    });

  if (!attention.length) {
    container.innerHTML = `
      <div class="stock-alert-row">
        <div>
          <div class="stock-alert-name">
            All tracked products are sufficiently stocked
          </div>
          <div class="stock-alert-meta">
            ${trackedProducts.length} product(s) checked
          </div>
        </div>
        <span class="stock-alert-status ok">All Clear</span>
      </div>
    `;
    return;
  }

  container.innerHTML = attention.map(item => `
    <div class="stock-alert-row">
      <div>
        <div class="stock-alert-name">
          ${escapeHTML(item.product.name || "Unnamed product")}
        </div>
        <div class="stock-alert-meta">
          Available: ${item.quantity} ${escapeHTML(item.product.unit || "units")}
          · Alert threshold: ${item.threshold}
        </div>
      </div>
      <span class="stock-alert-status ${item.statusClass}">
        ${item.status}
      </span>
    </div>
  `).join("");
}

// ---------------- LIVE NEW-ORDER ALERTS ----------------

function showNewOrderAlert(order) {
  let toast = $("newOrderAlertToast");

  if (!toast) {
    toast = document.createElement("div");
    toast.id = "newOrderAlertToast";
    toast.setAttribute("role", "alert");
    toast.style.cssText = "position:fixed;right:18px;top:18px;z-index:99999;max-width:min(420px,calc(100vw - 36px));background:#174b35;color:#fff;padding:16px 18px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.22);display:flex;gap:14px;align-items:flex-start;font:600 14px/1.5 system-ui";
    document.body.appendChild(toast);
  }

  const orderId = order?.id ?? "New";
  const amount = Number(order?.total_amount || 0);
  toast.replaceChildren();

  const message = document.createElement("div");
  message.textContent = "New order received · Order #" + orderId + (amount ? " · " + money(amount) : "");
  const link = document.createElement("a");
  link.href = "#orders";
  link.textContent = "View orders";
  link.style.cssText = "display:block;color:#fff;text-decoration:underline;margin-top:5px";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", "Dismiss new order alert");
  close.style.cssText = "border:0;background:transparent;color:#fff;font-size:22px;cursor:pointer;line-height:1";
  close.addEventListener("click", () => toast.remove());

  message.appendChild(link);
  toast.append(message, close);

  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification("New Man Mohan Dairy Order", {
        body: "Order #" + orderId + " received" + (amount ? " · " + money(amount) : "")
      });
    } catch (error) {
      console.warn("Browser notification could not be shown:", error);
    }
  }
}

function updateBrowserAlertsButton() {
  const button = $("enableBrowserAlertsButton");
  if (!button) return;

  if (!("Notification" in window)) {
    button.textContent = "Browser Alerts Not Supported";
    button.disabled = true;
    return;
  }

  if (Notification.permission === "granted") {
    button.textContent = "Browser Alerts Enabled";
    button.disabled = true;
  } else if (Notification.permission === "denied") {
    button.textContent = "Alerts Blocked in Browser Settings";
    button.disabled = true;
  } else {
    button.textContent = "Enable Browser Alerts";
    button.disabled = false;
  }
}

async function enableAdminBrowserAlerts() {
  const button = $("enableBrowserAlertsButton");
  if (!("Notification" in window)) {
    showMessage("This browser does not support desktop notifications.", true);
    updateBrowserAlertsButton();
    return;
  }

  if (!window.isSecureContext) {
    showMessage("Browser notifications require a secure HTTPS connection.", true);
    return;
  }

  try {
    const permission = await Notification.requestPermission();
    updateBrowserAlertsButton();

    if (permission === "granted") {
      showMessage("Browser alerts enabled. Keep the admin dashboard open to receive live new-order alerts.");
      new Notification("Man Mohan Dairy", {
        body: "New-order browser alerts are enabled."
      });
    } else {
      showMessage(
        permission === "denied"
          ? "Browser alerts were blocked. Allow notifications for this website in browser settings."
          : "Browser alert permission was not granted.",
        true
      );
    }
  } catch (error) {
    console.error("Browser notification permission error:", error);
    showMessage("Could not enable browser alerts. Please check browser settings.", true);
    updateBrowserAlertsButton();
  }
}

$("enableBrowserAlertsButton")?.addEventListener("click", enableAdminBrowserAlerts);
updateBrowserAlertsButton();

function setLiveOrderAlertStatus(message, isError = false) {
  const status = $("liveOrderAlertStatus");
  if (!status) return;
  status.textContent = "Live alerts: " + message;
  status.style.color = isError ? "#b42318" : "#174b35";
}

function startAdminOrderAlerts() {
  if (!currentAdmin || adminOrdersChannel) return;

  setLiveOrderAlertStatus("Connecting…");

  adminOrdersChannel = db
    .channel("admin-live-new-orders-" + currentAdmin.id)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "orders"
      },
      async payload => {
        const newOrder = payload?.new || {};
        showNewOrderAlert(newOrder);

        try {
          await loadDashboard();
          showMessage("New order #" + newOrder.id + " received. Order list updated.");
        } catch (error) {
          console.error("New order dashboard refresh failed:", error);
          showMessage("New order received, but dashboard refresh failed. Please refresh.", true);
        }
      }
    )
    .subscribe(status => {
      if (status === "SUBSCRIBED") {
        setLiveOrderAlertStatus("Connected");
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        setLiveOrderAlertStatus("Disconnected", true);
        showMessage("Live order alerts disconnected. Refresh the dashboard to reconnect.", true);
      } else {
        setLiveOrderAlertStatus("Connecting…");
      }
    });
}

// ---------------- LOAD DATABASE ----------------

async function loadDashboard() {
  showMessage("Loading dashboard...");

  try {
    const results = await Promise.all([
      fetchAllRows("products", "*", "id", false),
      fetchAllRows("orders", "*", "created_at", false),
      fetchAllRows("customer_profiles", "*", "user_id", true),
      fetchAllRows("order_items", "*", "id", true)
    ]);

    products = results[0];
    orders = results[1];
    customers = results[2];
    orderItems = results[3];

    renderProducts();
    renderOrders();
    renderCustomers();
    updateSales();
    renderAnalytics();
    renderStockAlerts();
    renderCodPaymentSummary();
    renderDailyCodCollection();
    renderMonthlyCodCollection();
    renderAnnualCodCollection();

    addOperationalCards();

    await loadOperationalOverview();

    showMessage("Dashboard updated successfully.");
  } catch (error) {
    console.error("Dashboard error:", error);
    showMessage("Dashboard error: " + error.message, true);
  }
}

// ---------------- COD PAYMENT SUMMARY ----------------

function isCodOrder(order) {
  const method = String(order.payment_method || "cod")
    .trim().toLowerCase().replace(/[ _-]+/g, "");
  return method === "cod" || method === "cashondelivery";
}

function renderCodPaymentSummary() {
  const activeCodOrders = orders.filter(order =>
    isCodOrder(order) &&
    String(order.status || "").toLowerCase() !== "cancelled"
  );

  const pendingAmount = activeCodOrders
    .filter(order => {
      const paymentStatus = String(order.payment_status || "pending").toLowerCase();
      return paymentStatus === "pending";
    })
    .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);

  const collectedAmount = activeCodOrders
    .filter(order => String(order.payment_status || "").toLowerCase() === "paid")
    .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);

  if ($("pendingCodAmount")) $("pendingCodAmount").textContent = money(pendingAmount);
  if ($("collectedCodAmount")) $("collectedCodAmount").textContent = money(collectedAmount);
  if ($("codOrderCount")) $("codOrderCount").textContent = activeCodOrders.length.toLocaleString("en-IN");
}

function renderDailyCodCollection() {
  const rowsElement = $("dailyCodCollectionRows");
  if (!rowsElement) return;

  const paidCod = orders.filter(order =>
    isCodOrder(order) &&
    String(order.status || "").toLowerCase() !== "cancelled" &&
    String(order.payment_status || "").toLowerCase() === "paid"
  );

  const dated = paidCod.filter(order => order.payment_collected_at);
  const undated = paidCod.filter(order => !order.payment_collected_at);
  const undatedTotal = undated.reduce(
    (sum, order) => sum + Number(order.total_amount || 0), 0
  );

  if ($("undatedCodAmount")) $("undatedCodAmount").textContent = money(undatedTotal);
  if ($("undatedCodCount")) {
    $("undatedCodCount").textContent =
      undated.length.toLocaleString("en-IN") + " older collected order(s) without a recorded collection date";
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = [];

  for (let offset = 6; offset >= 0; offset--) {
    const day = new Date(today);
    day.setDate(today.getDate() - offset);
    const key = getLocalDateString(day);
    const dayOrders = dated.filter(order =>
      getLocalDateString(new Date(order.payment_collected_at)) === key
    );
    days.push({
      key,
      label: day.toLocaleDateString("en-IN", {
        day: "2-digit", month: "short", year: "numeric"
      }),
      count: dayOrders.length,
      amount: dayOrders.reduce(
        (sum, order) => sum + Number(order.total_amount || 0), 0
      )
    });
  }

  rowsElement.innerHTML = days.map(day => `
    <tr>
      <td>${escapeHTML(day.label)}</td>
      <td>${day.count.toLocaleString("en-IN")}</td>
      <td><strong>${money(day.amount)}</strong></td>
    </tr>
  `).join("");
}


function getMonthlyCodCollectionData() {
  const paidDatedCod = orders.filter(order =>
    isCodOrder(order) &&
    String(order.status || "").toLowerCase() !== "cancelled" &&
    String(order.payment_status || "").toLowerCase() === "paid" &&
    order.payment_collected_at &&
    !Number.isNaN(new Date(order.payment_collected_at).getTime())
  );

  const now = new Date();
  const months = [];

  for (let offset = 11; offset >= 0; offset--) {
    const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const monthOrders = paidDatedCod.filter(order => {
      const collectedAt = new Date(order.payment_collected_at);
      return collectedAt >= start && collectedAt < end;
    });

    months.push({
      key: start.getFullYear() + "-" + String(start.getMonth() + 1).padStart(2, "0"),
      label: start.toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
      count: monthOrders.length,
      amount: monthOrders.reduce((sum, order) =>
        sum + Number(order.total_amount || 0), 0
      )
    });
  }

  return months;
}

function renderMonthlyCodCollection() {
  const rowsElement = $("monthlyCodCollectionRows");
  if (!rowsElement) return;

  const months = getMonthlyCodCollectionData();
  rowsElement.innerHTML = months.map(month => `
    <tr>
      <td>${escapeHTML(month.label)}</td>
      <td>${month.count.toLocaleString("en-IN")}</td>
      <td><strong>${money(month.amount)}</strong></td>
    </tr>
  `).join("");
}

function exportMonthlyCodCollectionCsv() {
  const months = getMonthlyCodCollectionData();
  const rows = [
    ["Month", "Collected Orders", "Amount Collected (INR)"],
    ...months.map(month => [month.label, month.count, month.amount.toFixed(2)])
  ];

  const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "man-mohan-dairy-monthly-cod-collection-" + getLocalDateString() + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const exportMonthlyCodCsvButton = $("exportMonthlyCodCsvButton");
if (exportMonthlyCodCsvButton) {
  exportMonthlyCodCsvButton.addEventListener("click", exportMonthlyCodCollectionCsv);
}


function getAnnualCodCollectionData() {
  const paidDatedCod = orders.filter(order =>
    isCodOrder(order) &&
    String(order.status || "").toLowerCase() !== "cancelled" &&
    String(order.payment_status || "").toLowerCase() === "paid" &&
    order.payment_collected_at &&
    !Number.isNaN(new Date(order.payment_collected_at).getTime())
  );

  const now = new Date();
  const currentFinancialYearStart = now.getMonth() >= 3
    ? now.getFullYear()
    : now.getFullYear() - 1;
  const years = [];

  for (let offset = 4; offset >= 0; offset--) {
    const startYear = currentFinancialYearStart - offset;
    const start = new Date(startYear, 3, 1);
    const end = new Date(startYear + 1, 3, 1);
    const yearOrders = paidDatedCod.filter(order => {
      const collectedAt = new Date(order.payment_collected_at);
      return collectedAt >= start && collectedAt < end;
    });

    years.push({
      key: String(startYear),
      label: startYear + "-" + String(startYear + 1).slice(-2),
      count: yearOrders.length,
      amount: yearOrders.reduce((sum, order) =>
        sum + Number(order.total_amount || 0), 0
      )
    });
  }

  return years;
}

function renderAnnualCodCollection() {
  const rowsElement = $("annualCodCollectionRows");
  if (!rowsElement) return;

  const years = getAnnualCodCollectionData();
  rowsElement.innerHTML = years.map(year => `
    <tr>
      <td>${escapeHTML(year.label)}</td>
      <td>${year.count.toLocaleString("en-IN")}</td>
      <td><strong>${money(year.amount)}</strong></td>
    </tr>
  `).join("");
}

function exportAnnualCodCollectionCsv() {
  const years = getAnnualCodCollectionData();
  const rows = [
    ["Financial Year", "Collected Orders", "Amount Collected (INR)"],
    ...years.map(year => [year.label, year.count, year.amount.toFixed(2)])
  ];

  const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "man-mohan-dairy-annual-cod-collection-" + getLocalDateString() + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const exportAnnualCodCsvButton = $("exportAnnualCodCsvButton");
if (exportAnnualCodCsvButton) {
  exportAnnualCodCsvButton.addEventListener("click", exportAnnualCodCollectionCsv);
}

function csvCell(value) {
  const text = String(value ?? "");
  return '"' + text.replace(/"/g, '""') + '"';
}

function exportDailyCodCollectionCsv() {
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - 6);

  const paidCod = orders.filter(order =>
    isCodOrder(order) &&
    String(order.status || "").toLowerCase() !== "cancelled" &&
    String(order.payment_status || "").toLowerCase() === "paid"
  );

  const recent = paidCod
    .filter(order => {
      if (!order.payment_collected_at) return false;
      const collectedAt = new Date(order.payment_collected_at);
      return !Number.isNaN(collectedAt.getTime()) && collectedAt >= cutoff;
    })
    .sort((a, b) =>
      new Date(a.payment_collected_at) - new Date(b.payment_collected_at)
    );

  const rows = [
    ["Collection Date", "Collection Time", "Order ID", "Order Status", "Payment Method", "Amount (INR)"],
    ...recent.map(order => {
      const collectedAt = new Date(order.payment_collected_at);
      return [
        getLocalDateString(collectedAt),
        collectedAt.toLocaleTimeString("en-IN"),
        order.id,
        order.status || "",
        order.payment_method || "Cash on Delivery",
        Number(order.total_amount || 0).toFixed(2)
      ];
    })
  ];

  const undated = paidCod.filter(order => !order.payment_collected_at);
  rows.push([]);
  rows.push(["Previously Collected — Date Not Recorded", "Order Count", "Amount (INR)"]);
  rows.push(["Historical collected COD orders", undated.length,
    undated.reduce((sum, order) => sum + Number(order.total_amount || 0), 0).toFixed(2)]);

  const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "man-mohan-dairy-cod-collection-" + getLocalDateString() + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const exportDailyCodCsvButton = $("exportDailyCodCsvButton");
if (exportDailyCodCsvButton) {
  exportDailyCodCsvButton.addEventListener("click", exportDailyCodCollectionCsv);
}

// ---------------- PRODUCTS ----------------

function getProductStockLabel(product) {
  if (!product.track_stock) {
    return '<span class="muted">Not tracked</span>';
  }

  const quantity = Math.max(0, Number(product.stock_quantity) || 0);
  const threshold = Math.max(0, Number(product.low_stock_threshold) || 0);

  if (quantity <= 0) {
    return '<strong style="color:#b42318">Out of stock</strong><br><small>0 units</small>';
  }

  if (quantity <= threshold) {
    return '<strong style="color:#946200">Low stock</strong><br><small>' + quantity + ' units</small>';
  }

  return '<strong style="color:#24633d">In stock</strong><br><small>' + quantity + ' units</small>';
}

function renderProducts() {
  const list = $("productList");
  if (!list) return;

  $("totalProducts").textContent = products.length;

  list.innerHTML = products.length
    ? products.map(product => `
      <tr>
        <td>
          <strong>${escapeHTML(product.name)}</strong>
          <br>
          <small>${escapeHTML(product.description || "")}</small>
        </td>

        <td>${escapeHTML(product.unit || "—")}</td>
        <td>${money(product.price)}</td>

        <td>${getProductStockLabel(product)}</td>

        <td>
          ${product.is_available ? "Available" : "Hidden"}
        </td>

        <td>
          <button
            type="button"
            onclick="editProduct(${Number(product.id)})">
            Edit
          </button>

          <button
            type="button"
            onclick="deleteProduct(${Number(product.id)})">
            ${product.is_available ? "Hide" : "Show"}
          </button>
        </td>
      </tr>
    `).join("")
    : '<tr><td colspan="6">No products found.</td></tr>';
}

$("showProductFormButton").addEventListener("click", () => {
  $("productForm").hidden = false;
  $("productFormTitle").textContent = "Add New Product";
  $("productForm").reset();
  $("productId").value = "";
  $("productAvailable").checked = true;
});

$("cancelProductButton").addEventListener("click", () => {
  $("productForm").hidden = true;
  $("productForm").reset();
  $("productId").value = "";
});

function editProduct(id) {
  const product = products.find(item =>
    Number(item.id) === Number(id)
  );

  if (!product) return;

  $("productForm").hidden = false;
  $("productFormTitle").textContent = "Edit Product";

  $("productId").value = product.id;
  $("productName").value = product.name || "";
  $("productDescription").value = product.description || "";
  $("productPrice").value = product.price;
  $("productUnit").value = product.unit || "";
  $("productImage").value = product.image_url || "";
  $("productAvailable").checked = Boolean(product.is_available);

  $("productForm").scrollIntoView({ behavior: "smooth" });
}

$("productForm").addEventListener("submit", async event => {
  event.preventDefault();

  const id = $("productId").value;

  const product = {
    name: $("productName").value.trim(),
    description: $("productDescription").value.trim(),
    price: Number($("productPrice").value),
    unit: $("productUnit").value.trim(),
    image_url: $("productImage").value.trim() || null,
    is_available: $("productAvailable").checked
  };

  if (
    !product.name ||
    !product.unit ||
    !Number.isFinite(product.price) ||
    product.price <= 0
  ) {
    showMessage(
      "Enter a valid product name, unit and price.",
      true
    );
    return;
  }

  const button = $("saveProductButton");
  button.disabled = true;

  try {
    const result = id
      ? await db.from("products").update(product).eq("id", id).select("id").maybeSingle()
      : await db.from("products").insert(product).select("id").maybeSingle();

    if (result.error) throw result.error;
    if (!result.data?.id) {
      throw new Error("Product was not saved. Please check admin permissions and try again.");
    }

    $("productForm").reset();
    $("productForm").hidden = true;
    $("productId").value = "";

    await loadDashboard();

    showMessage(id ? "Product updated." : "Product added.");
  } catch (error) {
    showMessage("Product error: " + error.message, true);
  } finally {
    button.disabled = false;
  }
});

// Hide or show a product. Never permanently delete it.
async function deleteProduct(id) {
  const product = products.find(item =>
    Number(item.id) === Number(id)
  );

  if (!product) return;

  const nextAvailability = !Boolean(product.is_available);
  const action = nextAvailability ? "show" : "hide";

  const message = nextAvailability
    ? `Show "${product.name}" on the customer website?`
    : `Hide "${product.name}" from the customer website? Old orders will remain safe.`;

  if (!confirm(message)) {
    return;
  }

  try {
    const { data, error } = await db
      .from("products")
      .update({ is_available: nextAvailability })
      .eq("id", id)
      .select("id, is_available")
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      throw new Error("Product could not be updated. Check admin permissions.");
    }

    product.is_available = data.is_available;

    await loadDashboard();

    showMessage(
      nextAvailability
        ? "Product is now visible on the customer website."
        : "Product hidden successfully. Old orders remain safe."
    );
  } catch (error) {
    console.error("Product visibility error:", error);
    showMessage("Product update failed: " + error.message, true);
  }
}

// ---------------- ORDERS ----------------

function renderOrders() {
  const list = $("orderList");
  if (!list) return;

  $("totalOrders").textContent = orders.length;

  list.innerHTML = orders.length
    ? orders.map(order => {
        const customer = getCustomer(order.customer_id);
        const items = getOrderItems(order.id);
        const paymentStatus = order.payment_status || "Pending";
        const paymentMethod = order.payment_method || "Cash on Delivery";

        return `
          <tr>
            <td>#${escapeHTML(order.id)}</td>

            <td>
              <strong>${escapeHTML(customer?.full_name || "Customer")}</strong>
              <div class="analytics-note">${escapeHTML(customer?.phone || "Phone unavailable")}</div>
              <div class="analytics-note">${escapeHTML([customer?.area, customer?.city].filter(Boolean).join(", ") || "Address not added")}</div>
            </td>

            <td>
              ${items.reduce((sum, item) =>
                sum + Number(item.quantity || 0), 0
              )}
            </td>

            <td>${money(order.total_amount)}</td>
            <td>${formatDate(order.created_at)}</td>

            <td>
              <select
                aria-label="Order status"
                onchange="updateOrderStatus('${escapeHTML(order.id)}', this.value)">
                ${[
                  "Pending",
                  "Confirmed",
                  "Processing",
                  "Out for Delivery",
                  "Delivered",
                  "Cancelled"
                ].filter(status => {
                  if (status === order.status) return true;
                  if (order.status === "Pending") return ["Confirmed", "Cancelled"].includes(status);
                  if (order.status === "Confirmed") return status === "Processing";
                  return false;
                }).map(status => `
                  <option
                    value="${status}"
                    ${order.status === status ? "selected" : ""}>
                    ${status}
                  </option>
                `).join("")}
              </select>
            </td>

            <td>
              <strong>${escapeHTML(paymentMethod)}</strong>

              <br>

              <select
                aria-label="Payment status"
                onchange="updatePaymentStatus('${escapeHTML(order.id)}', this.value)">
                ${["Pending", "Paid"].map(status => `
                  <option
                    value="${status}"
                    ${paymentStatus === status ? "selected" : ""}>
                    ${status}
                  </option>
                `).join("")}
              </select>

              <br>

              <button
                type="button"
                onclick="viewOrder('${escapeHTML(order.id)}')">
                Details
              </button>
            </td>
          </tr>
        `;
      }).join("")
    : '<tr><td colspan="7">No orders found.</td></tr>';
}

async function updateOrderStatus(id, status) {
  const allowed = [
    "Pending",
    "Confirmed",
    "Processing",
    "Out for Delivery",
    "Delivered",
    "Cancelled"
  ];

  const order = orders.find(item =>
    String(item.id) === String(id)
  );

  if (!order) return;

  const allowedTransition =
    (order.status === "Pending" && ["Confirmed", "Cancelled"].includes(status)) ||
    (order.status === "Confirmed" && status === "Processing");

  if (!allowedTransition) {
    showMessage(
      "Delivery progress must be updated from Delivery Management. Only Pending → Confirmed, Confirmed → Processing, and Pending → Cancelled are allowed here.",
      true
    );
    renderOrders();
    return;
  }

  if (
    status === "Cancelled" &&
    order.status !== "Pending"
  ) {
    showMessage(
      "Only Pending orders can be cancelled from this dashboard.",
      true
    );

    renderOrders();
    return;
  }

  if (
    status === "Cancelled" &&
    !confirm("Cancel this pending order?")
  ) {
    renderOrders();
    return;
  }

  try {
    const { data, error } = await db
      .from("orders")
      .update({ status })
      .eq("id", id)
      .eq("status", order.status)
      .select()
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      throw new Error(
        "Order status changed elsewhere. Refresh and try again."
      );
    }

    await loadDashboard();

    showMessage("Order status updated.");
  } catch (error) {
    showMessage("Order update failed: " + error.message, true);
    renderOrders();
  }
}

async function updatePaymentStatus(id, status) {
  if (!["Pending", "Paid"].includes(status)) return;

  const order = orders.find(item => String(item.id) === String(id));
  if (!order) return;

  if (status === "Paid" && order.status !== "Delivered") {
    showMessage("Mark payment as Paid only after the order is Delivered.", true);
    renderOrders();
    return;
  }

  if (status === "Paid" && !confirm("Confirm that payment for Order #" + id + " has actually been received?")) {
    renderOrders();
    return;
  }

  try {
    const { data, error } = await db
      .from("orders")
      .update({ payment_status: status })
      .eq("id", id)
      .select("id, payment_status")
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error("Payment status was not updated.");

    await loadDashboard();
    showMessage("Payment status updated to " + status + ".");
  } catch (error) {
    showMessage("Payment update failed: " + error.message, true);
    renderOrders();
  }
}

// ---------------- ORDER DETAILS & INVOICE ----------------

function viewOrder(id) {
  const order = orders.find(item =>
    String(item.id) === String(id)
  );

  if (!order) return;

  selectedOrder = order;

  const customer = getCustomer(order.customer_id);
  const items = getOrderItems(order.id);
  const deliveryCharge = Number(order.delivery_charge || 0);
  const orderTotal = Number(order.total_amount || 0);
  const itemsSubtotal = Math.max(0, orderTotal - deliveryCharge);

  $("orderModalTitle").textContent = "Order #" + order.id;

  $("orderDetailsContent").innerHTML = `
    <div class="invoice-content">
      <h3>MAN MOHAN DAIRY</h3>

      <p>
        <strong>Order:</strong>
        #${escapeHTML(order.id)}
      </p>

      <p>
        <strong>Date:</strong>
        ${formatDate(order.created_at)}
      </p>

      <p>
        <strong>Customer:</strong>
        ${escapeHTML(customer?.full_name || "—")}
      </p>

      <p>
        <strong>Phone:</strong>
        ${escapeHTML(customer?.phone || "—")}
      </p>

      <p>
        <strong>Address:</strong>
        ${escapeHTML([
          customer?.address_line,
          customer?.area,
          customer?.city,
          customer?.pincode
        ].filter(Boolean).join(", ") || "—")}
      </p>

      <p>
        <strong>Delivery Instructions:</strong>
        ${escapeHTML(order.delivery_instructions || "None")}
      </p>

      <p>
        <strong>Order Status:</strong>
        ${escapeHTML(order.status || "Pending")}
      </p>

      <p>
        <strong>Payment Method:</strong>
        ${escapeHTML(order.payment_method || "Cash on Delivery")}
      </p>

      <p>
        <strong>Payment Status:</strong>
        ${escapeHTML(order.payment_status || "Pending")}
      </p>

      <hr>

      <h3>Order Items</h3>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Qty</th>
              <th>Price</th>
              <th>Total</th>
            </tr>
          </thead>

          <tbody>
            ${items.map(item => `
              <tr>
                <td>${escapeHTML(item.product_name || "Product")}</td>
                <td>${escapeHTML(item.quantity)}</td>
                <td>${money(item.unit_price)}</td>
                <td>${money(item.line_total)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>

      <hr>

      <h3>Payment Summary</h3>
      <p><strong>Items Subtotal:</strong> ${money(itemsSubtotal)}</p>
      <p><strong>Delivery Charge:</strong> ${money(deliveryCharge)}</p>
      <h3>Grand Total: ${money(orderTotal)}</h3>

      <p class="analytics-note">
        This is an order invoice, not a GST tax invoice.
      </p>
    </div>
  `;

  $("orderDetailsModal").hidden = false;
}

function closeOrderModal() {
  $("orderDetailsModal").hidden = true;
  selectedOrder = null;
}

$("closeOrderModal").addEventListener("click", closeOrderModal);
$("closeOrderModalBottom").addEventListener("click", closeOrderModal);

$("orderDetailsModal").addEventListener("click", event => {
  if (event.target.hasAttribute("data-close-order-modal")) {
    closeOrderModal();
  }
});

$("printInvoiceButton").addEventListener("click", () => {
  if (!selectedOrder) return;

  const content = $("orderDetailsContent").innerHTML;
  const printWindow = window.open("", "_blank");

  if (!printWindow) {
    showMessage("Allow pop-ups to print the invoice.", true);
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Man Mohan Dairy Invoice</title>

        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 25px;
            color: #222;
          }

          h3 {
            color: #174b35;
          }

          table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 15px;
          }

          th, td {
            border: 1px solid #ddd;
            padding: 9px;
            text-align: left;
          }

          .analytics-note {
            font-size: 12px;
          }
        </style>
      </head>

      <body>${content}</body>
    </html>
  `);

  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
});

// ---------------- CUSTOMERS ----------------

function renderCustomers() {
  const list = $("customerList");
  if (!list) return;

  $("totalCustomers").textContent = customers.length;

  list.innerHTML = customers.length
    ? customers.map(customer => `
      <tr>
        <td>${escapeHTML(customer.full_name || "—")}</td>
        <td>${escapeHTML(customer.phone || "—")}</td>
        <td>
          ${escapeHTML(customer.address_line || "—")}
          ${escapeHTML(customer.area || "")}
        </td>
        <td>${escapeHTML(customer.city || "—")}</td>
        <td>${escapeHTML(customer.pincode || "—")}</td>
      </tr>
    `).join("")
    : '<tr><td colspan="5">No registered customers found.</td></tr>';
}

// ---------------- SALES ANALYTICS ----------------

function deliveredOrders() {
  return orders.filter(order =>
    order.status === "Delivered"
  );
}

function updateSales() {
  const delivered = deliveredOrders();

  const total = delivered.reduce(
    (sum, order) => sum + Number(order.total_amount || 0),
    0
  );

  $("totalSales").textContent = money(total);

  if ($("salesReport")) {
    $("salesReport").textContent =
      "Delivered sales: " + money(total);
  }

  $("deliveredOrderCount").textContent = delivered.length;

  $("averageOrderValue").textContent = money(
    delivered.length ? total / delivered.length : 0
  );
}

function renderAnalytics() {
  const delivered = deliveredOrders();
  const now = new Date();

  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );

  const monthStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    1
  );

  const todayTotal = delivered
    .filter(order => new Date(order.created_at) >= todayStart)
    .reduce(
      (sum, order) => sum + Number(order.total_amount || 0),
      0
    );

  const monthTotal = delivered
    .filter(order => new Date(order.created_at) >= monthStart)
    .reduce(
      (sum, order) => sum + Number(order.total_amount || 0),
      0
    );

  $("todaySales").textContent = money(todayTotal);
  $("monthlySales").textContent = money(monthTotal);

  renderSalesChart(delivered);
  renderBestSelling(delivered);
}

function renderSalesChart(delivered) {
  const days = [];

  for (let i = 6; i >= 0; i--) {
    const date = new Date();

    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - i);

    const next = new Date(date);
    next.setDate(next.getDate() + 1);

    const total = delivered
      .filter(order => {
        const created = new Date(order.created_at);
        return created >= date && created < next;
      })
      .reduce(
        (sum, order) => sum + Number(order.total_amount || 0),
        0
      );

    days.push({
      label: date.toLocaleDateString("en-IN", {
        weekday: "short"
      }),
      total
    });
  }

  const maximum = Math.max(
    ...days.map(day => day.total),
    1
  );

  $("salesChart").innerHTML = days.map(day => {
    const height = day.total
      ? Math.max(4, day.total / maximum * 100)
      : 0;

    return `
      <div class="chart-column">
        <span class="chart-value">${money(day.total)}</span>

        <div class="chart-bar-wrap">
          <div
            class="chart-bar ${day.total ? "" : "zero"}"
            style="height:${height}%">
          </div>
        </div>

        <span class="chart-label">${day.label}</span>
      </div>
    `;
  }).join("");
}

function renderBestSelling(delivered) {
  const deliveredIds = new Set(
    delivered.map(order => String(order.id))
  );

  const totals = {};

  orderItems
    .filter(item => deliveredIds.has(String(item.order_id)))
    .forEach(item => {
      const name = item.product_name || "Product";

      if (!totals[name]) {
        totals[name] = {
          quantity: 0,
          sales: 0
        };
      }

      totals[name].quantity += Number(item.quantity || 0);
      totals[name].sales += Number(item.line_total || 0);
    });

  const best = Object.entries(totals)
    .sort((a, b) => b[1].quantity - a[1].quantity)
    .slice(0, 10);

  $("bestSellingProducts").innerHTML = best.length
    ? best.map(([name, data], index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${escapeHTML(name)}</td>
        <td>${data.quantity}</td>
        <td>${money(data.sales)}</td>
      </tr>
    `).join("")
    : '<tr><td colspan="4">No delivered product sales yet.</td></tr>';
}

// ---------------- DASHBOARD MANUAL REFRESH ----------------

$("refreshDashboardButton").addEventListener("click", async function () {
  this.disabled = true;
  this.textContent = "Refreshing...";

  try {
    await loadDashboard();
    showMessage("Dashboard refreshed successfully.");
  } catch (error) {
    showMessage("Refresh failed: " + error.message, true);
  } finally {
    this.disabled = false;
    this.textContent = "↻ Refresh Dashboard";
  }
});

// ---------------- START ----------------

restoreSession();
