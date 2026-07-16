/* Laman customer: katalog teks + keranjang + pre-order + cek status */

import {
  MODE,
  firebaseConfigReport,
  ensureSeedRemote,
  subscribeProducts,
  subscribeBusinessSettings,
  createOrder,
  subscribeOrderById,
  subscribeOrdersByWhatsApp,
  statusLabel,
  isSudahJadi,
  isSiapDiantar,
  readFileAsDataURL,
} from "./firebase.js";

window.ensureSeed?.();
await ensureSeedRemote();

const productArea = document.getElementById("productArea");
const cartArea = document.getElementById("cartArea");
const orderForm = document.getElementById("orderForm");
const buktiWrap = document.getElementById("buktiWrap");
const waktuInfo = document.getElementById("waktuInfo");
const formMsg = document.getElementById("formMsg");
const clearCartBtn = document.getElementById("clearCartBtn");
const modeLabel = document.getElementById("modeLabel");
const statusArea = document.getElementById("statusArea");
const cekId = document.getElementById("cekId");
const cekWa = document.getElementById("cekWa");
const cekBtn = document.getElementById("cekBtn");
const cekResetBtn = document.getElementById("cekResetBtn");
const transferInfo = document.getElementById("transferInfo");
const brandName = document.getElementById("brandName");
const heroStoreName = document.getElementById("heroStoreName");
const footerStoreName = document.getElementById("footerStoreName");
const footerAddress = document.getElementById("footerAddress");
const footerCopyright = document.getElementById("footerCopyright");
const productSearch = document.getElementById("productSearch");
const sortSelect = document.getElementById("sortSelect");
const categoryFilters = document.getElementById("categoryFilters");
const catalogStats = document.getElementById("catalogStats");
const catalogCountPill = document.getElementById("catalogCountPill");

document.getElementById("waFooter").textContent = window.FIDA_CONTACT?.whatsapp || "-";
modeLabel.textContent = MODE === "firebase" ? "Realtime (Firebase)" : "Lokal (demo)";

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
      <strong>Mode lokal:</strong> perubahan stok dan order hanya tersimpan di perangkat ini.
      Untuk sinkron ke semua pengguna, isi <strong>firebase-config.js</strong> dan aktifkan Firebase.${missingText}
    </div>
  `;
  const header = document.querySelector("header.topbar");
  if (header) header.insertAdjacentElement("afterend", wrap);
}

let cart = {};
let latestProducts = [];
let latestStatusOrders = [];
let latestBusinessSettings = { ...(window.FIDA_DEFAULTS?.businessSettings || {}) };
let unsubProducts = null;
let unsubStatus = null;
let unsubBusiness = null;
let activeCategory = "all";
let searchKeyword = "";
let activeSort = "recommended";

const rupiah = (n) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n) || 0);

function groupByCategory(products) {
  const map = new Map();
  for (const p of products) {
    const category = p.category || "Lainnya";
    if (!map.has(category)) map.set(category, []);
    map.get(category).push(p);
  }
  return map;
}

function getCatalogStats(products) {
  return {
    totalProducts: products.length,
    categories: new Set(products.map((p) => p.category).filter(Boolean)).size,
    readyStock: products.reduce((sum, p) => sum + (Number(p.stock) || 0), 0),
  };
}

function renderCatalogStats(products) {
  const stats = getCatalogStats(products);
  catalogCountPill.textContent = `${stats.totalProducts} produk`;
  catalogStats.innerHTML = `
    <div class="catalog-stat">
      <strong>${stats.totalProducts}</strong>
      <span>Produk aktif</span>
    </div>
    <div class="catalog-stat">
      <strong>${stats.categories}</strong>
      <span>Kategori</span>
    </div>
    <div class="catalog-stat">
      <strong>${stats.readyStock}</strong>
      <span>Total stok siap PO</span>
    </div>
  `;
}

function renderCategoryFilters(products) {
  const grouped = groupByCategory(products);
  const items = [
    { key: "all", label: "Semua", count: products.length },
    ...[...grouped.entries()].map(([category, list]) => ({
      key: category,
      label: category,
      count: list.length,
    })),
  ];
  categoryFilters.innerHTML = items
    .map((item) => `
      <button class="category-chip ${activeCategory === item.key ? "active" : ""}" type="button" data-category="${window.escapeHtml(item.key)}">
        ${window.escapeHtml(item.label)} <span>${item.count}</span>
      </button>
    `)
    .join("");
}

function getVisibleProducts(products) {
  let filtered = [...products];
  if (activeCategory !== "all") filtered = filtered.filter((p) => p.category === activeCategory);

  const keyword = searchKeyword.trim().toLowerCase();
  if (keyword) {
    filtered = filtered.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(keyword));
  }

  switch (activeSort) {
    case "name-asc":
      filtered.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      break;
    case "price-asc":
      filtered.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
      break;
    case "price-desc":
      filtered.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
      break;
    case "stock-desc":
      filtered.sort((a, b) => (Number(b.stock) || 0) - (Number(a.stock) || 0));
      break;
    default:
      filtered.sort((a, b) =>
        (Number(b.stock) || 0) - (Number(a.stock) || 0) ||
        (Number(a.price) || 0) - (Number(b.price) || 0) ||
        String(a.name).localeCompare(String(b.name))
      );
  }
  return filtered;
}

function clampCartToStock(products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  let changed = false;
  for (const [id, qty] of Object.entries(cart)) {
    const product = byId.get(id);
    if (!product) {
      delete cart[id];
      changed = true;
      continue;
    }
    const stock = Number(product.stock) || 0;
    if (qty > stock) {
      cart[id] = stock;
      changed = true;
    }
    if (cart[id] <= 0) {
      delete cart[id];
      changed = true;
    }
  }
  return changed;
}

function renderProducts(products) {
  const visibleProducts = getVisibleProducts(products);
  const grouped = groupByCategory(visibleProducts);

  if (visibleProducts.length === 0) {
    productArea.innerHTML = `<div class="cart-empty">Produk tidak ditemukan. Coba ubah pencarian atau filter kategori.</div>`;
    return;
  }

  let html = "";
  for (const [category, items] of grouped.entries()) {
    html += `<div class="section-title">${window.escapeHtml(category)} <span class="pill">${items.length} item</span></div>`;
    html += `<div class="products">`;
    for (const p of items) {
      const qty = cart[p.id] || 0;
      const stock = Number(p.stock) || 0;
      const stockReady = stock > 0;
      html += `
        <article class="product text-only-product">
          <div class="product-meta">
            <div class="product-headline">
              <div>
                <p class="product-name">${window.escapeHtml(p.name)}</p>
                <div class="product-copy">${window.escapeHtml(category)} • ${stockReady ? "Siap dipesan" : "Stok habis"}</div>
              </div>
              <span class="badge">${stockReady ? "Ready" : "Tutup"}</span>
            </div>
            <div class="product-sub">
              <div class="${stockReady ? "stock" : "stock zero"}">
                <span class="stock-dot"></span>
                <span>Stok: <strong>${stock}</strong></span>
              </div>
              <span class="product-state">${stockReady ? "Pesan sekarang" : "Menunggu restok"}</span>
            </div>
            <div class="product-price-row">
              <div class="hint" style="margin:0;">Harga</div>
              <strong class="product-price">${rupiah(p.price)}</strong>
            </div>
            <div class="product-actions">
              <button class="btn btn-ghost btn-small" type="button" data-action="dec" data-id="${p.id}" ${qty <= 0 ? "disabled" : ""}>−</button>
              <span class="qty" aria-label="Jumlah di keranjang">${qty}</span>
              <button class="btn btn-primary btn-small" type="button" data-action="inc" data-id="${p.id}" ${stockReady ? "" : "disabled"}>+ Tambah</button>
            </div>
          </div>
        </article>
      `;
    }
    html += `</div>`;
  }
  productArea.innerHTML = html;
}

function renderCart(products) {
  const productById = new Map(products.map((p) => [p.id, p]));
  const entries = Object.entries(cart).filter(([, qty]) => qty > 0);
  if (entries.length === 0) {
    cartArea.innerHTML = `<div class="cart-empty">Keranjang masih kosong. Tambahkan produk dulu ya.</div>`;
    return;
  }

  let total = 0;
  let totalQty = 0;
  let html = "";
  for (const [id, qty] of entries) {
    const product = productById.get(id);
    if (!product) continue;
    const price = Number(product.price) || 0;
    const subtotal = price * (Number(qty) || 0);
    total += subtotal;
    totalQty += Number(qty) || 0;
    html += `
      <div class="cart-item">
        <div>
          <strong>${window.escapeHtml(product.name)}</strong><br/>
          <span class="muted">${window.escapeHtml(product.category || "-")} • Harga: ${rupiah(price)}</span><br/>
          <span class="badge">Subtotal: ${rupiah(subtotal)}</span>
        </div>
        <div class="cart-controls">
          <button class="btn btn-ghost btn-small" type="button" data-cart="dec" data-id="${id}">−</button>
          <span class="qty">${qty}</span>
          <button class="btn btn-ghost btn-small" type="button" data-cart="inc" data-id="${id}">+</button>
          <button class="btn btn-danger btn-small" type="button" data-cart="del" data-id="${id}">Hapus</button>
        </div>
      </div>
    `;
  }

  html += `
    <div style="margin-top:10px; padding-top:10px; border-top:1px dashed rgba(0,0,0,.18);">
      <div class="notice" style="margin:0;">
        <strong>Ringkasan</strong><br/>
        Total item: <strong>${totalQty}</strong><br/>
        Total harga: <strong>${rupiah(total)}</strong>
      </div>
    </div>
  `;
  cartArea.innerHTML = html;
}

function renderBusinessSettings(settings) {
  latestBusinessSettings = {
    ...(window.FIDA_DEFAULTS?.businessSettings || {}),
    ...(settings || {}),
  };
  const storeName = latestBusinessSettings.storeName || "Fida Candy & Cookies";
  brandName.textContent = storeName;
  heroStoreName.textContent = storeName;
  footerStoreName.textContent = storeName;
  document.title = `${storeName} — Pre Order`;
  document.getElementById("waFooter").textContent = latestBusinessSettings.whatsappNumber || window.FIDA_CONTACT?.whatsapp || "-";
  footerAddress.textContent = latestBusinessSettings.address || "Alamat akan tampil di sini.";
  footerCopyright.textContent = latestBusinessSettings.copyrightText || "© 2026 rel_drian";
  updateTransferInfo();
}

function updateTransferInfo() {
  const pay = document.querySelector("input[name='pay']:checked")?.value || "cash";
  const transferNumber = latestBusinessSettings.transferNumber || "";
  const transferName = latestBusinessSettings.transferName || "";
  if (pay !== "transfer") {
    transferInfo.style.display = "none";
    transferInfo.innerHTML = "";
    return;
  }
  transferInfo.style.display = "block";
  if (!transferNumber) {
    transferInfo.innerHTML = `Pembayaran transfer tersedia, tetapi nomor transfer belum diisi admin.`;
    return;
  }
  transferInfo.innerHTML = `
    <strong>Nomor transfer:</strong> ${window.escapeHtml(transferNumber)}<br/>
    ${transferName ? `<span class="muted">Atas nama:</span> <strong>${window.escapeHtml(transferName)}</strong><br/>` : ""}
    <span class="muted">Catatan:</span> Saat konfirmasi via WhatsApp, kirim juga foto bukti pembayaran transfer.
  `;
}

function renderOrderStatus(order) {
  if (!order) return `<div class="error">Order tidak ditemukan. Pastikan ID atau No. WhatsApp benar.</div>`;

  const status = order.status || "baru";
  const createdLabel = order.createdAt?.toDate
    ? window.formatTanggalWaktuID(order.createdAt.toDate())
    : (order.createdAtLabel || "");
  const payMethod = order.payment?.method || "-";
  const proofStatus =
    payMethod === "transfer"
      ? (order.payment?.proofDataUrl ? "Sudah ada" : "Belum ada")
      : "Tidak diperlukan";

  return `
    <div class="notice">
      <strong>Status:</strong> ${window.escapeHtml(statusLabel(status))}<br/>
      <span class="muted">Sudah jadi:</span> <strong>${isSudahJadi(status) ? "Ya" : "Belum"}</strong> •
      <span class="muted">Siap diantar:</span> <strong>${isSiapDiantar(status) ? "Ya" : "Belum"}</strong><br/>
      <span class="muted">Metode bayar:</span> <strong>${window.escapeHtml(payMethod)}</strong> •
      <span class="muted">Sudah bayar:</span> <strong>${order.paid ? "Ya" : "Belum"}</strong><br/>
      <span class="muted">Bukti transfer:</span> <strong>${window.escapeHtml(proofStatus)}</strong><br/>
      <span class="muted">ID:</span> <strong>${window.escapeHtml(order.id || "-")}</strong>${createdLabel ? ` • <span class="muted">Dibuat:</span> ${window.escapeHtml(createdLabel)}` : ""}<br/>
      <button class="btn btn-ghost btn-small" type="button" data-receipt="${window.escapeHtml(order.id || "")}">Bukti Nota</button>
      <a class="btn btn-primary btn-small" href="${buildWhatsAppUrl(order)}" target="_blank" rel="noreferrer">Konfirmasi WhatsApp</a>
    </div>
  `;
}

function renderOrdersList(orders) {
  if (!orders || orders.length === 0) return `<div class="error">Belum ada order untuk nomor ini.</div>`;
  const sorted = [...orders].sort((a, b) => String(b.createdAtClientISO || "").localeCompare(String(a.createdAtClientISO || "")));
  latestStatusOrders = sorted;
  let html = `<div class="notice"><strong>Ditemukan ${sorted.length} order</strong> (realtime)</div>`;
  for (const order of sorted.slice(0, 10)) html += renderOrderStatus(order);
  return html;
}

function attachStatusListener(unsubPromiseOrFn) {
  if (typeof unsubStatus === "function") unsubStatus();
  unsubStatus = null;
  Promise.resolve(unsubPromiseOrFn).then((unsub) => {
    unsubStatus = unsub;
  });
}

productArea.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-action]");
  if (!button) return;
  const id = button.getAttribute("data-id");
  const action = button.getAttribute("data-action");
  const product = latestProducts.find((item) => item.id === id);
  if (!product) return;

  const current = cart[id] || 0;
  const stock = Number(product.stock) || 0;
  if (action === "inc" && current < stock) cart[id] = current + 1;
  if (action === "dec") {
    if (current - 1 <= 0) delete cart[id];
    else cart[id] = current - 1;
  }
  renderProducts(latestProducts);
  renderCart(latestProducts);
});

cartArea.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-cart]");
  if (!button) return;
  const id = button.getAttribute("data-id");
  const action = button.getAttribute("data-cart");
  const current = cart[id] || 0;
  const stock = Number(latestProducts.find((item) => item.id === id)?.stock) || 0;

  if (action === "inc") cart[id] = Math.min(current + 1, stock);
  if (action === "dec") {
    const next = current - 1;
    if (next <= 0) delete cart[id];
    else cart[id] = next;
  }
  if (action === "del") delete cart[id];

  renderProducts(latestProducts);
  renderCart(latestProducts);
});

productSearch.addEventListener("input", (e) => {
  searchKeyword = e.target.value || "";
  renderProducts(latestProducts);
});

sortSelect.addEventListener("change", (e) => {
  activeSort = e.target.value || "recommended";
  renderProducts(latestProducts);
});

categoryFilters.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-category]");
  if (!button) return;
  activeCategory = button.getAttribute("data-category") || "all";
  renderCategoryFilters(latestProducts);
  renderProducts(latestProducts);
});

document.querySelectorAll("input[name='pay']").forEach((el) => {
  el.addEventListener("change", () => {
    const pay = document.querySelector("input[name='pay']:checked")?.value || "cash";
    buktiWrap.style.display = pay === "transfer" ? "block" : "none";
    updateTransferInfo();
  });
});

function updateWaktuInfo() {
  waktuInfo.textContent = `Keterangan waktu: ${window.formatTanggalWaktuID(new Date())}`;
}
updateWaktuInfo();
setInterval(updateWaktuInfo, 10_000);

clearCartBtn.addEventListener("click", () => {
  cart = {};
  formMsg.innerHTML = "";
  renderProducts(latestProducts);
  renderCart(latestProducts);
});

orderForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  formMsg.innerHTML = "";

  const items = Object.entries(cart)
    .filter(([, qty]) => qty > 0)
    .map(([productId, qty]) => ({ productId, qty: Number(qty) || 0 }));

  if (items.length === 0) {
    formMsg.innerHTML = `<div class="error">Keranjang kosong. Silakan pilih produk terlebih dahulu.</div>`;
    return;
  }

  const nama = orderForm.nama.value.trim();
  const wa = orderForm.wa.value.trim();
  const tgl = orderForm.tgl.value;
  const jam = orderForm.jam.value;
  const pay = document.querySelector("input[name='pay']:checked")?.value || "cash";
  const catatan = orderForm.catatan.value.trim();

  if (!nama || !wa || !tgl || !jam) {
    formMsg.innerHTML = `<div class="error">Mohon lengkapi data pemesan dan jadwal pre-order.</div>`;
    return;
  }

  const scheduleDt = new Date(`${tgl}T${jam}:00`);
  if (Number.isNaN(scheduleDt.getTime())) {
    formMsg.innerHTML = `<div class="error">Tanggal atau jam pre-order tidak valid.</div>`;
    return;
  }

  let proofDataUrl = "";
  if (pay === "transfer") {
    const file = orderForm.bukti.files?.[0];
    if (!file) {
      formMsg.innerHTML = `<div class="error">Jika memilih transfer, foto bukti pembayaran wajib diunggah.</div>`;
      return;
    }
    proofDataUrl = await readFileAsDataURL(file, { folder: "proofs" });
  }

  try {
    const productById = new Map(latestProducts.map((p) => [p.id, p]));
    const orderPreview = {
      id: "",
      createdAtLabel: window.formatTanggalWaktuID(new Date()),
      customer: { name: nama, whatsapp: wa },
      schedule: { date: tgl, time: jam, label: `${tgl} ${jam}` },
      payment: { method: pay, proofDataUrl },
      items: items.map((item) => {
        const product = productById.get(item.productId);
        return {
          productId: item.productId,
          name: product?.name || item.productId,
          price: Number(product?.price) || 0,
          qty: Number(item.qty) || 0,
        };
      }),
      notes: catatan,
      paid: false,
    };

    const result = await createOrder({
      customer: { name: nama, whatsapp: wa },
      schedule: { date: tgl, time: jam, label: `${tgl} ${jam}` },
      payment: { method: pay, proofDataUrl },
      items,
      notes: catatan,
    });
    orderPreview.id = result.id;

    cart = {};
    orderForm.reset();
    document.querySelector("input[name='pay'][value='cash']").checked = true;
    buktiWrap.style.display = "none";
    updateTransferInfo();

    formMsg.innerHTML = `
      <div class="notice">
        Pesanan berhasil dikirim.<br/>
        <span class="muted">ID Order:</span> <strong>${window.escapeHtml(result.id)}</strong><br/>
        Silakan simpan ID order untuk cek status.<br/>
        ${pay === "transfer" ? `<span class="muted">Saat chat WhatsApp terbuka, kirim juga foto bukti pembayaran transfer.</span><br/>` : ""}
        <a class="btn btn-primary btn-small" href="${buildWhatsAppUrl(orderPreview)}" target="_blank" rel="noreferrer">Konfirmasi via WhatsApp</a>
      </div>
    `;

    try { window.open(buildWhatsAppUrl(orderPreview), "_blank"); } catch {}

    cekId.value = result.id;
    cekWa.value = wa;
    cekBtn.click();
    renderProducts(latestProducts);
    renderCart(latestProducts);
  } catch (err) {
    formMsg.innerHTML = `<div class="error">${window.escapeHtml(err?.message || "Gagal mengirim order.")}</div>`;
  }
});

cekBtn.addEventListener("click", async () => {
  statusArea.innerHTML = "";
  const id = cekId.value.trim();
  const wa = cekWa.value.trim();
  latestStatusOrders = [];

  if (!id && !wa) {
    statusArea.innerHTML = `<div class="error">Isi ID order atau No. WhatsApp untuk cek status.</div>`;
    return;
  }

  if (id) {
    attachStatusListener(subscribeOrderById(id, (order) => {
      latestStatusOrders = order ? [order] : [];
      statusArea.innerHTML = renderOrderStatus(order);
    }));
    return;
  }

  attachStatusListener(subscribeOrdersByWhatsApp(wa, (orders) => {
    statusArea.innerHTML = renderOrdersList(orders);
  }));
});

cekResetBtn.addEventListener("click", () => {
  cekId.value = "";
  cekWa.value = "";
  statusArea.innerHTML = "";
  if (typeof unsubStatus === "function") unsubStatus();
  unsubStatus = null;
});

unsubProducts = await subscribeProducts((products) => {
  latestProducts = (products || []).sort(
    (a, b) => String(a.category).localeCompare(String(b.category)) || String(a.name).localeCompare(String(b.name))
  );
  if (activeCategory !== "all" && !latestProducts.some((product) => product.category === activeCategory)) {
    activeCategory = "all";
  }
  if (clampCartToStock(latestProducts)) {
    formMsg.innerHTML = `<div class="notice">Info: stok berubah, keranjang disesuaikan otomatis.</div>`;
  }
  renderCatalogStats(latestProducts);
  renderCategoryFilters(latestProducts);
  renderProducts(latestProducts);
  renderCart(latestProducts);
});

unsubBusiness = await subscribeBusinessSettings((settings) => {
  renderBusinessSettings(settings);
});

window.addEventListener("beforeunload", () => {
  if (typeof unsubProducts === "function") unsubProducts();
  if (typeof unsubBusiness === "function") unsubBusiness();
  if (typeof unsubStatus === "function") unsubStatus();
});

function buildReceiptHtml(order) {
  const createdLabel = order.createdAt?.toDate
    ? window.formatTanggalWaktuID(order.createdAt.toDate())
    : (order.createdAtLabel || order.createdAtClientISO || "");
  const status = statusLabel(order.status || "baru");
  const payMethod = order.payment?.method || "-";
  const storeName = latestBusinessSettings.storeName || "Fida Candy & Cookies";
  const address = latestBusinessSettings.address || "-";
  const transferText = latestBusinessSettings.transferNumber
    ? `${latestBusinessSettings.transferNumber}${latestBusinessSettings.transferName ? ` a/n ${latestBusinessSettings.transferName}` : ""}`
    : "-";
  const proofStatus = payMethod === "transfer" ? (order.payment?.proofDataUrl ? "Sudah diunggah" : "Belum diunggah") : "Tidak perlu";

  const items = (order.items || [])
    .map((item) => {
      const subtotal = (Number(item.qty) || 0) * (Number(item.price) || 0);
      return `<tr>
        <td>${window.escapeHtml(item.name || item.productId)}</td>
        <td style="text-align:right;">${Number(item.qty) || 0}</td>
        <td style="text-align:right;">${rupiah(item.price)}</td>
        <td style="text-align:right;">${rupiah(subtotal)}</td>
      </tr>`;
    })
    .join("") || `<tr><td colspan="4">-</td></tr>`;

  const total = (order.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0), 0);
  const notes = order.notes ? window.escapeHtml(order.notes) : "-";
  const schedule = window.escapeHtml(order.schedule?.label || `${order.schedule?.date || ""} ${order.schedule?.time || ""}`.trim());

  return `
  <!doctype html>
  <html lang="id">
    <head>
      <meta charset="utf-8"/>
      <meta name="viewport" content="width=device-width, initial-scale=1"/>
      <title>Nota ${window.escapeHtml(order.id || "")}</title>
      <style>
        body{ font-family: ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial; padding:16px; color:#111; }
        .wrap{ max-width:560px; margin:0 auto; border:1px solid #e5e5e5; border-radius:14px; padding:14px; }
        h1{ font-size:16px; margin:0 0 6px; color:#cd2363; }
        .muted{ color:#666; font-size:12px; }
        table{ width:100%; border-collapse:collapse; margin-top:10px; }
        th,td{ padding:8px 0; border-bottom:1px dashed #ddd; font-size:13px; }
        th{ text-align:left; font-size:12px; color:#333; }
        .row{ display:flex; justify-content:space-between; gap:12px; font-size:13px; margin-top:6px; }
        @media print{ .no-print{ display:none; } body{ padding:0; } .wrap{ border:0; } }
      </style>
    </head>
    <body>
      <div class="wrap">
        <h1>${window.escapeHtml(storeName)} — Nota Pesanan</h1>
        <div class="muted">ID: <strong>${window.escapeHtml(order.id || "")}</strong> • Dibuat: ${window.escapeHtml(createdLabel)}</div>
        <div class="row"><span>Status</span><strong>${window.escapeHtml(status)}</strong></div>
        <div class="row"><span>Sudah bayar</span><strong>${order.paid ? "Ya" : "Belum"}</strong></div>
        <div class="row"><span>Metode bayar</span><strong>${window.escapeHtml(payMethod)}</strong></div>
        ${payMethod === "transfer" ? `<div class="row"><span>No. transfer</span><strong>${window.escapeHtml(transferText)}</strong></div>` : ``}
        <div class="row"><span>Bukti transfer</span><strong>${window.escapeHtml(proofStatus)}</strong></div>
        <div class="row"><span>Jadwal PO</span><strong>${schedule || "-"}</strong></div>
        <div class="row"><span>Nama</span><strong>${window.escapeHtml(order.customer?.name || "-")}</strong></div>
        <div class="row"><span>WhatsApp</span><strong>${window.escapeHtml(order.customer?.whatsapp || "-")}</strong></div>
        <table>
          <thead><tr><th>Item</th><th style="text-align:right;">Qty</th><th style="text-align:right;">Harga</th><th style="text-align:right;">Subtotal</th></tr></thead>
          <tbody>${items}</tbody>
        </table>
        <div class="row"><span>Total</span><strong>${rupiah(total)}</strong></div>
        <div class="row"><span>Catatan</span><strong style="text-align:right;">${notes}</strong></div>
        <div class="row"><span>Alamat</span><strong style="text-align:right;">${window.escapeHtml(address)}</strong></div>
        <div class="muted" style="margin-top:10px;">Silakan simpan atau cetak nota ini sebagai bukti pemesanan.</div>
        <div class="no-print" style="margin-top:12px;">
          <button onclick="window.print()" style="padding:10px 12px;border-radius:10px;border:0;background:#cd2363;color:#fff;font-weight:700;cursor:pointer;">Cetak / Save PDF</button>
        </div>
      </div>
    </body>
  </html>
  `;
}

function buildWhatsAppMessage(order) {
  const storeName = latestBusinessSettings.storeName || "Fida Candy & Cookies";
  const createdLabel = order.createdAt?.toDate
    ? window.formatTanggalWaktuID(order.createdAt.toDate())
    : (order.createdAtLabel || order.createdAtClientISO || "");
  const items = (order.items || [])
    .map((item) => `- ${item.name || item.productId} x${Number(item.qty) || 0} = ${rupiah((Number(item.qty) || 0) * (Number(item.price) || 0))}`)
    .join("\n");
  const total = (order.items || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.price) || 0), 0);
  const transferPart = order.payment?.method === "transfer"
    ? [
        latestBusinessSettings.transferNumber
          ? `Nomor transfer: ${latestBusinessSettings.transferNumber}${latestBusinessSettings.transferName ? `\nAtas nama: ${latestBusinessSettings.transferName}` : ""}`
          : "",
        "Saya akan kirim foto bukti pembayaran transfer pada chat ini.",
      ].filter(Boolean).join("\n")
    : "";

  return [
    `Halo ${storeName}, saya ingin konfirmasi pesanan.`,
    ``,
    `ID Order: ${order.id || "-"}`,
    `Nama: ${order.customer?.name || "-"}`,
    `WhatsApp: ${order.customer?.whatsapp || "-"}`,
    `Waktu order: ${createdLabel || "-"}`,
    `Jadwal PO: ${order.schedule?.label || "-"}`,
    `Metode bayar: ${order.payment?.method || "-"}`,
    `Status bayar: ${order.paid ? "Sudah bayar" : "Belum bayar"}`,
    transferPart,
    ``,
    `Detail pesanan:`,
    items || "-",
    ``,
    `Total: ${rupiah(total)}`,
    `Catatan: ${order.notes || "-"}`,
  ].filter((line, index, arr) => !(line === "" && arr[index - 1] === "")).join("\n");
}

function buildWhatsAppUrl(order) {
  const number = String(latestBusinessSettings.whatsappNumber || window.FIDA_CONTACT?.whatsapp || "").replace(/\D/g, "");
  if (!number) return "#";
  return `https://wa.me/${number}?text=${encodeURIComponent(buildWhatsAppMessage(order))}`;
}

function openReceipt(order) {
  const popup = window.open("", "_blank");
  if (!popup) {
    alert("Popup diblokir. Izinkan popup untuk mencetak nota.");
    return;
  }
  popup.document.open();
  popup.document.write(buildReceiptHtml(order));
  popup.document.close();
}

statusArea.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-receipt]");
  if (!button) return;
  const id = button.getAttribute("data-receipt");
  const order = (latestStatusOrders || []).find((item) => item.id === id);
  if (!order) return;
  openReceipt(order);
});
