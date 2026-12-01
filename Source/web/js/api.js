/** Tầng gọi API giao tiếp với Backend Python (có timeout, bắt mất kết nối và escape HTML). */

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Yêu cầu quá thời gian chờ (timeout). Vui lòng thử lại.");
    }
    throw new Error("Mất kết nối tới máy chủ Python cục bộ (kiểm tra 2_Chay_Chuong_Trinh.bat đang chạy).");
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson(url, options = {}, timeoutMs = 15000) {
  const resp = await fetchWithTimeout(url, options, timeoutMs);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msgs = Array.isArray(data.errors) ? data.errors : [data.detail || `Lỗi máy chủ HTTP ${resp.status}`];
    const err = new Error(msgs.join(" · "));
    err.errors = msgs;
    throw err;
  }
  return data;
}

export function fetchConfig() {
  return requestJson("/api/config");
}

export function fetchSampleOrders() {
  return requestJson("/api/orders/sample");
}

export function fetchLargeOrders() {
  return requestJson("/api/orders/large");
}

export function runScaleBenchmark(payload) {
  return requestJson(
    "/api/benchmark/scale",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    35000
  );
}

export function generateOrders(n, peakHour, seed) {
  return requestJson("/api/orders/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ n, peak_hour: peakHour, seed }),
  });
}

export async function uploadOrdersFile(file) {
  const form = new FormData();
  form.append("file", file);
  return requestJson("/api/orders/upload", { method: "POST", body: form });
}

export function saveOrdersCsv(orders) {
  return requestJson("/api/orders/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ orders }),
  });
}

export function solveSchedule(payload) {
  return requestJson("/api/solve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchMapRoutes(payload) {
  return requestJson("/api/map/routes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function searchAddressOrGmaps(query, limit = 6) {
  const qs = new URLSearchParams({ q: String(query || ""), limit: String(limit) });
  return requestJson(`/api/geocode/search?${qs.toString()}`, {}, 10000);
}

export function reverseGeocodeCoord(lat, lon) {
  const qs = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  return requestJson(`/api/geocode/reverse?${qs.toString()}`, {}, 8000);
}

export function parseGoogleMapsUrlApi(url) {
  return requestJson(
    "/api/geocode/parse-gmaps",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    },
    10000
  );
}

export async function downloadExcelSchedule(payload) {
  const resp = await fetchWithTimeout(
    "/api/export/excel",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    20000
  );
  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    const msg = Array.isArray(errData.errors) ? errData.errors.join(" · ") : "Không xuất được file Excel.";
    throw new Error(msg);
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Lich_Trinh_Shipper_TPHCM.xlsx";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadTextCsv(filename, csvText) {
  const blob = new Blob(["\uFEFF" + csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function getThemeColors() {
  const cs = getComputedStyle(document.documentElement);
  const get = (v, fb) => (cs.getPropertyValue(v) || "").trim() || fb;
  return {
    bg: get("--bg", "#F5F5F7"),
    card: get("--card", "#FFFFFF"),
    sidebar: get("--sidebar-solid", "#FAFAFC"),
    fg: get("--fg", "#1D1D1F"),
    muted: get("--muted", "#6E6E73"),
    border: get("--border", "#E5E5EA"),
    primary: get("--primary", "#0071E3"),
    success: get("--success", "#16A34A"),
    warning: get("--warning", "#D97706"),
    error: get("--error", "#DC2626"),
    chart1: get("--chart-1", "#3B82F6"),
  };
}
