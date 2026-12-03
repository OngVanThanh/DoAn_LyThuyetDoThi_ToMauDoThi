"""Bộ sinh đơn hàng ngẫu nhiên theo 14 cụm quận trung tâm TP.HCM (hỗ trợ sinh tùy ý 1–500 đơn)."""

from __future__ import annotations

import random

from config import DEFAULT_SERVICE_MIN, LARGE_DATA_PATH
from core.models import Order
from services.data_loader import save_orders_to_csv

MIN_RANDOM_ORDERS = 1
MAX_RANDOM_ORDERS = 500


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


if __name__ == "__main__":
    orders_100 = generate_random_hcm_orders(100, peak_hour=True, seed=42)
    save_orders_to_csv(orders_100, LARGE_DATA_PATH)
    print(f"Đã xuất {len(orders_100)} đơn vào {LARGE_DATA_PATH}")
