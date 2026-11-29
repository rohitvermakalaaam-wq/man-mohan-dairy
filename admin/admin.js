
"use strict";

// ======================================
// MAN MOHAN DAIRY - COMPLETE ADMIN SYSTEM
// ======================================

const SUPABASE_URL = "https://cscjphfjksvskdvcwrmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_cCbsMG7emUFsfTeL4PKKIA_CV90rZA";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = (id) => document.getElementById(id);

let currentUser = null;
let products = [];
let orders = [];
let customers = [];
let orderItems = [];

let activeOrderFilter = "All";
let orderSearchText = "";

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

  return new Date(value).toLocaleString("en-IN", {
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
      <tr>
        <td colspan="5">No products found.</td>
      </tr>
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
        <button
          type="button"
          data-edit-product="${product.id}"
        >
          Edit
        </button>

        <button
          type="button"
          class="delete-button"
          data-delete-product="${product.id}"
        >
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
// ORDERS - ADVANCED ORDER MANAGEMENT
// ======================================

function getCustomer(userId) {
  return customers.find(
    customer => customer.user_id === userId
  );
}

function getItemsForOrder(orderId) {
  return orderItems.filter(
    item => item.order_id === orderId
  );
}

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

  const style = document.createElement("style");

  style.textContent = `
    .order-toolbar {
      margin: 18px 0;
    }

    .order-filter-row {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 14px;
    }

    .order-filter-row input,
    .order-filter-row select {
      min-height: 42px;
      padding: 10px 12px;
      border: 1px solid #d8e0da;
      border-radius: 8px;
      font: inherit;
      background: white;
    }

    .order-filter-row input {
      flex: 1;
      min-width: 200px;
    }

    .order-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }

    .order-summary span {
      padding: 8px 12px;
      border-radius: 8px;
      background: #edf4ef;
      color: #174b35;
      font-size: 13px;
      font-weight: 600;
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

    .order-update-button:disabled {
      opacity: .5;
      cursor: not-allowed;
    }
  `;

  document.head.appendChild(style);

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
  if (status === "Cancelled") {
    return "order-status-cancelled";
  }

  if (status === "Delivered") {
    return "order-status-delivered";
  }

  if (status === "Pending") {
    return "order-status-pending";
  }

  return "";
}

function renderOrders() {
  setupOrderManagement();
  renderOrderSummary();

  const body = $("orderList");

  if (!orders.length) {
    body.innerHTML = `
      <tr>
        <td colspan="7">No customer orders found.</td>
      </tr>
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
        <td colspan="7">
          No orders match your search or filter.
        </td>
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
        <small>(${money(item.line_total)})</small>
      </div>
    `).join("") || "No items found";

    const currentStatus = order.status || "Pending";

    const availableStatuses = ORDER_STATUSES.includes(currentStatus)
      ? ORDER_STATUSES
      : [...ORDER_STATUSES, currentStatus];

    const isCancelled = currentStatus === "Cancelled";

    return `
      <tr class="${isCancelled ? "order-cancelled-row" : ""}">

        <td>
          <strong>#${escapeHTML(order.id)}</strong>
        </td>

        <td>
          <strong>
            ${escapeHTML(customer?.full_name || "Customer")}
          </strong>

          <br>
          <small>
            ${escapeHTML(customer?.phone || "Phone unavailable")}
          </small>

          <br>
          <small>
            ${escapeHTML(customer?.address_line || "")}
            ${escapeHTML(customer?.area || "")}
          </small>

          <br>
          <small>
            ${escapeHTML(customer?.city || "")}
            ${escapeHTML(customer?.pincode || "")}
          </small>
        </td>

        <td>${itemText}</td>

        <td>
          <strong>${money(order.total_amount)}</strong>
        </td>

        <td>${formatDate(order.created_at)}</td>

        <td>
          <span class="${getOrderStatusClass(currentStatus)}">
            ${escapeHTML(currentStatus)}
          </span>
        </td>

        <td>
          <select
            data-order-status="${order.id}"
            ${isCancelled ? "disabled" : ""}
          >
            ${availableStatuses.map(status => `
              <option
                value="${escapeHTML(status)}"
                ${currentStatus === status ? "selected" : ""}
              >
                ${escapeHTML(status)}
              </option>
            `).join("")}
          </select>

          <button
            type="button"
            class="order-update-button"
            data-update-order="${order.id}"
            ${isCancelled ? "disabled" : ""}
          >
            ${isCancelled ? "Cancelled" : "Save"}
          </button>
        </td>

      </tr>
    `;
  }).join("");
}

$("orderList").addEventListener("click", async event => {
  const button = event.target.closest("[data-update-order]");

  if (!button) return;

  const id = Number(button.dataset.updateOrder);

  const order = orders.find(item => item.id === id);

  if (!order) return;

  if (order.status === "Cancelled") {
    showMessage(
      "Cancelled orders cannot be reactivated.",
      true
    );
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

  button.disabled = true;
  button.textContent = "Saving...";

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
    button.disabled = false;
    button.textContent = "Save";
  }
});

// ======================================
// CUSTOMERS
// ======================================

function renderCustomers() {
  const body = $("customerList");

  if (!customers.length) {
    body.innerHTML = `
      <tr>
        <td colspan="5">No customer profiles found.</td>
      </tr>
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
// START
// ======================================

checkSession();

db.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    hideAdmin();
  }
});
