
// Man Mohan Dairy Admin Dashboard
// Demo data only - not connected to real orders or customers.

let products = [
  { name: "Fresh Milk", price: 60 },
  { name: "Curd", price: 50 },
  { name: "Paneer", price: 100 },
  { name: "Butter", price: 55 }
];

let orders = [];
let customers = [];

function renderProducts() {
  const list = document.getElementById("productList");

  list.innerHTML = products.map((product, index) => `
    <div class="product-row">
      <span>${product.name} - ₹${product.price}</span>
      <button onclick="deleteProduct(${index})">Delete</button>
    </div>
  `).join("");

  document.getElementById("totalProducts").textContent =
    products.length;
}

function addProduct() {
  const name = document.getElementById("productName").value.trim();
  const price = Number(document.getElementById("productPrice").value);

  if (!name || price <= 0 || !Number.isFinite(price)) {
    alert("Please enter a valid product name and price.");
    return;
  }

  products.push({ name, price });

  document.getElementById("productName").value = "";
  document.getElementById("productPrice").value = "";

  renderProducts();
}

function deleteProduct(index) {
  products.splice(index, 1);
  renderProducts();
}

function renderOrders() {
  document.getElementById("orderList").innerHTML =
    orders.length
      ? orders.map(order =>
          `<p>Order #${order.id} — ₹${order.amount}</p>`
        ).join("")
      : "<p>No orders yet. This is demo data.</p>";

  document.getElementById("totalOrders").textContent =
    orders.length;
}

function renderCustomers() {
  document.getElementById("customerList").innerHTML =
    customers.length
      ? customers.map(customer =>
          `<p>${customer}</p>`
        ).join("")
      : "<p>No customers yet. This is demo data.</p>";

  document.getElementById("totalCustomers").textContent =
    customers.length;
}

function updateSales() {
  const total = orders.reduce(
    (sum, order) => sum + order.amount, 0
  );

  document.getElementById("totalSales").textContent =
    "₹" + total;

  document.getElementById("salesReport").textContent =
    "Demo sales total: ₹" + total;
}

document.getElementById("addProduct")
  .addEventListener("click", addProduct);

renderProducts();
renderOrders();
renderCustomers();
updateSales();
