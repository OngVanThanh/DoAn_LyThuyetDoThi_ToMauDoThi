"""Bộ dựng Đồ thị Xung đột G = (V, E) theo mô hình bảo toàn khung giờ cam kết (Fixed-slot)."""

from __future__ import annotations

import math

from config import TIME_EPS
from core.models import Order
from services.routing_service import get_distance_matrix_km


def build_conflict_graph(
    orders: list[Order],
    avg_speed_kmh: float,
    service_time_min: float | None = None,
    use_google: bool = True,
    api_key: str = "",
    dist_matrix_km: list[list[float]] | None = None,
) -> tuple[dict[int, set[int]], list[list[float]], str]:
    """Xây dựng danh sách kề đồ thị xung đột từ danh sách đơn hàng.

    Khóa int trong `adj` là chỉ số 0..len(orders)-1 tương ứng vị trí trong `orders`.
    Hai đơn (i, j) có cạnh xung đột khi KHÔNG thể phục vụ nối tiếp theo cả hai chiều:
        end_i + s_i + t(i, j) > start_j  VÀ  end_j + s_j + t(j, i) > start_i
    """
    if isinstance(avg_speed_kmh, bool) or not math.isfinite(avg_speed_kmh) or avg_speed_kmh <= 0:
        raise ValueError("Tốc độ di chuyển trung bình phải là số hữu hạn lớn hơn 0 km/h.")

    n = len(orders)
    adj: dict[int, set[int]] = {i: set() for i in range(n)}
    if n == 0:
        return adj, [], "Haversine × 1.3"

    if dist_matrix_km is not None and len(dist_matrix_km) == n:
        matrix = dist_matrix_km
        route_source = "Cached Distance Matrix"
    else:
        coords = [(o.lat, o.lon) for o in orders]
        matrix, route_source = get_distance_matrix_km(
            coords,
            use_google=use_google,
            api_key=api_key,
        )

    for i in range(n):
        oi = orders[i]
        s_i = float(service_time_min) if service_time_min is not None else float(oi.service_time_min)
        for j in range(i + 1, n):
            oj = orders[j]
            s_j = float(service_time_min) if service_time_min is not None else float(oj.service_time_min)

            t_ij_min = (matrix[i][j] / avg_speed_kmh) * 60.0
            t_ji_min = (matrix[j][i] / avg_speed_kmh) * 60.0

            can_i_to_j = (oi.end_min + s_i + t_ij_min) <= (oj.start_min + TIME_EPS)
            can_j_to_i = (oj.end_min + s_j + t_ji_min) <= (oi.start_min + TIME_EPS)

            if not (can_i_to_j or can_j_to_i):
                adj[i].add(j)
                adj[j].add(i)

    return adj, matrix, route_source


def count_edges(adj: dict[int, set[int]]) -> int:
    """Đếm số cạnh vô hướng |E| trong danh sách kề."""
    return sum(len(neighbors) for neighbors in adj.values()) // 2
