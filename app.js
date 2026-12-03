
// MAN MOHAN DAIRY - CUSTOMER WEBSITE
// Supabase publishable key only. Never use service_role key here.

const SUPABASE_URL = "https://cscjphfjksvskdvcwrmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_sEY2QAom4NSLIFuZo6Z78g_2WOgNhXP";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let products = [];
let activeCategory = "All";
let cart = {};
let currentUser = null;
let placingOrder = false;
let selectedDeliveryLocation = null;

const grid = document.getElementById("productGrid");
const empty = document.getElementById("emptyState");
const drawer = document.getElementById("cartDrawer");
const overlay = document.getElementById("overlay");
const modal = document.getElementById("noticeModal");

const money = n => "₹" + Number(n || 0).toLocaleString("en-IN");
const PAYMENT_METHOD = "Cash on Delivery";
// Keep disabled until the online-order SQL migration and Edge Function are deployed and Test Mode is verified.
const ONLINE_PAYMENT_ENABLED = false;

// ---------------- COMMON HELPERS ----------------

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function isTrue(value) {
  return value === true || value === "true" || value === 1;
}

function isLakhimpurDeliveryCity(city) {
  const normalized = String(city || "").toLowerCase().replace(/[^a-z]/g, "");
  return normalized === "lakhimpur" || normalized === "lakhimpurkheri";
}

function getCategory(name) {
  const n = String(name || "").toLowerCase();

  if (/milk|curd|paneer|butter|ghee|cheese/.test(n)) {
    return "Dairy";
  }

  if (/bread|egg|oats|cereal/.test(n)) {
    return "Breakfast";
  }

  return "Fresh";
}

function getTag(category) {
  return category === "Dairy"
    ? "DAIRY"
    : category === "Breakfast"
      ? "BREAKFAST"
      : "FRESH";
}

function isOutOfStock(product) {
  return product.trackStock && product.stockQuantity <= 0;
}

function stockLabel(product) {
  if (!product.trackStock) return "";

  if (product.stockQuantity <= 0) {
    return '<p class="stock-label stock-out">Out of Stock</p>';
  }

  if (product.stockQuantity <= product.lowStockThreshold) {
    return `<p class="stock-label stock-low">Only ${product.stockQuantity} left</p>`;
  }

  return `<p class="stock-label stock-in">${product.stockQuantity} available</p>`;
}

// ---------------- LOAD PRODUCTS ----------------

async function loadProducts() {
  if (grid) {
    grid.innerHTML = "<p>Loading products...</p>";
  }

  try {
    const { data, error } = await db
      .from("products")
      .select("*")
      .eq("is_available", true)
      .order("created_at", { ascending: false });

    if (error) throw error;

    products = (data || []).map(p => {
      const category = getCategory(p.name);

      return {
        id: p.id,
        name: p.name,
        category,
        unit: p.unit,
        price: Number(p.price),
        tag: getTag(category),
        image: p.image_url || "",
        trackStock: isTrue(p.track_stock),
        stockQuantity: Math.max(
          0,
          Number(p.stock_quantity) || 0
        ),
        lowStockThreshold: Math.max(
          0,
          Number(p.low_stock_threshold) || 0
        )
      };
    });

    // Remove hidden or unavailable products from the cart.
    for (const [id, quantity] of Object.entries(cart)) {
      const product = products.find(p => String(p.id) === id);

      if (!product || isOutOfStock(product)) {
        delete cart[id];
      } else if (
        product.trackStock &&
        quantity > product.stockQuantity
      ) {
        cart[id] = product.stockQuantity;
      }
    }

    renderProducts();
    renderCart();

    return true;

  } catch (error) {
    console.error("Products loading error:", error);

    products = [];

    if (grid) {
      grid.innerHTML = `
        <p>Products error: ${escapeHTML(error.message)}</p>
      `;
    }

    if (empty) {
      empty.hidden = false;
      empty.textContent = "Products could not be loaded. Please try again.";
    }

    renderCart();

    return false;
  }
}

// ---------------- RENDER PRODUCTS ----------------

function renderProducts() {
  if (!grid || !empty) return;

  const searchInput = document.getElementById("searchInput");

  const term = searchInput
    ? searchInput.value.trim().toLowerCase()
    : "";

  const shown = products.filter(p =>
    (activeCategory === "All" || p.category === activeCategory) &&
    (
      p.name.toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term)
    )
  );

  grid.innerHTML = shown.map(p => {
    const outOfStock = isOutOfStock(p);

    return `
      <article class="product-card">
        <div class="product-image">
          ${
            p.image
              ? `<img src="${escapeHTML(p.image)}"
                     alt="${escapeHTML(p.name)}"
                     loading="lazy">`
              : `<div class="image-placeholder">🥛</div>`
          }

          <span class="product-tag">
            ${escapeHTML(p.tag)}
          </span>
        </div>

        <div class="product-info">
          <h3>${escapeHTML(p.name)}</h3>
          <p>${escapeHTML(p.unit)}</p>

          ${stockLabel(p)}

          <div class="product-bottom">
            <span class="price">
              ${money(p.price)}
              <small>/ ${escapeHTML(p.unit)}</small>
            </span>

            <button
              class="add-btn"
              data-add="${escapeHTML(p.id)}"
              ${outOfStock ? "disabled" : ""}
              title="${outOfStock ? "Out of Stock" : "Add to Cart"}"
            >
              ${outOfStock ? "Out" : "+"}
            </button>
          </div>
        </div>
      </article>
    `;
  }).join("");

  empty.hidden = shown.length !== 0;

  if (products.length === 0) {
    empty.hidden = false;
    empty.textContent = "Abhi products available nahi hain.";
  } else if (shown.length === 0) {
    empty.textContent = "No products match your search.";
  }
}

// ---------------- CART ----------------

function getCartEntries() {
  return Object.entries(cart).filter(([, quantity]) =>
    quantity > 0
  );
}

function getCartTotal(entries) {
  return entries.reduce((sum, [id, quantity]) => {
    const product = products.find(p => String(p.id) === id);

    return sum + (
      product ? product.price * quantity : 0
    );
  }, 0);
}

function renderCart() {
  const entries = getCartEntries();

  document.getElementById("cartCount").textContent =
    entries.reduce((sum, [, quantity]) => sum + quantity, 0);

  document.getElementById("cartItems").innerHTML = entries.length
    ? entries.map(([id, quantity]) => {
        const p = products.find(x => String(x.id) === id);

        if (!p) return "";

        const itemTotal = p.price * quantity;

        const plusDisabled =
          p.trackStock && quantity >= p.stockQuantity;

        return `
          <div class="cart-row">
            <div>
              <strong>${escapeHTML(p.name)}</strong>

              <small>
                ${money(p.price)} / ${escapeHTML(p.unit)}
              </small>

              <small>Quantity: ${quantity}</small>

              <strong>Item Total: ${money(itemTotal)}</strong>

              ${
                p.trackStock
                  ? `<small>${p.stockQuantity} in stock</small>`
                  : ""
              }
            </div>

            <div class="qty">
              <button
                data-qty="${escapeHTML(id)}"
                data-delta="-1">
                −
              </button>

              <b>${quantity}</b>

              <button
                data-qty="${escapeHTML(id)}"
                data-delta="1"
                ${plusDisabled ? "disabled" : ""}>
                +
              </button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="cart-empty">Your cart is waiting for a few favourites.</div>';

  const cartSubtotal = getCartTotal(entries);
  const cartDeliveryCharge = entries.length ? 5 : 0;

  document.getElementById("subtotal").textContent =
    money(cartSubtotal);
  document.getElementById("cartDeliveryCharge").textContent =
    money(cartDeliveryCharge);
  document.getElementById("cartGrandTotal").textContent =
    money(cartSubtotal + cartDeliveryCharge);
}

// Add product to cart.
grid.addEventListener("click", e => {
  const button = e.target.closest("[data-add]");

  if (!button || button.disabled) return;

  const id = button.dataset.add;

  const product = products.find(p =>
    String(p.id) === id
  );

  if (!product || isOutOfStock(product)) return;

  const nextQuantity = (cart[id] || 0) + 1;

  if (
    product.trackStock &&
    nextQuantity > product.stockQuantity
  ) {
    alert(
      "Only " + product.stockQuantity + " units are available."
    );
    return;
  }

  cart[id] = nextQuantity;

  renderCart();

  button.textContent = "✓";

  setTimeout(() => {
    if (button.isConnected) {
      button.textContent = isOutOfStock(product) ? "Out" : "+";
    }
  }, 650);
});

// Change cart quantity.
document.getElementById("cartItems").addEventListener("click", e => {
  const button = e.target.closest("[data-qty]");

  if (!button || button.disabled) return;

  const id = button.dataset.qty;

  const product = products.find(p =>
    String(p.id) === id
  );

  if (!product) return;

  const nextQuantity =
    (cart[id] || 0) + Number(button.dataset.delta);

  if (nextQuantity <= 0) {
    delete cart[id];

  } else if (
    product.trackStock &&
    nextQuantity > product.stockQuantity
  ) {
    alert(
      "Only " + product.stockQuantity + " units are available."
    );
    return;

  } else {
    cart[id] = nextQuantity;
  }

  renderCart();
});

// ---------------- CATEGORY FILTERS & SEARCH ----------------

document.getElementById("filters").addEventListener("click", e => {
  const button = e.target.closest("[data-category]");

  if (!button) return;

  activeCategory = button.dataset.category;

  document.querySelectorAll(".filter").forEach(item => {
    item.classList.toggle("active", item === button);
  });

  renderProducts();
});

document.getElementById("searchInput")
  .addEventListener("input", renderProducts);

// ---------------- CART DRAWER ----------------

function openCart() {
  drawer.classList.add("open");
  overlay.classList.add("open");

  drawer.setAttribute("aria-hidden", "false");
}

function closeCart() {
  drawer.classList.remove("open");
  overlay.classList.remove("open");

  drawer.setAttribute("aria-hidden", "true");
}

document.getElementById("cartOpen")
  .addEventListener("click", openCart);

document.getElementById("cartClose")
  .addEventListener("click", closeCart);

overlay.addEventListener("click", closeCart);

// ---------------- CHECKOUT MODAL ----------------

function openModal() {
  modal.classList.add("open");
}

function closeModal() {
  modal.classList.remove("open");
  selectedDeliveryLocation = null;
}

// ---------------- START CHECKOUT ----------------

async function startCheckout() {
  if (placingOrder) return;

  selectedDeliveryLocation = null;

  if (!getCartEntries().length) {
    alert("Your cart is empty. Please add products first.");
    return;
  }

  // Refresh products before checkout.
  const loaded = await loadProducts();

  if (!loaded) {
    alert("Products could not be refreshed. Please try again.");
    return;
  }

  const entries = getCartEntries();

  if (!entries.length) {
    alert(
      "Your cart items are no longer available. Please update your cart."
    );
    return;
  }

  // Check current authentication.
  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {
    alert("Please login before placing an order.");

    window.location.href = "account.html";
    return;
  }

  currentUser = data.user;

  // Load saved customer delivery profile.
  const { data: profile, error: profileError } = await db
    .from("customer_profiles")
    .select("*")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (profileError) {
    alert(
      "Could not load your delivery address: " +
      profileError.message
    );
    return;
  }

  if (
    !profile ||
    !profile.full_name ||
    !profile.phone ||
    !profile.address_line ||
    !profile.area ||
    !profile.city ||
    !profile.pincode
  ) {
    alert(
      "Please complete your delivery address in My Account first."
    );

    window.location.href = "dashboard.html";
    return;
  }

  if (!isLakhimpurDeliveryCity(profile.city)) {
    alert(
      "Sorry, delivery is currently available only within Lakhimpur Kheri city. Orders from outside Lakhimpur Kheri cannot be placed."
    );
    return;
  }

  const subtotal = getCartTotal(entries);
  const deliveryCharge = 5;
  const total = subtotal + deliveryCharge;

  const summary = entries.map(([id, quantity]) => {
    const product = products.find(p =>
      String(p.id) === id
    );

    if (!product) return "";

    return `
      <div class="checkout-item">
        <span>
          ${escapeHTML(product.name)} × ${quantity}
        </span>

        <strong>
          ${money(product.price * quantity)}
        </strong>
      </div>
    `;
  }).join("");

  modal.innerHTML = `
    <button
      class="close-btn modal-close"
      data-modal-close
      aria-label="Close">
      ×
    </button>

    <span class="modal-icon">🥛</span>

    <h2>Confirm Your Order</h2>

    <div class="checkout-section">
      <h3>Order Summary</h3>

      ${summary}

      <div class="checkout-item">
        <span>Delivery Charge</span>
        <strong>${money(deliveryCharge)}</strong>
      </div>

      <div class="checkout-total">
        <strong>Total to Pay</strong>
        <strong>${money(total)}</strong>
      </div>
    </div>

    <div class="checkout-section">
      <h3>Delivery Address</h3>
      <p><strong>Delivery is available only within Lakhimpur Kheri city, across its areas · ₹5 per order.</strong></p>

      <p>
        <strong>${escapeHTML(profile.full_name)}</strong><br>
        ${escapeHTML(profile.phone)}<br>
        ${escapeHTML(profile.address_line)}<br>
        ${escapeHTML(profile.area)}, ${escapeHTML(profile.city)}<br>
        PIN: ${escapeHTML(profile.pincode)}
      </p>

      <p>
        <a href="dashboard.html">
          Edit address in My Account
        </a>
      </p>
    </div>

    <div class="checkout-section">
      <h3>Payment Method</h3>

      <label style="display:flex;gap:10px;align-items:flex-start;padding:14px;border:1px solid #174b35;border-radius:10px;background:#f2f8f4;cursor:pointer;">
        <input type="radio" name="checkoutPaymentMethod" value="cod" checked style="margin-top:4px;">
        <span>
          <strong>💵 Cash on Delivery</strong>
          <span style="display:block;margin-top:5px;">Pay when your order is delivered.</span>
          <small>Payment status: Pending</small>
        </span>
      </label>

      <label style="display:flex;gap:10px;align-items:flex-start;padding:14px;margin-top:10px;border:1px solid #dce5de;border-radius:10px;background:#f7f8f7;opacity:.75;">
        <input type="radio" name="checkoutPaymentMethod" value="online" ${ONLINE_PAYMENT_ENABLED ? "" : "disabled"} style="margin-top:4px;">
        <span>
          <strong>📱 Online Payment</strong>
          <span style="display:block;margin-top:5px;">${ONLINE_PAYMENT_ENABLED ? "Pay securely using the payment gateway." : "Coming soon — secure gateway deployment is pending."}</span>
          <small>${ONLINE_PAYMENT_ENABLED ? "Payment will be verified securely on the server." : "Online payment is not active yet."}</small>
        </span>
      </label>
    </div>

    <div class="checkout-section">
      <h3>Share Delivery Location (Optional)</h3>
      <p>Share your current GPS location once to help the delivery team find your address.</p>
      <button type="button" class="secondary-btn" data-share-location>Share My Location</button>
      <p id="locationShareStatus" role="status" aria-live="polite">Location not shared.</p>
      <small>Your location is shared only with this order. No background tracking.</small>
    </div>

    <div class="checkout-section">
      <label for="deliveryInstructions">
        <strong>Delivery Instructions (Optional)</strong>
      </label>

      <textarea
        id="deliveryInstructions"
        maxlength="500"
        rows="3"
        placeholder="Example: Please call before delivery."
        style="width:100%;box-sizing:border-box;margin-top:8px;padding:12px;border:1px solid #ccc;border-radius:8px;font:inherit;"
      ></textarea>

      <small>Maximum 500 characters.</small>
    </div>

    <p>
      Payment will be collected at delivery.
      Delivery timing will be confirmed separately by the store.
    </p>

    <p id="checkoutMessage" role="status"></p>

    <button class="primary-btn" data-place-order>
      Place COD Order · ${money(total)}
    </button>
  `;

  openModal();
}

// ---------------- SECURE ONLINE PAYMENT ----------------

function loadRazorpayCheckout() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(true);
    const existing = document.querySelector('script[data-razorpay-checkout]');
    if (existing) {
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => reject(new Error("Payment checkout could not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = () => resolve(true);
    script.onerror = () => reject(new Error("Payment checkout could not load."));
    document.head.appendChild(script);
  });
}

async function startOnlinePayment(items, instructions, profile) {
  if (!ONLINE_PAYMENT_ENABLED) {
    throw new Error("Online payment is not active yet. Please choose Cash on Delivery.");
  }

  await loadRazorpayCheckout();
  const { data: created, error: createError } = await db.functions.invoke(
    "razorpay-payments",
    { body: { action: "create_online_order", items, delivery_instructions: instructions } }
  );
  if (createError) throw new Error(createError.message || "Could not start online payment.");
  if (!created?.order_id || !created?.razorpay_order_id || !created?.key_id) {
    throw new Error("Payment gateway returned an incomplete order.");
  }

  return new Promise((resolve, reject) => {
    let finished = false;
    const checkout = new window.Razorpay({
      key: created.key_id,
      amount: created.amount,
      currency: created.currency,
      name: "Man Mohan Dairy",
      description: "Order #" + created.order_id,
      order_id: created.razorpay_order_id,
      prefill: { name: profile.full_name || "", contact: profile.phone || "" },
      notes: { store_order_id: String(created.order_id) },
      theme: { color: "#174b35" },
      handler: async response => {
        try {
          const { data: verified, error: verifyError } = await db.functions.invoke(
            "razorpay-payments",
            {
              body: {
                action: "verify_payment",
                order_id: created.order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature
              }
            }
          );
          if (verifyError) throw new Error(verifyError.message || "Payment verification failed.");
          if (!verified?.verified || String(verified.payment_status).toLowerCase() !== "paid") {
            throw new Error("Payment could not be confirmed. Please contact store support before retrying.");
          }
          finished = true;
          resolve({ orderId: created.order_id, paymentStatus: "Paid" });
        } catch (error) {
          finished = true;
          reject(error);
        }
      },
      modal: {
        ondismiss: async () => {
          if (finished) return;
          try {
            await db.rpc("cancel_customer_order", { p_order_id: created.order_id });
          } catch (error) {
            console.error("Unpaid online order cancellation failed:", error);
          }
          finished = true;
          reject(new Error("Payment was cancelled. The unpaid order has been cancelled where possible."));
        }
      }
    });
    checkout.open();
  });
}

// ---------------- PLACE ORDER ----------------

async function placeOrder(button) {
  if (placingOrder) return;

  const entries = getCartEntries();

  if (!entries.length) {
    closeModal();
    return;
  }

  const instructionsField =
    document.getElementById("deliveryInstructions");

  const instructions = instructionsField
    ? instructionsField.value.trim().slice(0, 500)
    : "";

  placingOrder = true;

  button.disabled = true;
  button.textContent = "Placing order...";

  const items = entries.map(([id, quantity]) => ({
    product_id: Number(id),
    quantity: Number(quantity)
  }));
  const selectedMethod = document.querySelector('input[name="checkoutPaymentMethod"]:checked')?.value || "cod";

  try {
    if (selectedMethod === "online") {
      const { data: sessionData, error: sessionError } = await db.auth.getUser();
      if (sessionError || !sessionData.user) throw new Error("Please sign in again before paying.");
      const { data: profile, error: profileError } = await db
        .from("customer_profiles").select("*").eq("user_id", sessionData.user.id).maybeSingle();
      if (profileError || !profile) throw new Error("Could not load your delivery details.");
      const result = await startOnlinePayment(items, instructions, profile);
      cart = {};
      renderCart();
      closeCart();
      modal.innerHTML = `
        <span class="modal-icon">✓</span>
        <h2>Payment Successful!</h2>
        <p>Your order <strong>#${escapeHTML(result.orderId)}</strong> has been paid and verified.</p>
        <div class="checkout-section"><strong>Payment Status: Paid</strong></div>
        <button class="primary-btn" data-modal-close>Continue Shopping</button>
        <p><a href="dashboard.html">View My Orders</a></p>
      `;
      openModal();
      await loadProducts();
      return;
    }
    // Server-side RPC validates current price, availability and stock.
    const { data, error } = await db.rpc(
      "create_customer_order",
      {
        p_items: items,
        p_delivery_instructions: instructions,
        p_customer_latitude: selectedDeliveryLocation?.latitude ?? null,
        p_customer_longitude: selectedDeliveryLocation?.longitude ?? null
      }
    );

    if (error) throw error;

    // Read the saved server-calculated total; never present the browser's
    // possibly stale product prices as the confirmed order amount.
    let savedOrderSummary = null;
    const { data: savedOrder, error: savedOrderError } = await db
      .from("orders")
      .select("total_amount, delivery_charge")
      .eq("id", data)
      .eq("customer_id", currentUser.id)
      .maybeSingle();

    if (!savedOrderError && savedOrder) {
      const grandTotal = Number(savedOrder.total_amount);
      const deliveryFee = Number(savedOrder.delivery_charge ?? 0);

      if (Number.isFinite(grandTotal) && Number.isFinite(deliveryFee)) {
        savedOrderSummary = {
          subtotal: Math.max(0, grandTotal - deliveryFee),
          deliveryCharge: deliveryFee,
          total: grandTotal
        };
      }
    }

    cart = {};
    selectedDeliveryLocation = null;

    renderCart();
    closeCart();

    modal.innerHTML = `
      <span class="modal-icon">✓</span>

      <h2>Order Placed Successfully!</h2>

      <p>
        Your order number is
        <strong>#${escapeHTML(data)}</strong>.
      </p>

      ${savedOrderSummary ? `
        <div class="checkout-section">
          <h3>Order Payment Summary</h3>
          <div class="checkout-item">
            <span>Items Subtotal</span>
            <strong>${money(savedOrderSummary.subtotal)}</strong>
          </div>
          <div class="checkout-item">
            <span>Delivery Charge</span>
            <strong>${money(savedOrderSummary.deliveryCharge)}</strong>
          </div>
          <div class="checkout-total">
            <strong>Total to Pay on Delivery</strong>
            <strong>${money(savedOrderSummary.total)}</strong>
          </div>
          <p><strong>Payment Method:</strong> ${PAYMENT_METHOD}</p>
          <p><strong>Payment Status:</strong> Pending</p>
          <p>Please pay when your order is delivered.</p>
        </div>
      ` : `
        <p>Your confirmed order total is available in My Orders.</p>
      `}

      <p>
        Your order status is Pending.
        The store will confirm it separately.
      </p>

      <button class="primary-btn" data-modal-close>
        Continue Shopping
      </button>

      <p>
        <a href="dashboard.html">View My Orders</a>
      </p>
    `;

    openModal();

    await loadProducts();

  } catch (error) {
    console.error("Order error:", error);

    const message = document.getElementById("checkoutMessage");

    if (message) {
      message.textContent = "Order failed: " + error.message;
    }

    button.disabled = false;
    button.textContent = "Try Again";

  } finally {
    placingOrder = false;
  }
}

// ---------------- ONE-TIME CUSTOMER GPS SHARING ----------------

function shareDeliveryLocation(button) {
  const status = document.getElementById("locationShareStatus");

  if (!navigator.geolocation) {
    if (status) status.textContent = "Location sharing is not supported by this browser.";
    return;
  }

  button.disabled = true;
  button.textContent = "Getting location...";

  navigator.geolocation.getCurrentPosition(
    position => {
      selectedDeliveryLocation = {
        latitude: Number(position.coords.latitude.toFixed(6)),
        longitude: Number(position.coords.longitude.toFixed(6))
      };

      if (status) status.textContent = "Location attached to this order.";
      button.textContent = "Location Shared ✓";
      button.disabled = false;
    },
    error => {
      selectedDeliveryLocation = null;
      const messages = {
        1: "Location permission was not granted. You can still place your order without sharing it.",
        2: "Current location is unavailable. You can still place your order without sharing it.",
        3: "Location request timed out. Please try again or continue without sharing."
      };
      if (status) status.textContent = messages[error.code] || "Could not get your location. You can continue without sharing.";
      button.textContent = "Try Sharing Again";
      button.disabled = false;
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
  );
}

// ---------------- CHECKOUT EVENTS ----------------

document.getElementById("checkoutBtn")
  .addEventListener("click", startCheckout);

modal.addEventListener("change", e => {
  if (e.target.name !== "checkoutPaymentMethod") return;
  const button = modal.querySelector("[data-place-order]");
  if (!button) return;
  button.textContent = e.target.value === "online"
    ? "Continue to Secure Payment"
    : "Place COD Order · " + money(getCartTotal(getCartEntries()));
});

modal.addEventListener("click", e => {
  const shareLocationButton = e.target.closest("[data-share-location]");
  if (shareLocationButton) {
    shareDeliveryLocation(shareLocationButton);
    return;
  }

  if (e.target.closest("[data-modal-close]")) {
    closeModal();
    return;
  }

  const button = e.target.closest("[data-place-order]");

  if (button) {
    placeOrder(button);
  }
});

// ---------------- KEYBOARD ----------------

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeCart();
    closeModal();
  }
});

// ---------------- FOOTER YEAR ----------------

document.getElementById("year").textContent =
  new Date().getFullYear();

// ---------------- INITIAL LOAD ----------------

renderCart();
loadProducts();
  
