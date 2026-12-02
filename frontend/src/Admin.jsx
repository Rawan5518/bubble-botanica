import { useEffect, useState } from "react";
import "./Admin.css";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

const money = (n) => "$" + Number(n).toFixed(2);
const thumbSrc = (u) => (u && u.startsWith("/api/images/") ? `${API_URL}${u}?s=t` : u);
const fullSrc = (u) => (u && u.startsWith("/api/images/") ? `${API_URL}${u}` : u);
const saveTokens = (d) => {
  localStorage.setItem("bb_token", d.token);
  localStorage.setItem("bb_refresh", d.refresh_token);
};
const logout = () => {
  localStorage.removeItem("bb_token");
  localStorage.removeItem("bb_refresh");
  window.location.reload();
};

async function api(path, opts = {}, retry = true) {
  const headers = { ...(opts.headers || {}) };
  const token = localStorage.getItem("bb_token");
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch(`${API_URL}/api/admin${path}`, { ...opts, headers });
  if (res.status === 401 && retry && path !== "/login") {
    const rt = localStorage.getItem("bb_refresh");
    if (rt) {
      const r = await fetch(`${API_URL}/api/admin/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: rt }),
      });
      if (r.ok) {
        saveTokens(await r.json());
        return api(path, opts, false);
      }
    }
    logout();
    throw new Error("Please log in again");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export default function Admin() {
  const [loggedIn, setLoggedIn] = useState(!!localStorage.getItem("bb_token"));
  const [tab, setTab] = useState("products");
  if (!loggedIn) return <Login onDone={() => setLoggedIn(true)} />;
  return (
    <div className="adm">
      <div className="admbar">
        <b>Bubble Botanica – Admin</b>
        <button onClick={logout}>Log out</button>
      </div>
      <div className="tabs">
       {["products", "categories", "orders", "settings"].map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {tab === "products" && <Products />}
      {tab === "categories" && <Categories />}
      {tab === "orders" && <Orders />}
            {tab === "settings" && (
        <>
          <Settings />
          <Banners />
        </>
      )}
    </div>
  );
}

function Login({ onDone }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      saveTokens(await api("/login", json("POST", { email, password }), false));
      onDone();
    } catch (x) {
      setErr(x.message);
    }
    setBusy(false);
  }
  return (
    <form className="adm login" onSubmit={submit}>
      <h2>Owner login</h2>
      <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {err && <p className="err">{err}</p>}
      <button className="pri" disabled={busy}>{busy ? "…" : "Log in"}</button>
    </form>
  );
}

const blank = { name: "", description: "", price: "", sale_price: "", in_stock: true, is_visible: true, extra_images: [], options: [], categories: [], components: "", benefits: "" };

function Products() {
  const [list, setList] = useState([]);
  const [form, setForm] = useState(null);
  const [file, setFile] = useState(null);
  const [extraFiles, setExtraFiles] = useState([]);
  const [newCat, setNewCat] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api("/products").then(setList).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);

  function open(p) {
    setFile(null);
    setExtraFiles([]);
    setMsg("");
        setForm(p ? { ...p, sale_price: p.sale_price ?? "", description: p.description ?? "", extra_images: p.extra_images || [], options: p.options || [], categories: p.categories || [], components: p.components ?? "", benefits: p.benefits ?? "" } : { ...blank });
  }

  async function save(e) {
    e.preventDefault();
    setMsg("");
    setBusy(true);
    try {
      const fd = new FormData();
         ["name", "description", "price", "sale_price", "components", "benefits"].forEach((k) => fd.append(k, form[k] ?? ""));
fd.append("categories", JSON.stringify(form.categories || []));
      fd.append("in_stock", String(form.in_stock));
      fd.append("is_visible", String(form.is_visible));
      if (file) fd.append("image", file);
      fd.append("keep_extra", JSON.stringify(form.extra_images || []));
      fd.append("options", JSON.stringify((form.options || []).map((s) => s.trim()).filter(Boolean)));
      extraFiles.forEach((f) => fd.append("extra", f));
      await api(form.id ? "/products/" + form.id : "/products", { method: form.id ? "PUT" : "POST", body: fd });
      setForm(null);
      load();
    } catch (x) {
      setMsg(x.message);
    }
    setBusy(false);
  }

    async function reorder(i, j) {
    if (j < 0 || j >= list.length || i === j) return;
    const a = [...list];
    const [item] = a.splice(i, 1);
    a.splice(j, 0, item);
    setList(a);
    try {
      await api("/products-order", json("PUT", { ids: a.map((p) => p.id) }));
    } catch (x) {
      setMsg(x.message);
      load();
    }
  }
  async function remove(p) {
    if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
    try {
      await api("/products/" + p.id, { method: "DELETE" });
      load();
    } catch (x) {
      setMsg(x.message);
    }
  }

  const set = (k, v) => setForm({ ...form, [k]: v });

  return (
    <div>
      <button className="pri" onClick={() => open(null)}>+ Add product</button>
      {msg && !form && <p className="err">{msg}</p>}
            {list.map((p, i) => (
        <div className="row" key={p.id}>
          <div className="mv">
            <button onClick={() => reorder(i, 0)} disabled={i === 0} aria-label="Move to the top">Top</button>
            <button onClick={() => reorder(i, i - 1)} disabled={i === 0} aria-label="Move up">↑</button>
            <button onClick={() => reorder(i, i + 1)} disabled={i === list.length - 1} aria-label="Move down">↓</button>
          </div>
          <img src={thumbSrc(p.image_url)} alt="" />
          <div className="grow">
            <b>{p.name}</b>
            <div>
              {p.sale_price != null ? <><s>{money(p.price)}</s> <b className="sale">{money(p.sale_price)}</b></> : money(p.price)}
            </div>
            <small>{!p.in_stock && "Sold out  "}{!p.is_visible && "Hidden"}</small>
          </div>
          <button onClick={() => open(p)}>Edit</button>
          <button className="del" onClick={() => remove(p)}>Delete</button>
        </div>
      ))}

      {form && (
        <div className="ov" onClick={() => setForm(null)}>
          <form className="panel" onClick={(e) => e.stopPropagation()} onSubmit={save}>
            <h3>{form.id ? "Edit product" : "New product"}</h3>
            {(file || form.image_url) && (
              <img className="prev" src={file ? URL.createObjectURL(file) : fullSrc(form.image_url)} alt="" />
            )}
            <label>Photo {form.id ? "(leave empty to keep the current one)" : "*"}</label>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files[0] || null)} />
            <label>More photos (optional, up to 4)</label>
            <div className="thumbs">
              {(form.extra_images || []).map((u) => (
                <div className="thumb" key={u}>
                  <img src={thumbSrc(u)} alt="" />
                  <button type="button" onClick={() => set("extra_images", form.extra_images.filter((x) => x !== u))}>×</button>
                </div>
              ))}
              {extraFiles.map((f, i) => (
                <div className="thumb" key={i}>
                  <img src={URL.createObjectURL(f)} alt="" />
                  <button type="button" onClick={() => setExtraFiles(extraFiles.filter((_, k) => k !== i))}>×</button>
                </div>
              ))}
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => {
                const added = Array.from(e.target.files);
                setExtraFiles([...extraFiles, ...added].slice(0, 4 - (form.extra_images || []).length));
                e.target.value = "";
              }}
            />
            <label>Name *</label>
           <label>Categories (optional) – tick one or more. A product with a category shows only inside it, not on the main page.</label>
<div className="catpick">
  {[...new Set([...list.flatMap((p) => p.categories || []), ...(form.categories || [])])].map((c) => (
    <button
      type="button"
      key={c}
      className={(form.categories || []).includes(c) ? "on" : ""}
      onClick={() =>
        set("categories", (form.categories || []).includes(c) ? form.categories.filter((x) => x !== c) : [...(form.categories || []), c])
      }
    >
      {c}
    </button>
  ))}
</div>
<div className="newcat">
  <input dir="auto" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category, e.g. 🌿 Hair Care" />
  <button
    type="button"
    onClick={() => {
      const v = newCat.trim();
      if (v && !(form.categories || []).includes(v)) set("categories", [...(form.categories || []), v]);
      setNewCat("");
    }}
  >
    Add
  </button>
</div>
            <input value={form.name} onChange={(e) => set("name", e.target.value)} required />
            <label>Price ($) *</label>
            <input type="number" step="0.01" min="0" value={form.price} onChange={(e) => set("price", e.target.value)} required />
            <label>Sale price ($) – leave empty for no sale</label>
            <input type="number" step="0.01" min="0" value={form.sale_price} onChange={(e) => set("sale_price", e.target.value)} />
            <label>Description (optional)</label>
            <textarea value={form.description} onChange={(e) => set("description", e.target.value)} />
            <label>Components- مكونات  (optional) – write in English or Arabic. Press Enter to start a new line.</label>
            <textarea dir="auto" rows={5} value={form.components ?? ""} onChange={(e) => set("components", e.target.value)} />
            <label>Benefits - فوائد  (optional) – press Enter to start a new line.</label>
            <textarea dir="auto" rows={5} value={form.benefits ?? ""} onChange={(e) => set("benefits", e.target.value)} />
              <label>Options (optional) – one per line. Customers tick what they want.</label>
<textarea
  dir="auto"
  placeholder={"Sweet almond oil\nJojoba oil\nWild rose oil"}
  value={(form.options || []).join("\n")}
  onChange={(e) => set("options", e.target.value.split("\n"))}
/>
            <label className="chk"><span>In stock</span><input type="checkbox" checked={form.in_stock} onChange={(e) => set("in_stock", e.target.checked)} /></label>
            <label className="chk"><span>Show in store</span><input type="checkbox" checked={form.is_visible} onChange={(e) => set("is_visible", e.target.checked)} /></label>
            {msg && <p className="err">{msg}</p>}
            <button className="pri" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => setForm(null)}>Cancel</button>
          </form>
        </div>
      )}
    </div>
  );
}

function Orders() {
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState("");
  const load = () => api("/orders").then(setList).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  async function status(id, s) {
    try {
      await api(`/orders/${id}/status`, json("PATCH", { status: s }));
      load();
    } catch (x) {
      setMsg(x.message);
    }
  }
  if (!list) return <p>{msg || "Loading…"}</p>;
  if (!list.length) return <p>No orders yet.</p>;
  return (
    <div>
      {msg && <p className="err">{msg}</p>}
      {list.map((o) => (
        <div className={"order " + o.status} key={o.id}>
          <div className="oh">
            <b>Order</b>
            <small>{new Date(o.created_at).toLocaleString()}</small>
          </div>
          <div>{o.customer_name} – <a href={"tel:" + o.phone}>{o.phone}</a></div>
          <div>{o.address}</div>
          {o.notes && <div><i>Notes: {o.notes}</i></div>}
          <ul>{o.items.map((i, k) => <li key={k}>{i.name} × {i.quantity} – {money(i.unit_price * i.quantity)}</li>)}</ul>
                   <div>{o.payment_method === "wish" ? "Wish" : "Cash"} · Delivery {money(o.delivery_fee)} · <b>Total {money(o.total)}</b></div>
          <select value={o.status} onChange={(e) => status(o.id, e.target.value)}>
            <option value="pending">Pending</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      ))}
    </div>
  );
}

function Settings() {
  const [s, setS] = useState(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { api("/settings").then(setS).catch((e) => setMsg(e.message)); }, []);
  async function save(e) {
    e.preventDefault();
    setMsg("");
    try {
      setS(await api("/settings", json("PUT", s)));
      setMsg("Saved ✓");
    } catch (x) {
      setMsg(x.message);
    }
  }
  if (!s) return <p>{msg || "Loading…"}</p>;
  return (
    <form className="panel static" onSubmit={save}>
      <label>Delivery fee – Beirut ($)</label>
<input type="number" step="0.01" min="0" value={s.delivery_fee_beirut} onChange={(e) => setS({ ...s, delivery_fee_beirut: e.target.value })} />
<label>Delivery fee – outside Beirut ($)</label>
<input type="number" step="0.01" min="0" value={s.delivery_fee} onChange={(e) => setS({ ...s, delivery_fee: e.target.value })} />
      <label>WhatsApp number (country code, digits only, e.g. 9613123456)</label>
      <input value={s.whatsapp_number} onChange={(e) => setS({ ...s, whatsapp_number: e.target.value })} />
            <label>Instagram page link (used in the welcome pop-up; leave empty to hide the pop-up)</label>
      <input value={s.instagram_url ?? ""} onChange={(e) => setS({ ...s, instagram_url: e.target.value })} placeholder="https://instagram.com/yourpage" />
            <label className="chk"><span>Accept payment by Wish</span><input type="checkbox" checked={!!s.wish_enabled} onChange={(e) => setS({ ...s, wish_enabled: e.target.checked })} /></label>
      <label>Wish number (customers will see it and send the payment to it)</label>
      <input value={s.wish_number ?? ""} onChange={(e) => setS({ ...s, wish_number: e.target.value })} placeholder="e.g. 03 123 456" />
      <label>Sale banner text (shown at the top of the store)</label>
      <input value={s.sale_banner_text ?? ""} onChange={(e) => setS({ ...s, sale_banner_text: e.target.value })} placeholder="e.g. November Sale – $7 on everything" />
      <label className="chk"><span>Show the banner</span><input type="checkbox" checked={!!s.sale_banner_active} onChange={(e) => setS({ ...s, sale_banner_active: e.target.checked })} /></label>
      {msg && <p className={msg.startsWith("Saved") ? "ok" : "err"}>{msg}</p>}
      <button className="pri">Save settings</button>
    </form>
  );
}
function Banners() {
  const [urls, setUrls] = useState(null);
  const [files, setFiles] = useState([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api("/settings").then((s) => setUrls(s.banners || [])).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);

  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= urls.length) return;
    const a = [...urls];
    [a[i], a[j]] = [a[j], a[i]];
    setUrls(a);
  };

  async function save() {
    setMsg("");
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("keep", JSON.stringify(urls));
      files.forEach((f) => fd.append("new", f));
      const r = await api("/banners", { method: "PUT", body: fd });
      setUrls(r.banners);
      setFiles([]);
      setMsg("Saved ✓");
    } catch (x) {
      setMsg(x.message);
    }
    setBusy(false);
  }

  if (!urls) return <p>{msg || "Loading…"}</p>;
  return (
    <div className="bannerbox">
      <h3>Home page slider photos</h3>
      <p><small>They slide by themselves on the home page, and customers can swipe them. Best size: wide photos (16:9). JPG, PNG or WebP, up to 5 MB each, maximum 8.</small></p>
      <div className="bn">
        {urls.map((u, i) => (
          <div className="bnitem" key={u}>
            <img src={u + "?s=t"} alt="" />
            <div className="bnbtns">
              <button type="button" onClick={() => move(i, -1)}>←</button>
              <button type="button" onClick={() => move(i, 1)}>→</button>
              <button type="button" onClick={() => setUrls(urls.filter((x) => x !== u))}>×</button>
            </div>
          </div>
        ))}
        {files.map((f, i) => (
          <div className="bnitem" key={"n" + i}>
            <img src={URL.createObjectURL(f)} alt="" />
            <div className="bnbtns">
              <button type="button" onClick={() => setFiles(files.filter((_, k) => k !== i))}>× new</button>
            </div>
          </div>
        ))}
      </div>
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const add = Array.from(e.target.files);
          setFiles([...files, ...add].slice(0, 8 - urls.length));
          e.target.value = "";
        }}
      />
      {msg && <p className={msg.startsWith("Saved") ? "ok" : "err"}>{msg}</p>}
      <button type="button" className="pri" onClick={save} disabled={busy}>
        {busy ? "Saving…" : "Save slider photos"}
      </button>
    </div>
  );
}
function Categories() {
  const [products, setProducts] = useState(null);
  const [editing, setEditing] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api("/products").then(setProducts).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);

  if (!products) return <p>{msg || "Loading…"}</p>;

  const counts = new Map();
  products.forEach((p) => (p.categories || []).forEach((c) => counts.set(c, (counts.get(c) || 0) + 1)));
  const cats = [...counts.keys()];

  async function rename(from) {
    const to = name.trim();
    if (!to || to === from) { setEditing(""); return; }
    if (counts.has(to) && !window.confirm(`"${to}" already exists. Merge "${from}" into it?`)) return;
    setBusy(true);
    setMsg("");
    try {
      await api("/categories/rename", json("PUT", { from, to }));
      setEditing("");
      await load();
      setMsg("Saved ✓");
    } catch (x) {
      setMsg(x.message);
    }
    setBusy(false);
  }

  async function remove(c) {
    if (!window.confirm(`Delete the category "${c}"? Its ${counts.get(c)} product(s) stay in the store, only the category is removed.`)) return;
    setBusy(true);
    setMsg("");
    try {
      await api("/categories/delete", json("POST", { name: c }));
      await load();
      setMsg("Saved ✓");
    } catch (x) {
      setMsg(x.message);
    }
    setBusy(false);
  }

  return (
    <div className="catmgr">
      <p><small>Rename or delete a category here. To add a new category, open a product with Edit and type it there.</small></p>
      {msg && <p className={msg.startsWith("Saved") ? "ok" : "err"}>{msg}</p>}
      {!cats.length && <p>No categories yet.</p>}
      {cats.map((c) => (
        <div className="catrow" key={c}>
          {editing === c ? (
            <>
              <input dir="auto" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <button className="pri" disabled={busy} onClick={() => rename(c)}>Save</button>
              <button onClick={() => setEditing("")}>Cancel</button>
            </>
          ) : (
            <>
              <div className="grow">
                <b dir="auto">{c}</b>
                <br />
                <small>{counts.get(c)} product(s)</small>
              </div>
              <button disabled={busy} onClick={() => { setEditing(c); setName(c); setMsg(""); }}>Rename</button>
              <button className="del" disabled={busy} onClick={() => remove(c)}>Delete</button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}