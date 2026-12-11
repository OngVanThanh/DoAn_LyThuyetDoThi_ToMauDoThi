"""Lớp dữ liệu Order, chỉ số cân bằng tải, chuyển đổi thời gian và kiểm tra hợp lệ (Data Contract v3.0)."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any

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


@dataclass
class BalanceMetrics:
    """Chỉ số đo lường mức độ cân bằng số đơn và quãng đường giữa các Shipper."""

    orders_per_shipper: list[int]
    km_per_shipper: list[float]
    order_spread: int
    order_std: float
    km_spread: float
    km_std: float
    total_km: float

    @classmethod
    def from_loads(
        cls,
        orders_per_shipper: list[int],
        km_per_shipper: list[float],
    ) -> BalanceMetrics:
        """Tính tự động toàn bộ chỉ số spread, std và total_km từ tải của từng Shipper."""
        n = len(orders_per_shipper)
        if n == 0:
            return cls([], [], 0, 0.0, 0.0, 0.0, 0.0)

        orders = [int(x) for x in orders_per_shipper]
        order_spread = max(orders) - min(orders)
        mean_orders = sum(orders) / n
        order_std = round(
            math.sqrt(sum((x - mean_orders) ** 2 for x in orders) / n),
            3,
        )

        kms = [round(float(km), 2) for km in km_per_shipper]
        if kms:
            km_spread = round(max(kms) - min(kms), 2)
            mean_km = sum(kms) / len(kms)
            km_std = round(
                math.sqrt(sum((x - mean_km) ** 2 for x in kms) / len(kms)),
                3,
            )
            total_km = round(sum(kms), 2)
        else:
            km_spread, km_std, total_km = 0.0, 0.0, 0.0

        return cls(
            orders_per_shipper=orders,
            km_per_shipper=kms,
            order_spread=order_spread,
            order_std=order_std,
            km_spread=km_spread,
            km_std=km_std,
            total_km=total_km,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "orders_per_shipper": self.orders_per_shipper,
            "km_per_shipper": self.km_per_shipper,
            "order_spread": self.order_spread,
            "order_std": self.order_std,
            "km_spread": self.km_spread,
            "km_std": self.km_std,
            "total_km": self.total_km,
        }


@dataclass
class KempeSwapStep:
    """Lưu vết một bước hoán đổi chuỗi Kempe để replay và gắn nhãn điều chuyển trên UI."""

    step_index: int = 0
    from_shipper: int = 0
    to_shipper: int = 0
    chain_nodes: list[int] = field(default_factory=list)
    moved_order_ids: list[str] = field(default_factory=list)
    moved_orders: list[dict[str, Any]] = field(default_factory=list)
    order_spread_before: int = 0
    order_spread_after: int = 0
    km_spread_before: float = 0.0
    km_spread_after: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "step_index": self.step_index,
            "from_shipper": self.from_shipper,
            "to_shipper": self.to_shipper,
            "chain_nodes": list(self.chain_nodes),
            "moved_order_ids": list(self.moved_order_ids),
            "moved_orders": list(self.moved_orders),
            "order_spread_before": self.order_spread_before,
            "order_spread_after": self.order_spread_after,
            "km_spread_before": round(float(self.km_spread_before), 2),
            "km_spread_after": round(float(self.km_spread_after), 2),
        }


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
            if order.start_min < 0 or order.end_min >= 1440:
                errors.append(f"Dòng {idx} ({oid or '?'}): Thời gian phải nằm trong 00:00–23:59.")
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