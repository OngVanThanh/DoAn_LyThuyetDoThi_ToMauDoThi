"""Bộ Automated QA Test toàn diện (Happy Path, Edge Cases, Error Handling & Security Audit)."""

from __future__ import annotations

import io
import math
import random
import re
import socket
import threading
import time
from pathlib import Path

import openpyxl
import pytest
import requests
import uvicorn

from config import LARGE_DATA_PATH, SMALL_DATA_PATH, SOURCE_DIR
from core.algorithms import (
    balance_coloring_kempe,
    compute_balance_metrics,
    find_kempe_chain,
    is_valid_coloring,
    kempe_objective_cost,
    welsh_powell_greedy,
)
from core.benchmark import run_kempe_comparison, run_ordering_comparison
from core.graph_builder import build_conflict_graph
from core.models import BalanceMetrics, KempeSwapStep, Order
from server import app
from services import geocoding_service, routing_service
from services.data_generator import verify_seed_reproducibility
from services.data_loader import export_schedule_to_excel, load_orders_from_csv
from services.routing_service import compute_depot_distances_km, compute_shipper_route_km


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture(scope="module")
def qa_base_url() -> str:
    port = _find_free_port()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 10.0
    while time.time() < deadline:
        try:
            r = requests.get(f"{url}/api/health", timeout=0.5)
            if r.status_code == 200:
                break
        except requests.RequestException:
            time.sleep(0.05)

    yield url
    server.should_exit = True
    thread.join(timeout=3.0)


# ==================== 1. HAPPY PATH TESTS ====================


def test_qa_kempe_bfs_dfs_happy_path_12_orders():
    """Happy path: Kempe BFS & DFS trên 12 đơn TP.HCM (25 & 35 km/h) giảm lệch đơn/km, giữ k và BFS==DFS."""
    orders = load_orders_from_csv(SMALL_DATA_PATH)
    depot_dists = compute_depot_distances_km(orders)

    for speed in (25.0, 35.0):
        adj, mat, _ = build_conflict_graph(orders, avg_speed_kmh=speed, service_time_min=5.0, use_google=False)
        wp_colors, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)
        k_before = max(wp_colors.values())

        res_bfs = balance_coloring_kempe(adj, wp_colors, orders, mat, depot_dists, traversal="bfs", mode="balanced")
        res_dfs = balance_coloring_kempe(adj, wp_colors, orders, mat, depot_dists, traversal="dfs", mode="balanced")

        assert is_valid_coloring(adj, res_bfs["colors"]) is True
        assert is_valid_coloring(adj, res_dfs["colors"]) is True
        assert max(res_bfs["colors"].values()) == k_before
        assert max(res_dfs["colors"].values()) == k_before
        assert res_bfs["num_swaps"] >= 1
        assert res_bfs["after_metrics"].order_spread == 0
        assert res_bfs["after_metrics"].km_spread < res_bfs["before_metrics"].km_spread
        assert res_bfs["after_metrics"].total_km < res_bfs["before_metrics"].total_km

        cmp = run_kempe_comparison(adj, wp_colors, orders, mat, depot_dists, mode="balanced")
        assert cmp["bfs_dfs_equivalent"] is True


def test_qa_kempe_all_three_modes_happy_path():
    """Happy path: Cả 3 chế độ balanced / orders / distance đều giữ hợp lệ, không tăng chi phí mục tiêu."""
    orders = load_orders_from_csv(SMALL_DATA_PATH)
    adj, mat, _ = build_conflict_graph(orders, avg_speed_kmh=35.0, service_time_min=5.0, use_google=False)
    wp_colors, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)
    depot_dists = compute_depot_distances_km(orders)

    for mode in ("balanced", "orders", "distance"):
        res = balance_coloring_kempe(adj, wp_colors, orders, mat, depot_dists, traversal="bfs", mode=mode)
        assert is_valid_coloring(adj, res["colors"]) is True
        assert max(res["colors"].values()) == max(wp_colors.values())
        bef = res["before_metrics"]
        aft = res["after_metrics"]
        cost_before = kempe_objective_cost(bef.order_spread, bef.order_std, bef.km_spread, bef.km_std, bef.total_km, mode)
        cost_after = kempe_objective_cost(aft.order_spread, aft.order_std, aft.km_spread, aft.km_std, aft.total_km, mode)
        assert cost_after <= cost_before + 1e-6


def test_qa_balance_metrics_and_route_helpers_happy_path():
    """Happy path: Kiểm tra BalanceMetrics, KempeSwapStep và hàm tính quãng đường từ ĐH Sư phạm TP.HCM."""
    orders = load_orders_from_csv(SMALL_DATA_PATH)
    _, mat, _ = build_conflict_graph(orders, avg_speed_kmh=25.0, service_time_min=5.0, use_google=False)
    depot_dists = compute_depot_distances_km(orders)
    assert len(depot_dists) == 12
    assert all(d > 0 for d in depot_dists)

    km_single = compute_shipper_route_km([0], orders, mat, depot_dists)
    assert km_single == pytest.approx(depot_dists[0], rel=1e-6)

    km_two = compute_shipper_route_km([4, 0], orders, mat, depot_dists)
    # DH01 (08:00) < DH05 (09:00) -> depot -> DH01 -> DH05
    assert km_two == pytest.approx(depot_dists[0] + mat[0][4], rel=1e-6)

    bm = BalanceMetrics.from_loads([4, 2, 2], [20.0, 10.0, 10.0])
    assert bm.order_spread == 2
    assert bm.km_spread == 10.0
    assert bm.total_km == 40.0
    assert bm.to_dict()["orders_per_shipper"] == [4, 2, 2]

    step = KempeSwapStep(step_index=1, from_shipper=1, to_shipper=3, chain_nodes=[0, 2], moved_order_ids=["DH01", "DH03"])
    assert step.to_dict()["moved_order_ids"] == ["DH01", "DH03"]


def test_qa_excel_export_contains_balance_summary_rows():
    """Happy path: File .xlsx xuất ra đọc lại bằng openpyxl có đủ 2 sheet và khối thống kê cân bằng."""
    orders = load_orders_from_csv(SMALL_DATA_PATH)
    adj, mat, _ = build_conflict_graph(orders, avg_speed_kmh=25.0, service_time_min=5.0, use_google=False)
    colors, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)

    xlsx_bytes = export_schedule_to_excel(orders, colors, dist_matrix_km=mat, avg_speed_kmh=25.0, service_time_min=5.0)
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
    assert wb.sheetnames == ["Lich_Trinh_Chi_Tiet", "Tong_Hop_Shipper"]

    summary_ws = wb["Tong_Hop_Shipper"]
    first_col = [summary_ws.cell(row=r, column=1).value for r in range(1, summary_ws.max_row + 1)]
    assert "THỐNG KÊ CÂN BẰNG" in first_col
    assert "ĐỘ PHÂN TÁN (CÂN BẰNG)" in first_col


def test_qa_data_generator_seed_reproducibility():
    """Happy path: Sinh dữ liệu cụm TP.HCM tái lập 100% theo seed=42 và khớp orders_hcm_large.csv."""
    repro = verify_seed_reproducibility(seed=42, peak_hour=True, scales=(12, 50, 100))
    assert repro["all_scales_reproducible"] is True
    assert repro["large_csv_matches_seed42"] is True


def test_qa_api_solve_kempe_unified_contract_tv2_tv3_tv5(qa_base_url: str):
    """Happy path Integration: /api/solve bật Kempe (BFS/DFS) trả đủ schema cho TV2, TV3, TV5 + /api/benchmark/scale."""
    sample = requests.get(f"{qa_base_url}/api/orders/sample", timeout=5).json()["orders"]

    for trav in ("bfs", "dfs"):
        resp = requests.post(
            f"{qa_base_url}/api/solve",
            json={
                "orders": sample,
                "speed_kmh": 35,
                "service_min": 5,
                "algorithm": "welsh_powell",
                "use_google": False,
                "enable_kempe": True,
                "kempe_traversal": trav,
                "kempe_mode": "balanced",
            },
            timeout=10,
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["is_valid"] is True
        assert body["kempe_enabled"] is True
        assert body["kempe_traversal"] == trav
        assert body["kempe_swaps"] >= 1
        assert body["balance_after"]["order_spread"] == 0
        assert body["balance_after"]["km_spread"] < body["balance_before"]["km_spread"]

        # Contract TV2
        assert len(body["kempe_steps"]) == body["kempe_swaps"]
        assert "moved_orders" in body["kempe_steps"][0]

        # Contract TV3
        ks = body["kempe_summary"]
        assert ks["swap_count"] == body["kempe_swaps"]
        assert "nodes" in ks["steps"][0] and "edges" in ks["steps"][0]

        # Contract TV5
        algo_rows = body["benchmarks"]["algo_comparison"]["rows"]
        assert any(r.get("is_kempe") and "BFS" in r["algorithm"] for r in algo_rows)
        assert any(r.get("is_kempe") and "DFS" in r["algorithm"] for r in algo_rows)

    scale = requests.post(
        f"{qa_base_url}/api/benchmark/scale",
        json={"scales": [12, 50], "speed_kmh": 25, "service_min": 5, "enable_kempe": True, "kempe_traversal": "bfs"},
        timeout=15,
    )
    assert scale.status_code == 200
    rows = scale.json()["rows"]
    assert len(rows) == 2
    assert all(r["kempe_order_spread"] <= r["wp_order_spread"] for r in rows)


# ==================== 2. EDGE CASE TESTS ====================


def test_qa_kempe_edge_cases_empty_single_and_single_color():
    """Edge cases: 0 đơn, 1 đơn, đồ thị không cạnh (1 màu), K5 (đã tối ưu sẵn), max_iters=0."""
    # 0 đơn
    r0 = balance_coloring_kempe({}, {}, [], [])
    assert r0["num_swaps"] == 0
    assert r0["after_metrics"].order_spread == 0

    # 1 đơn
    o1 = [Order("DH01", "Q1", 480.0, 510.0, 10.77, 106.70)]
    r1 = balance_coloring_kempe({0: set()}, {0: 1}, o1, [[0.0]])
    assert r1["num_swaps"] == 0 and r1["colors"] == {0: 1}

    # Đồ thị 5 đỉnh không cạnh -> chỉ 1 màu -> 0 swap
    o5 = [Order(f"DH0{i+1}", "Q1", 480.0 + i * 60, 500.0 + i * 60, 10.77, 106.70) for i in range(5)]
    adj_empty = {i: set() for i in range(5)}
    mat5 = [[0.0] * 5 for _ in range(5)]
    r_one_col = balance_coloring_kempe(adj_empty, {i: 1 for i in range(5)}, o5, mat5)
    assert r_one_col["num_swaps"] == 0

    # Đồ thị đầy đủ K5 -> mỗi màu đúng 1 đỉnh, mọi chuỗi giữa 2 màu đều chứa cả 2 đỉnh -> 0 swap
    adj_k5 = {i: {j for j in range(5) if j != i} for i in range(5)}
    r_k5 = balance_coloring_kempe(adj_k5, {i: i + 1 for i in range(5)}, o5, mat5)
    assert r_k5["num_swaps"] == 0
    assert is_valid_coloring(adj_k5, r_k5["colors"]) is True

    # max_iters=0
    orders12 = load_orders_from_csv(SMALL_DATA_PATH)
    adj12, mat12, _ = build_conflict_graph(orders12, 35.0, 5.0, use_google=False)
    wp12, _, _ = welsh_powell_greedy(adj12)
    r_zero = balance_coloring_kempe(adj12, wp12, orders12, mat12, max_iters=0)
    assert r_zero["num_swaps"] == 0 and r_zero["colors"] == wp12


def test_qa_find_kempe_chain_bfs_dfs_equivalence_and_boundaries():
    """Edge cases: Kiểm tra BFS == DFS trên 40 đồ thị ngẫu nhiên + biên tham số find_kempe_chain."""
    rng = random.Random(202612)
    for _ in range(40):
        n = rng.randint(4, 28)
        adj = {i: set() for i in range(n)}
        for i in range(n):
            for j in range(i + 1, n):
                if rng.random() < 0.35:
                    adj[i].add(j)
                    adj[j].add(i)
        colors, _, _ = welsh_powell_greedy(adj)
        if max(colors.values()) >= 2:
            for u in range(n):
                c1 = colors[u]
                c2 = 1 if c1 != 1 else 2
                bfs_nodes = find_kempe_chain(adj, colors, u, c1, c2, traversal="bfs")
                dfs_nodes = find_kempe_chain(adj, colors, u, c1, c2, traversal="dfs")
                assert set(bfs_nodes) == set(dfs_nodes)
                assert len(bfs_nodes) == len(set(bfs_nodes))

    # Đỉnh ngoài đồ thị hoặc màu không khớp -> trả []
    assert find_kempe_chain({0: set()}, {0: 1}, 99, 1, 2) == []
    assert find_kempe_chain({0: set()}, {0: 3}, 0, 1, 2) == []

    # Màu trùng nhau hoặc traversal sai -> ValueError
    with pytest.raises(ValueError):
        find_kempe_chain({0: set()}, {0: 1}, 0, 1, 1)
    with pytest.raises(ValueError):
        find_kempe_chain({0: set()}, {0: 1}, 0, 1, 2, traversal="dijkstra")


def test_qa_balance_metrics_empty_and_single_shipper():
    """Edge cases: BalanceMetrics khi rỗng hoặc chỉ có 1 Shipper."""
    empty = BalanceMetrics.from_loads([], [])
    assert empty.order_spread == 0 and empty.km_spread == 0.0 and empty.total_km == 0.0

    one = BalanceMetrics.from_loads([5], [12.345])
    assert one.order_spread == 0 and one.order_std == 0.0
    assert one.km_spread == 0.0 and one.km_std == 0.0 and one.total_km == 12.35

    assert compute_shipper_route_km([], [], [], []) == 0.0
    assert compute_balance_metrics({}, [], []).total_km == 0.0


def test_qa_build_conflict_graph_nan_speed_rejected():
    """Edge case QA probe (Bug #3b): avg_speed_kmh=NaN hoặc inf phải bị từ chối bằng ValueError."""
    one = [Order("DH01", "Q1", 480.0, 510.0, 10.77, 106.70)]
    for bad_speed in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError):
            build_conflict_graph(one, avg_speed_kmh=bad_speed, use_google=False)


def test_qa_api_rejects_boolean_numeric_params(qa_base_url: str):
    """Edge case QA probe (Bug #3): speed_kmh=True / service_min=False không được phép vượt qua _parse_positive_float."""
    sample = requests.get(f"{qa_base_url}/api/orders/sample", timeout=5).json()["orders"]
    r_bool_speed = requests.post(
        f"{qa_base_url}/api/solve",
        json={"orders": sample, "speed_kmh": True, "service_min": 5},
        timeout=5,
    )
    assert r_bool_speed.status_code == 400


# ==================== 3. ERROR HANDLING & SECURITY AUDIT TESTS ====================


def test_qa_api_solve_invalid_kempe_params_return_400(qa_base_url: str):
    """Error handling: Tham số Kempe sai và scales sai ở /api/solve & /api/benchmark/scale đều trả 400."""
    sample = requests.get(f"{qa_base_url}/api/orders/sample", timeout=5).json()["orders"]

    assert (
        requests.post(
            f"{qa_base_url}/api/solve",
            json={"orders": sample, "enable_kempe": True, "kempe_traversal": "invalid"},
            timeout=5,
        ).status_code
        == 400
    )
    assert (
        requests.post(
            f"{qa_base_url}/api/solve",
            json={"orders": sample, "enable_kempe": True, "kempe_mode": "profit"},
            timeout=5,
        ).status_code
        == 400
    )
    assert (
        requests.post(
            f"{qa_base_url}/api/benchmark/scale",
            json={"scales": [True]},
            timeout=5,
        ).status_code
        == 400
    )
    assert (
        requests.post(
            f"{qa_base_url}/api/benchmark/scale",
            json={"scales": [12], "enable_kempe": True, "kempe_traversal": "bfs_bad"},
            timeout=5,
        ).status_code
        == 400
    )


def test_qa_api_map_routes_and_excel_invalid_colors_return_400(qa_base_url: str):
    """Error handling QA probe (Bug #2): Truyền colors=None hoặc colors=['bad'] phải trả 400 thay vì crash 500."""
    sample = requests.get(f"{qa_base_url}/api/orders/sample", timeout=5).json()["orders"]

    for endpoint in ("/api/map/routes", "/api/export/excel"):
        for bad_colors in (None, "not-a-list", ["bad"], [0]):
            resp = requests.post(
                f"{qa_base_url}{endpoint}",
                json={"orders": sample, "colors": bad_colors, "draw_routes": False},
                timeout=5,
            )
            assert resp.status_code == 400, f"{endpoint} với colors={bad_colors!r} trả {resp.status_code} thay vì 400"


def test_qa_offline_network_failures_graceful_handling(monkeypatch):
    """Error handling: Giả lập mất mạng đồng loạt OSRM, Nominatim, maps.app.goo.gl -> fallback mượt không crash."""
    routing_service.clear_routing_cache()
    geocoding_service.clear_geocoding_cache()

    def _raise_conn(*args, **kwargs):
        raise requests.ConnectionError("Simulated full network outage")

    monkeypatch.setattr(routing_service.requests, "get", _raise_conn)
    monkeypatch.setattr(geocoding_service.requests, "get", _raise_conn)

    # OSRM fallback sang Haversine
    dist, pts, src = routing_service.get_route_geometry(10.7613, 106.6822, 10.7725, 106.6980, use_osrm=True)
    assert src == "Haversine" and dist > 0 and len(pts) == 2

    # Reverse geocode fallback sang quận TP.HCM gần nhất
    rev = geocoding_service.reverse_geocode_hcm(10.7725, 106.6980)
    assert "Quận 1" in rev["address"]

    # Link rút gọn mất mạng trả None sạch sẽ thay vì ném exception
    assert geocoding_service.parse_google_maps_url("https://maps.app.goo.gl/OfflineTest123") is None


def test_qa_upload_and_missing_fields_errors(qa_base_url: str):
    """Error handling: Thiếu file part, thiếu cột tọa độ/giờ, tọa độ ngoài biên đều trả 400."""
    # Không có trường file
    assert requests.post(f"{qa_base_url}/api/orders/upload", data={"foo": "bar"}, timeout=5).status_code == 400

    # Thiếu tham số lat/lon ở reverse geocode
    assert requests.get(f"{qa_base_url}/api/geocode/reverse", timeout=5).status_code == 400
    assert requests.get(f"{qa_base_url}/api/geocode/reverse", params={"lat": 95, "lon": 106.7}, timeout=5).status_code == 400

    # Đơn hàng thiếu tọa độ hoặc giờ sai
    bad_payload = [{"id": "DH01", "address": "Q1", "start": "08:00", "end": "09:00"}]
    assert requests.post(f"{qa_base_url}/api/solve", json={"orders": bad_payload}, timeout=5).status_code == 400


def test_qa_security_api_config_does_not_leak_secret_key(qa_base_url: str, monkeypatch):
    """Security audit probe (Bug #1): GET /api/config không được phép trả plaintext GOOGLE_MAPS_API_KEY."""
    monkeypatch.setenv("GOOGLE_MAPS_API_KEY", "SECRET_QA_AUDIT_KEY_DO_NOT_LEAK")
    resp = requests.get(f"{qa_base_url}/api/config", timeout=5)
    assert resp.status_code == 200
    assert "SECRET_QA_AUDIT_KEY_DO_NOT_LEAK" not in resp.text


def test_qa_security_graph_tooltip_escapes_html():
    """Security audit probe (Bug #4): tooltip.innerHTML trong graphView.js phải escapeHtml(o.address) & o.id."""
    graph_js = (SOURCE_DIR / "web" / "js" / "graphView.js").read_text(encoding="utf-8")
    # Kiểm tra không còn chèn thô ${o.address} hay ${o.id} trực tiếp vào tooltip.innerHTML
    match = re.search(r"tooltip\.innerHTML\s*=\s*`([\s\S]*?)`;", graph_js)
    assert match is not None
    tpl = match.group(1)
    assert "${o.address}" not in tpl, "Phát hiện DOM XSS: ${o.address} chưa được bọc escapeHtml() trong tooltip.innerHTML"
    assert "${o.id}" not in tpl, "Phát hiện DOM XSS: ${o.id} chưa được bọc escapeHtml() trong tooltip.innerHTML"
