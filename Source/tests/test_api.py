"""Kiểm thử tích hợp HTTP thật cho Backend Starlette + Uvicorn (server.py) và toàn bộ luồng dữ liệu thật."""

from __future__ import annotations

import socket
import threading
import time

import pytest
import requests
import uvicorn

from server import app


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture(scope="module")
def base_url() -> str:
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


def test_index_and_static_assets(base_url: str):
    r_index = requests.get(f"{base_url}/", timeout=5)
    assert r_index.status_code == 200
    assert "Phân bổ Shipper TP.HCM" in r_index.text
    for elem_id in ("editorAddRowBtn", "addRowModalBackdrop", "editorPickerMap", "addRowSearchInput", "confirmAddRowBtn"):
        assert elem_id in r_index.text

    r_css = requests.get(f"{base_url}/styles.css", timeout=5)
    assert r_css.status_code == 200
    assert "--primary" in r_css.text

    for js_file in ("api.js", "graphView.js", "mapView.js", "editorView.js", "chartsView.js", "main.js"):
        r_js = requests.get(f"{base_url}/js/{js_file}", timeout=5)
        assert r_js.status_code == 200


def test_config_sample_and_large_datasets(base_url: str):
    cfg = requests.get(f"{base_url}/api/config", timeout=5)
    assert cfg.status_code == 200
    assert cfg.json()["google_matrix_max_orders"] == 25

    sample = requests.get(f"{base_url}/api/orders/sample", timeout=5)
    assert sample.status_code == 200
    orders_12 = sample.json()["orders"]
    assert len(orders_12) == 12
    assert orders_12[0]["id"] == "DH01"

    large = requests.get(f"{base_url}/api/orders/large", timeout=5)
    assert large.status_code == 200
    assert len(large.json()["orders"]) == 100


def test_solve_all_algorithms_map_routes_and_excel_export(base_url: str):
    orders = requests.get(f"{base_url}/api/orders/sample", timeout=5).json()["orders"]

    for algo in ("welsh_powell", "dsatur", "greedy_raw"):
        solve_resp = requests.post(
            f"{base_url}/api/solve",
            json={
                "orders": orders,
                "speed_kmh": 25,
                "service_min": 5,
                "algorithm": algo,
                "use_google": False,
            },
            timeout=10,
        )
        assert solve_resp.status_code == 200
        data = solve_resp.json()
        assert data["num_orders"] == 12
        assert data["is_valid"] is True
        assert data["num_shippers"] >= 1
        assert len(data["benchmarks"]["traffic_rows"]) == 3

    # Kiểm tra tuyến bản đồ cho cả chế độ ALL và lọc riêng Shipper 1
    routes_all = requests.post(
        f"{base_url}/api/map/routes",
        json={"orders": orders, "colors": data["colors"], "selected_shipper": "ALL", "draw_routes": False},
        timeout=10,
    )
    assert routes_all.status_code == 200
    assert len(routes_all.json()["routes"]) == data["num_shippers"]

    routes_s1 = requests.post(
        f"{base_url}/api/map/routes",
        json={"orders": orders, "colors": data["colors"], "selected_shipper": "1", "draw_routes": False},
        timeout=10,
    )
    assert routes_s1.status_code == 200
    assert len(routes_s1.json()["routes"]) == 1
    assert routes_s1.json()["routes"][0]["shipper_id"] == 1

    # Kiểm tra xuất Excel .xlsx thật
    xlsx_resp = requests.post(
        f"{base_url}/api/export/excel",
        json={"orders": orders, "colors": data["colors"], "speed_kmh": 25, "service_min": 5, "use_google": False},
        timeout=10,
    )
    assert xlsx_resp.status_code == 200
    assert xlsx_resp.content[:2] == b"PK"


def test_upload_csv_and_validation_errors(base_url: str):
    valid_csv = (
        "id,address,start_time,end_time,lat,lon\n"
        "DH01,Chợ Bến Thành Q1,08:00,08:30,10.7725,106.6980\n"
        "DH02,Landmark 81,09:00,09:30,10.7950,106.7218\n"
    ).encode("utf-8")
    up_ok = requests.post(
        f"{base_url}/api/orders/upload",
        files={"file": ("test_valid.csv", valid_csv, "text/csv")},
        timeout=10,
    )
    assert up_ok.status_code == 200
    assert len(up_ok.json()["orders"]) == 2

    bad_csv = (
        "id,address,start_time,end_time,lat,lon\n"
        "DH01,Q1,10:00,09:00,10.7725,106.6980\n"
    ).encode("utf-8")
    up_bad = requests.post(
        f"{base_url}/api/orders/upload",
        files={"file": ("test_bad.csv", bad_csv, "text/csv")},
        timeout=10,
    )
    assert up_bad.status_code == 400
    assert len(up_bad.json()["errors"]) >= 1


def test_generate_and_multi_scale_benchmark(base_url: str):
    gen = requests.post(
        f"{base_url}/api/orders/generate",
        json={"n": 30, "peak_hour": True, "seed": 42},
        timeout=10,
    )
    assert gen.status_code == 200
    assert len(gen.json()["orders"]) == 30

    bench = requests.post(
        f"{base_url}/api/benchmark/scale",
        json={"speed_kmh": 25, "service_min": 5, "peak_hour": True, "seed": 42, "scales": [12, 50, 100]},
        timeout=20,
    )
    assert bench.status_code == 200
    rows = bench.json()["rows"]
    assert [r["n"] for r in rows] == [12, 50, 100]
    assert all(r["wp_shippers"] >= 1 for r in rows)

    bad = requests.post(
        f"{base_url}/api/solve",
        json={
            "orders": [
                {"id": "DH01", "address": "Q1", "start": "10:00", "end": "09:00", "lat": 10.77, "lon": 106.70}
            ],
            "speed_kmh": 25,
        },
        timeout=10,
    )
    assert bad.status_code == 400
    assert len(bad.json()["errors"]) >= 1


def test_empty_malformed_and_edge_failure_paths(base_url: str):
    """Kiểm thử toàn diện các luồng lỗi: dữ liệu trống, JSON lỗi, tham số âm/sai, upload file rỗng/lỗi."""
    # 1. JSON hỏng hoàn toàn
    r_bad_json = requests.post(
        f"{base_url}/api/solve",
        data=b"{not-valid-json",
        headers={"Content-Type": "application/json"},
        timeout=5,
    )
    assert r_bad_json.status_code == 400

    # 2. Danh sách đơn rỗng
    for endpoint in ("/api/solve", "/api/orders/save", "/api/map/routes", "/api/export/excel"):
        r_empty = requests.post(f"{base_url}{endpoint}", json={"orders": []}, timeout=5)
        assert r_empty.status_code == 400, f"{endpoint} phải trả 400 khi orders=[]"

    # 3. Tốc độ <= 0, tốc độ không phải số, thuật toán lạ
    sample_order = [{"id": "DH01", "address": "Q1", "start": "08:00", "end": "08:30", "lat": 10.77, "lon": 106.70}]
    assert requests.post(f"{base_url}/api/solve", json={"orders": sample_order, "speed_kmh": 0}, timeout=5).status_code == 400
    assert requests.post(f"{base_url}/api/solve", json={"orders": sample_order, "speed_kmh": "abc"}, timeout=5).status_code == 400
    assert requests.post(f"{base_url}/api/solve", json={"orders": sample_order, "service_min": -5}, timeout=5).status_code == 400
    assert requests.post(f"{base_url}/api/solve", json={"orders": sample_order, "algorithm": "unknown"}, timeout=5).status_code == 400

    # 4. Upload file trống (0 byte), sai phần mở rộng, thiếu cột bắt buộc, file .xlsx hỏng
    assert requests.post(f"{base_url}/api/orders/upload", files={"file": ("empty.csv", b"", "text/csv")}, timeout=5).status_code == 400
    assert requests.post(f"{base_url}/api/orders/upload", files={"file": ("note.txt", b"hello", "text/plain")}, timeout=5).status_code == 400
    assert requests.post(
        f"{base_url}/api/orders/upload",
        files={"file": ("missing_cols.csv", b"id,address\nDH01,Q1\n", "text/csv")},
        timeout=5,
    ).status_code == 400
    assert requests.post(
        f"{base_url}/api/orders/upload",
        files={"file": ("corrupt.xlsx", b"not-a-zip", "application/octet-stream")},
        timeout=5,
    ).status_code == 400


def test_api_solve_and_routes_offline_google_fallback(base_url: str, monkeypatch):
    """Kiểm thử mất kết nối Internet khi bật Google Routes API trên server thật -> vẫn trả 200 nhờ Haversine."""
    from services import routing_service

    routing_service.clear_routing_cache()
    orig_post = requests.post

    def _selective_offline(url, *args, **kwargs):
        if "routes.googleapis.com" in str(url):
            raise requests.Timeout("Simulated Google Routes timeout")
        return orig_post(url, *args, **kwargs)

    monkeypatch.setattr(routing_service.requests, "post", _selective_offline)

    sample = orig_post if False else requests.get(f"{base_url}/api/orders/sample", timeout=5).json()["orders"]
    resp = requests.post(
        f"{base_url}/api/solve",
        json={
            "orders": sample,
            "speed_kmh": 25,
            "service_min": 5,
            "algorithm": "welsh_powell",
            "use_google": True,
            "api_key": "SIMULATED_OFFLINE_KEY",
        },
        timeout=10,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["is_valid"] is True
    assert "Haversine" in body["route_source"]

    r_map = requests.post(
        f"{base_url}/api/map/routes",
        json={
            "orders": sample,
            "colors": body["colors"],
            "selected_shipper": "1",
            "draw_routes": True,
            "api_key": "SIMULATED_OFFLINE_KEY",
        },
        timeout=10,
    )
    assert r_map.status_code == 200
    assert len(r_map.json()["routes"]) == 1


def test_geocoding_3_in_1_and_local_leaflet_bundle(base_url: str, monkeypatch):
    """Kiểm thử nhập đơn 3-trong-1 (tìm địa chỉ TP.HCM, bóc link Google Maps, reverse geocode) & Leaflet cục bộ."""
    from services import geocoding_service

    geocoding_service.clear_geocoding_cache()

    # 1. Xác minh thư viện Leaflet được đóng gói cục bộ (0 phụ thuộc CDN)
    assert requests.get(f"{base_url}/vendor/leaflet/leaflet.js", timeout=5).status_code == 200
    assert requests.get(f"{base_url}/vendor/leaflet/leaflet.css", timeout=5).status_code == 200

    # 2. Giả lập mất mạng Nominatim -> vẫn tìm được từ điển địa danh TP.HCM & reverse quận gần nhất
    orig_get = requests.get

    def _offline_get(url, *args, **kwargs):
        if "nominatim.openstreetmap.org" in str(url):
            raise requests.ConnectionError("Simulated offline Nominatim")
        return orig_get(url, *args, **kwargs)

    monkeypatch.setattr(geocoding_service.requests, "get", _offline_get)

    r_search = requests.get(f"{base_url}/api/geocode/search", params={"q": "Bitexco"}, timeout=5)
    assert r_search.status_code == 200
    items = r_search.json()["items"]
    assert len(items) >= 1
    assert abs(items[0]["lat"] - 10.7717) < 0.01

    # 3. Dán link Google Maps đầy đủ có tọa độ ghim chính xác !3d...!4d...
    gmaps_url = (
        "https://www.google.com/maps/place/Bitexco+Financial+Tower/"
        "@10.770000,106.700000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d10.771700!4d106.704400"
    )
    r_gmaps = requests.post(f"{base_url}/api/geocode/parse-gmaps", json={"url": gmaps_url}, timeout=5)
    assert r_gmaps.status_code == 200
    parsed = r_gmaps.json()
    assert parsed["name"] == "Bitexco Financial Tower"
    assert abs(parsed["lat"] - 10.7717) < 1e-4
    assert abs(parsed["lon"] - 106.7044) < 1e-4

    # Link Google Maps cũng tự nhận diện ngay qua /api/geocode/search
    r_search_url = requests.get(f"{base_url}/api/geocode/search", params={"q": gmaps_url}, timeout=5)
    assert r_search_url.status_code == 200
    assert r_search_url.json()["mode"] == "gmaps_url"
    assert abs(r_search_url.json()["items"][0]["lat"] - 10.7717) < 1e-4

    # Link rác không có tọa độ -> trả 400
    assert requests.post(f"{base_url}/api/geocode/parse-gmaps", json={"url": "https://example.com"}, timeout=5).status_code == 400

    # 4. Reverse Geocoding (offline fallback trả đúng Quận 1 gần Chợ Bến Thành)
    r_rev = requests.get(f"{base_url}/api/geocode/reverse", params={"lat": 10.7725, "lon": 106.6980}, timeout=5)
    assert r_rev.status_code == 200
    assert "Quận 1" in r_rev.json()["address"]


def test_generate_one_order_and_depot_su_pham_routes(base_url: str):
    """Kiểm thử sinh n = 1 đơn ở /api/orders/generate và xác minh điểm xuất phát ĐH Sư phạm TP.HCM trong /api/map/routes & link Google Maps."""
    gen1 = requests.post(
        f"{base_url}/api/orders/generate",
        json={"n": 1, "peak_hour": True, "seed": 42},
        timeout=10,
    )
    assert gen1.status_code == 200
    one_orders = gen1.json()["orders"]
    assert len(one_orders) == 1
    assert one_orders[0]["id"] == "DH01"

    solve1 = requests.post(
        f"{base_url}/api/solve",
        json={"orders": one_orders, "speed_kmh": 25, "service_min": 5, "algorithm": "welsh_powell", "use_google": False},
        timeout=10,
    )
    assert solve1.status_code == 200
    s1_data = solve1.json()
    assert s1_data["num_orders"] == 1
    assert s1_data["num_shippers"] == 1
    assert s1_data["is_valid"] is True

    # Kiểm tra /api/map/routes và link Google Maps có điểm xuất phát ĐH Sư phạm TP.HCM (10.7613, 106.6822)
    r_routes = requests.post(
        f"{base_url}/api/map/routes",
        json={"orders": one_orders, "colors": s1_data["colors"], "selected_shipper": "ALL", "draw_routes": False},
        timeout=10,
    )
    assert r_routes.status_code == 200
    routes = r_routes.json()["routes"]
    assert len(routes) == 1
    route0 = routes[0]
    assert route0["depot"]["name"] == "ĐH Sư phạm TP.HCM"
    assert abs(route0["depot"]["lat"] - 10.7613) < 1e-4
    assert abs(route0["depot"]["lon"] - 106.6822) < 1e-4
    assert len(route0["legs"]) == 1
    assert route0["legs"][0]["from_id"] == "DHSP"
    assert route0["legs"][0]["from_name"] == "ĐH Sư phạm TP.HCM"
    assert route0["legs"][0]["to_id"] == "DH01"
    assert route0["stops"][0]["leg_km"] > 0
    assert route0["google_maps_url"].startswith("https://www.google.com/maps/dir/?")
    assert "origin=10.761300%2C106.682200" in route0["google_maps_url"]
    assert f"destination={one_orders[0]['lat']:.6f}%2C{one_orders[0]['lon']:.6f}" in route0["google_maps_url"]
    assert s1_data["shipper_schedules"][0]["google_maps_url"] == route0["google_maps_url"]


def test_tab3_editor_picker_assets_and_short_gmaps_link(base_url: str, monkeypatch):
    """Kiểm tra JS Tab 3 có tích hợp parse-gmaps, search, reverse, invalidateSize và giải mã link rút gọn maps.app.goo.gl."""
    from services import geocoding_service

    geocoding_service.clear_geocoding_cache()

    r_editor_js = requests.get(f"{base_url}/js/editorView.js", timeout=5)
    assert r_editor_js.status_code == 200
    for token in ("addRowModalBackdrop", "editorPickerMap", "invalidateSize", "parseGoogleMapsUrlApi", "searchAddressOrGmaps", "reverseGeocodeCoord"):
        assert token in r_editor_js.text

    class _FakeResp:
        def __init__(self, url: str):
            self.url = url

        def close(self) -> None:
            pass

    orig_get = requests.get

    def _mock_shortlink(url, *args, **kwargs):
        if "maps.app.goo.gl" in str(url):
            return _FakeResp(
                "https://www.google.com/maps/place/Dinh+%C4%90%E1%BB%99c+L%E1%BA%ADp/"
                "@10.7769,106.6953,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d10.77690!4d106.69530"
            )
        return orig_get(url, *args, **kwargs)

    monkeypatch.setattr(geocoding_service.requests, "get", _mock_shortlink)

    r_short = requests.post(
        f"{base_url}/api/geocode/parse-gmaps",
        json={"url": "https://maps.app.goo.gl/TestShortLink123"},
        timeout=5,
    )
    assert r_short.status_code == 200
    body = r_short.json()
    assert abs(body["lat"] - 10.7769) < 1e-4
    assert abs(body["lon"] - 106.6953) < 1e-4
    assert "Dinh" in body["name"]
