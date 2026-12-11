/** Tab 1: Đồ thị xung đột kéo thả + Chạy từng bước Welsh-Powell + Ma trận kề + Bảng bậc đỉnh. */

import { escapeHtml, getThemeColors } from "./api.js?v=3";

const PYVIS_MAX_ORDERS = 60;
const MATRIX_MAX_ORDERS = 40;

export function createGraphView(state) {
  const canvas = document.getElementById("graphCanvas");
  const container = document.getElementById("graphContainer");
  const tooltip = document.getElementById("graphTooltip");
  const stepPill = document.getElementById("stepStatusPill");
  const replayBtn = document.getElementById("stepReplayBtn");
  const resetBtn = document.getElementById("resetLayoutBtn");
  const guardBanner = document.getElementById("pyvisGuardBanner");
  const orderTbody = document.getElementById("visitOrderTableBody");
  const adjMatrixWrap = document.getElementById("adjMatrixWrap");
  const adjMatrixMeta = document.getElementById("adjMatrixMeta");

  let nodes = [];
  let subset = [];
  let adjSets = [];
  let hoveredNode = -1;
  let selectedNode = -1;
  let draggingNode = -1;
  let replayStep = null;
  let replayTimer = null;
  let kempeSteps = [];
  let activeKempeIndex = -1;
  const kempeStepGroup = document.getElementById("kempeStepGroup");
const kempePrevBtn = document.getElementById("kempePrevBtn");
const kempeNextBtn = document.getElementById("kempeNextBtn");
const kempeStepLabel = document.getElementById("kempeStepLabel");

function syncKempeControls() {
  const show = Boolean(state.enableKempe && kempeSteps.length > 0);
  if (kempeStepGroup) {
    kempeStepGroup.classList.toggle("hidden", !show);
  }
  if (!show) return;

  const total = kempeSteps.length;
  const currentNum = activeKempeIndex >= 0 ? activeKempeIndex + 1 : 0;
  const stepObj = activeKempeIndex >= 0 ? kempeSteps[activeKempeIndex] : null;
  const swapInfo =
    stepObj && stepObj.from_color != null && stepObj.to_color != null
      ? ` (${stepObj.from_color} ↔ ${stepObj.to_color})`
      : "";

  if (kempeStepLabel) {
    kempeStepLabel.textContent = `Kempe: ${currentNum}/${total}${swapInfo}`;
  }
  if (kempePrevBtn) {
    kempePrevBtn.disabled = activeKempeIndex <= 0;
  }
  if (kempeNextBtn) {
    kempeNextBtn.disabled = activeKempeIndex >= total - 1;
  }
}

  function buildAdjSets(result) {
    const n = result.num_orders;
    const sets = Array.from({ length: n }, () => new Set());
    for (const [u, v] of result.edges) {
      sets[u].add(v);
      sets[v].add(u);
    }
    return sets;
  }

  function stopReplay() {
    if (replayTimer) {
      clearInterval(replayTimer);
      replayTimer = null;
    }
    replayStep = null;
    stepPill.classList.add("hidden");
    replayBtn.textContent = "▶ Từng bước";
  }

  function initLayout() {
    if (!state.result) return;
    const w = container.clientWidth || 560;
    const h = container.clientHeight || 380;
    const cx = w / 2;
    const cy = h / 2;
    const m = subset.length;
    const r = Math.min(w, h) * 0.36;

    const placed = subset.map((idx, pos) => {
      const ang = (2 * Math.PI * pos) / Math.max(1, m) - Math.PI / 2;
      return { idx, x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) };
    });

    for (let it = 0; it < 52; it++) {
      for (let i = 0; i < placed.length; i++) {
        let fx = 0, fy = 0;
        const a = placed[i];
        for (let j = 0; j < placed.length; j++) {
          if (i === j) continue;
          const b = placed[j];
          const dx = a.x - b.x, dy = a.y - b.y;
          const d = Math.hypot(dx, dy) || 1;
          const rep = 2550 / (d * d);
          fx += (dx / d) * rep;
          fy += (dy / d) * rep;
          if (adjSets[a.idx]?.has(b.idx)) {
            const pull = (d - (m <= 16 ? 128 : 88)) * 0.012;
            fx -= (dx / d) * pull;
            fy -= (dy / d) * pull;
          }
        }
        fx += (cx - a.x) * 0.02;
        fy += (cy - a.y) * 0.02;
        a.x = Math.max(32, Math.min(w - 32, a.x + Math.max(-11, Math.min(11, fx))));
        a.y = Math.max(32, Math.min(h - 32, a.y + Math.max(-11, Math.min(11, fy))));
      }
    }
    nodes = placed;
  }

  function draw() {
    if (!state.result) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const theme = getThemeColors();
    ctx.fillStyle = theme.card;
    ctx.fillRect(0, 0, w, h);

    const { orders, colors, shipper_colors, visit_order, degrees } = state.result;
    const nodeMap = new Map(nodes.map(n => [n.idx, n]));

    let coloredSet = null;
    let activeReplay = -1;
    if (replayStep !== null) {
      const sliced = visit_order.slice(0, replayStep);
      coloredSet = new Set(sliced);
      activeReplay = sliced[sliced.length - 1] ?? -1;
    }

    const focus = hoveredNode !== -1 ? hoveredNode : selectedNode;
    const activeKempeStep =
      replayStep === null && state.enableKempe && activeKempeIndex >= 0
        ? kempeSteps[activeKempeIndex]
        : null;
    const kempeNodeSet = new Set();
    const kempeEdgeSet = new Set();

    if (activeKempeStep) {
      const rawNodes =
        activeKempeStep.nodes ??
        activeKempeStep.chain ??
        activeKempeStep.vertices ??
        [];
      for (const u of rawNodes) {
        if (typeof u === "number") kempeNodeSet.add(u);
      }

      const rawEdges = activeKempeStep.edges ?? [];
      for (const edge of rawEdges) {
        if (Array.isArray(edge) && edge.length >= 2) {
          const a = Math.min(edge[0], edge[1]);
          const b = Math.max(edge[0], edge[1]);
          kempeEdgeSet.add(`${a}-${b}`);
        }
      }

      if (kempeEdgeSet.size === 0 && rawNodes.length > 1) {
        for (let i = 0; i < rawNodes.length - 1; i++) {
          const a = Math.min(rawNodes[i], rawNodes[i + 1]);
          const b = Math.max(rawNodes[i], rawNodes[i + 1]);
          if (adjSets[a]?.has(b)) {
            kempeEdgeSet.add(`${a}-${b}`);
          }
        }
      }
    }

    for (const a of nodes) {
      for (const v of adjSets[a.idx] || []) {
        if (v <= a.idx) continue;
        const b = nodeMap.get(v);
        if (!b) continue;
        const edgeKey = `${Math.min(a.idx, b.idx)}-${Math.max(a.idx, b.idx)}`;
const isKempeEdge = kempeEdgeSet.has(edgeKey);
const hi = focus !== -1 && (a.idx === focus || b.idx === focus);

ctx.beginPath();
ctx.moveTo(a.x, a.y);
ctx.lineTo(b.x, b.y);
ctx.strokeStyle = isKempeEdge ? "#f59e0b" : hi ? theme.primary : theme.border;
ctx.lineWidth = isKempeEdge ? 3.2 : hi ? 2.2 : 1.15;
ctx.globalAlpha = focus !== -1 && !hi && !isKempeEdge ? 0.22 : isKempeEdge ? 1 : 0.78;
ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    const baseR = nodes.length <= 16 ? 20 : 13;
    for (const nd of nodes) {
      const r = baseR + Math.min(5, (degrees[nd.idx] || 0) * 0.5);
      const isColored = coloredSet === null || coloredSet.has(nd.idx);
      const isFocused = nd.idx === focus || nd.idx === activeReplay;
      const isNeighbor = focus !== -1 && adjSets[focus]?.has(nd.idx);

      if (isFocused) {
        ctx.beginPath();
        ctx.arc(nd.x, nd.y, r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = theme.primary;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      const isKempeNode = kempeNodeSet.has(nd.idx);
if (isKempeNode) {
  ctx.beginPath();
  ctx.arc(nd.x, nd.y, r + 7, 0, Math.PI * 2);
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 2.4;
  ctx.stroke();
}

      ctx.beginPath();
      ctx.arc(nd.x, nd.y, r, 0, Math.PI * 2);
      const sid = colors[nd.idx];
      ctx.fillStyle = isColored ? (shipper_colors[String(sid)] || theme.primary) : theme.sidebar;
      ctx.fill();
      ctx.lineWidth = isNeighbor ? 2.2 : 1.7;
      ctx.strokeStyle = isNeighbor ? theme.fg : theme.card;
      ctx.stroke();

      ctx.fillStyle = isColored ? "#FFFFFF" : theme.muted;
      ctx.font = `600 ${nodes.length <= 20 ? 11 : 9}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(orders[nd.idx].id, nd.x, nd.y);
    }
  }

  function renderTablesAndSchedule() {
    const res = state.result;
    if (!res) return;
    const { orders, degrees, colors, shipper_colors, visit_order } = res;

    orderTbody.innerHTML = visit_order.map((u, step) => {
      const o = orders[u];
      const sid = colors[u];
      const hex = shipper_colors[String(sid)] || "#0071E3";
      return `
        <tr data-node="${u}" class="${selectedNode === u ? "selected" : ""}" style="cursor:pointer;">
          <td class="mono muted">${step + 1}</td>
          <td class="mono" style="font-weight:600;" title="${escapeHtml(o.address)}">${escapeHtml(o.id)}</td>
          <td class="mono">${escapeHtml(o.start)}–${escapeHtml(o.end)}</td>
          <td class="mono num" style="font-weight:600;">${degrees[u]}</td>
          <td class="center"><span class="sp-badge" style="background:${hex}">S${sid}</span></td>
        </tr>`;
    }).join("");

    orderTbody.querySelectorAll("tr").forEach(tr => {
      tr.addEventListener("click", () => {
        const idx = Number(tr.dataset.node);
        selectedNode = selectedNode === idx ? -1 : idx;
        renderTablesAndSchedule();
        draw();
      });
    });

    if (!adjMatrixWrap) return;
    const n = res.num_orders;
    const matIndices = n > MATRIX_MAX_ORDERS
      ? Array.from({ length: n }, (_, i) => i)
          .sort((a, b) => (degrees[b] - degrees[a]) || (a - b))
          .slice(0, MATRIX_MAX_ORDERS)
          .sort((a, b) => a - b)
      : Array.from({ length: n }, (_, i) => i);

    if (adjMatrixMeta) {
      adjMatrixMeta.textContent = n > MATRIX_MAX_ORDERS
        ? `Top ${matIndices.length}×${matIndices.length} / ${n} đỉnh`
        : `${n}×${n} · 0/1`;
    }

    const headerCells = matIndices.map(v => {
      const o = orders[v];
      const isSel = selectedNode === v;
      return `<th class="adj-col-head mono${isSel ? " adj-sel-head" : ""}" data-node="${v}" title="${escapeHtml(o.id)} · ${escapeHtml(o.address)} (bậc ${degrees[v]})">${escapeHtml(o.id)}</th>`;
    }).join("");

    const bodyRows = matIndices.map(u => {
      const ou = orders[u];
      const rowSel = selectedNode === u;
      const cells = matIndices.map(v => {
        const ov = orders[v];
        const isSel = rowSel || selectedNode === v;
        if (u === v) {
          return `<td class="adj-cell adj-diag${isSel ? " adj-sel" : ""}" title="${escapeHtml(ou.id)} – ${escapeHtml(ov.id)}: Đường chéo chính (0)">0</td>`;
        }
        const hasEdge = adjSets[u]?.has(v);
        if (hasEdge) {
          return `<td class="adj-cell adj-one${isSel ? " adj-sel" : ""}" data-node="${u}" title="${escapeHtml(ou.id)} – ${escapeHtml(ov.id)}: Xung đột (1)">1</td>`;
        }
        return `<td class="adj-cell adj-zero${isSel ? " adj-sel" : ""}" data-node="${u}" title="${escapeHtml(ou.id)} – ${escapeHtml(ov.id)}: Không xung đột (0)">0</td>`;
      }).join("");
      return `<tr><th class="adj-row-head mono${rowSel ? " adj-sel-head" : ""}" data-node="${u}" title="${escapeHtml(ou.id)} · ${escapeHtml(ou.address)} (bậc ${degrees[u]})">${escapeHtml(ou.id)}</th>${cells}</tr>`;
    }).join("");

    adjMatrixWrap.innerHTML = `
      <table class="adj-matrix-table">
        <thead>
          <tr><th class="adj-corner mono">A</th>${headerCells}</tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>`;

    adjMatrixWrap.querySelectorAll("[data-node]").forEach(el => {
      el.addEventListener("click", () => {
        const idx = Number(el.dataset.node);
        selectedNode = selectedNode === idx ? -1 : idx;
        renderTablesAndSchedule();
        draw();
      });
    });
  }

  function update(resetPositions = false) {
    stopReplay();
    const res = state.result;
    if (!res) return;
    adjSets = buildAdjSets(res);
    const n = res.num_orders;
    guardBanner.classList.toggle("hidden", n <= PYVIS_MAX_ORDERS);

    const nextSubset = n > PYVIS_MAX_ORDERS
      ? Array.from({ length: n }, (_, i) => i).sort((a, b) => (res.degrees[b] - res.degrees[a]) || (a - b)).slice(0, 40)
      : Array.from({ length: n }, (_, i) => i);

    const unchanged = !resetPositions && subset.length === nextSubset.length && subset.every((v, i) => v === nextSubset[i]);
    subset = nextSubset;
    if (selectedNode >= n) selectedNode = -1;
    if (!unchanged) initLayout();
    const ks = res.kempe_summary;
kempeSteps = Array.isArray(ks?.steps)
  ? ks.steps
  : Array.isArray(ks?.swap_history)
  ? ks.swap_history
  : Array.isArray(ks?.chains)
  ? ks.chains
  : [];
activeKempeIndex = kempeSteps.length > 0 ? 0 : -1;
syncKempeControls();

    renderTablesAndSchedule();
    draw();
  }

  function toggleReplay() {
    if (replayTimer) {
      stopReplay();
      draw();
      return;
    }
    if (!state.result || !state.result.visit_order.length) return;
    const total = state.result.visit_order.length;
    replayStep = 0;
    replayBtn.textContent = "■ Dừng";
    stepPill.classList.remove("hidden");

    const tick = () => {
      replayStep++;
      if (replayStep > total) {
        stopReplay();
        draw();
        return;
      }
      const u = state.result.visit_order[replayStep - 1];
      const o = state.result.orders[u];
      stepPill.textContent = `Bước ${replayStep}/${total} · Tô ${o.id} (bậc ${state.result.degrees[u]}) → Shipper ${state.result.colors[u]}`;
      draw();
    };
    tick();
    replayTimer = setInterval(tick, total <= 20 ? 600 : 180);
  }

  function findNodeAt(mx, my) {
    const hitR = nodes.length <= 16 ? 24 : 17;
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (Math.hypot(mx - nodes[i].x, my - nodes[i].y) <= hitR) return nodes[i];
    }
    return null;
  }

  replayBtn.addEventListener("click", toggleReplay);
  resetBtn.addEventListener("click", () => { initLayout(); draw(); });

  canvas.addEventListener("mousedown", e => {
    const r = canvas.getBoundingClientRect();
    const hit = findNodeAt(e.clientX - r.left, e.clientY - r.top);
    if (hit) {
      draggingNode = hit.idx;
      selectedNode = hit.idx;
      renderTablesAndSchedule();
      draw();
    }
  });
  window.addEventListener("mouseup", () => { draggingNode = -1; });
  canvas.addEventListener("mousemove", e => {
    if (!state.result) return;
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    if (draggingNode !== -1) {
      const nd = nodes.find(x => x.idx === draggingNode);
      if (nd) {
        nd.x = Math.max(24, Math.min(r.width - 24, mx));
        nd.y = Math.max(24, Math.min(r.height - 24, my));
        draw();
      }
      tooltip.classList.add("hidden");
      return;
    }
    const hit = findNodeAt(mx, my);
    const nh = hit ? hit.idx : -1;
    if (nh !== hoveredNode) {
      hoveredNode = nh;
      draw();
    }
    if (hit) {
      const o = state.result.orders[hit.idx];
      const sid = state.result.colors[hit.idx];
      const hex = state.result.shipper_colors[String(sid)] || "#0071E3";
      tooltip.innerHTML = `
        <div style="font-weight:650;display:flex;align-items:center;gap:6px;">
          <span class="color-dot" style="background:${escapeHtml(hex)}"></span>${escapeHtml(o.id)} · Shipper ${sid}
        </div>
        <div class="muted">${escapeHtml(o.address)}</div>
        <div class="mono" style="margin-top:3px;">${escapeHtml(o.start)}–${escapeHtml(o.end)} · deg = ${state.result.degrees[hit.idx]}</div>`;
      tooltip.style.left = `${Math.min(r.width - 230, mx + 14)}px`;
      tooltip.style.top = `${Math.max(8, my - 14)}px`;
      tooltip.classList.remove("hidden");
    } else {
      tooltip.classList.add("hidden");
    }
  });
  canvas.addEventListener("mouseleave", () => {
    hoveredNode = -1;
    tooltip.classList.add("hidden");
    draw();
  });
kempePrevBtn?.addEventListener("click", () => {
  if (!kempeSteps.length || activeKempeIndex <= 0) return;
  activeKempeIndex -= 1;
  syncKempeControls();
  draw();
});

kempeNextBtn?.addEventListener("click", () => {
  if (!kempeSteps.length || activeKempeIndex >= kempeSteps.length - 1) return;
  activeKempeIndex += 1;
  syncKempeControls();
  draw();
});
  return {
    update,
    draw,
    resize: () => {
      if (!nodes.length) initLayout();
      draw();
    },
    relayout: () => {
      initLayout();
      draw();
    },
    stopReplay,
  };
}