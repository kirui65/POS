const { currency, formatDateTime, createSaleId, buildUrl, ensureHostedPage } = window.AppData;

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const state = {
  inventory: [],
  cart: [],
  selectedCategory: "All",
  searchTerm: "",
  history: [],
  shopSettings: null,
  latestSale: null
};

const elements = {
  categoryTabs: document.getElementById("category-tabs"),
  catalogGrid: document.getElementById("catalog-grid"),
  searchInput: document.getElementById("search-input"),
  cartItems: document.getElementById("cart-items"),
  subtotal: document.getElementById("subtotal"),
  discountValue: document.getElementById("discount-value"),
  total: document.getElementById("total"),
  discountInput: document.getElementById("discount-input"),
  paymentMethod: document.getElementById("payment-method"),
  mpesaCodeGroup: document.getElementById("mpesa-code-group"),
  mpesaCode: document.getElementById("mpesa-code"),
  checkoutForm: document.getElementById("checkout-form"),
  receipt: document.getElementById("receipt"),
  historyList: document.getElementById("history-list"),
  todaySales: document.getElementById("today-sales"),
  todayOrders: document.getElementById("today-orders"),
  averageSale: document.getElementById("average-sale"),
  clearCart: document.getElementById("clear-cart"),
  printReceipt: document.getElementById("print-receipt"),
  customerName: document.getElementById("customer-name"),
  customerPhone: document.getElementById("customer-phone"),
  template: document.getElementById("catalog-item-template"),
  quickTotal: document.getElementById("quick-total"),
  quickItems: document.getElementById("quick-items"),
  quickPayment: document.getElementById("quick-payment"),
  inventoryCount: document.getElementById("inventory-count"),
  activeCategory: document.getElementById("active-category"),
  saleStatus: document.getElementById("sale-status"),
  emptyHint: document.getElementById("empty-hint"),
  toast: document.getElementById("toast"),
  liveTime: document.getElementById("live-time")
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
    throw new Error("Cannot reach the POS server. Open the app from http://localhost:3000.");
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

function categories() {
  return ["All", ...new Set(state.inventory.map((item) => item.category))];
}

function filteredInventory() {
  const term = state.searchTerm.trim().toLowerCase();
  return state.inventory.filter((item) => {
    const matchesCategory =
      state.selectedCategory === "All" || item.category === state.selectedCategory;
    const matchesSearch = !term || item.name.toLowerCase().includes(term);
    return matchesCategory && matchesSearch;
  });
}

function cartTotals() {
  const subtotal = state.cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const discount = Math.max(0, Number(elements.discountInput.value) || 0);
  return { subtotal, discount, total: Math.max(0, subtotal - discount) };
}

function syncCartWithInventory() {
  const inventoryById = new Map(state.inventory.map((item) => [item.id, item]));
  state.cart = state.cart
    .map((item) => {
      const current = inventoryById.get(item.id);
      if (!current || current.stock <= 0) {
        return null;
      }
      return { ...current, quantity: Math.min(item.quantity, current.stock) };
    })
    .filter(Boolean);
}

function renderCategoryTabs() {
  elements.categoryTabs.innerHTML = "";
  categories().forEach((category) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `tab-button${state.selectedCategory === category ? " active" : ""}`;
    button.textContent = category;
    button.addEventListener("click", () => {
      state.selectedCategory = category;
      renderCategoryTabs();
      renderCatalog();
      renderMiniStats();
    });
    elements.categoryTabs.appendChild(button);
  });
}

function renderCatalog() {
  const filtered = filteredInventory();
  elements.catalogGrid.innerHTML = "";
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state catalog-empty";
    empty.textContent = "No matching items in this category.";
    elements.catalogGrid.appendChild(empty);
    return;
  }

  filtered.forEach((item) => {
    const fragment = elements.template.content.cloneNode(true);
    fragment.querySelector(".item-category").textContent = item.category;
    fragment.querySelector(".item-name").textContent = item.name;
    fragment.querySelector(".item-price").textContent = currency.format(item.price);
    fragment.querySelector(".item-stock").textContent =
      item.stock > 900 ? "Available on demand" : `${item.stock} in stock`;
    const addButton = fragment.querySelector(".add-button");
    addButton.disabled = item.stock <= 0;
    addButton.textContent = item.stock <= 0 ? "Out of stock" : "Add";
    addButton.addEventListener("click", () => addToCart(item.id));
    elements.catalogGrid.appendChild(fragment);
  });
}

function renderMiniStats() {
  const totals = cartTotals();
  elements.quickTotal.textContent = currency.format(totals.total);
  elements.quickItems.textContent = String(state.cart.reduce((sum, item) => sum + item.quantity, 0));
  elements.quickPayment.textContent = elements.paymentMethod.value;
  elements.inventoryCount.textContent = String(filteredInventory().length);
  elements.activeCategory.textContent = state.selectedCategory;
  if (state.cart.length) {
    elements.saleStatus.textContent = "Sale in progress";
    elements.emptyHint.textContent = "Cart ready for checkout";
  } else {
    elements.saleStatus.textContent = "Waiting for items";
    elements.emptyHint.textContent = "Add products to start a sale";
  }
}

function addToCart(itemId) {
  const existing = state.cart.find((item) => item.id === itemId);
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item || item.stock <= 0) {
    setToast("This item is out of stock.");
    renderCatalog();
    return;
  }
  if (existing) {
    if (existing.quantity >= item.stock) {
      setToast("No more units available for this item.");
      return;
    }
    existing.quantity += 1;
  } else {
    state.cart.push({ ...item, quantity: 1 });
  }
  renderCart();
  renderMiniStats();
  setToast("Item added to cart.");
}

function updateQuantity(itemId, change) {
  state.cart = state.cart
    .map((item) => {
      if (item.id !== itemId) {
        return item;
      }
      const latest = state.inventory.find((entry) => entry.id === itemId) || item;
      const nextQuantity = Math.max(0, item.quantity + change);
      return { ...latest, quantity: Math.min(nextQuantity, latest.stock) };
    })
    .filter((item) => item.quantity > 0);
  renderCart();
  renderMiniStats();
}

function renderCart() {
  elements.cartItems.innerHTML = "";
  if (!state.cart.length) {
    elements.cartItems.innerHTML =
      '<div class="empty-state">Cart is empty. Add products to begin.</div>';
  } else {
    state.cart.forEach((item) => {
      const row = document.createElement("article");
      row.className = "cart-row";
      row.innerHTML = `
        <div class="cart-meta">
          <strong>${item.name}</strong>
          <p>${currency.format(item.price)} each</p>
        </div>
        <div class="cart-side">
          <div class="qty-controls">
            <button class="qty-button" type="button">-</button>
            <strong>${item.quantity}</strong>
            <button class="qty-button" type="button">+</button>
          </div>
          <p>${currency.format(item.price * item.quantity)}</p>
        </div>
      `;
      const [decrease, increase] = row.querySelectorAll(".qty-button");
      decrease.addEventListener("click", () => updateQuantity(item.id, -1));
      increase.addEventListener("click", () => updateQuantity(item.id, 1));
      elements.cartItems.appendChild(row);
    });
  }
  const totals = cartTotals();
  elements.subtotal.textContent = currency.format(totals.subtotal);
  elements.discountValue.textContent = currency.format(totals.discount);
  elements.total.textContent = currency.format(totals.total);
}

function renderReceipt() {
  if (!state.latestSale || !state.shopSettings) {
    elements.receipt.className = "receipt empty-state";
    elements.receipt.textContent = "Complete a sale to generate a receipt preview.";
    return;
  }
  const sale = state.latestSale;
  const shop = state.shopSettings;
  const itemCount = sale.items.reduce((sum, item) => sum + item.quantity, 0);
  elements.receipt.className = "receipt";
  elements.receipt.innerHTML = `
    <div class="receipt-block">
      <div class="receipt-header">
        <div>
          <p class="receipt-shop">${shop.name}</p>
          <p>${shop.location}</p>
          <p>${shop.contact}</p>
          <p>${shop.email}</p>
        </div>
        <div class="receipt-header-right">
          <strong>Receipt</strong>
          <p>No: ${sale.id}</p>
          <p>${formatDateTime(sale.timestamp)}</p>
          <p>${shop.taxLabel}: ${shop.taxValue}</p>
        </div>
      </div>
      <div class="receipt-grid">
        <span><strong>Customer</strong><small>${sale.customerName || "Walk-in"}</small></span>
        <span><strong>Phone</strong><small>${sale.customerPhone || "N/A"}</small></span>
        <span><strong>Payment method</strong><small>${sale.paymentMethod}</small></span>
        <span><strong>Payment reference</strong><small>${sale.mpesaCode || "N/A"}</small></span>
        <span><strong>Items sold</strong><small>${itemCount}</small></span>
        <span><strong>Status</strong><small>${sale.status || "Completed"}</small></span>
      </div>
      <div class="receipt-items">
        <div class="receipt-table-head">
          <span>Item</span><span>Qty</span><span>Price</span><span>Total</span>
        </div>
        ${sale.items.map((item) => `
          <div class="receipt-line receipt-item-row">
            <span>${item.name}</span>
            <span>${item.quantity}</span>
            <span>${currency.format(item.price)}</span>
            <strong>${currency.format(item.price * item.quantity)}</strong>
          </div>
        `).join("")}
        <div class="receipt-line"><span>Subtotal</span><strong>${currency.format(sale.subtotal)}</strong></div>
        <div class="receipt-line"><span>Discount</span><strong>${currency.format(sale.discount)}</strong></div>
        <div class="receipt-line receipt-total-line"><span>Total</span><strong>${currency.format(sale.total)}</strong></div>
      </div>
      <div class="receipt-footer">
        <p>${shop.attendantLabel} ${shop.name}</p>
        <p>${shop.receiptFooter}</p>
      </div>
    </div>
  `;
}

function buildPrintableReceiptMarkup(sale) {
  const shop = state.shopSettings;
  const itemCount = sale.items.reduce((sum, item) => sum + item.quantity, 0);
  const rows = sale.items.map((item) => `
    <tr>
      <td>${escapeHtml(item.name)}</td>
      <td class="center">${item.quantity}</td>
      <td class="right">${currency.format(item.price)}</td>
      <td class="right strong">${currency.format(item.price * item.quantity)}</td>
    </tr>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Receipt ${escapeHtml(sale.id)}</title><style>
    :root{--paper:#ffffff;--ink:#1d1a16;--muted:#686055;--line:#ddd3c5;--brand:#0b6e41;--soft:#f6f1e9}*{box-sizing:border-box}body{margin:0;background:#ece5d9;color:var(--ink);font-family:"Segoe UI",Tahoma,sans-serif}.page{width:100%;max-width:210mm;min-height:297mm;margin:24px auto;background:var(--paper);border-radius:24px;box-shadow:0 20px 50px rgba(45,27,8,.12);overflow:hidden;display:flex;justify-content:center;align-items:flex-start}.sheet{width:148mm;min-height:210mm;padding:18mm 16mm}.topbar{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;padding-bottom:18px;border-bottom:1px solid var(--line)}.brand h1,.meta h2,.summary-total strong{margin:0}.brand h1{font-size:2rem;line-height:1}.meta{text-align:right}.eyebrow{margin:0 0 8px;color:var(--brand);font-size:12px;letter-spacing:.16em;text-transform:uppercase;font-weight:700}.brand p,.meta p,.footnote{margin:6px 0 0;color:var(--muted)}.summary-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:22px 0}.summary-card,.detail-box{background:var(--soft);border:1px solid var(--line);border-radius:18px;padding:16px}.summary-card span,.detail-box span{display:block;color:var(--brand);font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:700;margin-bottom:10px}.summary-card strong{font-size:1.4rem;display:block}.detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:22px}.detail-box p{margin:0;font-size:1.02rem}table{width:100%;border-collapse:collapse;border:1px solid var(--line);border-radius:18px;overflow:hidden}thead th{background:#f4efe8;color:var(--brand);font-size:12px;letter-spacing:.12em;text-transform:uppercase;text-align:left;padding:14px 16px}tbody td,tfoot td{padding:14px 16px;border-top:1px solid var(--line);vertical-align:top}.right{text-align:right}.center{text-align:center}.strong{font-weight:700}tfoot td{background:#fcfaf7}.summary-total td{font-size:1.1rem;font-weight:700}.footer{display:flex;justify-content:space-between;gap:16px;margin-top:22px;padding-top:18px;border-top:1px solid var(--line)}.footer strong{display:block;margin-bottom:8px}@page{size:A4 portrait;margin:10mm}@media print{body{background:#fff}.page{width:100%;max-width:none;min-height:0;margin:0;box-shadow:none;border-radius:0;display:block}.sheet{width:148mm;min-height:210mm;padding:0;margin:0 auto}}
  </style></head><body><div class="page"><div class="sheet"><div class="topbar"><div class="brand"><p class="eyebrow">M-Pesa Shop Receipt</p><h1>${escapeHtml(shop.name)}</h1><p>${escapeHtml(shop.location)}</p><p>${escapeHtml(shop.contact)}</p><p>${escapeHtml(shop.email)}</p><p>${escapeHtml(shop.website)}</p></div><div class="meta"><p class="eyebrow">Transaction</p><h2>${escapeHtml(sale.id)}</h2><p>${escapeHtml(formatDateTime(sale.timestamp))}</p><p>Status: Completed</p><p>${escapeHtml(shop.taxLabel)}: ${escapeHtml(shop.taxValue)}</p></div></div><div class="summary-grid"><div class="summary-card"><span>Total Amount</span><strong>${currency.format(sale.total)}</strong><p class="footnote">Final paid total</p></div><div class="summary-card"><span>Payment</span><strong>${escapeHtml(sale.paymentMethod)}</strong><p class="footnote">Reference: ${escapeHtml(sale.mpesaCode || "N/A")}</p></div><div class="summary-card"><span>Items</span><strong>${itemCount}</strong><p class="footnote">Units sold</p></div></div><div class="detail-grid"><div class="detail-box"><span>Customer</span><p>${escapeHtml(sale.customerName || "Walk-in Customer")}</p></div><div class="detail-box"><span>Phone</span><p>${escapeHtml(sale.customerPhone || "N/A")}</p></div></div><table><thead><tr><th>Item</th><th class="center">Qty</th><th class="right">Unit Price</th><th class="right">Line Total</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="3" class="right">Subtotal</td><td class="right strong">${currency.format(sale.subtotal)}</td></tr><tr><td colspan="3" class="right">Discount</td><td class="right strong">${currency.format(sale.discount)}</td></tr><tr class="summary-total"><td colspan="3" class="right">Grand Total</td><td class="right"><strong>${currency.format(sale.total)}</strong></td></tr></tfoot></table><div class="footer"><div><strong>${escapeHtml(shop.attendantLabel)}</strong><div>${escapeHtml(shop.name)}</div></div><div class="meta"><strong>Receipt Note</strong><div>${escapeHtml(shop.receiptFooter)}</div></div></div></div></div></body></html>`;
}

function printReceiptDocument() {
  if (!state.latestSale) {
    setToast("Complete a sale before printing a receipt.");
    return;
  }
  const printWindow = window.open("", "_blank", "width=1100,height=1400");
  if (!printWindow) {
    setToast("Allow pop-ups to print or save the receipt as PDF.");
    return;
  }
  printWindow.document.open();
  printWindow.document.write(buildPrintableReceiptMarkup(state.latestSale));
  printWindow.document.close();
  printWindow.focus();
  printWindow.onload = () => printWindow.print();
}

function renderHistory() {
  elements.historyList.innerHTML = "";
  if (!state.history.length) {
    elements.historyList.innerHTML = '<div class="empty-state">No sales saved yet.</div>';
    return;
  }
  state.history.slice(0, 8).forEach((sale) => {
    const card = document.createElement("article");
    card.className = "history-item";
    card.innerHTML = `
      <div class="history-top">
        <strong>#${sale.id}</strong>
        <strong>${currency.format(sale.total)}</strong>
      </div>
      <p>${sale.paymentMethod}${sale.mpesaCode ? ` - ${sale.mpesaCode}` : ""}</p>
      <div class="history-meta">
        <span>${sale.customerName || "Walk-in"}</span>
        <span>${formatDateTime(sale.timestamp)}</span>
      </div>`;
    elements.historyList.appendChild(card);
  });
}

function renderStats() {
  const today = new Date().toDateString();
  const todaysSales = state.history.filter((sale) => new Date(sale.timestamp).toDateString() === today);
  const total = todaysSales.reduce((sum, sale) => sum + sale.total, 0);
  const average = todaysSales.length ? Math.round(total / todaysSales.length) : 0;
  elements.todaySales.textContent = currency.format(total);
  elements.todayOrders.textContent = String(todaysSales.length);
  elements.averageSale.textContent = currency.format(average);
}

function toggleMpesaField() {
  const isMpesa = elements.paymentMethod.value === "M-Pesa";
  elements.mpesaCodeGroup.style.display = isMpesa ? "grid" : "none";
  elements.mpesaCode.toggleAttribute("required", isMpesa);
  renderMiniStats();
}

async function completeSale(event) {
  event.preventDefault();
  if (!state.cart.length) {
    setToast("Add at least one item before checkout.");
    return;
  }
  const { subtotal, discount, total } = cartTotals();
  const paymentMethod = elements.paymentMethod.value;
  const mpesaCode = paymentMethod === "M-Pesa" ? elements.mpesaCode.value.trim() : "";
  if (paymentMethod === "M-Pesa" && !mpesaCode) {
    setToast("Enter the M-Pesa transaction code.");
    return;
  }
  const sale = {
    id: createSaleId(),
    timestamp: new Date().toISOString(),
    customerName: elements.customerName.value.trim(),
    customerPhone: elements.customerPhone.value.trim(),
    paymentMethod,
    mpesaCode,
    subtotal,
    discount,
    total,
    status: "Completed",
    items: state.cart.map((item) => ({ id: item.id, name: item.name, price: item.price, quantity: item.quantity }))
  };

  try {
    const result = await api("/api/pos/sales", {
      method: "POST",
      body: JSON.stringify({ sale })
    });
    state.latestSale = result.sale;
    state.history = result.salesHistory;
    state.inventory = result.inventory;
    state.cart = [];
    elements.checkoutForm.reset();
    elements.discountInput.value = 0;
    elements.paymentMethod.value = "M-Pesa";
    toggleMpesaField();
    renderCart();
    renderReceipt();
    renderHistory();
    renderStats();
    renderCategoryTabs();
    renderCatalog();
    renderMiniStats();
    setToast(`Sale ${sale.id} completed.`);
  } catch (error) {
    setToast(error.message);
    await loadBootstrap();
  }
}

function clearCart() {
  state.cart = [];
  renderCart();
  renderMiniStats();
  setToast("Cart cleared.");
}

function updateLiveTime() {
  elements.liveTime.textContent = new Intl.DateTimeFormat("en-KE", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date());
}

async function loadBootstrap() {
  try {
    const result = await api("/api/pos/bootstrap", { method: "GET" });
    state.inventory = result.inventory || [];
    state.shopSettings = result.shopSettings || null;
    state.history = result.salesHistory || [];
    state.latestSale = state.history[0] || null;
    syncCartWithInventory();
    renderCategoryTabs();
    renderCatalog();
    renderCart();
    renderReceipt();
    renderHistory();
    renderStats();
    renderMiniStats();
  } catch (error) {
    setToast(error.message);
  }
}

function bindEvents() {
  elements.searchInput.addEventListener("input", (event) => {
    state.searchTerm = event.target.value;
    renderCatalog();
    renderMiniStats();
  });
  elements.discountInput.addEventListener("input", () => {
    renderCart();
    renderMiniStats();
  });
  elements.paymentMethod.addEventListener("change", toggleMpesaField);
  elements.checkoutForm.addEventListener("submit", completeSale);
  elements.clearCart.addEventListener("click", clearCart);
  elements.printReceipt.addEventListener("click", printReceiptDocument);
}

async function init() {
  if (ensureHostedPage("pos")) {
    return;
  }
  bindEvents();
  await loadBootstrap();
  toggleMpesaField();
  updateLiveTime();
  window.setInterval(updateLiveTime, 30000);
}

init();
