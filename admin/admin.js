
"use strict";

// ======================================
// MAN MOHAN DAIRY - COMPLETE ADMIN SYSTEM
// ======================================

const SUPABASE_URL = "https://cscjphfjksvskdvcwrmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_cCbsMG7emUFsfTeL4PKKIA_CV90rZA";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);

let currentUser = null;
let products = [];
let orders = [];
let customers = [];
let orderItems = [];

let activeOrderFilter = "All";
let orderSearchText = "";
let selectedOrderId = null;

const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Processing",
  "Out for Delivery",
  "Delivered",
  "Cancelled"
];

// ======================================
// HELPERS
// ======================================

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
  return "₹" + Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function showMessage(message, isError = false) {
  const box = $("appMessage");
  if (!box) return;

  box.textContent = message;
  box.style.color = isError ? "#b83232" : "#174b35";
}

function showLoginMessage(message) {
  const box = $("loginMessage");
  if (box) box.textContent = message;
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

// ======================================
// ADMIN AUTHENTICATION
// ======================================

async function verifyAdmin(user) {
  if (!user) return false;

  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Admin verification:", error);
    throw new Error("Admin verification failed: " + error.message);
  }

  return Boolean(data);
}

async function showAdmin(user) {
  currentUser = user;

  $("loginScreen").hidden = true;
  $("adminApp").hidden = false;
  $("adminEmailLabel").textContent = user.email || "Administrator";

  await loadAllData();
}

async function hideAdmin() {
  currentUser = null;
  $("adminApp").hidden = true;
  $("loginScreen").hidden = false;
  closeOrderModal();
}

async function checkSession() {
  try {
    const { data, error } = await db.auth.getSession();

    if (error) throw error;

    const user = data.session?.user;

    if (!user) {
      await hideAdmin();
      return;
    }

    const allowed = await verifyAdmin(user);

    if (!allowed) {
      await db.auth.signOut();
      await hideAdmin();

      showLoginMessage(
        "Access denied. This account is not an authorised admin."
      );

      return;
    }

    await showAdmin(user);

  } catch (error) {
    console.error(error);
    await hideAdmin();
    showLoginMessage(error.message);
  }
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const button = $("loginButton");

  button.disabled = true;
  button.textContent = "Signing in...";
  showLoginMessage("");

  try {
    const email = $("adminEmail").value.trim();
    const password = $("adminPassword").value;

    const { data, error } = await db.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    const allowed = await verifyAdmin(data.user);

    if (!allowed) {
      await db.auth.signOut();

      throw new Error(
        "Access denied. This account is not an authorised admin."
      );
    }

    await showAdmin(data.user);

  } catch (error) {
    showLoginMessage(error.message || "Login failed.");

  } finally {
    button.disabled = false;
    button.textContent = "Sign In";
  }
});

$("logoutButton").addEventListener("click", async () => {
  await db.auth.signOut();
  await hideAdmin();
  showLoginMessage("You have been logged out.");
});

// ======================================
// LOAD ALL DATABASE DATA
// ======================================

async function loadAllData() {
  showMessage("Loading real business data...");

  try {
    const results = await Promise.all([
      db.from("products")
        .select("id,name,description,price,unit,image_url,is_available,created_at")
        .order("id", { ascending: false }),

      db.from("orders")
        .select("id,customer_id,total_amount,status,created_at")
        .order("created_at", { ascending: false }),

      db.from("customer_profiles")
        .select("user_id,full_name,phone,address_line,area,city,pincode")
    ]);

    const productResult = results[0];
    const orderResult = results[1];
    const customerResult = results[2];

    if (productResult.error) throw productResult.error;
    if (orderResult.error) throw orderResult.error;
    if (customerResult.error) throw customerResult.error;

    products = productResult.data || [];
    orders = orderResult.data || [];
    customers = customerResult.data || [];

    if (orders.length) {
      const orderIds = orders.map(order => order.id);

      const { data, error } = await db
        .from("order_items")
        .select("id,order_id,product_name,unit,quantity,unit_price,line_total")
        .in("order_id", orderIds);

      if (error) throw error;

      orderItems = data || [];

    } else {
      orderItems = [];
    }

    renderDashboard();
    renderProducts();
    renderOrders();
    renderCustomers();

    if (selectedOrderId !== null) {
      const stillExists = orders.some(
        order => String(order.id) === String(selectedOrderId)
      );

      if (stillExists) {
        renderOrderDetails(selectedOrderId);
      } else {
        closeOrderModal();
      }
    }

    showMessage("Real Supabase data loaded successfully.");

  } catch (error) {
    console.error("Dashboard loading error:", error);

    showMessage(
      "Could not load dashboard data: " + error.message,
      true
    );
  }
}

// ======================================
// DASHBOARD STATS
// ======================================

function renderDashboard() {
  $("totalProducts").textContent = products.length;
  $("totalOrders").textContent = orders.length;
  $("totalCustomers").textContent = customers.length;

  const deliveredSales = orders
    .filter(order => order.status === "Delivered")
    .reduce(
      (sum, order) => sum + Number(order.total_amount || 0),
      0
    );

  $("totalSales").textContent = money(deliveredSales);
}

// ======================================
// PRODUCTS
// ======================================

function renderProducts() {
  const body = $("productList");

  if (!products.length) {
    body.innerHTML = `
      <tr><td colspan="5">No products found.</td></tr>
    `;
    return;
  }

  body.innerHTML = products.map(product => `
    <tr>
      <td>
        <strong>${escapeHTML(product.name)}</strong>
        <br>
        <small>${escapeHTML(product.description || "")}</small>
      </td>

      <td>${escapeHTML(product.unit)}</td>
      <td>${money(product.price)}</td>
      <td>${product.is_available ? "Available" : "Unavailable"}</td>

      <td>
        <button type="button"
          data-edit-product="${product.id}">
          Edit
        </button>

        <button type="button"
          class="delete-button"
          data-delete-product="${product.id}">
          Delete
        </button>
      </td>
    </tr>
  `).join("");
}

$("showProductFormButton").addEventListener("click", () => {
  resetProductForm();
  $("productForm").hidden = false;

  $("productForm").scrollIntoView({
    behavior: "smooth"
  });
});

function resetProductForm() {
  $("productForm").reset();
  $("productId").value = "";
  $("productUnit").value = "500 ml";
  $("productAvailable").checked = true;
  $("productFormTitle").textContent = "Add New Product";
}

$("cancelProductButton").addEventListener("click", () => {
  $("productForm").hidden = true;
  resetProductForm();
});

$("productList").addEventListener("click", async event => {
  const editButton = event.target.closest("[data-edit-product]");
  const deleteButton = event.target.closest("[data-delete-product]");

  if (editButton) {
    const product = products.find(
      item => item.id === Number(editButton.dataset.editProduct)
    );

    if (!product) return;

    $("productId").value = product.id;
    $("productName").value = product.name;
    $("productDescription").value = product.description || "";
    $("productPrice").value = product.price;
    $("productUnit").value = product.unit;
    $("productImage").value = product.image_url || "";
    $("productAvailable").checked = product.is_available;

    $("productFormTitle").textContent = "Edit Product";
    $("productForm").hidden = false;

    $("productForm").scrollIntoView({
      behavior: "smooth"
    });
  }

  if (deleteButton) {
    const id = Number(deleteButton.dataset.deleteProduct);

    if (!confirm("Delete this product from the catalogue?")) return;

    try {
      const { error } = await db
        .from("products")
        .delete()
        .eq("id", id);

      if (error) throw error;

      showMessage("Product deleted successfully.");
      await loadAllData();

    } catch (error) {
      showMessage("Delete failed: " + error.message, true);
    }
  }
});

$("productForm").addEventListener("submit", async event => {
  event.preventDefault();

  const button = $("saveProductButton");

  button.disabled = true;
  button.textContent = "Saving...";

  try {
    const id = $("productId").value;

    const productData = {
      name: $("productName").value.trim(),
      description: $("productDescription").value.trim(),
      price: Number($("productPrice").value),
      unit: $("productUnit").value.trim(),
      image_url: $("productImage").value.trim() || null,
      is_available: $("productAvailable").checked
    };

    if (
      !productData.name ||
      !productData.unit ||
      !Number.isFinite(productData.price) ||
      productData.price <= 0
    ) {
      throw new Error("Please enter valid product details.");
    }

    let result;

    if (id) {
      result = await db
        .from("products")
        .update(productData)
        .eq("id", Number(id));
    } else {
      result = await db
        .from("products")
        .insert(productData);
    }

    if (result.error) throw result.error;

    $("productForm").hidden = true;
    resetProductForm();

    showMessage(id ? "Product updated." : "New product added.");

    await loadAllData();

  } catch (error) {
    showMessage("Product save failed: " + error.message, true);

  } finally {
    button.disabled = false;
    button.textContent = "Save Product";
  }
});

// ======================================
// ORDER HELPERS
// ======================================

function getCustomer(userId) {
  return customers.find(
    customer => customer.user_id === userId
  );
}

function getItemsForOrder(orderId) {
  return orderItems.filter(
    item => String(item.order_id) === String(orderId)
  );
}

// ======================================
// ORDER FILTERS AND SUMMARY
// ======================================

function setupOrderManagement() {
  const table = $("orderList")?.closest("table");

  if (!table || $("orderManagementToolbar")) return;

  table.insertAdjacentHTML("beforebegin", `
    <div id="orderManagementToolbar" class="order-toolbar">

      <div class="order-filter-row">
        <input
          id="orderSearch"
          type="search"
          placeholder="Search order ID, customer or phone..."
        >

        <select id="orderFilter">
          <option value="All">All Orders</option>
          <option value="Pending">Pending</option>
          <option value="Confirmed">Confirmed</option>
          <option value="Processing">Processing</option>
          <option value="Out for Delivery">Out for Delivery</option>
          <option value="Delivered">Delivered</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      <div id="orderSummary" class="order-summary"></div>
    </div>
  `);

  $("orderSearch").addEventListener("input", event => {
    orderSearchText = event.target.value.trim().toLowerCase();
    renderOrders();
  });

  $("orderFilter").addEventListener("change", event => {
    activeOrderFilter = event.target.value;
    renderOrders();
  });
}

function renderOrderSummary() {
  const summary = $("orderSummary");
  if (!summary) return;

  const count = status =>
    orders.filter(order => order.status === status).length;

  summary.innerHTML = `
    <span>Total: ${orders.length}</span>
    <span>Pending: ${count("Pending")}</span>
    <span>Confirmed: ${count("Confirmed")}</span>
    <span>Processing: ${count("Processing")}</span>
    <span>Delivered: ${count("Delivered")}</span>
    <span>Cancelled: ${count("Cancelled")}</span>
  `;
}

function getOrderStatusClass(status) {
  if (status === "Cancelled") return "order-status-cancelled";
  if (status === "Delivered") return "order-status-delivered";
  if (status === "Pending") return "order-status-pending";
  return "";
}

// ======================================
// RENDER ORDERS
// ======================================

function renderOrders() {
  setupOrderManagement();
  renderOrderSummary();

  const body = $("orderList");

  if (!orders.length) {
    body.innerHTML = `
      <tr><td colspan="7">No customer orders found.</td></tr>
    `;
    return;
  }

  const filteredOrders = orders.filter(order => {
    const customer = getCustomer(order.customer_id);

    const matchesStatus =
      activeOrderFilter === "All" ||
      order.status === activeOrderFilter;

    const searchableText = [
      order.id,
      customer?.full_name,
      customer?.phone,
      customer?.city,
      customer?.pincode
    ].join(" ").toLowerCase();

    const matchesSearch =
      !orderSearchText ||
      searchableText.includes(orderSearchText);

    return matchesStatus && matchesSearch;
  });

  if (!filteredOrders.length) {
    body.innerHTML = `
      <tr>
        <td colspan="7">No orders match your search or filter.</td>
      </tr>
    `;
    return;
  }

  body.innerHTML = filteredOrders.map(order => {
    const customer = getCustomer(order.customer_id);
    const items = getItemsForOrder(order.id);

    const itemText = items.map(item => `
      <div>
        ${escapeHTML(item.product_name)}
        × ${escapeHTML(item.quantity)}
      </div>
    `).join("") || "No items found";

    const currentStatus = order.status || "Pending";
    const isCancelled = currentStatus === "Cancelled";

    const availableStatuses = ORDER_STATUSES.includes(currentStatus)
      ? ORDER_STATUSES
      : [...ORDER_STATUSES, currentStatus];

    return `
      <tr class="${isCancelled ? "order-cancelled-row" : ""}">
        <td><strong>#${escapeHTML(order.id)}</strong></td>

        <td>
          <strong>${escapeHTML(customer?.full_name || "Customer")}</strong>
          <br>
          <small>${escapeHTML(customer?.phone || "Phone unavailable")}</small>
          <br>
          <small>
            ${escapeHTML(customer?.address_line || "")}
            ${escapeHTML(customer?.area || "")}
          </small>
        </td>

        <td>${itemText}</td>

        <td><strong>${money(order.total_amount)}</strong></td>

        <td>${formatDate(order.created_at)}</td>

        <td>
          <span class="${getOrderStatusClass(currentStatus)}">
            ${escapeHTML(currentStatus)}
          </span>
        </td>

        <td>
          <button
            type="button"
            data-view-order="${escapeHTML(order.id)}">
            View Details
          </button>

          <div class="order-status-controls">
            <select
              data-order-status="${escapeHTML(order.id)}"
              ${isCancelled ? "disabled" : ""}>
              ${availableStatuses.map(status => `
                <option
                  value="${escapeHTML(status)}"
                  ${currentStatus === status ? "selected" : ""}>
                  ${escapeHTML(status)}
                </option>
              `).join("")}
            </select>

            <button
              type="button"
              class="order-update-button"
              data-update-order="${escapeHTML(order.id)}"
              ${isCancelled ? "disabled" : ""}>
              ${isCancelled ? "Cancelled" : "Save"}
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

// ======================================
// ORDER DETAILS MODAL
// ======================================

function addOrderModalStyles() {
  if ($("orderModalStyles")) return;

  const style = document.createElement("style");
  style.id = "orderModalStyles";

  style.textContent = `
    .order-toolbar {
      margin: 18px 0;
    }

    .order-filter-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 14px;
    }

    .order-filter-row input,
    .order-filter-row select,
    .order-status-controls select {
      min-height: 40px;
      padding: 9px 12px;
      border: 1px solid #d8e0da;
      border-radius: 8px;
      background: #fff;
      font: inherit;
    }

    .order-filter-row input {
      flex: 1;
      min-width: 200px;
    }

    .order-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .order-summary span {
      padding: 8px 12px;
      border-radius: 8px;
      background: #edf4ef;
      color: #174b35;
      font-size: 13px;
      font-weight: 600;
    }

    .order-status-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }

    .order-status-cancelled {
      color: #b83232;
      font-weight: 700;
    }

    .order-status-delivered {
      color: #187443;
      font-weight: 700;
    }

    .order-status-pending {
      color: #a66a00;
      font-weight: 700;
    }

    .order-cancelled-row {
      background: #fff5f5;
    }

    .order-modal[hidden] {
      display: none !important;
    }

    .order-modal {
      position: fixed;
      inset: 0;
      z-index: 9999;
      display: grid;
      place-items: center;
      padding: 16px;
    }

    .order-modal-backdrop {
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,.58);
    }

    .order-modal-card {
      position: relative;
      z-index: 1;
      width: min(760px, 100%);
      max-height: 90vh;
      overflow-y: auto;
      background: #fff;
      border-radius: 14px;
      padding: 24px;
      box-shadow: 0 15px 50px rgba(0,0,0,.2);
    }

    .order-modal-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      border-bottom: 1px solid #e5e9e6;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }

    .order-modal-header h2 {
      margin: 4px 0 0;
    }

    .modal-close-button {
      border: 0;
      background: #f0f3f1;
      border-radius: 8px;
      width: 38px;
      height: 38px;
      font-size: 25px;
      cursor: pointer;
    }

    .invoice-brand {
      color: #174b35;
      font-weight: 800;
      font-size: 20px;
    }

    .invoice-meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      margin: 18px 0;
    }

    .invoice-info-box {
      background: #f6f8f6;
      border-radius: 9px;
      padding: 13px;
      overflow-wrap: anywhere;
    }

    .invoice-info-box h3 {
      font-size: 14px;
      margin: 0 0 8px;
      color: #174b35;
    }

    .invoice-info-box p {
      margin: 4px 0;
      font-size: 14px;
    }

    .invoice-items-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 18px;
      font-size: 14px;
    }

.invoice-items-table th,
    .invoice-items-table td {
      border-bottom: 1px solid #e5e9e6;
      padding: 11px 8px;
      text-align: left;
    }

    .invoice-items-table th:last-child,
    .invoice-items-table td:last-child {
      text-align: right;
    }

    .invoice-total {
      text-align: right;
      font-size: 19px;
      font-weight: 800;
      color: #174b35;
      margin-top: 18px;
    }

    .invoice-note {
      margin-top: 22px;
      padding-top: 12px;
      border-top: 1px solid #e5e9e6;
      color: #66736b;
      font-size: 12px;
    }

    .order-modal-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 22px;
      border-top: 1px solid #e5e9e6;
      padding-top: 16px;
    }

    @media (max-width: 560px) {
      .order-modal-card {
        padding: 16px;
      }

      .invoice-meta-grid {
        grid-template-columns: 1fr;
      }
    }

    @media print {
      body * {
        visibility: hidden !important;
      }

      #orderDetailsContent,
      #orderDetailsContent * {
        visibility: visible !important;
      }

      #orderDetailsContent {
        position: absolute;
        inset: 0;
        width: 100%;
        padding: 20px;
      }

      .order-modal,
      .order-modal-card {
        position: static;
        display: block;
        width: 100%;
        max-height: none;
        overflow: visible;
        padding: 0;
        box-shadow: none;
      }

      .order-modal-header,
      .order-modal-actions,
      .order-modal-backdrop {
        display: none !important;
      }

      .invoice-info-box {
        background: #fff;
        border: 1px solid #ddd;
      }

      .invoice-items-table {
        page-break-inside: avoid;
      }
    }
  `;

  document.head.appendChild(style);
}

function renderOrderDetails(orderId) {
  const order = orders.find(
    item => String(item.id) === String(orderId)
  );

  if (!order) {
    showMessage("Order not found.", true);
    return;
  }

  const customer = getCustomer(order.customer_id);
  const items = getItemsForOrder(order.id);

  const addressParts = [
    customer?.address_line,
    customer?.area,
    customer?.city,
    customer?.pincode
  ].filter(Boolean);

  const address = addressParts.length
    ? addressParts.join(", ")
    : "Address not available in customer profile.";

  const itemRows = items.map(item => `
    <tr>
      <td>
        ${escapeHTML(item.product_name || "Product")}
        <br>
        <small>${escapeHTML(item.unit || "")}</small>
      </td>

      <td>${escapeHTML(item.quantity)}</td>

      <td>${money(item.unit_price)}</td>

      <td>${money(item.line_total)}</td>
    </tr>
  `).join("");

  const subtotal = items.reduce(
    (sum, item) => sum + Number(item.line_total || 0),
    0
  );

  const hasItems = items.length > 0;

  $("orderDetailsContent").innerHTML = `
    <div class="invoice-brand">MAN MOHAN DAIRY</div>
    <p>Fresh essentials for your everyday mornings</p>

    <div class="invoice-meta-grid">
      <div class="invoice-info-box">
        <h3>Order Information</h3>
        <p><strong>Order ID:</strong> #${escapeHTML(order.id)}</p>
        <p><strong>Date:</strong> ${escapeHTML(formatDate(order.created_at))}</p>
        <p><strong>Status:</strong> ${escapeHTML(order.status || "Pending")}</p>
      </div>

      <div class="invoice-info-box">
        <h3>Customer Information</h3>
        <p><strong>Name:</strong> ${escapeHTML(customer?.full_name || "Customer")}</p>
        <p><strong>Phone:</strong> ${escapeHTML(customer?.phone || "Not available")}</p>
        <p><strong>Address:</strong> ${escapeHTML(address)}</p>
      </div>
    </div>

    <h3>Order Items</h3>

    <table class="invoice-items-table">
      <thead>
        <tr>
          <th>Product</th>
          <th>Qty</th>
          <th>Unit Price</th>
          <th>Total</th>
        </tr>
      </thead>

      <tbody>
        ${hasItems ? itemRows : `
          <tr>
            <td colspan="4">No order items are available.</td>
          </tr>
        `}
      </tbody>
    </table>

    <div class="invoice-total">
      Order Total: ${money(order.total_amount)}
    </div>

    <p class="invoice-note">
      ${hasItems && Math.abs(subtotal - Number(order.total_amount || 0)) > 0.01
        ? "The item total differs from the saved order total. The invoice displays the saved order total."
        : "This invoice reflects the order information currently saved in the Man Mohan Dairy database."}
      <br>
      Payment information is not displayed because a verified payment record is not available in this order data.
    </p>
  `;

  selectedOrderId = order.id;
  $("orderModalTitle").textContent = "Order #" + order.id;
  $("orderDetailsModal").hidden = false;

  document.body.style.overflow = "hidden";
}

function closeOrderModal() {
  const modal = $("orderDetailsModal");

  if (modal) modal.hidden = true;

  selectedOrderId = null;
  document.body.style.overflow = "";
}

function openInvoicePrint() {
  if (selectedOrderId === null) return;

  window.print();
}

// ======================================
// ORDER EVENTS
// ======================================

$("orderList").addEventListener("click", async event => {
  const viewButton = event.target.closest("[data-view-order]");
  const updateButton = event.target.closest("[data-update-order]");

  if (viewButton) {
    renderOrderDetails(viewButton.dataset.viewOrder);
    return;
  }

  if (!updateButton) return;

  const id = Number(updateButton.dataset.updateOrder);
  const order = orders.find(item => Number(item.id) === id);

  if (!order) return;

  if (order.status === "Cancelled") {
    showMessage("Cancelled orders cannot be reactivated.", true);
    return;
  }

  const select = $("orderList").querySelector(
    `[data-order-status="${id}"]`
  );

  const status = select?.value;

  if (!status || !ORDER_STATUSES.includes(status)) {
    showMessage("Please select a valid order status.", true);
    return;
  }

  if (status === order.status) {
    showMessage("No status change was made.");
    return;
  }

  if (status === "Cancelled") {
    const confirmed = confirm(
      `Are you sure you want to mark Order #${id} as Cancelled?`
    );

    if (!confirmed) {
      select.value = order.status;
      return;
    }
  }

  updateButton.disabled = true;
  updateButton.textContent = "Saving...";

  try {
    const { error } = await db
      .from("orders")
      .update({ status })
      .eq("id", id);

    if (error) throw error;

    showMessage(
      `Order #${id} status updated to ${status}.`
    );

    await loadAllData();

  } catch (error) {
    console.error("Order update error:", error);

    showMessage(
      "Order update failed: " + error.message,
      true
    );

  } finally {
    updateButton.disabled = false;
    updateButton.textContent = "Save";
  }
});
// ======================================
// MODAL EVENTS
// ======================================

$("closeOrderModal").addEventListener("click", closeOrderModal);
$("closeOrderModalBottom").addEventListener("click", closeOrderModal);

$("printInvoiceButton").addEventListener("click", openInvoicePrint);

$("orderDetailsModal").addEventListener("click", event => {
  if (event.target.matches("[data-close-order-modal]")) {
    closeOrderModal();
  }
});

document.addEventListener("keydown", event => {
  if (
    event.key === "Escape" &&
    !$("orderDetailsModal").hidden
  ) {
    closeOrderModal();
  }
});

// ======================================
// CUSTOMERS
// ======================================

function renderCustomers() {
  const body = $("customerList");

  if (!customers.length) {
    body.innerHTML = `
      <tr><td colspan="5">No customer profiles found.</td></tr>
    `;
    return;
  }

  body.innerHTML = customers.map(customer => `
    <tr>
      <td>${escapeHTML(customer.full_name || "—")}</td>
      <td>${escapeHTML(customer.phone || "—")}</td>

      <td>
        ${escapeHTML(customer.address_line || "")}
        ${escapeHTML(customer.area || "")}
      </td>

      <td>${escapeHTML(customer.city || "—")}</td>
      <td>${escapeHTML(customer.pincode || "—")}</td>
    </tr>
  `).join("");
}

// ======================================
// NAVIGATION
// ======================================

document.querySelectorAll(".navigation a").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".navigation a")
      .forEach(item => item.classList.remove("active"));

    link.classList.add("active");
  });
});

// ======================================
// INITIALISE
// ======================================

addOrderModalStyles();

checkSession();

db.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT") {
    hideAdmin();
  }
});
