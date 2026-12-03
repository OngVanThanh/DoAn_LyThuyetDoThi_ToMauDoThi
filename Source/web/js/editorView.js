/** Tab 3: Trình chỉnh sửa bảng dữ liệu đơn hàng + Modal thêm dòng (Link Google Maps / Tìm địa chỉ / Bản đồ mini Leaflet). */

import {
  escapeHtml,
  parseGoogleMapsUrlApi,
  reverseGeocodeCoord,
  saveOrdersCsv,
  searchAddressOrGmaps,
} from "./api.js?v=3";

const HCM_CENTER = [10.7769, 106.6820];
const TILE_LIGHT_BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const TILE_LIGHT_REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const TILE_DARK_BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const TILE_DARK_REF = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const TILE_ATTR = 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>';

function isDarkTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function looksLikeGoogleMapsUrl(text) {
  const low = String(text || "").trim().toLowerCase();
  if (!low) return false;
  return (
    low.includes("google.com/maps") ||
    low.includes("maps.google.") ||
    low.includes("maps.app.goo.gl") ||
    low.includes("goo.gl/maps")
  );
}

function parseTimeToMin(str) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h === 24 && min === 0) return 1440;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function computeUniqueOrderId(rows, nextUniqueOrderId) {
  const used = new Set(rows.map(r => String(r.id || "").trim().toUpperCase()));
  let candidate = nextUniqueOrderId ? nextUniqueOrderId(rows) : `DH${String(rows.length + 1).padStart(2, "0")}`;
  let numMatch = /(\d+)$/.exec(candidate);
  let num = numMatch ? parseInt(numMatch[1], 10) : rows.length + 1;
  while (used.has(candidate.toUpperCase())) {
    num += 1;
    candidate = `DH${String(num).padStart(num >= 100 ? 3 : 2, "0")}`;
  }
  return candidate;
}

export function createEditorView(state, onApplyOrders, onResetSample, nextUniqueOrderId, onRowAdded) {
  const tbody = document.getElementById("dataEditorBody");
  const errBox = document.getElementById("editorErrorBox");

  // Modal elements
  const modalBackdrop = document.getElementById("addRowModalBackdrop");
  const idBadge = document.getElementById("addRowIdBadge");
  const searchInput = document.getElementById("addRowSearchInput");
  const parseBtn = document.getElementById("addRowParseBtn");
  const searchDropdown = document.getElementById("addRowSearchResults");
  const geocodeStatus = document.getElementById("addRowGeocodeStatus");
  const addrInput = document.getElementById("addRowAddrInput");
  const latInput = document.getElementById("addRowLatInput");
  const lonInput = document.getElementById("addRowLonInput");
  const startInput = document.getElementById("addRowStartInput");
  const endInput = document.getElementById("addRowEndInput");
  const modalError = document.getElementById("addRowModalError");
  const mapDiv = document.getElementById("editorPickerMap");
  const mapModeTag = document.getElementById("addRowMapModeTag");

  let pickerMap = null;
  let pickerTileLayer = null;
  let pickerMarker = null;
  let tileLoadedOnce = false;
  let tileErrorCount = 0;
  let addrWasAutoFilled = true;
  let searchTimer = null;
  let searchSeq = 0;
  let reverseSeq = 0;

  function showError(messages) {
    if (!messages || !messages.length) {
      errBox.classList.add("hidden");
      errBox.innerHTML = "";
      return;
    }
    errBox.innerHTML = `<b>Phát hiện ${messages.length} lỗi dữ liệu:</b> ` + messages.map(escapeHtml).join(" · ");
    errBox.classList.remove("hidden");
  }

  function showModalError(msg) {
    if (!msg) {
      modalError.classList.add("hidden");
      modalError.textContent = "";
      return;
    }
    modalError.textContent = msg;
    modalError.classList.remove("hidden");
  }

  function setGeocodeStatus(text, tone = "muted") {
    geocodeStatus.textContent = text;
    geocodeStatus.style.color =
      tone === "ok" ? "var(--success)" : tone === "err" ? "var(--error)" : "var(--muted)";
  }

  function hideDropdown() {
    searchDropdown.classList.add("hidden");
  }

  function render() {
    tbody.innerHTML = state.orders.map((o, idx) => `
      <tr data-row="${idx}">
        <td><input data-field="id" class="mono" value="${escapeHtml(o.id)}" /></td>
        <td><input data-field="address" value="${escapeHtml(o.address)}" /></td>
        <td><input data-field="start" class="mono" value="${escapeHtml(o.start)}" /></td>
        <td><input data-field="end" class="mono" value="${escapeHtml(o.end)}" /></td>
        <td><input data-field="lat" class="mono" value="${escapeHtml(o.lat)}" /></td>
        <td><input data-field="lon" class="mono" value="${escapeHtml(o.lon)}" /></td>
        <td class="center"><button type="button" data-del="${idx}" class="del-btn" title="Xóa dòng">×</button></td>
      </tr>`).join("");

    tbody.querySelectorAll("button[data-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (state.orders.length <= 1) {
          showError(["Cần giữ tối thiểu 1 đơn hàng trong danh sách."]);
          return;
        }
        state.orders = collectRows();
        state.orders.splice(Number(btn.dataset.del), 1);
        showError([]);
        render();
      });
    });
  }

  function collectRows() {
    return Array.from(tbody.querySelectorAll("tr")).map(tr => {
      const obj = {};
      tr.querySelectorAll("input[data-field]").forEach(inp => {
        obj[inp.dataset.field] = inp.value.trim();
      });
      return obj;
    });
  }

  // ==================== MINI LEAFLET PICKER MAP (ESRI GRAY CANVAS) ====================
  function makeTargetIcon() {
    return window.L.divIcon({
      className: "leaflet-target-wrap",
      html: `<div class="leaflet-target-pin"><span class="pulse"></span><span class="core"></span></div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  }

  function buildPickerTileLayer() {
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
      if (mapModeTag) mapModeTag.textContent = "Esri Gray Canvas";
    });
    baseLayer.on("tileerror", () => {
      tileErrorCount += 1;
      if (!tileLoadedOnce && tileErrorCount >= 4 && mapModeTag) {
        mapModeTag.textContent = "Offline (vẫn click thả ghim)";
      }
    });
    return window.L.layerGroup([baseLayer, refLayer]);
  }

  function ensurePickerMap() {
    if (typeof window.L === "undefined" || !mapDiv) {
      if (mapModeTag) mapModeTag.textContent = "Không tải được Leaflet";
      return false;
    }
    if (!pickerMap) {
      pickerMap = window.L.map(mapDiv, {
        center: HCM_CENTER,
        zoom: 12,
        zoomControl: true,
        attributionControl: true,
      });
      pickerTileLayer = buildPickerTileLayer().addTo(pickerMap);

      pickerMap.on("click", ev => {
        setPickedLocation(ev.latlng.lat, ev.latlng.lng, { shouldReverse: true, fly: false });
      });
    }
    return true;
  }

  function syncPickerPin(lat, lon, fly = false) {
    if (!pickerMap || !window.L) return;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      if (pickerMarker) {
        pickerMap.removeLayer(pickerMarker);
        pickerMarker = null;
      }
      return;
    }
    if (!pickerMarker) {
      pickerMarker = window.L.marker([lat, lon], {
        icon: makeTargetIcon(),
        draggable: true,
        zIndexOffset: 900,
      }).addTo(pickerMap);
      pickerMarker.on("dragend", () => {
        const pos = pickerMarker.getLatLng();
        setPickedLocation(pos.lat, pos.lng, { shouldReverse: true, fly: false });
      });
    } else {
      pickerMarker.setLatLng([lat, lon]);
    }
    if (fly) {
      pickerMap.flyTo([lat, lon], Math.max(pickerMap.getZoom(), 15), { duration: 0.55 });
    }
  }

  async function setPickedLocation(latRaw, lonRaw, opts = {}) {
    const { shouldReverse = true, explicitAddr = null, fly = false, statusMsg = "" } = opts;
    const lat = Number(latRaw);
    const lon = Number(lonRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const latStr = lat.toFixed(5);
    const lonStr = lon.toFixed(5);
    latInput.value = latStr;
    lonInput.value = lonStr;
    showModalError("");
    syncPickerPin(lat, lon, fly);

    if (explicitAddr) {
      addrInput.value = explicitAddr;
      addrWasAutoFilled = true;
      if (statusMsg) setGeocodeStatus(statusMsg, "ok");
      return;
    }

    if (shouldReverse) {
      const myRev = ++reverseSeq;
      const canOverwrite = !addrInput.value.trim() || addrWasAutoFilled;
      if (canOverwrite) addrInput.placeholder = "Đang gợi ý tên đường…";
      setGeocodeStatus("Đang gợi ý tên đường từ tọa độ bản đồ…", "muted");
      try {
        const rev = await reverseGeocodeCoord(latStr, lonStr);
        if (myRev !== reverseSeq) return;
        if (canOverwrite && rev?.address) {
          addrInput.value = rev.address;
          addrWasAutoFilled = true;
        }
        setGeocodeStatus(
          rev?.address ? `Gợi ý địa chỉ: ${rev.address}` : "Đã lấy tọa độ từ bản đồ mini.",
          "ok"
        );
      } catch {
        if (myRev === reverseSeq) {
          setGeocodeStatus("Đã lấy tọa độ từ bản đồ mini (chưa gợi ý được tên đường).", "muted");
        }
      } finally {
        if (myRev === reverseSeq) {
          addrInput.placeholder = "Tự gợi ý khi đọc link hoặc click bản đồ…";
        }
      }
    }
  }

  // ==================== WAY 1: GOOGLE MAPS LINK / ADDRESS SEARCH ====================
  function renderSearchDropdown(items) {
    if (!items.length) {
      searchDropdown.innerHTML = `<div class="search-empty muted">Không tìm thấy địa điểm TP.HCM. Hãy thử dán link Google Maps hoặc click trực tiếp lên bản đồ mini bên phải.</div>`;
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
        if (!chosen) return;
        hideDropdown();
        searchInput.value = chosen.name || chosen.address || "";
        setPickedLocation(chosen.lat, chosen.lon, {
          shouldReverse: false,
          explicitAddr: chosen.address || chosen.name,
          fly: true,
          statusMsg: `Đã chọn: ${chosen.name || chosen.address} (${chosen.source || "TP.HCM"})`,
        });
      });
    });
  }

  async function resolveSearchOrGmaps(rawQuery, autoPickFirst = false) {
    const q = String(rawQuery || "").trim();
    if (!q) {
      hideDropdown();
      return;
    }
    const mySeq = ++searchSeq;

    // Gọi trực tiếp /api/geocode/parse-gmaps khi người dùng dán link Google Maps (đầy đủ hoặc maps.app.goo.gl)
    if (looksLikeGoogleMapsUrl(q)) {
      hideDropdown();
      setGeocodeStatus("Đang giải mã tọa độ từ link Google Maps…", "muted");
      try {
        const parsed = await parseGoogleMapsUrlApi(q);
        if (mySeq !== searchSeq) return;
        setPickedLocation(parsed.lat, parsed.lon, {
          shouldReverse: false,
          explicitAddr: parsed.address || parsed.name,
          fly: true,
          statusMsg: `Đã lấy từ Google Maps: ${parsed.name || parsed.address}`,
        });
      } catch (err) {
        if (mySeq !== searchSeq) return;
        setGeocodeStatus(err.message || "Không đọc được tọa độ từ link Google Maps này.", "err");
      }
      return;
    }

    // Gọi trực tiếp /api/geocode/search cho tên địa điểm / địa chỉ TP.HCM / tọa độ thô
    try {
      const resp = await searchAddressOrGmaps(q, 6);
      if (mySeq !== searchSeq) return;
      const items = resp.items || [];
      if (autoPickFirst && items.length > 0) {
        const first = items[0];
        hideDropdown();
        setPickedLocation(first.lat, first.lon, {
          shouldReverse: false,
          explicitAddr: first.address || first.name,
          fly: true,
          statusMsg: `Đã định vị: ${first.name || first.address}`,
        });
      } else {
        renderSearchDropdown(items);
      }
    } catch (err) {
      if (mySeq !== searchSeq) return;
      hideDropdown();
      setGeocodeStatus(err.message || "Không tìm thấy địa chỉ.", "err");
    }
  }

  // ==================== MODAL OPEN / CLOSE / CONFIRM ====================
  function openAddRowModal() {
    const cur = collectRows();
    const nextId = computeUniqueOrderId(cur, nextUniqueOrderId);
    idBadge.textContent = nextId;
    searchInput.value = "";
    addrInput.value = "";
    latInput.value = "";
    lonInput.value = "";
    startInput.value = "09:00";
    endInput.value = "09:30";
    addrWasAutoFilled = true;
    hideDropdown();
    showModalError("");
    setGeocodeStatus(
      "Hỗ trợ link đầy đủ, link rút gọn maps.app.goo.gl, tọa độ lat, lon hoặc tên địa danh TP.HCM.",
      "muted"
    );

    modalBackdrop.classList.remove("hidden");
    const hasLeaflet = ensurePickerMap();
    if (hasLeaflet && pickerMap) {
      syncPickerPin(NaN, NaN, false);
      pickerMap.setView(HCM_CENTER, 12, { animate: false });
      requestAnimationFrame(() => pickerMap && pickerMap.invalidateSize());
      setTimeout(() => pickerMap && pickerMap.invalidateSize(), 80);
    }
    searchInput.focus();
  }

  function closeAddRowModal() {
    hideDropdown();
    modalBackdrop.classList.add("hidden");
  }

  function syncTheme() {
    if (pickerMap && window.L) {
      if (pickerTileLayer) pickerMap.removeLayer(pickerTileLayer);
      tileErrorCount = 0;
      pickerTileLayer = buildPickerTileLayer().addTo(pickerMap);
    }
  }

  function handleConfirmAddRow() {
    const cur = collectRows();
    const nextId = computeUniqueOrderId(cur, nextUniqueOrderId);
    const addr = addrInput.value.trim();
    const lat = Number(latInput.value.trim());
    const lon = Number(lonInput.value.trim());
    const start = startInput.value.trim();
    const end = endInput.value.trim();

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180 || !latInput.value.trim() || !lonInput.value.trim()) {
      showModalError("Vui lòng chọn địa điểm bằng Link Google Maps, tìm địa chỉ hoặc click lên bản đồ mini để lấy tọa độ Lat, Lon hợp lệ.");
      return;
    }
    if (!addr) {
      showModalError("Vui lòng nhập địa chỉ giao hàng.");
      addrInput.focus();
      return;
    }
    const sMin = parseTimeToMin(start);
    const eMin = parseTimeToMin(end);
    if (sMin === null || eMin === null) {
      showModalError("Giờ bắt đầu và kết thúc phải đúng định dạng HH:MM (ví dụ 09:00).");
      return;
    }
    if (sMin >= eMin) {
      showModalError(`Giờ bắt đầu (${start}) phải nhỏ hơn giờ kết thúc (${end}).`);
      return;
    }

    const newRow = {
      id: nextId,
      address: addr,
      start,
      end,
      lat: lat.toFixed(5),
      lon: lon.toFixed(5),
    };
    cur.push(newRow);
    state.orders = cur;
    showError([]);
    render();
    closeAddRowModal();

    const lastRow = tbody.lastElementChild;
    if (lastRow) {
      lastRow.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    if (typeof onRowAdded === "function") {
      onRowAdded(newRow);
    }
  }

  // ==================== EVENT BINDINGS ====================
  document.getElementById("editorAddRowBtn").addEventListener("click", openAddRowModal);
  document.getElementById("closeAddRowModalBtn").addEventListener("click", closeAddRowModal);
  document.getElementById("cancelAddRowBtn").addEventListener("click", closeAddRowModal);
  modalBackdrop.addEventListener("click", e => {
    if (e.target === modalBackdrop) closeAddRowModal();
  });

  parseBtn.addEventListener("click", () => resolveSearchOrGmaps(searchInput.value, true));
  searchInput.addEventListener("input", () => {
    const val = searchInput.value.trim();
    if (searchTimer) clearTimeout(searchTimer);
    if (!val) {
      hideDropdown();
      return;
    }
    if (looksLikeGoogleMapsUrl(val)) {
      resolveSearchOrGmaps(val, true);
      return;
    }
    searchTimer = setTimeout(() => resolveSearchOrGmaps(val, false), 220);
  });
  searchInput.addEventListener("paste", () => {
    setTimeout(() => {
      const val = searchInput.value.trim();
      if (looksLikeGoogleMapsUrl(val)) {
        resolveSearchOrGmaps(val, true);
      }
    }, 30);
  });
  searchInput.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      resolveSearchOrGmaps(searchInput.value, true);
    } else if (e.key === "Escape") {
      hideDropdown();
    }
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".add-row-search-wrap")) hideDropdown();
  });

  addrInput.addEventListener("input", () => {
    addrWasAutoFilled = false;
  });

  [latInput, lonInput].forEach(inp => {
    inp.addEventListener("change", () => {
      const lat = Number(latInput.value.trim());
      const lon = Number(lonInput.value.trim());
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        syncPickerPin(lat, lon, true);
      }
    });
  });

  document.getElementById("confirmAddRowBtn").addEventListener("click", handleConfirmAddRow);

  document.getElementById("editorResetBtn").addEventListener("click", async () => {
    showError([]);
    await onResetSample();
  });

  document.getElementById("editorApplyBtn").addEventListener("click", async () => {
    const rows = collectRows();
    try {
      showError([]);
      await onApplyOrders(rows);
    } catch (err) {
      showError(err.errors || [err.message]);
    }
  });

  document.getElementById("editorSaveCsvBtn").addEventListener("click", async () => {
    const rows = collectRows();
    try {
      showError([]);
      await saveOrdersCsv(rows);
      await onApplyOrders(rows);
      errBox.style.borderColor = "var(--success)";
      errBox.style.color = "var(--success)";
      errBox.textContent = `Đã lưu ${rows.length} đơn xuống Source/data/orders_hcm_small.csv!`;
      errBox.classList.remove("hidden");
      setTimeout(() => {
        errBox.style.borderColor = "";
        errBox.style.color = "";
        errBox.classList.add("hidden");
      }, 2400);
    } catch (err) {
      errBox.style.borderColor = "";
      errBox.style.color = "";
      showError(err.errors || [err.message]);
    }
  });

  return { render, showError, syncTheme, closeAddRowModal };
}
