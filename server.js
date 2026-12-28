require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || "development-secret-change-before-deploy";

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["user", "admin"], default: "user" }
}, { timestamps: true });

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  price: { type: Number, required: true, min: 0 },
  category: { type: String, default: "General" },
  image: { type: String, default: "" },
  stock: { type: Number, default: 0, min: 0 }
}, { timestamps: true });

const orderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  items: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    name: String,
    price: Number,
    quantity: Number
  }],
  total: { type: Number, required: true },
  shippingAddress: { type: String, required: true },
  status: { type: String, enum: ["Placed", "Processing", "Shipped", "Delivered", "Cancelled"], default: "Placed" }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);
const Product = mongoose.model("Product", productSchema);
const Order = mongoose.model("Order", orderSchema);

function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ error: "Please log in first." });
  try { req.user = jwt.verify(token, SECRET); next(); }
  catch { res.status(401).json({ error: "Session expired. Please log in again." }); }
}
function adminOnly(req, res, next) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Admin access required." });
  next();
}
function safeUser(user) {
  return { id: user._id, name: user.name, email: user.email, role: user.role };
}
function issueToken(user) {
  return jwt.sign(safeUser(user), SECRET, { expiresIn: "7d" });
}

app.post("/api/auth/register", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!name || !email || password.length < 8) return res.status(400).json({ error: "Enter your name, email, and a password of at least 8 characters." });
    const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12), role: "user" });
    res.status(201).json({ token: issueToken(user), user: safeUser(user) });
  } catch (e) {
    res.status(409).json({ error: e.code === 11000 ? "An account with this email already exists." : "Could not create account." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const user = await User.findOne({ email });
  if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  res.json({ token: issueToken(user), user: safeUser(user) });
});

app.get("/api/products", async (req, res) => {
  const filter = {};
  if (req.query.category && req.query.category !== "All") filter.category = req.query.category;
  if (req.query.search) filter.name = { $regex: String(req.query.search), $options: "i" };
  res.json(await Product.find(filter).sort({ createdAt: -1 }));
});
app.get("/api/products/:id", async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) return res.status(404).json({ error: "Product not found." });
  res.json(product);
});
app.post("/api/products", auth, adminOnly, async (req, res) => {
  try {
    const { name, description = "", price, category = "General", image = "", stock = 0 } = req.body;
    if (!String(name || "").trim() || !Number.isFinite(Number(price)) || Number(price) < 0) return res.status(400).json({ error: "Enter a product name and valid price." });
    const product = await Product.create({ name, description, price: Number(price), category, image, stock: Number(stock) });
    res.status(201).json(product);
  } catch { res.status(400).json({ error: "Could not create product. Check the fields." }); }
});
app.put("/api/products/:id", auth, adminOnly, async (req, res) => {
  const product = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!product) return res.status(404).json({ error: "Product not found." });
  res.json(product);
});
app.delete("/api/products/:id", auth, adminOnly, async (req, res) => {
  const product = await Product.findByIdAndDelete(req.params.id);
  if (!product) return res.status(404).json({ error: "Product not found." });
  res.json({ message: "Product deleted." });
});

app.post("/api/orders", auth, async (req, res) => {
  try {
    const { items, shippingAddress } = req.body;
    if (!Array.isArray(items) || !items.length || !String(shippingAddress || "").trim()) return res.status(400).json({ error: "Cart and shipping address are required." });
    const ids = items.map(i => i.productId);
    const products = await Product.find({ _id: { $in: ids } });
    const productMap = new Map(products.map(p => [String(p._id), p]));
    const orderItems = [];
    let total = 0;
    for (const item of items) {
      const product = productMap.get(String(item.productId));
      const quantity = Math.floor(Number(item.quantity));
      if (!product || !Number.isInteger(quantity) || quantity < 1) return res.status(400).json({ error: "One or more cart items are invalid." });
      if (product.stock < quantity) return res.status(400).json({ error: `${product.name} does not have enough stock.` });
      orderItems.push({ product: product._id, name: product.name, price: product.price, quantity });
      total += product.price * quantity;
    }
    for (const item of orderItems) {
      await Product.updateOne({ _id: item.product }, { $inc: { stock: -item.quantity } });
    }
    const order = await Order.create({ user: req.user.id, items: orderItems, total, shippingAddress });
    res.status(201).json(order);
  } catch { res.status(400).json({ error: "Could not place order." }); }
});
app.get("/api/orders/mine", auth, async (req, res) => {
  res.json(await Order.find({ user: req.user.id }).sort({ createdAt: -1 }));
});
app.get("/api/orders", auth, adminOnly, async (req, res) => {
  res.json(await Order.find().populate("user", "name email").sort({ createdAt: -1 }));
});
app.patch("/api/orders/:id/status", auth, adminOnly, async (req, res) => {
  const allowed = ["Placed", "Processing", "Shipped", "Delivered", "Cancelled"];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: "Invalid order status." });
  const order = await Order.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.json(order);
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/shopnest")
  .then(() => app.listen(PORT, () => console.log(`ShopNest running at http://localhost:${PORT}`)))
  .catch(err => { console.error("MongoDB connection failed:", err.message); process.exit(1); });
