require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");

const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { DatabaseSync } = require("node:sqlite");

const app = express();

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PRODUCTION = NODE_ENV === "production";
const APP_ORIGIN = process.env.APP_ORIGIN || `http://localhost:${PORT}`;
const LOCAL_ORIGINS = new Set([
  APP_ORIGIN,
  `http://127.0.0.1:${PORT}`,
  "null"
]);
const JWT_SECRET = process.env.JWT_SECRET || "change-me-super-secret";
const SESSION_COOKIE = "admin_session";
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "pkor2003@gmail.com").toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Passcode321@";
const LEGACY_ADMIN_EMAIL = "admin@mpesashop.local";

const dataDir = path.join(__dirname, "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new DatabaseSync(path.join(dataDir, "pos.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS inventory_items (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shop_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    contact TEXT NOT NULL,
    email TEXT NOT NULL,
    receipt_footer TEXT NOT NULL,
    currency_label TEXT NOT NULL,
    attendant_label TEXT NOT NULL,
    tax_label TEXT NOT NULL,
    tax_value TEXT NOT NULL,
    website TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY,
    customer_name TEXT,
    customer_phone TEXT,
    payment_method TEXT NOT NULL,
    mpesa_code TEXT,
    subtotal REAL NOT NULL,
    discount REAL NOT NULL,
    total REAL NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id TEXT NOT NULL,
    product_id INTEGER,
    product_name TEXT NOT NULL,
    unit_price REAL NOT NULL,
    quantity INTEGER NOT NULL,
    line_total REAL NOT NULL,
    FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS spot_checks (
    id TEXT PRIMARY KEY,
    product_id INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    system_count INTEGER NOT NULL,
    actual_count INTEGER NOT NULL,
    variance INTEGER NOT NULL,
    note TEXT,
    user_id INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);

const DEFAULT_INVENTORY = [
  { id: 1, name: "Safaricom Airtime 100", category: "Airtime", price: 100, stock: 50 },
  { id: 2, name: "Safaricom Airtime 500", category: "Airtime", price: 500, stock: 35 },
  { id: 3, name: "Data Bundle 1GB", category: "Bundles", price: 250, stock: 40 },
  { id: 4, name: "Data Bundle 5GB", category: "Bundles", price: 1000, stock: 25 },
  { id: 5, name: "Phone Charger", category: "Accessories", price: 850, stock: 18 },
  { id: 6, name: "USB Cable", category: "Accessories", price: 300, stock: 32 },
  { id: 7, name: "Earphones", category: "Accessories", price: 650, stock: 14 },
  { id: 8, name: "Screen Guard", category: "Accessories", price: 400, stock: 28 },
  { id: 9, name: "SIM Replacement", category: "Services", price: 150, stock: 20 },
  { id: 10, name: "M-Pesa Withdrawal", category: "Services", price: 70, stock: 999 },
  { id: 11, name: "M-Pesa Deposit", category: "Services", price: 50, stock: 999 },
  { id: 12, name: "Phone Cover", category: "Accessories", price: 600, stock: 16 }
];

const DEFAULT_SHOP_SETTINGS = {
  name: "M-Pesa Shop POS",
  location: "Nairobi, Kenya",
  contact: "0700 000 000",
  email: "shop@example.com",
  receiptFooter: "Please keep this receipt for reconciliation, returns, or dispute handling.",
  currencyLabel: "KSh",
  attendantLabel: "Served by",
  taxLabel: "PIN / Reg No",
  taxValue: "PENDING",
  website: "www.example.com"
};

function nowIso() {
  return new Date().toISOString();
}

function signSession(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: "admin" },
    JWT_SECRET,
    { expiresIn: "12h" }
  );
}

function setSessionCookie(res, user) {
  res.cookie(SESSION_COOKIE, signSession(user), {
    httpOnly: true,
    sameSite: "lax",
    secure: IS_PRODUCTION,
    maxAge: 12 * 60 * 60 * 1000
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: "lax",
    secure: IS_PRODUCTION
  });
}

function logAudit(action, detail, req, userId = null) {
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, detail, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    userId,
    action,
    detail ? JSON.stringify(detail) : null,
    req.ip,
    nowIso()
  );
}

function ensureAdminUser() {
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(ADMIN_EMAIL);
  if (existing) {
    return;
  }

  const legacy = db.prepare("SELECT * FROM users WHERE email = ?").get(LEGACY_ADMIN_EMAIL);
  if (legacy) {
    const passwordHash = bcrypt.hashSync(ADMIN_PASSWORD, 12);
    db.prepare(
      `UPDATE users
       SET email = ?, password_hash = ?, updated_at = ?
       WHERE id = ?`
    ).run(ADMIN_EMAIL, passwordHash, nowIso(), legacy.id);
    return;
  }

  const passwordHash = bcrypt.hashSync(ADMIN_PASSWORD, 12);
  db.prepare(
    `INSERT INTO users (email, password_hash, is_active, created_at, updated_at)
     VALUES (?, ?, 1, ?, ?)`
  ).run(ADMIN_EMAIL, passwordHash, nowIso(), nowIso());
}

function getUserByEmail(email) {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(String(email).toLowerCase());
}

function getUserById(id) {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
}

function ensureInventorySeeded() {
  const row = db.prepare("SELECT COUNT(*) AS count FROM inventory_items").get();
  if (row.count > 0) {
    return;
  }
  const insert = db.prepare(
    `INSERT INTO inventory_items (id, name, category, price, stock, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const timestamp = nowIso();
  for (const item of DEFAULT_INVENTORY) {
    insert.run(item.id, item.name, item.category, item.price, item.stock, timestamp, timestamp);
  }
}

function ensureShopSettingsSeeded() {
  const row = db.prepare("SELECT id FROM shop_settings WHERE id = 1").get();
  if (row) {
    return;
  }
  db.prepare(
    `INSERT INTO shop_settings (
      id, name, location, contact, email, receipt_footer, currency_label,
      attendant_label, tax_label, tax_value, website, updated_at
     ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    DEFAULT_SHOP_SETTINGS.name,
    DEFAULT_SHOP_SETTINGS.location,
    DEFAULT_SHOP_SETTINGS.contact,
    DEFAULT_SHOP_SETTINGS.email,
    DEFAULT_SHOP_SETTINGS.receiptFooter,
    DEFAULT_SHOP_SETTINGS.currencyLabel,
    DEFAULT_SHOP_SETTINGS.attendantLabel,
    DEFAULT_SHOP_SETTINGS.taxLabel,
    DEFAULT_SHOP_SETTINGS.taxValue,
    DEFAULT_SHOP_SETTINGS.website,
    nowIso()
  );
}

function listInventory() {
  return db.prepare("SELECT * FROM inventory_items ORDER BY name ASC").all();
}

function getInventoryItem(id) {
  return db.prepare("SELECT * FROM inventory_items WHERE id = ?").get(id);
}

function getShopSettings() {
  const row = db.prepare("SELECT * FROM shop_settings WHERE id = 1").get();
  return {
    name: row.name,
    location: row.location,
    contact: row.contact,
    email: row.email,
    receiptFooter: row.receipt_footer,
    currencyLabel: row.currency_label,
    attendantLabel: row.attendant_label,
    taxLabel: row.tax_label,
    taxValue: row.tax_value,
    website: row.website
  };
}

function listSales(limit = 100) {
  const sales = db
    .prepare("SELECT * FROM sales ORDER BY datetime(created_at) DESC LIMIT ?")
    .all(limit);
  const itemsStatement = db.prepare(
    `SELECT product_id AS productId, product_name AS name, unit_price AS price, quantity, line_total AS lineTotal
     FROM sale_items WHERE sale_id = ? ORDER BY id ASC`
  );
  return sales.map((sale) => ({
    id: sale.id,
    timestamp: sale.created_at,
    customerName: sale.customer_name,
    customerPhone: sale.customer_phone,
    paymentMethod: sale.payment_method,
    mpesaCode: sale.mpesa_code,
    subtotal: sale.subtotal,
    discount: sale.discount,
    total: sale.total,
    status: sale.status,
    items: itemsStatement.all(sale.id).map((item) => ({
      id: item.productId,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      lineTotal: item.lineTotal
    }))
  }));
}

function listSpotChecks(limit = 100) {
  return db
    .prepare("SELECT * FROM spot_checks ORDER BY datetime(created_at) DESC LIMIT ?")
    .all(limit)
    .map((entry) => ({
      id: entry.id,
      productId: entry.product_id,
      productName: entry.product_name,
      systemCount: entry.system_count,
      actualCount: entry.actual_count,
      variance: entry.variance,
      note: entry.note,
      timestamp: entry.created_at
    }));
}

function runInTransaction(work) {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Best effort rollback if SQLite already closed the transaction.
    }
    throw error;
  }
}

function requireAdmin(req, res, next) {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) {
    return res.status(401).json({ error: "Authentication required." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = getUserById(payload.sub);
    if (!user || !user.is_active) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Invalid session." });
    }
    req.user = user;
    next();
  } catch {
    clearSessionCookie(res);
    return res.status(401).json({ error: "Session expired." });
  }
}

ensureAdminUser();
ensureInventorySeeded();
ensureShopSettingsSeeded();

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || LOCAL_ORIGINS.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed by CORS."));
    },
    credentials: true
  })
);
app.use(express.json());
app.use(cookieParser());
app.use((req, res, next) => {
  if (
    req.path === "/" ||
    req.path === "/admin" ||
    req.path.endsWith(".js") ||
    req.path.endsWith(".css") ||
    req.path.endsWith(".html")
  ) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});
app.use(express.static(__dirname));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false
});

app.use("/api/auth", authLimiter);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, env: NODE_ENV });
});

app.get("/api/pos/bootstrap", (_req, res) => {
  res.json({
    inventory: listInventory(),
    shopSettings: getShopSettings(),
    salesHistory: listSales(20)
  });
});

app.post("/api/pos/sales", (req, res) => {
  const { sale } = req.body || {};
  if (!sale || !Array.isArray(sale.items) || !sale.items.length) {
    return res.status(400).json({ error: "Sale payload is required." });
  }

  try {
    const inventoryById = new Map(listInventory().map((item) => [item.id, item]));
    for (const item of sale.items) {
      const current = inventoryById.get(item.id);
      if (!current) {
        throw new Error(`Item ${item.name} no longer exists.`);
      }
      if (current.stock < item.quantity) {
        throw new Error(`Insufficient stock for ${item.name}.`);
      }
    }

    runInTransaction(() => {
      db.prepare(
        `INSERT INTO sales (
          id, customer_name, customer_phone, payment_method, mpesa_code,
          subtotal, discount, total, status, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        sale.id,
        sale.customerName || null,
        sale.customerPhone || null,
        sale.paymentMethod,
        sale.mpesaCode || null,
        sale.subtotal,
        sale.discount,
        sale.total,
        sale.status || "Completed",
        sale.timestamp || nowIso()
      );

      const insertSaleItem = db.prepare(
        `INSERT INTO sale_items (sale_id, product_id, product_name, unit_price, quantity, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const updateInventory = db.prepare(
        `UPDATE inventory_items SET stock = stock - ?, updated_at = ? WHERE id = ?`
      );

      for (const item of sale.items) {
        insertSaleItem.run(
          sale.id,
          item.id,
          item.name,
          item.price,
          item.quantity,
          item.price * item.quantity
        );
        updateInventory.run(item.quantity, nowIso(), item.id);
      }
    });
    logAudit("sale_created", { saleId: sale.id, total: sale.total }, req);
    res.status(201).json({
      sale: listSales(1)[0],
      inventory: listInventory(),
      salesHistory: listSales(20)
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/auth/login/start", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  const user = getUserByEmail(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    logAudit("login_failed", { email }, req);
    return res.status(401).json({ error: "Invalid email or password." });
  }

  db.prepare("UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?").run(
    nowIso(),
    nowIso(),
    user.id
  );
  setSessionCookie(res, user);
  logAudit("login_success", { email: user.email }, req, user.id);

  res.json({
    ok: true,
    user: {
      id: user.id,
      email: user.email
    }
  });
});

app.get("/api/auth/session", (req, res) => {
  const token = req.cookies[SESSION_COOKIE];
  if (!token) {
    return res.status(401).json({ error: "No active session." });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = getUserById(payload.sub);
    if (!user) {
      return res.status(401).json({ error: "Invalid session." });
    }
    res.json({
      authenticated: true,
      user: { id: user.id, email: user.email }
    });
  } catch {
    clearSessionCookie(res);
    res.status(401).json({ error: "Session expired." });
  }
});

app.post("/api/auth/logout", requireAdmin, (req, res) => {
  clearSessionCookie(res);
  logAudit("logout", { email: req.user.email }, req, req.user.id);
  res.json({ ok: true });
});

app.put("/api/admin/auth-settings", requireAdmin, (req, res) => {
  const { currentPassword, email, newPassword } = req.body || {};
  if (!currentPassword || !email) {
    return res.status(400).json({ error: "Current password and email are required." });
  }
  if (!bcrypt.compareSync(currentPassword, req.user.password_hash)) {
    return res.status(401).json({ error: "Current password is incorrect." });
  }
  if (newPassword && newPassword.length < 8) {
    return res.status(400).json({ error: "New password must be at least 8 characters." });
  }

  const nextEmail = String(email).trim().toLowerCase();
  const existing = getUserByEmail(nextEmail);
  if (existing && existing.id !== req.user.id) {
    return res.status(409).json({ error: "That email is already in use." });
  }

  const nextHash = newPassword ? bcrypt.hashSync(newPassword, 12) : req.user.password_hash;
  db.prepare(
    `UPDATE users
     SET email = ?, password_hash = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextEmail, nextHash, nowIso(), req.user.id);

  const refreshedUser = getUserById(req.user.id);
  setSessionCookie(res, refreshedUser);
  logAudit("auth_settings_updated", { email: nextEmail }, req, refreshedUser.id);

  res.json({
    ok: true,
    user: { id: refreshedUser.id, email: refreshedUser.email }
  });
});

app.get("/api/admin/profile", requireAdmin, (req, res) => {
  res.json({
    user: { id: req.user.id, email: req.user.email }
  });
});

app.get("/api/admin/dashboard", requireAdmin, (_req, res) => {
  res.json({
    inventory: listInventory(),
    shopSettings: getShopSettings(),
    salesHistory: listSales(100),
    spotChecks: listSpotChecks(100)
  });
});

app.put("/api/admin/shop-settings", requireAdmin, (req, res) => {
  const settings = req.body || {};
  db.prepare(
    `UPDATE shop_settings
     SET name = ?, location = ?, contact = ?, email = ?, receipt_footer = ?,
         currency_label = ?, attendant_label = ?, tax_label = ?, tax_value = ?,
         website = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    settings.name || DEFAULT_SHOP_SETTINGS.name,
    settings.location || DEFAULT_SHOP_SETTINGS.location,
    settings.contact || DEFAULT_SHOP_SETTINGS.contact,
    settings.email || DEFAULT_SHOP_SETTINGS.email,
    settings.receiptFooter || DEFAULT_SHOP_SETTINGS.receiptFooter,
    settings.currencyLabel || DEFAULT_SHOP_SETTINGS.currencyLabel,
    settings.attendantLabel || DEFAULT_SHOP_SETTINGS.attendantLabel,
    settings.taxLabel || DEFAULT_SHOP_SETTINGS.taxLabel,
    settings.taxValue || DEFAULT_SHOP_SETTINGS.taxValue,
    settings.website || DEFAULT_SHOP_SETTINGS.website,
    nowIso()
  );
  logAudit("shop_settings_updated", {}, req, req.user.id);
  res.json({ shopSettings: getShopSettings() });
});

app.post("/api/admin/inventory", requireAdmin, (req, res) => {
  const item = req.body || {};
  if (!item.name || !item.category || Number(item.price) < 0) {
    return res.status(400).json({ error: "Name, category, and valid price are required." });
  }

  const timestamp = nowIso();
  if (item.id) {
    db.prepare(
      `UPDATE inventory_items
       SET name = ?, category = ?, price = ?, stock = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      item.name,
      item.category,
      Number(item.price),
      Math.max(0, Number(item.stock || 0)),
      timestamp,
      Number(item.id)
    );
    logAudit("inventory_updated", { itemId: Number(item.id) }, req, req.user.id);
  } else {
    const max = db.prepare("SELECT COALESCE(MAX(id), 0) AS maxId FROM inventory_items").get();
    db.prepare(
      `INSERT INTO inventory_items (id, name, category, price, stock, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      max.maxId + 1,
      item.name,
      item.category,
      Number(item.price),
      Math.max(0, Number(item.stock || 0)),
      timestamp,
      timestamp
    );
    logAudit("inventory_created", { itemId: max.maxId + 1 }, req, req.user.id);
  }

  res.json({ inventory: listInventory() });
});

app.post("/api/admin/inventory/reset", requireAdmin, (req, res) => {
  db.prepare("DELETE FROM inventory_items").run();
  const insert = db.prepare(
    `INSERT INTO inventory_items (id, name, category, price, stock, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const timestamp = nowIso();
  for (const item of DEFAULT_INVENTORY) {
    insert.run(item.id, item.name, item.category, item.price, item.stock, timestamp, timestamp);
  }
  logAudit("inventory_reset", {}, req, req.user.id);
  res.json({ inventory: listInventory() });
});

app.patch("/api/admin/inventory/:id/stock", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { delta, stock } = req.body || {};
  const item = getInventoryItem(id);
  if (!item) {
    return res.status(404).json({ error: "Inventory item not found." });
  }

  let nextStock = item.stock;
  if (stock !== undefined) {
    nextStock = Math.max(0, Number(stock));
  } else if (delta !== undefined) {
    nextStock = Math.max(0, item.stock + Number(delta));
  }

  db.prepare("UPDATE inventory_items SET stock = ?, updated_at = ? WHERE id = ?").run(
    nextStock,
    nowIso(),
    id
  );
  logAudit("inventory_stock_updated", { itemId: id, stock: nextStock }, req, req.user.id);
  res.json({ inventory: listInventory() });
});

app.delete("/api/admin/inventory/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("DELETE FROM inventory_items WHERE id = ?").run(id);
  logAudit("inventory_deleted", { itemId: id }, req, req.user.id);
  res.json({ inventory: listInventory() });
});

app.post("/api/admin/spot-checks", requireAdmin, (req, res) => {
  const { productId, actualCount, note } = req.body || {};
  const item = getInventoryItem(Number(productId));
  if (!item) {
    return res.status(404).json({ error: "Inventory item not found." });
  }

  const normalizedActual = Math.max(0, Number(actualCount));
  const variance = normalizedActual - item.stock;
  const id = `SC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const timestamp = nowIso();

  runInTransaction(() => {
    db.prepare("UPDATE inventory_items SET stock = ?, updated_at = ? WHERE id = ?").run(
      normalizedActual,
      timestamp,
      item.id
    );
    db.prepare(
      `INSERT INTO spot_checks (
        id, product_id, product_name, system_count, actual_count, variance, note, user_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      item.id,
      item.name,
      item.stock,
      normalizedActual,
      variance,
      note || null,
      req.user.id,
      timestamp
    );
  });
  logAudit("spot_check_applied", { productId: item.id, variance }, req, req.user.id);
  res.status(201).json({
    inventory: listInventory(),
    spotChecks: listSpotChecks(100)
  });
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(__dirname, "admin.html"));
});

app.use((req, res) => {
  res.status(404).send(req.path.startsWith("/api/") ? "Not Found" : "Page not found");
});

app.listen(PORT, () => {
  console.log(`POS server running at ${APP_ORIGIN}`);
});
