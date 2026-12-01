/** Tab 2: Live Map TP.HCM tích hợp Google Maps JS API thật (Phương án B) + dự phòng Vector Canvas offline. */

import { escapeHtml, fetchMapRoutes, getThemeColors } from "./api.js";

const MAP_BOUNDS = { minLat: 10.712, maxLat: 10.848, minLon: 106.592, maxLon: 106.758 };
const HCM_DISTRICTS = [
  { name: "Quận 1", lat: 10.7756, lon: 106.7004 }, { name: "Quận 3", lat: 10.7843, lon: 106.6844 },
  { name: "Quận 5", lat: 10.7559, lon: 106.6673 }, { name: "Quận 7", lat: 10.7340, lon: 106.7218 },
  { name: "Quận 10", lat: 10.7725, lon: 106.6678 }, { name: "Quận 11", lat: 10.7639, lon: 106.6474 },
  { name: "Bình Thạnh", lat: 10.8038, lon: 106.7091 }, { name: "Phú Nhuận", lat: 10.7992, lon: 106.6803 },
  { name: "Tân Bình", lat: 10.8014, lon: 106.6526 }, { name: "Tân Phú", lat: 10.7901, lon: 106.6281 },
  { name: "Gò Vấp", lat: 10.8387, lon: 106.6653 }, { name: "Bình Tân", lat: 10.7652, lon: 106.6038 },
  { name: "Thủ Đức", lat: 10.8260, lon: 106.7310 }, { name: "Quận 4", lat: 10.7578, lon: 106.7013 },
];

const APPLE_LIGHT_GMAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#f5f5f7" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#52525b" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#ffffff" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#e5e7eb" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#cfe2f3" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#dff0d8" }] },
];

let gmapsLoadPromise = null;
let loadedKey = "";

function loadGoogleMapsSdk(apiKey) {
  if (window.google?.maps && loadedKey === apiKey) {
    return Promise.resolve(window.google.maps);
  }
  if (gmapsLoadPromise && loadedKey === apiKey) return gmapsLoadPromise;

  loadedKey = apiKey;
  gmapsLoadPromise = new Promise((resolve, reject) => {
    const old = document.getElementById("gmaps-sdk-script");
    if (old) old.remove();
    const cbName = "__initGmapsCb_" + Date.now();
    const timer = setTimeout(() => {
      delete window[cbName];
      gmapsLoadPromise = null;
      reject(new Error("Quá thời gian tải Google Maps (có thể đang mất kết nối Internet) — đã chuyển sang Bản đồ Vector TP.HCM."));
    }, 6000);
    window[cbName] = () => {
      clearTimeout(timer);
      delete window[cbName];
      resolve(window.google.maps);
    };
    const script = document.createElement("script");
    script.id = "gmaps-sdk-script";
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&language=vi&region=VN&callback=${cbName}`;
    script.onerror = () => {
      clearTimeout(timer);
      delete window[cbName];
      gmapsLoadPromise = null;
      reject(new Error("Không tải được Google Maps JS API (mất mạng hoặc lỗi API Key) — đã chuyển sang Bản đồ Vector TP.HCM."));
    };
    document.head.appendChild(script);
  });
  return gmapsLoadPromise;
}

export function createMapView(state, onSelectCoord) {
  const gmapDiv = document.getElementById("googleMapDiv");
  const canvas = document.getElementById("mapCanvas");
  const container = document.getElementById("mapContainer");
  const tooltip = document.getElementById("mapTooltip");
  const banner = document.getElementById("mapAuthBanner");
  const subtitle = document.getElementById("mapSubtitle");
  const filterSel = document.getElementById("mapShipperFilter");
  const styleSel = document.getElementById("mapStyleSelect");
  const routeCheck = document.getElementById("mapCurvedRouteCheck");
  const gmapsLink = document.getElementById("openGmapsDirLink");

  let routesData = [];
  let hoveredOrderIdx = -1;
  let clickedLatLon = null;
  let refreshSeq = 0;

  // Google Maps live objects
  let gmap = null;
  let gmapInfo = null;
  let gmapOverlays = [];
  let gmapClickMarker = null;
  let gmapAuthFailed = false;

  window.gm_authFailure = () => {
    gmapAuthFailed = true;
    banner.innerHTML = "<b>Google Maps API Key chưa hợp lệ hoặc chưa bật Billing/Maps JS API.</b> Đã tự chuyển sang bản đồ vector TP.HCM dự phòng.";
    banner.classList.remove("hidden");
    showCanvasMode();
    drawCanvas();
  };

  function showGoogleMode() {
    gmapDiv.classList.remove("hidden");
    canvas.classList.add("hidden");
    styleSel.disabled = false;
    subtitle.textContent = "Google Maps TP.HCM trực tuyến · Click trực tiếp lên bản đồ để chọn tọa độ thêm đơn";
  }

  function showCanvasMode() {
    gmapDiv.classList.add("hidden");
    canvas.classList.remove("hidden");
    styleSel.disabled = true;
    subtitle.textContent = "Bản đồ Vector TP.HCM (Dự phòng khi chưa nhập Google API Key hoặc Offline) · Click để chọn tọa độ";
  }

  function latLonToXY(lat, lon, w, h) {
    const pad = 26;
    return [
      pad + ((lon - MAP_BOUNDS.minLon) / (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon)) * (w - pad * 2),
      h - pad - ((lat - MAP_BOUNDS.minLat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * (h - pad * 2),
    ];
  }

  function xyToLatLon(x, y, w, h) {
    const pad = 26;
    return {
      lat: +Math.max(MAP_BOUNDS.minLat, Math.min(MAP_BOUNDS.maxLat, MAP_BOUNDS.minLat + ((h - pad - y) / (h - pad * 2)) * (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat))).toFixed(5),
      lon: +Math.max(MAP_BOUNDS.minLon, Math.min(MAP_BOUNDS.maxLon, MAP_BOUNDS.minLon + ((x - pad) / (w - pad * 2)) * (MAP_BOUNDS.maxLon - MAP_BOUNDS.minLon))).toFixed(5),
    };
  }

  function makeSvgPinIcon(label, bgColor) {
    const width = Math.max(44, label.length * 8 + 14);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="26"><rect x="1" y="1" width="${width - 2}" height="24" rx="12" fill="${bgColor}" stroke="#ffffff" stroke-width="2"/><text x="${width / 2}" y="17" text-anchor="middle" fill="#ffffff" font-family="Arial,sans-serif" font-size="11" font-weight="700">${label}</text></svg>`;
    return {
      url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
      scaledSize: new window.google.maps.Size(width, 26),
      anchor: new window.google.maps.Point(width / 2, 13),
    };
  }

  function renderGoogleMap() {
    if (!gmap || !window.google?.maps) return;
    gmapOverlays.forEach(o => o.setMap(null));
    gmapOverlays = [];

    const styleChoice = styleSel.value;
    gmap.setMapTypeId(styleChoice === "hybrid" ? "hybrid" : "roadmap");
    gmap.setOptions({ styles: styleChoice === "apple" ? APPLE_LIGHT_GMAP_STYLE : null });

    const bounds = new window.google.maps.LatLngBounds();
    let hasPoints = false;

    routesData.forEach(group => {
      const color = group.color;
      group.legs.forEach(leg => {
        const path = leg.path.map(pt => ({ lat: pt[0], lng: pt[1] }));
        const poly = new window.google.maps.Polyline({
          path,
          geodesic: true,
          strokeColor: color,
          strokeOpacity: 0.88,
          strokeWeight: 4,
          icons: [{
            icon: {
              path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
              scale: 2.5,
              fillColor: color,
              fillOpacity: 1,
              strokeWeight: 0,
            },
            offset: "55%",
          }],
          map: gmap,
        });
        poly.addListener("click", ev => {
          gmapInfo.setContent(`<div style="font-size:12px;"><b>Shipper ${group.shipper_id}</b><br>${leg.from_id} → ${leg.to_id} · <b>${leg.dist_km} km</b> (${leg.source})</div>`);
          gmapInfo.setPosition(ev.latLng);
          gmapInfo.open(gmap);
        });
        gmapOverlays.push(poly);
      });

      group.stops.forEach(stop => {
        hasPoints = true;
        const pos = { lat: stop.lat, lng: stop.lon };
        bounds.extend(pos);
        const marker = new window.google.maps.Marker({
          position: pos,
          map: gmap,
          icon: makeSvgPinIcon(stop.label, color),
          title: `${stop.id} (${stop.time})`,
        });
        marker.addListener("click", () => {
          gmapInfo.setContent(
            `<div style="font-size:12px;line-height:1.45;">` +
            `<div style="font-weight:700;color:${color};">Shipper ${group.shipper_id} · Chặng ${stop.step} (${stop.id})</div>` +
            `<div>${stop.address}</div><div style="font-family:monospace;margin-top:3px;">${stop.time}</div></div>`
          );
          gmapInfo.open(gmap, marker);
        });
        gmapOverlays.push(marker);
      });
    });

    if (hasPoints) gmap.fitBounds(bounds, 44);
  }

  function drawCanvas() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h || canvas.classList.contains("hidden")) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const theme = getThemeColors();
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";

    ctx.fillStyle = theme.sidebar;
    ctx.fillRect(0, 0, w, h);

    // Coordinate grid
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 0.6;
    ctx.globalAlpha = 0.35;
    for (let lat = 10.72; lat <= 10.84; lat += 0.02) {
      const [, y] = latLonToXY(lat, MAP_BOUNDS.minLon, w, h);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    for (let lon = 106.60; lon <= 106.75; lon += 0.025) {
      const [x] = latLonToXY(MAP_BOUNDS.minLat, lon, w, h);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Saigon River
    const river = [[10.848,106.710],[10.832,106.716],[10.818,106.732],[10.805,106.738],[10.793,106.726],[10.781,106.711],[10.770,106.707],[10.758,106.718],[10.745,106.734],[10.728,106.742],[10.712,106.748]];
    ctx.beginPath();
    river.forEach(([lat, lon], i) => {
      const [x, y] = latLonToXY(lat, lon, w, h);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.22)" : "rgba(59, 130, 246, 0.24)";
    ctx.lineWidth = 14; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();

    // Arterial roads
    const arterials = [
      [[10.741,106.613],[10.765,106.645],[10.775,106.698],[10.805,106.726],[10.835,106.745]],
      [[10.838,106.665],[10.815,106.665],[10.795,106.685],[10.772,106.698],[10.734,106.715]],
      [[10.802,106.618],[10.795,106.655],[10.785,106.685],[10.776,106.705]],
    ];
    ctx.strokeStyle = theme.border; ctx.lineWidth = 2; ctx.globalAlpha = 0.5;
    arterials.forEach(road => {
      ctx.beginPath();
      road.forEach(([lat, lon], i) => {
        const [x, y] = latLonToXY(lat, lon, w, h);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });

    // District labels
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = theme.muted;
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    HCM_DISTRICTS.forEach(d => {
      const [x, y] = latLonToXY(d.lat, d.lon, w, h);
      ctx.fillText(d.name, x, y + 17);
    });
    ctx.globalAlpha = 1;

    // Polylines
    routesData.forEach(group => {
      const hex = group.color;
      group.legs.forEach((leg, k) => {
        const pts = leg.path.map(p => latLonToXY(p[0], p[1], w, h));
        if (pts.length < 2) return;
        ctx.beginPath();
        if (pts.length === 2 && routeCheck.checked) {
          const [x1, y1] = pts[0], [x2, y2] = pts[1];
          const bend = ((k + group.shipper_id) % 2 === 0 ? 1 : -1) * 16;
          const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
          const cx = (x1 + x2) / 2 - (dy / len) * bend, cy = (y1 + y2) / 2 + (dx / len) * bend;
          ctx.moveTo(x1, y1); ctx.quadraticCurveTo(cx, cy, x2, y2); ctx.setLineDash([]);
        } else {
          pts.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
          ctx.setLineDash(pts.length === 2 ? [6, 5] : []);
        }
        ctx.strokeStyle = hex;
        ctx.lineWidth = filterSel.value === "ALL" ? 2.6 : 3.6;
        ctx.globalAlpha = 0.85;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      });
    });

    // Badges
    routesData.forEach(group => {
      const hex = group.color;
      group.stops.forEach(st => {
        const [x, y] = latLonToXY(st.lat, st.lon, w, h);
        const bw = Math.max(38, st.label.length * 7 + 12), bh = 22;
        if (hoveredOrderIdx === st.idx) {
          ctx.beginPath(); ctx.roundRect(x - bw / 2 - 3, y - bh / 2 - 3, bw + 6, bh + 6, 14);
          ctx.strokeStyle = theme.fg; ctx.lineWidth = 2; ctx.stroke();
        }
        ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, 11);
        ctx.fillStyle = hex; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
        ctx.fillStyle = "#FFFFFF";
        ctx.font = "700 11px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(st.label, x, y + 0.5);
      });
    });

    if (clickedLatLon) {
      const [tx, ty] = latLonToXY(clickedLatLon.lat, clickedLatLon.lon, w, h);
      ctx.beginPath(); ctx.arc(tx, ty, 10, 0, Math.PI * 2);
      ctx.strokeStyle = theme.primary; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(tx, ty, 4, 0, Math.PI * 2);
      ctx.fillStyle = theme.primary; ctx.fill();
    }
  }

  function syncFilterOptions() {
    const prev = filterSel.value || "ALL";
    const k = state.result ? state.result.num_shippers : 0;
    let html = `<option value="ALL">Tất cả Shipper (${k})</option>`;
    for (let i = 1; i <= k; i++) html += `<option value="${i}">Shipper ${i}</option>`;
    filterSel.innerHTML = html;
    filterSel.value = prev !== "ALL" && Number(prev) <= k ? prev : "ALL";
  }

  async function refresh() {
    if (!state.result) return;
    const mySeq = ++refreshSeq;
    syncFilterOptions();
    const chosenShipper = filterSel.value;
    try {
      const resp = await fetchMapRoutes({
        orders: state.result.orders,
        colors: state.result.colors,
        selected_shipper: chosenShipper,
        draw_routes: routeCheck.checked,
        api_key: state.apiKey,
      });
      if (mySeq !== refreshSeq) return;
      routesData = resp.routes || [];
      if (routesData.length > 0) {
        gmapsLink.href = routesData[0].google_maps_url || "https://www.google.com/maps";
        gmapsLink.textContent = `Google Maps (S${routesData[0].shipper_id}) ↗`;
      }
    } catch {
      if (mySeq !== refreshSeq) return;
      routesData = [];
    }

    const key = (state.apiKey || "").trim();
    if (key && !gmapAuthFailed) {
      banner.classList.add("hidden");
      try {
        await loadGoogleMapsSdk(key);
        showGoogleMode();
        if (!gmap) {
          gmap = new window.google.maps.Map(gmapDiv, {
            center: { lat: 10.7769, lng: 106.7009 },
            zoom: 12,
            streetViewControl: false,
            mapTypeControl: false,
            fullscreenControl: true,
          });
          gmapInfo = new window.google.maps.InfoWindow();
          gmap.addListener("click", ev => {
            const pt = { lat: +ev.latLng.lat().toFixed(5), lon: +ev.latLng.lng().toFixed(5) };
            clickedLatLon = pt;
            if (gmapClickMarker) gmapClickMarker.setMap(null);
            gmapClickMarker = new window.google.maps.Marker({ position: ev.latLng, map: gmap });
            onSelectCoord(pt);
          });
        }
        renderGoogleMap();
        return;
      } catch (err) {
        banner.textContent = err.message;
        banner.classList.remove("hidden");
      }
    }
    showCanvasMode();
    drawCanvas();
  }

  // Canvas fallback mouse interactions
  canvas.addEventListener("mousemove", e => {
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    let found = null;
    for (const g of routesData) {
      for (const st of g.stops) {
        const [x, y] = latLonToXY(st.lat, st.lon, r.width, r.height);
        if (Math.abs(mx - x) <= 22 && Math.abs(my - y) <= 14) {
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
      tooltip.style.left = `${Math.min(r.width - 230, mx + 12)}px`;
      tooltip.style.top = `${Math.max(8, my - 12)}px`;
      tooltip.classList.remove("hidden");
    } else {
      tooltip.classList.add("hidden");
    }
  });
  canvas.addEventListener("mouseleave", () => {
    hoveredOrderIdx = -1;
    tooltip.classList.add("hidden");
    drawCanvas();
  });
  canvas.addEventListener("click", e => {
    const r = canvas.getBoundingClientRect();
    clickedLatLon = xyToLatLon(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    onSelectCoord(clickedLatLon);
    drawCanvas();
  });

  filterSel.addEventListener("change", refresh);
  routeCheck.addEventListener("change", refresh);
  styleSel.addEventListener("change", () => { if (gmap) renderGoogleMap(); });

  return {
    refresh,
    drawCanvas,
    resetAuthFlag: () => { gmapAuthFailed = false; },
    getClickedCoord: () => clickedLatLon,
  };
}
