/* Laman admin: login + update stok/teks + status order */

import {
  MODE,
  firebaseConfigReport,
  ensureSeedRemote,
  subscribeProducts,
  upsertProducts,
  deleteProduct,
  subscribeBusinessSettings,
  updateBusinessSettings,
  subscribeAllOrders,
  updateOrderStatus,
  updateOrder,
  signInAdmin,
  signOutAdmin,
  onAdminAuthChange,
  createAdminUser,
  resetOrderCounter,
  statusLabel,
  isSudahJadi,
  isSiapDiantar,
} from "./firebase.js";

window.ensureSeed?.();
await ensureSeedRemote();

if (MODE !== "firebase") {
  const report = firebaseConfigReport?.() || { ok: false, missing: [] };
  const missingText = Array.isArray(report.missing) && report.missing.length
    ? ` (belum diisi: ${report.missing.map((x) => window.escapeHtml(String(x))).join(", ")})`
    : "";
  const wrap = document.createElement("div");
  wrap.className = "container";
  wrap.style.marginTop = "12px";
  wrap.innerHTML = `
    <div class="notice">
      <strong>Mode lokal:</strong> data admin hanya tersimpan di perangkat ini.
      Untuk sinkron ke semua perangkat, isi <strong>firebase-config.js</strong> dan aktifkan Firebase.${missingText}
    </div>
  `;
  const header = document.querySelector("header.topbar");
  if (header) header.insertAdjacentElement("afterend", wrap);
}

const loginCard = document.getElementById("loginCard");
const adminCard = document.getElementById("adminCard");
const businessCard = document.getElementById("businessCard");
const ordersCard = document.getElementById("ordersCard");
const adminUsersCard = document.getElementById("adminUsersCard");
const loginForm = document.getElementById("loginForm");
const loginMsg = document.getElementById("loginMsg");
const logoutBtn = document.getElementById("logoutBtn");
const productsAdmin = document.getElementById("productsAdmin");
const saveProductsBtn = document.getElementById("saveProductsBtn");
const resetStockBtn = document.getElementById("resetStockBtn");
const resetSeedBtn = document.getElementById("resetSeedBtn");
const productsMsg = document.getElementById("productsMsg");
const addProductForm = document.getElementById("addProductForm");
const addProductMsg = document.getElementById("addProductMsg");
const categoryForm = document.getElementById("categoryForm");
const categoryMsg = document.getElementById("categoryMsg");
const categoryAdminList = document.getElementById("categoryAdminList");
const categoryDatalist = document.getElementById("categoryDatalist");
const businessForm = document.getElementById("businessForm");
const businessMsg = document.getElementById("businessMsg");
const addAdminForm = document.getElementById("addAdminForm");
const addAdminMsg = document.getElementById("addAdminMsg");
const ordersArea = document.getElementById("ordersArea");
const exportBtn = document.getElementById("exportBtn");
const clearOrdersBtn = document.getElementById("clearOrdersBtn");
const resetOrderCounterBtn = document.getElementById("resetOrderCounterBtn");
const ordersMsg = document.getElementById("ordersMsg");

let draftProducts = [];
let latestProducts = [];
let latestOrders = [];
let currentCategories = [];
let currentBusinessSettings = { ...(window.FIDA_DEFAULTS?.businessSettings || {}) };
let unsubProducts = null;
let unsubOrders = null;
let unsubBusiness = null;

function showAuthedUI() {
  loginCard.style.display = "none";
  adminCard.style.display = "block";
  businessCard.style.display = "block";
  ordersCard.style.display = "block";
  adminUsersCard.style.display = "block";
  logoutBtn.style.display = "inline-flex";
}

function showLoginUI() {
  loginCard.style.display = "block";
  adminCard.style.display = "none";
  businessCard.style.display = "none";
  ordersCard.style.display = "none";
  adminUsersCard.style.display = "none";
  logoutBtn.style.display = "none";
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeCategories(list) {
  const cleaned = (Array.isArray(list) ? list : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  const map = new Map();
  for (const category of cleaned) map.set(category.toLowerCase(), category);
  return [...map.values()].sort((a, b) => a.localeCompare(b));
}

function getCategoriesFromProducts(products) {
  return normalizeCategories((products || []).map((p) => p?.category).filter(Boolean));
}

function renderCategories(categories) {
  const list = normalizeCategories(categories);
  currentCategories = list;

  if (categoryDatalist) {
    categoryDatalist.innerHTML = list.map((category) => `<option value="${window.escapeHtml(category)}"></option>`).join("");
  }

  if (list.length === 0) {
    categoryAdminList.innerHTML = `<div class="cart-empty">Belum ada kategori khusus. Anda bisa menambah kategori di atas, atau langsung ketik kategori saat menambah produk.</div>`;
    return;
  }

  categoryAdminList.innerHTML = `
    <div class="category-admin-wrap">
      ${list
        .map((category) => `
          <div class="category-admin-item">
            <span class="badge">${window.escapeHtml(category)}</span>
            <button class="btn btn-danger btn-small" type="button" data-cat-del="${window.escapeHtml(category)}">Hapus</button>
          </div>
        `)
        .join("")}
      <div class="hint">Menghapus kategori di sini tidak mengubah kategori yang sudah tersimpan pada produk.</div>
    </div>
  `;
}

function renderBusinessForm(settings) {
  currentBusinessSettings = {
    ...(window.FIDA_DEFAULTS?.businessSettings || {}),
    ...(settings || {}),
  };
  businessForm.storeName.value = currentBusinessSettings.storeName || "";
  businessForm.whatsappNumber.value = currentBusinessSettings.whatsappNumber || window.FIDA_CONTACT?.whatsapp || "";
  businessForm.transferNumber.value = currentBusinessSettings.transferNumber || "";
  businessForm.transferName.value = currentBusinessSettings.transferName || "";
  businessForm.storeAddress.value = currentBusinessSettings.address || "";
  businessForm.copyrightText.value = currentBusinessSettings.copyrightText || "";

  const fromSettings = Array.isArray(currentBusinessSettings.menuCategories)
    ? currentBusinessSettings.menuCategories
    : [];
  if (fromSettings.length > 0) {
    currentCategories = normalizeCategories(fromSettings);
  } else if (currentCategories.length === 0 && latestProducts.length > 0) {
    currentCategories = normalizeCategories(getCategoriesFromProducts(latestProducts));
  }
  renderCategories(currentCategories);
}

function renderProductsAdmin(products) {
  draftProducts = (products || []).map((product) => ({
    id: product.id,
    category: product.category || "",
    name: product.name || "",
    price: Number(product.price) || 0,
    stock: Number(product.stock) || 0,
  }));
  const categories = [...new Set(draftProducts.map((product) => product.category || "Lainnya"))];

  let html = "";
  for (const category of categories) {
    html += `<div class="section-title">${window.escapeHtml(category)} <span class="pill">teks</span></div>`;
    html += `
      <table class="table" aria-label="Tabel produk ${window.escapeHtml(category)}">
        <thead>
          <tr>
            <th>Produk</th>
            <th style="width:180px;">ID</th>
            <th style="width:140px;">Harga</th>
            <th style="width:120px;">Stok</th>
            <th style="width:90px;">Aksi</th>
          </tr>
        </thead>
        <tbody>
    `;
    for (const product of draftProducts.filter((item) => (item.category || "Lainnya") === category)) {
      html += `
        <tr data-id="${product.id}">
          <td>
            <strong>${window.escapeHtml(product.name)}</strong><br/>
            <span class="muted">${window.escapeHtml(product.category || "-")}</span>
          </td>
          <td><span class="muted">${window.escapeHtml(product.id)}</span></td>
          <td><input type="number" min="0" step="1000" value="${Number(product.price) || 0}" data-field="price" style="width:100%;"/></td>
          <td><input type="number" min="0" step="1" value="${Number(product.stock) || 0}" data-field="stock" style="width:100%;"/></td>
          <td><button class="btn btn-danger btn-small" type="button" data-del="${product.id}">Hapus</button></td>
        </tr>
      `;
    }
    html += `</tbody></table>`;
  }

  productsAdmin.innerHTML = html || `<div class="cart-empty">Belum ada produk.</div>`;
}

productsAdmin.addEventListener("click", async (e) => {
  const delButton = e.target.closest("button[data-del]");
  if (!delButton) return;
  const id = delButton.getAttribute("data-del");
  if (!id) return;
  if (!confirm("Hapus produk ini?")) return;

  try {
    await deleteProduct(id);
    draftProducts = draftProducts.filter((product) => product.id !== id);
    renderProductsAdmin(draftProducts);
    productsMsg.innerHTML = `<div class="notice">Produk <strong>${window.escapeHtml(id)}</strong> dihapus.</div>`;
    setTimeout(() => (productsMsg.innerHTML = ""), 2500);
  } catch (err) {
    productsMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal menghapus produk.")}</div>`;
  }
});

productsAdmin.addEventListener("change", (e) => {
  const row = e.target.closest("tr[data-id]");
  if (!row) return;
  const id = row.getAttribute("data-id");
  const product = draftProducts.find((item) => item.id === id);
  if (!product) return;

  if (e.target.matches("input[data-field='stock']")) {
    product.stock = Math.max(0, Number(e.target.value || 0));
  }
  if (e.target.matches("input[data-field='price']")) {
    product.price = Math.max(0, Number(e.target.value || 0));
  }
});

saveProductsBtn.addEventListener("click", async () => {
  try {
    await upsertProducts(draftProducts);
    productsMsg.innerHTML = `<div class="notice">Perubahan produk tersimpan.</div>`;
    setTimeout(() => (productsMsg.innerHTML = ""), 2500);
  } catch (err) {
    productsMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal menyimpan produk.")}</div>`;
  }
});

resetSeedBtn.addEventListener("click", async () => {
  if (!confirm("Reset produk ke data awal?")) return;
  try {
    const seed = (window.seedProducts ? window.seedProducts() : []).map((product) => ({
      id: product.id,
      category: product.category || "",
      name: product.name || "",
      price: Number(product.price) || 0,
      stock: Number(product.stock) || 0,
    }));
    await upsertProducts(seed);
    productsMsg.innerHTML = `<div class="notice">Produk berhasil di-reset.</div>`;
  } catch (err) {
    productsMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal reset produk.")}</div>`;
  }
});

addProductForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  addProductMsg.innerHTML = "";

  const category = addProductForm.pCategory.value.trim();
  const name = addProductForm.pName.value.trim();
  const price = Math.max(0, Number(addProductForm.pPrice.value || 0));
  const stock = Math.max(0, Number(addProductForm.pStock.value || 0));

  if (!category || !name) {
    addProductMsg.innerHTML = `<div class="error">Kategori dan nama produk wajib diisi.</div>`;
    return;
  }

  const id = `custom-${slugify(name) || "produk"}-${Date.now()}`;
  draftProducts.unshift({ id, category, name, price, stock });
  addProductForm.reset();
  addProductMsg.innerHTML = `<div class="notice">Produk ditambahkan ke daftar. Jangan lupa klik “Simpan Perubahan”.</div>`;
  renderProductsAdmin(draftProducts);
});

resetStockBtn.addEventListener("click", async () => {
  const raw = prompt("Reset stok semua produk menjadi angka berapa?", "0");
  if (raw === null) return;
  const value = Math.max(0, Number(raw || 0));
  if (!confirm(`Reset stok semua produk menjadi ${value}?`)) return;

  try {
    const next = (latestProducts || []).map((product) => ({ ...product, stock: value }));
    await upsertProducts(next);
    productsMsg.innerHTML = `<div class="notice">Stok semua produk berhasil di-reset menjadi <strong>${value}</strong>.</div>`;
    setTimeout(() => (productsMsg.innerHTML = ""), 2500);
  } catch (err) {
    productsMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal reset stok.")}</div>`;
  }
});

categoryForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  categoryMsg.innerHTML = "";
  const name = categoryForm.newCategory.value.trim();
  if (!name) {
    categoryMsg.innerHTML = `<div class="error">Nama kategori wajib diisi.</div>`;
    return;
  }

  const next = normalizeCategories([...(currentCategories || []), name]);
  try {
    await updateBusinessSettings({ menuCategories: next });
    categoryForm.reset();
    categoryMsg.innerHTML = `<div class="notice">Kategori ditambahkan: <strong>${window.escapeHtml(name)}</strong></div>`;
    setTimeout(() => (categoryMsg.innerHTML = ""), 2500);
  } catch (err) {
    categoryMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal menambah kategori.")}</div>`;
  }
});

categoryAdminList.addEventListener("click", async (e) => {
  const button = e.target.closest("button[data-cat-del]");
  if (!button) return;
  const category = button.getAttribute("data-cat-del") || "";
  if (!category) return;
  if (!confirm(`Hapus kategori "${category}"?`)) return;

  const next = normalizeCategories((currentCategories || []).filter((item) => item !== category));
  try {
    await updateBusinessSettings({ menuCategories: next });
    categoryMsg.innerHTML = `<div class="notice">Kategori dihapus: <strong>${window.escapeHtml(category)}</strong></div>`;
    setTimeout(() => (categoryMsg.innerHTML = ""), 2500);
  } catch (err) {
    categoryMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal menghapus kategori.")}</div>`;
  }
});

businessForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  businessMsg.innerHTML = "";

  try {
    await updateBusinessSettings({
      storeName: businessForm.storeName.value.trim() || "Fida Candy & Cookies",
      whatsappNumber: businessForm.whatsappNumber.value.trim(),
      transferNumber: businessForm.transferNumber.value.trim(),
      transferName: businessForm.transferName.value.trim(),
      address: businessForm.storeAddress.value.trim(),
      copyrightText: businessForm.copyrightText.value.trim() || "© 2026 rel_drian",
    });
    businessMsg.innerHTML = `<div class="notice">Pengaturan toko berhasil disimpan.</div>`;
    setTimeout(() => (businessMsg.innerHTML = ""), 2500);
  } catch (err) {
    businessMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal menyimpan pengaturan toko.")}</div>`;
  }
});

addAdminForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  addAdminMsg.innerHTML = "";
  let username = addAdminForm.aUser.value.trim();
  if (username.includes("@")) username = username.split("@")[0];
  const password = addAdminForm.aPass.value;

  if (!username || !password) {
    addAdminMsg.innerHTML = `<div class="error">Username dan password wajib diisi.</div>`;
    return;
  }

  try {
    await createAdminUser(username, password);
    addAdminForm.reset();
    addAdminMsg.innerHTML = `<div class="notice">Admin baru berhasil dibuat: <strong>${window.escapeHtml(username)}</strong></div>`;
  } catch (err) {
    addAdminMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal membuat admin baru.")}</div>`;
  }
});

function statusOptionsHtml(current) {
  return [
    { v: "baru", t: "Baru" },
    { v: "diproses", t: "Diproses" },
    { v: "sudah_jadi", t: "Sudah jadi" },
    { v: "siap_diantar", t: "Siap diantar" },
  ]
    .map((option) => `<option value="${option.v}" ${option.v === current ? "selected" : ""}>${option.t}</option>`)
    .join("");
}

function renderOrders(orders) {
  latestOrders = orders || [];
  if (latestOrders.length === 0) {
    ordersArea.innerHTML = `<div class="cart-empty">Belum ada order.</div>`;
    return;
  }

  const sorted = [...latestOrders].sort((a, b) => String(b.createdAtClientISO || "").localeCompare(String(a.createdAtClientISO || "")));
  let html = `
    <table class="table" aria-label="Tabel order masuk">
      <thead>
        <tr>
          <th>ID / Waktu</th>
          <th>Pemesan</th>
          <th>Jadwal (PO)</th>
          <th>Item</th>
          <th>Pembayaran</th>
          <th>Bukti transfer</th>
          <th style="width:140px;">Sudah bayar?</th>
          <th style="width:170px;">Status</th>
          <th>Sudah jadi?</th>
          <th>Siap diantar?</th>
        </tr>
      </thead>
      <tbody>
  `;

  for (const order of sorted.slice(0, 200)) {
    const proof = order.payment?.proofDataUrl || "";
    const proofLink = proof
      ? `<a class="btn btn-ghost btn-small" href="${window.escapeHtml(proof)}" target="_blank" rel="noreferrer">Lihat</a>`
      : `<span class="muted">${order.payment?.method === "transfer" ? "Belum ada" : "-"}</span>`;
    const createdLabel = order.createdAt?.toDate ? window.formatTanggalWaktuID(order.createdAt.toDate()) : "";
    const total = (order.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0), 0);
    const status = order.status || "baru";
    const paid = !!order.paid;

    html += `
      <tr data-order-id="${order.id}">
        <td>
          <strong>${window.escapeHtml(order.id)}</strong><br/>
          <span class="muted">${window.escapeHtml(createdLabel || order.createdAtClientISO || "")}</span>
        </td>
        <td>
          <strong>${window.escapeHtml(order.customer?.name || "")}</strong><br/>
          <span class="muted">${window.escapeHtml(order.customer?.whatsapp || "")}</span><br/>
          ${order.notes ? `<span class="muted">Catatan: ${window.escapeHtml(order.notes)}</span>` : `<span class="muted">Catatan: -</span>`}
        </td>
        <td><strong>${window.escapeHtml(order.schedule?.label || "")}</strong></td>
        <td>
          ${(order.items || [])
            .map((item) => {
              const name = window.escapeHtml(item.name || item.productId);
              const qty = Number(item.qty) || 0;
              const price = Number(item.price) || 0;
              const subtotal = qty * price;
              const priceText = price ? ` @ ${new Intl.NumberFormat("id-ID").format(price)}` : "";
              const subtotalText = price ? ` = <strong>${new Intl.NumberFormat("id-ID").format(subtotal)}</strong>` : "";
              return `${name} × <strong>${qty}</strong><span class="muted">${priceText}${subtotalText}</span>`;
            })
            .join("<br/>") || "<span class='muted'>-</span>"}
          ${total ? `<div class="badge" style="margin-top:6px;">Total: ${new Intl.NumberFormat("id-ID").format(total)}</div>` : ""}
        </td>
        <td><span class="badge">${window.escapeHtml(order.payment?.method || "-")}</span></td>
        <td>${proofLink}</td>
        <td>
          <label class="radio" style="padding:8px 10px; display:inline-flex;">
            <input type="checkbox" data-order-paid ${paid ? "checked" : ""} />
            ${paid ? "Sudah" : "Belum"}
          </label>
        </td>
        <td>
          <select data-order-status style="width:100%;">
            ${statusOptionsHtml(status)}
          </select>
          <div class="hint">Perubahan status langsung tampil di customer.</div>
        </td>
        <td><strong>${isSudahJadi(status) ? "Ya" : "Belum"}</strong></td>
        <td><strong>${isSiapDiantar(status) ? "Ya" : "Belum"}</strong></td>
      </tr>
    `;
  }

  html += `</tbody></table>`;
  ordersArea.innerHTML = html;
}

ordersArea.addEventListener("change", async (e) => {
  if (e.target.matches("input[data-order-paid]")) {
    const row = e.target.closest("tr[data-order-id]");
    const id = row?.getAttribute("data-order-id");
    if (!id) return;
    const paid = !!e.target.checked;
    try {
      await updateOrder(id, { paid });
      ordersMsg.innerHTML = `<div class="notice">Pembayaran order <strong>${window.escapeHtml(id)}</strong>: <strong>${paid ? "Sudah bayar" : "Belum bayar"}</strong>.</div>`;
      setTimeout(() => (ordersMsg.innerHTML = ""), 2500);
    } catch (err) {
      ordersMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal update pembayaran.")}</div>`;
    }
    return;
  }

  if (!e.target.matches("select[data-order-status]")) return;
  const row = e.target.closest("tr[data-order-id]");
  const id = row?.getAttribute("data-order-id");
  const next = e.target.value;
  if (!id) return;

  try {
    await updateOrderStatus(id, next);
    ordersMsg.innerHTML = `<div class="notice">Status order <strong>${window.escapeHtml(id)}</strong> diubah menjadi <strong>${window.escapeHtml(statusLabel(next))}</strong>.</div>`;
    setTimeout(() => (ordersMsg.innerHTML = ""), 2500);
  } catch (err) {
    ordersMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal update status.")}</div>`;
  }
});

exportBtn.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(latestOrders, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `orders_fida_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  ordersMsg.innerHTML = `<div class="notice">Export JSON dibuat.</div>`;
  setTimeout(() => (ordersMsg.innerHTML = ""), 2500);
});

clearOrdersBtn.addEventListener("click", () => {
  if (MODE === "firebase") {
    ordersMsg.innerHTML = `<div class="error">Untuk keamanan, fitur hapus semua order dinonaktifkan di mode realtime.</div>`;
    return;
  }
  if (!confirm("Hapus semua order?")) return;
  window.setOrders?.([]);
});

resetOrderCounterBtn.addEventListener("click", async () => {
  const message =
    "Reset nomor order akan membuat urutan ID kembali dari awal.\n" +
    "Jika order lama masih ada, bisa terjadi ID duplikat.\n\n" +
    "Lanjut reset nomor order?";
  if (!confirm(message)) return;

  try {
    await resetOrderCounter();
    ordersMsg.innerHTML = `<div class="notice">Nomor order berhasil di-reset.</div>`;
    setTimeout(() => (ordersMsg.innerHTML = ""), 3000);
  } catch (err) {
    ordersMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal reset nomor order.")}</div>`;
  }
});

logoutBtn.addEventListener("click", async () => {
  await signOutAdmin();
  showLoginUI();
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginMsg.innerHTML = "";
  const username = loginForm.user.value.trim();
  const password = loginForm.pass.value;

  try {
    await signInAdmin(username, password);
    showAuthedUI();
    productsMsg.innerHTML = `<div class="notice">Login berhasil. Memuat data…</div>`;
    setTimeout(() => (productsMsg.innerHTML = ""), 2500);
  } catch (err) {
    loginMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal login.")}</div>`;
  }
});

await onAdminAuthChange(async (isAuthed) => {
  if (!isAuthed) {
    showLoginUI();
    if (typeof unsubProducts === "function") unsubProducts();
    if (typeof unsubBusiness === "function") unsubBusiness();
    if (typeof unsubOrders === "function") unsubOrders();
    return;
  }

  showAuthedUI();

  unsubBusiness = await subscribeBusinessSettings((settings) => {
    renderBusinessForm(settings);
  });

  unsubProducts = await subscribeProducts((products) => {
    latestProducts = products || [];
    renderProductsAdmin(
      [...latestProducts].sort((a, b) => String(a.category).localeCompare(String(b.category)) || String(a.name).localeCompare(String(b.name)))
    );
    if (currentCategories.length === 0 && latestProducts.length > 0) {
      currentCategories = normalizeCategories(getCategoriesFromProducts(latestProducts));
      renderCategories(currentCategories);
    }
    renderOrders(latestOrders);
  });

  unsubOrders = await subscribeAllOrders((orders) => {
    renderOrders(orders);
  });
});

if (MODE !== "firebase") {
  ordersMsg.innerHTML = `<div class="notice">Mode lokal (demo). Untuk realtime lintas perangkat, isi konfigurasi Firebase di file <strong>firebase-config.js</strong>.</div>`;
}

window.addEventListener("beforeunload", () => {
  if (typeof unsubProducts === "function") unsubProducts();
  if (typeof unsubBusiness === "function") unsubBusiness();
  if (typeof unsubOrders === "function") unsubOrders();
});
