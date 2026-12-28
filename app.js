const $ = id => document.getElementById(id);
let token = localStorage.getItem("shopnest_token") || "";
let user = JSON.parse(localStorage.getItem("shopnest_user") || "null");
let products = [], cart = JSON.parse(localStorage.getItem("shopnest_cart") || "[]");
let category = "All", authMode = "login";

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function saveCart() { localStorage.setItem("shopnest_cart", JSON.stringify(cart)); updateCartCount(); }
function updateCartCount() { $("cartCount").textContent = cart.reduce((n, x) => n + x.quantity, 0); }
function money(n) { return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
function escapeHTML(v) { return String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c])); }
function toast(msg) { $("toast").textContent = msg; $("toast").classList.add("show"); clearTimeout(toast.timer); toast.timer = setTimeout(() => $("toast").classList.remove("show"), 2300); }
function show(id) { $(id).classList.remove("hidden"); }
function hide(id) { $(id).classList.add("hidden"); }
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => hide(b.dataset.close));
document.querySelectorAll(".overlay").forEach(o => o.addEventListener("click", e => { if (e.target === o) hide(o.id); }));

function updateHeader() {
  $("loginBtn").classList.toggle("hidden", !!user);
  $("logoutBtn").classList.toggle("hidden", !user);
  $("ordersBtn").classList.toggle("hidden", !user);
  $("adminBtn").classList.toggle("hidden", user?.role !== "admin");
  $("adminPanel").classList.toggle("hidden", user?.role !== "admin");
}
function openAuth(mode = "login") {
  authMode = mode;
  $("authTitle").textContent = mode === "login" ? "Login" : "Create your account";
  $("authSubmit").textContent = mode === "login" ? "Login" : "Create account";
  $("authName").classList.toggle("hidden", mode === "login");
  $("switchAuth").innerHTML = mode === "login" ? 'New here? <button type="button">Create an account</button>' : 'Already registered? <button type="button">Login</button>';
  $("switchAuth").querySelector("button").onclick = () => openAuth(mode === "login" ? "register" : "login");
  $("authError").textContent = ""; show("authModal");
}
$("loginBtn").onclick = () => openAuth("login");
$("logoutBtn").onclick = () => { token = ""; user = null; localStorage.removeItem("shopnest_token"); localStorage.removeItem("shopnest_user"); updateHeader(); toast("Logged out."); };
$("authForm").onsubmit = async e => {
  e.preventDefault();
  const body = { email: $("authEmail").value, password: $("authPassword").value };
  if (authMode === "register") body.name = $("authName").value;
  try {
    const result = await api(`/api/auth/${authMode === "login" ? "login" : "register"}`, { method: "POST", body: JSON.stringify(body) });
    token = result.token; user = result.user;
    localStorage.setItem("shopnest_token", token); localStorage.setItem("shopnest_user", JSON.stringify(user));
    hide("authModal"); updateHeader(); toast(`Welcome, ${user.name}!`);
  } catch (err) { $("authError").textContent = err.message; }
};
async function loadProducts() {
  try {
    const q = $("searchInput").value.trim();
    products = await api(`/api/products?search=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`);
    renderProducts(); renderCategories();
  } catch (err) { toast(err.message); }
}
function renderCategories() {
  const cats = ["All", ...new Set(products.map(p => p.category).filter(Boolean))];
  $("categories").innerHTML = cats.map(c => `<button class="category ${category === c ? "active" : ""}" data-category="${escapeHTML(c)}">${escapeHTML(c)}</button>`).join("");
  document.querySelectorAll("[data-category]").forEach(b => b.onclick = () => { category = b.dataset.category; loadProducts(); });
}
function renderProducts() {
  $("productCount").textContent = `${products.length} items`;
  $("emptyProducts").classList.toggle("hidden", products.length > 0);
  $("productGrid").innerHTML = products.map(p => `
    <article class="product-card">
      <div class="product-image">
        ${p.image ? `<img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.name)}" onerror="this.style.display='none'">` : `<span class="product-placeholder">✦</span>`}
        <span class="stock-tag">${p.stock > 0 ? `${p.stock} in stock` : "Sold out"}</span>
      </div>
      <div class="product-info"><span class="product-category">${escapeHTML(p.category)}</span><h3>${escapeHTML(p.name)}</h3>
        <div class="product-bottom"><span class="price">${money(p.price)}</span><button class="add-btn" data-add="${p._id}" ${p.stock < 1 ? "disabled" : ""}>Add to cart</button></div>
        ${user?.role === "admin" ? `<div class="admin-actions"><button class="remove" data-remove-product="${p._id}">Delete product</button></div>` : ""}
      </div>
    </article>`).join("");
  document.querySelectorAll("[data-add]").forEach(b => b.onclick = () => addToCart(b.dataset.add));
  document.querySelectorAll("[data-remove-product]").forEach(b => b.onclick = () => deleteProduct(b.dataset.removeProduct));
}
function addToCart(id) {
  const p = products.find(x => x._id === id);
  if (!p) return;
  const existing = cart.find(x => x.productId === id);
  if (existing) {
    if (existing.quantity >= p.stock) return toast("You have reached the available stock.");
    existing.quantity++;
  } else cart.push({ productId: id, name: p.name, price: p.price, image: p.image, quantity: 1, stock: p.stock });
  saveCart(); toast("Added to cart.");
}
function renderCart() {
  $("cartItems").innerHTML = cart.length ? cart.map(x => `<div class="cart-line">
    <div class="cart-thumb">${x.image ? `<img src="${escapeHTML(x.image)}" alt="">` : "✦"}</div>
    <div class="cart-line-info"><strong>${escapeHTML(x.name)}</strong><p>${money(x.price)} each</p>
      <div class="qty-row"><button data-qty="${x.productId}" data-change="-1">−</button><span>${x.quantity}</span><button data-qty="${x.productId}" data-change="1">+</button><button class="remove" data-remove="${x.productId}">Remove</button></div>
    </div><strong>${money(x.price * x.quantity)}</strong>
  </div>`).join("") : '<div class="empty"><h3>Your cart is empty</h3><p>Find something you love.</p></div>';
  $("cartTotal").textContent = money(cart.reduce((n, x) => n + x.price * x.quantity, 0));
  document.querySelectorAll("[data-qty]").forEach(b => b.onclick = () => changeQty(b.dataset.qty, Number(b.dataset.change)));
  document.querySelectorAll("[data-remove]").forEach(b => b.onclick = () => { cart = cart.filter(x => x.productId !== b.dataset.remove); saveCart(); renderCart(); });
}
function changeQty(id, delta) {
  const item = cart.find(x => x.productId === id);
  if (!item) return;
  item.quantity += delta;
  if (item.quantity < 1) cart = cart.filter(x => x.productId !== id);
  if (item && item.quantity > item.stock) { item.quantity = item.stock; toast("Available stock limit reached."); }
  saveCart(); renderCart();
}
$("cartBtn").onclick = () => { renderCart(); show("cartDrawer"); };
$("checkoutBtn").onclick = () => {
  if (!cart.length) return toast("Your cart is empty.");
  if (!user) { hide("cartDrawer"); openAuth("login"); return; }
  hide("cartDrawer"); show("checkoutModal");
};
$("checkoutForm").onsubmit = async e => {
  e.preventDefault();
  try {
    const order = await api("/api/orders", { method: "POST", body: JSON.stringify({ items: cart.map(x => ({ productId: x.productId, quantity: x.quantity })), shippingAddress: $("shippingAddress").value }) });
    cart = []; saveCart(); hide("checkoutModal"); $("checkoutForm").reset(); await loadProducts(); toast(`Order placed! Total ${money(order.total)}.`);
  } catch (err) { $("checkoutError").textContent = err.message; }
};
$("ordersBtn").onclick = async () => {
  try {
    const orders = await api("/api/orders/mine");
    $("ordersList").innerHTML = orders.length ? orders.map(o => `<article class="order-card"><strong>Order #${o._id.slice(-7).toUpperCase()}</strong> <span class="status">${escapeHTML(o.status)}</span><p>${o.items.map(i => `${escapeHTML(i.name)} × ${i.quantity}`).join("<br>")}<br><b>Total: ${money(o.total)}</b><br>Delivery: ${escapeHTML(o.shippingAddress)}<br>${new Date(o.createdAt).toLocaleString()}</p></article>`).join("") : '<p class="muted">No orders yet.</p>';
    show("ordersModal");
  } catch (err) { toast(err.message); }
};
$("adminBtn").onclick = () => $("adminPanel").scrollIntoView({ behavior: "smooth" });
$("productForm").onsubmit = async e => {
  e.preventDefault();
  try {
    await api("/api/products", { method: "POST", body: JSON.stringify({
      name: $("pName").value, price: Number($("pPrice").value), category: $("pCategory").value,
      stock: Number($("pStock").value), image: $("pImage").value, description: $("pDescription").value
    }) });
    e.target.reset(); await loadProducts(); toast("Product added.");
  } catch (err) { toast(err.message); }
};
async function deleteProduct(id) {
  if (!confirm("Delete this product?")) return;
  try { await api(`/api/products/${id}`, { method: "DELETE" }); await loadProducts(); toast("Product deleted."); }
  catch (err) { toast(err.message); }
}
$("searchInput").oninput = () => { clearTimeout(loadProducts.timer); loadProducts.timer = setTimeout(loadProducts, 250); };
$("shopNowBtn").onclick = () => $("productGrid").scrollIntoView({ behavior: "smooth" });

updateHeader(); updateCartCount(); loadProducts();
