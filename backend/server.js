require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
});

// Does not touch the database, so it never wakes Neon
app.get("/api/ping", (req, res) => res.send("ok"));

app.get("/api/settings", async (req, res) => {
  try {
    const row = await cached("settings", 60000, async () => {
      const { rows } = await pool.query(
      "select delivery_fee, delivery_fee_beirut, whatsapp_number, sale_banner_text, sale_banner_active, banners, instagram_url, wish_enabled, case when wish_enabled then wish_number end as wish_number from settings where id = 1"
      );
      return rows[0];
    });
    res.set("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=60");
    res.json(row);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not load settings" });
  }
});

// Remembers the store data for 60 seconds, so the database isn't asked every time
const cache = new Map();
async function cached(key, ttlMs, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await load();
  cache.set(key, { v, t: Date.now() });
  return v;
}

app.get("/api/products", async (req, res) => {
  try {
    const list = await cached("products", 60000, async () => {
      const { rows } = await pool.query(
          `select id, name, description, price, sale_price, image_url, extra_images, options, categories, components, benefits, in_stock
         from products
         where is_visible = true
         order by sort_order asc, created_at asc`
      );
      return rows;
    });
    res.set("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=60");
    res.json(list);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not load products" });
  }
});

// Product photos (?s=t gives the small version for the cards)
app.get("/api/images/:id", async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.sendStatus(404);
  try {
    const col = req.query.s === "t" ? "thumb" : "data";
    const { rows } = await pool.query(
      `select content_type, ${col} as img from images where id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.sendStatus(404);
    res.set("Content-Type", rows[0].content_type);
   res.set("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
    res.send(rows[0].img);
  } catch (e) {
    console.error(e);
    res.sendStatus(500);
  }
});

app.post("/api/orders", async (req, res) => {
   const { customer_name, phone, address, notes, items, area, payment } = req.body;
  const method = payment === "wish" ? "wish" : "cod";
  if (!["beirut", "other"].includes(area)) {
    return res.status(400).json({ error: "Please choose your delivery area" });
  }

  if (!customer_name?.trim() || !phone?.trim() || !address?.trim()) {
    return res.status(400).json({ error: "Name, phone and address are required" });
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    return res.status(400).json({ error: "Your bag is empty" });
  }

  const client = await pool.connect();
  try {
    await client.query("begin");

    // Prices come from the DATABASE, never from the browser
    const ids = items.map((i) => i.product_id);
    const { rows: products } = await client.query(
      `select id, name, price, sale_price, in_stock, options
       from products where id = any($1::uuid[]) and is_visible = true`,
      [ids]
    );

    let subtotal = 0;
    const lines = [];
    for (const item of items) {
      const qty = Number(item.quantity);
      const p = products.find((x) => x.id === item.product_id);
      if (!p || !Number.isInteger(qty) || qty < 1 || qty > 99) {
        throw new Error("Invalid item in bag");
      }
            if (!p.in_stock) throw new Error(`${p.name} is out of stock`);
      const opt = item.option ? String(item.option) : null;
      const opts = p.options || [];
      if (opts.length && !opts.includes(opt)) throw new Error(`Please choose an option for ${p.name}`);
      if (!opts.length && opt) throw new Error("Invalid option");
      const unitPrice = Number(p.sale_price ?? p.price);
      subtotal += unitPrice * qty;
      lines.push({ product_id: p.id, name: opt ? `${p.name} – ${opt}` : p.name, unitPrice, qty });
    }

          const { rows: s } = await client.query(
      "select delivery_fee, delivery_fee_beirut, wish_enabled from settings where id = 1"
    );
    if (method === "wish" && !s[0].wish_enabled) throw new Error("Wish payment is not available");
    const deliveryFee = Number(area === "beirut" ? s[0].delivery_fee_beirut : s[0].delivery_fee);
    const total = subtotal + deliveryFee;

    const { rows: o } = await client.query(
      `insert into orders (customer_name, phone, address, notes, subtotal, delivery_fee, total, delivery_area, payment_method)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [customer_name.trim(), phone.trim(), address.trim(), notes?.trim() || null, subtotal, deliveryFee, total, area, method]
    );
    const orderId = o[0].id;

    for (const l of lines) {
      await client.query(
        `insert into order_items (order_id, product_id, product_name, unit_price, quantity)
         values ($1, $2, $3, $4, $5)`,
        [orderId, l.product_id, l.name, l.unitPrice, l.qty]
      );
    }

    await client.query("commit");
    res.json({
      order_id: orderId,
      subtotal,
      delivery_fee: deliveryFee,
      total,
      items: lines.map((l) => ({ name: l.name, quantity: l.qty, unit_price: l.unitPrice })),
    });
  } catch (e) {
    await client.query("rollback");
    console.error(e);
    res.status(400).json({ error: e.message });
  } finally {
    client.release();
  }
});

app.use("/api/admin", require("./admin")(pool, () => cache.clear()));

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));