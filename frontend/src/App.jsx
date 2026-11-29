import { useEffect, useRef, useState } from "react";
import "./App.css";
const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

const money = (n) => "$" + Number(n).toFixed(2);
const unit = (p) => Number(p.sale_price ?? p.price);
const thumb = (u) => (u && u.startsWith("/api/images/") ? `${API_URL}${u}?s=t` : u);
const isAr = (s) => /[\u0600-\u06FF]/.test(s || "");
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036f]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
const emptyForm = { name: "", phone: "", address: "", notes: "" };

async function getJson(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((res) => setTimeout(res, 4000));
  }
  throw new Error("failed");
}

export default function App() {
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [bag, setBag] = useState([]);
  const [bagOpen, setBagOpen] = useState(false);
  const [toast, setToast] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(null);
  const [photoIdx, setPhotoIdx] = useState(0);
    const [insta, setInsta] = useState(false);
      const [path, setPath] = useState(window.location.pathname);
  const [picked, setPicked] = useState([]);
  const [query, setQuery] = useState("");
const [cat, setCat] = useState("");
const [area, setArea] = useState("");
  const [pay, setPay] = useState("cod");
const [qtyPick, setQtyPick] = useState(1);

  useEffect(() => {
  let hadCache = false;
  try {
    const saved = JSON.parse(localStorage.getItem("bb_cache") || "null");
    if (saved?.products) {
      setProducts(saved.products);
      setSettings(saved.settings);
      setLoading(false);
      hadCache = true;
    }
  } catch {}

  Promise.all([
getJson("/api/products"),
getJson("/api/settings"),
  ])
    .then(([p, s]) => {
      setProducts(p);
      setSettings(s);
      try { localStorage.setItem("bb_cache", JSON.stringify({ products: p, settings: s })); } catch {}
    })
    .catch(() => { if (!hadCache) setError("Could not load the store. Please refresh."); })
    .finally(() => setLoading(false));
}, []);

  const count = bag.reduce((n, b) => n + b.qty, 0);
  const subtotal = bag.reduce((n, b) => n + unit(b.product) * b.qty, 0);
    const wishOn = !!settings?.wish_enabled && !!settings?.wish_number;
  const method = wishOn ? pay : "cod";
   const feeBeirut = Number(settings?.delivery_fee_beirut ?? 4);
  const feeOther = Number(settings?.delivery_fee ?? 5);
  const delivery = area === "beirut" ? feeBeirut : area === "other" ? feeOther : 0;
  const total = subtotal + delivery;

      function addToBag(p) {
    const opts = p.options?.length ? picked : [null];
    if (!opts.length) return;
    setBag((prev) => {
      const next = [...prev];
      for (const option of opts) {
        const key = p.id + "|" + (option ?? "");
        const i = next.findIndex((b) => b.key === key);
        if (i >= 0) next[i] = { ...next[i], qty: Math.min(99, next[i].qty + qtyPick) };
        else next.push({ key, product: p, option, qty: qtyPick });
      }
      return next;
    });
    setSelected(null);
    setToast(true);
    setTimeout(() => setToast(false), 1500);
  }

  function changeQty(key, d) {
    setBag((prev) =>
      prev
        .map((b) => (b.key === key ? { ...b, qty: b.qty + d } : b))
        .filter((b) => b.qty > 0)
    );
  }
  async function placeOrder(e) {
    e.preventDefault();
    setFormError("");
    if (!bag.length) return setFormError("Your bag is empty.");
        if (!area) return setFormError("Please choose your delivery area above.");
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/api/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
  customer_name: form.name,
  phone: form.phone,
  address: form.address,
  notes: form.notes,
  area,
  payment: method,
  items: bag.map((b) => ({ product_id: b.product.id, option: b.option, quantity: b.qty })),
}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");

      const lines = data.items
        .map((i) => `- ${i.name} x${i.quantity} = ${money(i.unit_price * i.quantity)}`)
        .join("\n");
      const msg =
        `New order\n` +
        `Name: ${form.name}\nPhone: ${form.phone}\nAddress: ${form.address}\n` +
        (form.notes ? `Notes: ${form.notes}\n` : "") +
        `\n${lines}\n\nSubtotal: ${money(data.subtotal)}\n` +
                `Delivery: ${money(data.delivery_fee)}\nTotal: ${money(data.total)}\n` +
        `Payment: ${method === "wish" ? "Wish (customer pays to " + settings.wish_number + ")" : "Cash on delivery"}`;
      const link = `https://wa.me/${settings.whatsapp_number}?text=${encodeURIComponent(msg)}`;

      setDone({ id: data.order_id, link, total: data.total, wish: method === "wish" ? settings.wish_number : "" });
      setBag([]);
      setForm(emptyForm);
      setArea("");
      setPay("cod");
      window.location.href = link;
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSending(false);
    }
  }
    function warm(p) {
    [p.image_url, ...(p.extra_images || [])].forEach((u) => { const im = new Image(); im.src = u; });
  }
    const snap = (over = {}) => ({
    bb: 1,
    cat,
    quick: selected ? selected.id : "",
    bag: bagOpen,
    ...over,
  });

  function pushView(over, url) {
    window.history.pushState(snap(over), "", url || window.location.pathname);
  }

  function openQuick(p) {
    pushView({ quick: p.id });
    setSelected(p);
    setPhotoIdx(0);
    setPicked([]);
    setQtyPick(1);
  }

  function closeQuick() {
    if (window.history.state && window.history.state.quick) window.history.back();
    else setSelected(null);
  }

  function openProduct(p) {
    const url = "/product/" + p.id;
    if (window.history.state && window.history.state.quick) {
      window.history.replaceState(snap({ quick: "", bag: false }), "", url);
    } else {
      pushView({ quick: "", bag: false }, url);
    }
    setPath(url);
    setSelected(null);
    setPhotoIdx(0);
    setPicked([]);
    setQtyPick(1);
  }

  function closeProduct() {
    if (window.history.state && window.history.state.bb) {
      window.history.back();
    } else {
      window.history.replaceState({}, "", "/");
      setPath("/");
    }
  }

  function openBag() {
    pushView({ bag: true });
    setBagOpen(true);
  }

  function closeBag() {
    if (window.history.state && window.history.state.bag) window.history.back();
    else setBagOpen(false);
    setDone(null);
  }

  function openCat(c) {
    pushView({ cat: c });
    setCat(c);
    window.scrollTo({ top: 0 });
  }

  function closeCat() {
    if (window.history.state && window.history.state.cat) window.history.back();
    else setCat("");
  }
const photos = selected ? [selected.image_url, ...(selected.extra_images || [])] : [];
    const categories = [...new Set(products.flatMap((p) => p.categories || []))];
  const activeCat = categories.includes(cat) ? cat : "";
  const q = norm(query.trim());
  const matches = (p) =>
    norm([p.name, p.description, ...(p.categories || []), ...(p.options || [])].join(" ")).includes(q);
  const shown = q
    ? products.filter(matches)
    : activeCat
    ? products.filter((p) => (p.categories || []).includes(activeCat))
    : products.filter((p) => !(p.categories || []).length);
  const showCats = !q && !activeCat && categories.length > 0;
    const productId = (path.match(/^\/product\/([0-9a-f-]{36})\/?$/i) || [])[1];
  const pageProduct = productId ? products.find((p) => p.id === productId) : null;
  const pagePhotos = pageProduct ? [pageProduct.image_url, ...(pageProduct.extra_images || [])] : [];

   useEffect(() => {
    const onPop = (e) => {
      const st = e.state || {};
      setPath(window.location.pathname);
      setCat(st.cat || "");
      setBagOpen(!!st.bag);
      if (!st.bag) setDone(null);
      setSelected(st.quick ? products.find((p) => p.id === st.quick) || null : null);
      setPhotoIdx(0);
      setPicked([]);
      setQtyPick(1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [products]);

  useEffect(() => {
    document.body.style.overflow = productId ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [productId]);
    useEffect(() => {
    const c = navigator.connection;
    if (!products.length || (c && (c.saveData || /2g/.test(c.effectiveType || "")))) return;
    const t = setTimeout(() => {
      products.slice(0, 12).forEach((p, i) =>
        setTimeout(() => { const im = new Image(); im.src = p.image_url; }, i * 400)
      );
    }, 2500);
    return () => clearTimeout(t);
  }, [products]);
    const igUrl = /^https:\/\/([a-z0-9-]+\.)?instagram\.com\//i.test(settings?.instagram_url || "")
    ? settings.instagram_url
    : "";

  useEffect(() => {
    if (!igUrl) return;
    try {
      const seen = Number(localStorage.getItem("bb_insta") || 0);
      if (seen && Date.now() - seen < 3 * 24 * 3600 * 1000) return;
    } catch {}
    const t = setTimeout(() => setInsta(true), 1800);
    return () => clearTimeout(t);
  }, [igUrl]);

  function closeInsta() {
    setInsta(false);
    try { localStorage.setItem("bb_insta", String(Date.now())); } catch {}
  }
  return (
    <>
      
            <div className="brandtop">
        <img src="/logo.webp" alt="Bubble Botanica" width="240" />
      </div>
      
      {settings?.sale_banner_active && settings.sale_banner_text && (
        <div className="sale">{settings.sale_banner_text}</div>
      )}

      <header>
                <input
          className="search"
          type="search"
          dir="auto"
          placeholder="Search products…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
       <button className="bagbtn" onClick={openBag} aria-label="Open bag">
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 8h14l-1 12H6L5 8z" />
    <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
  </svg>
  <span className="bagcount">{count}</span>
</button>
      </header>

      <section className="hero">
        <small>NATURAL BEAUTY • PLANT POWER</small>
        <h1>Nature’s care in every detail</h1>
        <p>Simple care of every part of you.</p>
      </section>
               {!activeCat && !query.trim() && <Slider slides={settings?.banners || []} />}
      {loading && (
  <main className="grid">
    {[0, 1, 2, 3, 4, 5].map((i) => <div className="card skel" key={i} />)}
  </main>
)}
      {error && <p className="msg">{error}</p>}

      {!loading && showCats && (
        <section className="cats">
          <small>FIND YOUR RITUAL</small>
          <h2>Shop by category</h2>
          <div className="catlist">
            {categories.map((c, i) => (
              <button
                key={c}
                dir="auto"
                className={"catcard c" + (i % 3)}
                onClick={() => openCat(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </section>
      )}

      {!loading && activeCat && !q && (
        <div className="catbar">
          <button onClick={closeCat}>← All products</button>
          <h2 dir="auto">{activeCat}</h2>
        </div>
      )}

      {!loading && showCats && shown.length > 0 && <h2 className="favs">Our favourites</h2>}
    <main className="grid">
        {shown.map((p) => {
          const secondPhoto = p.extra_images?.[0];
          return (
            <div className="card" key={p.id} onClick={() => openQuick(p)}>
              <div className="card" onPointerEnter={() => warm(p)} onTouchStart={() => warm(p)} key={p.id} >
                  <div className={"imgwrap" + (secondPhoto ? " stacked" : "") + (p.in_stock ? "" : " soldout")}></div>
            
                {secondPhoto && (
                  <img className="img-back" src={thumb(secondPhoto)} alt="" loading="lazy" />
                )}
                <img className="img-front" src={thumb(p.image_url)} alt={p.name} loading="lazy" />
                {!p.in_stock && <span className="badge">Sold out</span>}
              </div>
              <div className="info">
                <div className="pname">{p.name}</div>
                <Price p={p} />
              </div>
            </div>
          );
        })}
      </main>
            {!loading && products.length > 0 && shown.length === 0 && !showCats && (
        <p className="msg">No products found.</p>
      )}

      <section className="perks">
        <div className="perks-grid">
          <div><span className="perk-ico">✿</span> 100% Natural Ingredients</div>
          <div><span className="perk-ico">♡</span> Cruelty-Free</div>
          <div><span className="perk-ico">❀</span> Delivery Across Lebanon</div>
          <div><span className="perk-ico">◇</span> Cash on Delivery</div>
        </div>
      </section>

      <section className="story">
        <h2>Beauty from Nature</h2>
        <p>
          Bubble Botanica brings together plant-inspired ingredients and thoughtful care to create
          feel-good essentials for your everyday hair, skin and body routine.
        </p>
      </section>

      <footer className="site-footer">
        <div className="footer-brand">
          <span className="footer-leaf">❦</span>
          <span>Bubble Botanica</span>
        </div>
        <p className="footer-sub">Natural Beauty • Plant Power</p>
        <p className="footer-contact">
          Questions or custom orders? Contact us on{" "}
          <a
            href="https://www.instagram.com/bubble_botanica?lqvp=azBic29oaHltMXkw"
            target="_blank"
            rel="noreferrer"
          >
            Instagram
          </a>{" "}
          or{" "}
          <a
            href={settings?.whatsapp_number ? `https://wa.me/${settings.whatsapp_number}` : "#whatsapp"}
            target="_blank"
            rel="noreferrer"
          >
            WhatsApp
          </a>
          .
        </p>
      </footer>

      {toast && <div className="toast">Added to bag ✓</div>}

                  {selected && (
        <div className="overlay" onClick={closeQuick}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button className="close" onClick={closeQuick}>×</button>

            <div className={"imgwrap" + (selected.in_stock ? "" : " soldout")}>
                          <FullImg key={photos[photoIdx]} src={photos[photoIdx]} alt={selected.name} />
              {!selected.in_stock && <span className="badge">Sold out</span>}
            </div>

            {photos.length > 1 && (
              <div className="thumbsrow">
                {photos.map((u, i) => (
                  <img key={u} src={thumb(u)} alt="" className={i === photoIdx ? "on" : ""} onClick={() => setPhotoIdx(i)} />
                ))}
              </div>
            )}

            <div className="modalbody">
              <h2>{selected.name}</h2>
              {selected.description && <p className="desc">{selected.description}</p>}
              <div className="pricerow">
                <div className="bigprice"><Price p={selected} /></div>
                <button className="viewbtn" onClick={() => openProduct(selected)}>View product</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {productId && !pageProduct && (
        <div className="ppage">
          <div className="pbar">
            <button className="pback" onClick={closeProduct} aria-label="Back">←</button>
          </div>
          <p className="msg">{loading ? "Loading…" : "This product is no longer available."}</p>
        </div>
      )}

      {pageProduct && (
        <div className="ppage">
          <div className="pbar">
            <button className="pback" onClick={closeProduct} aria-label="Back">←</button>
            <button className="bagbtn" onClick={openBag} aria-label="Open bag">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 8h14l-1 12H6L5 8z" />
                <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
              </svg>
              <span className="bagcount">{count}</span>
            </button>
          </div>

          <div className="pinner">
            <div className="pgallery">
              <div className={"imgwrap" + (pageProduct.in_stock ? "" : " soldout")}>
                                <FullImg key={pagePhotos[photoIdx]} src={pagePhotos[photoIdx]} alt={pageProduct.name} />
                {!pageProduct.in_stock && <span className="badge">Sold out</span>}
              </div>
              {pagePhotos.length > 1 && (
                <div className="thumbsrow">
                  {pagePhotos.map((u, i) => (
                    <img key={u} src={thumb(u)} alt="" className={i === photoIdx ? "on" : ""} onClick={() => setPhotoIdx(i)} />
                  ))}
                </div>
              )}
            </div>

            <div className="pinfo">
              <h1>{pageProduct.name}</h1>
              {pageProduct.description && <p className="desc">{pageProduct.description}</p>}
              <div className="bigprice"><Price p={pageProduct} /></div>

              {pageProduct.options?.length > 0 && (
                <div className="opts">
                  <b>Choose your option</b>
                  {pageProduct.options.map((o) => (
                    <label className="opt" key={o}>
                      <input
                        type="checkbox"
                        checked={picked.includes(o)}
                        onChange={(e) =>
                          setPicked(e.target.checked ? [...picked, o] : picked.filter((x) => x !== o))
                        }
                      />
                      <span dir="auto">{o}</span>
                    </label>
                  ))}
                </div>
              )}

              <div className="buyrow">
                <div className="stepper">
                  <button type="button" onClick={() => setQtyPick(Math.max(1, qtyPick - 1))}>−</button>
                  <span>{qtyPick}</span>
                  <button type="button" onClick={() => setQtyPick(Math.min(20, qtyPick + 1))}>+</button>
                </div>
                <button
                  className="primary"
                  disabled={!pageProduct.in_stock || (pageProduct.options?.length > 0 && picked.length === 0)}
                  onClick={() => addToBag(pageProduct)}
                >
                  {!pageProduct.in_stock
                    ? "Sold out"
                    : pageProduct.options?.length > 0 && picked.length === 0
                    ? "Choose an option"
                    : "Add to Bag"}
                </button>
              </div>

              {(pageProduct.components || pageProduct.benefits) && <hr className="pline" />}

              {pageProduct.components && (
                <section className="psec" dir={isAr(pageProduct.components) ? "rtl" : "ltr"}>
                  <h2>مكونات</h2>
                  <p className="ptext">{pageProduct.components}</p>
                </section>
              )}

              {pageProduct.components && pageProduct.benefits && <hr className="pline" />}

              {pageProduct.benefits && (
                <section className="psec" dir={isAr(pageProduct.benefits) ? "rtl" : "ltr"}>
                  <h2>فوائد</h2>
                  <p className="ptext">{pageProduct.benefits}</p>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
      {bagOpen && (
        <div className="overlay right" onClick={closeBag}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawerhead">
              <h2>Your Bag</h2>
              <button className="close static" onClick={closeBag}>×</button>
            </div>

            {done ? (
              <div className="notice">
              <b>Order saved!</b>
                              {done.wish && (
                  <p>Please send <b>{money(done.total)}</b> by Wish to <b dir="ltr">{done.wish}</b> and share the confirmation on WhatsApp.</p>
                )}
                <p>WhatsApp should open now so you can send the order. If it didn’t:</p>
                <a className="primary link" href={done.link}>Open WhatsApp</a>
              </div>
            ) : bag.length === 0 ? (
              <p className="msg">Your bag is empty.</p>
            ) : (
              <>
                                     {bag.map(({ key, product, option, qty }) => (
                  <div className="line" key={key}>
                    <img src={thumb(product.image_url)} alt="" />
                    <div className="lineinfo">
                      <b>{product.name}</b>
                      {option && <span className="optname" dir="auto">{option}</span>}
                      <span>{qty} × {money(unit(product))}</span>
                      <button className="remove" onClick={() => changeQty(key, -qty)}>Remove</button>
                    </div>
                  </div>
                ))}
                                <div className="areabox">
                  <b>Delivery area *</b>
                  <label className={"areaopt" + (area === "beirut" ? " on" : "")}>
                    <input type="radio" name="area" checked={area === "beirut"} onChange={() => setArea("beirut")} />
                    <span>Beirut</span><span>{money(feeBeirut)}</span>
                  </label>
                  <label className={"areaopt" + (area === "other" ? " on" : "")}>
                    <input type="radio" name="area" checked={area === "other"} onChange={() => setArea("other")} />
                    <span>Outside Beirut</span><span>{money(feeOther)}</span>
                  </label>
                </div>
                                {wishOn && (
                  <div className="areabox">
                    <b>Payment method</b>
                    <label className={"areaopt" + (method === "cod" ? " on" : "")}>
                      <input type="radio" name="pay" checked={method === "cod"} onChange={() => setPay("cod")} />
                      <span>Cash on delivery</span>
                    </label>
                    <label className={"areaopt" + (method === "wish" ? " on" : "")}>
                      <input type="radio" name="pay" checked={method === "wish"} onChange={() => setPay("wish")} />
                      <span>Wish</span>
                    </label>
                    {method === "wish" && (
                      <p className="wishnote">
                        Send the total amount by Wish to <b dir="ltr">{settings.wish_number}</b>Then send us the confirmation on WhatsApp.
                      </p>
                    )}
                  </div>
                )}
                <div className="totals">
                  <div><span>Subtotal</span><span>{money(subtotal)}</span></div>
                  <div><span>Delivery</span><span>{area ? money(delivery) : "—"}</span></div>
                  <div className="grand"><span>Total</span><span>{money(total)}</span></div>
                  <small>{method === "wish" ? "Pay by Wish to the number shown above." : "Pay in cash when your order arrives."}</small>
                </div>

                <form onSubmit={placeOrder}>
                  <h3>Delivery details</h3>
                  <label>Full name *</label>
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <label>Phone number *</label>
                  <input required type="tel" placeholder="+961 ..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  <label>Delivery address *</label>
                  <textarea required placeholder="Area, street, building, floor" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                  <label>Notes (optional)</label>
                  <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  {formError && <p className="err">{formError}</p>}
                  <button className="primary" type="submit" disabled={sending}>
                    {sending ? "Saving…" : "Send order on WhatsApp"}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
          {insta && igUrl && (
        <div className="overlay" onClick={closeInsta}>
          <div className="igpop" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <button className="igclose" onClick={closeInsta} aria-label="Close">×</button>
            <div className="igicon">
              <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" />
              </svg>
            </div>
            <small>WELCOME</small>
            <h3>Follow us on Instagram</h3>
            <p>Get beauty tips, new products and special offers.</p>
            <a className="igvisit" href={igUrl} target="_blank" rel="noopener noreferrer" onClick={closeInsta}>
              VISIT OUR PAGE
            </a>
            <button className="iglater" onClick={closeInsta}>MAYBE LATER</button>
          </div>
        </div>
      )}
    </>
  );
}

function Price({ p }) {
  return p.sale_price != null ? (
    <span className="price">
      <s>{money(p.price)}</s> <b className="now">{money(p.sale_price)}</b>
    </span>
  ) : (
    <span className="price"><b>{money(p.price)}</b></span>
  );
}
function Slider({ slides }) {
  const ref = useRef(null);
  const pauseUntil = useRef(0);
  const timer = useRef(null);
  const [idx, setIdx] = useState(0);
  const n = slides.length;
  const loop = n > 1;
  const items = loop ? [slides[n - 1], ...slides, slides[0]] : slides;

  function jump(el, pos) {
    el.style.scrollSnapType = "none";
    el.scrollLeft = pos * el.clientWidth;
    requestAnimationFrame(() => { el.style.scrollSnapType = ""; });
  }

  function goTo(pos) {
    const el = ref.current;
    if (el) el.scrollTo({ left: pos * el.clientWidth, behavior: "smooth" });
  }

  useEffect(() => {
    const el = ref.current;
    if (el && loop) jump(el, 1);
    setIdx(0);
  }, [n]);

  useEffect(() => {
    if (!loop) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      const el = ref.current;
      if (!el || Date.now() < pauseUntil.current) return;
      goTo(Math.round(el.scrollLeft / el.clientWidth) + 1);
    }, 5000);
    return () => clearInterval(t);
  }, [n]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function onScroll(e) {
    const el = e.currentTarget;
    const pos = Math.round(el.scrollLeft / el.clientWidth);
    setIdx(loop ? (((pos - 1) % n) + n) % n : pos);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!loop) return;
      const p = Math.round(el.scrollLeft / el.clientWidth);
      if (p === 0) jump(el, n);
      else if (p === n + 1) jump(el, 1);
    }, 120);
  }

  if (!n) return null;
  const pause = () => { pauseUntil.current = Date.now() + 6000; };

  return (
   <section className="slider" onPointerDown={pause} onTouchStart={pause}>
      <div className="track" ref={ref} onScroll={onScroll}>
        {items.map((u, i) => (
          <div className="slide" key={i + u}>
            <img src={u} alt="" loading={u === slides[0] || u === slides[n - 1] ? "eager" : "lazy"} />
          </div>
        ))}
      </div>
      {loop && (
        <div className="dots">
          {slides.map((u, i) => (
            <button
              key={u}
              className={i === idx ? "on" : ""}
              onClick={() => { pause(); goTo(i + 1); }}
              aria-label={"Photo " + (i + 1)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
function FullImg({ src, alt }) {
  const [ready, setReady] = useState(false);
  return (
    <div className="fimg">
      <img className="fimg-low" src={thumb(src)} alt="" aria-hidden="true" />
      <img
        className={"fimg-hi" + (ready ? " on" : "")}
        src={src}
        alt={alt}
        onLoad={() => setReady(true)}
        ref={(el) => { if (el && el.complete && el.naturalWidth) setReady(true); }}
      />
    </div>
  );
}