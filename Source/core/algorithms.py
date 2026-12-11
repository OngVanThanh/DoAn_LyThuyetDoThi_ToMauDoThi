"""Các thuật toán Tô màu Đồ thị & Hậu tối ưu Chuỗi Kempe (BFS/DFS) thuần Python 100%."""

from __future__ import annotations

from collections import deque
import math
import time
from typing import Any, Sequence

import networkx as nx

from config import (
    KEMPE_DEFAULT_MODE,
    KEMPE_DEFAULT_TRAVERSAL,
    KEMPE_MAX_ITERS,
    KEMPE_MODE_WEIGHTS,
    KEMPE_TIME_BUDGET_SEC,
    KEMPE_VALID_MODES,
    KEMPE_VALID_TRAVERSALS,
)
from core.models import BalanceMetrics, KempeSwapStep, Order
from services.routing_service import compute_depot_distances_km, compute_shipper_route_km


def welsh_powell_greedy(
    adj: dict[int, set[int]],
    sort_by_degree: bool = True,
    custom_order: Sequence[int] | None = None,
) -> tuple[dict[int, int], list[int], float]:
    """Tô màu đồ thị bằng Welsh-Powell (sắp xếp bậc giảm dần) + Tô màu tham lam từng đỉnh.

    Quy tắc phá hòa cố định: `(-len(adj[u]), u)` để khớp 100% bài giải tay.
    Độ phức tạp: O(V log V + E).

    Trả về:
        (colors {node: color_id>=1}, visit_order, elapsed_ms)
    """
    t0 = time.perf_counter()
    if custom_order is not None:
        order = list(custom_order)
    elif sort_by_degree:
        order = sorted(adj.keys(), key=lambda u: (-len(adj[u]), u))
    else:
        order = sorted(adj.keys())

    colors: dict[int, int] = {}
    for u in order:
        used_colors = {colors[v] for v in adj[u] if v in colors}
        color = 1
        while color in used_colors:
            color += 1
        colors[u] = color

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return colors, order, elapsed_ms


def dsatur_coloring(
    adj: dict[int, set[int]],
) -> tuple[dict[int, int], list[int], float]:
    """Tô màu đồ thị bằng thuật toán DSATUR (ưu tiên đỉnh có bậc bão hòa lớn nhất).

    Quy tắc phá hòa: bậc bão hòa giảm dần -> bậc đỉnh giảm dần -> chỉ số đỉnh tăng dần.
    """
    t0 = time.perf_counter()
    uncolored = set(adj.keys())
    neighbor_colors: dict[int, set[int]] = {u: set() for u in adj}
    colors: dict[int, int] = {}
    visit_order: list[int] = []

    while uncolored:
        best_u = max(
            uncolored,
            key=lambda u: (len(neighbor_colors[u]), len(adj[u]), -u),
        )
        used = neighbor_colors[best_u]
        color = 1
        while color in used:
            color += 1
        colors[best_u] = color
        visit_order.append(best_u)
        uncolored.remove(best_u)

        for v in adj[best_u]:
            if v in uncolored:
                neighbor_colors[v].add(color)

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return colors, visit_order, elapsed_ms


def is_valid_coloring(adj: dict[int, set[int]], colors: dict[int, int]) -> bool:
    """Kiểm tra tính hợp lệ của bảng màu: mọi đỉnh đã tô màu >= 1 và không có cạnh trùng màu."""
    if set(colors.keys()) != set(adj.keys()):
        return False
    for u, neighbors in adj.items():
        cu = colors.get(u, 0)
        if not isinstance(cu, int) or cu < 1:
            return False
        for v in neighbors:
            if colors.get(v) == cu:
                return False
    return True


def compute_clique_lower_bound(adj: dict[int, set[int]], max_nodes: int = 30) -> int | None:
    """Tính cận dưới lý thuyết Clique Number omega(G) <= chi(G) trên đồ thị nhỏ (|V| <= 30)."""
    n = len(adj)
    if n == 0:
        return 0
    if n > max_nodes:
        return None
    graph = nx.Graph()
    graph.add_nodes_from(adj.keys())
    for u, neighbors in adj.items():
        for v in neighbors:
            if u < v:
                graph.add_edge(u, v)
    return max((len(c) for c in nx.find_cliques(graph)), default=0)


def find_kempe_chain(
    adj: dict[int, set[int]],
    colors: dict[int, int],
    start_node: int,
    color_a: int,
    color_b: int,
    traversal: str = KEMPE_DEFAULT_TRAVERSAL,
    _groups: dict[int, set[int]] | None = None,
) -> list[int]:
    """Tìm thành phần liên thông 2 màu (chuỗi Kempe) chứa `start_node` trong G[V_a ∪ V_b].

    Hỗ trợ tường minh cả hai phương pháp duyệt:
      - ``bfs``: Tìm kiếm theo chiều rộng dùng hàng đợi ``collections.deque``.
      - ``dfs``: Tìm kiếm theo chiều sâu dùng ngăn xếp lặp (an toàn cho đồ thị lớn N=500).

    Trả về danh sách đỉnh theo đúng thứ tự duyệt BFS/DFS. Tập đỉnh (``set``) giữa BFS và DFS
    luôn trùng khớp 100% trên mọi đồ thị.
    """
    method = str(traversal or "").strip().lower()
    if method not in KEMPE_VALID_TRAVERSALS:
        raise ValueError(
            f"Phương pháp duyệt chuỗi Kempe không hợp lệ: {traversal!r} (chỉ hỗ trợ 'bfs' hoặc 'dfs')."
        )
    if color_a == color_b:
        raise ValueError("Hai màu của chuỗi Kempe phải khác nhau.")
    if start_node not in adj or colors.get(start_node) not in (color_a, color_b):
        return []

    def _next_neighbors(u: int) -> list[int]:
        other = color_b if colors[u] == color_a else color_a
        nbrs = adj[u]
        if _groups is not None:
            g_other = _groups.get(other)
            if not g_other:
                return []
            if len(g_other) <= len(nbrs):
                return sorted(v for v in g_other if v in nbrs)
        return sorted(v for v in nbrs if colors.get(v) == other)

    visited: set[int] = {start_node}
    chain: list[int] = []

    if method == "bfs":
        queue: deque[int] = deque([start_node])
        while queue:
            u = queue.popleft()
            chain.append(u)
            for v in _next_neighbors(u):
                if v not in visited:
                    visited.add(v)
                    queue.append(v)
    else:
        stack: list[int] = [start_node]
        while stack:
            u = stack.pop()
            chain.append(u)
            for v in reversed(_next_neighbors(u)):
                if v not in visited:
                    visited.add(v)
                    stack.append(v)

    return chain


def compute_balance_metrics(
    colors: dict[int, int],
    orders: Sequence[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: Sequence[float] | None = None,
) -> BalanceMetrics:
    """Tính đầy đủ chỉ số cân bằng tải (số đơn & quãng đường km) cho bảng màu hiện tại."""
    if not colors or not orders:
        return BalanceMetrics.from_loads([], [])

    k = max(colors.values(), default=0)
    if k <= 0:
        return BalanceMetrics.from_loads([], [])

    depot_dists = list(depot_dists_km) if depot_dists_km is not None else compute_depot_distances_km(orders)
    orders_list = list(orders)

    groups: dict[int, list[int]] = {c: [] for c in range(1, k + 1)}
    for u, c in colors.items():
        if 1 <= c <= k:
            groups[c].append(u)

    orders_per_shipper = [len(groups[c]) for c in range(1, k + 1)]
    km_per_shipper = [
        compute_shipper_route_km(groups[c], orders_list, dist_matrix_km, depot_dists)
        for c in range(1, k + 1)
    ]
    return BalanceMetrics.from_loads(orders_per_shipper, km_per_shipper)


def kempe_objective_cost(
    order_spread: int,
    order_std: float,
    km_spread: float,
    km_std: float,
    total_km: float,
    mode: str = KEMPE_DEFAULT_MODE,
) -> float:
    """Hàm mục tiêu tổng hợp đo độ mất cân bằng số đơn và quãng đường theo chế độ ưu tiên."""
    m = str(mode or "").strip().lower()
    if m not in KEMPE_VALID_MODES:
        raise ValueError(
            f"Chế độ cân bằng Kempe không hợp lệ: {mode!r} (chỉ hỗ trợ 'balanced', 'orders', 'distance')."
        )
    w = KEMPE_MODE_WEIGHTS[m]
    return (
        w["order_spread"] * float(order_spread)
        + w["order_std"] * float(order_std)
        + w["km_spread"] * float(km_spread)
        + w["km_std"] * float(km_std)
        + w["total_km"] * float(total_km)
    )


def balance_coloring_kempe(
    adj: dict[int, set[int]],
    colors: dict[int, int],
    orders: Sequence[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: Sequence[float] | None = None,
    traversal: str = KEMPE_DEFAULT_TRAVERSAL,
    mode: str = KEMPE_DEFAULT_MODE,
    max_iters: int = KEMPE_MAX_ITERS,
    time_budget_sec: float = KEMPE_TIME_BUDGET_SEC,
) -> dict[str, Any]:
    """Hậu tối ưu san đều số đơn và quãng đường Shipper bằng Hoán đổi chuỗi Kempe (BFS/DFS).

    Đảm bảo 3 bất biến toán học:
      1. ``is_valid_coloring(adj, new_colors) is True`` (0 xung đột mới).
      2. Giữ nguyên số Shipper tối thiểu ``k`` (không phát sinh thêm Shipper).
      3. Hàm chi phí cân bằng đơn điệu không tăng (``cost_after <= cost_before``).
    """
    method = str(traversal or "").strip().lower()
    if method not in KEMPE_VALID_TRAVERSALS:
        raise ValueError(
            f"Phương pháp duyệt chuỗi Kempe không hợp lệ: {traversal!r} (chỉ hỗ trợ 'bfs' hoặc 'dfs')."
        )
    norm_mode = str(mode or "").strip().lower()
    if norm_mode not in KEMPE_VALID_MODES:
        raise ValueError(
            f"Chế độ cân bằng Kempe không hợp lệ: {mode!r} (chỉ hỗ trợ 'balanced', 'orders', 'distance')."
        )

    t0 = time.perf_counter()
    orders_list = list(orders)
    depot_dists = list(depot_dists_km) if depot_dists_km is not None else compute_depot_distances_km(orders_list)

    orig_colors = dict(colors)
    cur_colors = dict(colors)
    before_metrics = compute_balance_metrics(orig_colors, orders_list, dist_matrix_km, depot_dists)

    k = max(cur_colors.values(), default=0)
    if k <= 1 or len(orders_list) <= 1 or max_iters <= 0:
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return {
            "colors": cur_colors,
            "colors_before": orig_colors,
            "before_metrics": before_metrics,
            "after_metrics": before_metrics,
            "steps": [],
            "step_dicts": [],
            "traversal": method,
            "mode": norm_mode,
            "num_swaps": 0,
            "elapsed_ms": elapsed_ms,
        }

    groups: dict[int, set[int]] = {c: set() for c in range(1, k + 1)}
    for u, c in cur_colors.items():
        if 1 <= c <= k:
            groups[c].add(u)

    cnts: list[int] = [0] + [len(groups[c]) for c in range(1, k + 1)]
    kms: list[float] = [0.0] + [
        compute_shipper_route_km(groups[c], orders_list, dist_matrix_km, depot_dists)
        for c in range(1, k + 1)
    ]

    sum_c = sum(cnts[1:])
    sum_c2 = sum(x * x for x in cnts[1:])
    sum_k = sum(kms[1:])
    sum_k2 = sum(x * x for x in kms[1:])

    def _eval_cost(o_sp: int, c2_tot: int, k_sp: float, k_tot: float, k2_tot: float) -> float:
        o_mean = sum_c / k
        o_std = math.sqrt(max(0.0, (c2_tot / k) - (o_mean * o_mean)))
        k_mean = k_tot / k
        k_std = math.sqrt(max(0.0, (k2_tot / k) - (k_mean * k_mean)))
        return kempe_objective_cost(o_sp, o_std, k_sp, k_std, k_tot, mode=norm_mode)

    cur_order_spread = max(cnts[1:]) - min(cnts[1:])
    cur_km_spread = max(kms[1:]) - min(kms[1:])
    cur_cost = _eval_cost(cur_order_spread, sum_c2, cur_km_spread, sum_k, sum_k2)

    steps: list[KempeSwapStep] = []
    step_dicts: list[dict[str, Any]] = []
    top_m = 8 if k > 20 else k

    for _ in range(max_iters):
        if time_budget_sec > 0 and (time.perf_counter() - t0) > time_budget_sec:
            break

        best_cost = cur_cost
        best_tie: tuple[int, int, int] | None = None
        best_move: tuple[
            int,
            int,
            list[int],
            set[int],
            set[int],
            float,
            float,
            int,
            float,
            float,
            int,
            float,
        ] | None = None

        if k <= 20:
            candidate_pairs = [(c1, c2) for c1 in range(1, k + 1) for c2 in range(c1 + 1, k + 1)]
        else:
            by_ord = sorted(range(1, k + 1), key=lambda c: (-cnts[c], -kms[c], c))
            by_km = sorted(range(1, k + 1), key=lambda c: (-kms[c], -cnts[c], c))
            heavies = list(dict.fromkeys(by_ord[:top_m] + by_km[:top_m]))
            lights = list(dict.fromkeys(by_ord[-top_m:] + by_km[-top_m:]))
            seen_pairs: set[tuple[int, int]] = set()
            candidate_pairs = []
            for a in heavies:
                for b in lights:
                    if a == b:
                        continue
                    pair = (a, b) if a < b else (b, a)
                    if pair not in seen_pairs:
                        seen_pairs.add(pair)
                        candidate_pairs.append(pair)

        for c1, c2 in candidate_pairs:
            if not groups[c1] or not groups[c2]:
                continue
            checked: set[int] = set()
            pool = sorted(groups[c1] | groups[c2])
            for start in pool:
                if start in checked:
                    continue
                comp = find_kempe_chain(
                    adj,
                    cur_colors,
                    start,
                    c1,
                    c2,
                    traversal=method,
                    _groups=groups,
                )
                checked.update(comp)

                in_c1 = [u for u in comp if cur_colors[u] == c1]
                in_c2 = [u for u in comp if cur_colors[u] == c2]
                if len(in_c1) == cnts[c1] and len(in_c2) == cnts[c2]:
                    continue  # Hoán đổi cả 2 tập màu chỉ là đổi nhãn Shipper

                new_g1 = (groups[c1] - set(in_c1)) | set(in_c2)
                new_g2 = (groups[c2] - set(in_c2)) | set(in_c1)
                if not new_g1 or not new_g2:
                    continue

                new_cnt1, new_cnt2 = len(new_g1), len(new_g2)
                new_km1 = compute_shipper_route_km(new_g1, orders_list, dist_matrix_km, depot_dists)
                new_km2 = compute_shipper_route_km(new_g2, orders_list, dist_matrix_km, depot_dists)

                old_cnt1, old_cnt2 = cnts[c1], cnts[c2]
                old_km1, old_km2 = kms[c1], kms[c2]

                cand_c2 = (
                    sum_c2
                    - old_cnt1 * old_cnt1
                    - old_cnt2 * old_cnt2
                    + new_cnt1 * new_cnt1
                    + new_cnt2 * new_cnt2
                )
                cand_k = sum_k - old_km1 - old_km2 + new_km1 + new_km2
                cand_k2 = (
                    sum_k2
                    - old_km1 * old_km1
                    - old_km2 * old_km2
                    + new_km1 * new_km1
                    + new_km2 * new_km2
                )

                cnts[c1], cnts[c2] = new_cnt1, new_cnt2
                kms[c1], kms[c2] = new_km1, new_km2
                cand_o_sp = max(cnts[1:]) - min(cnts[1:])
                cand_k_sp = max(kms[1:]) - min(kms[1:])
                cnts[c1], cnts[c2] = old_cnt1, old_cnt2
                kms[c1], kms[c2] = old_km1, old_km2

                cand_cost = _eval_cost(cand_o_sp, cand_c2, cand_k_sp, cand_k, cand_k2)
                tie_key = (c1, c2, min(comp))
                if cand_cost < best_cost - 1e-6 or (
                    best_move is not None
                    and abs(cand_cost - best_cost) <= 1e-6
                    and best_tie is not None
                    and tie_key < best_tie
                ):
                    best_cost = cand_cost
                    best_tie = tie_key
                    best_move = (
                        c1,
                        c2,
                        comp,
                        new_g1,
                        new_g2,
                        new_km1,
                        new_km2,
                        cand_c2,
                        cand_k,
                        cand_k2,
                        cand_o_sp,
                        cand_k_sp,
                    )

        if best_move is None:
            break

        (
            c1,
            c2,
            comp,
            new_g1,
            new_g2,
            new_km1,
            new_km2,
            cand_c2,
            cand_k,
            cand_k2,
            cand_o_sp,
            cand_k_sp,
        ) = best_move

        # Xác định chiều hiển thị chính (từ Shipper tải nặng hơn sang nhẹ hơn)
        if (cnts[c1], kms[c1]) >= (cnts[c2], kms[c2]):
            from_shipper, to_shipper = c1, c2
        else:
            from_shipper, to_shipper = c2, c1

        moved_orders: list[dict[str, Any]] = []
        moved_order_ids: list[str] = []
        for u in comp:
            old_c = cur_colors[u]
            new_c = c2 if old_c == c1 else c1
            cur_colors[u] = new_c
            oid = orders_list[u].id
            moved_order_ids.append(oid)
            moved_orders.append(
                {
                    "order_id": oid,
                    "id": oid,
                    "node": u,
                    "from_shipper": old_c,
                    "to_shipper": new_c,
                }
            )

        comp_set = set(comp)
        chain_edges = [
            [u, v]
            for u in sorted(comp_set)
            for v in sorted(adj[u])
            if v in comp_set and u < v
        ]

        step_num = len(steps) + 1
        step_obj = KempeSwapStep(
            step_index=step_num,
            from_shipper=from_shipper,
            to_shipper=to_shipper,
            chain_nodes=list(comp),
            moved_order_ids=moved_order_ids,
            moved_orders=moved_orders,
            order_spread_before=cur_order_spread,
            order_spread_after=cand_o_sp,
            km_spread_before=round(cur_km_spread, 2),
            km_spread_after=round(cand_k_sp, 2),
        )
        steps.append(step_obj)

        step_dict = {
            **step_obj.to_dict(),
            "step": step_num,
            "c1": c1,
            "c2": c2,
            "from_color": f"S{from_shipper}",
            "to_color": f"S{to_shipper}",
            "traversal": method,
            "nodes": list(comp),
            "edges": chain_edges,
        }
        step_dicts.append(step_dict)

        groups[c1], groups[c2] = new_g1, new_g2
        cnts[c1], cnts[c2] = len(new_g1), len(new_g2)
        kms[c1], kms[c2] = new_km1, new_km2
        sum_c2, sum_k, sum_k2 = cand_c2, cand_k, cand_k2
        cur_order_spread = cand_o_sp
        cur_km_spread = cand_k_sp
        cur_cost = best_cost

    if not is_valid_coloring(adj, cur_colors):
        raise RuntimeError("Kempe Chain Swap vi phạm tính hợp lệ tô màu đồ thị.")

    after_metrics = compute_balance_metrics(cur_colors, orders_list, dist_matrix_km, depot_dists)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 3)

    return {
        "colors": cur_colors,
        "colors_before": orig_colors,
        "before_metrics": before_metrics,
        "after_metrics": after_metrics,
        "steps": steps,
        "step_dicts": step_dicts,
        "traversal": method,
        "mode": norm_mode,
        "num_swaps": len(steps),
        "elapsed_ms": elapsed_ms,
    }
