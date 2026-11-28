
const SUPABASE_URL = "https://cscjphfjksvskdvcwrmk.supabase.co";
const SUPABASE_KEY = "sb_publishable_cCbsMG7emUFsfTeL4PKKIA_CVZ90rZA";

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let products = [];
let activeCategory = "All";
let cart = {};
let currentUser = null;
let placingOrder = false;

const grid = document.getElementById("productGrid");
const empty = document.getElementById("emptyState");
const drawer = document.getElementById("cartDrawer");
const overlay = document.getElementById("overlay");
const modal = document.getElementById("noticeModal");

const money = n => "₹" + Number(n).toLocaleString("en-IN");

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function getCategory(name) {
  const n = name.toLowerCase();

  if (/milk|curd|paneer|butter|ghee|cheese/.test(n)) return "Dairy";
  if (/bread|egg|oats|cereal/.test(n)) return "Breakfast";

  return "Fresh";
}

function getTag(category) {
  return category === "Dairy" ? "DAIRY" :
         category === "Breakfast" ? "BREAKFAST" : "FRESH";
}

async function loadProducts() {
  grid.innerHTML = "<p>Loading products...</p>";

  const { data, error } = await db
    .from("products")
    .select("*")
    .eq("is_available", true)
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    grid.innerHTML = "<p>Products load nahi ho paaye. Please try again.</p>";
    return;
  }

  products = (data || []).map(p => {
    const category = getCategory(p.name);

    return {
      id: p.id,
      name: p.name,
      category,
      unit: p.unit,
      price: Number(p.price),
      tag: getTag(category),
      image: p.image_url || ""
    };
  });

  renderProducts();
  renderCart();
}

function renderProducts() {
  const term = document.getElementById("searchInput").value
    .trim().toLowerCase();

  const shown = products.filter(p =>
    (activeCategory === "All" || p.category === activeCategory) &&
    (p.name.toLowerCase().includes(term) ||
     p.category.toLowerCase().includes(term))
  );

  grid.innerHTML = shown.map(p => `
    <article class="product-card">
      <div class="product-image">
        ${p.image
          ? `<img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.name)}" loading="lazy">`
          : `<div class="image-placeholder">🥛</div>`}
        <span class="product-tag">${escapeHTML(p.tag)}</span>
      </div>
      <div class="product-info">
        <h3>${escapeHTML(p.name)}</h3>
        <p>${escapeHTML(p.unit)}</p>
        <div class="product-bottom">
          <span class="price">${money(p.price)} <small>/ item</small></span>
          <button class="add-btn" data-add="${escapeHTML(p.id)}">+</button>
        </div>
      </div>
    </article>
  `).join("");

  empty.hidden = shown.length !== 0;

  if (products.length === 0) {
    empty.hidden = false;
    empty.textContent = "Abhi products available nahi hain.";
  }
}

function renderCart() {
  const entries = Object.entries(cart).filter(([, q]) => q > 0);

  document.getElementById("cartCount").textContent =
    entries.reduce((sum, [, q]) => sum + q, 0);

  document.getElementById("cartItems").innerHTML = entries.length
    ? entries.map(([id, q]) => {
        const p = products.find(x => String(x.id) === id);
        if (!p) return "";

        return `
          <div class="cart-row">
            <div>
              <strong>${escapeHTML(p.name)}</strong>
              <small>${money(p.price)} each</small>
            </div>
            <div class="qty">
              <button data-qty="${escapeHTML(id)}" data-delta="-1">−</button>
              <b>${q}</b>
              <button data-qty="${escapeHTML(id)}" data-delta="1">+</button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="cart-empty">Your cart is waiting for a few favourites.</div>';

  const total = entries.reduce((sum, [id, q]) => {
    const p = products.find(x => String(x.id) === id);
    return sum + (p ? p.price * q : 0);
  }, 0);

  document.getElementById("subtotal").textContent = money(total);
}

grid.addEventListener("click", e => {
  const button = e.target.closest("[data-add]");
  if (!button) return;

  const id = button.dataset.add;
  cart[id] = (cart[id] || 0) + 1;

  renderCart();

  button.textContent = "✓";
  setTimeout(() => {
    if (button.isConnected) button.textContent = "+";
  }, 650);
});

document.getElementById("cartItems").addEventListener("click", e => {
  const button = e.target.closest("[data-qty]");
  if (!button) return;

  const id = button.dataset.qty;
  cart[id] = (cart[id] || 0) + Number(button.dataset.delta);

  if (cart[id] <= 0) delete cart[id];

  renderCart();
});

document.getElementById("filters").addEventListener("click", e => {
  const button = e.target.closest("[data-category]");
  if (!button) return;

  activeCategory = button.dataset.category;

  document.querySelectorAll(".filter").forEach(item => {
    item.classList.toggle("active", item === button);
  });

  renderProducts();
});

document.getElementById("searchInput").addEventListener("input", renderProducts);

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

document.getElementById("cartOpen").addEventListener("click", openCart);
document.getElementById("cartClose").addEventListener("click", closeCart);
overlay.addEventListener("click", closeCart);

function openModal() {
  modal.classList.add("open");
}

function closeModal() {
  modal.classList.remove("open");
}

async function startCheckout() {
  const entries = Object.entries(cart).filter(([, q]) => q > 0);

  if (!entries.length) {
    alert("Your cart is empty. Please add products first.");
    return;
  }

  const { data, error } = await db.auth.getUser();

  if (error || !data.user) {
    alert("Please login before placing an order.");
    window.location.href = "account.html";
    return;
  }

  currentUser = data.user;

  const { data: profile, error: profileError } = await db
    .from("customer_profiles")
    .select("*")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (profileError) {
    alert("Could not load your delivery address: " + profileError.message);
    return;
  }

  if (!profile || !profile.full_name || !profile.phone ||
      !profile.address_line || !profile.area ||
      !profile.city || !profile.pincode) {
    alert("Please complete your delivery address in My Account first.");
    window.location.href = "dashboard.html";
    return;
  }

  const total = entries.reduce((sum, [id, q]) => {
    const p = products.find(x => String(x.id) === id);
    return sum + (p ? p.price * q : 0);
  }, 0);

  modal.innerHTML = `
    <button class="close-btn modal-close" data-modal-close aria-label="Close">×</button>
    <span class="modal-icon">🥛</span>
    <h2>Confirm Your Order</h2>
    <p><strong>Delivery Address</strong></p>
    <p>
      ${escapeHTML(profile.full_name)}<br>
      ${escapeHTML(profile.phone)}<br>
      ${escapeHTML(profile.address_line)}<br>
      ${escapeHTML(profile.area)}, ${escapeHTML(profile.city)}<br>
      PIN: ${escapeHTML(profile.pincode)}
    </p>
    <p><strong>Order Total: ${money(total)}</strong></p>
    <p>Payment and delivery timing will be confirmed separately by the store.</p>
    <p id="checkoutMessage" role="status"></p>
    <button class="primary-btn" data-place-order>Place Order</button>
  `;

  openModal();
}

async function placeOrder(button) {
  if (placingOrder) return;

  const entries = Object.entries(cart).filter(([, q]) => q > 0);

  if (!entries.length) {
    closeModal();
    return;
  }

  placingOrder = true;
  button.disabled = true;
  button.textContent = "Placing order...";

  const items = entries.map(([id, quantity]) => ({
    product_id: Number(id),
    quantity: Number(quantity)
  }));

  const { data, error } = await db.rpc("create_customer_order", {
    p_items: items
  });

  placingOrder = false;

  if (error) {
    console.error("Order error:", error);
    const message = document.getElementById("checkoutMessage");
    if (message) message.textContent = "Order failed: " + error.message;
    button.disabled = false;
    button.textContent = "Try Again";
    return;
  }

  cart = {};
  renderCart();
  closeCart();

  modal.innerHTML = `
    <span class="modal-icon">✓</span>
    <h2>Order Placed Successfully!</h2>
    <p>Your order number is <strong>#${escapeHTML(data)}</strong>.</p>
    <p>Your order status is Pending. The store will confirm it separately.</p>
    <button class="primary-btn" data-modal-close>Continue Shopping</button>
    <p><a href="dashboard.html">View My Orders</a></p>
  `;

  openModal();
}

document.getElementById("checkoutBtn")
  .addEventListener("click", startCheckout);

modal.addEventListener("click", e => {
  if (e.target.closest("[data-modal-close]")) {
    closeModal();
    return;
  }

  const button = e.target.closest("[data-place-order]");
  if (button) placeOrder(button);
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeCart();
    closeModal();
  }
});

document.getElementById("year").textContent = new Date().getFullYear();

renderCart();
loadProducts();
