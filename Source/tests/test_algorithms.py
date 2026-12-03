"""Bộ kiểm thử tự động (pytest) cho lõi Tô màu Đồ thị, mô hình dữ liệu và Google Routes fallback."""

from __future__ import annotations

import random

import pytest
import requests

from config import SMALL_DATA_PATH
from core.algorithms import (
    compute_clique_lower_bound,
    dsatur_coloring,
    is_valid_coloring,
    welsh_powell_greedy,
)
from core.benchmark import run_ordering_comparison, run_traffic_scenario_benchmark
from core.graph_builder import build_conflict_graph, count_edges
from core.models import Order, min_to_time_str, time_str_to_min, validate_orders
from services.data_loader import export_schedule_to_excel, load_orders_from_csv
from services.routing_service import (
    build_google_maps_dir_url,
    clear_routing_cache,
    decode_google_polyline,
    get_distance_matrix_km,
    get_route_geometry,
)


def _welsh_powell_classic_color_pass(adj: dict[int, set[int]]) -> dict[int, int]:
    """Cài đặt Welsh-Powell kinh điển (quét từng lớp màu) để chứng minh tương đương 100%."""
    order = sorted(adj.keys(), key=lambda u: (-len(adj[u]), u))
    colors: dict[int, int] = {}
    current_color = 0

    while len(colors) < len(order):
        current_color += 1
        colored_in_pass: set[int] = set()
        for u in order:
            if u in colors:
                continue
            if all(v not in colored_in_pass for v in adj[u]):
                colors[u] = current_color
                colored_in_pass.add(u)
    return colors


def _make_random_graph(n: int, edge_prob: float, rng: random.Random) -> dict[int, set[int]]:
    adj: dict[int, set[int]] = {i: set() for i in range(n)}
    for i in range(n):
        for j in range(i + 1, n):
            if rng.random() < edge_prob:
                adj[i].add(j)
                adj[j].add(i)
    return adj


def test_empty_graph():
    adj = {i: set() for i in range(5)}
    colors, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)
    assert is_valid_coloring(adj, colors)
    assert max(colors.values()) == 1


def test_complete_graph_k5():
    adj = {i: {j for j in range(5) if j != i} for i in range(5)}
    colors, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)
    assert is_valid_coloring(adj, colors)
    assert max(colors.values()) == 5
    assert compute_clique_lower_bound(adj) == 5


def test_cycle_graphs():
    # Chu trình chẵn C4 -> chi = 2
    c4 = {0: {1, 3}, 1: {0, 2}, 2: {1, 3}, 3: {2, 0}}
    colors_c4, _, _ = welsh_powell_greedy(c4, sort_by_degree=True)
    assert is_valid_coloring(c4, colors_c4)
    assert max(colors_c4.values()) == 2

    # Chu trình lẻ C5 -> chi = 3
    c5 = {0: {1, 4}, 1: {0, 2}, 2: {1, 3}, 3: {2, 4}, 4: {3, 0}}
    colors_c5, _, _ = welsh_powell_greedy(c5, sort_by_degree=True)
    assert is_valid_coloring(c5, colors_c5)
    assert max(colors_c5.values()) == 3


def test_valid_coloring_random():
    rng = random.Random(2026)
    for _ in range(50):
        n = rng.randint(5, 35)
        p = rng.uniform(0.15, 0.75)
        adj = _make_random_graph(n, p, rng)

        wp_colors, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)
        ds_colors, _, _ = dsatur_coloring(adj)

        assert is_valid_coloring(adj, wp_colors) is True
        assert is_valid_coloring(adj, ds_colors) is True


def test_welsh_powell_matches_classic_pass():
    """Kiểm chứng tự động: Welsh-Powell kinh điển và Largest-First Greedy cho bảng màu giống nhau 100%."""
    rng = random.Random(12345)
    for _ in range(50):
        n = rng.randint(6, 30)
        p = rng.uniform(0.2, 0.7)
        adj = _make_random_graph(n, p, rng)

        classic = _welsh_powell_classic_color_pass(adj)
        greedy, _, _ = welsh_powell_greedy(adj, sort_by_degree=True)
        assert greedy == classic


def test_hcm_12_orders_deterministic():
    """Đối chiếu bộ 12 đơn chuẩn TP.HCM ở chế độ Haversine x1.3 (25 km/h, 5 phút bàn giao)."""
    clear_routing_cache()
    orders = load_orders_from_csv(SMALL_DATA_PATH)
    assert len(orders) == 12
    assert validate_orders(orders) == []

    adj, dist_matrix, source = build_conflict_graph(
        orders,
        avg_speed_kmh=25.0,
        service_time_min=5.0,
        use_google=False,
    )
    assert "Haversine" in source

    colors, visit_order, _ = welsh_powell_greedy(adj, sort_by_degree=True)
    assert is_valid_coloring(adj, colors) is True

    # Kiểm tra thứ tự duyệt tuân thủ nghiêm quy tắc phá hòa (-deg(u), index)
    expected_order = sorted(adj.keys(), key=lambda u: (-len(adj[u]), u))
    assert visit_order == expected_order

    # Khớp với Welsh-Powell kinh điển & đạt sát cận dưới Clique
    assert colors == _welsh_powell_classic_color_pass(adj)
    clique_lb = compute_clique_lower_bound(adj)
    num_shippers = max(colors.values())
    assert clique_lb is not None and num_shippers >= clique_lb

    # Kiểm tra xuất Excel trong bộ nhớ không lỗi
    excel_bytes = export_schedule_to_excel(orders, colors, dist_matrix, avg_speed_kmh=25.0)
    assert isinstance(excel_bytes, bytes) and len(excel_bytes) > 500

    # Kẹt xe (15 km/h) phải tạo số cạnh xung đột >= thông thoáng (35 km/h)
    traffic = run_traffic_scenario_benchmark(orders, speeds=(15, 25, 35), service_time_min=5.0, use_google=False)
    assert traffic[0]["edges"] >= traffic[1]["edges"] >= traffic[2]["edges"]
    assert traffic[0]["wp_shippers"] >= traffic[2]["wp_shippers"]

    comp = run_ordering_comparison(adj, random_trials=10, seed=42)
    assert len(comp["rows"]) == 3


def test_edge_cases_and_validation():
    # Chuyển đổi thời gian xử lý biên làm tròn phút = 60
    assert time_str_to_min("08:30") == 510.0
    assert min_to_time_str(510.0) == "08:30"
    assert min_to_time_str(539.8) == "09:00"

    # Đồ thị 0 đơn và 1 đơn
    adj0, _, _ = build_conflict_graph([], avg_speed_kmh=25.0, use_google=False)
    assert adj0 == {}
    assert count_edges(adj0) == 0

    one_order = [Order("DH01", "Q1", 480.0, 510.0, 10.77, 106.70)]
    adj1, _, _ = build_conflict_graph(one_order, avg_speed_kmh=25.0, use_google=False)
    c1, _, _ = welsh_powell_greedy(adj1, sort_by_degree=True)
    assert c1 == {0: 1}

    # Validation lỗi dữ liệu
    bad_orders = [
        Order("DH01", "Q1", 540.0, 510.0, 10.77, 106.70),  # start > end
        Order("DH01", "Q3", 500.0, 520.0, 10.78, 106.69),  # trùng ID
    ]
    errors = validate_orders(bad_orders)
    assert len(errors) >= 2


def test_google_routing_fallback_offline(monkeypatch):
    """Giả lập mất mạng, timeout và lỗi HTTP 500 từ Google Routes API -> chuyển mượt về Haversine x1.3."""
    coords = [(10.7725, 106.6980), (10.7950, 106.7218)]

    for exc_factory in (
        lambda: requests.ConnectionError("Simulated offline network"),
        lambda: requests.Timeout("Simulated request timeout"),
        lambda: requests.HTTPError("500 Server Error"),
    ):
        clear_routing_cache()

        def _raise_err(*args, _factory=exc_factory, **kwargs):
            raise _factory()

        monkeypatch.setattr(requests, "post", _raise_err)

        mat, src = get_distance_matrix_km(coords, use_google=True, api_key="FAKE_KEY_FOR_TEST")
        assert "Haversine" in src
        assert mat[0][0] == 0.0
        assert mat[0][1] > 1.0 and pytest.approx(mat[0][1]) == mat[1][0]

        dist_km, pts, route_src = get_route_geometry(
            10.7725, 106.6980, 10.7950, 106.7218, use_google=True, api_key="FAKE_KEY_FOR_TEST"
        )
        assert route_src == "Haversine"
        assert dist_km > 1.0
        assert pts == [[10.7725, 106.6980], [10.7950, 106.7218]]


def test_invalid_inputs_and_time_formats():
    """Kiểm tra chặt các đầu vào sai định dạng ở tầng mô hình & dựng đồ thị."""
    for bad_time in ("", "25:00", "08:60", "abc", "08-30", 123):
        with pytest.raises(ValueError):
            time_str_to_min(bad_time)  # type: ignore[arg-type]

    with pytest.raises(ValueError):
        build_conflict_graph(
            [Order("DH01", "Q1", 480.0, 510.0, 10.77, 106.70)],
            avg_speed_kmh=0.0,
            use_google=False,
        )

    assert validate_orders([]) != []
    errs = validate_orders(
        [
            Order("", "", 480.0, 510.0, 999.0, -200.0, -5.0),
        ]
    )
    assert len(errs) >= 4


def test_google_polyline_decoder_and_dir_url():
    # Mẫu polyline chuẩn từ tài liệu Google Encoded Polyline Algorithm
    decoded = decode_google_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
    assert len(decoded) == 3
    assert decoded[0] == pytest.approx([38.5, -120.2], abs=1e-4)
    assert decoded[1] == pytest.approx([40.7, -120.95], abs=1e-4)
    assert decoded[2] == pytest.approx([43.252, -126.453], abs=1e-4)

    shift = [
        Order("DH01", "Q1", 480.0, 510.0, 10.7725, 106.6980),
        Order("DH05", "TB", 540.0, 570.0, 10.8185, 106.6588),
        Order("DH11", "Q1", 600.0, 630.0, 10.7875, 106.7053),
    ]
    url = build_google_maps_dir_url(shift)
    assert url.startswith("https://www.google.com/maps/dir/?")
    assert "origin=10.761300%2C106.682200" in url
    assert "waypoints=10.772500%2C106.698000%7C10.818500%2C106.658800" in url
    assert "destination=10.787500%2C106.705300" in url
