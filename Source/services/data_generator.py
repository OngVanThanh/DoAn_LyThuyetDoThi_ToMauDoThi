"""Bộ sinh đơn hàng ngẫu nhiên TP.HCM (1–500 đơn), rà soát tái lập seed=42 và thực nghiệm Kempe 5 mốc."""

from __future__ import annotations

import argparse
from collections import deque
import csv
import math
from pathlib import Path
import random
import time
from typing import Any, Sequence

from config import (
    DEFAULT_SERVICE_MIN,
    DEFAULT_SPEED_KMH,
    DEPOT_HCMUE,
    LARGE_DATA_PATH,
    ROAD_DETOUR_FACTOR,
    SMALL_DATA_PATH,
)
from core.models import Order
from services.data_loader import load_orders_from_csv, save_orders_to_csv

MIN_RANDOM_ORDERS = 1
MAX_RANDOM_ORDERS = 500
SCALE_BENCHMARK_SIZES: tuple[int, ...] = (12, 50, 100, 300, 500)
KEMPE_BENCHMARK_CSV_PATH: Path = LARGE_DATA_PATH.parent / "benchmark_5_scales_kempe.csv"


def clamp_random_order_count(n: int) -> int:
    """Chuẩn hóa số đơn sinh ngẫu nhiên về khoảng hợp lệ [MIN_RANDOM_ORDERS, MAX_RANDOM_ORDERS]."""
    return max(MIN_RANDOM_ORDERS, min(MAX_RANDOM_ORDERS, int(n)))


HCM_DISTRICT_CLUSTERS: list[tuple[str, float, float]] = [
    ("Quận 1", 10.7756, 106.7004),
    ("Quận 3", 10.7843, 106.6844),
    ("Quận 4", 10.7578, 106.7013),
    ("Quận 5", 10.7559, 106.6673),
    ("Quận 7", 10.7340, 106.7218),
    ("Quận 10", 10.7725, 106.6678),
    ("Quận 11", 10.7639, 106.6474),
    ("Bình Thạnh", 10.8038, 106.7091),
    ("Phú Nhuận", 10.7992, 106.6803),
    ("Tân Bình", 10.8014, 106.6526),
    ("Tân Phú", 10.7901, 106.6281),
    ("Gò Vấp", 10.8387, 106.6653),
    ("Bình Tân", 10.7652, 106.6038),
    ("TP. Thủ Đức", 10.8260, 106.7310),
]


def generate_random_hcm_orders(
    n: int,
    peak_hour: bool = True,
    seed: int = 42,
    service_time_min: float = DEFAULT_SERVICE_MIN,
) -> list[Order]:
    """Sinh n đơn hàng phân bố theo cụm dân cư TP.HCM, thứ tự đầu vào được xáo trộn ngẫu nhiên."""
    if n <= 0:
        return []

    rng = random.Random(seed)
    raw_items: list[tuple[str, float, float, float, float]] = []

    for i in range(n):
        district, base_lat, base_lon = rng.choice(HCM_DISTRICT_CLUSTERS)
        lat = min(10.855, max(10.715, base_lat + rng.gauss(0.0, 0.0075)))
        lon = min(106.760, max(106.595, base_lon + rng.gauss(0.0, 0.0085)))

        if peak_hour and rng.random() < 0.75:
            # 75% tập trung khung cao điểm sáng (08:00–10:20) và trưa (11:00–12:50)
            if rng.random() < 0.6:
                start_min = 480 + rng.randrange(0, 145, 5)
            else:
                start_min = 660 + rng.randrange(0, 115, 5)
        else:
            start_min = 450 + rng.randrange(0, 545, 5)  # 07:30–16:30

        duration_min = rng.choice([25, 30, 35, 40, 45, 55])
        end_min = min(1410, start_min + duration_min)
        raw_items.append(
            (f"Điểm giao #{i + 1}, {district}", float(start_min), float(end_min), round(lat, 5), round(lon, 5))
        )

    # Xáo trộn để thứ tự gốc không bị sắp theo start_min (đảm bảo công bằng khi so với Greedy thuần)
    rng.shuffle(raw_items)
    width = max(2, len(str(n)))

    return [
        Order(
            id=f"DH{idx:0{width}d}",
            address=addr,
            start_min=s_min,
            end_min=e_min,
            lat=lat,
            lon=lon,
            service_time_min=service_time_min,
        )
        for idx, (addr, s_min, e_min, lat, lon) in enumerate(raw_items, start=1)
    ]


def ensure_large_dataset_exists() -> None:
    """Tạo file chuẩn orders_hcm_large.csv (100 đơn, seed=42) nếu file chưa có nội dung."""
    if not LARGE_DATA_PATH.exists() or LARGE_DATA_PATH.stat().st_size == 0:
        orders = generate_random_hcm_orders(100, peak_hour=True, seed=42)
        save_orders_to_csv(orders, LARGE_DATA_PATH)


def load_scale_benchmark_orders(
    n: int,
    peak_hour: bool = True,
    seed: int = 42,
    service_time_min: float = DEFAULT_SERVICE_MIN,
) -> list[Order]:
    """Nạp bộ đơn chuẩn cho từng mốc quy mô (12 -> CSV nhỏ, 100 seed=42 -> CSV lớn, còn lại sinh tái lập)."""
    clamped = clamp_random_order_count(n)
    if clamped == 12 and SMALL_DATA_PATH.exists():
        orders = load_orders_from_csv(SMALL_DATA_PATH)
        for o in orders:
            o.service_time_min = float(service_time_min)
        return orders
    if clamped == 100 and peak_hour and seed == 42:
        ensure_large_dataset_exists()
        orders = load_orders_from_csv(LARGE_DATA_PATH)
        for o in orders:
            o.service_time_min = float(service_time_min)
        return orders
    return generate_random_hcm_orders(
        clamped,
        peak_hour=peak_hour,
        seed=seed,
        service_time_min=service_time_min,
    )


def _order_signature(o: Order) -> tuple[str, str, float, float, float, float]:
    return (o.id, o.address, float(o.start_min), float(o.end_min), round(float(o.lat), 5), round(float(o.lon), 5))


def verify_seed_reproducibility(
    seed: int = 42,
    peak_hour: bool = True,
    scales: Sequence[int] = SCALE_BENCHMARK_SIZES,
) -> dict[str, Any]:
    """Kiểm tra tính tái lập tuyệt đối của bộ sinh ngẫu nhiên và đối chiếu với orders_hcm_large.csv."""
    ensure_large_dataset_exists()
    per_scale_ok: dict[int, bool] = {}
    for n in scales:
        run_a = [_order_signature(o) for o in generate_random_hcm_orders(n, peak_hour=peak_hour, seed=seed)]
        run_b = [_order_signature(o) for o in generate_random_hcm_orders(n, peak_hour=peak_hour, seed=seed)]
        per_scale_ok[int(n)] = run_a == run_b

    gen_100 = [_order_signature(o) for o in generate_random_hcm_orders(100, peak_hour=True, seed=42)]
    csv_100 = [_order_signature(o) for o in load_orders_from_csv(LARGE_DATA_PATH)]
    large_csv_diffs = sum(1 for a, b in zip(gen_100, csv_100) if a != b) + abs(len(gen_100) - len(csv_100))

    return {
        "seed": seed,
        "peak_hour": peak_hour,
        "scales_reproducible": per_scale_ok,
        "all_scales_reproducible": all(per_scale_ok.values()),
        "large_csv_matches_seed42": large_csv_diffs == 0,
        "large_csv_diff_count": large_csv_diffs,
    }


# ==================== THỰC NGHIỆM 5 MỐC KEMPE CHAIN SWAP (BFS vs DFS) ====================


def _compute_depot_dists_km(orders: Sequence[Order]) -> list[float]:
    """Tính khoảng cách đường bộ ước lượng từ ĐH Sư phạm TP.HCM tới từng đơn (0 HTTP call)."""
    from services import routing_service

    if hasattr(routing_service, "compute_depot_distances_km"):
        return list(routing_service.compute_depot_distances_km(orders, DEPOT_HCMUE))

    d_lat, d_lon = float(DEPOT_HCMUE["lat"]), float(DEPOT_HCMUE["lon"])
    return [
        routing_service.haversine_km(d_lat, d_lon, float(o.lat), float(o.lon)) * ROAD_DETOUR_FACTOR
        for o in orders
    ]


def _compute_route_km(
    node_indices: Sequence[int] | set[int],
    orders: Sequence[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: Sequence[float],
) -> float:
    """Tổng quãng đường (km) 1 Shipper xuất phát từ ĐH Sư phạm TP.HCM theo start_min tăng dần."""
    if not node_indices:
        return 0.0
    ordered = sorted(node_indices, key=lambda idx: (float(orders[idx].start_min), int(idx)))
    total = float(depot_dists_km[ordered[0]])
    for i in range(len(ordered) - 1):
        total += float(dist_matrix_km[ordered[i]][ordered[i + 1]])
    return total


def _summarize_balance_metrics(
    groups: dict[int, set[int]],
    orders: Sequence[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: Sequence[float],
) -> dict[str, Any]:
    """Tính đầy đủ các chỉ số cân bằng tải (khớp Data Contract v3.0 BalanceMetrics)."""
    k = max(groups.keys(), default=0)
    if k == 0:
        return {
            "orders_per_shipper": [],
            "km_per_shipper": [],
            "order_spread": 0,
            "order_std": 0.0,
            "km_spread": 0.0,
            "km_std": 0.0,
            "total_km": 0.0,
        }

    ord_counts = [len(groups.get(c, ())) for c in range(1, k + 1)]
    kms = [round(_compute_route_km(groups.get(c, ()), orders, dist_matrix_km, depot_dists_km), 2) for c in range(1, k + 1)]
    o_spread = max(ord_counts) - min(ord_counts)
    o_mean = sum(ord_counts) / k
    o_std = round(math.sqrt(sum((x - o_mean) ** 2 for x in ord_counts) / k), 3)

    k_spread = round(max(kms) - min(kms), 2)
    k_mean = sum(kms) / k
    k_std = round(math.sqrt(sum((x - k_mean) ** 2 for x in kms) / k), 3)

    return {
        "orders_per_shipper": ord_counts,
        "km_per_shipper": kms,
        "order_spread": o_spread,
        "order_std": o_std,
        "km_spread": k_spread,
        "km_std": k_std,
        "total_km": round(sum(kms), 2),
    }


def _find_kempe_component(
    adj: dict[int, set[int]],
    colors: dict[int, int],
    groups: dict[int, set[int]],
    start: int,
    c1: int,
    c2: int,
    method: str = "bfs",
) -> list[int]:
    """Tìm thành phần liên thông 2 màu (chuỗi Kempe) trong G[V_c1 ∪ V_c2] bằng BFS hoặc DFS."""
    visited = {start}
    component: list[int] = []

    if method == "bfs":
        queue: deque[int] = deque([start])
        while queue:
            u = queue.popleft()
            component.append(u)
            other = c2 if colors[u] == c1 else c1
            g_other = groups[other]
            nbrs = adj[u]
            if len(g_other) <= len(nbrs):
                for v in g_other:
                    if v not in visited and v in nbrs:
                        visited.add(v)
                        queue.append(v)
            else:
                for v in nbrs:
                    if v not in visited and v in g_other:
                        visited.add(v)
                        queue.append(v)
    else:
        stack: list[int] = [start]
        while stack:
            u = stack.pop()
            component.append(u)
            other = c2 if colors[u] == c1 else c1
            g_other = groups[other]
            nbrs = adj[u]
            if len(g_other) <= len(nbrs):
                for v in g_other:
                    if v not in visited and v in nbrs:
                        visited.add(v)
                        stack.append(v)
            else:
                for v in nbrs:
                    if v not in visited and v in g_other:
                        visited.add(v)
                        stack.append(v)

    return component


def _reference_kempe_balance(
    adj: dict[int, set[int]],
    init_colors: dict[int, int],
    orders: Sequence[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: Sequence[float],
    method: str = "bfs",
    max_iters: int = 60,
) -> tuple[dict[int, int], int, float]:
    """
    Cân bằng tải Shipper bằng Kempe Chain Swap (BFS / DFS) bảo toàn 100% tính hợp lệ và số Shipper K.
    Hàm mục tiêu từ điển: giảm (Δ đơn, phương sai đơn, Δ km, phương sai km).
    """
    from core.algorithms import is_valid_coloring

    t0 = time.perf_counter()
    colors = dict(init_colors)
    k = max(colors.values(), default=0)
    if k <= 1:
        return colors, 0, (time.perf_counter() - t0) * 1000.0

    groups: dict[int, set[int]] = {c: set() for c in range(1, k + 1)}
    for u, c in colors.items():
        groups[c].add(u)

    cnts: list[int] = [0] + [len(groups[c]) for c in range(1, k + 1)]
    kms: list[float] = [0.0] + [_compute_route_km(groups[c], orders, dist_matrix_km, depot_dists_km) for c in range(1, k + 1)]

    sum_c = sum(cnts[1:])
    sum_c2 = sum(x * x for x in cnts[1:])
    sum_k = sum(kms[1:])
    sum_k2 = sum(x * x for x in kms[1:])

    def make_obj(o_sp: int, c2_tot: int, k_sp: float, k_tot: float, k2_tot: float) -> tuple[int, float, float, float]:
        o_var = (c2_tot / k) - (sum_c / k) ** 2
        k_mean = k_tot / k
        k_var = max(0.0, (k2_tot / k) - (k_mean * k_mean))
        return (o_sp, round(o_var, 6), round(k_sp, 4), round(k_var, 4))

    cur_obj = make_obj(max(cnts[1:]) - min(cnts[1:]), sum_c2, max(kms[1:]) - min(kms[1:]), sum_k, sum_k2)
    swaps = 0
    top_m = 6 if k > 20 else k

    for _ in range(max_iters):
        best_obj = cur_obj
        best_move: tuple[int, int, list[int], set[int], set[int], float, float, int, float, float] | None = None

        by_ord = sorted(range(1, k + 1), key=lambda c: (-cnts[c], -kms[c], c))
        by_km = sorted(range(1, k + 1), key=lambda c: (-kms[c], -cnts[c], c))
        heavies = list(dict.fromkeys(by_ord[:top_m] + by_km[:top_m]))
        lights = list(dict.fromkeys(by_ord[-top_m:] + by_km[-top_m:]))
        seen_pairs: set[tuple[int, int]] = set()

        for c1 in heavies:
            for c2 in lights:
                if c1 == c2:
                    continue
                pair = (c1, c2) if c1 < c2 else (c2, c1)
                if pair in seen_pairs:
                    continue
                seen_pairs.add(pair)

                checked: set[int] = set()
                pool = sorted(groups[c1] | groups[c2])
                for start in pool:
                    if start in checked:
                        continue
                    comp = _find_kempe_component(adj, colors, groups, start, c1, c2, method=method)
                    checked.update(comp)

                    in_c1 = [u for u in comp if colors[u] == c1]
                    in_c2 = [u for u in comp if colors[u] == c2]
                    if len(in_c1) == cnts[c1] and len(in_c2) == cnts[c2]:
                        continue  # Đổi toàn bộ 2 lớp màu chỉ là đánh nhãn lại

                    new_g1 = (groups[c1] - set(in_c1)) | set(in_c2)
                    new_g2 = (groups[c2] - set(in_c2)) | set(in_c1)
                    if not new_g1 or not new_g2:
                        continue

                    new_cnt1, new_cnt2 = len(new_g1), len(new_g2)
                    new_km1 = _compute_route_km(new_g1, orders, dist_matrix_km, depot_dists_km)
                    new_km2 = _compute_route_km(new_g2, orders, dist_matrix_km, depot_dists_km)

                    old_cnt1, old_cnt2 = cnts[c1], cnts[c2]
                    old_km1, old_km2 = kms[c1], kms[c2]

                    cand_c2 = sum_c2 - old_cnt1 * old_cnt1 - old_cnt2 * old_cnt2 + new_cnt1 * new_cnt1 + new_cnt2 * new_cnt2
                    cand_k = sum_k - old_km1 - old_km2 + new_km1 + new_km2
                    cand_k2 = sum_k2 - old_km1 * old_km1 - old_km2 * old_km2 + new_km1 * new_km1 + new_km2 * new_km2

                    cnts[c1], cnts[c2] = new_cnt1, new_cnt2
                    kms[c1], kms[c2] = new_km1, new_km2
                    o_sp = max(cnts[1:]) - min(cnts[1:])
                    k_sp = max(kms[1:]) - min(kms[1:])
                    cnts[c1], cnts[c2] = old_cnt1, old_cnt2
                    kms[c1], kms[c2] = old_km1, old_km2

                    cand_obj = make_obj(o_sp, cand_c2, k_sp, cand_k, cand_k2)
                    if cand_obj < best_obj:
                        best_obj = cand_obj
                        best_move = (c1, c2, comp, new_g1, new_g2, new_km1, new_km2, cand_c2, cand_k, cand_k2)

        if best_move is None:
            break

        c1, c2, comp, new_g1, new_g2, new_km1, new_km2, cand_c2, cand_k, cand_k2 = best_move
        for u in comp:
            colors[u] = c2 if colors[u] == c1 else c1
        groups[c1], groups[c2] = new_g1, new_g2
        cnts[c1], cnts[c2] = len(new_g1), len(new_g2)
        kms[c1], kms[c2] = new_km1, new_km2
        sum_c2, sum_k, sum_k2 = cand_c2, cand_k, cand_k2
        cur_obj = best_obj
        swaps += 1

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    if not is_valid_coloring(adj, colors):
        raise RuntimeError("Kempe swap violated graph coloring validity invariant.")
    return colors, swaps, elapsed_ms


def run_kempe_5_scale_experiment(
    scales: Sequence[int] = SCALE_BENCHMARK_SIZES,
    speed_kmh: float = DEFAULT_SPEED_KMH,
    service_time_min: float = DEFAULT_SERVICE_MIN,
    peak_hour: bool = True,
    seed: int = 42,
    max_iters: int = 60,
) -> dict[str, Any]:
    """
    Chạy thực nghiệm 5 mốc quy mô (12, 50, 100, 300, 500) so sánh 3 cấu hình:
    1) Welsh-Powell thuần
    2) Welsh-Powell + Kempe (BFS)
    3) Welsh-Powell + Kempe (DFS)
    """
    from core.algorithms import is_valid_coloring, welsh_powell_greedy
    from core.graph_builder import build_conflict_graph, count_edges

    repro = verify_seed_reproducibility(seed=seed, peak_hour=peak_hour, scales=scales)
    rows: list[dict[str, Any]] = []

    for raw_n in scales:
        orders = load_scale_benchmark_orders(
            int(raw_n),
            peak_hour=peak_hour,
            seed=seed,
            service_time_min=service_time_min,
        )
        adj, dist_matrix_km, _ = build_conflict_graph(
            orders,
            avg_speed_kmh=speed_kmh,
            service_time_min=service_time_min,
            use_google=False,
        )
        depot_dists = _compute_depot_dists_km(orders)
        edges = count_edges(adj)

        wp_colors, _, wp_ms = welsh_powell_greedy(adj, sort_by_degree=True)
        num_shippers = max(wp_colors.values(), default=0)
        wp_groups: dict[int, set[int]] = {c: set() for c in range(1, num_shippers + 1)}
        for u, c in wp_colors.items():
            wp_groups[c].add(u)
        m_wp = _summarize_balance_metrics(wp_groups, orders, dist_matrix_km, depot_dists)

        bfs_colors, bfs_swaps, bfs_ms = _reference_kempe_balance(
            adj, wp_colors, orders, dist_matrix_km, depot_dists, method="bfs", max_iters=max_iters
        )
        dfs_colors, dfs_swaps, dfs_ms = _reference_kempe_balance(
            adj, wp_colors, orders, dist_matrix_km, depot_dists, method="dfs", max_iters=max_iters
        )

        bfs_groups: dict[int, set[int]] = {c: set() for c in range(1, num_shippers + 1)}
        for u, c in bfs_colors.items():
            bfs_groups[c].add(u)
        m_bfs = _summarize_balance_metrics(bfs_groups, orders, dist_matrix_km, depot_dists)

        dfs_groups: dict[int, set[int]] = {c: set() for c in range(1, num_shippers + 1)}
        for u, c in dfs_colors.items():
            dfs_groups[c].add(u)
        m_dfs = _summarize_balance_metrics(dfs_groups, orders, dist_matrix_km, depot_dists)

        def _pct_drop(before: float, after: float) -> float:
            if before <= 0:
                return 0.0
            return round(((before - after) / before) * 100.0, 2)

        bfs_dfs_equivalent = (
            m_bfs["order_spread"] == m_dfs["order_spread"]
            and m_bfs["order_std"] == m_dfs["order_std"]
            and m_bfs["km_spread"] == m_dfs["km_spread"]
            and m_bfs["km_std"] == m_dfs["km_std"]
            and m_bfs["total_km"] == m_dfs["total_km"]
            and bfs_swaps == dfs_swaps
        )

        rows.append(
            {
                "n": len(orders),
                "edges": edges,
                "shippers": num_shippers,
                "wp_order_spread": m_wp["order_spread"],
                "wp_order_std": m_wp["order_std"],
                "wp_km_spread": m_wp["km_spread"],
                "wp_km_std": m_wp["km_std"],
                "wp_total_km": m_wp["total_km"],
                "wp_ms": round(wp_ms, 3),
                "bfs_order_spread": m_bfs["order_spread"],
                "bfs_order_std": m_bfs["order_std"],
                "bfs_km_spread": m_bfs["km_spread"],
                "bfs_km_std": m_bfs["km_std"],
                "bfs_total_km": m_bfs["total_km"],
                "bfs_swaps": bfs_swaps,
                "bfs_kempe_ms": round(bfs_ms, 3),
                "bfs_total_ms": round(wp_ms + bfs_ms, 3),
                "dfs_order_spread": m_dfs["order_spread"],
                "dfs_order_std": m_dfs["order_std"],
                "dfs_km_spread": m_dfs["km_spread"],
                "dfs_km_std": m_dfs["km_std"],
                "dfs_total_km": m_dfs["total_km"],
                "dfs_swaps": dfs_swaps,
                "dfs_kempe_ms": round(dfs_ms, 3),
                "dfs_total_ms": round(wp_ms + dfs_ms, 3),
                "order_spread_drop_pct": _pct_drop(m_wp["order_spread"], m_bfs["order_spread"]),
                "km_spread_drop_pct": _pct_drop(m_wp["km_spread"], m_bfs["km_spread"]),
                "km_std_drop_pct": _pct_drop(m_wp["km_std"], m_bfs["km_std"]),
                "bfs_dfs_equivalent": bfs_dfs_equivalent,
                "all_valid": (
                    is_valid_coloring(adj, wp_colors)
                    and is_valid_coloring(adj, bfs_colors)
                    and is_valid_coloring(adj, dfs_colors)
                ),
            }
        )

    return {
        "speed_kmh": float(speed_kmh),
        "service_time_min": float(service_time_min),
        "peak_hour": bool(peak_hour),
        "seed": int(seed),
        "reproducibility": repro,
        "rows": rows,
    }


def export_kempe_5_scale_csv(
    output_path: Path | str = KEMPE_BENCHMARK_CSV_PATH,
    scales: Sequence[int] = SCALE_BENCHMARK_SIZES,
    speed_kmh: float = DEFAULT_SPEED_KMH,
    service_time_min: float = DEFAULT_SERVICE_MIN,
    peak_hour: bool = True,
    seed: int = 42,
    max_iters: int = 60,
) -> tuple[Path, dict[str, Any]]:
    """Chạy thực nghiệm 5 mốc và xuất file CSV chuẩn UTF-8 BOM cho Chương 4 Báo cáo Word."""
    result = run_kempe_5_scale_experiment(
        scales=scales,
        speed_kmh=speed_kmh,
        service_time_min=service_time_min,
        peak_hour=peak_hour,
        seed=seed,
        max_iters=max_iters,
    )

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    headers = [
        "Quy_Mo_V",
        "Canh_E",
        "So_Shipper",
        "Cau_Hinh",
        "Delta_Don",
        "Sigma_Don",
        "Delta_Km",
        "Sigma_Km",
        "Tong_Km",
        "So_Buoc_Swap",
        "Thoi_Gian_Kempe_ms",
        "Tong_Thoi_Gian_ms",
        "Giam_Delta_Don_Pct",
        "Giam_Delta_Km_Pct",
        "Giam_Sigma_Km_Pct",
        "BFS_DFS_Tuong_Duong",
    ]

    with out.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(headers)
        for r in result["rows"]:
            eq_label = "Co (100%)" if r["bfs_dfs_equivalent"] else "Khac"
            writer.writerow(
                [
                    r["n"],
                    r["edges"],
                    r["shippers"],
                    "Welsh-Powell thuan",
                    r["wp_order_spread"],
                    r["wp_order_std"],
                    r["wp_km_spread"],
                    r["wp_km_std"],
                    r["wp_total_km"],
                    0,
                    0.0,
                    r["wp_ms"],
                    0.0,
                    0.0,
                    0.0,
                    "-",
                ]
            )
            writer.writerow(
                [
                    r["n"],
                    r["edges"],
                    r["shippers"],
                    "WP + Kempe (BFS)",
                    r["bfs_order_spread"],
                    r["bfs_order_std"],
                    r["bfs_km_spread"],
                    r["bfs_km_std"],
                    r["bfs_total_km"],
                    r["bfs_swaps"],
                    r["bfs_kempe_ms"],
                    r["bfs_total_ms"],
                    r["order_spread_drop_pct"],
                    r["km_spread_drop_pct"],
                    r["km_std_drop_pct"],
                    eq_label,
                ]
            )
            writer.writerow(
                [
                    r["n"],
                    r["edges"],
                    r["shippers"],
                    "WP + Kempe (DFS)",
                    r["dfs_order_spread"],
                    r["dfs_order_std"],
                    r["dfs_km_spread"],
                    r["dfs_km_std"],
                    r["dfs_total_km"],
                    r["dfs_swaps"],
                    r["dfs_kempe_ms"],
                    r["dfs_total_ms"],
                    r["order_spread_drop_pct"],
                    r["km_spread_drop_pct"],
                    r["km_std_drop_pct"],
                    eq_label,
                ]
            )

    return out, result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sinh dữ liệu mẫu TP.HCM và chạy thực nghiệm Kempe 5 mốc.")
    parser.add_argument(
        "--benchmark-kempe",
        action="store_true",
        help="Chạy rà soát seed=42 và xuất bảng CSV thực nghiệm 5 mốc (WP thuần vs Kempe BFS vs Kempe DFS).",
    )
    parser.add_argument("--seed", type=int, default=42, help="Seed tái lập (mặc định 42).")
    parser.add_argument("--speed", type=float, default=DEFAULT_SPEED_KMH, help="Tốc độ xe máy km/h (mặc định 25).")
    parser.add_argument("--out", type=str, default=str(KEMPE_BENCHMARK_CSV_PATH), help="Đường dẫn file CSV đầu ra.")
    args = parser.parse_args()

    if args.benchmark_kempe:
        out_csv, report = export_kempe_5_scale_csv(
            output_path=args.out,
            speed_kmh=args.speed,
            seed=args.seed,
        )
        repro = report["reproducibility"]
        print(
            f"[OK] Tai lap seed={args.seed}: {repro['all_scales_reproducible']} | "
            f"orders_hcm_large.csv khop seed=42: {repro['large_csv_matches_seed42']} (diff={repro['large_csv_diff_count']})"
        )
        for r in report["rows"]:
            print(
                f"N={r['n']:3d} | E={r['edges']:5d} | K={r['shippers']:3d} | "
                f"WP(dO={r['wp_order_spread']}, dKm={r['wp_km_spread']:.2f}, sKm={r['wp_km_std']:.3f}) -> "
                f"BFS(dO={r['bfs_order_spread']}, dKm={r['bfs_km_spread']:.2f}, sKm={r['bfs_km_std']:.3f}, "
                f"sw={r['bfs_swaps']}, {r['bfs_kempe_ms']:.2f}ms) | "
                f"DFS({r['dfs_kempe_ms']:.2f}ms) | BFS==DFS: {r['bfs_dfs_equivalent']}"
            )
        print(f"[OK] Da xuat CSV chuan cho TV4: {out_csv}")
    else:
        orders_100 = generate_random_hcm_orders(100, peak_hour=True, seed=args.seed)
        save_orders_to_csv(orders_100, LARGE_DATA_PATH)
        print(f"Đã xuất {len(orders_100)} đơn vào {LARGE_DATA_PATH}")
