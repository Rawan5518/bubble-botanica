const express = require("express");
const multer = require("multer");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const sharp = require("sharp");

module.exports = function (pool, onChange = () => {}) {
  const router = express.Router();

  const SECRET = process.env.JWT_SECRET;
  if (!SECRET || SECRET.length < 32) {
    throw new Error("JWT_SECRET is missing or too short in .env");
  }

  const h = (fn) => (req, res) =>
    fn(req, res).catch((e) => {
      console.error(e);
      res.status(400).json({ error: e.message });
    });

  // ---------- LOGIN ----------
  const failures = new Map();
  const tooMany = (ip) => {
    const now = Date.now();
    const list = (failures.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
    failures.set(ip, list);
    return list.length >= 8;
  };

  const tokensFor = (uid) => ({
    token: jwt.sign({ uid, t: "access" }, SECRET, { expiresIn: "2h" }),
    refresh_token: jwt.sign({ uid, t: "refresh" }, SECRET, { expiresIn: "30d" }),
  });

  router.post(
    "/login",
    h(async (req, res) => {
      if (tooMany(req.ip)) {
        return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
      }
      const email = String(req.body.email || "").trim().toLowerCase();
      const password = String(req.body.password || "");
      if (!email || !password) {
        return res.status(400).json({ error: "Enter email and password" });
      }
      const { rows } = await pool.query(
        "select id, password_hash from admin_users where email = $1",
        [email]
      );
      const ok = rows.length > 0 && (await bcrypt.compare(password, rows[0].password_hash));
      if (!ok) {
        failures.get(req.ip).push(Date.now());
        return res.status(401).json({ error: "Wrong email or password" });
      }
      res.json(tokensFor(rows[0].id));
    })
  );

  router.post(
    "/refresh",
    h(async (req, res) => {
      try {
        const p = jwt.verify(String(req.body.refresh_token || ""), SECRET);
        if (p.t !== "refresh") throw new Error("bad token");
        const { rows } = await pool.query("select id from admin_users where id = $1", [p.uid]);
        if (!rows.length) throw new Error("no user");
        res.json(tokensFor(p.uid));
      } catch {
        res.status(401).json({ error: "Please log in again" });
      }
    })
  );

  // ---------- everything below needs the owner's login ----------
  router.use(async (req, res, next) => {
    try {
      const token = (req.headers.authorization || "").replace("Bearer ", "");
      const p = jwt.verify(token, SECRET);
      if (p.t !== "access") throw new Error("bad token");
      const { rows } = await pool.query("select id from admin_users where id = $1", [p.uid]);
      if (!rows.length) throw new Error("no user");
      next();
    } catch {
      res.status(401).json({ error: "Not logged in" });
    }
  });
    // Any change by the owner clears the stored data, so the store shows it right away
  router.use((req, res, next) => {
    if (req.method !== "GET") res.on("finish", onChange);
    next();
  });

  // ---------- PHOTOS (stored in the database) ----------
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) =>
      cb(null, ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)),
  });

  async function saveImage(file) {
    const img = sharp(file.buffer).rotate();
    const data = await img
      .clone()
      .resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    const thumb = await img
      .clone()
      .resize({ width: 600, height: 800, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    const { rows } = await pool.query(
      "insert into images (content_type, data, thumb) values ('image/webp', $1, $2) returning id",
      [data, thumb]
    );
    return "/api/images/" + rows[0].id;
  }

  async function removeImage(url) {
    const m = /^\/api\/images\/([0-9a-f-]{36})$/i.exec(url || "");
    if (m) await pool.query("delete from images where id = $1", [m[1]]);
  }

    function parseOptions(v) {
    try {
      const a = JSON.parse(v || "[]");
      if (!Array.isArray(a)) return [];
      return [...new Set(a.map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 20);
    } catch {
      return [];
    }
  }

    function parseCategories(v) {
    try {
      const a = JSON.parse(v || "[]");
      if (!Array.isArray(a)) return [];
      return [...new Set(a.map((x) => String(x).trim().slice(0, 40)).filter(Boolean))].slice(0, 10);
    } catch {
      return [];
    }
  }
  const nl = (v, max) => {
    const s = String(v ?? "").replace(/\r\n?/g, "\n").trim();
    return s ? s.slice(0, max) : null;
  };
  function parseProduct(b) {
    if (!b.name || !b.name.trim()) throw new Error("Name is required");
    const price = Number(b.price);
    if (!Number.isFinite(price) || price < 0) throw new Error("Price is not valid");
    let sale = null;
    if (b.sale_price !== undefined && b.sale_price !== "" && b.sale_price !== "null") {
      sale = Number(b.sale_price);
      if (!Number.isFinite(sale) || sale < 0 || sale >= price) {
        throw new Error("Sale price must be lower than the normal price");
      }
    }
    return {
      name: b.name.trim(),
      description: b.description && b.description.trim() ? b.description.trim() : null,
      price,
      sale_price: sale,
      in_stock: b.in_stock !== "false",
      is_visible: b.is_visible !== "false",
      sort_order: Number.parseInt(b.sort_order) || 0,
            options: parseOptions(b.options),
                       categories: parseCategories(b.categories),
                             components: nl(b.components, 4000),
                             benefits: nl(b.benefits, 4000),
    };
  }

  const photoFields = upload.fields([
    { name: "image", maxCount: 1 },
    { name: "extra", maxCount: 4 },
  ]);

  const urlList = (v) => {
    try {
      const a = JSON.parse(v || "[]");
      return Array.isArray(a) ? a.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  };

  // ---------- PRODUCTS ----------
  router.get(
    "/products",
    h(async (req, res) => {
      const { rows } = await pool.query(
        "select * from products order by sort_order asc, created_at asc"
      );
      res.json(rows);
    })
  );

  router.post(
    "/products",
    photoFields,
    h(async (req, res) => {
      const main = req.files?.image?.[0];
      if (!main) {
        return res.status(400).json({ error: "Add a main photo (JPG, PNG or WebP, max 5 MB)" });
      }
      const p = parseProduct(req.body);
      const uploaded = [];
      try {
        const imageUrl = await saveImage(main);
        uploaded.push(imageUrl);
        const extra = [];
        for (const f of req.files?.extra || []) {
          const u = await saveImage(f);
          uploaded.push(u);
          extra.push(u);
        }
                         const { rows } = await pool.query(
          `insert into products (name, description, price, sale_price, image_url, extra_images, in_stock, is_visible, sort_order, options, categories, components, benefits)
           values ($1,$2,$3,$4,$5,$6,$7,$8,(select coalesce(max(sort_order), -1) + 1 from products),$9,$10,$11,$12) returning *`,
          [p.name, p.description, p.price, p.sale_price, imageUrl, extra, p.in_stock, p.is_visible, p.options, p.categories, p.components, p.benefits]
        );
        res.json(rows[0]);
      } catch (e) {
        for (const u of uploaded) await removeImage(u);
        throw e;
      }
    })
  );

  router.put(
    "/products/:id",
    photoFields,
    h(async (req, res) => {
      const p = parseProduct(req.body);
      const old = await pool.query(
        "select image_url, extra_images from products where id = $1",
        [req.params.id]
      );
      if (!old.rows.length) return res.status(404).json({ error: "Product not found" });
      const oldMain = old.rows[0].image_url;
      const oldExtra = old.rows[0].extra_images || [];

      const keep = urlList(req.body.keep_extra).filter((u) => oldExtra.includes(u));
      const newFiles = req.files?.extra || [];
      if (keep.length + newFiles.length > 4) throw new Error("Maximum 4 extra photos");

      const uploaded = [];
      try {
        let imageUrl = oldMain;
        const newMain = req.files?.image?.[0];
        if (newMain) {
          imageUrl = await saveImage(newMain);
          uploaded.push(imageUrl);
        }
        const extra = [...keep];
        for (const f of newFiles) {
          const u = await saveImage(f);
          uploaded.push(u);
          extra.push(u);
        }        
                const { rows } = await pool.query(
          `update products set name=$1, description=$2, price=$3, sale_price=$4,
             image_url=$5, extra_images=$6, in_stock=$7, is_visible=$8, options=$9, categories=$10,
             components=$11, benefits=$12
           where id=$13 returning *`,
          [p.name, p.description, p.price, p.sale_price, imageUrl, extra, p.in_stock, p.is_visible, p.options, p.categories, p.components, p.benefits, req.params.id]
        );
        if (newMain) await removeImage(oldMain);
        for (const u of oldExtra) if (!keep.includes(u)) await removeImage(u);
        res.json(rows[0]);
      } catch (e) {
        for (const u of uploaded) await removeImage(u);
        throw e;
      }
    })
  );

  router.delete(
    "/products/:id",
    h(async (req, res) => {
      const { rows } = await pool.query(
        "delete from products where id = $1 returning image_url, extra_images",
        [req.params.id]
      );
      if (!rows.length) return res.status(404).json({ error: "Product not found" });
      await removeImage(rows[0].image_url);
      for (const u of rows[0].extra_images || []) await removeImage(u);
      res.json({ ok: true });
    })
  );
  // ---------- PRODUCT ORDER (which product comes first) ----------
  router.put(
    "/products-order",
    h(async (req, res) => {
      const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String) : [];
      if (!ids.length || ids.length > 500 || !ids.every((id) => /^[0-9a-f-]{36}$/i.test(id))) {
        throw new Error("Invalid order");
      }
      await pool.query(
        `update products p set sort_order = v.pos
         from unnest($1::uuid[]) with ordinality as v(id, pos)
         where p.id = v.id`,
        [ids]
      );
      res.json({ ok: true });
    })
  );
    // ---------- CATEGORIES (rename or delete in every product) ----------
  router.put(
    "/categories/rename",
    h(async (req, res) => {
      const from = String(req.body.from || "").trim();
      const to = String(req.body.to || "").trim().slice(0, 40);
      if (!from || !to) throw new Error("Enter a category name");
      const r = await pool.query(
        `update products p
         set categories = coalesce((
           select array_agg(n order by first_pos)
           from (
             select case when c = $1 then $2 else c end as n, min(pos) as first_pos
             from unnest(p.categories) with ordinality as t(c, pos)
             group by 1
           ) s
         ), '{}')
         where $1 = any(p.categories)`,
        [from, to]
      );
      res.json({ ok: true, changed: r.rowCount });
    })
  );

  router.post(
    "/categories/delete",
    h(async (req, res) => {
      const name = String(req.body.name || "").trim();
      if (!name) throw new Error("Choose a category");
      const r = await pool.query(
        "update products set categories = array_remove(categories, $1) where $1 = any(categories)",
        [name]
      );
      res.json({ ok: true, changed: r.rowCount });
    })
  );
  // ---------- ORDERS ----------
  router.get(
    "/orders",
    h(async (req, res) => {
      const { rows } = await pool.query(
        `select o.*,
           coalesce(
             json_agg(json_build_object('name', i.product_name, 'quantity', i.quantity, 'unit_price', i.unit_price) order by i.id)
             filter (where i.id is not null), '[]'
           ) as items
         from orders o
         left join order_items i on i.order_id = o.id
         group by o.id
         order by o.created_at desc
         limit 200`
      );
      res.json(rows);
    })
  );

  router.patch(
    "/orders/:id/status",
    h(async (req, res) => {
      const { status } = req.body;
      if (!["pending", "delivered", "cancelled"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
      }
      const { rows } = await pool.query(
        "update orders set status = $1 where id = $2 returning id, status",
        [status, req.params.id]
      );
      if (!rows.length) return res.status(404).json({ error: "Order not found" });
      res.json(rows[0]);
    })
  );

  // ---------- SETTINGS ----------
  router.get(
    "/settings",
    h(async (req, res) => {
      const { rows } = await pool.query("select * from settings where id = 1");
      res.json(rows[0]);
    })
  );

     router.put(
    "/settings",
    h(async (req, res) => {
      const fee = Number(req.body.delivery_fee);
      const feeB = Number(req.body.delivery_fee_beirut);
      const wa = String(req.body.whatsapp_number || "").replace(/\D/g, "");
      if (!Number.isFinite(fee) || fee < 0 || !Number.isFinite(feeB) || feeB < 0) {
        throw new Error("Delivery fee is not valid");
      }
      if (wa.length < 8 || wa.length > 15) {
        throw new Error("WhatsApp number must include the country code, digits only");
      }
      let ig = String(req.body.instagram_url || "").trim();
      if (ig) {
        if (ig.startsWith("@")) ig = "https://instagram.com/" + ig.slice(1);
        if (!/^https?:\/\//i.test(ig)) ig = "https://" + ig;
        let u;
        try {
          u = new URL(ig);
        } catch {
          throw new Error("Instagram link is not valid");
        }
        if (!/(^|\.)instagram\.com$/i.test(u.hostname)) {
          throw new Error("The link must be an instagram.com page");
        }
        u.protocol = "https:";
        ig = u.href.slice(0, 300);
      } else {
        ig = null;
      }
            const wishOn = req.body.wish_enabled === true;
      const wishNum = String(req.body.wish_number || "").replace(/[^\d+ ]/g, "").trim().slice(0, 20) || null;
      if (wishOn && !wishNum) throw new Error("Enter your Wish number, or turn Wish off");
      const banner = (req.body.sale_banner_text || "").trim() || null;
      const active = req.body.sale_banner_active === true && !!banner;
            const { rows } = await pool.query(
        `update settings set delivery_fee=$1, delivery_fee_beirut=$2, whatsapp_number=$3,
           sale_banner_text=$4, sale_banner_active=$5, instagram_url=$6,
           wish_enabled=$7, wish_number=$8
         where id = 1 returning *`,
        [fee, feeB, wa, banner, active, ig, wishOn, wishNum]
      );
      res.json(rows[0]);
    })
  );

  // ---------- SLIDER PHOTOS (the sliding photos on the home page) ----------
  router.put(
    "/banners",
    upload.array("new", 8),
    h(async (req, res) => {
      const { rows } = await pool.query("select banners from settings where id = 1");
      const current = rows[0].banners || [];
      const keep = urlList(req.body.keep).filter((u) => current.includes(u));
      const files = req.files || [];
      if (keep.length + files.length > 8) throw new Error("Maximum 8 slider photos");

      const uploaded = [];
      try {
        const added = [];
        for (const f of files) {
          const u = await saveImage(f);
          uploaded.push(u);
          added.push(u);
        }
        const banners = [...keep, ...added];
        const r = await pool.query(
          "update settings set banners = $1 where id = 1 returning banners",
          [banners]
        );
        for (const u of current) if (!keep.includes(u)) await removeImage(u);
        res.json({ banners: r.rows[0].banners });
      } catch (e) {
        for (const u of uploaded) await removeImage(u);
        throw e;
      }
    })
  );

  // ---------- BACKUP (CSV files that open in Excel) ----------
  const csvCell = (v) => {
    if (v === null || v === undefined) return "";
    let s = v instanceof Date ? v.toISOString() : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const toCsv = (cols, rows) =>
    "\uFEFF" + [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n");

  async function sendBackup(res, name, csv) {
    await pool.query("update settings set last_backup_at = now() where id = 1");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  }

  router.get(
    "/backup/orders",
    h(async (req, res) => {
      const { rows } = await pool.query(
        `select o.id, o.created_at, o.status, o.customer_name, o.phone, o.address, o.notes,
                o.subtotal, o.delivery_fee, o.total,
                coalesce(string_agg(i.product_name || ' x' || i.quantity, '; ' order by i.id), '') as items
         from orders o left join order_items i on i.order_id = o.id
         group by o.id order by o.id`
      );
      await sendBackup(res, "orders", toCsv(
        ["id","created_at","status","customer_name","phone","address","notes","items","subtotal","delivery_fee","total"], rows));
    })
  );

  router.get(
    "/backup/products",
    h(async (req, res) => {
      const { rows } = await pool.query(
        "select id, name, description, price, sale_price, in_stock, is_visible, image_url, created_at from products order by sort_order, created_at"
      );
      await sendBackup(res, "products", toCsv(
        ["id","name","description","price","sale_price","in_stock","is_visible","image_url","created_at"], rows));
    })
  );

  // Errors from photo upload
  router.use((err, req, res, next) => {
    const msg =
      err.code === "LIMIT_FILE_SIZE" ? "A photo is too big (max 5 MB)" :
      err.code === "LIMIT_UNEXPECTED_FILE" ? "Too many photos (max 4 extra)" :
      err.message;
    res.status(400).json({ error: msg });
  });

  return router;
};