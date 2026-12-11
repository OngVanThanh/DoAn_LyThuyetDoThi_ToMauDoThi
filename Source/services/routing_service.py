"""Dịch vụ định tuyến OSRM miễn phí (0 API Key) + dự phòng Haversine x1.3 (và giữ tương thích Google Routes)."""

from __future__ import annotations

import hashlib
import math
from typing import Iterable
from urllib.parse import urlencode

import requests

from config import DEPOT_HCMUE, GOOGLE_MATRIX_MAX_ORDERS, ROAD_DETOUR_FACTOR
from core.models import Order

_OSRM_ROUTE_URL = "https://router.project-osrm.org/route/v1/driving/{lon1:.6f},{lat1:.6f};{lon2:.6f},{lat2:.6f}"
_GOOGLE_MATRIX_URL = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix"
_GOOGLE_ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"

# Bộ nhớ đệm Python thuần có giới hạn kích thước để tránh rò rỉ RAM khi chạy dài ngày
_CACHE_MAX_SIZE = 512
_MATRIX_CACHE: dict[tuple, tuple[list[list[float]], str]] = {}
_ROUTE_CACHE: dict[tuple, tuple[float, list[list[float]], str]] = {}


def _cache_put(cache: dict, key: tuple, value: object) -> None:
    if len(cache) >= _CACHE_MAX_SIZE and key not in cache:
        cache.pop(next(iter(cache)))
    cache[key] = value


def clear_routing_cache() -> None:
    """Xóa bộ nhớ đệm (dùng trong unit test hoặc khi cần làm mới tuyến)."""
    _MATRIX_CACHE.clear()
    _ROUTE_CACHE.clear()


def _key_fingerprint(api_key: str) -> str:
    return hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:12] if api_key else ""


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Tính khoảng cách đường chim bay (km) giữa 2 tọa độ theo công thức Haversine."""
    earth_radius_km = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * earth_radius_km * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _haversine_matrix_km(coords: list[tuple[float, float]]) -> list[list[float]]:
    n = len(coords)
    matrix = [[0.0] * n for _ in range(n)]
    for i in range(n):
        lat1, lon1 = coords[i]
        for j in range(i + 1, n):
            lat2, lon2 = coords[j]
            dist = haversine_km(lat1, lon1, lat2, lon2) * ROAD_DETOUR_FACTOR
            matrix[i][j] = dist
            matrix[j][i] = dist
    return matrix


def decode_google_polyline(encoded: str) -> list[list[float]]:
    """Giải mã chuỗi Google Encoded Polyline sang danh sách tọa độ [[lat, lon], ...]."""
    points: list[list[float]] = []
    index = 0
    lat = 0
    lng = 0
    length = len(encoded)

    while index < length:
        shift = 0
        result = 0
        while index < length:
            b = ord(encoded[index]) - 63
            index += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlat = ~(result >> 1) if (result & 1) else (result >> 1)
        lat += dlat

        shift = 0
        result = 0
        while index < length:
            b = ord(encoded[index]) - 63
            index += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlng = ~(result >> 1) if (result & 1) else (result >> 1)
        lng += dlng

        points.append([lat / 1e5, lng / 1e5])
    return points


def get_distance_matrix_km(
    coords: list[tuple[float, float]],
    use_google: bool = True,
    api_key: str = "",
    timeout_sec: float = 8.0,
) -> tuple[list[list[float]], str]:
    """Lấy ma trận khoảng cách NxN (km) bằng 1 request Google Routes Matrix hoặc fallback Haversine x1.3."""
    n = len(coords)
    if n == 0:
        return [], "Haversine × 1.3"

    rounded = tuple((round(lat, 5), round(lon, 5)) for lat, lon in coords)
    clean_key = (api_key or "").strip()
    can_call_google = bool(use_google and clean_key and n <= GOOGLE_MATRIX_MAX_ORDERS)
    cache_key = (rounded, can_call_google, _key_fingerprint(clean_key) if can_call_google else "")

    if cache_key in _MATRIX_CACHE:
        cached_mat, cached_src = _MATRIX_CACHE[cache_key]
        return [row[:] for row in cached_mat], cached_src

    fallback = _haversine_matrix_km(coords)
    if not can_call_google:
        label = (
            f"Haversine × 1.3 (Tự chuyển khi N > {GOOGLE_MATRIX_MAX_ORDERS})"
            if (use_google and clean_key and n > GOOGLE_MATRIX_MAX_ORDERS)
            else "Haversine × 1.3"
        )
        _cache_put(_MATRIX_CACHE, cache_key, (fallback, label))
        return [row[:] for row in fallback], label

    waypoints = [
        {"waypoint": {"location": {"latLng": {"latitude": lat, "longitude": lon}}}}
        for lat, lon in coords
    ]
    payload = {
        "origins": waypoints,
        "destinations": waypoints,
        "travelMode": "DRIVE",
    }
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": clean_key,
        "X-Goog-FieldMask": "originIndex,destinationIndex,distanceMeters,condition,status",
    }

    try:
        resp = requests.post(
            _GOOGLE_MATRIX_URL,
            json=payload,
            headers=headers,
            timeout=timeout_sec,
        )
        resp.raise_for_status()
        elements = resp.json()
        if not isinstance(elements, list) or not elements:
            raise ValueError("Google Routes Matrix trả về dữ liệu rỗng.")

        matrix = [row[:] for row in fallback]
        populated = 0
        for item in elements:
            oi = item.get("originIndex")
            di = item.get("destinationIndex")
            if oi is None or di is None or not (0 <= oi < n and 0 <= di < n):
                continue
            if oi == di:
                matrix[oi][di] = 0.0
                continue
            if item.get("condition") == "ROUTE_EXISTS" and "distanceMeters" in item:
                matrix[oi][di] = float(item["distanceMeters"]) / 1000.0
                populated += 1

        if populated == 0 and n > 1:
            raise ValueError("Không nhận được tuyến hợp lệ từ Google Routes Matrix.")

        label = "Google Routes API"
        _cache_put(_MATRIX_CACHE, cache_key, (matrix, label))
        return [row[:] for row in matrix], label
    except Exception:
        label = "Haversine × 1.3 (Dự phòng Offline/API)"
        return fallback, label


def get_route_geometry(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
    use_google: bool = False,
    api_key: str = "",
    timeout_sec: float = 4.5,
    use_osrm: bool = False,
) -> tuple[float, list[list[float]], str]:
    """Lấy quãng đường (km) và đường polyline [[lat, lon], ...] cho 1 chặng giao trên bản đồ."""
    clean_key = (api_key or "").strip()
    can_call_google = bool(use_google and clean_key)
    mode = "google" if can_call_google else ("osrm" if use_osrm else "haversine")
    cache_key = (
        round(lat1, 5),
        round(lon1, 5),
        round(lat2, 5),
        round(lon2, 5),
        mode,
        _key_fingerprint(clean_key) if can_call_google else "",
    )
    if cache_key in _ROUTE_CACHE:
        dist, pts, src = _ROUTE_CACHE[cache_key]
        return dist, [pt[:] for pt in pts], src

    fallback_dist = haversine_km(lat1, lon1, lat2, lon2) * ROAD_DETOUR_FACTOR
    fallback_pts = [[lat1, lon1], [lat2, lon2]]

    if mode == "haversine":
        _cache_put(_ROUTE_CACHE, cache_key, (fallback_dist, fallback_pts, "Haversine"))
        return fallback_dist, [pt[:] for pt in fallback_pts], "Haversine"

    if mode == "osrm":
        try:
            url = _OSRM_ROUTE_URL.format(lon1=lon1, lat1=lat1, lon2=lon2, lat2=lat2)
            resp = requests.get(
                url,
                params={"overview": "full", "geometries": "polyline"},
                headers={"User-Agent": "DoAn_ToMauDoThi_TPHCM/2.0"},
                timeout=timeout_sec,
            )
            resp.raise_for_status()
            data = resp.json()
            routes = data.get("routes") or []
            if not routes:
                raise ValueError("OSRM không trả về tuyến.")
            route0 = routes[0]
            encoded = route0.get("geometry", "")
            pts = decode_google_polyline(encoded) if encoded else fallback_pts
            if len(pts) < 2:
                pts = fallback_pts
            dist_km = (
                float(route0["distance"]) / 1000.0
                if "distance" in route0
                else fallback_dist
            )
            _cache_put(_ROUTE_CACHE, cache_key, (dist_km, pts, "OSRM"))
            return dist_km, [pt[:] for pt in pts], "OSRM"
        except Exception:
            return fallback_dist, fallback_pts, "Haversine"

    payload = {
        "origin": {"location": {"latLng": {"latitude": lat1, "longitude": lon1}}},
        "destination": {"location": {"latLng": {"latitude": lat2, "longitude": lon2}}},
        "travelMode": "DRIVE",
    }
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": clean_key,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.polyline.encodedPolyline",
    }

    try:
        resp = requests.post(
            _GOOGLE_ROUTES_URL,
            json=payload,
            headers=headers,
            timeout=timeout_sec,
        )
        resp.raise_for_status()
        data = resp.json()
        routes = data.get("routes") or []
        if not routes:
            raise ValueError("Google Routes không trả về tuyến.")
        route0 = routes[0]
        encoded = route0.get("polyline", {}).get("encodedPolyline", "")
        pts = decode_google_polyline(encoded) if encoded else fallback_pts
        if len(pts) < 2:
            pts = fallback_pts
        dist_km = (
            float(route0["distanceMeters"]) / 1000.0
            if "distanceMeters" in route0
            else fallback_dist
        )
        _cache_put(_ROUTE_CACHE, cache_key, (dist_km, pts, "Google Routes"))
        return dist_km, [pt[:] for pt in pts], "Google Routes"
    except Exception:
        return fallback_dist, fallback_pts, "Haversine"


def build_google_maps_dir_url(
    orders_in_shift: Iterable[Order],
    depot: dict | None = None,
) -> str:
    """Tạo liên kết Google Maps Directions từ ĐH Sư phạm TP.HCM qua toàn bộ lộ trình của 1 Shipper."""
    items = list(orders_in_shift)
    if not items:
        return "https://www.google.com/maps"

    depot_info = depot or DEPOT_HCMUE
    origin_str = f"{float(depot_info['lat']):.6f},{float(depot_info['lon']):.6f}"
    dest_str = f"{items[-1].lat:.6f},{items[-1].lon:.6f}"

    params: dict[str, str] = {
        "api": "1",
        "origin": origin_str,
        "destination": dest_str,
        "travelmode": "driving",
    }
    if len(items) >= 2:
        middle = items[:-1][:9]  # Google Maps URL hỗ trợ tối đa 9 điểm dừng trung gian
        params["waypoints"] = "|".join(f"{o.lat:.6f},{o.lon:.6f}" for o in middle)
    return f"https://www.google.com/maps/dir/?{urlencode(params)}"


def compute_depot_distances_km(
    orders: Iterable[Order],
    depot: dict | tuple[float, float] = DEPOT_HCMUE,
) -> list[float]:
    """
    Tính trước khoảng cách đường bộ ước tính (km) từ ĐH Sư phạm TP.HCM đến từng đơn hàng.
    Thuần toán học (Haversine * ROAD_DETOUR_FACTOR), 0 HTTP call để giữ tốc độ < 30 ms.
    """
    if isinstance(depot, (tuple, list)):
        depot_lat, depot_lon = float(depot[0]), float(depot[1])
    else:
        depot_lat, depot_lon = float(depot["lat"]), float(depot["lon"])

    return [
        haversine_km(depot_lat, depot_lon, float(order.lat), float(order.lon))
        * ROAD_DETOUR_FACTOR
        for order in orders
    ]


def compute_shipper_route_km(
    node_indices: Iterable[int],
    orders: list[Order],
    dist_matrix_km: list[list[float]],
    depot_dists_km: list[float],
) -> float:
    """
    Tính nhanh tổng quãng đường (km) của 1 Shipper theo thứ tự `start_min` tăng dần:
    ĐH Sư phạm TP.HCM -> đơn đầu tiên -> các đơn kế tiếp dựa trên `dist_matrix_km`.
    """
    ordered = sorted(
        node_indices,
        key=lambda idx: (float(orders[idx].start_min), int(idx)),
    )
    if not ordered:
        return 0.0

    total_km = float(depot_dists_km[ordered[0]])
    for i in range(len(ordered) - 1):
        u = ordered[i]
        v = ordered[i + 1]
        total_km += float(dist_matrix_km[u][v])

    return total_km