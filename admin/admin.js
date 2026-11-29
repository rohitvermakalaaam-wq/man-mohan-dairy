
/* =========================================================
   MAN MOHAN DAIRY — REAL ADMIN PANEL + SALES ANALYTICS
   Sales are calculated from Delivered orders.
   ========================================================= */

const SUPABASE_URL = "https://cscjphfjksvskdvcwrmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_cCbsMG7emUFsfTeL4PKKIA_CV90rZA";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = id => document.getElementById(id);

let currentAdmin = null;
let products = [];
let orders = [];
let customers = [];
let selectedOrder = null;
let orderItems = [];

const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Processing",
  "Out for Delivery",
  "Delivered",
  "Cancelled"
];

/* -------------------- HELPERS -------------------- */

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function money(value) {
  return "₹" + Number(value || 0).toFixed(2);
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function showMessage(message, isError = false) {
  const element = $("appMessage");
  if (!element) return;

  element.textContent = message;
  element.className = isError ? "message error" : "message success";
  element.hidden = false;
}

function clearMessage() {
  const element = $("appMessage");
  if (element) {
    element.textContent = "";
    element.hidden = true;
  }
}

function setLoginMessage(message, isError = false) {
  const element = $("loginMessage");
  if (!element) return;

  element.textContent = message;
  element.className = isError ? "message error" : "message";
}

function setButtonLoading(button, loading, loadingText = "Please wait...") {
  if (!button) return;

  if (loading) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = loadingText;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) {
      button.textContent = button.dataset.originalText;
    }
  }
}

/* -------------------- DATE HELPERS -------------------- */

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isDelivered(order) {
  return String(order.status || "").trim().toLowerCase() === "delivered";
}

function getDeliveredOrders() {
  return orders.filter(isDelivered);
}

/* -------------------- ADMIN AUTHORIZATION -------------------- */

async function verifyAdmin(user) {
  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Admin verification error:", error);
    throw new Error(
      "Admin verification failed. Check admin_users table permissions."
    );
  }

  if (!data) {
    throw new Error("This account is not authorised as an administrator.");
  }

  return true;
}

async function showAdminApplication(user) {
  try {
    await verifyAdmin(user);

    currentAdmin = user;
    $("loginScreen").hidden = true;
    $("adminApp").hidden = false;
    $("adminEmailLabel").textContent = user.email || "";

    clearMessage();
    await loadAllData();

  } catch (error) {
    console.error(error);
    currentAdmin = null;

    await db.auth.signOut();

    $("adminApp").hidden = true;
    $("loginScreen").hidden = false;
    setLoginMessage(error.message, true);
  }
}

async function handleLogin(event) {
  event.preventDefault();

  const email = $("adminEmail").value.trim();
  const password = $("adminPassword").value;
  const button = $("loginButton");

  setButtonLoading(button, true, "Signing in...");
  setLoginMessage("");

  try {
    const { data, error } = await db.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;
    await showAdminApplication(data.user);

  } catch (error) {
    console.error(error);
    setLoginMessage(error.message || "Login failed.", true);

  } finally {
    setButtonLoading(button, false);
  }
}

async function handleLogout() {
  const { error } = await db.auth.signOut();

  if (error) {
    showMessage(error.message, true);
    return;
  }

  currentAdmin = null;
  products = [];
  orders = [];
  customers = [];
  orderItems = [];

  $("adminApp").hidden = true;
  $("loginScreen").hidden = false;
  $("adminPassword").value = "";

  setLoginMessage("You have been signed out.");
}

/* -------------------- LOAD ALL DATA -------------------- */

async function loadAllData() {
  clearMessage();

  await Promise.all([
    loadProducts(),
    loadOrders(),
    loadCustomers()
  ]);

  updateDashboard();
}

async function loadProducts() {
  const { data, error } = await db
    .from("products")
    .select("id,name,description,price,unit,image_url,is_available")
    .order("id", { ascending: false });

  if (error) {
    console.error("Products error:", error);
    $("productList").innerHTML =
      `<tr><td colspan="5">Unable to load products: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  products = data || [];
  renderProducts();
}

async function loadOrders() {
  const { data, error } = await db
    .from("orders")
    .select("id,customer_id,total_amount,status,created_at,delivery_instructions")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Orders error:", error);
    $("orderList").innerHTML =
      `<tr><td colspan="7">Unable to load orders: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  orders = data || [];
  const orderIds = orders.map(order => order.id);

  if (orderIds.length) {
    const { data: items, error: itemsError } = await db
      .from("order_items")
      .select("id,order_id,product_id,product_name,unit,quantity,unit_price,line_total")
      .in("order_id", orderIds);

    if (itemsError) {
      console.error("Order items error:", itemsError);
      orderItems = [];
      showMessage(
        "Orders loaded, but some order item details could not be loaded.",
        true
      );
    } else {
      orderItems = items || [];
    }
  } else {
    orderItems = [];
  }

  renderOrders();
}

async function loadCustomers() {
  const { data, error } = await db
    .from("customer_profiles")
    .select("id,full_name,phone,address_line,area,city,pincode")
    .order("full_name", { ascending: true });

  if (error) {
    console.error("Customers error:", error);
    $("customerList").innerHTML =
      `<tr><td colspan="5">Unable to load customers: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  customers = data || [];
  renderCustomers();
}

/* -------------------- MAIN DASHBOARD + ANALYTICS -------------------- */

function updateDashboard() {
  $("totalProducts").textContent = products.length;
  $("totalOrders").textContent = orders.length;
  $("totalCustomers").textContent = customers.length;

  const deliveredOrders = getDeliveredOrders();

  const deliveredSales = deliveredOrders.reduce(
    (sum, order) => sum + Number(order.total_amount || 0),
    0
  );

  $("totalSales").textContent = money(deliveredSales);

  renderSalesAnalytics();
}

function renderSalesAnalytics() {
  const deliveredOrders = getDeliveredOrders();
  const now = new Date();
  const todayKey = localDateKey(now);
  const month = now.getMonth();
  const year = now.getFullYear();

  const todayOrders = deliveredOrders.filter(order => {
    if (!order.created_at) return false;
    return localDateKey(new Date(order.created_at)) === todayKey;
  });

  const monthlyOrders = deliveredOrders.filter(order => {
    if (!order.created_at) return false;
    const date = new Date(order.created_at);
    return date.getMonth() === month && date.getFullYear() === year;
  });

  const todayRevenue = todayOrders.reduce(
    (sum, order) => sum + Number(order.total_amount || 0),
    0
  );

  const monthlyRevenue = monthlyOrders.reduce(
    (sum, order) => sum + Number(order.total_amount || 0),
    0
  );

  const totalDeliveredRevenue = deliveredOrders.reduce(
    (sum, order) => sum + Number(order.total_amount || 0),
    0
  );

  const averageOrderValue = deliveredOrders.length
    ? totalDeliveredRevenue / deliveredOrders.length
    : 0;

  $("todaySales").textContent = money(todayRevenue);
  $("monthlySales").textContent = money(monthlyRevenue);
  $("averageOrderValue").textContent = money(averageOrderValue);
  $("deliveredOrderCount").textContent = deliveredOrders.length;

  renderSalesChart(deliveredOrders);
  renderBestSellingProducts(deliveredOrders);
}

/* -------------------- LAST 7 DAYS SALES CHART -------------------- */

function renderSalesChart(deliveredOrders) {
  const container = $("salesChart");
  const dailyTotals = {};
  const days = [];

  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - offset);

    const key = localDateKey(date);

    dailyTotals[key] = 0;
    days.push({
      key,
      label: date.toLocaleDateString("en-IN", { weekday: "short" })
    });
  }

  deliveredOrders.forEach(order => {
    if (!order.created_at) return;

    const key = localDateKey(new Date(order.created_at));

    if (Object.prototype.hasOwnProperty.call(dailyTotals, key)) {
      dailyTotals[key] += Number(order.total_amount || 0);
    }
  });

  const maxValue = Math.max(
    ...days.map(day => dailyTotals[day.key]),
    0
  );

  if (!deliveredOrders.length || maxValue === 0) {
    container.innerHTML =
      `<div class="analytics-empty">No delivered sales recorded in the last 7 days.</div>`;
    return;
  }

  container.innerHTML = days.map(day => {
    const value = dailyTotals[day.key];
    const height = maxValue > 0 ? (value / maxValue) * 100 : 0;

    return `
      <div class="chart-column">
        <span class="chart-value">${value ? money(value) : "₹0"}</span>
        <div class="chart-bar-wrap">
          <div class="chart-bar ${value === 0 ? "zero" : ""}"
            style="height:${Math.max(height, 2)}%"
            title="${escapeHTML(day.key)}: ${money(value)}">
          </div>
        </div>
        <span class="chart-label">${escapeHTML(day.label)}</span>
      </div>
    `;
  }).join("");
}
/* -------------------- BEST-SELLING PRODUCTS -------------------- */

function renderBestSellingProducts(deliveredOrders) {
  const container = $("bestSellingProducts");

  if (!deliveredOrders.length) {
    container.innerHTML =
      `<tr><td colspan="4" class="analytics-empty">No delivered orders available yet.</td></tr>`;
    return;
  }

  const deliveredIds = new Set(
    deliveredOrders.map(order => String(order.id))
  );

  const totals = {};

  orderItems.forEach(item => {
    if (!deliveredIds.has(String(item.order_id))) return;

    const name = String(item.product_name || "Unnamed Product");
    const unit = String(item.unit || "");
    const key = `${name}__${unit}`;

    if (!totals[key]) {
      totals[key] = {
        name,
        unit,
        quantity: 0,
        revenue: 0
      };
    }

    totals[key].quantity += Number(item.quantity || 0);

    const lineTotal = item.line_total != null
      ? Number(item.line_total)
      : Number(item.quantity || 0) * Number(item.unit_price || 0);

    totals[key].revenue += lineTotal;
  });

  const ranking = Object.values(totals)
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5);

  if (!ranking.length) {
    container.innerHTML =
      `<tr><td colspan="4" class="analytics-empty">No product sales details found for delivered orders.</td></tr>`;
    return;
  }

  container.innerHTML = ranking.map((item, index) => `
    <tr>
      <td><strong>#${index + 1}</strong></td>
      <td>
        <strong>${escapeHTML(item.name)}</strong>
        ${item.unit ? `<br><small>${escapeHTML(item.unit)}</small>` : ""}
      </td>
      <td>${item.quantity}</td>
      <td>${money(item.revenue)}</td>
    </tr>
  `).join("");
}

/* -------------------- PRODUCTS -------------------- */

function renderProducts() {
  const list = $("productList");

  if (!products.length) {
    list.innerHTML =
      `<tr><td colspan="5">No products found. Add your first product.</td></tr>`;
    updateDashboard();
    return;
  }

  list.innerHTML = products.map(product => `
    <tr>
      <td>
        <strong>${escapeHTML(product.name)}</strong>
        <br>
        <small>${escapeHTML(product.description || "")}</small>
      </td>
      <td>${escapeHTML(product.unit || "—")}</td>
      <td>${money(product.price)}</td>
      <td>
        <span class="status ${product.is_available ? "success" : "cancelled"}">
          ${product.is_available ? "Available" : "Unavailable"}
        </span>
      </td>
      <td>
        <button type="button" data-edit-product="${escapeHTML(product.id)}">
          Edit
        </button>
        <button type="button" data-toggle-product="${escapeHTML(product.id)}">
          ${product.is_available ? "Disable" : "Enable"}
        </button>
      </td>
    </tr>
  `).join("");

  updateDashboard();
}

function resetProductForm() {
  $("productForm").reset();
  $("productId").value = "";
  $("productUnit").value = "500 ml";
  $("productAvailable").checked = true;
  $("productFormTitle").textContent = "Add New Product";
  $("saveProductButton").textContent = "Save Product";
}

function openNewProductForm() {
  resetProductForm();
  $("productForm").hidden = false;
  $("productName").focus();
}

function editProduct(productId) {
  const product = products.find(
    item => String(item.id) === String(productId)
  );

  if (!product) return;

  $("productId").value = product.id;
  $("productName").value = product.name || "";
  $("productDescription").value = product.description || "";
  $("productPrice").value = product.price ?? "";
  $("productUnit").value = product.unit || "";
  $("productImage").value = product.image_url || "";
  $("productAvailable").checked = Boolean(product.is_available);

  $("productFormTitle").textContent = "Edit Product";
  $("saveProductButton").textContent = "Update Product";
  $("productForm").hidden = false;

  $("productForm").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

async function saveProduct(event) {
  event.preventDefault();
  if (!currentAdmin) return;

  const id = $("productId").value;
  const name = $("productName").value.trim();
  const description = $("productDescription").value.trim();
  const price = Number($("productPrice").value);
  const unit = $("productUnit").value.trim();
  const imageUrl = $("productImage").value.trim();
  const isAvailable = $("productAvailable").checked;

  if (!name || !unit || !Number.isFinite(price) || price <= 0) {
    showMessage("Enter a valid product name, unit and price.", true);
    return;
  }

  const payload = {
    name,
    description,
    price,
    unit,
    image_url: imageUrl || null,
    is_available: isAvailable
  };

  const button = $("saveProductButton");
  setButtonLoading(button, true, "Saving...");

  try {
    let result;

    if (id) {
      result = await db.from("products").update(payload).eq("id", id);
    } else {
      result = await db.from("products").insert(payload);
    }

    if (result.error) throw result.error;

    $("productForm").hidden = true;
    resetProductForm();

    await loadProducts();
    showMessage(id ? "Product updated successfully." : "Product added successfully.");

  } catch (error) {
    console.error("Save product error:", error);
    showMessage(error.message || "Unable to save product.", true);

  } finally {
    setButtonLoading(button, false);
  }
}

async function toggleProductAvailability(productId) {
  const product = products.find(
    item => String(item.id) === String(productId)
  );

  if (!product) return;

  const nextValue = !product.is_available;

  const { error } = await db
    .from("products")
    .update({ is_available: nextValue })
    .eq("id", productId);

  if (error) {
    showMessage(error.message, true);
    return;
  }

  await loadProducts();

  showMessage(
    nextValue
      ? "Product is now available to customers."
      : "Product has been disabled for customers."
  );
}

/* -------------------- ORDERS -------------------- */

function getCustomer(customerId) {
  return customers.find(
    customer => String(customer.id) === String(customerId)
  );
}

function getItemsForOrder(orderId) {
  return orderItems.filter(
    item => String(item.order_id) === String(orderId)
  );
}

function renderOrders() {
  const list = $("orderList");

  if (!orders.length) {
    list.innerHTML =
      `<tr><td colspan="7">No customer orders have been placed yet.</td></tr>`;
    updateDashboard();
    return;
  }

  list.innerHTML = orders.map(order => {
    const customer = getCustomer(order.customer_id);
    const items = getItemsForOrder(order.id);

    const itemSummary = items.length
      ? items.map(item =>
          `${escapeHTML(item.product_name)} × ${Number(item.quantity)}`
        ).join("<br>")
      : "Item details unavailable";

    const statusOptions = ORDER_STATUSES.map(status => `
      <option value="${escapeHTML(status)}"
        ${order.status === status ? "selected" : ""}>
        ${escapeHTML(status)}
      </option>
    `).join("");

    return `
      <tr>
        <td>#${escapeHTML(order.id)}</td>
        <td>
          <strong>${escapeHTML(customer?.full_name || "Customer")}</strong>
          <br>
          <small>${escapeHTML(customer?.phone || "")}</small>
        </td>
        <td>${itemSummary}</td>
        <td>${money(order.total_amount)}</td>
        <td>${formatDate(order.created_at)}</td>
        <td>
          <select data-order-status="${escapeHTML(order.id)}">
            ${statusOptions}
          </select>
        </td>
        <td>
          <button type="button" data-view-order="${escapeHTML(order.id)}">
            View Details
          </button>
        </td>
      </tr>
    `;
  }).join("");

  updateDashboard();
}

async function updateOrderStatus(orderId, newStatus) {
  if (!ORDER_STATUSES.includes(newStatus)) return;

  const order = orders.find(
    item => String(item.id) === String(orderId)
  );

  if (!order || order.status === newStatus) return;

  const confirmed = window.confirm(
    `Change order #${orderId} status to "${newStatus}"?`
  );

  if (!confirmed) {
    renderOrders();
    return;
  }

  const { error } = await db
    .from("orders")
    .update({ status: newStatus })
    .eq("id", orderId);

  if (error) {
    console.error("Order status update error:", error);
    showMessage(error.message, true);
    renderOrders();
    return;
  }

  await loadOrders();
  updateDashboard();

  showMessage(`Order #${orderId} status updated to ${newStatus}.`);
}

/* -------------------- ORDER DETAILS -------------------- */

function openOrderDetails(orderId) {
  const order = orders.find(
    item => String(item.id) === String(orderId)
  );

  if (!order) {
    showMessage("Order not found.", true);
    return;
  }

  selectedOrder = order;

  const customer = getCustomer(order.customer_id);
  const items = getItemsForOrder(order.id);

  const address = customer
    ? [
        customer.address_line,
        customer.area,
        customer.city,
        customer.pincode
      ].filter(Boolean).join(", ")
    : "Address unavailable";

  const itemRows = items.length
    ? items.map(item => `
        <tr>
          <td>${escapeHTML(item.product_name)}</td>
          <td>${escapeHTML(item.unit || "—")}</td>
          <td>${Number(item.quantity)}</td>
          <td>${money(item.unit_price)}</td>
          <td>${money(item.line_total)}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="5">No item details found.</td></tr>`;

  $("orderDetailsContent").innerHTML = `
    <div class="invoice-details">
      <h3>Order #${escapeHTML(order.id)}</h3>
      <p><strong>Date:</strong> ${formatDate(order.created_at)}</p>
      <p><strong>Status:</strong> ${escapeHTML(order.status || "—")}</p>
      <hr>
      <h3>Customer Details</h3>
      <p><strong>Name:</strong> ${escapeHTML(customer?.full_name || "—")}</p>
      <p><strong>Phone:</strong> ${escapeHTML(customer?.phone || "—")}</p>
      <p><strong>Address:</strong> ${escapeHTML(address)}</p>
      <h3>Delivery Instructions</h3>
      <p>${escapeHTML(order.delivery_instructions || "No special delivery instructions.")}</p>
      <h3>Order Items</h3>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Product</th><th>Unit</th><th>Qty</th><th>Price</th><th>Total</th>
            </tr>
          </thead>
          <tbody>${itemRows}</tbody>
        </table>
      </div>
      <h3 class="invoice-total">Order Total: ${money(order.total_amount)}</h3>
      <p class="muted">This is an order receipt, not a GST tax invoice.</p>
    </div>
  `;

  $("orderDetailsModal").hidden = false;
  document.body.classList.add("modal-open");
}

function closeOrderDetails() {
  $("orderDetailsModal").hidden = true;
  document.body.classList.remove("modal-open");
  selectedOrder = null;
}

function printOrderInvoice() {
  if (!selectedOrder) return;

  const order = selectedOrder;
  const customer = getCustomer(order.customer_id);
  const items = getItemsForOrder(order.id);

  const address = customer
    ? [
        customer.address_line,
        customer.area,
        customer.city,
        customer.pincode
      ].filter(Boolean).join(", ")
    : "Address unavailable";

  const rows = items.map(item => `
    <tr>
      <td>${escapeHTML(item.product_name)}</td>
      <td>${escapeHTML(item.unit || "—")}</td>
      <td>${Number(item.quantity)}</td>
      <td>${money(item.unit_price)}</td>
      <td>${money(item.line_total)}</td>
    </tr>
  `).join("");

  const printWindow = window.open("", "_blank");

  if (!printWindow) {
    showMessage("Please allow pop-ups to print the invoice.", true);
    return;
  }

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Order Receipt #${escapeHTML(order.id)}</title>
      <style>
        body{font-family:Arial,sans-serif;color:#222;max-width:800px;margin:30px auto;padding:20px}
        h1,h2{color:#174b35}
        .muted{color:#666}
        .section{margin-top:25px}
        table{width:100%;border-collapse:collapse;margin-top:12px}
        th,td{padding:10px;border:1px solid #ddd;text-align:left}
        th{background:#f1f5f2}
        .total{text-align:right;font-size:20px;font-weight:bold;margin-top:20px}
        @media print{body{margin:0;padding:10px}.no-print{display:none}}
      </style>
    </head>
    <body>
      <h1>Man Mohan Dairy</h1>
      <p class="muted">Fresh essentials for your everyday mornings</p>
      <hr>
      <h2>Order Receipt #${escapeHTML(order.id)}</h2>
      <p><strong>Date:</strong> ${formatDate(order.created_at)}</p>
      <p><strong>Status:</strong> ${escapeHTML(order.status || "—")}</p>
      <div class="section">
        <h3>Customer Details</h3>
        <p><strong>Name:</strong> ${escapeHTML(customer?.full_name || "—")}</p>
        <p><strong>Phone:</strong> ${escapeHTML(customer?.phone || "—")}</p>
        <p><strong>Address:</strong> ${escapeHTML(address)}</p>
      </div>
      <div class="section">
        <h3>Delivery Instructions</h3>
        <p>${escapeHTML(order.delivery_instructions || "No special instructions.")}</p>
      </div>
      <div class="section">
        <h3>Items</h3>
        <table>
          <thead>
            <tr><th>Product</th><th>Unit</th><th>Qty</th><th>Price</th><th>Total</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="total">Total: ${money(order.total_amount)}</p>
      <p class="muted">This receipt is for order reference only and is not a GST tax invoice.</p>
      <button class="no-print" onclick="window.print()">Print / Save as PDF</button>
    </body>
    </html>
  `);

  printWindow.document.close();
}

/* -------------------- CUSTOMERS -------------------- */

function renderCustomers() {
  const list = $("customerList");

  if (!customers.length) {
    list.innerHTML =
      `<tr><td colspan="5">No registered customers found.</td></tr>`;
    updateDashboard();
    return;
  }

  list.innerHTML = customers.map(customer => `
    <tr>
      <td>${escapeHTML(customer.full_name || "—")}</td>
      <td>${escapeHTML(customer.phone || "—")}</td>
      <td>
        ${escapeHTML(customer.address_line || "—")}
        ${customer.area ? `<br><small>${escapeHTML(customer.area)}</small>` : ""}
      </td>
      <td>${escapeHTML(customer.city || "—")}</td>
      <td>${escapeHTML(customer.pincode || "—")}</td>
    </tr>
  `).join("");

  updateDashboard();
}

/* -------------------- EVENT LISTENERS -------------------- */

$("loginForm").addEventListener("submit", handleLogin);
$("logoutButton").addEventListener("click", handleLogout);

$("showProductFormButton").addEventListener("click", openNewProductForm);
$("productForm").addEventListener("submit", saveProduct);

$("cancelProductButton").addEventListener("click", () => {
  $("productForm").hidden = true;
  resetProductForm();
});

$("productList").addEventListener("click", event => {
  const editButton = event.target.closest("[data-edit-product]");
  const toggleButton = event.target.closest("[data-toggle-product]");

  if (editButton) editProduct(editButton.dataset.editProduct);
  if (toggleButton) toggleProductAvailability(toggleButton.dataset.toggleProduct);
});

$("orderList").addEventListener("click", event => {
  const viewButton = event.target.closest("[data-view-order]");
  if (viewButton) openOrderDetails(viewButton.dataset.viewOrder);
});

$("orderList").addEventListener("change", event => {
  const select = event.target.closest("[data-order-status]");
  if (select) updateOrderStatus(select.dataset.orderStatus, select.value);
});

$("closeOrderModal").addEventListener("click", closeOrderDetails);
$("closeOrderModalBottom").addEventListener("click", closeOrderDetails);
$("printInvoiceButton").addEventListener("click", printOrderInvoice);

$("orderDetailsModal").addEventListener("click", event => {
  if (event.target.matches("[data-close-order-modal]")) {
    closeOrderDetails();
  }
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("orderDetailsModal").hidden) {
    closeOrderDetails();
  }
});

/* -------------------- AUTH SESSION -------------------- */

async function initializeAdmin() {
  const { data, error } = await db.auth.getSession();

  if (error) {
    setLoginMessage(error.message, true);
    return;
  }

  if (data.session?.user) {
    await showAdminApplication(data.session.user);
  } else {
    $("loginScreen").hidden = false;
    $("adminApp").hidden = true;
  }
}

db.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT") {
    currentAdmin = null;
    $("adminApp").hidden = true;
    $("loginScreen").hidden = false;
  }
});

initializeAdmin();
