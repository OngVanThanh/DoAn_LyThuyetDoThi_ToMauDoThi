"""Cấu hình tập trung cho hệ thống Phân bổ Shipper Giao hàng TP.HCM."""

from __future__ import annotations

import colorsys
import os
from pathlib import Path

SOURCE_DIR = Path(__file__).resolve().parent
DATA_DIR = SOURCE_DIR / "data"
SMALL_DATA_PATH = DATA_DIR / "orders_hcm_small.csv"
LARGE_DATA_PATH = DATA_DIR / "orders_hcm_large.csv"

HCM_CENTER = (10.7769, 106.7009)
DEPOT_HCMUE: dict[str, str | float] = {
    "id": "DHSP",
    "name": "ĐH Sư phạm TP.HCM",
    "address": "280 An Dương Vương, Quận 5, TP.HCM",
    "lat": 10.7613,
    "lon": 106.6822,
}

DEFAULT_SPEED_KMH = 25.0
DEFAULT_SERVICE_MIN = 5.0
ROAD_DETOUR_FACTOR = 1.3
TIME_EPS = 1e-6

# Giới hạn tối ưu hiệu năng & tránh vượt hạn mức Google Routes Matrix (25x25 = 625 phần tử/request)
GOOGLE_MATRIX_MAX_ORDERS = 25
PYVIS_MAX_ORDERS = 60

# Cấu hình hậu tối ưu cân bằng tải Shipper bằng Hoán đổi chuỗi Kempe (BFS/DFS)
KEMPE_DEFAULT_TRAVERSAL = "bfs"
KEMPE_VALID_TRAVERSALS: tuple[str, ...] = ("bfs", "dfs")
KEMPE_DEFAULT_MODE = "balanced"
KEMPE_VALID_MODES: tuple[str, ...] = ("balanced", "orders", "distance")
KEMPE_MAX_ITERS = 60
KEMPE_TIME_BUDGET_SEC = 1.5
KEMPE_MODE_WEIGHTS: dict[str, dict[str, float]] = {
    "balanced": {
        "order_spread": 12.0,
        "order_std": 5.0,
        "km_spread": 1.15,
        "km_std": 0.90,
        "total_km": 0.06,
    },
    "orders": {
        "order_spread": 30.0,
        "order_std": 14.0,
        "km_spread": 0.25,
        "km_std": 0.15,
        "total_km": 0.01,
    },
    "distance": {
        "order_spread": 0.60,
        "order_std": 0.30,
        "km_spread": 3.50,
        "km_std": 2.40,
        "total_km": 0.15,
    },
}

# Bảng màu đồng nhất giữa PyVis, Google Maps và bảng lịch trình (16 màu tương phản cao)
PALETTE_HEX: list[str] = [
    "#E74C3C",  # Shipper 1 - Đỏ
    "#2980B9",  # Shipper 2 - Xanh dương
    "#27AE60",  # Shipper 3 - Xanh lá
    "#E67E22",  # Shipper 4 - Cam
    "#8E44AD",  # Shipper 5 - Tím
    "#16A085",  # Shipper 6 - Ngọc bích
    "#D35400",  # Shipper 7 - Cam đậm
    "#0E7490",  # Shipper 8 - Xanh cyan đậm
    "#C0392B",  # Shipper 9
    "#1D4ED8",  # Shipper 10
    "#15803D",  # Shipper 11
    "#B45309",  # Shipper 12
    "#7E22CE",  # Shipper 13
    "#0F766E",  # Shipper 14
    "#9A3412",  # Shipper 15
    "#475569",  # Shipper 16
]


def get_shipper_color(shipper_id: int) -> str:
    """Trả về mã màu Hex cho Shipper (tự động sinh màu HSL nếu vượt quá bảng màu cố định)."""
    idx = max(0, int(shipper_id) - 1)
    if idx < len(PALETTE_HEX):
        return PALETTE_HEX[idx]
    hue = (idx * 0.61803398875) % 1.0
    r, g, b = colorsys.hls_to_rgb(hue, 0.46, 0.72)
    return f"#{int(r * 255):02X}{int(g * 255):02X}{int(b * 255):02X}"


def load_google_maps_api_key() -> str:
    """Đọc GOOGLE_MAPS_API_KEY từ biến môi trường hoặc file Source/.env (không cần thư viện ngoài)."""
    env_key = os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()
    if env_key:
        return env_key

    for env_path in (SOURCE_DIR / ".env", SOURCE_DIR.parent / ".env"):
        if env_path.is_file():
            try:
                for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    if k.strip() == "GOOGLE_MAPS_API_KEY":
                        cleaned = v.strip().strip('"').strip("'")
                        if cleaned:
                            return cleaned
            except OSError:
                continue
    return ""