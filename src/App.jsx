import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { Html5Qrcode } from "html5-qrcode";

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

export default function App() {
  const [scanning, setScanning] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [location, setLocation] = useState("pantry");
  const [quantity, setQuantity] = useState(1);
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("");
  const scannerRef = useRef(null);

  async function loadItems() {
    const { data, error } = await supabase
      .from("pantry_items")
      .select("*")
      .order("updated_at", { ascending: false });
    if (!error && data) setItems(data);
  }

  useEffect(() => {
    loadItems();
    return () => {
      stopScanner();
    };
  }, []);

  async function lookupBarcode(code) {
    setBarcode(code);
    setStatus("Checking cache...");

    const { data: cached } = await supabase
      .from("barcode_cache")
      .select("*")
      .eq("barcode", code)
      .maybeSingle();

    if (cached) {
      setName(cached.name);
      setBrand(cached.brand || "");
      setStatus("Loaded from cache.");
      return;
    }

    setStatus("Querying Open Food Facts...");
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`
    );
    const json = await res.json();

    if (json.status === 1 && json.product) {
      const productName =
        json.product.product_name || json.product.generic_name || "";
      const productBrand = json.product.brands || "";
      setName(productName);
      setBrand(productBrand);

      if (productName) {
        await supabase.from("barcode_cache").upsert({
          barcode: code,
          name: productName,
          brand: productBrand || null,
          image_url: json.product.image_front_small_url || null,
        });
      }
      setStatus(productName ? "Found product." : "Barcode found; enter name.");
    } else {
      setName("");
      setBrand("");
      setStatus("Not in Open Food Facts—enter details manually.");
    }
  }

  async function startScanner() {
    if (scanning) return;
    setScanning(true);
    setStatus("Starting camera...");
    const qr = new Html5Qrcode("reader");
    scannerRef.current = qr;

    await qr.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 260, height: 140 } },
      async (decodedText) => {
        await stopScanner();
        await lookupBarcode(decodedText.trim());
      },
      () => {}
    );
    setStatus("Point camera at a barcode.");
  }

  async function stopScanner() {
    const qr = scannerRef.current;
    scannerRef.current = null;
    if (qr) {
      try {
        await qr.stop();
        await qr.clear();
      } catch {
        // Ignore cleanup errors when already stopped
      }
    }
    setScanning(false);
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!name.trim()) return;

    const cleanBarcode = barcode.trim() || null;
    if (cleanBarcode) {
      await supabase.from("barcode_cache").upsert({
        barcode: cleanBarcode,
        name: name.trim(),
        brand: brand.trim() || null,
      });
    }

    const { error } = await supabase.from("pantry_items").insert({
      barcode: cleanBarcode,
      name: name.trim(),
      brand: brand.trim() || null,
      location,
      quantity: Number(quantity) || 1,
    });

    if (error) {
      setStatus(`Save failed: ${error.message}`);
      return;
    }

    setBarcode("");
    setName("");
    setBrand("");
    setQuantity(1);
    setStatus("Saved to pantry.");
    await loadItems();
  }

  return (
    <main style={{ maxWidth: 560, margin: "2rem auto", fontFamily: "system-ui" }}>
      <h1>Kitchen Inventory</h1>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {!scanning ? (
          <button type="button" onClick={startScanner}>Scan Barcode</button>
        ) : (
          <button type="button" onClick={stopScanner}>Stop Camera</button>
        )}
        <span>{status}</span>
      </div>

      <div id="reader" style={{ width: "100%", marginBottom: 16 }} />

      <form onSubmit={handleSave} style={{ display: "grid", gap: 8, marginBottom: 24 }}>
        <input
          placeholder="Barcode (optional for produce)"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
        />
        <input
          required
          placeholder="Item name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          placeholder="Brand"
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
        />
        <div style={{ display: "flex", gap: 8 }}>
          <select value={location} onChange={(e) => setLocation(e.target.value)}>
            <option value="pantry">Pantry</option>
            <option value="fridge">Fridge</option>
            <option value="freezer">Freezer</option>
          </select>
          <input
            type="number"
            min="0"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <button type="submit">Save</button>
        </div>
      </form>

      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <strong>{item.name}</strong> {item.brand ? `(${item.brand})` : ""} —{" "}
            {item.quantity} {item.unit} in {item.location}
          </li>
        ))}
      </ul>
    </main>
  );
}