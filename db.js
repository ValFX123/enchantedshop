// db.js - The central JSON database for Users, Orders, Stock, and Reviews
const fs = require("fs");
const path = require("path");

// The single file where all data is stored
const DB_FILE = path.join(__dirname, "db.json");

// Default structure if file is empty
const EMPTY_DB = { 
  users: [], 
  orders: [], 
  stock: [], 
  reviews: [] 
};

// --- CORE FUNCTIONS ---

function loadDb() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      saveDb(EMPTY_DB);
      return { ...EMPTY_DB };
    }
    const raw = fs.readFileSync(DB_FILE, "utf8");
    if (!raw) return { ...EMPTY_DB };
    
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      stock: Array.isArray(parsed.stock) ? parsed.stock : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
    };
  } catch (e) {
    console.error("Database load error (Using empty DB):", e.message);
    return { ...EMPTY_DB };
  }
}

function saveDb(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error("Database save error:", e);
  }
}

function generateId(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// ---------------------------------------------------------------------
// 1. USERS
// ---------------------------------------------------------------------

function findUserById(id) {
  const db = loadDb();
  return db.users.find((u) => u.id === id) || null;
}

function findOrCreateUserFromGoogle(profile) {
  const db = loadDb();
  let user = db.users.find((u) => u.googleId === profile.id);
  const email = profile.emails && profile.emails[0] ? profile.emails[0].value : null;

  if (!user) {
    user = {
      id: generateId("usr"),
      googleId: profile.id,
      name: profile.displayName || "Customer",
      email: email,
      createdAt: new Date().toISOString(),
      discordId: null,
      discordUsername: null,
      discordDiscriminator: null,
      discordAvatar: null,
    };
    db.users.push(user);
  } else {
    if (profile.displayName) user.name = profile.displayName;
    if (email) user.email = email;
  }

  saveDb(db);
  return user;
}

function upsertUser(userData) {
  const db = loadDb();
  const idx = db.users.findIndex((u) => u.id === userData.id);
  if (idx === -1) {
    db.users.push(userData);
  } else {
    db.users[idx] = { ...db.users[idx], ...userData };
  }
  saveDb(db);
  return userData;
}

// ---------------------------------------------------------------------
// 2. STOCK / INVENTORY
// ---------------------------------------------------------------------

function addStock(productId, itemsArray) {
  const db = loadDb();
  let count = 0;
  
  if (!Array.isArray(itemsArray)) return 0;

  itemsArray.forEach(content => {
    if (content && content.trim().length > 0) {
      db.stock.push({
        id: generateId("stk"),
        productId: productId,
        content: content.trim(),
        claimed: false, 
        addedAt: new Date().toISOString()
      });
      count++;
    }
  });
  
  saveDb(db);
  return count;
}

function getStockStats() {
  const db = loadDb();
  const stats = {};
  db.stock.forEach(item => {
    if (!item.claimed) {
      stats[item.productId] = (stats[item.productId] || 0) + 1;
    }
  });
  return stats;
}

function claimStockItem(productId) {
  const db = loadDb();
  const item = db.stock.find(s => s.productId === productId && !s.claimed);
  
  if (item) {
    item.claimed = true;
    item.claimedAt = new Date().toISOString();
    saveDb(db);
    return item;
  }
  return null; 
}

// ---------------------------------------------------------------------
// 3. ORDERS
// ---------------------------------------------------------------------

function addOrder(orderData) {
  const db = loadDb();

  const newOrder = {
    // for PayPal we use the PayPal order id as primary id if present
    id: orderData.paypalOrderId || generateId("ord"),
    createdAt: new Date().toISOString(),

    status: orderData.status || "created",
    amount: orderData.amount || 0,
    currency: (orderData.currency || "EUR").toUpperCase(),
    method: orderData.method || "unknown",

    productId: orderData.productId,
    productName: orderData.productName,

    deliveredContent: orderData.deliveredContent || null,
    deliveryStatus: orderData.deliveryStatus || "pending",

    userId: orderData.userId || null,
    email: orderData.email || null,

    // tracking / technical fields
    ipAddress: orderData.ipAddress || null,
    country: orderData.country || null,
    userAgent: orderData.userAgent || null,

    // payment provider identifiers
    paypalOrderId: orderData.paypalOrderId || null,
    stripeSessionId: orderData.stripeSessionId || null,

    // optional extra metadata
    discordUsername: orderData.discordUsername || null
  };

  db.orders.push(newOrder);
  saveDb(db);
  return newOrder;
}

function getAllOrders() {
  const db = loadDb();
  return [...db.orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function getOrderById(orderId) {
  const db = loadDb();
  return db.orders.find(o => o.id === orderId);
}

function getOrdersByUserId(userId) {
  if (!userId) return [];
  const db = loadDb();
  return db.orders.filter(o => o.userId === userId);
}

// --- NEW FUNCTION TO FIX YOUR ISSUE ---
function updateOrder(orderId, updates) {
  const db = loadDb();
  const order = db.orders.find(o => o.id === orderId);
  if (order) {
    Object.assign(order, updates);
    saveDb(db); // Actually saves to file!
    return order;
  }
  return null;
}

// ---------------------------------------------------------------------
// 4. REVIEWS
// ---------------------------------------------------------------------

function getReviews() {
  const db = loadDb();
  return [...db.reviews].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function addReview(reviewData) {
  const db = loadDb();
  const newReview = {
    id: generateId("rev"),
    createdAt: new Date().toISOString(),
    name: reviewData.name || "Anonymous",
    role: reviewData.role || "Customer",
    rating: reviewData.rating,
    text: reviewData.text,
    verified: !!reviewData.verified,
    userEmail: reviewData.userEmail
  };
  
  db.reviews.push(newReview);
  saveDb(db);
  return newReview;
}

module.exports = {
  findUserById,
  findOrCreateUserFromGoogle,
  upsertUser,
  addOrder,
  getAllOrders,
  getOrderById,
  getOrdersByUserId,
  updateOrder,
  addStock,
  getStockStats,
  claimStockItem,
  getReviews,
  addReview
};
