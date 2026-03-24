(function attachAppData(global) {
  const defaultInventory = [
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

  const defaultShopSettings = {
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

  const currency = new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0
  });

  function formatDateTime(timestamp) {
    return new Intl.DateTimeFormat("en-KE", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(timestamp));
  }

  function createSaleId() {
    const stamp = Date.now().toString().slice(-6);
    const random = Math.floor(Math.random() * 90 + 10);
    return `TX-${stamp}${random}`;
  }

  function appOrigin() {
    if (window.location.protocol === "file:") {
      return "http://localhost:3000";
    }
    return window.location.origin;
  }

  function buildUrl(path) {
    return new URL(path, `${appOrigin()}/`).toString();
  }

  function ensureHostedPage(page) {
    if (window.location.protocol !== "file:") {
      return false;
    }
    const targetPath = page === "admin" ? "/admin" : "/";
    window.location.replace(buildUrl(targetPath));
    return true;
  }

  global.AppData = {
    currency,
    defaultInventory,
    defaultShopSettings,
    formatDateTime,
    createSaleId,
    appOrigin,
    buildUrl,
    ensureHostedPage
  };
})(window);
