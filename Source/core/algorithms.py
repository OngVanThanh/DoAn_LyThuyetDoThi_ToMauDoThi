"""Các thuật toán Tô màu Đồ thị cài đặt thuần Python 100%: Welsh-Powell + Greedy và DSATUR."""

from __future__ import annotations

import time
from typing import Sequence

import networkx as nx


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
