/** Tab 4: Thực nghiệm & So sánh (2 Biểu đồ Canvas có Hover Tooltip + 2 Bảng số liệu từ Python core/benchmark.py). */

import { downloadTextCsv, getThemeColors } from "./api.js?v=3";

export function createChartsView(state) {
  const algoCanvas = document.getElementById("algoChartCanvas");
  const algoBox = document.getElementById("algoChartContainer");
  const algoTip = document.getElementById("algoChartTooltip");
  const trafficCanvas = document.getElementById("trafficChartCanvas");
  const trafficBox = document.getElementById("trafficChartContainer");
  const trafficTip = document.getElementById("trafficChartTooltip");
  const algoTbody = document.getElementById("benchAlgoTableBody");
  const trafficTbody = document.getElementById("benchTrafficTableBody");

  let algoBarRects = [];
  let trafficSlotRects = [];

  function niceAxisMax(rawMax, headroom = 1.24) {
    const safe = Math.max(0, Number(rawMax) || 0);
    if (safe <= 0) return 4;
    return Math.max(4, Math.ceil((safe * headroom) / 4) * 4);
  }

  function formatAxisTick(val) {
    const num = Math.round(Number(val) || 0);
    if (num >= 10000) return `${(num / 1000).toFixed(0)}k`;
    if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(num);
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
    const rows = bench.rows;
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

    const cols = [theme.muted, theme.primary, theme.success];
    const slotW = cw / rows.length;
    const barW = Math.min(58, slotW * 0.44);
    algoBarRects = [];

    rows.forEach((r, idx) => {
      const cx = pad.left + slotW * (idx + 0.5);
      const bh = (r.shippers / maxV) * ch;
      const y = pad.top + ch - bh;
      algoBarRects.push({ x: cx - slotW * 0.42, y: pad.top, w: slotW * 0.84, h: ch, row: r, color: cols[idx] });

      if (bh > 0) {
        const radius = Math.min(8, bh);
        ctx.fillStyle = cols[idx];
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

  // Interactive hover tooltips
  algoCanvas.addEventListener("mousemove", e => {
    const r = algoCanvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = algoBarRects.find(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
    if (hit) {
      const orderCount = state.result?.num_orders ?? 0;
      algoTip.innerHTML = `<div style="font-weight:650;color:${hit.color};">${hit.row.algorithm}</div><div>Quy mô: <b>${orderCount} đơn</b> · Shipper: <b>${hit.row.shippers}</b></div><div class="mono">Thời gian: ${hit.row.elapsed_ms.toFixed(3)} ms</div><div class="muted">${hit.row.note}</div>`;
      algoTip.style.left = `${Math.min(r.width - 210, mx + 12)}px`;
      algoTip.style.top = `${Math.max(8, my - 12)}px`;
      algoTip.classList.remove("hidden");
    } else algoTip.classList.add("hidden");
  });
  algoCanvas.addEventListener("mouseleave", () => algoTip.classList.add("hidden"));

  trafficCanvas.addEventListener("mousemove", e => {
    const r = trafficCanvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const hit = trafficSlotRects.find(s => mx >= s.x && mx <= s.x + s.w && my >= s.y && my <= s.y + s.h);
    if (hit) {
      trafficTip.innerHTML = `<div style="font-weight:650;">${hit.row.scenario}</div><div>Cạnh xung đột |E|: <b>${hit.row.edges.toLocaleString("vi-VN")}</b></div><div>Welsh-Powell: <b>${hit.row.wp_shippers} Shipper</b> (${hit.row.wp_ms} ms)</div><div>DSATUR: <b>${hit.row.dsatur_shippers} Shipper</b></div>`;
      trafficTip.style.left = `${Math.min(r.width - 220, mx + 12)}px`;
      trafficTip.style.top = `${Math.max(8, my - 12)}px`;
      trafficTip.classList.remove("hidden");
    } else trafficTip.classList.add("hidden");
  });
  trafficCanvas.addEventListener("mouseleave", () => trafficTip.classList.add("hidden"));

  function render() {
    if (!state.result?.benchmarks) return;
    drawAlgoChart();
    drawTrafficChart();

    const { algo_comparison, traffic_rows } = state.result.benchmarks;
    algoTbody.innerHTML = algo_comparison.rows.map(r => `
      <tr>
        <td style="font-weight:500;">${r.algorithm}</td>
        <td class="mono num" style="font-weight:600;">${r.shippers}</td>
        <td class="mono num">${r.elapsed_ms.toFixed(3)}</td>
        <td class="num muted">${r.note}</td>
      </tr>`).join("") + (algo_comparison.clique_lower_bound != null ? `
      <tr style="background:var(--bg);">
        <td style="font-weight:650;">Cận dưới Clique ω(G)</td>
        <td class="mono num accent-ok" style="font-weight:700;">${algo_comparison.clique_lower_bound}</td>
        <td class="mono num">—</td>
        <td class="num muted">Ngưỡng tối ưu</td>
      </tr>` : "");

    trafficTbody.innerHTML = traffic_rows.map(r => `
      <tr>
        <td style="font-weight:500;">${r.scenario}</td>
        <td class="mono num">${r.edges.toLocaleString("vi-VN")}</td>
        <td class="mono num accent-primary" style="font-weight:600;">${r.wp_shippers}</td>
        <td class="mono num">${r.dsatur_shippers}</td>
      </tr>`).join("");
  }

  document.getElementById("exportBenchCsvBtn").addEventListener("click", () => {
    const bench = state.result?.benchmarks?.algo_comparison;
    if (!bench) return;
    const lines = ["Thuat_Toan,So_Shipper,Thoi_Gian_ms,Ghi_Chu"];
    bench.rows.forEach(r => lines.push(`"${r.algorithm}",${r.shippers},${r.elapsed_ms},"${r.note}"`));
    downloadTextCsv("Bang_4_1_Thuc_Nghiem_TPHCM.csv", lines.join("\n"));
  });

  return { render, drawAll: () => { drawAlgoChart(); drawTrafficChart(); } };
}
