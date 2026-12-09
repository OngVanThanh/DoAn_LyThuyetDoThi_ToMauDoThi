/** Tab 4: Thực nghiệm & So sánh (Biểu đồ Thuật toán, Phân bổ Trước/Sau Kempe theo Shipper, Giao thông TP.HCM, Bảng & CSV). */

import { downloadTextCsv, escapeHtml, getThemeColors } from "./api.js?v=3";

function isDarkTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function ensureKempeChartsStyles() {
  if (document.getElementById("tv5-kempe-charts-styles")) return;
  const style = document.createElement("style");
  style.id = "tv5-kempe-charts-styles";
  style.textContent = `
    .tv5-chart-header-wrap {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      width: 100%;
    }
    .tv5-chart-switch {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      border-radius: 999px;
      background: var(--bg);
      border: 1px solid var(--border);
      gap: 2px;
    }
    .tv5-chart-tab {
      border: none;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 500;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: all 0.16s ease;
      white-space: nowrap;
    }
    .tv5-chart-tab:hover {
      color: var(--fg);
    }
    .tv5-chart-tab.active {
      background: var(--primary);
      color: var(--primary-fg);
      font-weight: 600;
    }
    .tv5-live-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--success);
      display: inline-block;
    }
    .tv5-chart-tab.active .tv5-live-dot {
      background: #FFFFFF;
    }
    .tv5-kempe-strip {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 10px;
      padding: 6px 14px;
      border-bottom: 1px solid var(--border);
      background: rgba(248, 250, 252, 0.72);
      font-size: 11.5px;
      color: var(--fg);
    }
    [data-theme="dark"] .tv5-kempe-strip {
      background: rgba(30, 41, 59, 0.45);
    }
    .tv5-kempe-strip.hidden {
      display: none;
    }
    .tv5-metric-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .tv5-delta-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(22, 163, 74, 0.14);
      color: #15803d;
      font-size: 10.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    [data-theme="dark"] .tv5-delta-pill {
      background: rgba(34, 197, 94, 0.2);
      color: #4ade80;
    }
    .tv5-delta-pill.neutral {
      background: rgba(148, 163, 184, 0.18);
      color: var(--muted);
    }
    .tv5-bench-table th,
    .tv5-bench-table td {
      font-size: 11.5px;
      padding: 6px 7px;
      white-space: nowrap;
    }
    .tv5-bench-table td:first-child {
      white-space: normal;
      min-width: 126px;
    }
    .tv5-row-kempe {
      background: rgba(0, 113, 227, 0.06);
    }
    [data-theme="dark"] .tv5-row-kempe {
      background: rgba(59, 130, 246, 0.12);
    }
    #algoChartTooltip {
      max-width: 320px;
    }
    .tv5-tip-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-top: 2px;
    }
    .tv5-tip-row > span:first-child {
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tv5-tip-row > span:last-child,
    .tv5-tip-row > b:last-child {
      text-align: right;
      white-space: nowrap;
    }
    .tv5-tip-head {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      margin-bottom: 3px;
    }
    .tv5-tip-dot {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      display: inline-block;
      flex-shrink: 0;
    }
    .tv5-tip-up { color: var(--error); font-weight: 600; }
    .tv5-tip-down { color: var(--success); font-weight: 600; }
  `;
  document.head.appendChild(style);
}

function toFiniteNum(val) {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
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

function normalizeBalanceObj(raw) {
  if (!raw || typeof raw !== "object") return null;
  const ordersArr = Array.isArray(raw.orders_per_shipper)
    ? raw.orders_per_shipper.map(v => Number(v) || 0)
    : [];
  const kmsArr = Array.isArray(raw.km_per_shipper)
    ? raw.km_per_shipper.map(v => Number(v) || 0)
    : [];

  const nOrd = ordersArr.length;
  const nKm = kmsArr.length;

  let orderSpread = toFiniteNum(raw.order_spread ?? raw.delta_orders);
  if (orderSpread === null && nOrd > 0) {
    orderSpread = Math.max(...ordersArr) - Math.min(...ordersArr);
  }

  let orderStd = toFiniteNum(raw.order_std ?? raw.sigma_orders);
  if (orderStd === null && nOrd > 0) {
    const mean = ordersArr.reduce((a, b) => a + b, 0) / nOrd;
    orderStd = Number(Math.sqrt(ordersArr.reduce((s, x) => s + (x - mean) ** 2, 0) / nOrd).toFixed(3));
  }

  let kmSpread = toFiniteNum(raw.km_spread ?? raw.delta_km);
  if (kmSpread === null && nKm > 0) {
    kmSpread = Number((Math.max(...kmsArr) - Math.min(...kmsArr)).toFixed(2));
  }

  let kmStd = toFiniteNum(raw.km_std ?? raw.sigma_km);
  if (kmStd === null && nKm > 0) {
    const mean = kmsArr.reduce((a, b) => a + b, 0) / nKm;
    kmStd = Number(Math.sqrt(kmsArr.reduce((s, x) => s + (x - mean) ** 2, 0) / nKm).toFixed(3));
  }

  let totalKm = toFiniteNum(raw.total_km);
  if (totalKm === null && nKm > 0) {
    totalKm = Number(kmsArr.reduce((a, b) => a + b, 0).toFixed(2));
  }

  if (nOrd === 0 && nKm === 0 && orderSpread === null && kmSpread === null && kmStd === null) {
    return null;
  }

  return {
    orders_per_shipper: ordersArr,
    km_per_shipper: kmsArr,
    order_spread: orderSpread,
    order_std: orderStd,
    km_spread: kmSpread,
    km_std: kmStd,
    total_km: totalKm,
  };
}

function computeBalanceFromSchedules(schedules) {
  if (!Array.isArray(schedules) || !schedules.length) return null;
  const sorted = [...schedules].sort((a, b) => Number(a.shipper_id || 0) - Number(b.shipper_id || 0));
  const ordersArr = sorted.map(s => (Array.isArray(s.stops) ? s.stops.length : 0));
  const kmsArr = sorted.map(s => Number(s.total_km || 0));
  return normalizeBalanceObj({ orders_per_shipper: ordersArr, km_per_shipper: kmsArr });
}

function computeOrderCountsFromColors(colorsArr, numShippers) {
  if (!Array.isArray(colorsArr) || !colorsArr.length) return null;
  const k = Math.max(Number(numShippers) || 0, ...colorsArr.map(c => Number(c) || 0));
  if (k <= 0) return null;
  const counts = new Array(k).fill(0);
  for (const c of colorsArr) {
    const sid = Number(c);
    if (Number.isInteger(sid) && sid >= 1 && sid <= k) counts[sid - 1] += 1;
  }
  return counts;
}

function buildShipperTransfers(steps, orders) {
  const map = new Map();
  if (!Array.isArray(steps) || !steps.length) return map;

  const ensure = sid => {
    if (!map.has(sid)) map.set(sid, { inIds: [], outIds: [] });
    return map.get(sid);
  };
  const record = (oid, rawFrom, rawTo) => {
    const fromId = normalizeShipperNum(rawFrom);
    const toId = normalizeShipperNum(rawTo);
    if (!oid || !fromId || !toId || fromId === toId) return;
    ensure(fromId).outIds.push(String(oid));
    ensure(toId).inIds.push(String(oid));
  };

  for (const st of steps) {
    if (!st || typeof st !== "object") continue;
    if (Array.isArray(st.moved_orders) && st.moved_orders.length) {
      for (const item of st.moved_orders) {
        record(item.order_id ?? item.id, item.from_shipper ?? st.from_shipper, item.to_shipper ?? st.to_shipper);
      }
      continue;
    }
    if (Array.isArray(st.moved_order_ids) && st.moved_order_ids.length) {
      for (const oid of st.moved_order_ids) {
        record(oid, st.from_shipper, st.to_shipper);
      }
      continue;
    }
    const nodes = st.chain_nodes ?? st.chain_node_indices ?? [];
    if (Array.isArray(nodes) && nodes.length && Array.isArray(orders)) {
      for (const idx of nodes) {
        const oid = orders[idx]?.id ?? orders[idx]?.order_id;
        record(oid, st.from_shipper, st.to_shipper);
      }
    }
  }
  return map;
}

function csvEscape(value) {
  const s = String(value ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export function createChartsView(state) {
  ensureKempeChartsStyles();

  const algoCanvas = document.getElementById("algoChartCanvas");
  const algoBox = document.getElementById("algoChartContainer");
  const algoTip = document.getElementById("algoChartTooltip");
  const trafficCanvas = document.getElementById("trafficChartCanvas");
  const trafficBox = document.getElementById("trafficChartContainer");
  const trafficTip = document.getElementById("trafficChartTooltip");
  const algoTbody = document.getElementById("benchAlgoTableBody");
  const trafficTbody = document.getElementById("benchTrafficTableBody");

  // Chart mode: "algo" | "kempe_orders" | "kempe_km"
  let chartMode = "algo";
  let algoBarRects = [];
  let kempeSlotRects = [];
  let trafficSlotRects = [];
  let hoveredKempeIdx = -1;
  let lastTableRows = [];

  // Dynamically enhance top-left card header + summary strip without touching index.html
  let modeSwitchEl = null;
  let kempeStripEl = null;
  let algoCardTitleEl = null;
  let kempeLiveDotOrders = null;
  let kempeLiveDotKm = null;

  (function initTopLeftControls() {
    const card = algoBox?.closest(".apple-card");
    const header = card?.querySelector(".card-header");
    if (header) {
      algoCardTitleEl = header.querySelector(".card-title");
      const wrap = document.createElement("div");
      wrap.className = "tv5-chart-header-wrap";
      if (algoCardTitleEl) wrap.appendChild(algoCardTitleEl);

      modeSwitchEl = document.createElement("div");
      modeSwitchEl.className = "tv5-chart-switch";
      modeSwitchEl.setAttribute("role", "tablist");
      modeSwitchEl.setAttribute("aria-label", "Chế độ biểu đồ so sánh");
      modeSwitchEl.innerHTML = `
        <button type="button" class="tv5-chart-tab active" data-mode="algo" role="tab" aria-selected="true">Thuật toán</button>
        <button type="button" class="tv5-chart-tab" data-mode="kempe_orders" role="tab" aria-selected="false">
          <span class="tv5-live-dot hidden" data-dot="orders"></span>Kempe · Đơn
        </button>
        <button type="button" class="tv5-chart-tab" data-mode="kempe_km" role="tab" aria-selected="false">
          <span class="tv5-live-dot hidden" data-dot="km"></span>Kempe · km
        </button>
      `;
      wrap.appendChild(modeSwitchEl);
      header.innerHTML = "";
      header.appendChild(wrap);

      kempeLiveDotOrders = modeSwitchEl.querySelector('[data-dot="orders"]');
      kempeLiveDotKm = modeSwitchEl.querySelector('[data-dot="km"]');

      modeSwitchEl.querySelectorAll(".tv5-chart-tab").forEach(btn => {
        btn.addEventListener("click", () => {
          setChartMode(btn.dataset.mode);
        });
      });
    }

    if (card && algoBox) {
      kempeStripEl = document.createElement("div");
      kempeStripEl.className = "tv5-kempe-strip hidden";
      card.insertBefore(kempeStripEl, algoBox);
    }

    // Dynamically enhance "Đối chiếu thuật toán" table header with Kempe metrics
    const algoTable = algoTbody?.closest("table");
    if (algoTable) {
      algoTable.classList.add("tv5-bench-table");
      const thead = algoTable.querySelector("thead");
      if (thead) {
        thead.innerHTML = `
          <tr>
            <th>Thuật toán</th>
            <th class="num" title="Số Shipper">SP</th>
            <th class="num" title="Chênh lệch số đơn giữa Shipper nhiều nhất và ít nhất">Δ đơn</th>
            <th class="num" title="Chênh lệch quãng đường (km) giữa Shipper dài nhất và ngắn nhất">Δ km</th>
            <th class="num" title="Độ lệch chuẩn quãng đường (km)">σ km</th>
            <th class="num" title="Số bước hoán đổi chuỗi Kempe">Swap</th>
            <th class="num" title="Thời gian chạy Kempe (ms)">Kempe (ms)</th>
            <th class="num" title="Tổng thời gian thực thi (ms)">Tổng (ms)</th>
          </tr>
        `;
      }
    }
  })();

  function setChartMode(nextMode) {
    if (!["algo", "kempe_orders", "kempe_km"].includes(nextMode)) return;
    chartMode = nextMode;
    hoveredKempeIdx = -1;
    algoTip.classList.add("hidden");

    if (modeSwitchEl) {
      modeSwitchEl.querySelectorAll(".tv5-chart-tab").forEach(btn => {
        const active = btn.dataset.mode === chartMode;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
      });
    }
    if (algoCardTitleEl) {
      if (chartMode === "algo") algoCardTitleEl.textContent = "So sánh thuật toán";
      else if (chartMode === "kempe_orders") algoCardTitleEl.textContent = "Phân bổ đơn · Trước/Sau Kempe";
      else algoCardTitleEl.textContent = "Quãng đường km · Trước/Sau Kempe";
    }
    updateKempeStrip();
    drawPrimaryChart();
  }

  function extractKempeData() {
    const res = state.result || {};
    const kObj = res.kempe || res.kempe_result || res.load_balance || {};
    const steps = Array.isArray(res.kempe_steps)
      ? res.kempe_steps
      : (Array.isArray(kObj.steps) ? kObj.steps : []);

    let before = normalizeBalanceObj(res.balance_before || kObj.balance_before || null);
    const afterFromApi = normalizeBalanceObj(
      res.balance_after || res.balance_metrics || res.balance || kObj.balance_after || null
    );
    const after = afterFromApi || computeBalanceFromSchedules(res.shipper_schedules);

    if (!before && (res.colors_before_kempe || res.initial_colors || kObj.colors_before)) {
      const beforeOrders = computeOrderCountsFromColors(
        res.colors_before_kempe || res.initial_colors || kObj.colors_before,
        res.num_shippers
      );
      if (beforeOrders) {
        before = normalizeBalanceObj({ orders_per_shipper: beforeOrders, km_per_shipper: [] });
      }
    }

    const kempeOn = Boolean(
      res.kempe_enabled ??
      res.use_kempe ??
      kObj.enabled ??
      state.kempeEnabled ??
      ((steps.length > 0) || Boolean(before && afterFromApi))
    );

    const methodRaw = res.kempe_method ?? res.kempe_traversal ?? kObj.method ?? kObj.traversal ?? state.kempeMethod ?? "";
    const method = String(methodRaw || "").trim().toUpperCase();
    const swaps = toFiniteNum(
      res.kempe_swaps ?? res.kempe_swap_count ?? kObj.swaps ?? kObj.swap_count ?? (steps.length ? steps.length : (kempeOn ? 0 : null))
    );
    const kempeMs = toFiniteNum(
      res.kempe_ms ?? res.kempe_elapsed_ms ?? kObj.kempe_ms ?? kObj.elapsed_ms ?? null
    );

    const hasBeforeOrders = Boolean(kempeOn && before?.orders_per_shipper?.length);
    const hasBeforeKm = Boolean(kempeOn && before?.km_per_shipper?.length);
    const transfers = buildShipperTransfers(steps, res.orders);

    return {
      kempeOn,
      method,
      steps,
      swaps,
      kempeMs,
      before,
      after,
      hasBeforeOrders,
      hasBeforeKm,
      transfers,
    };
  }

  function updateKempeStrip() {
    if (!kempeStripEl) return;
    const kd = extractKempeData();

    if (kempeLiveDotOrders) kempeLiveDotOrders.classList.toggle("hidden", !kd.hasBeforeOrders);
    if (kempeLiveDotKm) kempeLiveDotKm.classList.toggle("hidden", !kd.hasBeforeKm);

    if (chartMode === "algo") {
      kempeStripEl.classList.add("hidden");
      return;
    }

    if (!kd.after) {
      kempeStripEl.classList.add("hidden");
      return;
    }

    kempeStripEl.classList.remove("hidden");
    const chips = [];

    if (kd.kempeOn && kd.before) {
      const oBef = kd.before.order_spread;
      const oAft = kd.after.order_spread;
      if (oBef !== null && oAft !== null) {
        const diff = oBef - oAft;
        const badge = diff > 0
          ? `<span class="tv5-delta-pill">-${diff}</span>`
          : `<span class="tv5-delta-pill neutral">±0</span>`;
        chips.push(`<span class="tv5-metric-chip"><span class="muted">Δ đơn:</span> <b class="mono">${oBef}→${oAft}</b>${badge}</span>`);
      }

      const kBef = kd.before.km_spread;
      const kAft = kd.after.km_spread;
      if (kBef !== null && kAft !== null) {
        const diff = Number((kBef - kAft).toFixed(2));
        const badge = diff > 0
          ? `<span class="tv5-delta-pill">-${diff} km</span>`
          : `<span class="tv5-delta-pill neutral">${diff === 0 ? "±0" : `+${Math.abs(diff)} km`}</span>`;
        chips.push(`<span class="tv5-metric-chip"><span class="muted">Δ km:</span> <b class="mono">${kBef.toFixed(1)}→${kAft.toFixed(1)}</b>${badge}</span>`);
      }

      const sBef = kd.before.km_std;
      const sAft = kd.after.km_std;
      if (sBef !== null && sAft !== null) {
        chips.push(`<span class="tv5-metric-chip"><span class="muted">σ km:</span> <b class="mono">${sBef.toFixed(2)}→${sAft.toFixed(2)}</b></span>`);
      }

      const metaParts = [];
      if (kd.swaps !== null) metaParts.push(`${kd.swaps} swap`);
      if (kd.kempeMs !== null) metaParts.push(`${kd.kempeMs.toFixed(2)} ms`);
      if (kd.method) metaParts.push(kd.method);
      if (metaParts.length) {
        chips.push(`<span class="tv5-metric-chip muted mono">(${escapeHtml(metaParts.join(" · "))})</span>`);
      }
    } else {
      if (kd.after.order_spread !== null) {
        chips.push(`<span class="tv5-metric-chip"><span class="muted">Δ đơn:</span> <b class="mono">${kd.after.order_spread}</b></span>`);
      }
      if (kd.after.km_spread !== null) {
        chips.push(`<span class="tv5-metric-chip"><span class="muted">Δ km:</span> <b class="mono">${kd.after.km_spread.toFixed(2)} km</b></span>`);
      }
      if (kd.after.km_std !== null) {
        chips.push(`<span class="tv5-metric-chip"><span class="muted">σ km:</span> <b class="mono">${kd.after.km_std.toFixed(3)}</b></span>`);
      }
      chips.push(`<span class="tv5-metric-chip muted">· Bật Kempe ở Menu để đối chiếu Trước/Sau</span>`);
    }

    kempeStripEl.innerHTML = chips.join("");
  }

  function niceAxisMax(rawMax, headroom = 1.24) {
    const safe = Math.max(0, Number(rawMax) || 0);
    if (safe <= 0) return 4;
    if (safe <= 6) return Math.ceil(safe * headroom);
    return Math.max(4, Math.ceil((safe * headroom) / 4) * 4);
  }

  function formatAxisTick(val) {
    const num = Number(val) || 0;
    if (Math.abs(num) >= 10000) return `${(num / 1000).toFixed(0)}k`;
    if (Math.abs(num) >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    if (Math.abs(num) < 10 && !Number.isInteger(num)) return num.toFixed(1).replace(/\.0$/, "");
    return String(Math.round(num));
  }

  function buildNormalizedAlgoRows() {
    const bench = state.result?.benchmarks?.algo_comparison;
    if (!bench || !Array.isArray(bench.rows)) return [];

    const kd = extractKempeData();
    const activeAlgo = String(state.algorithm || state.result?.algorithm || "welsh_powell").toLowerCase();

    const normalized = bench.rows.map(r => {
      const bal = normalizeBalanceObj(r.balance_after || r.balance || r.balance_metrics || null);
      const orderSpread = toFiniteNum(r.order_spread ?? r.delta_orders ?? bal?.order_spread);
      const kmSpread = toFiniteNum(r.km_spread ?? r.delta_km ?? bal?.km_spread);
      const kmStd = toFiniteNum(r.km_std ?? r.sigma_km ?? bal?.km_std);
      const kempeSwaps = toFiniteNum(
        r.kempe_swaps ?? r.swaps ?? r.swap_count ?? r.num_swaps ?? (Array.isArray(r.kempe_steps) ? r.kempe_steps.length : null)
      );
      const kempeMs = toFiniteNum(r.kempe_ms ?? r.kempe_elapsed_ms ?? r.swap_ms);
      const totalMs = toFiniteNum(r.total_ms ?? r.elapsed_ms) ?? 0;
      const isKempeRow = Boolean(
        r.is_kempe ||
        r.kempe_enabled ||
        kempeSwaps !== null ||
        kempeMs !== null ||
        /kempe/i.test(String(r.algorithm || ""))
      );

      return {
        algorithm: String(r.algorithm || ""),
        short_name: String(r.short_name || r.algorithm || ""),
        shippers: Number(r.shippers ?? 0),
        order_spread: orderSpread,
        km_spread: kmSpread,
        km_std: kmStd,
        kempe_swaps: kempeSwaps,
        kempe_ms: kempeMs,
        elapsed_ms: totalMs,
        note: String(r.note || ""),
        isKempeRow,
      };
    });

    // Attach current solve's base load metrics onto the matching base row if backend hasn't populated per-row balance yet
    const baseMatchIdx = normalized.findIndex(row => {
      if (row.isKempeRow) return false;
      const low = row.algorithm.toLowerCase();
      if (activeAlgo === "dsatur") return low.includes("dsatur");
      if (activeAlgo === "greedy_raw") return low.includes("greedy") && !low.includes("welsh");
      return low.includes("welsh");
    });

    const baseBalance = kd.kempeOn && kd.before ? kd.before : kd.after;
    if (baseMatchIdx >= 0 && baseBalance) {
      const target = normalized[baseMatchIdx];
      if (target.order_spread === null) target.order_spread = baseBalance.order_spread;
      if (target.km_spread === null) target.km_spread = baseBalance.km_spread;
      if (target.km_std === null) target.km_std = baseBalance.km_std;
    }

    // If Kempe is active on /api/solve and algo_comparison.rows doesn't include a Kempe row yet, synthesize one cleanly
    const hasKempeRow = normalized.some(r => r.isKempeRow);
    if (kd.kempeOn && kd.after && !hasKempeRow) {
      const baseRow = baseMatchIdx >= 0 ? normalized[baseMatchIdx] : null;
      const basePrefix = activeAlgo === "dsatur" ? "DSATUR" : (activeAlgo === "greedy_raw" ? "Greedy" : "WP");
      const methodTag = kd.method || "BFS";
      const kMs = kd.kempeMs ?? 0;
      const baseMs = baseRow ? baseRow.elapsed_ms : (toFiniteNum(state.result?.elapsed_ms) ?? 0);
      const totalMs = Number((baseMs + kMs).toFixed(3));
      const dOrder = (kd.before?.order_spread != null && kd.after.order_spread != null)
        ? kd.before.order_spread - kd.after.order_spread
        : 0;
      const dKm = (kd.before?.km_spread != null && kd.after.km_spread != null)
        ? Number((kd.before.km_spread - kd.after.km_spread).toFixed(2))
        : 0;

      const noteParts = [`Cân bằng Kempe (${methodTag})`];
      if (dOrder > 0) noteParts.push(`giảm ${dOrder} Δ đơn`);
      if (dKm > 0) noteParts.push(`giảm ${dKm} Δ km`);

      const synthRow = {
        algorithm: `${basePrefix} + Kempe (${methodTag})`,
        short_name: `Kempe (${methodTag})`,
        shippers: Number(state.result?.num_shippers ?? baseRow?.shippers ?? 0),
        order_spread: kd.after.order_spread,
        km_spread: kd.after.km_spread,
        km_std: kd.after.km_std,
        kempe_swaps: kd.swaps ?? 0,
        kempe_ms: kd.kempeMs !== null ? Number(kd.kempeMs.toFixed(3)) : 0,
        elapsed_ms: totalMs,
        note: noteParts.join(" · "),
        isKempeRow: true,
        deltaOrderImproved: dOrder > 0 ? dOrder : 0,
        deltaKmImproved: dKm > 0 ? dKm : 0,
      };

      if (baseMatchIdx >= 0) normalized.splice(baseMatchIdx + 1, 0, synthRow);
      else normalized.push(synthRow);
    } else if (baseMatchIdx >= 0) {
      // Compute improvement badges for any backend-provided Kempe rows relative to base WP row
      const base = normalized[baseMatchIdx];
      for (const row of normalized) {
        if (!row.isKempeRow) continue;
        if (base.order_spread !== null && row.order_spread !== null && base.order_spread > row.order_spread) {
          row.deltaOrderImproved = base.order_spread - row.order_spread;
        }
        if (base.km_spread !== null && row.km_spread !== null && base.km_spread > row.km_spread) {
          row.deltaKmImproved = Number((base.km_spread - row.km_spread).toFixed(2));
        }
      }
    }

    return normalized;
  }

  function drawAlgoChart() {
    const bench = state.result?.benchmarks?.algo_comparison;
    if (!bench) return;
    const w = algoBox.clientWidth, h = algoBox.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    algoCanvas.width = w * dpr;
    algoCanvas.height = h * dpr;
    const ctx = algoCanvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const theme = getThemeColors();
    const rows = buildNormalizedAlgoRows();
    if (!rows.length) return;
    const cliqueLB = bench.clique_lower_bound;
    const pad = { top: 28, right: 18, bottom: 42, left: 44 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const maxV = niceAxisMax(Math.max(...rows.map(r => r.shippers), cliqueLB || 0, 1), 1.24);

    ctx.fillStyle = theme.card;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = theme.border;
    ctx.fillStyle = theme.muted;
    ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const val = (maxV * i) / 4;
      const y = pad.top + ch - (val / maxV) * ch;
      ctx.globalAlpha = 0.4;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillText(formatAxisTick(val), pad.left - 6, y);
    }

    const fallbackPalette = [theme.muted, theme.primary, theme.success, "#8B5CF6", "#06B6D4"];
    const getAlgoBarColor = (row, idx) => {
      if (row.isKempeRow) {
        const tag = `${row.short_name} ${row.algorithm}`.toUpperCase();
        return tag.includes("DFS") ? "#06B6D4" : "#8B5CF6";
      }
      const low = `${row.algorithm} ${row.short_name}`.toLowerCase();
      if (low.includes("dsatur")) return theme.success;
      if (low.includes("welsh") || low.trim() === "wp") return theme.primary;
      if (low.includes("greedy")) return theme.muted;
      return fallbackPalette[idx % fallbackPalette.length];
    };
    const slotW = cw / rows.length;
    const barW = Math.min(56, slotW * 0.46);
    algoBarRects = [];
    kempeSlotRects = [];

    rows.forEach((r, idx) => {
      const color = getAlgoBarColor(r, idx);
      const cx = pad.left + slotW * (idx + 0.5);
      const bh = (r.shippers / maxV) * ch;
      const y = pad.top + ch - bh;
      algoBarRects.push({ x: cx - slotW * 0.44, y: pad.top, w: slotW * 0.88, h: ch, row: r, color });

      if (bh > 0) {
        const radius = Math.min(8, bh);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(cx - barW / 2, y, barW, bh, [radius, radius, 0, 0]);
        ctx.fill();
      }

      ctx.fillStyle = theme.fg;
      ctx.font = "700 12px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(`${r.shippers}`, cx, y - 4);

      ctx.fillStyle = theme.muted;
      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText(r.short_name, cx, pad.top + ch + 8);
      ctx.fillText(`${r.elapsed_ms.toFixed(2)} ms`, cx, pad.top + ch + 22);
    });

    if (cliqueLB !== null && cliqueLB !== undefined) {
      const ly = pad.top + ch - (cliqueLB / maxV) * ch;
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = theme.warning;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pad.left, ly); ctx.lineTo(w - pad.right, ly); ctx.stroke();
      ctx.restore();

      const lastRow = rows[rows.length - 1];
      const nearLastBarTop = lastRow && Math.abs(lastRow.shippers - cliqueLB) <= maxV * 0.1;
      const labelY = nearLastBarTop ? Math.max(16, ly - 18) : ly - 4;
      ctx.fillStyle = theme.warning;
      ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(`Clique ω(G) = ${cliqueLB}`, w - pad.right, labelY);
    }
  }

  function drawKempeDistributionChart(metric) {
    const kd = extractKempeData();
    const after = kd.after;
    if (!after) return;

    const w = algoBox.clientWidth, h = algoBox.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    algoCanvas.width = w * dpr;
    algoCanvas.height = h * dpr;
    const ctx = algoCanvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const theme = getThemeColors();
    const dark = isDarkTheme();
    const isKm = metric === "km";

    const afterVals = isKm ? after.km_per_shipper : after.orders_per_shipper;
    const beforeVals = (kd.kempeOn && kd.before)
      ? (isKm ? kd.before.km_per_shipper : kd.before.orders_per_shipper)
      : [];
    const k = Math.max(afterVals.length, beforeVals.length);
    if (!k) return;

    const hasBefore = beforeVals.length === k && beforeVals.some(v => Number.isFinite(v));
    const unit = isKm ? "km" : "đơn";
    const pad = { top: 28, right: 18, bottom: 32, left: 46 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    const allVals = hasBefore ? [...beforeVals, ...afterVals] : [...afterVals];
    const maxRaw = Math.max(...allVals, 1);
    const maxV = niceAxisMax(maxRaw, 1.24);
    const meanAfter = afterVals.reduce((a, b) => a + b, 0) / k;
    const maxAfter = Math.max(...afterVals);
    const minAfter = Math.min(...afterVals);

    ctx.fillStyle = theme.card;
    ctx.fillRect(0, 0, w, h);

    // Gridlines & Y axis
    ctx.strokeStyle = theme.border;
    ctx.fillStyle = theme.muted;
    ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const val = (maxV * i) / 4;
      const y = pad.top + ch - (val / maxV) * ch;
      ctx.globalAlpha = 0.4;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillText(formatAxisTick(val), pad.left - 6, y);
    }

    const slotW = cw / k;
    const showValLabels = k <= 14;
    const xLabelStep = k <= 14 ? 1 : Math.ceil(k / 12);

    const beforeFill = dark ? "rgba(148, 163, 184, 0.42)" : "rgba(100, 116, 139, 0.30)";
    const beforeStroke = dark ? "rgba(203, 213, 225, 0.55)" : "rgba(71, 85, 105, 0.45)";
    const afterFill = isKm ? theme.success : theme.primary;
    const hoverBg = dark ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 113, 227, 0.06)";

    algoBarRects = [];
    kempeSlotRects = [];

    for (let i = 0; i < k; i++) {
      const sid = i + 1;
      const sx = pad.left + slotW * i;
      const cx = sx + slotW * 0.5;
      const aftVal = Number(afterVals[i] ?? 0);
      const befVal = hasBefore ? Number(beforeVals[i] ?? 0) : null;

      kempeSlotRects.push({
        idx: i,
        shipperId: sid,
        x: sx,
        y: pad.top,
        w: slotW,
        h: ch,
        beforeOrders: kd.hasBeforeOrders ? Number(kd.before.orders_per_shipper[i] ?? 0) : null,
        afterOrders: Number(after.orders_per_shipper[i] ?? 0),
        beforeKm: kd.hasBeforeKm ? Number(kd.before.km_per_shipper[i] ?? 0) : null,
        afterKm: Number(after.km_per_shipper[i] ?? 0),
        meanOrders: after.orders_per_shipper.length
          ? after.orders_per_shipper.reduce((a, b) => a + b, 0) / after.orders_per_shipper.length
          : 0,
        meanKm: after.km_per_shipper.length
          ? after.km_per_shipper.reduce((a, b) => a + b, 0) / after.km_per_shipper.length
          : 0,
        transfers: kd.transfers.get(sid) || null,
        hasBefore,
        color: state.result?.shipper_colors?.[String(sid)] || afterFill,
      });

      if (hoveredKempeIdx === i) {
        ctx.fillStyle = hoverBg;
        ctx.fillRect(sx + 1, pad.top, Math.max(2, slotW - 2), ch);
      }

      if (hasBefore) {
        const gap = Math.max(1, Math.min(4, slotW * 0.08));
        const bw = Math.max(2, Math.min(26, (slotW * 0.76 - gap) / 2));
        const bx1 = cx - gap / 2 - bw;
        const bx2 = cx + gap / 2;

        const bh1 = (befVal / maxV) * ch;
        const y1 = pad.top + ch - bh1;
        if (bh1 > 0) {
          const r1 = Math.min(5, bh1, bw / 2);
          ctx.fillStyle = beforeFill;
          ctx.strokeStyle = beforeStroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx1, y1, bw, bh1, [r1, r1, 0, 0]);
          ctx.fill();
          if (bw >= 5) ctx.stroke();
        }

        const bh2 = (aftVal / maxV) * ch;
        const y2 = pad.top + ch - bh2;
        if (bh2 > 0) {
          const r2 = Math.min(5, bh2, bw / 2);
          ctx.fillStyle = afterFill;
          ctx.beginPath();
          ctx.roundRect(bx2, y2, bw, bh2, [r2, r2, 0, 0]);
          ctx.fill();
        }

        if (showValLabels) {
          ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = theme.muted;
          ctx.fillText(isKm ? befVal.toFixed(1) : `${befVal}`, bx1 + bw / 2, y1 - 3);
          ctx.fillStyle = theme.fg;
          ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.fillText(isKm ? aftVal.toFixed(1) : `${aftVal}`, bx2 + bw / 2, y2 - 3);
        }
      } else {
        const bw = Math.max(3, Math.min(36, slotW * 0.56));
        const bh = (aftVal / maxV) * ch;
        const y = pad.top + ch - bh;
        let fillCol = afterFill;
        if (maxAfter > minAfter) {
          if (aftVal >= maxAfter - 1e-6) fillCol = theme.error;
          else if (aftVal <= minAfter + 1e-6) fillCol = theme.warning;
        }
        if (bh > 0) {
          const rad = Math.min(6, bh, bw / 2);
          ctx.fillStyle = fillCol;
          ctx.beginPath();
          ctx.roundRect(cx - bw / 2, y, bw, bh, [rad, rad, 0, 0]);
          ctx.fill();
        }
        if (showValLabels) {
          ctx.fillStyle = theme.fg;
          ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText(isKm ? aftVal.toFixed(1) : `${aftVal}`, cx, y - 3);
        }
      }

      if (i % xLabelStep === 0 || i === k - 1) {
        ctx.fillStyle = hoveredKempeIdx === i ? theme.fg : theme.muted;
        ctx.font = hoveredKempeIdx === i
          ? "700 10.5px -apple-system, BlinkMacSystemFont, sans-serif"
          : "10.5px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(`S${sid}`, cx, pad.top + ch + 7);
      }
    }

    // Horizontal mean reference line
    const meanY = pad.top + ch - (meanAfter / maxV) * ch;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = theme.warning;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(pad.left, meanY);
    ctx.lineTo(w - pad.right, meanY);
    ctx.stroke();
    ctx.restore();

    // Top legend
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "top";
    if (hasBefore) {
      ctx.textAlign = "left";
      ctx.fillStyle = theme.muted;
      ctx.fillText("■ Trước Kempe", pad.left, 6);
      ctx.fillStyle = afterFill;
      ctx.fillText(`■ Sau Kempe (${kd.method || "BFS"})`, pad.left + 96, 6);
    } else {
      ctx.textAlign = "left";
      ctx.fillStyle = theme.error;
      ctx.fillText("■ Nặng nhất", pad.left, 6);
      ctx.fillStyle = theme.warning;
      ctx.fillText("■ Nhẹ nhất", pad.left + 78, 6);
      ctx.fillStyle = afterFill;
      ctx.fillText("■ Khác", pad.left + 150, 6);
    }
    ctx.fillStyle = theme.warning;
    ctx.textAlign = "right";
    ctx.fillText(`--- TB: ${isKm ? meanAfter.toFixed(1) : meanAfter.toFixed(2)} ${unit}`, w - pad.right, 6);
  }

  function drawPrimaryChart() {
    if (chartMode === "kempe_orders") drawKempeDistributionChart("orders");
    else if (chartMode === "kempe_km") drawKempeDistributionChart("km");
    else drawAlgoChart();
  }

  function drawTrafficChart() {
    const rows = state.result?.benchmarks?.traffic_rows;
    if (!rows || !rows.length) return;
    const w = trafficBox.clientWidth, h = trafficBox.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    trafficCanvas.width = w * dpr;
    trafficCanvas.height = h * dpr;
    const ctx = trafficCanvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const theme = getThemeColors();
    const pad = { top: 30, right: 44, bottom: 34, left: 46 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const maxE = niceAxisMax(Math.max(...rows.map(r => r.edges), 0), 1.35);
    const maxS = niceAxisMax(Math.max(...rows.map(r => r.wp_shippers), 1), 1.22);

    ctx.fillStyle = theme.card;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = theme.border;
    ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + ch - (i / 4) * ch;
      ctx.globalAlpha = 0.4;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = theme.muted; ctx.textAlign = "right"; ctx.textBaseline = "middle";
      ctx.fillText(formatAxisTick((maxE * i) / 4), pad.left - 6, y);
      ctx.fillStyle = theme.error; ctx.textAlign = "left";
      ctx.fillText(formatAxisTick((maxS * i) / 4), w - pad.right + 6, y);
    }

    const slotW = cw / rows.length;
    const barW = Math.min(54, slotW * 0.42);
    const pts = [];
    trafficSlotRects = [];

    rows.forEach((r, idx) => {
      const cx = pad.left + slotW * (idx + 0.5);
      const bh = (r.edges / maxE) * ch;
      const y = pad.top + ch - bh;
      trafficSlotRects.push({ x: cx - slotW * 0.45, y: pad.top, w: slotW * 0.9, h: ch, row: r });

      if (bh > 0) {
        const radius = Math.min(8, bh);
        ctx.fillStyle = theme.chart1;
        ctx.globalAlpha = 0.72;
        ctx.beginPath(); ctx.roundRect(cx - barW / 2, y, barW, bh, [radius, radius, 0, 0]); ctx.fill();
        ctx.globalAlpha = 1;
      }

      const edgeLabel = formatAxisTick(r.edges);
      ctx.font = "700 11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      if (bh >= 28) {
        ctx.fillStyle = "#FFFFFF";
        ctx.textBaseline = "top";
        ctx.fillText(edgeLabel, cx, y + 7);
      } else {
        ctx.fillStyle = theme.fg;
        ctx.textBaseline = "bottom";
        ctx.fillText(edgeLabel, cx, y - 4);
      }

      ctx.fillStyle = theme.muted;
      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textBaseline = "top";
      ctx.fillText(r.scenario, cx, pad.top + ch + 8);

      pts.push({ x: cx, y: pad.top + ch - (r.wp_shippers / maxS) * ch, val: r.wp_shippers });
    });

    ctx.beginPath();
    pts.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
    ctx.strokeStyle = theme.error; ctx.lineWidth = 2.5; ctx.stroke();

    pts.forEach(pt => {
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = theme.error; ctx.fill();
      ctx.strokeStyle = theme.card; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = theme.error;
      ctx.font = "700 12px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      ctx.fillText(`${pt.val} SP`, pt.x, pt.y - 8);
    });

    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillStyle = theme.chart1; ctx.textAlign = "left"; ctx.fillText("■ Cạnh |E|", pad.left, 6);
    ctx.fillStyle = theme.error; ctx.textAlign = "right"; ctx.fillText("● Shipper WP", w - pad.right, 6);
  }

  function formatSignedDiff(after, before, decimals = 0, suffix = "") {
    if (before === null || after === null) return "";
    const diff = Number((after - before).toFixed(decimals));
    if (diff === 0) return `<span class="muted">(±0)</span>`;
    const cls = diff < 0 ? "tv5-tip-down" : "tv5-tip-up";
    const sign = diff > 0 ? "+" : "";
    return `<span class="${cls}">(${sign}${decimals ? diff.toFixed(decimals) : diff}${suffix})</span>`;
  }

  // Interactive hover tooltips for top-left canvas (both Algo & Kempe Before/After modes)
  algoCanvas.addEventListener("mousemove", e => {
    const r = algoCanvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;

    if (chartMode === "algo") {
      const hit = algoBarRects.find(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
      if (hit) {
        const orderCount = state.result?.num_orders ?? 0;
        const row = hit.row;
        const extraRows = [];
        if (row.order_spread !== null) extraRows.push(`<div class="tv5-tip-row"><span class="muted">Δ đơn:</span><b class="mono">${row.order_spread}</b></div>`);
        if (row.km_spread !== null) extraRows.push(`<div class="tv5-tip-row"><span class="muted">Δ km / σ km:</span><b class="mono">${row.km_spread.toFixed(2)} / ${row.km_std !== null ? row.km_std.toFixed(3) : "—"}</b></div>`);
        if (row.kempe_swaps !== null) extraRows.push(`<div class="tv5-tip-row"><span class="muted">Kempe Swap:</span><b class="mono">${row.kempe_swaps} bước · ${row.kempe_ms !== null ? row.kempe_ms.toFixed(3) : "0.000"} ms</b></div>`);

        algoTip.innerHTML = `
          <div style="font-weight:700;color:${hit.color};">${escapeHtml(row.algorithm)}</div>
          <div class="tv5-tip-row"><span class="muted">Quy mô / Shipper:</span><b class="mono">${orderCount} đơn · ${row.shippers} SP</b></div>
          ${extraRows.join("")}
          <div class="tv5-tip-row"><span class="muted">Tổng thời gian:</span><b class="mono">${row.elapsed_ms.toFixed(3)} ms</b></div>
          ${row.note ? `<div class="muted" style="margin-top:3px;">${escapeHtml(row.note)}</div>` : ""}
        `;
        algoTip.classList.remove("hidden");
        const tipW = algoTip.offsetWidth || 260;
        const tipH = algoTip.offsetHeight || 120;
        const left = (mx + 14 + tipW <= r.width - 8)
          ? mx + 14
          : Math.max(8, mx - tipW - 14);
        algoTip.style.left = `${left}px`;
        algoTip.style.top = `${Math.max(8, Math.min(r.height - tipH - 8, my - 12))}px`;
      } else {
        algoTip.classList.add("hidden");
      }
      return;
    }

    const hit = kempeSlotRects.find(s => mx >= s.x && mx <= s.x + s.w && my >= s.y && my <= s.y + s.h);
    const nextHover = hit ? hit.idx : -1;
    if (nextHover !== hoveredKempeIdx) {
      hoveredKempeIdx = nextHover;
      drawPrimaryChart();
    }

    if (hit) {
      const ordLine = hit.beforeOrders !== null
        ? `<b class="mono">${hit.beforeOrders} → ${hit.afterOrders}</b> ${formatSignedDiff(hit.afterOrders, hit.beforeOrders, 0)}`
        : `<b class="mono">${hit.afterOrders} đơn</b>`;
      const kmLine = hit.beforeKm !== null
        ? `<b class="mono">${hit.beforeKm.toFixed(2)} → ${hit.afterKm.toFixed(2)} km</b> ${formatSignedDiff(hit.afterKm, hit.beforeKm, 2, " km")}`
        : `<b class="mono">${hit.afterKm.toFixed(2)} km</b>`;

      let transferHtml = "";
      if (hit.transfers) {
        const parts = [];
        if (hit.transfers.inIds.length) parts.push(`+Nhận: ${hit.transfers.inIds.slice(0, 4).join(", ")}${hit.transfers.inIds.length > 4 ? "…" : ""}`);
        if (hit.transfers.outIds.length) parts.push(`-Chuyển: ${hit.transfers.outIds.slice(0, 4).join(", ")}${hit.transfers.outIds.length > 4 ? "…" : ""}`);
        if (parts.length) {
          transferHtml = `<div class="muted" style="margin-top:4px;font-size:11px;">Kempe: ${escapeHtml(parts.join(" · "))}</div>`;
        }
      }

      algoTip.innerHTML = `
        <div class="tv5-tip-head">
          <span class="tv5-tip-dot" style="background:${escapeHtml(hit.color)};"></span>
          <span>Shipper S${hit.shipperId}</span>
        </div>
        <div class="tv5-tip-row"><span class="muted">Số đơn:</span><span>${ordLine}</span></div>
        <div class="tv5-tip-row"><span class="muted">Lộ trình:</span><span>${kmLine}</span></div>
        <div class="tv5-tip-row"><span class="muted">TB toàn đội:</span><span class="mono">${hit.meanOrders.toFixed(2)} đơn · ${hit.meanKm.toFixed(2)} km</span></div>
        ${transferHtml}
      `;
      algoTip.classList.remove("hidden");
      const tipW = algoTip.offsetWidth || 280;
      const tipH = algoTip.offsetHeight || 120;
      const left = (mx + 14 + tipW <= r.width - 8)
        ? mx + 14
        : Math.max(8, mx - tipW - 14);
      algoTip.style.left = `${left}px`;
      algoTip.style.top = `${Math.max(8, Math.min(r.height - tipH - 8, my - 12))}px`;
    } else {
      algoTip.classList.add("hidden");
    }
  });

  algoCanvas.addEventListener("mouseleave", () => {
    algoTip.classList.add("hidden");
    if (hoveredKempeIdx !== -1) {
      hoveredKempeIdx = -1;
      if (chartMode !== "algo") drawPrimaryChart();
    }
  });

  trafficCanvas.addEventListener("mousemove", e => {
    const r = trafficCanvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = trafficSlotRects.find(s => mx >= s.x && mx <= s.x + s.w && my >= s.y && my <= s.y + s.h);
    if (hit) {
      trafficTip.innerHTML = `<div style="font-weight:650;">${escapeHtml(hit.row.scenario)}</div><div>Cạnh xung đột |E|: <b>${hit.row.edges.toLocaleString("vi-VN")}</b></div><div>Welsh-Powell: <b>${hit.row.wp_shippers} Shipper</b> (${hit.row.wp_ms} ms)</div><div>DSATUR: <b>${hit.row.dsatur_shippers} Shipper</b></div>`;
      trafficTip.style.left = `${Math.min(r.width - 220, mx + 12)}px`;
      trafficTip.style.top = `${Math.max(8, my - 12)}px`;
      trafficTip.classList.remove("hidden");
    } else trafficTip.classList.add("hidden");
  });
  trafficCanvas.addEventListener("mouseleave", () => trafficTip.classList.add("hidden"));

  function formatCellNum(val, decimals = 2) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return "—";
    return decimals > 0 ? Number(val).toFixed(decimals) : String(Math.round(Number(val)));
  }

  function render() {
    if (!state.result?.benchmarks) return;
    updateKempeStrip();
    drawPrimaryChart();
    drawTrafficChart();

    const { algo_comparison, traffic_rows } = state.result.benchmarks;
    lastTableRows = buildNormalizedAlgoRows();

    algoTbody.innerHTML = lastTableRows.map(r => {
      const oDeltaBadge = r.deltaOrderImproved > 0
        ? ` <span class="tv5-delta-pill">-${r.deltaOrderImproved}</span>`
        : "";
      const kDeltaBadge = r.deltaKmImproved > 0
        ? ` <span class="tv5-delta-pill">-${r.deltaKmImproved}</span>`
        : "";
      return `
        <tr class="${r.isKempeRow ? "tv5-row-kempe" : ""}">
          <td style="font-weight:${r.isKempeRow ? "650" : "500"};">${escapeHtml(r.algorithm)}</td>
          <td class="mono num" style="font-weight:600;">${r.shippers}</td>
          <td class="mono num">${formatCellNum(r.order_spread, 0)}${oDeltaBadge}</td>
          <td class="mono num">${formatCellNum(r.km_spread, 2)}${kDeltaBadge}</td>
          <td class="mono num">${formatCellNum(r.km_std, 3)}</td>
          <td class="mono num">${r.kempe_swaps !== null ? formatCellNum(r.kempe_swaps, 0) : "—"}</td>
          <td class="mono num">${r.kempe_ms !== null ? formatCellNum(r.kempe_ms, 3) : "—"}</td>
          <td class="mono num">${r.elapsed_ms.toFixed(3)}</td>
        </tr>`;
    }).join("") + (algo_comparison.clique_lower_bound != null ? `
      <tr style="background:var(--bg);">
        <td style="font-weight:650;">Cận dưới Clique ω(G)</td>
        <td class="mono num accent-ok" style="font-weight:700;">${algo_comparison.clique_lower_bound}</td>
        <td class="mono num">—</td>
        <td class="mono num">—</td>
        <td class="mono num">—</td>
        <td class="mono num">—</td>
        <td class="mono num">—</td>
        <td class="mono num">—</td>
      </tr>` : "");

    trafficTbody.innerHTML = traffic_rows.map(r => `
      <tr>
        <td style="font-weight:500;">${escapeHtml(r.scenario)}</td>
        <td class="mono num">${r.edges.toLocaleString("vi-VN")}</td>
        <td class="mono num accent-primary" style="font-weight:600;">${r.wp_shippers}</td>
        <td class="mono num">${r.dsatur_shippers}</td>
      </tr>`).join("");
  }

  document.getElementById("exportBenchCsvBtn").addEventListener("click", () => {
    const rows = lastTableRows.length ? lastTableRows : buildNormalizedAlgoRows();
    if (!rows.length) return;
    const lines = [
      "Thuat_Toan,So_Shipper,Delta_Don,Delta_Km,Sigma_Km,So_Buoc_Swap,Thoi_Gian_Kempe_ms,Tong_Thoi_Gian_ms,Ghi_Chu",
    ];
    rows.forEach(r => {
      lines.push([
        csvEscape(r.algorithm),
        r.shippers,
        r.order_spread !== null ? r.order_spread : "",
        r.km_spread !== null ? Number(r.km_spread).toFixed(2) : "",
        r.km_std !== null ? Number(r.km_std).toFixed(3) : "",
        r.kempe_swaps !== null ? r.kempe_swaps : 0,
        r.kempe_ms !== null ? Number(r.kempe_ms).toFixed(3) : 0,
        Number(r.elapsed_ms).toFixed(3),
        csvEscape(r.note),
      ].join(","));
    });
    downloadTextCsv("Bang_4_1_Thuc_Nghiem_TPHCM.csv", lines.join("\n"));
  });

  return {
    render,
    drawAll: () => {
      updateKempeStrip();
      drawPrimaryChart();
      drawTrafficChart();
    },
  };
}
