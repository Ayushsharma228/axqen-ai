import type { ShipdaakTracking } from "@/lib/shipdaak";

// Shipway API (one AXQEN platform account). Reference: apidocs.shipway.com (Postman collection TW74hQ7r).
// Credentials: SHIPWAY_USERNAME (registered email) and SHIPWAY_LICENSE_KEY (Shipway > Profile > Manage Profile),
// sent as HTTP Basic auth.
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

export type ShipwayShipment = { awb: string; carrierId: string; carrierName: string; labelUrl: string | null };

const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 19).replace("T", " ");

/**
 * "Push order with label generation": the order is added and an AWB assigned in one call. No carrier_id →
 * Shipway's recommended carrier. Reply: { success, message, awb_response: { success, message, AWB, carrier_id, shipping_url } }.
 */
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
      ...(i.carrierId && Number(i.carrierId) > 0 ? { carrier_id: Number(i.carrierId) } : {}),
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
      order_weight:  String(Math.max(1, Math.round(i.weightKg * 1000))), // grams
      box_length:    String(Math.round(i.length)),  // cm
      box_breadth:   String(Math.round(i.breadth)),
      box_height:    String(Math.round(i.height)),
      order_date:    ist(i.orderDate),
    },
  });

  // awb_response can arrive as an object, a JSON string, or a one-item list.
  let rawAr: unknown = isObj(d) ? d.awb_response : undefined;
  if (typeof rawAr === "string") { try { rawAr = JSON.parse(rawAr); } catch {} }
  if (Array.isArray(rawAr)) rawAr = rawAr.find(isObj);
  const ar: Loose = isObj(rawAr) ? (rawAr as Loose) : {};
  const awb = pick(ar, "AWB", "awb", "awb_number") || deepPick(d, ["AWB", "awb_number", "awb"]);
  if (!awb || ar.success === false || ar.success === "false") {
    // The order itself was saved in Shipway; only the courier/AWB step failed. Log the reply (no secrets in it) for support.
    console.warn("[shipway] order pushed without AWB", i.orderNo, JSON.stringify(d).slice(0, 1500));
    const reason = pick(ar, "message", "error", "msg") || (typeof rawAr === "string" ? rawAr : "") || errorText(ar);
    const why = reason
      ? `Shipway didn't assign a courier: ${reason}.`
      : "Shipway saved the order but didn't assign a courier and gave no reason. This usually means the Shipway wallet balance is too low, or this courier doesn't serve the pincode or weight.";
    throw new Error(`${why} The order is now in your Shipway panel: recharge or pick another courier, then assign it there.`);
  }
  const carrierId = pick(ar, "carrier_id") || (i.carrierId ?? "");
  // The reply carries only the carrier id: look its name up in the account's carrier list.
  let carrierName = "";
  if (carrierId) carrierName = (await getCarriers().catch(() => [])).find(c => c.id === carrierId)?.name ?? "";
  return {
    awb,
    carrierId,
    carrierName: carrierName || "Courier",
    labelUrl:    pick(ar, "shipping_url") || deepPick(d, ["shipping_url", "label_url"]) || null,
  };
}

/**
 * "PUSH Orders": the order goes to Shipway with no courier; the team ships it from the Shipway panel
 * and the hourly job pulls the AWB back. Reply: { success, message }.
 */
export async function pushOrder(i: Omit<ShipwayShipmentInput, "warehouseId" | "carrierId">) {
  const [first, ...rest] = i.consignee.name.trim().split(/\s+/);
  const addr = {
    address: i.consignee.address1, address2: i.consignee.address2 ?? "", city: i.consignee.city, state: i.consignee.state,
    country: "India", firstname: first || "Customer", lastname: rest.join(" "),
    phone: digits10(i.consignee.phone), zipcode: i.consignee.pincode.replace(/\D/g, ""),
  };
  const prefixed = (p: string) => Object.fromEntries(Object.entries(addr).map(([k, v]) => [`${p}_${k}`, v]));
  await call("v2orders", {
    method: "POST",
    body: {
      order_id: i.orderNo,
      products: i.items.map((it, n) => ({
        product: it.name, price: String(it.price), product_code: it.sku || `ITEM${n + 1}`,
        product_quantity: String(it.quantity), discount: "0", tax_rate: "0", tax_title: "IGST",
      })),
      discount: "0", shipping: "0", order_total: String(i.totalAmount), gift_card_amt: "0", taxes: "0",
      payment_type: i.payType === "cod" ? "C" : "P",
      email: i.email || "",
      ...prefixed("billing"),
      ...prefixed("shipping"),
      order_weight: String(Math.max(1, Math.round(i.weightKg * 1000))), // grams
      box_length: String(Math.round(i.length)), box_breadth: String(Math.round(i.breadth)), box_height: String(i.height ? Math.round(i.height) : 1),
      order_date: ist(i.orderDate),
    },
  });
}

export type ShipwayOrderState = {
  orderStatus: string;          // O new, A processing, E manifested, G dispatched
  awb: string | null;           // tracking_number once a courier is booked
  carrierName: string | null;
  shipmentStatus: string | null;
};

/** "GET Orders" for one order id: whether Shipway has booked it yet, and with which AWB/courier. */
export async function getOrderState(orderNo: string): Promise<ShipwayOrderState | null> {
  const d = await call(`getorders?orderid=${encodeURIComponent(orderNo)}`);
  const o = listOf(d).find(x => pick(x, "order_id") === orderNo) ?? listOf(d)[0];
  if (!o) return null;
  return {
    orderStatus:    pick(o, "status"),
    awb:            pick(o, "tracking_number") || null,
    carrierName:    pick(o, "name", "carrier_title") || null,
    shipmentStatus: pick(o, "shipment_status") || null,
  };
}

export async function cancelShipment(awb: string) {
  await call("Cancel", { method: "POST", body: { awb_number: [awb] } });
}

// ── Tracking ──────────────────────────────────────────────────────────────────
// Shipway shipment status codes (from its docs) → words the shared status mapper understands.
// Pickup-side codes (SCH booked, PKF/RPF pickup failed, PCAN pickup cancelled) don't move the order.
const CODE_WORDS: Record<string, string> = {
  DEL: "Delivered", INT: "In Transit", OOD: "Out for delivery", OFD: "Out for delivery", UND: "Undelivered",
  RTO: "RTO initiated", RTD: "RTO delivered",
  CAN: "Cancelled", SCH: "Shipment booked", ONH: "On hold", NFI: "Status pending", NFIDS: "Status pending",
  PKF: "Pickup not done", RPF: "Pickup not done", PCAN: "Pickup not done", PKP: "Picked up",
};
export const shipwayStatusText = (code: string) => CODE_WORDS[code.toUpperCase()] ?? code;

/** Raw Shipway tracking reply for one AWB (used by the admin tracking check). */
export async function trackShipmentRaw(awb: string) {
  return call(`tracking?awb_numbers=${encodeURIComponent(awb)}&tracking_history=1`);
}

/**
 * Reply: [{ awb, tracking_details: { shipment_status, shipment_details: [{ courier_name, current_status, delivered_date, ... }],
 * track_url, tracking_history: [{ status, location, timestamp, remarks }] } }] or [{ awb, error: "AWB not found" }].
 */
export async function trackShipment(awb: string): Promise<ShipdaakTracking | null> {
  const raw = await trackShipmentRaw(awb);
  const list = (Array.isArray(raw) ? raw : [raw]).filter(isObj);
  const ship = list.find(x => String(x.awb ?? "") === awb) ?? list[0];
  if (!ship) return null;
  if (typeof ship.error === "string" && ship.error) throw new Error(ship.error);

  const details = isObj(ship.tracking_details) ? (ship.tracking_details as Loose) : {};
  const shipDetail = Array.isArray(details.shipment_details) && isObj(details.shipment_details[0]) ? (details.shipment_details[0] as Loose) : {};
  const code = pick(details, "shipment_status").toUpperCase();
  const text = pick(shipDetail, "current_status") || pick(details, "description");
  // A known code is authoritative; the courier's free text is used only for codes not in the list.
  const status = CODE_WORDS[code] ?? (text || code);
  if (!status) return null;

  const history = (Array.isArray(details.tracking_history) ? details.tracking_history : []).filter(isObj).map(h => ({
    statusCode: pick(h, "status"),
    location:   pick(h, "location"),
    eventTime:  pick(h, "timestamp", "date", "time"),
    message:    pick(h, "remarks", "status"),
  })).filter(h => h.eventTime);
  history.sort((a, b) => new Date(b.eventTime).getTime() - new Date(a.eventTime).getTime());

  return {
    awbNumber:     awb,
    status,
    courierName:   pick(shipDetail, "courier_name") || undefined,
    deliveredDate: pick(shipDetail, "delivered_date") || null,
    rtoInitiateDate: null,
    history,
  };
}

function digits10(phone: string) {
  return phone.replace(/\D/g, "").slice(-10);
}
