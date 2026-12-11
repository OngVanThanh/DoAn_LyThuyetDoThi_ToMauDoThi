"""Mô-đun thực nghiệm so sánh thuật toán, đối chiếu Kempe (BFS/DFS) và tốc độ giao thông TP.HCM."""

from __future__ import annotations

import random
from typing import Any, Sequence

from config import KEMPE_DEFAULT_MODE, KEMPE_DEFAULT_TRAVERSAL
from core.algorithms import (
    balance_coloring_kempe,
    compute_balance_metrics,
    compute_clique_lower_bound,
    dsatur_coloring,
    welsh_powell_greedy,
)
from core.graph_builder import build_conflict_graph, count_edges
from core.models import Order
from services.routing_service import compute_depot_distances_km, get_distance_matrix_km


def run_ordering_comparison(
    adj: dict[int, set[int]],
    random_trials: int = 20,
    seed: int = 42,
    orders: Sequence[Order] | None = None,
    dist_matrix_km: list[list[float]] | None = None,
    depot_dists_km: Sequence[float] | None = None,
    enable_kempe: bool = False,
    kempe_traversal: str = KEMPE_DEFAULT_TRAVERSAL,
    kempe_mode: str = KEMPE_DEFAULT_MODE,
    include_bfs_dfs: bool = False,
) -> dict[str, Any]:
    """So sánh Greedy ngẫu nhiên, Welsh-Powell, DSATUR và (tùy chọn) hậu tối ưu Kempe BFS/DFS."""
    nodes = sorted(adj.keys())
    rng = random.Random(seed)

    has_spatial = bool(orders is not None and dist_matrix_km is not None and len(orders) == len(adj))
    depot_dists = (
        list(depot_dists_km)
        if depot_dists_km is not None
        else (compute_depot_distances_km(orders) if has_spatial and orders is not None else None)
    )

    rand_shippers: list[int] = []
    rand_times: list[float] = []
    last_rand_colors: dict[int, int] = {}
    for _ in range(max(1, random_trials)):
        perm = nodes[:]
        rng.shuffle(perm)
        colors, _, elapsed_ms = welsh_powell_greedy(adj, sort_by_degree=False, custom_order=perm)
        last_rand_colors = colors
        rand_shippers.append(max(colors.values(), default=0))
        rand_times.append(elapsed_ms)

    wp_colors, _, wp_ms = welsh_powell_greedy(adj, sort_by_degree=True)
    wp_shippers = max(wp_colors.values(), default=0)

    ds_colors, _, ds_ms = dsatur_coloring(adj)
    ds_shippers = max(ds_colors.values(), default=0)

    clique_lb = compute_clique_lower_bound(adj)
    avg_rand_shippers = sum(rand_shippers) / len(rand_shippers)
    avg_rand_ms = sum(rand_times) / len(rand_times)

    saved_pct = (
        ((avg_rand_shippers - wp_shippers) / avg_rand_shippers) * 100.0
        if avg_rand_shippers > 0
        else 0.0
    )

    def _attach_balance(row: dict[str, Any], colors_map: dict[int, int]) -> dict[str, Any]:
        if not has_spatial or orders is None or dist_matrix_km is None:
            return row
        bm = compute_balance_metrics(colors_map, orders, dist_matrix_km, depot_dists)
        row["order_spread"] = bm.order_spread
        row["order_std"] = bm.order_std
        row["km_spread"] = bm.km_spread
        row["km_std"] = bm.km_std
        row["total_km"] = bm.total_km
        row["balance"] = bm.to_dict()
        return row

    rows: list[dict[str, Any]] = [
        _attach_balance(
            {
                "algorithm": f"Greedy ngẫu nhiên (TB {len(rand_shippers)} lần)",
                "short_name": "Greedy ngẫu nhiên",
                "shippers": round(avg_rand_shippers, 2),
                "elapsed_ms": round(avg_rand_ms, 3),
                "note": f"Biên độ {min(rand_shippers)}–{max(rand_shippers)} Shipper",
            },
            last_rand_colors,
        ),
        _attach_balance(
            {
                "algorithm": "Welsh-Powell + Greedy",
                "short_name": "Welsh-Powell",
                "shippers": wp_shippers,
                "elapsed_ms": round(wp_ms, 3),
                "note": "Thuật toán chính — O(V log V + E)",
            },
            wp_colors,
        ),
        _attach_balance(
            {
                "algorithm": "DSATUR (Bậc bão hòa)",
                "short_name": "DSATUR",
                "shippers": ds_shippers,
                "elapsed_ms": round(ds_ms, 3),
                "note": "Thuật toán đối chứng",
            },
            ds_colors,
        ),
    ]

    if enable_kempe and has_spatial and orders is not None and dist_matrix_km is not None:
        traversals: list[str] = (
            ["bfs", "dfs"]
            if include_bfs_dfs
            else [str(kempe_traversal or KEMPE_DEFAULT_TRAVERSAL).strip().lower()]
        )
        for trav in traversals:
            k_res = balance_coloring_kempe(
                adj,
                wp_colors,
                orders,
                dist_matrix_km,
                depot_dists_km=depot_dists,
                traversal=trav,
                mode=kempe_mode,
            )
            bm_bef = k_res["before_metrics"]
            bm_aft = k_res["after_metrics"]
            d_ord = bm_bef.order_spread - bm_aft.order_spread
            d_km = round(bm_bef.km_spread - bm_aft.km_spread, 2)
            note_parts = [f"Hậu tối ưu chuỗi Kempe ({trav.upper()})"]
            if d_ord > 0:
                note_parts.append(f"giảm {d_ord} Δ đơn")
            if d_km > 0:
                note_parts.append(f"giảm {d_km} Δ km")

            rows.append(
                {
                    "algorithm": f"WP + Kempe ({trav.upper()})",
                    "short_name": f"Kempe ({trav.upper()})",
                    "shippers": max(k_res["colors"].values(), default=0),
                    "order_spread": bm_aft.order_spread,
                    "order_std": bm_aft.order_std,
                    "km_spread": bm_aft.km_spread,
                    "km_std": bm_aft.km_std,
                    "total_km": bm_aft.total_km,
                    "balance_after": bm_aft.to_dict(),
                    "is_kempe": True,
                    "kempe_enabled": True,
                    "kempe_traversal": trav,
                    "kempe_swaps": k_res["num_swaps"],
                    "kempe_ms": k_res["elapsed_ms"],
                    "elapsed_ms": round(wp_ms + k_res["elapsed_ms"], 3),
                    "total_ms": round(wp_ms + k_res["elapsed_ms"], 3),
                    "note": " · ".join(note_parts),
                }
            )

    return {
        "num_nodes": len(adj),
        "num_edges": count_edges(adj),
        "clique_lower_bound": clique_lb,
        "wp_saved_vs_random_pct": round(saved_pct, 2),
        "rows": rows,
    }


def run_kempe_comparison(
    adj: dict[int, set[int]],
    base_colors: dict[int, int],
    orders: Sequence[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: Sequence[float] | None = None,
    mode: str = KEMPE_DEFAULT_MODE,
) -> dict[str, Any]:
    """Đối chiếu trực tiếp Trước Kempe vs Sau Kempe (BFS) vs Sau Kempe (DFS) trên cùng đồ thị."""
    depot_dists = list(depot_dists_km) if depot_dists_km is not None else compute_depot_distances_km(orders)
    bfs_res = balance_coloring_kempe(
        adj, base_colors, orders, dist_matrix_km, depot_dists_km=depot_dists, traversal="bfs", mode=mode
    )
    dfs_res = balance_coloring_kempe(
        adj, base_colors, orders, dist_matrix_km, depot_dists_km=depot_dists, traversal="dfs", mode=mode
    )
    bfs_after = bfs_res["after_metrics"]
    dfs_after = dfs_res["after_metrics"]
    equivalent = (
        bfs_after.order_spread == dfs_after.order_spread
        and bfs_after.km_spread == dfs_after.km_spread
        and bfs_after.km_std == dfs_after.km_std
        and bfs_res["num_swaps"] == dfs_res["num_swaps"]
    )
    return {
        "mode": mode,
        "before": bfs_res["before_metrics"].to_dict(),
        "bfs": {
            "after": bfs_after.to_dict(),
            "num_swaps": bfs_res["num_swaps"],
            "elapsed_ms": bfs_res["elapsed_ms"],
        },
        "dfs": {
            "after": dfs_after.to_dict(),
            "num_swaps": dfs_res["num_swaps"],
            "elapsed_ms": dfs_res["elapsed_ms"],
        },
        "bfs_dfs_equivalent": equivalent,
    }


def run_traffic_scenario_benchmark(
    orders: list[Order],
    speeds: Sequence[float] = (15.0, 25.0, 35.0),
    service_time_min: float = 5.0,
    use_google: bool = False,
    api_key: str = "",
    dist_matrix_km: list[list[float]] | None = None,
    enable_kempe: bool = False,
    kempe_traversal: str = KEMPE_DEFAULT_TRAVERSAL,
    kempe_mode: str = KEMPE_DEFAULT_MODE,
) -> list[dict[str, Any]]:
    """Đo số cạnh xung đột, số Shipper và (tùy chọn) mức cân bằng Kempe qua các tốc độ TP.HCM."""
    if not orders:
        return []

    if dist_matrix_km is None or len(dist_matrix_km) != len(orders):
        coords = [(o.lat, o.lon) for o in orders]
        dist_matrix_km, _ = get_distance_matrix_km(coords, use_google=use_google, api_key=api_key)

    depot_dists = compute_depot_distances_km(orders)
    labels = {15: "Kẹt xe", 25: "Bình thường", 35: "Thông thoáng"}
    results: list[dict[str, Any]] = []
    for spd in speeds:
        adj, _, _ = build_conflict_graph(
            orders,
            avg_speed_kmh=float(spd),
            service_time_min=service_time_min,
            use_google=False,
            dist_matrix_km=dist_matrix_km,
        )
        wp_colors, _, wp_ms = welsh_powell_greedy(adj, sort_by_degree=True)
        ds_colors, _, ds_ms = dsatur_coloring(adj)
        tag = labels.get(int(round(spd)), "Tùy chỉnh")
        row: dict[str, Any] = {
            "speed_kmh": float(spd),
            "scenario": f"{int(round(spd))} km/h ({tag})",
            "edges": count_edges(adj),
            "wp_shippers": max(wp_colors.values(), default=0),
            "dsatur_shippers": max(ds_colors.values(), default=0),
            "wp_ms": round(wp_ms, 3),
            "dsatur_ms": round(ds_ms, 3),
        }
        if enable_kempe:
            k_res = balance_coloring_kempe(
                adj,
                wp_colors,
                orders,
                dist_matrix_km,
                depot_dists_km=depot_dists,
                traversal=kempe_traversal,
                mode=kempe_mode,
            )
            row["wp_order_spread"] = k_res["before_metrics"].order_spread
            row["wp_km_spread"] = k_res["before_metrics"].km_spread
            row["kempe_order_spread"] = k_res["after_metrics"].order_spread
            row["kempe_km_spread"] = k_res["after_metrics"].km_spread
            row["kempe_km_std"] = k_res["after_metrics"].km_std
            row["kempe_swaps"] = k_res["num_swaps"]
            row["kempe_ms"] = k_res["elapsed_ms"]
        results.append(row)
    return results
