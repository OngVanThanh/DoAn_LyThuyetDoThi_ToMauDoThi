"""Đọc/ghi dữ liệu đơn hàng CSV/Excel và xuất lịch trình Shipper ra file .xlsx."""

from __future__ import annotations

import io
import math
from pathlib import Path
from typing import BinaryIO

import pandas as pd

from config import DEFAULT_SERVICE_MIN, DEPOT_HCMUE, ROAD_DETOUR_FACTOR
from core.models import Order, min_to_time_str, time_str_to_min
from services.routing_service import haversine_km

REQUIRED_COLUMNS = ["id", "address", "start_time", "end_time", "lat", "lon"]


def _parse_time_cell(value: object) -> float:
    if isinstance(value, bool):
        raise ValueError(f"Định dạng giờ không hợp lệ: {value!r}")
    if isinstance(value, (int, float)) and not pd.isna(value):
        # Hỗ trợ trường hợp người dùng upload file số giờ thập phân (vd 8.5) hoặc phút
        num = float(value)
        if not math.isfinite(num):
            raise ValueError(f"Giá trị giờ không hợp lệ: {value!r}")
        minutes = num * 60.0 if num < 24.0 else num
        if not (0.0 <= minutes < 1440.0):
            raise ValueError(f"Giờ ngoài phạm vi 00:00–23:59: {value!r}")
        return minutes
    text = str(value).strip()
    if len(text) == 8 and text.count(":") == 2:
        text = text[:5]
    return time_str_to_min(text)


def dataframe_to_orders(
    df: pd.DataFrame,
    default_service_min: float = DEFAULT_SERVICE_MIN,
) -> list[Order]:
    """Chuyển đổi DataFrame sang danh sách Order (chuẩn hóa cột và định dạng giờ)."""
    clean_df = df.copy()
    clean_df.columns = [str(c).strip().lower() for c in clean_df.columns]
    missing = [col for col in REQUIRED_COLUMNS if col not in clean_df.columns]
    if missing:
        raise ValueError(f"Thiếu cột bắt buộc: {', '.join(missing)}")

    orders: list[Order] = []
    for _, row in clean_df.dropna(how="all").iterrows():
        svc = (
            float(row["service_time_min"])
            if "service_time_min" in clean_df.columns and not pd.isna(row["service_time_min"])
            else default_service_min
        )
        orders.append(
            Order(
                id=str(row["id"]).strip(),
                address=str(row["address"]).strip(),
                start_min=_parse_time_cell(row["start_time"]),
                end_min=_parse_time_cell(row["end_time"]),
                lat=float(row["lat"]),
                lon=float(row["lon"]),
                service_time_min=svc,
            )
        )
    return orders


def orders_to_dataframe(orders: list[Order]) -> pd.DataFrame:
    """Chuyển danh sách Order sang DataFrame chuẩn 6 cột để hiển thị trên st.data_editor."""
    return pd.DataFrame(
        [
            {
                "id": o.id,
                "address": o.address,
                "start_time": min_to_time_str(o.start_min),
                "end_time": min_to_time_str(o.end_min),
                "lat": round(o.lat, 5),
                "lon": round(o.lon, 5),
            }
            for o in orders
        ],
        columns=REQUIRED_COLUMNS,
    )


def load_orders_from_csv(file_or_path: str | Path | BinaryIO) -> list[Order]:
    df = pd.read_csv(file_or_path, encoding="utf-8-sig")
    return dataframe_to_orders(df)


def load_orders_from_excel(file_or_path: str | Path | BinaryIO) -> list[Order]:
    df = pd.read_excel(file_or_path, engine="openpyxl")
    return dataframe_to_orders(df)


def save_orders_to_csv(orders: list[Order], path: str | Path) -> None:
    df = orders_to_dataframe(orders)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(path, index=False, encoding="utf-8-sig")


def export_schedule_to_excel(
    orders: list[Order],
    colors: dict[int, int],
    dist_matrix_km: list[list[float]] | None = None,
    avg_speed_kmh: float = 25.0,
    service_time_min: float = DEFAULT_SERVICE_MIN,
) -> bytes:
    """Xuất lịch trình phân công Shipper (xuất phát từ ĐH Sư phạm TP.HCM) thành file Excel (.xlsx) 2 sheet."""
    if isinstance(avg_speed_kmh, bool) or not math.isfinite(avg_speed_kmh) or avg_speed_kmh <= 0:
        raise ValueError("Tốc độ di chuyển trung bình phải lớn hơn 0 km/h.")
    if dist_matrix_km is not None and len(dist_matrix_km) != len(orders):
        raise ValueError("Kích thước ma trận khoảng cách không khớp số lượng đơn hàng.")

    groups: dict[int, list[tuple[int, Order]]] = {}
    for idx, order in enumerate(orders):
        shipper = colors.get(idx, 1)
        groups.setdefault(shipper, []).append((idx, order))

    depot_lat = float(DEPOT_HCMUE["lat"])
    depot_lon = float(DEPOT_HCMUE["lon"])
    depot_label = f"{DEPOT_HCMUE['name']} - {DEPOT_HCMUE['address']}"

    detail_rows: list[dict] = []
    summary_rows: list[dict] = []

    for shipper_id in sorted(groups.keys()):
       
        shift = sorted(groups[shipper_id], key=lambda pair: (pair[1].start_min, pair[1].id))
        first_order = shift[0][1]

        depot_km = haversine_km(depot_lat, depot_lon, first_order.lat, first_order.lon) * ROAD_DETOUR_FACTOR
        depot_travel_min = (depot_km / avg_speed_kmh) * 60.0 if avg_speed_kmh > 0 else 0.0
        depart_min = max(0.0, first_order.start_min - depot_travel_min)
        depart_str = min_to_time_str(depart_min)

        # Chặng 0: Điểm xuất phát cố định ĐH Sư phạm TP.HCM
        detail_rows.append(
            {
                "Shipper": f"Shipper {shipper_id}",
                "Chặng": 0,
                "Mã đơn": f"{DEPOT_HCMUE['id']} (Xuất phát)",
                "Địa chỉ giao hàng": depot_label,
                "Bắt đầu": depart_str,
                "Kết thúc": depart_str,
                "Quãng đường tới điểm (km)": 0.0,
                "Thời gian chạy ước tính (phút)": 0.0,
                "Bàn giao tại chỗ (phút)": 0.0,
                "Vĩ độ (Lat)": round(depot_lat, 5),
                "Kinh độ (Lon)": round(depot_lon, 5),
            }
        )

        total_km = depot_km
        for step, (idx, order) in enumerate(shift, start=1):
            if step == 1:
                leg_km = depot_km
                travel_min = depot_travel_min
            else:
                leg_km = 0.0
                travel_min = 0.0
                if dist_matrix_km is not None:
                    prev_idx = shift[step - 2][0]
                    leg_km = dist_matrix_km[prev_idx][idx]
                    travel_min = (leg_km / avg_speed_kmh) * 60.0 if avg_speed_kmh > 0 else 0.0
                    total_km += leg_km

            detail_rows.append(
                {
                    "Shipper": f"Shipper {shipper_id}",
                    "Chặng": step,
                    "Mã đơn": order.id,
                    "Địa chỉ giao hàng": order.address,
                    "Bắt đầu": min_to_time_str(order.start_min),
                    "Kết thúc": min_to_time_str(order.end_min),
                    "Quãng đường tới điểm (km)": round(leg_km, 2),
                    "Thời gian chạy ước tính (phút)": round(travel_min, 1),
                    "Bàn giao tại chỗ (phút)": round(service_time_min, 1),
                    "Vĩ độ (Lat)": round(order.lat, 5),
                    "Kinh độ (Lon)": round(order.lon, 5),
                }
            )

        summary_rows.append(
            {
                "Shipper": f"Shipper {shipper_id}",
                "Điểm xuất phát": depot_label,
                "Số đơn phụ trách": len(shift),
                "Giờ rời trường dự kiến": depart_str,
                "Giờ bắt đầu ca": min_to_time_str(shift[0][1].start_min),
                "Giờ kết thúc ca": min_to_time_str(shift[-1][1].end_min),
                "Tổng quãng đường di chuyển (km)": round(total_km, 2),
            }
        )

    if summary_rows:
        order_counts = [row["Số đơn phụ trách"] for row in summary_rows]
        km_totals = [row["Tổng quãng đường di chuyển (km)"] for row in summary_rows]
        num_ships = len(summary_rows)
        total_ord = sum(order_counts)
        avg_ord = total_ord / num_ships
        max_ord = max(order_counts)
        min_ord = min(order_counts)
        diff_ord = max_ord - min_ord
        std_ord = (sum((x - avg_ord) ** 2 for x in order_counts) / num_ships) ** 0.5

        total_km_all = round(sum(km_totals), 2)
        avg_km = round(total_km_all / num_ships, 2)
        diff_km = round(max(km_totals) - min(km_totals), 2)
        std_km = round((sum((x - avg_km) ** 2 for x in km_totals) / num_ships) ** 0.5, 2)

        summary_rows.append({})
        summary_rows.extend(
            [
                {
                    "Shipper": "THỐNG KÊ CÂN BẰNG",
                    "Điểm xuất phát": f"Số Shipper: {num_ships}",
                    "Số đơn phụ trách": total_ord,
                    "Giờ rời trường dự kiến": f"TB: {avg_ord:.2f} đơn/người",
                    "Giờ bắt đầu ca": f"Min–Max: {min_ord}–{max_ord}",
                    "Giờ kết thúc ca": f"Chênh lệch đơn: {diff_ord}",
                    "Tổng quãng đường di chuyển (km)": total_km_all,
                },
                {
                    "Shipper": "ĐỘ PHÂN TÁN (CÂN BẰNG)",
                    "Điểm xuất phát": "Đo lường độ lệch",
                    "Số đơn phụ trách": f"Std đơn: {std_ord:.2f}",
                    "Giờ rời trường dự kiến": f"TB km: {avg_km:.2f}",
                    "Giờ bắt đầu ca": f"Chênh lệch km: {diff_km:.2f}",
                    "Giờ kết thúc ca": f"Std km: {std_km:.2f}",
                    "Tổng quãng đường di chuyển (km)": avg_km,
                },
            ]
        )
    buffer = io.BytesIO()
    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        pd.DataFrame(detail_rows).to_excel(writer, sheet_name="Lich_Trinh_Chi_Tiet", index=False)
        pd.DataFrame(summary_rows).to_excel(writer, sheet_name="Tong_Hop_Shipper", index=False)

        for sheet in writer.sheets.values():
            for column_cells in sheet.columns:
                max_len = max(len(str(cell.value or "")) for cell in column_cells)
                col_letter = column_cells[0].column_letter
                sheet.column_dimensions[col_letter].width = min(max_len + 4, 46)

    buffer.seek(0)
    return buffer.getvalue()