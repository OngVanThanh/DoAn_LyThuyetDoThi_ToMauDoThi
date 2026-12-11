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
} from "./api.js?v=3";
import { createChartsView } from "./chartsView.js?v=5";
import { createEditorView } from "./editorView.js?v=3";
import { createGraphView } from "./graphView.js?v=3";
import { createMapView } from "./mapView.js?v=8";

const TAB_META = {
  tab1: { title: "Đồ thị & Lịch trình" },
  tab2: { title: "Live Map TP.HCM" },
  tab3: { title: "Quản lý Dữ liệu" },
  tab4: { title: "Thực nghiệm & So sánh" },
};

const state = {
  activeTab: "tab1",
  drawerOpen: false,
  dataLabel: "Mẫu chuẩn 12 đơn TP.HCM",
  orders: [],
  speedKmh: 25,
  serviceMin: 5,
  enableKempe: false,
  kempeTraversal: "bfs",
  kempeMode: "balanced",
  algorithm: "welsh_powell",
  result: null,
  lastScaleBenchmark: null,
};

let graphView, mapView, editorView, chartsView;
let solveSeq = 0;
let randomGenSeq = 0;
let lastRandomSignature = "";
let debounceTimer = null;
let toastTimer = null;

const MIN_RANDOM_ORDERS = 1;
const MAX_RANDOM_ORDERS = 500;
const DEFAULT_RANDOM_ORDERS = 40;

function clampRandomOrderCount(rawValue, fallback = DEFAULT_RANDOM_ORDERS) {
  const parsed = Number.parseInt(String(rawValue ?? "").trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MIN_RANDOM_ORDERS, Math.min(MAX_RANDOM_ORDERS, parsed));
}

function syncRandomOrderCount(rawValue, { updateSlider = true, updateInput = true } = {}) {
  const sliderEl = document.getElementById("randNSlider");
  const inputEl = document.getElementById("randNInput");
  const valEl = document.getElementById("randNVal");
  const fallback = Number.parseInt(sliderEl?.value || String(DEFAULT_RANDOM_ORDERS), 10) || DEFAULT_RANDOM_ORDERS;
  const clamped = clampRandomOrderCount(rawValue, fallback);
  if (updateSlider && sliderEl) sliderEl.value = String(clamped);
  if (updateInput && inputEl) inputEl.value = String(clamped);
  if (valEl) valEl.textContent = `${clamped} đơn`;
  return clamped;
}

function isRandomSourceSelected() {
  return document.querySelector('input[name="dataSource"]:checked')?.value === "random";
}

function getCurrentRandomParams() {
  const inputEl = document.getElementById("randNInput");
  const sliderEl = document.getElementById("randNSlider");
  const rawText = inputEl ? inputEl.value.trim() : "";
  const parsed = Number.parseInt(rawText, 10);
  const wasClamped = Number.isFinite(parsed) && (parsed < MIN_RANDOM_ORDERS || parsed > MAX_RANDOM_ORDERS);
  const n = syncRandomOrderCount(rawText !== "" ? rawText : sliderEl?.value);
  const peak = Boolean(document.getElementById("randPeakCheck")?.checked);
  const seed = Number.parseInt(document.getElementById("randSeedInput")?.value || "42", 10) || 42;
  return { n, peak, seed, wasClamped, signature: `${n}|${peak ? 1 : 0}|${seed}` };
}

async function generateAndSolveRandom({ toastPrefix = "Đã sinh", force = true } = {}) {
  const { n, peak, seed, wasClamped, signature } = getCurrentRandomParams();
  if (!force && signature === lastRandomSignature) return;
  const myGenSeq = ++randomGenSeq;
  const data = await generateOrders(n, peak, seed);
  if (myGenSeq !== randomGenSeq) return;
  lastRandomSignature = signature;
  state.orders = data.orders;
  state.dataLabel = data.label;
  await runSolve(true);
  if (myGenSeq !== randomGenSeq) return;
  const clampNote = wasClamped ? ` (giới hạn ${MIN_RANDOM_ORDERS}–${MAX_RANDOM_ORDERS})` : "";
  showToast(`${toastPrefix} ${data.orders.length} đơn cụm TP.HCM (seed=${seed})${clampNote}.`);
}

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

function renderKPIs() {
  const res = state.result;
  if (!res) return;

  document.getElementById("kpiOrders").textContent = res.num_orders;
  document.getElementById("kpiEdges").textContent = res.num_edges;
  document.getElementById("kpiShippers").textContent = res.num_shippers;

  document.getElementById("validBadge").innerHTML = res.is_valid
    ? `<span class="status-dot ok"></span>Hợp lệ 100%`
    : `<span class="status-dot err"></span>Cảnh báo xung đột!`;
}

async function runSolve(resetGraphLayout = false, silentError = false) {
  const mySeq = ++solveSeq;
  setLoading(true);
  try {
    const res = await solveSchedule({
      orders: state.orders,
      speed_kmh: state.speedKmh,
      service_min: state.serviceMin,
      algorithm: state.algorithm,
      use_google: false,
      enable_kempe: state.enableKempe,
      kempe_traversal: state.kempeTraversal,
      kempe_mode: state.kempeMode,
    });
    if (mySeq !== solveSeq) return; // Chống ghi đè khi kéo slider nhanh
    state.result = res;
    state.orders = res.orders;
    renderKPIs();
    graphView.update(resetGraphLayout);
    const ks = res.kempe_summary;
    if (state.enableKempe && ks) {
      const swaps = ks.swap_count ?? ks.swaps ?? ks.swap_history?.length ?? 0;
      const modeLabel = (ks.traversal || state.kempeTraversal || "bfs").toUpperCase();
      const orderBefore = ks.order_diff_before ?? ks.orders_diff_before;
      const orderAfter = ks.order_diff_after ?? ks.orders_diff_after;
      const kmBefore = ks.km_diff_before ?? ks.distance_diff_before;
      const kmAfter = ks.km_diff_after ?? ks.distance_diff_after;

      const hasAllDiffs = [orderBefore, orderAfter, kmBefore, kmAfter].every(
        (v) => v !== undefined && v !== null && v !== ""
      );

      const diffText = hasAllDiffs
        ? ` · Lệch đơn ${orderBefore}→${orderAfter}, lệch km ${Number(kmBefore).toFixed(1)}→${Number(kmAfter).toFixed(1)} km`
        : "";
      showToast(`Kempe (${modeLabel}): ${swaps} lần hoán đổi${diffText}`, "ok");
    }
    editorView.render();
    if (state.activeTab === "tab2") await mapView.refresh(resetGraphLayout);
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
    if (target === "tab1") graphView.resize();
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
  const kempeTag = data.enable_kempe ? ` · Kempe ${(data.kempe_traversal || "bfs").toUpperCase()}` : "";
  document.getElementById("scaleModalSub").textContent =
    `Tốc độ ${data.speed_kmh} km/h · Bàn giao ${data.service_min}p · ${data.peak_hour ? "Giờ cao điểm" : "Thấp điểm"} · seed=${data.seed}${kempeTag}`;

  const theadRow = document.querySelector("#scaleModalBackdrop thead tr");
  if (theadRow) {
    theadRow.innerHTML = data.enable_kempe
      ? `
        <th class="num">Quy mô |V|</th>
        <th class="num">Cạnh |E|</th>
        <th class="num">Greedy TB</th>
        <th class="num">WP SP</th>
        <th class="num">DSATUR</th>
        <th class="num">Δ đơn (WP→K)</th>
        <th class="num">Δ km (WP→K)</th>
        <th class="num">Swap / ms</th>`
      : `
        <th class="num">Quy mô |V|</th>
        <th class="num">Cạnh |E|</th>
        <th class="num">Greedy TB</th>
        <th class="num">WP Shipper</th>
        <th class="num">DSATUR</th>
        <th class="num">WP (ms)</th>
        <th class="num">Tiết kiệm</th>`;
  }

  document.getElementById("scaleModalBody").innerHTML = data.rows.map(r => (
    data.enable_kempe
      ? `
        <tr>
          <td class="mono num" style="font-weight:600;">${r.n}</td>
          <td class="mono num">${r.edges}</td>
          <td class="mono num">${r.greedy_avg_shippers}</td>
          <td class="mono num accent-primary" style="font-weight:700;">${r.wp_shippers}</td>
          <td class="mono num">${r.dsatur_shippers}</td>
          <td class="mono num accent-ok" style="font-weight:600;">${r.wp_order_spread ?? "—"} → ${r.kempe_order_spread ?? "—"}</td>
          <td class="mono num accent-ok" style="font-weight:600;">${r.wp_km_spread != null ? Number(r.wp_km_spread).toFixed(1) : "—"} → ${r.kempe_km_spread != null ? Number(r.kempe_km_spread).toFixed(1) : "—"}</td>
          <td class="mono num">${r.kempe_swaps ?? 0} / ${r.kempe_ms != null ? Number(r.kempe_ms).toFixed(1) : "0.0"}</td>
        </tr>`
      : `
        <tr>
          <td class="mono num" style="font-weight:600;">${r.n}</td>
          <td class="mono num">${r.edges}</td>
          <td class="mono num">${r.greedy_avg_shippers}</td>
          <td class="mono num accent-primary" style="font-weight:700;">${r.wp_shippers}</td>
          <td class="mono num">${r.dsatur_shippers}</td>
          <td class="mono num">${r.wp_ms.toFixed(3)}</td>
          <td class="mono num accent-ok" style="font-weight:600;">${r.wp_saved_pct.toFixed(1)}%</td>
        </tr>`
  )).join("");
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
  
  document.getElementById("closeMenuBtn").addEventListener("click", () => setDrawerOpen(false));
  document.getElementById("drawerBackdrop").addEventListener("click", () => setDrawerOpen(false));
  window.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (state.drawerOpen) setDrawerOpen(false);
      document.getElementById("scaleModalBackdrop").classList.add("hidden");
      editorView.closeAddRowModal();
    }
  });

  // Theme light/dark toggle
  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    if (state.activeTab === "tab1") graphView.draw();
    mapView.syncTheme();
    editorView.syncTheme();
    if (state.activeTab === "tab4") chartsView.drawAll();
  });

  // Tabs
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Data sources
  document.querySelectorAll('input[name="dataSource"]').forEach(radio => {
    radio.addEventListener("change", async () => {
      document.getElementById("randomConfigBox").classList.toggle("hidden", radio.value !== "random");
      document.getElementById("uploadConfigBox").classList.toggle("hidden", radio.value !== "upload");
      try {
        if (radio.value === "sample12") {
          lastRandomSignature = "";
          await loadSampleAndSolve();
          showToast("Đã nạp 12 đơn chuẩn TP.HCM.");
        } else if (radio.value === "large100") {
          lastRandomSignature = "";
          await loadLargeAndSolve();
          showToast("Đã nạp tập thực nghiệm 100 đơn TP.HCM.");
        } else if (radio.value === "random") {
          await generateAndSolveRandom({ toastPrefix: "Đã sinh", force: true });
        }
      } catch (err) {
        showToast(err.message, "err");
      }
    });
  });

  const randSlider = document.getElementById("randNSlider");
  const randInput = document.getElementById("randNInput");

  // Đồng bộ 2 chiều: Kéo thanh trượt (bước 1 đơn) -> cập nhật ô nhập & nhãn
  randSlider.addEventListener("input", e => {
    syncRandomOrderCount(e.target.value, { updateSlider: false, updateInput: true });
  });
  randSlider.addEventListener("change", async e => {
    syncRandomOrderCount(e.target.value, { updateSlider: true, updateInput: true });
    if (!isRandomSourceSelected()) return;
    try {
      await generateAndSolveRandom({ toastPrefix: "Đã sinh", force: false });
    } catch (err) {
      showToast(err.message, "err");
    }
  });

  // Đồng bộ 2 chiều: Nhập số đơn tùy ý -> cập nhật thanh trượt & nhãn ngay khi gõ
  randInput.addEventListener("input", e => {
    const raw = e.target.value.trim();
    if (raw === "") return;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    syncRandomOrderCount(parsed, { updateSlider: true, updateInput: false });
  });
  randInput.addEventListener("change", async e => {
    syncRandomOrderCount(e.target.value, { updateSlider: true, updateInput: true });
    if (!isRandomSourceSelected()) return;
    try {
      await generateAndSolveRandom({ toastPrefix: "Đã sinh", force: false });
    } catch (err) {
      showToast(err.message, "err");
    }
  });
  randInput.addEventListener("blur", e => {
    syncRandomOrderCount(e.target.value, { updateSlider: true, updateInput: true });
  });
  randInput.addEventListener("keydown", async e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    syncRandomOrderCount(e.target.value, { updateSlider: true, updateInput: true });
    if (!isRandomSourceSelected()) return;
    try {
      await generateAndSolveRandom({ toastPrefix: "Đã sinh", force: true });
    } catch (err) {
      showToast(err.message, "err");
    }
  });

  document.getElementById("randPeakCheck").addEventListener("change", async () => {
    if (!isRandomSourceSelected()) return;
    try {
      await generateAndSolveRandom({ toastPrefix: "Đã sinh", force: true });
    } catch (err) {
      showToast(err.message, "err");
    }
  });
  document.getElementById("randSeedInput").addEventListener("keydown", async e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!isRandomSourceSelected()) return;
    try {
      await generateAndSolveRandom({ toastPrefix: "Đã sinh lại", force: true });
    } catch (err) {
      showToast(err.message, "err");
    }
  });
  document.getElementById("regenRandomBtn").addEventListener("click", async () => {
    try {
      await generateAndSolveRandom({ toastPrefix: "Đã sinh lại", force: true });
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
  document.getElementById("enableKempeCheck")?.addEventListener("change", (e) => {
    state.enableKempe = Boolean(e.target.checked);
    runSolve(false).catch(() => {});
  });

  document.getElementById("kempeTraversalSelect")?.addEventListener("change", (e) => {
    state.kempeTraversal = e.target.value;
    if (state.enableKempe) {
      runSolve(false).catch(() => {});
    }
  });

  document.getElementById("kempeModeSelect")?.addEventListener("change", (e) => {
    state.kempeMode = e.target.value;
    if (state.enableKempe) {
      runSolve(false).catch(() => {});
    }
  });
  document.getElementById("runColoringBtn").addEventListener("click", async () => {
    try {
      if (isRandomSourceSelected()) {
        const { signature } = getCurrentRandomParams();
        if (signature !== lastRandomSignature) {
          await generateAndSolveRandom({ toastPrefix: "Đã sinh", force: true });
          setDrawerOpen(false);
          return;
        }
      }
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
        use_google: false,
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
        enable_kempe: state.enableKempe,
        kempe_traversal: state.kempeTraversal,
        kempe_mode: state.kempeMode,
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
    if (d.enable_kempe) {
      const lines = [
        "Quy_Mo_V,Canh_E,Greedy_TB_Shipper,WP_Shipper,DSATUR_Shipper,WP_Delta_Don,Kempe_Delta_Don,WP_Delta_Km,Kempe_Delta_Km,Kempe_Swaps,Kempe_ms",
      ];
      d.rows.forEach(r =>
        lines.push(
          `${r.n},${r.edges},${r.greedy_avg_shippers},${r.wp_shippers},${r.dsatur_shippers},${r.wp_order_spread ?? ""},${r.kempe_order_spread ?? ""},${r.wp_km_spread ?? ""},${r.kempe_km_spread ?? ""},${r.kempe_swaps ?? 0},${r.kempe_ms ?? 0}`
        )
      );
      downloadTextCsv("Thuc_Nghiem_5_Moc_Kempe_TPHCM.csv", lines.join("\n"));
    } else {
      const lines = ["Quy_Mo_V,Canh_E,Greedy_TB_Shipper,WP_Shipper,DSATUR_Shipper,WP_ms,Tiet_Kiem_Pct"];
      d.rows.forEach(r => lines.push(`${r.n},${r.edges},${r.greedy_avg_shippers},${r.wp_shippers},${r.dsatur_shippers},${r.wp_ms},${r.wp_saved_pct}`));
      downloadTextCsv("Thuc_Nghiem_5_Moc_TPHCM.csv", lines.join("\n"));
    }
    showToast("Đã xuất bảng thực nghiệm 5 mốc (.csv).");
  });

  // ResizeObserver for crisp canvases
  const ro = new ResizeObserver(() => {
    if (state.activeTab === "tab1") graphView.resize();
    if (state.activeTab === "tab2") mapView.resize();
    if (state.activeTab === "tab4") chartsView.drawAll();
  });
  ["graphContainer", "mapContainer", "algoChartContainer", "trafficChartContainer"].forEach(id => {
    const el = document.getElementById(id);
    if (el) ro.observe(el);
  });
}

async function boot() {
  graphView = createGraphView(state);
  mapView = createMapView(state);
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
    nextUniqueOrderId,
    newRow => showToast(`Đã chèn ${newRow.id} vào bảng (bấm "Áp dụng & Tô màu" để cập nhật đồ thị).`)
  );
  chartsView = createChartsView(state);

  bindGlobalEvents();
  await fetchConfig();
  await loadSampleAndSolve();
}

boot().catch(err => {
  showToast(`Lỗi khởi tạo ứng dụng: ${err.message}`, "err");
});
