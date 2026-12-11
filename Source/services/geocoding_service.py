"""Dịch vụ tìm kiếm địa chỉ TP.HCM, bóc tách link Google Maps & gợi ý ngược tên đường (Miễn phí, 0 API Key)."""

from __future__ import annotations

import math
import re
import unicodedata
from urllib.parse import parse_qs, unquote_plus, urlparse

import requests

_NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
_NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
_HTTP_HEADERS = {"User-Agent": "DoAn_ToMauDoThi_TPHCM/2.0 (Educational Graph Coloring App)"}

# Khung tọa độ TP.HCM để ưu tiên kết quả tìm kiếm chính xác tại TP.HCM
_HCM_VIEWBOX = "106.35,11.16,107.05,10.35"

_ALLOWLIST_SHORT_HOSTS = {"maps.app.goo.gl", "goo.gl"}
_GMAPS_HOST_HINTS = ("google.com/maps", "maps.google.", "maps.app.goo.gl", "goo.gl/maps")

_CACHE_MAX_SIZE = 512
_SEARCH_CACHE: dict[str, list[dict]] = {}
_REVERSE_CACHE: dict[tuple[float, float], dict] = {}
_SHORTLINK_CACHE: dict[str, str] = {}


def _cache_put(cache: dict, key: object, value: object) -> None:
    if len(cache) >= _CACHE_MAX_SIZE and key not in cache:
        cache.pop(next(iter(cache)))
    cache[key] = value

# Danh mục ~32 địa danh phổ biến TP.HCM phục vụ tìm kiếm tức thì & dự phòng 100% khi mất Wi-Fi
HCM_LANDMARKS: list[dict] = [
    {"name": "Chợ Bến Thành", "address": "Chợ Bến Thành, Phường Bến Thành, Quận 1", "lat": 10.7725, "lon": 106.6980},
    {"name": "Dinh Độc Lập", "address": "Dinh Độc Lập, 135 Nam Kỳ Khởi Nghĩa, Quận 1", "lat": 10.7769, "lon": 106.6953},
    {"name": "Vincom Đồng Khởi", "address": "Vincom Center Đồng Khởi, 72 Lê Thánh Tôn, Quận 1", "lat": 10.7779, "lon": 106.7019},
    {"name": "Bitexco Financial Tower", "address": "Bitexco Financial Tower, 2 Hải Triều, Quận 1", "lat": 10.7717, "lon": 106.7044},
    {"name": "Phố đi bộ Nguyễn Huệ", "address": "Phố đi bộ Nguyễn Huệ, Bến Nghé, Quận 1", "lat": 10.7743, "lon": 106.7036},
    {"name": "Nhà thờ Đức Bà", "address": "Nhà thờ Đức Bà Sài Gòn, Công xã Paris, Quận 1", "lat": 10.7798, "lon": 106.6990},
    {"name": "Bưu điện Thành phố", "address": "Bưu điện Trung tâm Sài Gòn, Quận 1", "lat": 10.7800, "lon": 106.7000},
    {"name": "Thảo Cầm Viên Sài Gòn", "address": "Thảo Cầm Viên, 2 Nguyễn Bỉnh Khiêm, Quận 1", "lat": 10.7875, "lon": 106.7053},
    {"name": "Takashimaya / Saigon Centre", "address": "Saigon Centre Takashimaya, 65 Lê Lợi, Quận 1", "lat": 10.7732, "lon": 106.7007},
    {"name": "Chợ Tân Định", "address": "Chợ Tân Định, 336 Hai Bà Trưng, Quận 1", "lat": 10.7897, "lon": 106.6900},
    {"name": "Hồ Con Rùa", "address": "Hồ Con Rùa, Võ Thị Sáu, Quận 3", "lat": 10.7827, "lon": 106.6959},
    {"name": "Landmark 81", "address": "Landmark 81, Vinhomes Central Park, Bình Thạnh", "lat": 10.7950, "lon": 106.7218},
    {"name": "Bến xe Miền Đông cũ", "address": "Bến xe Miền Đông, 292 Đinh Bộ Lĩnh, Bình Thạnh", "lat": 10.8143, "lon": 106.7114},
    {"name": "ĐH Bách Khoa TP.HCM", "address": "Đại học Bách Khoa, 268 Lý Thường Kiệt, Quận 10", "lat": 10.7721, "lon": 106.6579},
    {"name": "Vạn Hạnh Mall", "address": "Vạn Hạnh Mall, 11 Sư Vạn Hạnh, Quận 10", "lat": 10.7705, "lon": 106.6698},
    {"name": "ĐH Khoa học Tự nhiên", "address": "ĐH Khoa học Tự nhiên, 227 Nguyễn Văn Cừ, Quận 5", "lat": 10.7629, "lon": 106.6822},
    {"name": "ĐH Sư phạm TP.HCM", "address": "ĐH Sư phạm TP.HCM, 280 An Dương Vương, Quận 5", "lat": 10.7613, "lon": 106.6822},
    {"name": "Bệnh viện Chợ Rẫy", "address": "Bệnh viện Chợ Rẫy, 201B Nguyễn Chí Thanh, Quận 5", "lat": 10.7579, "lon": 106.6596},
    {"name": "Chợ Lớn / Chợ Bình Tây", "address": "Chợ Bình Tây (Chợ Lớn), 57A Tháp Mười, Quận 6", "lat": 10.7495, "lon": 106.6510},
    {"name": "Crescent Mall", "address": "Crescent Mall, 101 Tôn Dật Tiên, Quận 7", "lat": 10.7291, "lon": 106.7216},
    {"name": "Lotte Mart Quận 7", "address": "Lotte Mart, 469 Nguyễn Hữu Thọ, Quận 7", "lat": 10.7408, "lon": 106.7021},
    {"name": "SC VivoCity", "address": "SC VivoCity, 1058 Nguyễn Văn Linh, Quận 7", "lat": 10.7298, "lon": 106.7037},
    {"name": "Cầu Ánh Sao", "address": "Cầu Ánh Sao, Phú Mỹ Hưng, Quận 7", "lat": 10.7253, "lon": 106.7192},
    {"name": "Sân bay Tân Sơn Nhất", "address": "Sân bay Quốc tế Tân Sơn Nhất, Tân Bình", "lat": 10.8185, "lon": 106.6588},
    {"name": "Công viên Hoàng Văn Thụ", "address": "Công viên Hoàng Văn Thụ, Tân Bình", "lat": 10.8007, "lon": 106.6664},
    {"name": "Công viên Đầm Sen", "address": "Công viên Văn hóa Đầm Sen, 3 Hòa Bình, Quận 11", "lat": 10.7656, "lon": 106.6378},
    {"name": "Aeon Mall Tân Phú", "address": "Aeon Mall Tân Phú Celadon, 30 Bờ Bao Tân Thắng, Tân Phú", "lat": 10.8015, "lon": 106.6177},
    {"name": "Aeon Mall Bình Tân", "address": "Aeon Mall Bình Tân, 1 Đường số 17A, Bình Tân", "lat": 10.7429, "lon": 106.6119},
    {"name": "Bến xe Miền Tây", "address": "Bến xe Miền Tây, 395 Kinh Dương Vương, Bình Tân", "lat": 10.7411, "lon": 106.6134},
    {"name": "Giga Mall Thủ Đức", "address": "Giga Mall, 240 Phạm Văn Đồng, TP. Thủ Đức", "lat": 10.8276, "lon": 106.7213},
    {"name": "Vincom Mega Mall Thảo Điền", "address": "Vincom Mega Mall Thảo Điền, 161 Xa lộ Hà Nội, TP. Thủ Đức", "lat": 10.8022, "lon": 106.7408},
    {"name": "Emart Gò Vấp", "address": "Emart Sala / Gò Vấp, 366 Phan Văn Trị, Gò Vấp", "lat": 10.8226, "lon": 106.6939},
    {"name": "Công viên Gia Định", "address": "Công viên Gia Định, Hoàng Minh Giám, Phú Nhuận", "lat": 10.8126, "lon": 106.6768},
]

HCM_DISTRICTS: list[tuple[str, float, float]] = [
    ("Quận 1", 10.7756, 106.7004),
    ("Quận 3", 10.7843, 106.6844),
    ("Quận 4", 10.7578, 106.7013),
    ("Quận 5", 10.7559, 106.6673),
    ("Quận 6", 10.7480, 106.6352),
    ("Quận 7", 10.7340, 106.7218),
    ("Quận 8", 10.7241, 106.6286),
    ("Quận 10", 10.7725, 106.6678),
    ("Quận 11", 10.7639, 106.6474),
    ("Quận 12", 10.8671, 106.6413),
    ("Bình Thạnh", 10.8038, 106.7091),
    ("Phú Nhuận", 10.7992, 106.6803),
    ("Tân Bình", 10.8014, 106.6526),
    ("Tân Phú", 10.7901, 106.6281),
    ("Gò Vấp", 10.8387, 106.6653),
    ("Bình Tân", 10.7652, 106.6038),
    ("TP. Thủ Đức", 10.8260, 106.7310),
    ("Bình Chánh", 10.7200, 106.5650),
]


def clear_geocoding_cache() -> None:
    """Xóa bộ nhớ đệm geocoding (phục vụ unit test)."""
    _SEARCH_CACHE.clear()
    _REVERSE_CACHE.clear()
    _SHORTLINK_CACHE.clear()


def _normalize_vi(text: str) -> str:
    """Chuẩn hóa chuỗi tiếng Việt không dấu, chữ thường để tìm kiếm thân thiện."""
    s = unicodedata.normalize("NFD", str(text or "").strip().lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d")
    return re.sub(r"\s+", " ", s)


def _nearest_hcm_district(lat: float, lon: float) -> str:
    best_name = "TP.HCM"
    best_d2 = float("inf")
    for name, dlat, dlon in HCM_DISTRICTS:
        d2 = (lat - dlat) ** 2 + (lon - dlon) ** 2
        if d2 < best_d2:
            best_d2 = d2
            best_name = name
    return best_name


def _valid_lat_lon(lat: float, lon: float) -> bool:
    return math.isfinite(lat) and math.isfinite(lon) and (-90.0 <= lat <= 90.0) and (-180.0 <= lon <= 180.0)


def _parse_raw_coords(text: str) -> tuple[float, float] | None:
    m = re.match(r"^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$", text or "")
    if not m:
        return None
    lat, lon = float(m.group(1)), float(m.group(2))
    return (lat, lon) if _valid_lat_lon(lat, lon) else None


def is_google_maps_url(text: str) -> bool:
    low = (text or "").strip().lower()
    if not low.startswith(("http://", "https://", "maps.app.goo.gl/", "goo.gl/maps/", "www.google.com/maps")):
        return False
    return any(h in low for h in _GMAPS_HOST_HINTS)


def _expand_gmaps_short_url(url: str, timeout_sec: float = 4.5) -> str:
    """Theo redirect an toàn CHỈ cho tên miền link rút gọn Google Maps (chống SSRF)."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host not in _ALLOWLIST_SHORT_HOSTS:
        return url
    if url in _SHORTLINK_CACHE:
        return _SHORTLINK_CACHE[url]
    try:
        resp = requests.get(
            url,
            allow_redirects=True,
            timeout=timeout_sec,
            headers={"User-Agent": "Mozilla/5.0"},
            stream=True,
        )
        final_url = resp.url or url
        resp.close()
        _cache_put(_SHORTLINK_CACHE, url, final_url)
        return final_url
    except Exception:
        return url


def _extract_coords_from_url(url: str) -> tuple[float, float] | None:
    # 1. Ưu tiên tọa độ ghim chính xác !3d<lat>!4d<lon> (chính xác tới số nhà trên Google Maps)
    pin_matches = re.findall(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)", url)
    if pin_matches:
        lat, lon = float(pin_matches[-1][0]), float(pin_matches[-1][1])
        if _valid_lat_lon(lat, lon):
            return lat, lon

    # 2. Tọa độ tâm camera /@lat,lon,zoom
    at_match = re.search(r"@(-?\d+\.\d+),(-?\d+\.\d+)", url)
    if at_match:
        lat, lon = float(at_match.group(1)), float(at_match.group(2))
        if _valid_lat_lon(lat, lon):
            return lat, lon

    # 3. Tham số query ?q=lat,lon | ?ll=lat,lon | ?query=lat,lon | ?destination=lat,lon
    qs = parse_qs(urlparse(url).query)
    for key in ("q", "ll", "query", "destination", "center"):
        for val in qs.get(key, []):
            pair = _parse_raw_coords(val)
            if pair:
                return pair

    # 4. Đường dẫn /search/lat,+lon hoặc /dir/.../lat,lon
    path_match = re.search(r"/(?:search|place|dir)/[^/]*?(-?\d+\.\d+)\s*,\s*\+?(-?\d+\.\d+)", unquote_plus(url))
    if path_match:
        lat, lon = float(path_match.group(1)), float(path_match.group(2))
        if _valid_lat_lon(lat, lon):
            return lat, lon

    return None


def _extract_place_name_from_url(url: str) -> str:
    m = re.search(r"/maps/place/([^/@?]+)", url)
    if not m:
        return ""
    raw_name = unquote_plus(m.group(1)).strip()
    # Tránh trả lại chuỗi thuần tọa độ như "10°46'21.0\"N..." hoặc "10.7725,106.6980"
    if _parse_raw_coords(raw_name) or re.match(r"^\d+°\d+", raw_name):
        return ""
    return raw_name


def parse_google_maps_url(raw_url: str) -> dict | None:
    """Bóc tách tọa độ (lat, lon) và tên địa điểm từ URL Google Maps (đầy đủ hoặc link rút gọn)."""
    url = (raw_url or "").strip()
    if not url:
        return None
    if not url.lower().startswith(("http://", "https://")):
        url = "https://" + url

    expanded = _expand_gmaps_short_url(url)
    coords = _extract_coords_from_url(expanded)
    if coords is None:
        return None

    lat, lon = round(coords[0], 5), round(coords[1], 5)
    name = _extract_place_name_from_url(expanded)
    if not name:
        rev = reverse_geocode_hcm(lat, lon)
        name = rev.get("address") or f"Điểm Google Maps ({lat}, {lon})"

    return {
        "name": name,
        "address": name,
        "lat": lat,
        "lon": lon,
        "source": "Google Maps URL",
    }


def _format_nominatim_address(item: dict) -> str:
    addr = item.get("address") or {}
    parts: list[str] = []
    name = (item.get("name") or "").strip()
    house = (addr.get("house_number") or "").strip()
    road = (addr.get("road") or addr.get("pedestrian") or addr.get("footway") or "").strip()
    ward = (addr.get("suburb") or addr.get("quarter") or addr.get("neighbourhood") or "").strip()
    district = (addr.get("city_district") or addr.get("county") or addr.get("town") or "").strip()

    street = f"{house} {road}".strip() if (house or road) else ""
    if name and name.lower() not in street.lower():
        parts.append(name)
    if street:
        parts.append(street)
    if ward and ward.lower() not in " ".join(parts).lower():
        parts.append(ward)
    if district and district.lower() not in " ".join(parts).lower():
        parts.append(district)

    if parts:
        return ", ".join(parts[:3])
    display = str(item.get("display_name") or "").strip()
    if display:
        chunks = [c.strip() for c in display.split(",") if c.strip()]
        return ", ".join(chunks[:3])
    return ""


def reverse_geocode_hcm(lat: float, lon: float, timeout_sec: float = 3.0) -> dict:
    """Gợi ý ngược tên đường/quận từ tọa độ (lat, lon) bằng Nominatim miễn phí + dự phòng quận gần nhất."""
    key = (round(lat, 4), round(lon, 4))
    if key in _REVERSE_CACHE:
        return dict(_REVERSE_CACHE[key])

    fallback_district = _nearest_hcm_district(lat, lon)
    fallback_addr = f"Khu vực {fallback_district}, TP.HCM"

    try:
        resp = requests.get(
            _NOMINATIM_REVERSE_URL,
            params={
                "format": "jsonv2",
                "lat": f"{lat:.6f}",
                "lon": f"{lon:.6f}",
                "zoom": 17,
                "addressdetails": 1,
                "accept-language": "vi",
            },
            headers=_HTTP_HEADERS,
            timeout=timeout_sec,
        )
        resp.raise_for_status()
        data = resp.json()
        formatted = _format_nominatim_address(data)
        if formatted:
            result = {
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "address": formatted,
                "source": "OpenStreetMap Nominatim",
            }
            _cache_put(_REVERSE_CACHE, key, result)
            return dict(result)
    except Exception:
        pass

    return {
        "lat": round(lat, 5),
        "lon": round(lon, 5),
        "address": fallback_addr,
        "source": "Dự phòng Quận TP.HCM (Offline)",
    }


def _search_local_landmarks(query: str, limit: int = 6) -> list[dict]:
    q_norm = _normalize_vi(query)
    if not q_norm:
        return [
            {**lm, "source": "Địa danh TP.HCM"}
            for lm in HCM_LANDMARKS[:limit]
        ]
    tokens = [t for t in q_norm.split(" ") if t]
    scored: list[tuple[int, dict]] = []
    for lm in HCM_LANDMARKS:
        hay_name = _normalize_vi(lm["name"])
        hay_addr = _normalize_vi(lm["address"])
        hay = f"{hay_name} {hay_addr}"
        if all(tok in hay for tok in tokens):
            score = 2 if q_norm in hay_name else 1
            scored.append((score, {**lm, "source": "Địa danh TP.HCM"}))
    scored.sort(key=lambda pair: (-pair[0], pair[1]["name"]))
    return [item for _, item in scored[:limit]]


def search_hcm_address(query: str, limit: int = 6, timeout_sec: float = 3.5) -> dict:
    """Tìm kiếm 3-trong-1: Link Google Maps, tọa độ thô 'lat, lon', hoặc địa chỉ/địa danh TP.HCM."""
    raw = (query or "").strip()
    if not raw:
        return {"mode": "landmarks", "items": _search_local_landmarks("", limit=limit)}

    # 1. Dán link Google Maps
    if is_google_maps_url(raw):
        parsed = parse_google_maps_url(raw)
        if parsed:
            return {"mode": "gmaps_url", "items": [parsed]}
        return {
            "mode": "gmaps_url",
            "items": [],
            "error": "Không tìm thấy tọa độ trong link Google Maps (hãy chọn cụ thể 1 địa điểm rồi copy link).",
        }

    # 2. Nhập trực tiếp tọa độ "lat, lon"
    coords = _parse_raw_coords(raw)
    if coords is not None:
        lat, lon = round(coords[0], 5), round(coords[1], 5)
        rev = reverse_geocode_hcm(lat, lon)
        return {
            "mode": "coords",
            "items": [
                {
                    "name": rev["address"],
                    "address": rev["address"],
                    "lat": lat,
                    "lon": lon,
                    "source": rev["source"],
                }
            ],
        }

    # 3. Tìm kiếm địa chỉ/địa danh TP.HCM (ưu tiên địa danh nội bộ + OpenStreetMap Nominatim)
    cache_key = _normalize_vi(raw)
    local_hits = _search_local_landmarks(raw, limit=limit)
    if cache_key in _SEARCH_CACHE:
        return {"mode": "search", "items": _SEARCH_CACHE[cache_key][:limit]}

    remote_hits: list[dict] = []
    if len(raw) >= 2:
        try:
            q_search = raw if ("ho chi minh" in cache_key or "tphcm" in cache_key or "hcm" in cache_key) else f"{raw}, Hồ Chí Minh"
            resp = requests.get(
                _NOMINATIM_SEARCH_URL,
                params={
                    "format": "jsonv2",
                    "q": q_search,
                    "countrycodes": "vn",
                    "viewbox": _HCM_VIEWBOX,
                    "bounded": 1,
                    "addressdetails": 1,
                    "accept-language": "vi",
                    "limit": limit,
                },
                headers=_HTTP_HEADERS,
                timeout=timeout_sec,
            )
            resp.raise_for_status()
            rows = resp.json()
            if isinstance(rows, list):
                for row in rows:
                    try:
                        lat = round(float(row["lat"]), 5)
                        lon = round(float(row["lon"]), 5)
                        addr_str = _format_nominatim_address(row)
                        if not addr_str:
                            continue
                        remote_hits.append(
                            {
                                "name": (row.get("name") or addr_str.split(",")[0]).strip(),
                                "address": addr_str,
                                "lat": lat,
                                "lon": lon,
                                "source": "OpenStreetMap",
                            }
                        )
                    except Exception:
                        continue
        except Exception:
            pass

    # Gộp kết quả nội bộ & Nominatim, khử trùng theo khoảng cách gần (< ~120 m)
    merged: list[dict] = []
    for cand in [*local_hits, *remote_hits]:
        dup = False
        for existing in merged:
            if abs(cand["lat"] - existing["lat"]) < 0.0012 and abs(cand["lon"] - existing["lon"]) < 0.0012:
                dup = True
                break
        if not dup:
            merged.append(cand)
        if len(merged) >= limit:
            break

    if remote_hits:
        _cache_put(_SEARCH_CACHE, cache_key, merged)
    return {"mode": "search", "items": merged}
