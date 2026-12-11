/** Tab 2: Bản đồ TP.HCM 2 cột (Desktop) · 1 chế độ Tối giản (Leaflet Carto Positron/Dark + OSRM) · Nhập đơn 3-trong-1 + Dự phòng Vector Offline. */

import {
  escapeHtml,
  fetchMapRoutes,
  getThemeColors,
  reverseGeocodeCoord,
  searchAddressOrGmaps,
} from "./api.js?v=3";

const HCM_CENTER = [10.7769, 106.6820];
const DEPOT_HCMUE = {
  id: "DHSP",
  name: "ĐH Sư phạm TP.HCM",
  address: "280 An Dương Vương, Quận 5, TP.HCM",
  lat: 10.7613,
  lon: 106.6822,
};
const MAP_BOUNDS = { minLat: 10.714, maxLat: 10.844, minLon: 106.596, maxLon: 106.752 };

// Bản đồ nền Tối giản Esri World Gray Canvas (Miễn phí 100%, 0 API Key, 0 watermark)
const TILE_LIGHT_BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const TILE_LIGHT_REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const TILE_DARK_BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const TILE_DARK_REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const TILE_ATTR = 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> · Routes &copy; <a href="https://project-osrm.org/" target="_blank" rel="noopener">OSRM</a>';

// Hình học tối giản TP.HCM cho chế độ dự phòng Offline (khi mất Wi-Fi không tải được tile)
const SAIGON_RIVER = [
  [10.848, 106.706], [10.838, 106.712], [10.826, 106.719], [10.816, 106.733],
  [10.805, 106.737], [10.797, 106.727], [10.789, 106.723], [10.781, 106.712],
  [10.772, 106.707], [10.762, 106.712], [10.754, 106.725], [10.742, 106.738],
  [10.728, 106.744], [10.712, 106.748],
];
const CANALS = [
  [[10.789, 106.708], [10.788, 106.695], [10.793, 106.682], [10.792, 106.666], [10.784, 106.654]],
  [[10.768, 106.707], [10.759, 106.694], [10.751, 106.678], [10.747, 106.658], [10.741, 106.635]],
  [[10.752, 106.719], [10.746, 106.702], [10.744, 106.684]],
];
const PARKS = [
  { lat: 10.7745, lon: 106.6925, rx: 0.0045, ry: 0.0030 },
  { lat: 10.7882, lon: 106.7055, rx: 0.0055, ry: 0.0042 },
  { lat: 10.8125, lon: 106.6765, rx: 0.0062, ry: 0.0052 },
  { lat: 10.7662, lon: 106.6368, rx: 0.0058, ry: 0.0045 },
  { lat: 10.7315, lon: 106.7245, rx: 0.0095, ry: 0.0060 },
  { lat: 10.7720, lon: 106.7200, rx: 0.0110, ry: 0.0085 },
];
const HIGHWAYS = [
  [[10.840, 106.748], [10.812, 106.731], [10.799, 106.721], [10.785, 106.701], [10.773, 106.688]],
  [[10.834, 106.745], [10.824, 106.718], [10.817, 106.692], [10.815, 106.666]],
  [[10.739, 106.602], [10.748, 106.645], [10.754, 106.678], [10.766, 106.703], [10.774, 106.725]],
  [[10.722, 106.618], [10.727, 106.665], [10.731, 106.706], [10.736, 106.742]],
  [[10.838, 106.625], [10.810, 106.635], [10.798, 106.655], [10.788, 106.672], [10.774, 106.695]],
  [[10.842, 106.662], [10.818, 106.665], [10.798, 106.678], [10.776, 106.696], [10.748, 106.704], [10.718, 106.706]],
];
const SECONDARY_ROADS = [
  [[10.805, 106.612], [10.801, 106.648], [10.799, 106.685], [10.800, 106.716]],
  [[10.776, 106.620], [10.771, 106.658], [10.768, 106.692], [10.777, 106.705]],
  [[10.765, 106.604], [10.762, 106.638], [10.755, 106.670], [10.757, 106.702]],
  [[10.828, 106.688], [10.804, 106.708], [10.783, 106.707], [10.762, 106.712]],
];
const HCM_DISTRICTS = [
  { name: "QUẬN 1", lat: 10.774, lon: 106.698, major: true },
  { name: "BÌNH THẠNH", lat: 10.806, lon: 106.709, major: true },
  { name: "THỦ ĐỨC", lat: 10.830, lon: 106.732, major: true },
  { name: "QUẬN 7", lat: 10.735, lon: 106.718, major: true },
  { name: "TÂN BÌNH", lat: 10.806, lon: 106.652, major: false },
  { name: "QUẬN 10", lat: 10.773, lon: 106.668, major: false },
  { name: "QUẬN 11", lat: 10.763, lon: 106.647, major: false },
  { name: "TÂN PHÚ", lat: 10.793, lon: 106.626, major: false },
  { name: "BÌNH TÂN", lat: 10.754, lon: 106.609, major: false },
  { name: "PHÚ NHUẬN", lat: 10.798, lon: 106.681, major: false },
  { name: "GÒ VẤP", lat: 10.835, lon: 106.666, major: false },
  { name: "QUẬN 5", lat: 10.755, lon: 106.668, major: false },
];

function isDarkTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function ensureKempeMapStyles() {
  if (document.getElementById("tv2-kempe-map-styles")) return;
  const style = document.createElement("style");
  style.id = "tv2-kempe-map-styles";
  style.textContent = `
    .map-balance-summary {
      padding: 10px 12px;
      margin-bottom: 10px;
      border-radius: 12px;
      background: rgba(248, 250, 252, 0.92);
      border: 1px solid rgba(148, 163, 184, 0.28);
      font-size: 12px;
      line-height: 1.45;
    }
    [data-theme="dark"] .map-balance-summary {
      background: rgba(30, 41, 59, 0.72);
      border-color: rgba(148, 163, 184, 0.2);
    }
    .map-balance-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .map-balance-row + .map-balance-row {
      margin-top: 4px;
    }
    .map-balance-val {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 650;
    }
    .kempe-delta-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      background: rgba(22, 163, 74, 0.14);
      color: #15803d;
      font-size: 10.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    [data-theme="dark"] .kempe-delta-pill {
      background: rgba(34, 197, 94, 0.2);
      color: #4ade80;
    }
    .kempe-move-tag {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      margin-left: 6px;
      padding: 1px 6px;
      border-radius: 6px;
      background: rgba(37, 99, 235, 0.12);
      color: #1d4ed8;
      border: 1px solid rgba(37, 99, 235, 0.26);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1px;
      vertical-align: middle;
      white-space: nowrap;
    }
    [data-theme="dark"] .kempe-move-tag {
      background: rgba(59, 130, 246, 0.2);
      color: #93c5fd;
      border-color: rgba(96, 165, 250, 0.32);
    }
  `;
  document.head.appendChild(style);
}

function normalizeShipperNum(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.trunc(raw);
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/^s/i, "");
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) return Math.trunc(num);
  }
  return null;
}

function buildKempeTransferLookup(solveResult) {
  const transferMap = new Map();
  if (!solveResult) return transferMap;

  const kempeOn = Boolean(
    solveResult.kempe_enabled ??
    solveResult.use_kempe ??
    (Array.isArray(solveResult.kempe_steps) && solveResult.kempe_steps.length > 0)
  );
  if (!kempeOn) return transferMap;

  const orders = Array.isArray(solveResult.orders) ? solveResult.orders : [];
  const steps = Array.isArray(solveResult.kempe_steps) ? solveResult.kempe_steps : [];

  const recordTransfer = (orderId, rawFrom, rawTo) => {
    if (!orderId) return;
    const fromId = normalizeShipperNum(rawFrom);
    const toId = normalizeShipperNum(rawTo);
    if (!fromId || !toId) return;

    const existing = transferMap.get(orderId);
    const originShipper = existing ? existing.from : fromId;
    if (originShipper !== toId) {
      transferMap.set(orderId, { from: originShipper, to: toId });
    } else {
      transferMap.delete(orderId);
    }
  };

  for (const step of steps) {
    if (!step || typeof step !== "object") continue;

    if (Array.isArray(step.moved_orders) && step.moved_orders.length > 0) {
      for (const item of step.moved_orders) {
        const oid = item.order_id ?? item.id;
        recordTransfer(
          oid,
          item.from_shipper ?? step.from_shipper,
          item.to_shipper ?? step.to_shipper
        );
      }
      continue;
    }

    if (Array.isArray(step.moved_order_ids) && step.moved_order_ids.length > 0) {
      for (const oid of step.moved_order_ids) {
        recordTransfer(oid, step.from_shipper, step.to_shipper);
      }
      continue;
    }

    const nodeList = step.chain_nodes ?? step.chain_node_indices ?? [];
    if (Array.isArray(nodeList) && nodeList.length > 0) {
      for (const idx of nodeList) {
        const ord = orders[idx];
        const oid = ord?.id ?? ord?.order_id;
        recordTransfer(oid, step.from_shipper, step.to_shipper);
      }
    }
  }

  return transferMap;
}

function buildFallbackGoogleMapsUrl(stops, depot) {
  if (!Array.isArray(stops) || !stops.length) return "https://www.google.com/maps";
  const d = depot || DEPOT_HCMUE;
  const origin = `${Number(d.lat).toFixed(6)},${Number(d.lon).toFixed(6)}`;
  const dest = `${Number(stops[stops.length - 1].lat).toFixed(6)},${Number(stops[stops.length - 1].lon).toFixed(6)}`;
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination: dest,
    travelmode: "driving",
  });
  if (stops.length >= 2) {
    const waypoints = stops
      .slice(0, -1)
      .slice(0, 9)
      .map(s => `${Number(s.lat).toFixed(6)},${Number(s.lon).toFixed(6)}`)
      .join("|");
    params.set("waypoints", waypoints);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function looksLikeGmapsOrCoords(text) {
  const low = String(text || "").trim().toLowerCase();
  if (!low) return false;
  if (low.includes("google.com/maps") || low.includes("maps.google.") || low.includes("maps.app.goo.gl") || low.includes("goo.gl/maps")) {
    return true;
  }
  return /^\s*-?\d+(?:\.\d+)?\s*[,;\s]\s*-?\d+(?:\.\d+)?\s*$/.test(low);
}

function parseGmapsOrCoordsClient(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return null;

  // 1. Tọa độ thô "lat, lon"
  const rawMatch = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (rawMatch) {
    const lat = Number(rawMatch[1]), lon = Number(rawMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { lat: +lat.toFixed(5), lon: +lon.toFixed(5), name: "", mode: "coords" };
    }
  }

  // 2. Link Google Maps đầy đủ
  const low = text.toLowerCase();
  if (!low.includes("google.com/maps") && !low.includes("maps.google.")) return null;

  let lat = null, lon = null;
  const pinMatches = [...text.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  if (pinMatches.length > 0) {
    const last = pinMatches[pinMatches.length - 1];
    lat = Number(last[1]); lon = Number(last[2]);
  }
  if (lat === null) {
    const atM = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(text);
    if (atM) { lat = Number(atM[1]); lon = Number(atM[2]); }
  }
  if (lat === null) {
    const qM = /[?&](?:q|ll|query|destination|center)=(-?\d+\.\d+)(?:%2C|,)\+?(-?\d+\.\d+)/i.exec(text);
    if (qM) { lat = Number(qM[1]); lon = Number(qM[2]); }
  }
  if (lat === null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }

  let name = "";
  const placeM = /\/maps\/place\/([^/@?]+)/.exec(text);
  if (placeM) {
    try {
      const decoded = decodeURIComponent(placeM[1].replace(/\+/g, " ")).trim();
      if (!/^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(decoded) && !/^\d+°/.test(decoded)) {
        name = decoded;
      }
    } catch { /* bỏ qua nếu chuỗi encode lỗi */ }
  }
  return { lat: +lat.toFixed(5), lon: +lon.toFixed(5), name, mode: "gmaps_url" };
}

export function createMapView(state, onSelectCoord) {
  ensureKempeMapStyles();

  const container = document.getElementById("mapContainer");
  const leafletDiv = document.getElementById("leafletMapDiv");
  const canvas = document.getElementById("mapCanvas");
  const tooltip = document.getElementById("mapTooltip");
  const banner = document.getElementById("mapAuthBanner");
  const modePill = document.getElementById("mapModePill");
  const routeCheck = document.getElementById("mapCurvedRouteCheck");
  const shipperList = document.getElementById("mapShipperList");

  const searchInput = document.getElementById("mapPlaceSearch");
  const searchDropdown = document.getElementById("mapSearchResults");
  const coordInput = document.getElementById("clickedCoordInput");
  const addrInput = document.getElementById("addOrderAddr");
  const clearPinBtn = document.getElementById("clearMapPinBtn");
  const addMsg = document.getElementById("addOrderMsg");

  let depotInfo = { ...DEPOT_HCMUE };
  let allRoutesData = [];
  let selectedShipper = "ALL"; // "ALL" | number
  let highlightedStopId = null;
  let hoveredOrderIdx = -1;
  let clickedLatLon = null;
  let addrWasAutoFilled = true;
  let refreshSeq = 0;
  let reverseSeq = 0;
  let searchTimer = null;
  let searchSeq = 0;

  // Leaflet state
  let lmap = null;
  let tileLayer = null;
  let routeLayerGroup = null;
  let markerLayerGroup = null;
  let clickMarker = null;
  let leafletMarkerByStopId = new Map();
  let useOfflineCanvas = false;
  let tileLoadedOnce = false;
  let tileErrorCount = 0;

  // Offline Canvas camera state
  const cam = { zoom: 1.0, cx: 106.674, cy: 10.779 };
  let isPanning = false, panMoved = false, panLastX = 0, panLastY = 0;

  function showInlineNote(text, type = "ok") {
    if (!addMsg) return;
    addMsg.className = `inline-msg ${type}`;
    addMsg.textContent = text;
    if (type === "ok") {
      setTimeout(() => {
        if (addMsg.textContent === text) addMsg.classList.add("hidden");
      }, 2600);
    }
  }

  function updateModePill() {
    if (!modePill) return;
    const osrmActive = allRoutesData.some(g => g.legs.some(l => l.source === "OSRM"));
    const routingLabel = routeCheck.checked ? (osrmActive ? "OSRM" : "Haversine") : "Đường thẳng";
    if (useOfflineCanvas) {
      modePill.textContent = `Bản đồ Tối giản (Offline) · ${routingLabel}`;
    } else {
      modePill.textContent = `Bản đồ Tối giản · ${routingLabel}`;
    }
  }

  function switchToOfflineCanvas(reason = "") {
    useOfflineCanvas = true;
    leafletDiv.classList.add("hidden");
    canvas.classList.remove("hidden");
    if (reason) {
      banner.textContent = reason;
      banner.classList.remove("hidden");
    }
    updateModePill();
    drawCanvas();
  }

  function switchToLeaflet() {
    useOfflineCanvas = false;
    leafletDiv.classList.remove("hidden");
    canvas.classList.add("hidden");
    banner.classList.add("hidden");
    updateModePill();
  }

  function buildTileLayer() {
    const dark = isDarkTheme();
    const baseUrl = dark ? TILE_DARK_BASE : TILE_LIGHT_BASE;
    const refUrl = dark ? TILE_DARK_REF : TILE_LIGHT_REF;

    const baseLayer = window.L.tileLayer(baseUrl, {
      maxNativeZoom: 16,
      maxZoom: 19,
      zIndex: 1,
      attribution: TILE_ATTR,
    });
    const refLayer = window.L.tileLayer(refUrl, {
      maxNativeZoom: 16,
      maxZoom: 19,
      zIndex: 2,
      opacity: 0.92,
    });

    baseLayer.on("tileload", () => {
      tileLoadedOnce = true;
      tileErrorCount = 0;
      if (useOfflineCanvas) switchToLeaflet();
    });
    baseLayer.on("tileerror", () => {
      tileErrorCount++;
      if (!tileLoadedOnce && tileErrorCount >= 4 && !useOfflineCanvas) {
        switchToOfflineCanvas("Không tải được bản đồ trực tuyến (đang Offline) — tự chuyển sang Bản đồ Tối giản dự phòng.");
      }
    });
    return window.L.layerGroup([baseLayer, refLayer]);
  }

  function ensureLeaflet() {
    if (typeof window.L === "undefined") {
      switchToOfflineCanvas("Đang dùng Bản đồ Vector Tối giản TP.HCM.");
      return false;
    }
    if (!lmap) {
      lmap = window.L.map(leafletDiv, {
        center: HCM_CENTER,
        zoom: 12,
        zoomControl: false,
        attributionControl: true,
        preferCanvas: false,
      });
      tileLayer = buildTileLayer().addTo(lmap);
      routeLayerGroup = window.L.layerGroup().addTo(lmap);
      markerLayerGroup = window.L.layerGroup().addTo(lmap);

      lmap.on("click", ev => {
        const pt = { lat: +ev.latlng.lat.toFixed(5), lon: +ev.latlng.lng.toFixed(5) };
        handleMapPick(pt, true);
      });
    }
    return true;
  }

  function makeDepotIcon() {
    return window.L.divIcon({
      className: "leaflet-depot-wrap",
      html: `<div style="display:inline-flex;flex-direction:column;align-items:center;filter:drop-shadow(0 3px 8px rgba(0,0,0,0.34));">
        <div style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;background:#111827;color:#FBBF24;border:2px solid #FBBF24;font:700 11px/1 -apple-system,BlinkMacSystemFont,sans-serif;white-space:nowrap;letter-spacing:0.2px;">
          <span>🏫</span><span>ĐHSP</span>
        </div>
        <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:6px solid #FBBF24;margin-top:-1px;"></div>
      </div>`,
      iconSize: [76, 32],
      iconAnchor: [38, 30],
    });
  }

  function makePillIcon(label, color, isDimmed, isFocused) {
    const cls = `leaflet-pill-pin${isDimmed ? " dimmed" : ""}${isFocused ? " focused" : ""}`;
    return window.L.divIcon({
      className: "leaflet-pill-wrap",
      html: `<div class="${cls}" style="--pin-color:${color};"><span>${escapeHtml(label)}</span><i></i></div>`,
      iconSize: [48, 28],
      iconAnchor: [24, 26],
    });
  }

  function makeArrowIcon(angleDeg, color, isDimmed) {
    return window.L.divIcon({
      className: "leaflet-arrow-wrap",
      html: `<svg width="16" height="16" viewBox="0 0 16 16" style="transform:rotate(${angleDeg}deg);opacity:${isDimmed ? 0.16 : 0.95};filter:drop-shadow(0 1px 1.5px rgba(0,0,0,0.35));"><polygon points="15,8 3,2.5 6.2,8 3,13.5" fill="${color}" stroke="#ffffff" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
  }

  function makeTargetIcon() {
    return window.L.divIcon({
      className: "leaflet-target-wrap",
      html: `<div class="leaflet-target-pin"><span class="pulse"></span><span class="core"></span></div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  }

  function syncClickMarker(fly = false) {
    if (lmap && window.L) {
      if (clickMarker) {
        lmap.removeLayer(clickMarker);
        clickMarker = null;
      }
      if (clickedLatLon) {
        clickMarker = window.L.marker([clickedLatLon.lat, clickedLatLon.lon], {
          icon: makeTargetIcon(),
          zIndexOffset: 900,
          interactive: false,
        }).addTo(lmap);
        if (fly && !useOfflineCanvas) {
          lmap.flyTo([clickedLatLon.lat, clickedLatLon.lon], Math.max(lmap.getZoom(), 15), { duration: 0.6 });
        }
      }
    }
    if (useOfflineCanvas) {
      if (fly && clickedLatLon) {
        cam.cx = clickedLatLon.lon;
        cam.cy = clickedLatLon.lat;
        cam.zoom = Math.max(cam.zoom, 1.8);
      }
      drawCanvas();
    }
  }

  async function handleMapPick(pt, shouldReverse = true, explicitAddr = null) {
    if (!coordInput && !addrInput) return;
    clickedLatLon = { lat: +Number(pt.lat).toFixed(5), lon: +Number(pt.lon).toFixed(5) };
    if (clearPinBtn) clearPinBtn.classList.remove("hidden");
    if (typeof onSelectCoord === "function") onSelectCoord(clickedLatLon);
    syncClickMarker(Boolean(explicitAddr));

    if (!addrInput) return;
    if (explicitAddr) {
      addrInput.value = explicitAddr;
      addrWasAutoFilled = true;
      return;
    }
    if (shouldReverse) {
      const myRev = ++reverseSeq;
      const canOverwrite = !addrInput.value.trim() || addrWasAutoFilled;
      if (canOverwrite) addrInput.placeholder = "Đang gợi ý tên đường…";
      try {
        const rev = await reverseGeocodeCoord(clickedLatLon.lat, clickedLatLon.lon);
        if (myRev !== reverseSeq) return;
        if (canOverwrite && rev?.address) {
          addrInput.value = rev.address;
          addrWasAutoFilled = true;
        }
      } catch {
        // Bỏ qua im lặng nếu mất kết nối backend
      } finally {
        if (myRev === reverseSeq) addrInput.placeholder = "Địa chỉ giao (tự gợi ý khi click bản đồ)";
      }
    }
  }

  function clearClickedPin() {
    clickedLatLon = null;
    if (coordInput) coordInput.value = "";
    if (clearPinBtn) clearPinBtn.classList.add("hidden");
    syncClickMarker(false);
  }

  function renderLeafletData(shouldFitBounds = false) {
    if (!lmap || !window.L || useOfflineCanvas) return;
    routeLayerGroup.clearLayers();
    markerLayerGroup.clearLayers();
    leafletMarkerByStopId.clear();

    const dark = isDarkTheme();
    const caseColor = dark ? "#0F131B" : "#FFFFFF";
    const boundsPts = [[depotInfo.lat, depotInfo.lon]];

    // Ghim kho xuất phát cố định ĐH Sư phạm TP.HCM tại 280 An Dương Vương, Q5
    const depotMarker = window.L.marker([depotInfo.lat, depotInfo.lon], {
      icon: makeDepotIcon(),
      zIndexOffset: 650,
    }).addTo(markerLayerGroup);

    depotMarker.bindTooltip(
      `<div style="font-weight:700;color:#D97706;">🏫 Kho xuất phát · ${escapeHtml(depotInfo.name)} (${escapeHtml(depotInfo.id)})</div>` +
      `<div>${escapeHtml(depotInfo.address)}</div>` +
      `<div class="mono muted">${Number(depotInfo.lat).toFixed(4)}, ${Number(depotInfo.lon).toFixed(4)} · Xuất phát mọi Shipper</div>`,
      { direction: "top", offset: [0, -26], className: "leaflet-apple-tip" }
    );

    allRoutesData.forEach(group => {
      const isDimmed = selectedShipper !== "ALL" && selectedShipper !== group.shipper_id;
      const isSelected = selectedShipper === group.shipper_id;

      // 1. Vẽ tuyến xuất phát từ ĐH Sư phạm TP.HCM -> Sx·1 -> Sx·2... + mũi tên chỉ hướng
      group.legs.forEach(leg => {
        const pts = leg.path.map(p => [p[0], p[1]]);
        if (pts.length < 2) return;
        const isStraight = pts.length === 2 && !routeCheck.checked;

        window.L.polyline(pts, {
          color: caseColor,
          weight: isSelected ? 8 : 6.5,
          opacity: isDimmed ? 0.14 : 0.92,
          dashArray: isStraight ? "7 6" : null,
          lineCap: "round",
          lineJoin: "round",
          interactive: false,
        }).addTo(routeLayerGroup);

        const inner = window.L.polyline(pts, {
          color: group.color,
          weight: isSelected ? 4.5 : 3.4,
          opacity: isDimmed ? 0.16 : 0.94,
          dashArray: isStraight ? "7 6" : null,
          lineCap: "round",
          lineJoin: "round",
        }).addTo(routeLayerGroup);

        const fromLabel = leg.is_depot ? `${depotInfo.name}` : escapeHtml(leg.from_id);
        const departExtra = leg.is_depot && leg.depart_time
          ? `<br><span class="mono">Rời trường dự kiến: ${escapeHtml(leg.depart_time)}</span>`
          : "";
        inner.bindTooltip(
          `<b>Shipper ${group.shipper_id}</b> · ${fromLabel} → ${escapeHtml(leg.to_id)}<br><b>${leg.dist_km} km</b> (~${leg.travel_min}p · ${escapeHtml(leg.source)})${departExtra}`,
          { sticky: true, className: "leaflet-apple-tip" }
        );

        const mid = Math.floor((pts.length - 1) / 2);
        const p1 = pts[mid], p2 = pts[mid + 1];
        const midLat = (p1[0] + p2[0]) / 2;
        const midLon = (p1[1] + p2[1]) / 2;
        const angle = (Math.atan2(-(p2[0] - p1[0]), p2[1] - p1[1]) * 180) / Math.PI;
        window.L.marker([midLat, midLon], {
          icon: makeArrowIcon(angle, group.color, isDimmed),
          interactive: false,
          zIndexOffset: isDimmed ? -200 : 120,
        }).addTo(routeLayerGroup);
      });

      // 2. Pill Markers cho các điểm giao hàng
      group.stops.forEach(st => {
        if (selectedShipper === "ALL" || isSelected) {
          boundsPts.push([st.lat, st.lon]);
        }
        const isFocused = highlightedStopId === st.id;
        const marker = window.L.marker([st.lat, st.lon], {
          icon: makePillIcon(st.label, group.color, isDimmed, isFocused),
          zIndexOffset: isFocused ? 700 : (isSelected ? 400 : (isDimmed ? -100 : 200)),
        }).addTo(markerLayerGroup);

        const prevName = st.step === 1 ? depotInfo.name : `Chặng ${st.step - 1}`;
        const legText = `<div class="muted">Từ ${escapeHtml(prevName)}: ${st.leg_km} km (~${st.travel_min}p · ${escapeHtml(st.leg_source)})</div>`;
        marker.bindTooltip(
          `<div style="font-weight:650;color:${group.color};">${escapeHtml(st.id)} · Shipper ${group.shipper_id} (Chặng ${st.step})</div>` +
          `<div>${escapeHtml(st.address)}</div>` +
          `<div class="mono">${escapeHtml(st.time)}</div>${legText}`,
          { direction: "top", offset: [0, -22], className: "leaflet-apple-tip" }
        );

        marker.on("click", ev => {
          window.L.DomEvent.stopPropagation(ev);
          selectShipper(selectedShipper === group.shipper_id ? "ALL" : group.shipper_id, true);
        });

        leafletMarkerByStopId.set(st.id, { marker, st, group });
      });
    });

    if (shouldFitBounds && boundsPts.length > 0) {
      const bounds = window.L.latLngBounds(boundsPts);
      lmap.fitBounds(bounds, { padding: [46, 46], maxZoom: 15, animate: true });
    }
    syncClickMarker(false);
  }

  function updateMarkerFocus(stopId) {
    highlightedStopId = stopId;
    if (useOfflineCanvas) {
      drawCanvas();
      return;
    }
    leafletMarkerByStopId.forEach(({ marker, st, group }) => {
      const isDimmed = selectedShipper !== "ALL" && selectedShipper !== group.shipper_id;
      const isFocused = highlightedStopId === st.id;
      marker.setIcon(makePillIcon(st.label, group.color, isDimmed, isFocused));
      marker.setZIndexOffset(isFocused ? 750 : (selectedShipper === group.shipper_id ? 400 : (isDimmed ? -100 : 200)));
    });
  }

  // ==================== BALANCE SUMMARY & RIGHT INSPECTOR PANEL ====================
  function renderBalanceSummaryBar() {
    if (!allRoutesData.length) return "";

    const solveRes = state.result || {};
    const after = solveRes.balance_after || solveRes.balance_metrics || solveRes.balance || null;
    const before = solveRes.balance_before || null;
    const kempeOn = Boolean(
      solveRes.kempe_enabled ??
      solveRes.use_kempe ??
      state.kempeEnabled ??
      (Array.isArray(solveRes.kempe_steps) && solveRes.kempe_steps.length > 0)
    );

    const ordersArr =
      Array.isArray(after?.orders_per_shipper) && after.orders_per_shipper.length
        ? after.orders_per_shipper.map(Number)
        : allRoutesData.map(g => (g.stops || []).length);

    const kmsArr =
      Array.isArray(after?.km_per_shipper) && after.km_per_shipper.length
        ? after.km_per_shipper.map(Number)
        : allRoutesData.map(g => Number(g.total_km || 0));

    const minOrders = ordersArr.length ? Math.min(...ordersArr) : 0;
    const maxOrders = ordersArr.length ? Math.max(...ordersArr) : 0;
    const minKm = kmsArr.length ? Math.min(...kmsArr).toFixed(1) : "0.0";
    const maxKm = kmsArr.length ? Math.max(...kmsArr).toFixed(1) : "0.0";

    let orderDeltaHtml = "";
    let kmDeltaHtml = "";

    if (kempeOn && before) {
      const beforeOrderSpread =
        before.order_spread ??
        (Array.isArray(before.orders_per_shipper) && before.orders_per_shipper.length
          ? Math.max(...before.orders_per_shipper) - Math.min(...before.orders_per_shipper)
          : 0);
      const afterOrderSpread = after?.order_spread ?? (maxOrders - minOrders);
      const orderDiff = beforeOrderSpread - afterOrderSpread;

      const beforeKmSpread =
        before.km_spread ??
        (Array.isArray(before.km_per_shipper) && before.km_per_shipper.length
          ? Math.max(...before.km_per_shipper) - Math.min(...before.km_per_shipper)
          : 0);
      const afterKmSpread = after?.km_spread ?? (Number(maxKm) - Number(minKm));
      const kmDiff = +(beforeKmSpread - afterKmSpread).toFixed(1);

      if (orderDiff > 0) {
        orderDeltaHtml = `<span class="kempe-delta-pill" title="Giảm chênh lệch số đơn nhờ Kempe">-${orderDiff} đơn</span>`;
      }
      if (kmDiff > 0) {
        kmDeltaHtml = `<span class="kempe-delta-pill" title="Giảm chênh lệch quãng đường nhờ Kempe">-${kmDiff} km</span>`;
      }
    }

    return `
      <div class="map-balance-summary">
        <div class="map-balance-row">
          <span class="muted">Đơn:</span>
          <span class="map-balance-val mono">${minOrders}–${maxOrders}${orderDeltaHtml}</span>
        </div>
        <div class="map-balance-row">
          <span class="muted">Quãng đường:</span>
          <span class="map-balance-val mono">${minKm}–${maxKm} km${kmDeltaHtml}</span>
        </div>
      </div>
    `;
  }

  function renderInspectorList() {
    if (!shipperList) return;
    if (!allRoutesData.length) {
      shipperList.innerHTML = `<div class="muted" style="padding:12px;">Chưa có dữ liệu lộ trình.</div>`;
      return;
    }

    const summaryHtml = renderBalanceSummaryBar();
    const kempeTransferMap = buildKempeTransferLookup(state.result);

    const cardsHtml = allRoutesData.map(group => {
      const active = selectedShipper === group.shipper_id;
      const gmapsUrl = group.google_maps_url || buildFallbackGoogleMapsUrl(group.stops, depotInfo);

      const stopsHtml = active
        ? `<div class="sp-map-stops">
            ${group.stops.map(st => {
              const movedInfo = kempeTransferMap.get(st.id);
              const targetSid = movedInfo ? (movedInfo.to || group.shipper_id) : null;
              const kempeTag = movedInfo
                ? `<span class="kempe-move-tag" title="Điều chuyển bằng Kempe Chain Swap">Kempe · S${movedInfo.from} → S${targetSid}</span>`
                : "";
              return `
                <div class="sp-map-stop" data-stop-id="${escapeHtml(st.id)}">
                  <div class="sp-stop-top">
                    <span style="font-weight:600;">#${st.step} ${escapeHtml(st.id)}${kempeTag}</span>
                    <span class="mono muted">${escapeHtml(st.time)}</span>
                  </div>
                  <div class="sp-stop-addr">${escapeHtml(st.address)}</div>
                  <div class="sp-stop-leg muted">↓ ${st.leg_km} km (~${st.travel_min}p · ${escapeHtml(st.leg_source)})</div>
                </div>
              `;
            }).join("")}
            <a href="${escapeHtml(gmapsUrl)}" target="_blank" rel="noopener" class="sp-gmaps-cta">
              Mở chỉ đường Shipper ${group.shipper_id} trên Google Maps ↗
            </a>
          </div>`
        : "";

      return `
        <div class="sp-map-card${active ? " active" : ""}" data-sid="${group.shipper_id}">
          <div class="sp-map-head">
            <div class="shift-left">
              <span class="color-dot" style="background:${group.color};"></span>
              <span style="font-weight:650;">Shipper ${group.shipper_id}</span>
              <span class="sp-count-pill">${group.stops.length} đơn</span>
            </div>
            <span class="mono muted">${group.total_km} km</span>
          </div>
          <div class="sp-map-meta muted">
            <span class="mono">${escapeHtml(group.window || "")}</span>
            <span>~${group.total_travel_min}p chạy</span>
          </div>
          ${stopsHtml}
        </div>
      `;
    }).join("");

    shipperList.innerHTML = summaryHtml + cardsHtml;

    shipperList.querySelectorAll(".sp-map-card").forEach(card => {
      card.addEventListener("click", ev => {
        if (ev.target.closest("a")) return;
        const sid = Number(card.dataset.sid);
        selectShipper(selectedShipper === sid ? "ALL" : sid, true);
      });
    });

    shipperList.querySelectorAll(".sp-map-stop[data-stop-id]").forEach(row => {
      row.addEventListener("mouseenter", () => updateMarkerFocus(row.dataset.stopId));
      row.addEventListener("mouseleave", () => updateMarkerFocus(null));
    });
  }

  function fitOfflineCanvasToSelection() {
    if (selectedShipper === "ALL") {
      cam.zoom = 1.0; cam.cx = 106.674; cam.cy = 10.779;
      return;
    }
    const target = allRoutesData.find(g => g.shipper_id === selectedShipper);
    if (!target || !target.stops.length) return;
    const lats = [depotInfo.lat, ...target.stops.map(s => s.lat)];
    const lons = [depotInfo.lon, ...target.stops.map(s => s.lon)];
    const minLa = Math.min(...lats), maxLa = Math.max(...lats);
    const minLo = Math.min(...lons), maxLo = Math.max(...lons);
    cam.cx = (minLo + maxLo) / 2;
    cam.cy = (minLa + maxLa) / 2;
    const dLat = Math.max(0.032, (maxLa - minLa) * 1.9);
    const dLon = Math.max(0.044, (maxLo - minLo) * 1.8);
    cam.zoom = Math.max(1.15, Math.min(2.6, Math.min((MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat) / dLat, (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon) / dLon)));
  }

  function selectShipper(sid, shouldFit = true) {
    selectedShipper = sid;
    renderInspectorList();
    if (useOfflineCanvas) {
      if (shouldFit) fitOfflineCanvasToSelection();
      drawCanvas();
    } else {
      renderLeafletData(shouldFit);
    }
  }

  // ==================== OFFLINE MINIMALIST VECTOR CANVAS FALLBACK ====================
  function latLonToXY(lat, lon, w, h) {
    const spanLon = (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon) / cam.zoom;
    const spanLat = (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat) / cam.zoom;
    return [
      w / 2 + ((lon - cam.cx) / spanLon) * w,
      h / 2 - ((lat - cam.cy) / spanLat) * h,
    ];
  }

  function xyToLatLon(x, y, w, h) {
    const spanLon = (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon) / cam.zoom;
    const spanLat = (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat) / cam.zoom;
    return {
      lat: +(cam.cy - ((y - h / 2) / h) * spanLat).toFixed(5),
      lon: +(cam.cx + ((x - w / 2) / w) * spanLon).toFixed(5),
    };
  }

  function drawPoly(ctx, pts, w, h) {
    ctx.beginPath();
    pts.forEach(([lat, lon], i) => {
      const [x, y] = latLonToXY(lat, lon, w, h);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, size) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.75, -size * 0.65);
    ctx.lineTo(-size * 0.4, 0);
    ctx.lineTo(-size * 0.75, size * 0.65);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function drawCanvas() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h || canvas.classList.contains("hidden")) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dark = isDarkTheme();
    const theme = getThemeColors();
    const pal = dark
      ? {
          land: "#131720", grid: "rgba(120,140,170,0.08)", park: "#182823", water: "#0B1E33",
          waterEdge: "#122E4D", roadCase: "#1B2230", roadCore: "#283244", hwyCore: "#364359",
          district: "#8B95A8", halo: "rgba(19,23,32,0.88)", routeCase: "#0E121A",
        }
      : {
          land: "#F7F8FA", grid: "rgba(160,170,185,0.16)", park: "#E6EFE8", water: "#D1E2F2",
          waterEdge: "#BBD2E8", roadCase: "#E1E5EB", roadCore: "#FFFFFF", hwyCore: "#FFFFFF",
          district: "#7B828E", halo: "rgba(255,255,255,0.92)", routeCase: "#FFFFFF",
        };

    ctx.fillStyle = pal.land;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 0.7;
    for (let lat = 10.70; lat <= 10.86; lat += 0.01) {
      const [, y] = latLonToXY(lat, MAP_BOUNDS.minLon, w, h);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    for (let lon = 106.58; lon <= 106.77; lon += 0.012) {
      const [x] = latLonToXY(MAP_BOUNDS.minLat, lon, w, h);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }

    PARKS.forEach(p => {
      const [cx, cy] = latLonToXY(p.lat, p.lon, w, h);
      const [rxPt] = latLonToXY(p.lat, p.lon + p.rx, w, h);
      const [, ryPt] = latLonToXY(p.lat + p.ry, p.lon, w, h);
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.abs(rxPt - cx), Math.abs(cy - ryPt), -0.25, 0, Math.PI * 2);
      ctx.fillStyle = pal.park;
      ctx.fill();
    });

    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = pal.waterEdge; ctx.lineWidth = 15 * Math.pow(cam.zoom, 0.7); drawPoly(ctx, SAIGON_RIVER, w, h);
    ctx.strokeStyle = pal.water; ctx.lineWidth = 12 * Math.pow(cam.zoom, 0.7); drawPoly(ctx, SAIGON_RIVER, w, h);
    CANALS.forEach(c => { ctx.strokeStyle = pal.water; ctx.lineWidth = 3.5 * Math.pow(cam.zoom, 0.6); drawPoly(ctx, c, w, h); });

    SECONDARY_ROADS.forEach(r => {
      ctx.strokeStyle = pal.roadCase; ctx.lineWidth = 3.2; drawPoly(ctx, r, w, h);
      ctx.strokeStyle = pal.roadCore; ctx.lineWidth = 1.8; drawPoly(ctx, r, w, h);
    });
    HIGHWAYS.forEach(r => {
      ctx.strokeStyle = pal.roadCase; ctx.lineWidth = 5.0; drawPoly(ctx, r, w, h);
      ctx.strokeStyle = pal.hwyCore; ctx.lineWidth = 3.0; drawPoly(ctx, r, w, h);
    });

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    HCM_DISTRICTS.forEach(d => {
      const [x, y] = latLonToXY(d.lat, d.lon, w, h);
      ctx.font = `${d.major ? "700" : "600"} ${d.major ? 10.5 : 9.5}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.lineWidth = 3; ctx.strokeStyle = pal.halo; ctx.strokeText(d.name, x, y);
      ctx.fillStyle = pal.district; ctx.fillText(d.name, x, y);
    });

    // Routes (bao gồm chặng 0 từ ĐH Sư phạm TP.HCM -> Sx·1 -> Sx·2...)
    allRoutesData.forEach(group => {
      const isDimmed = selectedShipper !== "ALL" && selectedShipper !== group.shipper_id;
      const isSel = selectedShipper === group.shipper_id;
      ctx.save();
      ctx.globalAlpha = isDimmed ? 0.14 : 0.94;
      group.legs.forEach(leg => {
        const pts = leg.path.map(p => latLonToXY(p[0], p[1], w, h));
        if (pts.length < 2) return;
        const dashed = pts.length === 2 && !routeCheck.checked;
        ctx.setLineDash(dashed ? [6, 5] : []);
        ctx.strokeStyle = pal.routeCase; ctx.lineWidth = isSel ? 7.5 : 6;
        ctx.beginPath(); pts.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)); ctx.stroke();

        ctx.strokeStyle = group.color; ctx.lineWidth = isSel ? 4.2 : 3.2;
        ctx.beginPath(); pts.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)); ctx.stroke();
        ctx.setLineDash([]);

        const mid = Math.floor((pts.length - 1) / 2);
        drawArrow(ctx, pts[mid][0], pts[mid][1], pts[mid + 1][0], pts[mid + 1][1], pal.routeCase, 7.5);
        drawArrow(ctx, pts[mid][0], pts[mid][1], pts[mid + 1][0], pts[mid + 1][1], group.color, 5.2);
      });
      ctx.restore();
    });

    // Pill Markers
    allRoutesData.forEach(group => {
      const isDimmed = selectedShipper !== "ALL" && selectedShipper !== group.shipper_id;
      group.stops.forEach(st => {
        const [x, y] = latLonToXY(st.lat, st.lon, w, h);
        const bw = Math.max(40, st.label.length * 7 + 12), bh = 22;
        const isFocus = hoveredOrderIdx === st.idx || highlightedStopId === st.id;
        ctx.save();
        ctx.globalAlpha = isDimmed ? 0.2 : 1;
        if (isFocus) {
          ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2);
          ctx.fillStyle = group.color; ctx.globalAlpha = 0.26; ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.moveTo(x - 5, y + bh / 2 - 2); ctx.lineTo(x + 5, y + bh / 2 - 2); ctx.lineTo(x, y + bh / 2 + 5);
        ctx.closePath(); ctx.fillStyle = "#FFFFFF"; ctx.fill();

        ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 11);
        ctx.fillStyle = group.color; ctx.fill();
        ctx.lineWidth = isFocus ? 2.6 : 1.8; ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "700 11px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(st.label, x, y + 0.5);
        ctx.restore();
      });
    });

    // Ghim kho xuất phát cố định ĐHSP (nổi bật trên mọi tuyến)
    {
      const [dx, dy] = latLonToXY(depotInfo.lat, depotInfo.lon, w, h);
      const dw = 68, dh = 24;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(dx - 5, dy + dh / 2 - 1); ctx.lineTo(dx + 5, dy + dh / 2 - 1); ctx.lineTo(dx, dy + dh / 2 + 6);
      ctx.closePath(); ctx.fillStyle = "#FBBF24"; ctx.fill();

      ctx.beginPath(); ctx.roundRect(dx - dw / 2, dy - dh / 2, dw, dh, 12);
      ctx.fillStyle = "#111827"; ctx.fill();
      ctx.lineWidth = 2.2; ctx.strokeStyle = "#FBBF24"; ctx.stroke();
      ctx.fillStyle = "#FBBF24";
      ctx.font = "700 11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🏫 ĐHSP", dx, dy + 0.5);
      ctx.restore();
    }

    if (clickedLatLon) {
      const [tx, ty] = latLonToXY(clickedLatLon.lat, clickedLatLon.lon, w, h);
      ctx.beginPath(); ctx.arc(tx, ty, 11, 0, Math.PI * 2);
      ctx.strokeStyle = theme.primary; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(tx, ty, 5, 0, Math.PI * 2);
      ctx.fillStyle = theme.primary; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
    }
  }

  // ==================== 3-IN-1 SEARCH & GOOGLE MAPS LINK PASTE ====================
  function hideDropdown() {
    searchDropdown.classList.add("hidden");
  }

  function applyPlaceCandidate(item, noteText = "") {
    hideDropdown();
    searchInput.value = item.name || item.address;
    handleMapPick({ lat: item.lat, lon: item.lon }, false, item.address || item.name);
    if (noteText) showInlineNote(noteText, "ok");
  }

  function renderSearchDropdown(items) {
    if (!items.length) {
      searchDropdown.innerHTML = `<div class="search-empty muted">Không tìm thấy địa điểm tại TP.HCM. Thử dán link Google Maps hoặc click trực tiếp bản đồ.</div>`;
      searchDropdown.classList.remove("hidden");
      return;
    }
    searchDropdown.innerHTML = items.map((it, idx) => `
      <button type="button" class="search-item" data-idx="${idx}">
        <div class="search-item-top">
          <span class="search-item-name">${escapeHtml(it.name || it.address)}</span>
          <span class="search-item-src">${escapeHtml(it.source || "TP.HCM")}</span>
        </div>
        <div class="search-item-addr muted">${escapeHtml(it.address || "")}</div>
      </button>
    `).join("");
    searchDropdown.classList.remove("hidden");

    searchDropdown.querySelectorAll(".search-item").forEach(btn => {
      btn.addEventListener("click", () => {
        const chosen = items[Number(btn.dataset.idx)];
        if (chosen) applyPlaceCandidate(chosen, `Đã chọn: ${chosen.name || chosen.address}`);
      });
    });
  }

  async function runPlaceSearch(query, autoSelectFirst = false) {
    const q = String(query || "").trim();
    if (!q) {
      hideDropdown();
      return;
    }

    const instant = parseGmapsOrCoordsClient(q);
    if (instant) {
      hideDropdown();
      if (instant.name) {
        handleMapPick({ lat: instant.lat, lon: instant.lon }, false, instant.name);
        showInlineNote(`Đã bóc từ Google Maps: ${instant.name}`, "ok");
      } else {
        handleMapPick({ lat: instant.lat, lon: instant.lon }, true, null);
        syncClickMarker(true);
        showInlineNote(
          instant.mode === "gmaps_url" ? "Đã bóc tọa độ từ link Google Maps!" : "Đã định vị theo tọa độ!",
          "ok"
        );
      }
      return;
    }

    const mySeq = ++searchSeq;
    try {
      const resp = await searchAddressOrGmaps(q, 6);
      if (mySeq !== searchSeq) return;
      const items = resp.items || [];
      if (autoSelectFirst && items.length > 0) {
        const tag = resp.mode === "gmaps_url" ? "Đã bóc tọa độ từ link Google Maps!" : `Đã định vị: ${items[0].name}`;
        applyPlaceCandidate(items[0], tag);
      } else {
        renderSearchDropdown(items);
      }
    } catch (err) {
      if (mySeq !== searchSeq) return;
      hideDropdown();
      showInlineNote(err.message || "Không thể tìm địa chỉ.", "err");
    }
  }

  if (searchInput && searchDropdown) {
    searchInput.addEventListener("input", () => {
      const val = searchInput.value.trim();
      if (searchTimer) clearTimeout(searchTimer);
      if (!val) {
        hideDropdown();
        return;
      }
      if (looksLikeGmapsOrCoords(val)) {
        runPlaceSearch(val, true);
        return;
      }
      searchTimer = setTimeout(() => runPlaceSearch(val, false), 220);
    });

    searchInput.addEventListener("paste", () => {
      setTimeout(() => {
        const val = searchInput.value.trim();
        if (looksLikeGmapsOrCoords(val)) {
          runPlaceSearch(val, true);
        }
      }, 30);
    });

    searchInput.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        runPlaceSearch(searchInput.value, true);
      } else if (e.key === "Escape") {
        hideDropdown();
      }
    });

    document.addEventListener("click", e => {
      if (!e.target.closest(".search-wrap")) hideDropdown();
    });
  }

  if (addrInput) {
    addrInput.addEventListener("input", () => {
      addrWasAutoFilled = false;
    });
  }

  if (clearPinBtn) {
    clearPinBtn.addEventListener("click", clearClickedPin);
  }

  // ==================== REFRESH & THEME SYNC ====================
  async function refresh(shouldFitBounds = true) {
    if (!state.result) return;
    const mySeq = ++refreshSeq;

    if (!useOfflineCanvas) ensureLeaflet();
    if (lmap && !useOfflineCanvas) {
      setTimeout(() => lmap && lmap.invalidateSize(), 40);
    }

    const k = state.result.num_shippers || 0;
    if (selectedShipper !== "ALL" && selectedShipper > k) {
      selectedShipper = "ALL";
    }

    try {
      const resp = await fetchMapRoutes({
        orders: state.result.orders,
        colors: state.result.colors,
        selected_shipper: "ALL",
        draw_routes: routeCheck.checked,
        speed_kmh: state.speedKmh,
      });
      if (mySeq !== refreshSeq) return;
      if (resp.depot) depotInfo = { ...DEPOT_HCMUE, ...resp.depot };
      allRoutesData = resp.routes || [];
    } catch {
      if (mySeq !== refreshSeq) return;
      allRoutesData = [];
    }

    updateModePill();
    renderInspectorList();
    if (useOfflineCanvas) {
      if (shouldFitBounds) fitOfflineCanvasToSelection();
      drawCanvas();
    } else {
      renderLeafletData(shouldFitBounds);
    }
  }

  function syncTheme() {
    if (lmap && window.L) {
      if (tileLayer) lmap.removeLayer(tileLayer);
      tileErrorCount = 0;
      tileLayer = buildTileLayer().addTo(lmap);
      if (!useOfflineCanvas) renderLeafletData(false);
    }
    if (useOfflineCanvas) drawCanvas();
  }

  function resize() {
    if (lmap && !useOfflineCanvas) lmap.invalidateSize();
    if (useOfflineCanvas) drawCanvas();
  }

  // ==================== CONTROLS & CANVAS INTERACTIONS ====================
  document.getElementById("mapZoomInBtn").addEventListener("click", () => {
    if (useOfflineCanvas) {
      cam.zoom = Math.min(3.5, cam.zoom * 1.28);
      drawCanvas();
    } else if (lmap) {
      lmap.zoomIn();
    }
  });
  document.getElementById("mapZoomOutBtn").addEventListener("click", () => {
    if (useOfflineCanvas) {
      cam.zoom = Math.max(0.85, cam.zoom * 0.78);
      drawCanvas();
    } else if (lmap) {
      lmap.zoomOut();
    }
  });
  document.getElementById("mapFitBtn").addEventListener("click", () => selectShipper("ALL", true));
  routeCheck.addEventListener("change", () => refresh(false));

  // Offline Canvas pan/zoom/hover/click
  canvas.addEventListener("pointerdown", e => {
    isPanning = true; panMoved = false;
    panLastX = e.clientX; panLastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    if (isPanning) {
      const dx = e.clientX - panLastX, dy = e.clientY - panLastY;
      if (Math.hypot(dx, dy) > 3) panMoved = true;
      panLastX = e.clientX; panLastY = e.clientY;
      const spanLon = (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon) / cam.zoom;
      const spanLat = (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat) / cam.zoom;
      cam.cx -= (dx / r.width) * spanLon;
      cam.cy += (dy / r.height) * spanLat;
      drawCanvas();
      return;
    }

    // Hover vào kho xuất phát ĐHSP
    const [dx, dy] = latLonToXY(depotInfo.lat, depotInfo.lon, r.width, r.height);
    if (Math.abs(mx - dx) <= 36 && Math.abs(my - dy) <= 16) {
      if (hoveredOrderIdx !== -1) { hoveredOrderIdx = -1; drawCanvas(); }
      tooltip.innerHTML = `<div style="font-weight:700;color:#D97706;">🏫 ${escapeHtml(depotInfo.name)} (${escapeHtml(depotInfo.id)})</div><div class="muted">${escapeHtml(depotInfo.address)}</div><div class="mono">Điểm xuất phát cố định</div>`;
      tooltip.style.left = `${Math.min(r.width - 236, mx + 12)}px`;
      tooltip.style.top = `${Math.max(8, my - 12)}px`;
      tooltip.classList.remove("hidden");
      return;
    }

    let found = null;
    for (const g of allRoutesData) {
      for (const st of g.stops) {
        const [x, y] = latLonToXY(st.lat, st.lon, r.width, r.height);
        if (Math.abs(mx - x) <= 23 && Math.abs(my - y) <= 15) {
          found = { ...st, shipper_id: g.shipper_id, color: g.color };
          break;
        }
      }
      if (found) break;
    }
    const nh = found ? found.idx : -1;
    if (nh !== hoveredOrderIdx) { hoveredOrderIdx = nh; drawCanvas(); }
    if (found) {
      tooltip.innerHTML = `<div style="font-weight:650;color:${found.color};">${escapeHtml(found.id)} · Shipper ${found.shipper_id} (Chặng ${found.step})</div><div class="muted">${escapeHtml(found.address)}</div><div class="mono">${escapeHtml(found.time)}</div>`;
      tooltip.style.left = `${Math.min(r.width - 236, mx + 12)}px`;
      tooltip.style.top = `${Math.max(8, my - 12)}px`;
      tooltip.classList.remove("hidden");
    } else {
      tooltip.classList.add("hidden");
    }
  });
  canvas.addEventListener("pointerup", e => {
    if (!isPanning) return;
    isPanning = false;
    if (!panMoved) {
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      for (const g of allRoutesData) {
        for (const st of g.stops) {
          const [x, y] = latLonToXY(st.lat, st.lon, r.width, r.height);
          if (Math.abs(mx - x) <= 23 && Math.abs(my - y) <= 15) {
            selectShipper(selectedShipper === g.shipper_id ? "ALL" : g.shipper_id, true);
            return;
          }
        }
      }
      const pt = xyToLatLon(mx, my, r.width, r.height);
      handleMapPick(pt, true);
    }
  });
  canvas.addEventListener("pointerleave", () => {
    hoveredOrderIdx = -1;
    tooltip.classList.add("hidden");
    drawCanvas();
  });
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    cam.zoom = Math.max(0.85, Math.min(3.5, cam.zoom * (e.deltaY < 0 ? 1.18 : 0.85)));
    drawCanvas();
  }, { passive: false });

  return {
    refresh,
    drawCanvas,
    syncTheme,
    resize,
    clearClickedPin,
    getClickedCoord: () => clickedLatLon,
  };
}