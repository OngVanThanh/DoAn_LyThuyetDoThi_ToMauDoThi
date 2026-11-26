"""Mô-đun thực nghiệm so sánh thuật toán và phân tích tác động tốc độ giao thông TP.HCM."""

from __future__ import annotations

import random
from typing import Sequence

from core.algorithms import compute_clique_lower_bound, dsatur_coloring, welsh_powell_greedy
from core.graph_builder import build_conflict_graph, count_edges
from core.models import Order
from services.routing_service import get_distance_matrix_km


def run_ordering_comparison(
    adj: dict[int, set[int]],
    random_trials: int = 20,
    seed: int = 42,
) -> dict:
    """So sánh 3 chế độ trên cùng đồ thị: Greedy ngẫu nhiên (TB K hoán vị), Welsh-Powell, DSATUR."""
    nodes = sorted(adj.keys())
    rng = random.Random(seed)

    rand_shippers: list[int] = []
    rand_times: list[float] = []
    for _ in range(max(1, random_trials)):
        perm = nodes[:]
        rng.shuffle(perm)
        colors, _, elapsed_ms = welsh_powell_greedy(adj, sort_by_degree=False, custom_order=perm)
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

    return {
        "num_nodes": len(adj),
        "num_edges": count_edges(adj),
        "clique_lower_bound": clique_lb,
        "wp_saved_vs_random_pct": round(saved_pct, 2),
        "rows": [
            {
                "algorithm": f"Greedy ngẫu nhiên (TB {len(rand_shippers)} lần)",
                "short_name": "Greedy ngẫu nhiên",
                "shippers": round(avg_rand_shippers, 2),
                "elapsed_ms": round(avg_rand_ms, 3),
                "note": f"Biên độ {min(rand_shippers)}–{max(rand_shippers)} Shipper",
            },
            {
                "algorithm": "Welsh-Powell + Greedy",
                "short_name": "Welsh-Powell",
                "shippers": wp_shippers,
                "elapsed_ms": round(wp_ms, 3),
                "note": "Thuật toán chính — O(V log V + E)",
            },
            {
                "algorithm": "DSATUR (Bậc bão hòa)",
                "short_name": "DSATUR",
                "shippers": ds_shippers,
                "elapsed_ms": round(ds_ms, 3),
                "note": "Thuật toán đối chứng",
            },
        ],
    }


def run_traffic_scenario_benchmark(
    orders: list[Order],
    speeds: Sequence[float] = (15.0, 25.0, 35.0),
    service_time_min: float = 5.0,
    use_google: bool = False,
    api_key: str = "",
    dist_matrix_km: list[list[float]] | None = None,
) -> list[dict]:
    """Đo số cạnh xung đột và số Shipper qua các ngưỡng tốc độ giao thông TP.HCM."""
    if not orders:
        return []

    if dist_matrix_km is None or len(dist_matrix_km) != len(orders):
        coords = [(o.lat, o.lon) for o in orders]
        dist_matrix_km, _ = get_distance_matrix_km(coords, use_google=use_google, api_key=api_key)

    labels = {15: "Kẹt xe", 25: "Bình thường", 35: "Thông thoáng"}
    results: list[dict] = []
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
        results.append(
            {
                "speed_kmh": float(spd),
                "scenario": f"{int(round(spd))} km/h ({tag})",
                "edges": count_edges(adj),
                "wp_shippers": max(wp_colors.values(), default=0),
                "dsatur_shippers": max(ds_colors.values(), default=0),
                "wp_ms": round(wp_ms, 3),
                "dsatur_ms": round(ds_ms, 3),
            }
        )
    return results
