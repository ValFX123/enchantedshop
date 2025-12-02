// server.js - The "Brain" of your shop

const express = require("express");
const path = require("path");
const session = require("express-session");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const DiscordStrategy = require("passport-discord").Strategy;
const stripeLib = require("stripe");
const fetch = require("node-fetch");
const nodemailer = require("nodemailer");

// --- 1. IMPORT DATABASE FUNCTIONS ---
const {
  findUserById,
  findOrCreateUserFromGoogle,
  addOrder,
  getAllOrders,
  getOrdersByUserId,
  getOrderById,
  updateOrder,
  addStock,
  getStockStats,
  claimStockItem,
  getReviews,
  addReview,
} = require("./db");

// ──────────────────────────────────────────────
// CONFIGURATION  (NO REAL SECRETS IN CODE)
// ──────────────────────────────────────────────

const PORT = process.env.PORT || 4242;
const HOST = process.env.HOST || "0.0.0.0";        // listen on all interfaces
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

// Stripe – key must be set via environment variable on VPS
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "";
if (!STRIPE_SECRET_KEY) {
  console.warn("⚠️ STRIPE_SECRET_KEY not set – Stripe payments will NOT work until you set it.");
}
const stripe = stripeLib(STRIPE_SECRET_KEY || "dummy-stripe-key");

// Google OAuth – IDs/secrets only from env
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
  console.warn("⚠️ Google OAuth keys not set – Google login will NOT work until you set them.");
}

// Discord OAuth – also from env
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || "";
const DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || "";
const DISCORD_CALLBACK_URL =
  process.env.DISCORD_CALLBACK_URL || `${BASE_URL}/auth/discord/callback`;

// Discord webhook for logs – env only
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || "";

// 🔐 Shared secret used by the Discord bot when calling /api/discord/order
// Make sure this matches SHOP_API_KEY in your bot's invoice.py
const SHOP_API_KEY = process.env.SHOP_API_KEY || "dev-shop-api-key";

// --- STAFF CONFIGURATION ---
const STAFF_EMAILS = (process.env.STAFF_EMAILS || "owner@example.com")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

console.log("🔐 Staff emails configured:", STAFF_EMAILS);
console.log("🔑 SHOP_API_KEY set?", !!SHOP_API_KEY);

// Email settings – ALWAYS from env (no real Gmail/app password in code)
const EMAIL_USER = process.env.EMAIL_USER || "";
const EMAIL_PASS = process.env.EMAIL_PASS || "";
if (!EMAIL_USER || !EMAIL_PASS) {
  console.warn("⚠️ EMAIL_USER or EMAIL_PASS not set – mail sending will NOT work until you set them.");
}
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: { user: EMAIL_USER, pass: EMAIL_PASS },
});

// ──────────────────────────────────────────────
// HELPER FUNCTIONS
// ──────────────────────────────────────────────
function getRequestMeta(req) {
  let ip =
    req.headers["x-forwarded-for"] ||
    req.socket.remoteAddress ||
    "Unknown IP";
  if (typeof ip === "string" && ip.includes(",")) {
    ip = ip.split(",")[0].trim(); // take first IP if we get a list
  }
  const userAgent = req.headers["user-agent"] || "Unknown UA";
  const country =
    req.headers["cf-ipcountry"] ||
    req.headers["x-vercel-ip-country"] ||
    "XX";
  return { ipAddress: ip, userAgent, country };
}

async function sendDeliveryEmail(toEmail, productName, content) {
  if (!toEmail || !EMAIL_USER || !EMAIL_PASS || toEmail.includes("example.com")) return;

  const mailOptions = {
    from: `"EnchantedShop" <${EMAIL_USER}>`,
    to: toEmail,
    subject: `Your Order: ${productName}`,
    html: `
      <div style="background:#0f172a;color:#f1f5f9;padding:24px;font-family:sans-serif;border-radius:10px;">
        <h2 style="color:#8b5cf6;">Order Confirmed!</h2>
        <p>Here is your <strong>${productName}</strong>:</p>
        <div style="background:#1e293b;padding:15px;border-radius:6px;border:1px solid #334155;font-family:monospace;margin:20px 0;">
          ${content.replace(/\n/g, "<br>")}
        </div>
        <p style="font-size:12px;color:#94a3b8;">Thank you for shopping with EnchantedShop.</p>
      </div>`,
  };
  try {
    await transporter.sendMail(mailOptions);
    console.log(`✉️  Email sent to: ${toEmail}`);
  } catch (err) {
    console.error("[EMAIL] Error:", err.message);
  }
}

async function sendDiscordLog(
  title,
  description = "",
  fields = [],
  color = 0x9b59b6
) {
  if (!DISCORD_WEBHOOK_URL) return;
  try {
    await fetch(DISCORD_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title,
            description,
            color,
            fields,
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
  } catch (err) {
    console.error("[DISCORD] Log failed:", err.message);
  }
}

async function testEmail() {
  if (!EMAIL_USER || !EMAIL_PASS) {
    console.warn("⚠️ Skipping testEmail – EMAIL_USER/PASS not configured.");
    return;
  }
  try {
    await transporter.sendMail({
      from: `"EnchantedShop" <${EMAIL_USER}>`,
      to: EMAIL_USER,
      subject: "Test Email - Setup Complete",
      html: `<h2>✅ Email is working!</h2><p>Your EnchantedShop email system is configured correctly.</p>`,
    });
    console.log("✅ Test email sent successfully to:", EMAIL_USER);
  } catch (err) {
    console.error("❌ Email test failed:", err.message);
  }
}

// ──────────────────────────────────────────────
// PRODUCT CATALOG
// ──────────────────────────────────────────────
const PRODUCTS = {
  nitro: { id: "nitro", name: "Discord Nitro", amount: 439 },
  spotify: { id: "spotify", name: "Spotify Premium", amount: 500 },
  serverboost: { id: "serverboost", name: "Server Boosts", amount: 499 },
  netflix: { id: "netflix", name: "Netflix Lifetime", amount: 3000 },
  disney: { id: "disney", name: "Disney+ Lifetime", amount: 2800 },
  hbomax: { id: "hbomax", name: "HBO Max Lifetime", amount: 2800 },
  prime: { id: "prime", name: "Prime Video", amount: 2400 },
  chatgpt: { id: "chatgpt", name: "ChatGPT Plus", amount: 4000 },
  youtube: { id: "youtube", name: "YouTube Premium", amount: 2600 },
  nordvpn: { id: "nordvpn", name: "NordVPN", amount: 2200 },
  crunchyroll: { id: "crunchyroll", name: "Crunchyroll", amount: 2000 },
  ipvanish: { id: "ipvanish", name: "IPVanish", amount: 1800 },
  fivem: { id: "fivem", name: "FiveM Key", amount: 3500 },
};

function resolveProduct(body) {
  const productId = body.productId;
  if (!PRODUCTS[productId]) return PRODUCTS.nitro;
  return PRODUCTS[productId];
}

// ──────────────────────────────────────────────
// EXPRESS APP SETUP
// ──────────────────────────────────────────────
const app = express();
app.set("trust proxy", 1);
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret:
      process.env.SESSION_SECRET ||
      "enchanted-secret-dev-change-this-in-production",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: false, // Set to true in production with HTTPS + proxy
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  })
);

app.use(passport.initialize());
app.use(passport.session());

// --- PASSPORT ---
passport.use(
  new GoogleStrategy(
    {
      clientID: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      callbackURL: "/auth/google/callback",
    },
    (token, refresh, profile, done) => {
      try {
        const user = findOrCreateUserFromGoogle(profile);
        console.log(`✅ User logged in: ${user.email}`);
        return done(null, user);
      } catch (err) {
        console.error("❌ Google auth error:", err);
        return done(err, null);
      }
    }
  )
);

passport.use(
  "discord-link",
  new DiscordStrategy(
    {
      clientID: DISCORD_CLIENT_ID,
      clientSecret: DISCORD_CLIENT_SECRET,
      callbackURL: DISCORD_CALLBACK_URL,
      passReqToCallback: true,
    },
    (req, token, refresh, profile, done) => {
      if (!req.user) return done(null, false);
      try {
        const user = findUserById(req.user.id);
        if (user) {
          user.discordId = profile.id;
          user.discordUsername = profile.username;
        }
        return done(null, user);
      } catch (err) {
        return done(err, null);
      }
    }
  )
);

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser((id, done) => {
  try {
    const user = findUserById(id);
    if (user) {
      user.isStaff =
        user.email && STAFF_EMAILS.includes(user.email.toLowerCase());
    }
    done(null, user);
  } catch (err) {
    done(err, null);
  }
});

// ──────────────────────────────────────────────
// MIDDLEWARE: STAFF ONLY
// ──────────────────────────────────────────────
function requireStaff(req, res, next) {
  console.log("[AUTH CHECK]", {
    authenticated: !!req.user,
    email: req.user?.email,
    emailLower: req.user?.email?.toLowerCase(),
    isStaff: req.user?.isStaff,
    staffEmails: STAFF_EMAILS,
  });

  if (!req.user) {
    return res.status(401).json({ error: "Not logged in" });
  }
  if (!req.user.isStaff) {
    return res.status(403).json({ error: "Access Denied: Staff Only" });
  }
  next();
}

// ==========================================
// 🚀 STAFF DASHBOARD API
// ==========================================

app.get("/api/me", (req, res) => {
  if (!req.user) {
    return res.json({ loggedIn: false });
  }

  const isStaff =
    req.user.email && STAFF_EMAILS.includes(req.user.email.toLowerCase());

  console.log(
    `📋 /api/me called - User: ${req.user.email}, isStaff: ${isStaff}`
  );

  res.json({
    loggedIn: true,
    user: {
      name: req.user.name,
      email: req.user.email,
      isStaff: isStaff,
    },
  });
});

app.get("/api/orders", requireStaff, (req, res) => {
  try {
    const rawOrders = getAllOrders();
    const cleanOrders = rawOrders.map((o) => ({
      id: o.id,
      createdAt: o.createdAt,
      email: o.email,
      productName: o.productName,
      amount: o.amount,
      status: o.status,
      method: o.method,
      deliveryStatus: o.deliveryStatus,
      ipAddress: o.ipAddress,
      userAgent: o.userAgent,
      country: o.country,
      paypalOrderId: o.paypalOrderId,
      stripeSessionId: o.stripeSessionId,
      deliveredContent: o.deliveredContent,
    }));
    console.log(`📦 Fetched ${cleanOrders.length} orders`);
    res.json({ orders: cleanOrders });
  } catch (e) {
    console.error("[API] Orders Error:", e);
    res.status(500).json({ error: "Server Error", details: e.message });
  }
});

// ==========================================
// 🔗 DISCORD BOT API – single order lookup
// ==========================================

app.get("/api/discord/order/:id", (req, res) => {
  const apiKey = req.query.key;
  if (!SHOP_API_KEY || apiKey !== SHOP_API_KEY) {
    console.warn("[API] /api/discord/order unauthorized attempt");
    return res
      .status(403)
      .json({ ok: false, error: "Invalid or missing API key" });
  }

  const rawId = req.params.id;
  console.log("[API] /api/discord/order lookup", {
    rawId,
    fromIP: req.ip,
  });

  try {
    let order = getOrderById(rawId);

    if (!order) {
      const all = getAllOrders();
      order =
        all.find((o) => o.paypalOrderId === rawId) ||
        all.find((o) => o.stripeSessionId === rawId);
    }

    if (!order) {
      return res.status(404).json({ ok: false, error: "Order not found" });
    }

    const cleanOrder = {
      id: order.id,
      createdAt: order.createdAt,
      email: order.email,
      productName: order.productName,
      amount: order.amount,
      currency: order.currency,
      status: order.status,
      method: order.method,
      deliveryStatus: order.deliveryStatus,
      ipAddress: order.ipAddress,
      country: order.country,
      userAgent: order.userAgent,
      paypalOrderId: order.paypalOrderId || null,
      stripeSessionId: order.stripeSessionId || null,
      deliveredContent: order.deliveredContent || null,
    };

    return res.json({ ok: true, order: cleanOrder });
  } catch (err) {
    console.error("[API] /api/discord/order error:", err);
    return res
      .status(500)
      .json({ ok: false, error: "Internal server error" });
  }
});

// ==========================================
// 🛍️ SHOP API
// ==========================================

app.get("/api/admin/stock", requireStaff, (req, res) => {
  try {
    const stock = getStockStats();
    console.log(`📊 Stock stats:`, stock);
    res.json(stock);
  } catch (e) {
    console.error("[API] Stock Error:", e);
    res.status(500).json({ error: "Server Error", details: e.message });
  }
});

app.post("/api/admin/stock", requireStaff, (req, res) => {
  const { productId, content } = req.body;

  if (!productId || !content) {
    return res.status(400).json({ error: "Missing productId or content" });
  }

  try {
    const items = content
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    const count = addStock(productId, items);

    console.log(
      `[STOCK] Admin ${req.user.email} added ${count} items to ${productId}`
    );

    res.json({ success: true, count });
  } catch (e) {
    console.error("[API] Add Stock Error:", e);
    res
      .status(500)
      .json({ error: "Failed to add stock", details: e.message });
  }
});

app.get("/api/public/stock", (req, res) => {
  try {
    res.json(getStockStats());
  } catch (err) {
    console.error("[API] Public Stock Error:", err);
    res.json({});
  }
});

app.get("/api/reviews", (req, res) => {
  try {
    res.json(getReviews());
  } catch (err) {
    console.error("[API] Reviews Error:", err);
    res.status(500).json({ error: "Error" });
  }
});

app.post("/api/reviews", (req, res) => {
  const body = req.body || {};
  if (!body.rating || !body.text) {
    return res.status(400).json({ error: "Rating and text required" });
  }

  try {
    const review = addReview({
      name: body.name || (req.user ? req.user.name : "Anonymous"),
      role: body.role || "Customer",
      rating: Number(body.rating),
      text: body.text,
      verified: !!req.user,
    });

    sendDiscordLog(
      "⭐ New Review",
      `${review.rating} Stars: ${review.text}`,
      [],
      0xfacc15
    );
    res.status(201).json(review);
  } catch (e) {
    console.error("[API] Add Review Error:", e);
    res.status(500).json({ error: "Failed to add review" });
  }
});

// ==========================================
// 💳 PAYMENT
// ==========================================

// PayPal orders
app.post("/api/orders/paypal", (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: "Login required" });
  }

  try {
    const details = req.body;
    console.log(
      "[PAYPAL] Incoming details:",
      JSON.stringify(details, null, 2)
    );

    const product = resolveProduct(details);

    const stockItem = claimStockItem(product.id);
    const deliveredContent = stockItem ? stockItem.content : null;
    const deliveryStatus = stockItem ? "delivered" : "out_of_stock";

    const meta = getRequestMeta(req);

    const paypalOrderId =
      details.id || details.orderID || details.orderId || null;

    const order = addOrder({
      userId: req.user.id,
      email: req.user.email,
      method: "paypal",
      status: "paid",
      amount: product.amount,
      productId: product.id,
      productName: product.name,
      paypalOrderId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      country: meta.country,
      deliveredContent,
      deliveryStatus,
    });

    if (deliveredContent) {
      sendDeliveryEmail(req.user.email, product.name, deliveredContent);
    }

    sendDiscordLog(
      "💰 PayPal Order",
      `User: ${req.user.email}\nItem: ${product.name}\nStatus: ${deliveryStatus}`,
      [],
      0x22c55e
    );

    const amountEuro = (product.amount / 100).toFixed(2);
    let redirectUrl =
      `/success.html?order=${encodeURIComponent(order.id)}` +
      `&product=${encodeURIComponent(product.id)}` +
      `&amount=${encodeURIComponent(amountEuro)}`;

    if (deliveredContent) {
      redirectUrl += `&content=${encodeURIComponent(deliveredContent)}`;
    }

    res.json({ ok: true, order, deliveredContent, redirectUrl });
  } catch (e) {
    console.error("[PAYMENT] PayPal Error:", e);
    res.status(500).json({ error: "Payment processing failed" });
  }
});

// Stripe Checkout
app.post("/create-checkout-session", async (req, res) => {
  try {
    const product = resolveProduct(req.body);
    const user = req.user;
    const meta = getRequestMeta(req);

    const order = addOrder({
      userId: user ? user.id : "guest",
      email: user ? user.email : null,
      method: "stripe",
      status: "created",
      amount: product.amount,
      productId: product.id,
      productName: product.name,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      country: meta.country,
    });

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "eur",
            product_data: { name: product.name },
            unit_amount: product.amount,
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      metadata: {
        orderId: String(order.id),
        productId: product.id,
      },
      success_url:
        `${BASE_URL}/success.html?order=${order.id}` +
        `&product=${encodeURIComponent(product.id)}` +
        `&amount=${encodeURIComponent(
          (product.amount / 100).toFixed(2)
        )}`,
      cancel_url: `${BASE_URL}/product.html?id=${product.id}`,
    });

    try {
      updateOrder(order.id, { stripeSessionId: session.id });
    } catch (err) {
      console.error(
        "[PAYMENT] Failed to store stripeSessionId:",
        err.message
      );
    }

    res.json({ url: session.url });
  } catch (error) {
    console.error("[PAYMENT] Stripe Checkout Error:", error);
    res.status(500).json({ error: "Checkout failed" });
  }
});

// Stripe webhook
app.post("/webhook", async (req, res) => {
  try {
    const event = req.body;

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const orderId = session.metadata.orderId;
      const productId = session.metadata.productId;
      const customerEmail = session.customer_details?.email;

      console.log(`[STRIPE] ✅ Payment success for Order ${orderId}`);

      const stockItem = claimStockItem(productId);
      const content = stockItem ? stockItem.content : null;
      const status = stockItem ? "delivered" : "out_of_stock";

      const updateData = {
        status: "paid",
        deliveryStatus: status,
        deliveredContent: content,
        stripeSessionId: session.id,
      };

      if (customerEmail) {
        updateData.email = customerEmail;
      }

      updateOrder(orderId, updateData);

      console.log(`[STRIPE] Order ${orderId} updated: ${status}`);

      if (content && customerEmail) {
        await sendDeliveryEmail(
          customerEmail,
          PRODUCTS[productId]?.name || productId,
          content
        );
      }

      sendDiscordLog(
        "💳 Stripe Order Paid",
        `Order: ${orderId}\nEmail: ${customerEmail || "N/A"}\nProduct: ${productId}\nStatus: ${status}`,
        [],
        0x6366f1
      );
    }

    res.json({ received: true });
  } catch (e) {
    console.error("[WEBHOOK] Error:", e);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

// ==========================================
// 📄 PAGE ROUTES
// ==========================================

app.get(
  "/auth/google",
  (req, res, next) => {
    req.session.returnTo = req.query.returnTo || "/";
    next();
  },
  passport.authenticate("google", { scope: ["profile", "email"] })
);

app.get(
  "/auth/google/callback",
  passport.authenticate("google", { failureRedirect: "/" }),
  (req, res) => {
    const returnTo = req.session.returnTo || "/";
    delete req.session.returnTo;
    console.log(`✅ Login successful, redirecting to: ${returnTo}`);
    res.redirect(returnTo);
  }
);

app.get(
  "/auth/discord",
  (req, res, next) => {
    req.session.returnTo = req.query.returnTo || "/";
    next();
  },
  passport.authenticate("discord-link")
);

app.get(
  "/auth/discord/callback",
  passport.authenticate("discord-link", { failureRedirect: "/" }),
  (req, res) => {
    const returnTo = req.session.returnTo || "/";
    delete req.session.returnTo;
    res.redirect(returnTo);
  }
);

app.get("/logout", (req, res) => {
  const userEmail = req.user?.email;
  req.logout(() => {
    req.session.destroy(() => {
      console.log(`👋 User logged out: ${userEmail}`);
      res.redirect("/");
    });
  });
});

// Staff dashboard route
app.get("/staff", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "staff.html"));
});

// Public pages
app.get("/", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "index.html"))
);
app.get("/reviews", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "reviews.html"))
);
app.get("/contact", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "contact.html"))
);
app.get("/terms", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "terms.html"))
);

// ==========================================
// 🚀 START SERVER
// ==========================================

app.listen(PORT, HOST, () => {
  console.log(`
╔════════════════════════════════════════╗
║   🎪 EnchantedShop Server Running     ║
╠════════════════════════════════════════╣
║  🌐 URL: ${BASE_URL.padEnd(29)}║
║  📊 Staff: ${(BASE_URL + "/staff").padEnd(26)}║
║  👥 Staff Emails: ${STAFF_EMAILS.join(", ").padEnd(17)}║
║  🖥  Listening on: ${HOST}:${String(PORT).padEnd(14)}║
╚════════════════════════════════════════╝
  `);

  testEmail(); // Test email on startup (if configured)
});
