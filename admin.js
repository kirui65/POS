const { currency, defaultShopSettings, formatDateTime, buildUrl, ensureHostedPage } = window.AppData;

const LOW_STOCK_LIMIT = 5;

const elements = {
  loginView: document.getElementById("admin-login-view"),
  secureView: document.getElementById("admin-secure-view"),
  loginForm: document.getElementById("login-form"),
  adminEmail: document.getElementById("admin-email"),
  adminPassword: document.getElementById("admin-password"),
  loginMessage: document.getElementById("login-message"),
  logoutAdmin: document.getElementById("logout-admin"),
  authSettingsForm: document.getElementById("auth-settings-form"),
  currentPassword: document.getElementById("current-password"),
  authEmail: document.getElementById("auth-email"),
  newPassword: document.getElementById("new-password"),
  confirmPassword: document.getElementById("confirm-password"),
  authMessage: document.getElementById("auth-message"),
  shopSettingsForm: document.getElementById("shop-settings-form"),
  shopName: document.getElementById("shop-name"),
  shopLocation: document.getElementById("shop-location"),
  shopContact: document.getElementById("shop-contact"),
  shopEmail: document.getElementById("shop-email"),
  shopWebsite: document.getElementById("shop-website"),
  shopCurrencyLabel: document.getElementById("shop-currency-label"),
  shopTaxLabel: document.getElementById("shop-tax-label"),
  shopTaxValue: document.getElementById("shop-tax-value"),
  shopAttendantLabel: document.getElementById("shop-attendant-label"),
  shopReceiptFooter: document.getElementById("shop-receipt-footer"),
  resetShopSettings: document.getElementById("reset-shop-settings"),
  spotCheckForm: document.getElementById("spot-check-form"),
  spotCheckProduct: document.getElementById("spotcheck-product"),
  spotCheckSystemCount: document.getElementById("spotcheck-system-count"),
  spotCheckActualCount: document.getElementById("spotcheck-actual-count"),
  spotCheckVariance: document.getElementById("spotcheck-variance"),
  spotCheckNote: document.getElementById("spotcheck-note"),
  resetSpotCheck: document.getElementById("reset-spot-check"),
  spotCheckLog: document.getElementById("spotcheck-log"),
  form: document.getElementById("admin-form"),
  productId: document.getElementById("product-id"),
  productName: document.getElementById("product-name"),
  productCategory: document.getElementById("product-category"),
  productPrice: document.getElementById("product-price"),
  formTitle: document.getElementById("form-title"),
  saveProduct: document.getElementById("save-product"),
  resetForm: document.getElementById("reset-form"),
  resetInventory: document.getElementById("reset-inventory"),
  tableBody: document.getElementById("inventory-table-body"),
  productCount: document.getElementById("admin-product-count"),
  categoryCount: document.getElementById("admin-category-count"),
  averagePrice: document.getElementById("admin-average-price"),
  lowStockCount: document.getElementById("admin-low-stock-count"),
  searchInventory: document.getElementById("inventory-search"),
  filterCategory: document.getElementById("inventory-category"),
  toast: document.getElementById("toast"),
  salesChart: document.getElementById("sales-chart"),
  lowStockList: document.getElementById("low-stock-list")
};

const state = {
  inventory: [],
  salesHistory: [],
  spotChecks: [],
  shopSettings: { ...defaultShopSettings },
  searchTerm: "",
  selectedCategory: "All",
  authenticated: false,
  authUser: null
};

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(buildUrl(path), {
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      ...options
    });
  } catch {
    throw new Error("Cannot reach the POS server. Open the admin from http://localhost:3000/admin.");
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(payload?.error || "Request failed.");
  }
  return payload;
}

function setToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  clearTimeout(setToast.timeoutId);
  setToast.timeoutId = window.setTimeout(() => {
    elements.toast.classList.remove("show");
  }, 2200);
}

function resetAuthForms() {
  elements.loginForm.reset();
  elements.authSettingsForm.reset();
  elements.loginMessage.textContent = "";
  elements.authMessage.textContent = "";
}

function updateAccessView() {
  elements.loginView.classList.toggle("hidden", state.authenticated);
  elements.secureView.classList.toggle("hidden", !state.authenticated);
  if (!state.authenticated) {
    resetAuthForms();
    populateAuthSettingsForm();
  }
}

function categories() {
  return ["All", ...new Set(state.inventory.map((item) => item.category).filter(Boolean))];
}

function filteredInventory() {
  const term = state.searchTerm.trim().toLowerCase();
  return state.inventory.filter((item) => {
    const matchesCategory =
      state.selectedCategory === "All" || item.category === state.selectedCategory;
    const matchesSearch =
      !term ||
      item.name.toLowerCase().includes(term) ||
      item.category.toLowerCase().includes(term);
    return matchesCategory && matchesSearch;
  });
}

function renderCategoryFilter() {
  elements.filterCategory.innerHTML = "";
  categories().forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    elements.filterCategory.appendChild(option);
  });
  elements.filterCategory.value = state.selectedCategory;
}

function populateSpotCheckProducts() {
  const currentValue = elements.spotCheckProduct.value;
  elements.spotCheckProduct.innerHTML = "";
  state.inventory
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((item) => {
      const option = document.createElement("option");
      option.value = String(item.id);
      option.textContent = `${item.name} (${item.category})`;
      elements.spotCheckProduct.appendChild(option);
    });
  if (!state.inventory.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No products available";
    elements.spotCheckProduct.appendChild(option);
  }
  const targetValue = state.inventory.some((item) => String(item.id) === currentValue)
    ? currentValue
    : elements.spotCheckProduct.value;
  elements.spotCheckProduct.value = targetValue;
  updateSpotCheckFields();
}

function renderStats() {
  const categorySet = new Set(state.inventory.map((item) => item.category.trim()).filter(Boolean));
  const totalPrice = state.inventory.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const averagePrice = state.inventory.length ? Math.round(totalPrice / state.inventory.length) : 0;
  const lowStockItems = state.inventory.filter((item) => item.stock <= LOW_STOCK_LIMIT);
  elements.productCount.textContent = String(state.inventory.length);
  elements.categoryCount.textContent = String(categorySet.size);
  elements.averagePrice.textContent = currency.format(averagePrice);
  elements.lowStockCount.textContent = String(lowStockItems.length);
}

function stockBadge(stock) {
  if (stock <= 0) {
    return '<span class="stock-badge out">Out</span>';
  }
  if (stock <= LOW_STOCK_LIMIT) {
    return `<span class="stock-badge low">${stock}</span>`;
  }
  return `<span class="stock-badge ok">${stock}</span>`;
}

function renderTable() {
  elements.tableBody.innerHTML = "";
  const rows = filteredInventory().slice().sort((a, b) => a.name.localeCompare(b.name));
  if (!rows.length) {
    const row = document.createElement("tr");
    row.innerHTML =
      '<td colspan="5"><div class="empty-state">No products match this filter.</div></td>';
    elements.tableBody.appendChild(row);
    return;
  }
  rows.forEach((item) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td><strong>${item.name}</strong></td>
      <td>${item.category}</td>
      <td>${currency.format(item.price)}</td>
      <td>
        <div class="stock-cell">
          ${stockBadge(item.stock)}
          <div class="stock-actions">
            <button class="inline-button" type="button" data-action="stock-dec" data-id="${item.id}">-1</button>
            <button class="inline-button" type="button" data-action="stock-inc" data-id="${item.id}">+1</button>
          </div>
        </div>
      </td>
      <td>
        <div class="table-actions">
          <button class="inline-button" type="button" data-action="edit" data-id="${item.id}">Edit</button>
          <button class="inline-button delete" type="button" data-action="delete" data-id="${item.id}">Delete</button>
        </div>
      </td>`;
    elements.tableBody.appendChild(row);
  });
}

function renderLowStockList() {
  elements.lowStockList.innerHTML = "";
  const items = state.inventory.filter((item) => item.stock <= LOW_STOCK_LIMIT).sort((a, b) => a.stock - b.stock);
  if (!items.length) {
    elements.lowStockList.innerHTML = '<div class="empty-state">No low-stock items right now.</div>';
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "low-stock-card";
    card.innerHTML = `
      <div><strong>${item.name}</strong><p>${item.category}</p></div>
      <div class="low-stock-meta">${stockBadge(item.stock)}<span>${currency.format(item.price)}</span></div>`;
    elements.lowStockList.appendChild(card);
  });
}

function sevenDaySales() {
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - offset);
    days.push({
      key: date.toDateString(),
      label: new Intl.DateTimeFormat("en-KE", { weekday: "short" }).format(date),
      total: 0
    });
  }
  state.salesHistory.forEach((sale) => {
    const saleKey = new Date(sale.timestamp).toDateString();
    const bucket = days.find((day) => day.key === saleKey);
    if (bucket) {
      bucket.total += Number(sale.total) || 0;
    }
  });
  return days;
}

function renderSalesChart() {
  const canvas = elements.salesChart;
  const context = canvas.getContext("2d");
  const data = sevenDaySales();
  const maxValue = Math.max(...data.map((item) => item.total), 1);
  const width = canvas.width;
  const height = canvas.height;
  const padding = { top: 20, right: 20, bottom: 40, left: 50 };
  const chartHeight = height - padding.top - padding.bottom;
  const chartWidth = width - padding.left - padding.right;
  const barWidth = Math.min(64, chartWidth / data.length - 18);
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#f9f4ec";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "#ddd3c5";
  context.lineWidth = 1;
  for (let step = 0; step <= 4; step += 1) {
    const y = padding.top + (chartHeight / 4) * step;
    context.beginPath();
    context.moveTo(padding.left, y);
    context.lineTo(width - padding.right, y);
    context.stroke();
  }
  context.fillStyle = "#6d655d";
  context.font = "12px Segoe UI";
  context.textAlign = "right";
  for (let step = 0; step <= 4; step += 1) {
    const value = Math.round(maxValue - (maxValue / 4) * step);
    const y = padding.top + (chartHeight / 4) * step + 4;
    context.fillText(currency.format(value), padding.left - 8, y);
  }
  data.forEach((item, index) => {
    const x = padding.left + index * (chartWidth / data.length) + 10;
    const barHeight = (item.total / maxValue) * (chartHeight - 12);
    const y = height - padding.bottom - barHeight;
    context.fillStyle = "#dfeee7";
    context.fillRect(x, padding.top, barWidth, chartHeight);
    context.fillStyle = "#0f8f54";
    context.fillRect(x, y, barWidth, Math.max(barHeight, 4));
    context.fillStyle = "#1f1a14";
    context.textAlign = "center";
    context.font = "12px Segoe UI";
    context.fillText(item.label, x + barWidth / 2, height - 14);
    context.fillStyle = "#0b6e41";
    context.font = "11px Segoe UI";
    context.fillText(currency.format(item.total), x + barWidth / 2, y - 8);
  });
}

function renderSpotCheckLog() {
  elements.spotCheckLog.innerHTML = "";
  if (!state.spotChecks.length) {
    elements.spotCheckLog.innerHTML = '<div class="empty-state">No spot checks recorded yet.</div>';
    return;
  }
  state.spotChecks.slice(0, 8).forEach((entry) => {
    const card = document.createElement("article");
    card.className = "spotcheck-card";
    card.innerHTML = `
      <div class="history-top"><strong>${entry.productName}</strong><strong>${entry.variance > 0 ? `+${entry.variance}` : entry.variance}</strong></div>
      <p>System ${entry.systemCount} -> Actual ${entry.actualCount}</p>
      <div class="history-meta"><span>${entry.note || "No note"}</span><span>${formatDateTime(entry.timestamp)}</span></div>`;
    elements.spotCheckLog.appendChild(card);
  });
}

function refreshDashboard() {
  renderStats();
  renderCategoryFilter();
  populateSpotCheckProducts();
  renderTable();
  renderLowStockList();
  renderSpotCheckLog();
  renderSalesChart();
}

function populateShopSettingsForm() {
  const settings = state.shopSettings;
  elements.shopName.value = settings.name || "";
  elements.shopLocation.value = settings.location || "";
  elements.shopContact.value = settings.contact || "";
  elements.shopEmail.value = settings.email || "";
  elements.shopWebsite.value = settings.website || "";
  elements.shopCurrencyLabel.value = settings.currencyLabel || "";
  elements.shopTaxLabel.value = settings.taxLabel || "";
  elements.shopTaxValue.value = settings.taxValue || "";
  elements.shopAttendantLabel.value = settings.attendantLabel || "";
  elements.shopReceiptFooter.value = settings.receiptFooter || "";
}

function populateAuthSettingsForm() {
  elements.authEmail.value = state.authUser?.email || "";
}

function updateSpotCheckFields() {
  const selectedId = Number(elements.spotCheckProduct.value);
  const item = state.inventory.find((entry) => Number(entry.id) === selectedId);
  const systemCount = item ? Number(item.stock || 0) : 0;
  const actualCount = Math.max(0, Number(elements.spotCheckActualCount.value) || 0);
  const variance = actualCount - systemCount;
  elements.spotCheckSystemCount.value = String(systemCount);
  elements.spotCheckActualCount.value = String(actualCount);
  elements.spotCheckVariance.value = variance > 0 ? `+${variance}` : String(variance);
}

function resetSpotCheckForm() {
  elements.spotCheckForm.reset();
  if (state.inventory.length) {
    elements.spotCheckProduct.value = String(state.inventory[0].id);
  }
  updateSpotCheckFields();
}

function resetForm() {
  elements.form.reset();
  elements.productId.value = "";
  elements.formTitle.textContent = "Add Product";
  elements.saveProduct.textContent = "Save Product";
}

function fillForm(item) {
  elements.productId.value = String(item.id);
  elements.productName.value = item.name;
  elements.productCategory.value = item.category;
  elements.productPrice.value = item.price;
  elements.formTitle.textContent = "Edit Product";
  elements.saveProduct.textContent = "Update Product";
}

async function loadDashboard() {
  const result = await api("/api/admin/dashboard", { method: "GET" });
  state.inventory = result.inventory || [];
  state.salesHistory = result.salesHistory || [];
  state.shopSettings = result.shopSettings || { ...defaultShopSettings };
  state.spotChecks = result.spotChecks || [];
  refreshDashboard();
  populateShopSettingsForm();
  resetSpotCheckForm();
}

async function upsertProduct(event) {
  event.preventDefault();
  const id = elements.productId.value.trim();
  const name = elements.productName.value.trim();
  const category = elements.productCategory.value.trim();
  const price = Number(elements.productPrice.value);
  if (!name || !category || Number.isNaN(price) || price < 0) {
    setToast("Enter a valid product name, category, and price.");
    return;
  }
  const existing = state.inventory.find((item) => String(item.id) === id);
  try {
    const result = await api("/api/admin/inventory", {
      method: "POST",
      body: JSON.stringify({
        id: id ? Number(id) : undefined,
        name,
        category,
        price,
        stock: existing ? existing.stock : 0
      })
    });
    state.inventory = result.inventory || [];
    refreshDashboard();
    resetForm();
    setToast(id ? "Product updated." : "Product added with zero opening stock.");
  } catch (error) {
    setToast(error.message);
  }
}

async function changeStock(itemId, delta) {
  try {
    const result = await api(`/api/admin/inventory/${itemId}/stock`, {
      method: "PATCH",
      body: JSON.stringify({ delta })
    });
    state.inventory = result.inventory || [];
    refreshDashboard();
    setToast("Stock updated.");
  } catch (error) {
    setToast(error.message);
  }
}

async function handleTableClick(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }
  const itemId = Number(button.dataset.id);
  const item = state.inventory.find((entry) => Number(entry.id) === itemId);
  if (!item) {
    return;
  }
  if (button.dataset.action === "edit") {
    fillForm(item);
    return;
  }
  if (button.dataset.action === "stock-inc") {
    await changeStock(itemId, 1);
    return;
  }
  if (button.dataset.action === "stock-dec") {
    await changeStock(itemId, -1);
    return;
  }
  try {
    const result = await api(`/api/admin/inventory/${itemId}`, { method: "DELETE" });
    state.inventory = result.inventory || [];
    refreshDashboard();
    if (elements.productId.value && Number(elements.productId.value) === itemId) {
      resetForm();
    }
    setToast("Product deleted.");
  } catch (error) {
    setToast(error.message);
  }
}

async function restoreDefaults() {
  if (!window.confirm("Reset all products back to the default sample catalog?")) {
    return;
  }
  try {
    const result = await api("/api/admin/inventory/reset", {
      method: "POST",
      body: JSON.stringify({})
    });
    state.inventory = result.inventory || [];
    refreshDashboard();
    resetForm();
    setToast("Default catalog restored.");
  } catch (error) {
    setToast(error.message);
  }
}

async function applySpotCheck(event) {
  event.preventDefault();
  const productId = Number(elements.spotCheckProduct.value);
  const actualCount = Math.max(0, Number(elements.spotCheckActualCount.value) || 0);
  const note = elements.spotCheckNote.value.trim();
  try {
    const result = await api("/api/admin/spot-checks", {
      method: "POST",
      body: JSON.stringify({ productId, actualCount, note })
    });
    state.inventory = result.inventory || [];
    state.spotChecks = result.spotChecks || [];
    refreshDashboard();
    resetSpotCheckForm();
    setToast("Spot check applied.");
  } catch (error) {
    setToast(error.message);
  }
}

async function saveShopDetails(event) {
  event.preventDefault();
  try {
    const result = await api("/api/admin/shop-settings", {
      method: "PUT",
      body: JSON.stringify({
        name: elements.shopName.value.trim() || defaultShopSettings.name,
        location: elements.shopLocation.value.trim() || defaultShopSettings.location,
        contact: elements.shopContact.value.trim() || defaultShopSettings.contact,
        email: elements.shopEmail.value.trim() || defaultShopSettings.email,
        website: elements.shopWebsite.value.trim() || defaultShopSettings.website,
        currencyLabel: elements.shopCurrencyLabel.value.trim() || defaultShopSettings.currencyLabel,
        taxLabel: elements.shopTaxLabel.value.trim() || defaultShopSettings.taxLabel,
        taxValue: elements.shopTaxValue.value.trim() || defaultShopSettings.taxValue,
        attendantLabel: elements.shopAttendantLabel.value.trim() || defaultShopSettings.attendantLabel,
        receiptFooter: elements.shopReceiptFooter.value.trim() || defaultShopSettings.receiptFooter
      })
    });
    state.shopSettings = result.shopSettings || { ...defaultShopSettings };
    populateShopSettingsForm();
    setToast("Shop details updated.");
  } catch (error) {
    setToast(error.message);
  }
}

async function resetShopDetails() {
  state.shopSettings = { ...defaultShopSettings };
  populateShopSettingsForm();
  try {
    const result = await api("/api/admin/shop-settings", {
      method: "PUT",
      body: JSON.stringify(state.shopSettings)
    });
    state.shopSettings = result.shopSettings || { ...defaultShopSettings };
    populateShopSettingsForm();
    setToast("Shop details reset.");
  } catch (error) {
    setToast(error.message);
  }
}

async function unlockAdmin(event) {
  event.preventDefault();
  try {
    const result = await api("/api/auth/login/start", {
      method: "POST",
      body: JSON.stringify({
        email: elements.adminEmail.value.trim(),
        password: elements.adminPassword.value
      })
    });
    state.authenticated = true;
    state.authUser = result.user;
    updateAccessView();
    populateAuthSettingsForm();
    await loadDashboard();
    setToast("Admin unlocked.");
  } catch (error) {
    elements.loginMessage.textContent = error.message;
  }
}

async function checkSession() {
  try {
    const result = await api("/api/auth/session", { method: "GET" });
    state.authenticated = Boolean(result.authenticated);
    state.authUser = result.user || null;
    updateAccessView();
    if (state.authenticated) {
      populateAuthSettingsForm();
      await loadDashboard();
    }
  } catch {
    state.authenticated = false;
    state.authUser = null;
    updateAccessView();
  }
}

async function lockAdmin() {
  try {
    await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
  } catch {
    // Best effort.
  }
  state.authenticated = false;
  state.authUser = null;
  updateAccessView();
}

async function updateAuthSettings(event) {
  event.preventDefault();
  const currentPassword = elements.currentPassword.value;
  const email = elements.authEmail.value.trim();
  const newPassword = elements.newPassword.value;
  const confirmPassword = elements.confirmPassword.value;
  if (newPassword && newPassword !== confirmPassword) {
    elements.authMessage.textContent = "New password and confirmation do not match.";
    return;
  }
  try {
    const result = await api("/api/admin/auth-settings", {
      method: "PUT",
      body: JSON.stringify({
        currentPassword,
        email,
        newPassword: newPassword || undefined
      })
    });
    state.authUser = result.user;
    elements.authSettingsForm.reset();
    elements.authMessage.textContent = "Admin login details updated.";
    populateAuthSettingsForm();
    setToast("Admin login updated.");
  } catch (error) {
    elements.authMessage.textContent = error.message;
  }
}

function bindEvents() {
  elements.loginForm.addEventListener("submit", unlockAdmin);
  elements.logoutAdmin.addEventListener("click", lockAdmin);
  elements.authSettingsForm.addEventListener("submit", updateAuthSettings);
  elements.shopSettingsForm.addEventListener("submit", saveShopDetails);
  elements.resetShopSettings.addEventListener("click", resetShopDetails);
  elements.spotCheckForm.addEventListener("submit", applySpotCheck);
  elements.resetSpotCheck.addEventListener("click", resetSpotCheckForm);
  elements.spotCheckProduct.addEventListener("change", updateSpotCheckFields);
  elements.spotCheckActualCount.addEventListener("input", updateSpotCheckFields);
  elements.form.addEventListener("submit", upsertProduct);
  elements.resetForm.addEventListener("click", resetForm);
  elements.resetInventory.addEventListener("click", restoreDefaults);
  elements.tableBody.addEventListener("click", handleTableClick);
  elements.searchInventory.addEventListener("input", (event) => {
    state.searchTerm = event.target.value;
    renderTable();
  });
  elements.filterCategory.addEventListener("change", (event) => {
    state.selectedCategory = event.target.value;
    renderTable();
  });
}

async function init() {
  if (ensureHostedPage("admin")) {
    return;
  }
  bindEvents();
  refreshDashboard();
  populateShopSettingsForm();
  populateAuthSettingsForm();
  resetSpotCheckForm();
  await checkSession();
}

init();
