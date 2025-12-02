// === Snow effect ===
(function makeSnow() {
  const layer = document.getElementById("snowLayer");
  if (!layer) return;
  const flakes = 20; 
  for (let i = 0; i < flakes; i++) {
    const s = document.createElement("span");
    const size = Math.random() * 3 + 2;
    const left = Math.random() * 100;
    const delay = Math.random() * 10;
    const duration = Math.random() * 10 + 10;
    s.style.width = size + "px";
    s.style.height = size + "px";
    s.style.left = left + "vw";
    s.style.animationDuration = duration + "s";
    s.style.animationDelay = delay + "s";
    layer.appendChild(s);
  }
})();

// === Product images & interactions ===
const PRODUCT_IMAGES = {
  nitro: "/assets/products/nitro.png",
  spotify: "/assets/products/spotify.png",
  serverboost: "/assets/products/serverboost.png",
  netflix: "/assets/products/netflix.png",
  disney: "/assets/products/disney.png",
  hbomax: "/assets/products/hbomax.png",
  prime: "/assets/products/prime.png",
  chatgpt: "/assets/products/chatgpt.png",
  youtube: "/assets/products/youtube.png",
  nordvpn: "/assets/products/nordvpn.png",
  crunchyroll: "/assets/products/crunchyroll.png",
  ipvanish: "/assets/products/ipvanish.png",
  fivem: "/assets/products/fivem.png",
};

// Global stock cache
let stockLevels = {};

function initProducts() {
  const cards = document.querySelectorAll(".product-card");
  if (!cards.length) return;

  cards.forEach((card) => {
    const id = card.dataset.id;
    const art = card.querySelector(".product-art");
    const src = PRODUCT_IMAGES[id];
    
    // Set Image
    if (art && src) {
      art.style.backgroundImage = `url("${src}")`;
    }

    // Click Listener
    card.addEventListener("click", (e) => {
      // 1. Check if card is disabled (Sold Out)
      if (card.classList.contains("disabled-card")) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const nameEl = card.querySelector(".product-name");
      const pillEl = card.querySelector(".product-pill");
      const name = nameEl ? nameEl.textContent : "";
      const short = pillEl ? pillEl.textContent : "";

      try {
        sessionStorage.setItem(
          "enchanted_selected_product",
          JSON.stringify({ id, name, short })
        );
      } catch (e) {}

      window.location.href = "/product.html?id=" + encodeURIComponent(id);
    });
  });
}

// === NEW: Stock Logic ===
async function checkStockLevels() {
  try {
    // 1. Fetch public counts from server
    const res = await fetch("/api/public/stock", { cache: "no-store" });
    if (!res.ok) return;
    
    stockLevels = await res.json();
    
    const cards = document.querySelectorAll(".product-card");
    
    cards.forEach(card => {
      const id = card.dataset.id;
      const count = stockLevels[id] || 0;
      
      // Remove old badges if any
      const existingBadge = card.querySelector(".stock-badge");
      if(existingBadge) existingBadge.remove();

      // Logic:
      // Count 0 -> "Sold Out", Gray out, Disable click
      // Count < 5 -> "Low Stock", Warning color
      // Count > 0 -> Normal
      
      if (count === 0) {
        card.classList.add("disabled-card"); // CSS handles the gray look
        
        // Add "Sold Out" overlay
        const badge = document.createElement("div");
        badge.className = "stock-badge out-of-stock";
        badge.textContent = "SOLD OUT";
        card.appendChild(badge);
        
        // Update price text to say "No Stock"
        const priceEl = card.querySelector(".product-price-btn");
        if(priceEl) {
             priceEl.textContent = "No Stock";
             priceEl.style.opacity = "0.5";
        }

      } else if (count < 5) {
        // Low Stock Warning
        const badge = document.createElement("div");
        badge.className = "stock-badge low-stock";
        badge.textContent = `⚡ Only ${count} left!`;
        card.appendChild(badge);
      }
    });

  } catch (e) {
    console.warn("Could not fetch stock levels", e);
  }
}

// === Filter & search ===
let cards = [];
let searchInput;
let sortSelect;
let productStrip;

function applyFilters() {
  const activeChip = document.querySelector(".chip.active");
  const filter = activeChip ? activeChip.dataset.filter : "all";
  const query = ((searchInput && searchInput.value) || "").toLowerCase().trim();

  cards.forEach((card) => {
    const category = card.dataset.category;
    const name = card.querySelector(".product-name").textContent.toLowerCase();

    const matchesCategory = filter === "all" || category === filter;
    const matchesSearch = !query || name.includes(query);

    card.style.display = matchesCategory && matchesSearch ? "" : "none";
  });
}

function initFilters() {
  cards = Array.from(document.querySelectorAll(".product-card"));
  if (!cards.length) return;

  searchInput = document.getElementById("searchInput");
  sortSelect = document.getElementById("sortSelect");
  productStrip = document.getElementById("productStrip");

  const chips = document.querySelectorAll(".chip");
  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      chips.forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      applyFilters();
    });
  });

  if (searchInput) searchInput.addEventListener("input", applyFilters);

  if (sortSelect && productStrip) {
    sortSelect.addEventListener("change", () => {
      const value = sortSelect.value;
      const visibleCards = cards.filter((card) => card.style.display !== "none");

      if (value === "featured") {
        visibleCards.sort((a, b) => cards.indexOf(a) - cards.indexOf(b));
      } else if (value === "low-high") {
        visibleCards.sort((a, b) => parseFloat(a.dataset.price) - parseFloat(b.dataset.price));
      } else if (value === "high-low") {
        visibleCards.sort((a, b) => parseFloat(b.dataset.price) - parseFloat(a.dataset.price));
      }

      visibleCards.forEach((card) => productStrip.appendChild(card));
    });
  }
  applyFilters();
}

// Small helper: slug for badge classes
function badgeSlug(text) {
  return (text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function formatEuroFromCents(cents) {
  if (typeof cents !== "number" || isNaN(cents)) return "€0.00";
  return "€" + (cents / 100).toFixed(2);
}

function formatDateLabel(iso) {
  if (!iso) return "No purchases yet";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "No purchases yet";
  return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

// === Account bar ===
async function refreshAccountBar() {
  const status = document.getElementById("accountStatus");
  const actions = document.querySelector(".account-actions");
  const avatar = document.getElementById("accountAvatar");
  const returnTo = window.location.pathname + window.location.search;

  if (!status || !actions || !avatar) return;

  const discordConnectHref = `/auth/discord?returnTo=${encodeURIComponent(returnTo)}`;
  const googleLoginHref = `/auth/google?returnTo=${encodeURIComponent(returnTo)}`;

  function setAvatarFromUser(u) {
    const url = (u && u.avatarUrl) || null;
    if (url) {
      avatar.style.backgroundImage = `url('${url}')`;
      avatar.textContent = "";
    } else {
      avatar.style.backgroundImage = "";
      avatar.textContent = (u && u.name && u.name.charAt(0)) || "E";
    }
  }

  try {
    const res = await fetch("/api/me");
    if (!res.ok) throw new Error("API not available");
    const data = await res.json();

    if (!data.loggedIn) {
      status.innerHTML = `
        <div class="account-status-lines">
          <span class="name">Guest</span>
          <span class="subline" style="color: var(--text-muted, #9ca3af); font-size: 11px;">
            Login to save orders &amp; link Discord.
          </span>
        </div>
      `;
      actions.innerHTML = `
        <a href="https://discord.gg/tWhJqFpTVQ" class="login-with-provider" target="_blank">
          <span class="provider-icon"><img src="/assets/icons/discord.png" alt="Discord"/></span>
          <span>Join Discord</span>
        </a>
        <a href="${googleLoginHref}" class="login-with-provider">
          <span class="provider-icon"><img src="/assets/icons/google.png" alt="Google"/></span>
          <span>Login with Google</span>
        </a>
      `;
      avatar.style.backgroundImage = "";
      avatar.textContent = "G";
      return;
    }

    const u = data.user || {};
    const purchaseCount = typeof u.purchaseCount === "number" ? u.purchaseCount : 0;
    const totalSpent = formatEuroFromCents(typeof u.totalSpent === "number" ? u.totalSpent : 0);
    const lastPurchaseLabel = formatDateLabel(u.lastPurchaseAt);
    const badges = Array.isArray(u.badges) ? u.badges : [];
    const discord = u.discord || null;
    const isDiscordLinked = !!(discord && discord.id);

    const badgesHtml = badges.length > 0 ? `
    <div class="account-badges">
      ${badges.map((b) => `<span class="account-badge account-badge--${badgeSlug(b)}">${b}</span>`).join("")}
    </div>` : "";

    const discordLine = isDiscordLinked
      ? `<span class="subline" style="color: #9ca3af; font-size: 11px;">Discord: ${discord.tag}</span>`
      : `<span class="subline" style="color: #9ca3af; font-size: 11px;">Discord not linked yet</span>`;

    status.innerHTML = `
      <div class="account-status-lines">
        <span class="name">${u.name || "Account"}</span>
        <span class="subline" style="color: #9ca3af; font-size: 11px;">Orders: ${purchaseCount} • Spent: ${totalSpent}</span>
        ${discordLine}
        ${badgesHtml}
      </div>
    `;

    const discordButtonHtml = isDiscordLinked
      ? `<a href="/unlink/discord?returnTo=${encodeURIComponent(returnTo)}" class="login-with-provider">
           <span class="provider-icon"><img src="/assets/icons/discord.png"/></span><span>Disconnect Discord</span></a>`
      : `<a href="${discordConnectHref}" class="login-with-provider">
           <span class="provider-icon"><img src="/assets/icons/discord.png"/></span><span>Connect Discord</span></a>`;

    actions.innerHTML = `
      ${discordButtonHtml}
      ${u.isStaff ? '<a href="/staff" class="login-with-provider"><span>Staff Dashboard</span></a>' : ""}
      <a href="/logout" class="login-with-provider">
        <span class="provider-icon"><img src="/assets/icons/google.png"/></span><span>Logout</span>
      </a>
    `;

    setAvatarFromUser(u);
  } catch (e) {
    status.textContent = "Cannot load account info";
  }
}

function setActiveNavLink() {
  const path = window.location.pathname || "/";
  let current = "shop";
  if (path.startsWith("/reviews")) current = "reviews";
  else if (path.startsWith("/contact")) current = "support";
  else if (path.startsWith("/terms")) current = "terms";
  else if (path.startsWith("/product")) current = "shop";

  document.querySelectorAll("header nav a").forEach((link) => {
    link.classList.remove("active");
    const href = link.getAttribute("href") || "";
    const isShop = current === "shop" && (href === "/" || href === "/index.html");
    const isReviews = current === "reviews" && href.startsWith("/reviews");
    const isSupport = current === "support" && href.startsWith("/contact");
    const isTerms = current === "terms" && href.startsWith("/terms");
    if (isShop || isReviews || isSupport || isTerms) link.classList.add("active");
  });
}

function bootstrapShop() {
  console.log("[shop.js] bootstrap");
  initProducts();
  initFilters();
  setActiveNavLink();
  refreshAccountBar();
  // Call stock check last
  checkStockLevels();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrapShop);
} else {
  bootstrapShop();
}
