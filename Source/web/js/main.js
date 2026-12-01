/** Điểm điều phối chính của Giao diện Apple Bento 100vh kết nối Backend Python. */

import {
  downloadExcelSchedule,
  downloadTextCsv,
  fetchConfig,
  fetchLargeOrders,
  fetchSampleOrders,
  generateOrders,
  runScaleBenchmark,
  solveSchedule,
  uploadOrdersFile,
} from "./api.js";
import { createChartsView } from "./chartsView.js?v=2";
import { createEditorView } from "./editorView.js";
import { createGraphView } from "./graphView.js";
import { createMapView } from "./mapView.js?v=2";

const TAB_META = {
  tab1: { eyebrow: "01 · Đồ thị & Lịch trình", title: "Phân bổ Shipper TP.HCM" },
  tab2: { eyebrow: "02 · Live Map TP.HCM", title: "Lộ trình Giao hàng TP.HCM" },
  tab3: { eyebrow: "03 · Quản lý Dữ liệu", title: "Dữ liệu Đơn hàng TP.HCM" },
  tab4: { eyebrow: "04 · Thực nghiệm & So sánh", title: "Thực nghiệm Thuật toán" },
};

const state = {
  activeTab: "tab1",
  drawerOpen: false,
  dataLabel: "Mẫu chuẩn 12 đơn TP.HCM",
  orders: [],
  speedKmh: 25,
  serviceMin: 5,
  algorithm: "welsh_powell",
  useGoogle: true,
  apiKey: "",
  googleMatrixMaxOrders: 25,
  result: null,
  lastScaleBenchmark: null,
};

let graphView, mapView, editorView, chartsView;
let solveSeq = 0;
let debounceTimer = null;
let toastTimer = null;

export function nextUniqueOrderId(orders) {
  let maxNum = 0;
  for (const o of orders) {
    const m = /(\d+)$/.exec(String(o.id || "").trim());
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }
  const next = maxNum + 1;
  return `DH${String(next).padStart(next >= 100 ? 3 : 2, "0")}`;
}

function showToast(message, type = "ok") {
  const el = document.getElementById("globalToast");
  if (!el) return;
  if (toastTimer) clearTimeout(toastTimer);
  el.className = `global-toast ${type}`;
  el.textContent = message;
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function setLoading(flag) {
  document.getElementById("loadingPill").classList.toggle("hidden", !flag);
}

function setDrawerOpen(open) {
  state.drawerOpen = open;
  document.getElementById("menuDrawer").classList.toggle("open", open);
  document.getElementById("drawerBackdrop").classList.toggle("open", open);
}

function updateApiKeyHint() {
  const hint = document.getElementById("apiKeyStatus");
  const useCheck = document.getElementById("useGoogleCheck");
  const hasKey = Boolean(state.apiKey.trim());
  const tooMany = state.orders.length > state.googleMatrixMaxOrders;

  if (hasKey && !tooMany) {
    hint.textContent = "✅ Đã sẵn sàng Google Maps JS & Routes API";
    hint.style.color = "var(--success)";
  } else if (hasKey && tooMany) {
    hint.textContent = `ℹ️ N = ${state.orders.length} > ${state.googleMatrixMaxOrders}: tự chuyển Haversine × 1.3`;
    hint.style.color = "var(--warning)";
  } else {
    hint.textContent = "Chưa nhập Key — dùng dự phòng Haversine & Bản đồ vector";
    hint.style.color = "var(--muted)";
  }
  useCheck.disabled = !hasKey || tooMany;
}

function renderKPIs() {
  const res = state.result;
  if (!res) return;
  const n = res.num_orders;
  const density = n > 1 ? ((res.num_edges / ((n * (n - 1)) / 2)) * 100).toFixed(0) : "0";

  document.getElementById("kpiOrders").textContent = n;
  document.getElementById("kpiOrdersSub").textContent = state.dataLabel;
  document.getElementById("kpiEdges").textContent = res.num_edges;
  document.getElementById("kpiEdgesSub").textContent = `Mật độ ${density}% · ${state.speedKmh} km/h`;
  document.getElementById("kpiShippers").textContent = res.num_shippers;

  const lb = res.clique_lower_bound;
  const saved = Math.max(0, Math.round(res.benchmarks?.algo_comparison?.wp_saved_vs_random_pct || 0));
  document.getElementById("kpiShippersSub").textContent = lb !== null && lb !== undefined
    ? `Clique ω(G) = ${lb}`
    : `Tiết kiệm ~${saved}% vs Greedy`;

  document.getElementById("kpiTime").textContent = `${res.elapsed_ms.toFixed(2)} ms`;
  document.getElementById("routeSourceBadge").textContent = res.route_source;
  document.getElementById("kpiAlgoSub").textContent = {
    welsh_powell: "Welsh-Powell",
    dsatur: "DSATUR",
    greedy_raw: "Greedy gốc",
  }[state.algorithm];

  document.getElementById("validBadge").innerHTML = res.is_valid
    ? `<span class="status-dot ok"></span>Hợp lệ 100%`
    : `<span class="status-dot err"></span>Cảnh báo xung đột!`;
}

async function runSolve(resetGraphLayout = false, silentError = false) {
  const mySeq = ++solveSeq;
  setLoading(true);
  try {
    updateApiKeyHint();
    const res = await solveSchedule({
      orders: state.orders,
      speed_kmh: state.speedKmh,
      service_min: state.serviceMin,
      algorithm: state.algorithm,
      use_google: state.useGoogle,
      api_key: state.apiKey,
    });
    if (mySeq !== solveSeq) return; // Chống ghi đè khi kéo slider nhanh
    state.result = res;
    state.orders = res.orders;
    renderKPIs();
    graphView.update(resetGraphLayout);
    editorView.render();
    if (state.activeTab === "tab2") await mapView.refresh();
    if (state.activeTab === "tab4") chartsView.render();
  } catch (err) {
    if (!silentError) showToast(err.message || "Lỗi xử lý dữ liệu từ server.", "err");
    throw err;
  } finally {
    if (mySeq === solveSeq) setLoading(false);
  }
}

function scheduleDebouncedSolve(delayMs = 120) {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    runSolve(false).catch(() => {});
  }, delayMs);
}

async function switchTab(target) {
  state.activeTab = target;
  document.getElementById("eyebrowTabLabel").textContent = TAB_META[target].eyebrow;
  document.getElementById("heroTitle").textContent = TAB_META[target].title;

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === target);
  });
  document.querySelectorAll(".rail-dot").forEach(dot => {
    dot.classList.toggle("active", dot.dataset.dot === target);
  });
  document.querySelectorAll(".tab-panel").forEach(p => {
    p.classList.toggle("hidden", p.id !== target);
  });

  setDrawerOpen(false);
  requestAnimationFrame(async () => {
    if (target === "tab1") graphView.relayout();
    if (target === "tab2") await mapView.refresh();
    if (target === "tab4") chartsView.render();
  });
}

function applySpeed(val, immediate = true) {
  state.speedKmh = Number(val);
  document.getElementById("speedSlider").value = String(val);
  document.getElementById("speedReadout").textContent = `${val} km/h`;
  document.querySelectorAll(".speed-preset").forEach(b => {
    b.classList.toggle("active", Number(b.dataset.speed) === state.speedKmh);
  });
  if (immediate) runSolve(false).catch(() => {});
  else scheduleDebouncedSolve(120);
}

async function loadSampleAndSolve() {
  const data = await fetchSampleOrders();
  state.orders = data.orders;
  state.dataLabel = data.label;
  await runSolve(true);
}

async function loadLargeAndSolve() {
  const data = await fetchLargeOrders();
  state.orders = data.orders;
  state.dataLabel = data.label;
  await runSolve(true);
}

function openScaleModal(data) {
  state.lastScaleBenchmark = data;
  document.getElementById("scaleModalSub").textContent =
    `Tốc độ ${data.speed_kmh} km/h · Bàn giao ${data.service_min}p · ${data.peak_hour ? "Giờ cao điểm" : "Thấp điểm"} · seed=${data.seed}`;
  document.getElementById("scaleModalBody").innerHTML = data.rows.map(r => `
    <tr>
      <td class="mono num" style="font-weight:600;">${r.n}</td>
      <td class="mono num">${r.edges}</td>
      <td class="mono num">${r.greedy_avg_shippers}</td>
      <td class="mono num accent-primary" style="font-weight:700;">${r.wp_shippers}</td>
      <td class="mono num">${r.dsatur_shippers}</td>
      <td class="mono num">${r.wp_ms.toFixed(3)}</td>
      <td class="mono num accent-ok" style="font-weight:600;">${r.wp_saved_pct.toFixed(1)}%</td>
    </tr>`).join("");
  document.getElementById("scaleModalBackdrop").classList.remove("hidden");
}

function parseCoordInput(text) {
  const parts = String(text || "").split(",").map(s => s.trim());
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]), lon = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

function bindGlobalEvents() {
  // Drawer open/close
  document.getElementById("openMenuBtn").addEventListener("click", () => setDrawerOpen(!state.drawerOpen));
  document.getElementById("openMenuPillBtn").addEventListener("click", () => setDrawerOpen(true));
  document.getElementById("closeMenuBtn").addEventListener("click", () => setDrawerOpen(false));
  document.getElementById("drawerBackdrop").addEventListener("click", () => setDrawerOpen(false));
  window.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (state.drawerOpen) setDrawerOpen(false);
      document.getElementById("scaleModalBackdrop").classList.add("hidden");
    }
  });

  // Theme light/dark toggle
  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    if (state.activeTab === "tab1") graphView.draw();
    if (state.activeTab === "tab2") mapView.drawCanvas();
    if (state.activeTab === "tab4") chartsView.drawAll();
  });

  // Tabs
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Google Maps API Key
  const keyInput = document.getElementById("googleApiKeyInput");
  keyInput.addEventListener("change", () => {
    const nextKey = keyInput.value.trim();
    if (nextKey !== state.apiKey) {
      state.apiKey = nextKey;
      mapView.resetAuthFlag();
      updateApiKeyHint();
      runSolve(false).catch(() => {});
    }
  });
  document.getElementById("useGoogleCheck").addEventListener("change", e => {
    state.useGoogle = e.target.checked;
    runSolve(false).catch(() => {});
  });

  // Data sources
  document.querySelectorAll('input[name="dataSource"]').forEach(radio => {
    radio.addEventListener("change", async () => {
      document.getElementById("randomConfigBox").classList.toggle("hidden", radio.value !== "random");
      document.getElementById("uploadConfigBox").classList.toggle("hidden", radio.value !== "upload");
      try {
        if (radio.value === "sample12") {
          await loadSampleAndSolve();
          showToast("Đã nạp 12 đơn chuẩn TP.HCM.");
        } else if (radio.value === "large100") {
          await loadLargeAndSolve();
          showToast("Đã nạp tập thực nghiệm 100 đơn TP.HCM.");
        } else if (radio.value === "random") {
          const n = Number(document.getElementById("randNSlider").value);
          const peak = document.getElementById("randPeakCheck").checked;
          const seed = Number(document.getElementById("randSeedInput").value) || 42;
          const data = await generateOrders(n, peak, seed);
          state.orders = data.orders;
          state.dataLabel = data.label;
          await runSolve(true);
          showToast(`Đã sinh ${n} đơn cụm TP.HCM (seed=${seed}).`);
        }
      } catch (err) {
        showToast(err.message, "err");
      }
    });
  });

  document.getElementById("randNSlider").addEventListener("input", e => {
    document.getElementById("randNVal").textContent = `${e.target.value} đơn`;
  });
  document.getElementById("regenRandomBtn").addEventListener("click", async () => {
    try {
      const n = Number(document.getElementById("randNSlider").value);
      const peak = document.getElementById("randPeakCheck").checked;
      const seed = Number(document.getElementById("randSeedInput").value) || 42;
      const data = await generateOrders(n, peak, seed);
      state.orders = data.orders;
      state.dataLabel = data.label;
      await runSolve(true);
      showToast(`Đã sinh lại ${n} đơn (seed=${seed}).`);
    } catch (err) {
      showToast(err.message, "err");
    }
  });

  document.getElementById("uploadFileInput").addEventListener("change", async e => {
    const file = e.target.files?.[0];
    const status = document.getElementById("uploadStatusMsg");
    if (!file) return;
    try {
      const data = await uploadOrdersFile(file);
      state.orders = data.orders;
      state.dataLabel = data.label;
      status.textContent = `✅ Đã nạp ${data.orders.length} đơn từ ${file.name}`;
      status.style.color = "var(--success)";
      await runSolve(true);
      showToast(`Đã nạp ${data.orders.length} đơn từ ${file.name}.`);
    } catch (err) {
      status.textContent = `❌ ${err.message}`;
      status.style.color = "var(--error)";
      showToast(err.message, "err");
    }
  });

  // Speed, service & algorithm (debounced on slider drag, instant on click)
  document.getElementById("speedSlider").addEventListener("input", e => applySpeed(e.target.value, false));
  document.querySelectorAll(".speed-preset").forEach(b => b.addEventListener("click", () => applySpeed(b.dataset.speed, true)));
  document.getElementById("serviceSlider").addEventListener("input", e => {
    state.serviceMin = Number(e.target.value);
    document.getElementById("serviceReadout").textContent = `${state.serviceMin} phút`;
    scheduleDebouncedSolve(120);
  });
  document.getElementById("algoSelect").addEventListener("change", e => {
    state.algorithm = e.target.value;
    runSolve(false).catch(() => {});
  });
  document.getElementById("runColoringBtn").addEventListener("click", async () => {
    const nextKey = keyInput.value.trim();
    if (nextKey !== state.apiKey) {
      state.apiKey = nextKey;
      mapView.resetAuthFlag();
    }
    try {
      await runSolve(false);
      setDrawerOpen(false);
    } catch { /* toast đã hiển thị */ }
  });

  // Excel export
  document.getElementById("exportExcelBtn").addEventListener("click", async () => {
    if (!state.result) return;
    try {
      setLoading(true);
      await downloadExcelSchedule({
        orders: state.result.orders,
        colors: state.result.colors,
        speed_kmh: state.speedKmh,
        service_min: state.serviceMin,
        use_google: state.useGoogle,
        api_key: state.apiKey,
      });
      showToast("Đã tải file lịch trình Excel (.xlsx).");
    } catch (err) {
      showToast(err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  // Tab 4: 5-Scale Benchmark Modal (12, 50, 100, 300, 500 orders)
  document.getElementById("runScaleBenchBtn").addEventListener("click", async () => {
    setLoading(true);
    try {
      const peak = document.getElementById("randPeakCheck").checked;
      const seed = Number(document.getElementById("randSeedInput").value) || 42;
      const data = await runScaleBenchmark({
        speed_kmh: state.speedKmh,
        service_min: state.serviceMin,
        peak_hour: peak,
        seed,
      });
      openScaleModal(data);
    } catch (err) {
      showToast(err.message, "err");
    } finally {
      setLoading(false);
    }
  });
  document.getElementById("closeScaleModalBtn").addEventListener("click", () => {
    document.getElementById("scaleModalBackdrop").classList.add("hidden");
  });
  document.getElementById("scaleModalBackdrop").addEventListener("click", e => {
    if (e.target.id === "scaleModalBackdrop") e.target.classList.add("hidden");
  });
  document.getElementById("exportScaleCsvBtn").addEventListener("click", () => {
    const d = state.lastScaleBenchmark;
    if (!d) return;
    const lines = ["Quy_Mo_V,Canh_E,Greedy_TB_Shipper,WP_Shipper,DSATUR_Shipper,WP_ms,Tiet_Kiem_Pct"];
    d.rows.forEach(r => lines.push(`${r.n},${r.edges},${r.greedy_avg_shippers},${r.wp_shippers},${r.dsatur_shippers},${r.wp_ms},${r.wp_saved_pct}`));
    downloadTextCsv("Thuc_Nghiem_5_Moc_TPHCM.csv", lines.join("\n"));
    showToast("Đã xuất bảng thực nghiệm 5 mốc (.csv).");
  });

  // Tab 2 quick-add order button (supports both map-click AND manual lat, lon entry)
  document.getElementById("addOrderMapBtn").addEventListener("click", async () => {
    const msg = document.getElementById("addOrderMsg");
    const coordInput = document.getElementById("clickedCoordInput");
    const pt = parseCoordInput(coordInput.value) || mapView.getClickedCoord();
    if (!pt) {
      msg.className = "inline-msg err";
      msg.textContent = "Click bản đồ hoặc nhập tọa độ dạng lat, lon!";
      return;
    }
    const newRow = {
      id: nextUniqueOrderId(state.orders),
      address: document.getElementById("addOrderAddr").value.trim() || `Điểm mới TP.HCM (${pt.lat}, ${pt.lon})`,
      start: document.getElementById("addOrderStart").value.trim(),
      end: document.getElementById("addOrderEnd").value.trim(),
      lat: pt.lat,
      lon: pt.lon,
    };
    const prevOrders = state.orders;
    state.orders = [...state.orders, newRow];
    try {
      await runSolve(true, true);
      document.getElementById("addOrderAddr").value = "";
      msg.className = "inline-msg ok";
      msg.textContent = `Đã thêm ${newRow.id}!`;
      setTimeout(() => msg.classList.add("hidden"), 2500);
    } catch (err) {
      state.orders = prevOrders;
      msg.className = "inline-msg err";
      msg.textContent = err.message;
    }
  });

  // ResizeObserver for crisp canvases
  const ro = new ResizeObserver(() => {
    if (state.activeTab === "tab1") graphView.relayout();
    if (state.activeTab === "tab2") mapView.drawCanvas();
    if (state.activeTab === "tab4") chartsView.drawAll();
  });
  ["graphContainer", "mapContainer", "algoChartContainer", "trafficChartContainer"].forEach(id => {
    const el = document.getElementById(id);
    if (el) ro.observe(el);
  });
}

async function boot() {
  graphView = createGraphView(state);
  mapView = createMapView(state, pt => {
    document.getElementById("clickedCoordInput").value = `${pt.lat}, ${pt.lon}`;
  });
  editorView = createEditorView(
    state,
    async updatedRows => {
      const prev = state.orders;
      state.orders = updatedRows;
      try {
        await runSolve(true, true);
        showToast(`Đã áp dụng ${updatedRows.length} đơn hợp lệ.`);
      } catch (err) {
        state.orders = prev;
        throw err;
      }
    },
    async () => {
      await loadSampleAndSolve();
      showToast("Đã khôi phục 12 đơn gốc TP.HCM.");
    },
    nextUniqueOrderId
  );
  chartsView = createChartsView(state);

  bindGlobalEvents();

  const cfg = await fetchConfig();
  state.googleMatrixMaxOrders = cfg.google_matrix_max_orders || 25;
  if (cfg.env_google_api_key) {
    state.apiKey = cfg.env_google_api_key;
    document.getElementById("googleApiKeyInput").value = cfg.env_google_api_key;
  }
  await loadSampleAndSolve();
}

boot().catch(err => {
  showToast(`Lỗi khởi tạo ứng dụng: ${err.message}`, "err");
});
