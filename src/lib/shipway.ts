import { normalizeShipdaakTracking, type ShipdaakTracking } from "@/lib/shipdaak";

// Shipway API (one AXQEN platform account). Reference: apidocs.shipway.com
// Credentials: SHIPWAY_USERNAME (the login email) and SHIPWAY_LICENSE_KEY (Settings → API in Shipway),
// sent as HTTP Basic auth. Endpoint paths and field names match Shipway's published API as used by
// working open-source clients; replies are read leniently and the raw reply is kept on the order timeline.
const API = "https://app.shipway.com/api";

export const SHIPWAY_COURIER_PREFIX = "Shipway · ";

export function shipwayConfigured() {
  return Boolean(process.env.SHIPWAY_USERNAME?.trim() && process.env.SHIPWAY_LICENSE_KEY?.trim());
}

type Loose = Record<string, unknown>;
const isObj = (v: unknown): v is Loose => !!v && typeof v === "object" && !Array.isArray(v);

async function call(path: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<unknown> {
  if (!shipwayConfigured()) throw new Error("Shipway is not configured (SHIPWAY_USERNAME / SHIPWAY_LICENSE_KEY)");
  const auth = Buffer.from(`${process.env.SHIPWAY_USERNAME!.trim()}:${process.env.SHIPWAY_LICENSE_KEY!.trim()}`).toString("base64");
  const res = await fetch(`${API}/${path}`, {
    method:  init.method ?? "GET",
    headers: {
      Authorization: `Basic ${auth}`,
      Accept:        "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  let d: unknown = text;
  try { d = JSON.parse(text); } catch {}
  if (res.status === 401 || res.status === 403) throw new Error("Shipway rejected the login. Check SHIPWAY_USERNAME and SHIPWAY_LICENSE_KEY.");
  const failed = !res.ok || (isObj(d) && (d.success === false || d.success === "false" || /^(failed|error)$/i.test(String(d.status ?? ""))));
  if (failed) throw new Error(errorText(d) || `Shipway HTTP ${res.status}`);
  return d;
}

function errorText(d: unknown): string {
  if (typeof d === "string") return d.slice(0, 300);
  if (!isObj(d)) return "";
  for (const k of ["message", "error", "msg", "errors"]) {
    const v = d[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (Array.isArray(v) && v.length) return v.map(x => (typeof x === "string" ? x : JSON.stringify(x))).join("; ").slice(0, 300);
    if (isObj(v)) return Object.values(v).map(x => String(x)).join("; ").slice(0, 300);
  }
  return "";
}

/** The list a reply carries: the reply itself, or under message / data / response (object values count too). */
function listOf(d: unknown): Loose[] {
  if (Array.isArray(d)) return d.filter(isObj);
  if (!isObj(d)) return [];
  for (const k of ["message", "data", "response", "carriers", "warehouses"]) {
    const v = d[k];
    if (Array.isArray(v)) return v.filter(isObj);
    if (isObj(v)) { const vals = Object.values(v).filter(isObj); if (vals.length) return vals; }
  }
  return [];
}

const pick = (o: Loose, ...keys: string[]) => {
  for (const k of keys) { const v = o[k]; if (v != null && String(v).trim()) return String(v).trim(); }
  return "";
};

/** First value found for any of these keys anywhere in the reply (depth-first, a few levels deep). */
function deepPick(d: unknown, keys: string[], depth = 0): string {
  if (depth > 4) return "";
  if (Array.isArray(d)) { for (const x of d) { const v = deepPick(x, keys, depth + 1); if (v) return v; } return ""; }
  if (!isObj(d)) return "";
  const own = pick(d, ...keys);
  if (own) return own;
  for (const v of Object.values(d)) { const r = deepPick(v, keys, depth + 1); if (r) return r; }
  return "";
}

// ── Couriers & warehouses ─────────────────────────────────────────────────────
export async function getCarriers(): Promise<{ id: string; name: string }[]> {
  return listOf(await call("getcarrier"))
    .map(c => ({ id: pick(c, "carrier_id", "id", "courier_id"), name: pick(c, "name", "carrier_name", "carrier_title", "courier_name", "title") }))
    .filter(c => c.id && c.name);
}

export async function getWarehouses(): Promise<{ id: string; name: string; city?: string; zip?: string }[]> {
  return listOf(await call("getwarehouses"))
    .map(w => ({
      id:   pick(w, "warehouse_id", "id"),
      name: pick(w, "title", "warehouse_name", "name", "company", "contact_person_name") || "Warehouse",
      city: pick(w, "city") || undefined,
      zip:  pick(w, "pincode", "zipcode", "pin_code") || undefined,
    }))
    .filter(w => w.id);
}

// ── Shipments ─────────────────────────────────────────────────────────────────
export type ShipwayShipmentInput = {
  orderNo: string;
  orderDate: Date;
  payType: "cod" | "prepaid";
  totalAmount: number;
  weightKg: number;
  length: number; breadth: number; height: number;
  warehouseId: string;
  carrierId?: string;
  email?: string | null;
  consignee: { name: string; address1: string; address2?: string; city: string; state: string; pincode: string; phone: string };
  items: { name: string; quantity: number; price: number; sku?: string | null }[];
};

export type ShipwayShipment = { awb: string; carrierName: string; labelUrl: string | null; raw: unknown };

const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 19).replace("T", " ");

/** Pushes the order to Shipway with a courier and asks for the AWB and label in the same call. */
export async function createShipment(i: ShipwayShipmentInput): Promise<ShipwayShipment> {
  const [first, ...rest] = i.consignee.name.trim().split(/\s+/);
  const addr = {
    address:   i.consignee.address1,
    address2:  i.consignee.address2 ?? "",
    city:      i.consignee.city,
    state:     i.consignee.state,
    country:   "India",
    firstname: first || "Customer",
    lastname:  rest.join(" "),
    phone:     digits10(i.consignee.phone),
    zipcode:   i.consignee.pincode.replace(/\D/g, ""),
  };
  const prefixed = (p: string) => Object.fromEntries(Object.entries(addr).map(([k, v]) => [`${p}_${k}`, v]));

  const d = await call("v2orders", {
    method: "POST",
    body: {
      order_id:            i.orderNo,
      ...(i.carrierId ? { carrier_id: i.carrierId } : {}),
      warehouse_id:        i.warehouseId,
      return_warehouse_id: i.warehouseId,
      products: i.items.map((it, n) => ({
        product:          it.name,
        price:            String(it.price),
        product_code:     it.sku || `ITEM${n + 1}`,
        product_quantity: String(it.quantity),
        discount:         "0",
        tax_rate:         "0",
        tax_title:        "IGST",
      })),
      discount:      "0",
      shipping:      "0",
      order_total:   String(i.totalAmount),
      gift_card_amt: "0",
      taxes:         "0",
      payment_type:  i.payType === "cod" ? "C" : "P",
      email:         i.email || "",
      ...prefixed("billing"),
      ...prefixed("shipping"),
      order_weight:  String(Math.max(0.05, Math.round(i.weightKg * 1000) / 1000)), // kg
      box_length:    String(i.length),  // cm
      box_breadth:   String(i.breadth),
      box_height:    String(i.height),
      order_date:    ist(i.orderDate),
      generate_label: "1",
    },
  });

  const awb = deepPick(d, ["awb_number", "awb", "awbno", "awb_no", "tracking_number"]);
  if (!awb) {
    const why = errorText(d);
    throw new Error(`${why ? `${why}. ` : ""}The order may now be in your Shipway panel without a courier. Assign it there, or try another courier.`);
  }
  return {
    awb,
    carrierName: deepPick(d, ["carrier_name", "courier_name", "carrier_title", "carrier"]) || "Courier",
    labelUrl:    deepPick(d, ["label_url", "shipping_label", "label", "labelurl"]) || null,
    raw:         d,
  };
}

export async function cancelShipment(awb: string) {
  await call("Cancel", { method: "POST", body: { awb_number: [awb] } });
}

// ── Tracking ──────────────────────────────────────────────────────────────────
// Shipway shipment status codes → words the shared status mapper understands.
const CODE_WORDS: Record<string, string> = {
  DEL: "Delivered", INT: "In Transit", OOD: "Out for delivery", UND: "Undelivered", NDR: "Undelivered",
  RTO: "RTO initiated", RTD: "RTO delivered", RTOINT: "RTO in transit", RTODEL: "RTO delivered",
  CAN: "Cancelled", PCAN: "Cancelled", PKP: "Picked up", SHP: "Shipped", SCH: "Pickup scheduled",
  ONH: "On hold", NFI: "Pickup pending", LOST: "Lost", DMG: "Damaged",
};
export const shipwayStatusText = (code: string) => CODE_WORDS[code.toUpperCase()] ?? code;

/** Raw Shipway tracking reply for one AWB (used by the admin tracking check). */
export async function trackShipmentRaw(awb: string) {
  return call(`tracking?awb_numbers=${encodeURIComponent(awb)}&tracking_history=1`);
}

export async function trackShipment(awb: string): Promise<ShipdaakTracking | null> {
  const raw = await trackShipmentRaw(awb);
  const list = Array.isArray(raw) ? raw : listOf(raw).length ? listOf(raw) : [raw];
  const ship = (list.find(x => isObj(x) && deepPick(x, ["awb", "awb_number", "awbno"]) === awb) ?? list[0]) as unknown;
  if (!isObj(ship)) return null;

  const details = isObj(ship.tracking_details) ? (ship.tracking_details as Loose) : ship;
  const shipDetail = Array.isArray(details.shipment_details) && isObj(details.shipment_details[0]) ? (details.shipment_details[0] as Loose) : {};
  const code = pick(details, "shipment_status", "current_status_code") || pick(ship, "shipment_status", "current_status_code");
  const text = pick(shipDetail, "current_status") || pick(details, "current_status", "status") || (code ? shipwayStatusText(code) : "");

  const t = normalizeShipdaakTracking({ ...details, ...(Array.isArray(ship.tracking_history) ? { tracking_history: ship.tracking_history } : {}) }, awb);
  if (!t && !text) return null;
  const words = code ? shipwayStatusText(code) : "";
  return {
    awbNumber:     awb,
    // Prefer the code's meaning (stable) and keep the courier's own words alongside it.
    status:        words && words !== code ? (text && text.toLowerCase() !== words.toLowerCase() ? `${words} · ${text}` : words) : (text || t?.status || ""),
    courierName:   pick(shipDetail, "courier_name", "carrier_name") || deepPick(ship, ["courier_name", "carrier_name"]) || t?.courierName,
    deliveredDate: pick(shipDetail, "delivered_date") || t?.deliveredDate || null,
    rtoStatus:     t?.rtoStatus,
    rtoAwb:        t?.rtoAwb,
    rtoInitiateDate: t?.rtoInitiateDate ?? null,
    history:       t?.history ?? [],
  };
}

function digits10(phone: string) {
  return phone.replace(/\D/g, "").slice(-10);
}
