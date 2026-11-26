"""Lớp dữ liệu Order, chuyển đổi thời gian theo phút và kiểm tra hợp lệ (Data Contract v2.0)."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

from config import DEFAULT_SERVICE_MIN

_TIME_RE = re.compile(r"^(\d{1,2}):(\d{2})$")


@dataclass
class Order:
    """Đại diện một đơn hàng giao tại TP.HCM (thời gian lưu nội bộ bằng phút tính từ 00:00)."""

    id: str
    address: str
    start_min: float
    end_min: float
    lat: float
    lon: float
    service_time_min: float = DEFAULT_SERVICE_MIN


def time_str_to_min(time_str: str) -> float:
    """Chuyển chuỗi giờ 'HH:MM' sang số phút tính từ 00:00 (ví dụ '08:30' -> 510.0)."""
    if not isinstance(time_str, str):
        raise ValueError(f"Định dạng giờ không hợp lệ: {time_str!r}")
    match = _TIME_RE.match(time_str.strip())
    if not match:
        raise ValueError(f"Định dạng giờ phải là HH:MM, nhận được: {time_str!r}")
    hour = int(match.group(1))
    minute = int(match.group(2))
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        raise ValueError(f"Giờ ngoài phạm vi 00:00–23:59: {time_str!r}")
    return float(hour * 60 + minute)


def min_to_time_str(minutes: float) -> str:
    """Chuyển số phút tính từ 00:00 sang chuỗi 'HH:MM' (xử lý biên làm tròn phút = 60)."""
    if not math.isfinite(minutes):
        raise ValueError(f"Giá trị phút không hợp lệ: {minutes!r}")
    total_min = max(0, int(round(minutes)))
    hours, mins = divmod(total_min, 60)
    return f"{hours:02d}:{mins:02d}"


def validate_orders(orders: list[Order]) -> list[str]:
    """Kiểm tra danh sách đơn hàng và trả về danh sách thông báo lỗi (rỗng nếu hợp lệ)."""
    errors: list[str] = []
    if not orders:
        return ["Danh sách đơn hàng không được rỗng."]

    seen_ids: set[str] = set()
    for idx, order in enumerate(orders, start=1):
        oid = str(order.id).strip()
        if not oid:
            errors.append(f"Dòng {idx}: Thiếu mã đơn hàng.")
        elif oid in seen_ids:
            errors.append(f"Dòng {idx}: Trùng mã đơn hàng '{oid}'.")
        seen_ids.add(oid)

        if not str(order.address).strip():
            errors.append(f"Dòng {idx} ({oid or '?'}): Thiếu địa chỉ giao hàng.")

        if not (math.isfinite(order.start_min) and math.isfinite(order.end_min)):
            errors.append(f"Dòng {idx} ({oid or '?'}): Thời gian không hợp lệ.")
        else:
            if order.start_min < 0 or order.end_min > 1440:
                errors.append(f"Dòng {idx} ({oid or '?'}): Thời gian phải nằm trong 00:00–24:00.")
            if order.start_min >= order.end_min:
                errors.append(
                    f"Dòng {idx} ({oid or '?'}): Giờ bắt đầu ({min_to_time_str(order.start_min)}) "
                    f"phải nhỏ hơn giờ kết thúc ({min_to_time_str(order.end_min)})."
                )

        if not math.isfinite(order.service_time_min) or order.service_time_min < 0:
            errors.append(f"Dòng {idx} ({oid or '?'}): Thời gian bàn giao không được âm.")

        if not (math.isfinite(order.lat) and math.isfinite(order.lon)):
            errors.append(f"Dòng {idx} ({oid or '?'}): Tọa độ Lat/Lon không hợp lệ.")
        elif not (-90.0 <= order.lat <= 90.0 and -180.0 <= order.lon <= 180.0):
            errors.append(f"Dòng {idx} ({oid or '?'}): Tọa độ ngoài phạm vi địa lý.")

    return errors
