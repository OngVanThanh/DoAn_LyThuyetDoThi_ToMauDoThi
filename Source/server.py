"""Backend Web Server (Starlette + Uvicorn) phục vụ giao diện Apple Bento 100vh và API thuật toán Python."""

from __future__ import annotations

import io
import math
import threading
import time
import webbrowser

import uvicorn
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from config import (
    DEFAULT_SERVICE_MIN,
    DEFAULT_SPEED_KMH,
    DEPOT_HCMUE,
    GOOGLE_MATRIX_MAX_ORDERS,
    HCM_CENTER,
    KEMPE_DEFAULT_MODE,
    KEMPE_DEFAULT_TRAVERSAL,
    KEMPE_VALID_MODES,
    KEMPE_VALID_TRAVERSALS,
    LARGE_DATA_PATH,
    PALETTE_HEX,
    PYVIS_MAX_ORDERS,
    SMALL_DATA_PATH,
    SOURCE_DIR,
    get_shipper_color,
    load_google_maps_api_key,
)
from core.algorithms import (
    balance_coloring_kempe,
    compute_balance_metrics,
    compute_clique_lower_bound,
    dsatur_coloring,
    is_valid_coloring,
    welsh_powell_greedy,
)
from core.benchmark import run_ordering_comparison, run_traffic_scenario_benchmark
from core.graph_builder import build_conflict_graph, count_edges
from core.models import Order, min_to_time_str, time_str_to_min, validate_orders
from services.data_generator import (
    MAX_RANDOM_ORDERS,
    MIN_RANDOM_ORDERS,
    clamp_random_order_count,
    ensure_large_dataset_exists,
    generate_random_hcm_orders,
)
from services.data_loader import (
    export_schedule_to_excel,
    load_orders_from_csv,
    load_orders_from_excel,
    save_orders_to_csv,
)
from services.geocoding_service import (
    parse_google_maps_url,
    reverse_geocode_hcm,
    search_hcm_address,
)
from services.routing_service import (
    build_google_maps_dir_url,
    compute_depot_distances_km,
    get_route_geometry,
)

WEB_DIR = SOURCE_DIR / "web"
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # Giới hạn 5 MB cho file upload CSV/Excel


def _order_to_dict(order: Order) -> dict:
    return {
        "id": order.id,
        "address": order.address,
        "start": min_to_time_str(order.start_min),
        "end": min_to_time_str(order.end_min),
        "start_min": order.start_min,
        "end_min": order.end_min,
        "lat": round(order.lat, 5),
        "lon": round(order.lon, 5),
        "service_time_min": order.service_time_min,
    }


def _strict_float(value: object, field_name: str) -> float:
    if isinstance(value, bool):
        raise ValueError(f"Trường '{field_name}' không được là kiểu boolean.")
    num = float(value)
    if not math.isfinite(num):
        raise ValueError(f"Trường '{field_name}' phải là số hữu hạn.")
    return num


def _parse_orders_payload(raw_list: list[dict], default_service_min: float = DEFAULT_SERVICE_MIN) -> tuple[list[Order], list[str]]:
    if not isinstance(raw_list, list) or len(raw_list) == 0:
        return [], ["Danh sách đơn hàng không được rỗng."]

    orders: list[Order] = []
    parse_errors: list[str] = []
    for idx, item in enumerate(raw_list, start=1):
        try:
            if not isinstance(item, dict):
                raise ValueError("Mỗi đơn hàng phải là một đối tượng JSON.")
            oid = str(item.get("id", "")).strip()
            addr = str(item.get("address", "")).strip()
            s_min = (
                _strict_float(item["start_min"], "start_min")
                if "start_min" in item and item.get("start") is None
                else time_str_to_min(str(item.get("start", "")))
            )
            e_min = (
                _strict_float(item["end_min"], "end_min")
                if "end_min" in item and item.get("end") is None
                else time_str_to_min(str(item.get("end", "")))
            )
            lat = _strict_float(item.get("lat"), "lat")
            lon = _strict_float(item.get("lon"), "lon")
            svc = _strict_float(item.get("service_time_min", default_service_min), "service_time_min")
            orders.append(Order(oid, addr, s_min, e_min, lat, lon, svc))
        except Exception as exc:
            parse_errors.append(f"Dòng {idx}: Dữ liệu chưa đúng định dạng ({exc}).")

    if parse_errors:
        return [], parse_errors
    return orders, validate_orders(orders)


async def _read_json_body(request: Request) -> tuple[dict | None, JSONResponse | None]:
    try:
        data = await request.json()
        if not isinstance(data, dict):
            return None, JSONResponse({"errors": ["Dữ liệu gửi lên phải là đối tượng JSON hợp lệ."]}, status_code=400)
        return data, None
    except Exception:
        return None, JSONResponse({"errors": ["Nội dung JSON không hợp lệ hoặc bị trống."]}, status_code=400)


def _parse_positive_float(value: object, name: str, min_val: float, max_val: float) -> tuple[float | None, str | None]:
    if isinstance(value, bool):
        return None, f"Tham số '{name}' phải là số hợp lệ."
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None, f"Tham số '{name}' phải là số hợp lệ."
    if not math.isfinite(num) or not (min_val <= num <= max_val):
        return None, f"Tham số '{name}' phải nằm trong khoảng {min_val}–{max_val}."
    return num, None


def _parse_colors_param(body: dict, num_orders: int) -> tuple[dict[int, int] | None, str | None]:
    """Xác thực trường `colors` (mảng mã màu Shipper >= 1); trả lỗi 400 nếu sai kiểu/giá trị."""
    if "colors" not in body:
        return {i: 1 for i in range(num_orders)}, None
    colors_raw = body.get("colors")
    if not isinstance(colors_raw, list):
        return None, "Tham số 'colors' phải là một danh sách mã Shipper nguyên dương (>= 1)."

    colors_map: dict[int, int] = {}
    for idx in range(num_orders):
        if idx >= len(colors_raw):
            colors_map[idx] = 1
            continue
        raw_val = colors_raw[idx]
        if isinstance(raw_val, bool):
            return None, f"Mã Shipper tại vị trí {idx} không hợp lệ: {raw_val!r}."
        if isinstance(raw_val, float) and not raw_val.is_integer():
            return None, f"Mã Shipper tại vị trí {idx} phải là số nguyên dương (>= 1)."
        try:
            sid = int(raw_val)
        except (TypeError, ValueError):
            return None, f"Mã Shipper tại vị trí {idx} không hợp lệ: {raw_val!r}."
        if sid < 1:
            return None, f"Mã Shipper tại vị trí {idx} phải >= 1, nhận được: {sid}."
        colors_map[idx] = sid
    return colors_map, None


def _parse_kempe_params(body: dict) -> tuple[bool, str, str, str | None]:
    enable_kempe = bool(body.get("enable_kempe", body.get("use_kempe", False)))
    raw_trav = body.get("kempe_traversal", body.get("kempe_method", KEMPE_DEFAULT_TRAVERSAL))
    kempe_traversal = str(KEMPE_DEFAULT_TRAVERSAL if raw_trav is None else raw_trav).strip().lower()
    if kempe_traversal not in KEMPE_VALID_TRAVERSALS:
        return (
            False,
            KEMPE_DEFAULT_TRAVERSAL,
            KEMPE_DEFAULT_MODE,
            f"Tham số 'kempe_traversal' không hợp lệ: {raw_trav!r} (chỉ hỗ trợ 'bfs' hoặc 'dfs').",
        )

    raw_mode = body.get("kempe_mode", KEMPE_DEFAULT_MODE)
    kempe_mode = str(KEMPE_DEFAULT_MODE if raw_mode is None else raw_mode).strip().lower()
    if kempe_mode not in KEMPE_VALID_MODES:
        return (
            False,
            KEMPE_DEFAULT_TRAVERSAL,
            KEMPE_DEFAULT_MODE,
            f"Tham số 'kempe_mode' không hợp lệ: {raw_mode!r} (chỉ hỗ trợ 'balanced', 'orders', 'distance').",
        )

    return enable_kempe, kempe_traversal, kempe_mode, None


async def api_config(request: Request) -> JSONResponse:
    env_key = load_google_maps_api_key()
    return JSONResponse(
        {
            "hcm_center": list(HCM_CENTER),
            "depot": DEPOT_HCMUE,
            "default_speed_kmh": DEFAULT_SPEED_KMH,
            "default_service_min": DEFAULT_SERVICE_MIN,
            "google_matrix_max_orders": GOOGLE_MATRIX_MAX_ORDERS,
            "pyvis_max_orders": PYVIS_MAX_ORDERS,
            "palette_hex": PALETTE_HEX,
            "has_env_google_key": bool(env_key),
            "kempe_defaults": {
                "traversal": KEMPE_DEFAULT_TRAVERSAL,
                "mode": KEMPE_DEFAULT_MODE,
                "valid_traversals": list(KEMPE_VALID_TRAVERSALS),
                "valid_modes": list(KEMPE_VALID_MODES),
            },
        }
    )


async def api_sample_orders(request: Request) -> JSONResponse:
    try:
        ensure_large_dataset_exists()
        orders = load_orders_from_csv(SMALL_DATA_PATH)
        return JSONResponse({"orders": [_order_to_dict(o) for o in orders], "label": "Mẫu chuẩn 12 đơn TP.HCM"})
    except Exception as exc:
        return JSONResponse({"errors": [f"Không đọc được file mẫu 12 đơn: {exc}"]}, status_code=500)


async def api_large_orders(request: Request) -> JSONResponse:
    try:
        ensure_large_dataset_exists()
        orders = load_orders_from_csv(LARGE_DATA_PATH)
        return JSONResponse({"orders": [_order_to_dict(o) for o in orders], "label": "Tập chuẩn 100 đơn TP.HCM"})
    except Exception as exc:
        return JSONResponse({"errors": [f"Không đọc được file mẫu 100 đơn: {exc}"]}, status_code=500)


async def api_benchmark_scale(request: Request) -> JSONResponse:
    """Chạy thực nghiệm 5 mốc quy mô (12, 50, 100, 300, 500 đơn) phục vụ Chương 4 báo cáo."""
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp

    speed_kmh, err = _parse_positive_float(body.get("speed_kmh", DEFAULT_SPEED_KMH), "speed_kmh", 1.0, 120.0)
    if err:
        return JSONResponse({"errors": [err]}, status_code=400)
    service_min, err = _parse_positive_float(body.get("service_min", DEFAULT_SERVICE_MIN), "service_min", 0.0, 120.0)
    if err:
        return JSONResponse({"errors": [err]}, status_code=400)

    peak_hour = bool(body.get("peak_hour", True))
    raw_seed = body.get("seed", 42)
    if isinstance(raw_seed, bool) or (isinstance(raw_seed, float) and not raw_seed.is_integer()):
        return JSONResponse({"errors": ["Tham số 'seed' phải là số nguyên."]}, status_code=400)
    try:
        seed = int(raw_seed)
    except (TypeError, ValueError):
        return JSONResponse({"errors": ["Tham số 'seed' phải là số nguyên."]}, status_code=400)
    scales = body.get("scales") or [12, 50, 100, 300, 500]
    if not isinstance(scales, list) or not scales:
        return JSONResponse({"errors": ["Danh sách 'scales' không hợp lệ."]}, status_code=400)

    enable_kempe, kempe_traversal, kempe_mode, kempe_err = _parse_kempe_params(body)
    if kempe_err:
        return JSONResponse({"errors": [kempe_err]}, status_code=400)

    ensure_large_dataset_exists()
    rows: list[dict] = []
    for raw_n in scales:
        if isinstance(raw_n, bool):
            return JSONResponse({"errors": [f"Mốc quy mô không hợp lệ: {raw_n!r}"]}, status_code=400)
        try:
            n = clamp_random_order_count(int(raw_n))
        except (TypeError, ValueError):
            return JSONResponse({"errors": [f"Mốc quy mô không hợp lệ: {raw_n!r}"]}, status_code=400)
        if n == 12:
            orders = load_orders_from_csv(SMALL_DATA_PATH)
        elif n == 100 and peak_hour and seed == 42:
            orders = load_orders_from_csv(LARGE_DATA_PATH)
        else:
            orders = generate_random_hcm_orders(n, peak_hour=peak_hour, seed=seed, service_time_min=service_min)

        adj, dist_matrix_km, _ = build_conflict_graph(
            orders,
            avg_speed_kmh=speed_kmh,
            service_time_min=service_min,
            use_google=False,
        )
        depot_dists_km = compute_depot_distances_km(orders)
        comp = run_ordering_comparison(
            adj,
            random_trials=10,
            seed=seed,
            orders=orders,
            dist_matrix_km=dist_matrix_km,
            depot_dists_km=depot_dists_km,
            enable_kempe=enable_kempe,
            kempe_traversal=kempe_traversal,
            kempe_mode=kempe_mode,
        )
        rand_row, wp_row, ds_row = comp["rows"][:3]
        scale_row: dict = {
            "n": len(orders),
            "edges": comp["num_edges"],
            "greedy_avg_shippers": rand_row["shippers"],
            "wp_shippers": wp_row["shippers"],
            "dsatur_shippers": ds_row["shippers"],
            "clique_lb": comp["clique_lower_bound"],
            "wp_ms": wp_row["elapsed_ms"],
            "dsatur_ms": ds_row["elapsed_ms"],
            "wp_saved_pct": comp["wp_saved_vs_random_pct"],
            "wp_order_spread": wp_row.get("order_spread"),
            "wp_km_spread": wp_row.get("km_spread"),
            "wp_km_std": wp_row.get("km_std"),
        }
        if enable_kempe and len(comp["rows"]) > 3:
            k_row = comp["rows"][3]
            scale_row.update(
                {
                    "kempe_traversal": kempe_traversal,
                    "kempe_mode": kempe_mode,
                    "kempe_order_spread": k_row.get("order_spread"),
                    "kempe_km_spread": k_row.get("km_spread"),
                    "kempe_km_std": k_row.get("km_std"),
                    "kempe_swaps": k_row.get("kempe_swaps", 0),
                    "kempe_ms": k_row.get("kempe_ms", 0.0),
                }
            )
        rows.append(scale_row)

    return JSONResponse(
        {
            "speed_kmh": speed_kmh,
            "service_min": service_min,
            "peak_hour": peak_hour,
            "seed": seed,
            "enable_kempe": enable_kempe,
            "kempe_traversal": kempe_traversal,
            "kempe_mode": kempe_mode,
            "rows": rows,
        }
    )


async def api_generate_orders(request: Request) -> JSONResponse:
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp
    raw_n = body.get("n", 40)
    raw_seed = body.get("seed", 42)
    if isinstance(raw_n, bool) or isinstance(raw_seed, bool):
        return JSONResponse({"errors": ["Số lượng đơn (n) và seed phải là số nguyên."]}, status_code=400)
    if isinstance(raw_n, float) and not raw_n.is_integer():
        return JSONResponse({"errors": ["Số lượng đơn (n) phải là số nguyên."]}, status_code=400)
    if isinstance(raw_seed, float) and not raw_seed.is_integer():
        return JSONResponse({"errors": ["Tham số seed phải là số nguyên."]}, status_code=400)
    try:
        n = clamp_random_order_count(int(raw_n))
        seed = int(raw_seed)
    except (TypeError, ValueError):
        return JSONResponse({"errors": ["Số lượng đơn (n) và seed phải là số nguyên."]}, status_code=400)
    peak_hour = bool(body.get("peak_hour", True))
    orders = generate_random_hcm_orders(n, peak_hour=peak_hour, seed=seed)
    return JSONResponse(
        {
            "n": n,
            "min_orders": MIN_RANDOM_ORDERS,
            "max_orders": MAX_RANDOM_ORDERS,
            "orders": [_order_to_dict(o) for o in orders],
            "label": f"Sinh cụm ({n} đơn · seed={seed})",
        }
    )


async def api_upload_orders(request: Request) -> JSONResponse:
    try:
        form = await request.form()
    except Exception:
        return JSONResponse({"errors": ["Dữ liệu upload không đúng định dạng multipart/form-data."]}, status_code=400)

    upload = form.get("file")
    if upload is None:
        return JSONResponse({"errors": ["Không tìm thấy file tải lên."]}, status_code=400)

    filename = str(getattr(upload, "filename", "upload.csv")).lower()
    if not filename.endswith((".csv", ".xlsx", ".xls")):
        return JSONResponse({"errors": ["Chỉ hỗ trợ định dạng .csv hoặc .xlsx/.xls."]}, status_code=400)

    content = await upload.read()
    if not content:
        return JSONResponse({"errors": ["File tải lên bị trống (0 byte)."]}, status_code=400)
    if len(content) > MAX_UPLOAD_BYTES:
        return JSONResponse({"errors": ["File tải lên vượt quá giới hạn tối đa 5 MB."]}, status_code=400)

    try:
        buf = io.BytesIO(content)
        orders = load_orders_from_excel(buf) if filename.endswith((".xlsx", ".xls")) else load_orders_from_csv(buf)
        errors = validate_orders(orders)
        if errors:
            return JSONResponse({"errors": errors}, status_code=400)
        return JSONResponse(
            {
                "orders": [_order_to_dict(o) for o in orders],
                "label": f"File: {getattr(upload, 'filename', 'upload')}",
            }
        )
    except Exception as exc:
        return JSONResponse({"errors": [f"Không đọc được file: {exc}"]}, status_code=400)


async def api_save_orders(request: Request) -> JSONResponse:
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp
    orders, errors = _parse_orders_payload(body.get("orders", []))
    if errors:
        return JSONResponse({"errors": errors}, status_code=400)
    save_orders_to_csv(orders, SMALL_DATA_PATH)
    return JSONResponse({"saved": len(orders), "path": str(SMALL_DATA_PATH)})


async def api_solve(request: Request) -> JSONResponse:
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp

    speed_kmh, err = _parse_positive_float(body.get("speed_kmh", DEFAULT_SPEED_KMH), "speed_kmh", 1.0, 120.0)
    if err:
        return JSONResponse({"errors": [err]}, status_code=400)
    service_min, err = _parse_positive_float(body.get("service_min", DEFAULT_SERVICE_MIN), "service_min", 0.0, 120.0)
    if err:
        return JSONResponse({"errors": [err]}, status_code=400)

    algorithm = str(body.get("algorithm", "welsh_powell"))
    if algorithm not in ("welsh_powell", "dsatur", "greedy_raw"):
        return JSONResponse({"errors": [f"Thuật toán không được hỗ trợ: {algorithm!r}"]}, status_code=400)

    enable_kempe, kempe_traversal, kempe_mode, kempe_err = _parse_kempe_params(body)
    if kempe_err:
        return JSONResponse({"errors": [kempe_err]}, status_code=400)

    use_google = bool(body.get("use_google", True))
    api_key = str(body.get("api_key", "")).strip() or load_google_maps_api_key()

    orders, errors = _parse_orders_payload(body.get("orders", []), default_service_min=service_min)
    if errors:
        return JSONResponse({"errors": errors}, status_code=400)

    adj, dist_matrix_km, route_source = build_conflict_graph(
        orders,
        avg_speed_kmh=speed_kmh,
        service_time_min=service_min,
        use_google=use_google,
        api_key=api_key,
    )

    if algorithm == "welsh_powell":
        base_colors, visit_order, base_elapsed_ms = welsh_powell_greedy(adj, sort_by_degree=True)
    elif algorithm == "dsatur":
        base_colors, visit_order, base_elapsed_ms = dsatur_coloring(adj)
    else:
        base_colors, visit_order, base_elapsed_ms = welsh_powell_greedy(adj, sort_by_degree=False)

    depot_dists_km = compute_depot_distances_km(orders)
    if enable_kempe:
        kempe_res = balance_coloring_kempe(
            adj,
            base_colors,
            orders,
            dist_matrix_km,
            depot_dists_km=depot_dists_km,
            traversal=kempe_traversal,
            mode=kempe_mode,
        )
        colors = kempe_res["colors"]
        before_metrics = kempe_res["before_metrics"]
        after_metrics = kempe_res["after_metrics"]
        kempe_step_dicts = kempe_res["step_dicts"]
        kempe_swaps = kempe_res["num_swaps"]
        kempe_ms = kempe_res["elapsed_ms"]
    else:
        colors = base_colors
        before_metrics = compute_balance_metrics(base_colors, orders, dist_matrix_km, depot_dists_km)
        after_metrics = before_metrics
        kempe_step_dicts = []
        kempe_swaps = 0
        kempe_ms = 0.0

    elapsed_ms = base_elapsed_ms + kempe_ms
    valid = is_valid_coloring(adj, colors)
    num_shippers = max(colors.values(), default=0)
    num_edges = count_edges(adj)

    # Nhóm lịch trình theo từng Shipper + bổ sung chặng 0 từ ĐH Sư phạm TP.HCM + link Google Maps chuẩn
    groups: dict[int, list[tuple[int, Order]]] = {}
    for idx, order in enumerate(orders):
        groups.setdefault(colors[idx], []).append((idx, order))

    depot_lat = float(DEPOT_HCMUE["lat"])
    depot_lon = float(DEPOT_HCMUE["lon"])
    allow_google_depot = bool(use_google and api_key and len(orders) <= GOOGLE_MATRIX_MAX_ORDERS)
    # Giữ /api/solve phản hồi tức thì (< 50 ms) bằng Haversine x1.3; tuyến OSRM bám phố thật do /api/map/routes đảm nhiệm
    allow_osrm_depot = False

    shipper_schedules: list[dict] = []
    for sid in sorted(groups.keys()):
        shift = sorted(groups[sid], key=lambda item: (item[1].start_min, item[1].id))
        first_order = shift[0][1]

        depot_dist_raw, depot_path, depot_src = get_route_geometry(
            depot_lat,
            depot_lon,
            first_order.lat,
            first_order.lon,
            use_google=allow_google_depot,
            api_key=api_key,
            use_osrm=allow_osrm_depot,
        )
        depot_km = round(depot_dist_raw, 2)
        depot_travel_min = round((depot_dist_raw / speed_kmh) * 60.0, 1) if speed_kmh > 0 else 0.0
        depot_depart_min = max(0.0, first_order.start_min - depot_travel_min)
        depot_depart_str = min_to_time_str(depot_depart_min)

        stops: list[dict] = []
        total_km_raw = depot_dist_raw
        for step, (idx, order) in enumerate(shift, start=1):
            leg_km = 0.0
            travel_min = 0.0
            if step > 1:
                prev_idx = shift[step - 2][0]
                leg_km = dist_matrix_km[prev_idx][idx]
                travel_min = (leg_km / speed_kmh) * 60.0 if speed_kmh > 0 else 0.0
                total_km_raw += leg_km
            stops.append(
                {
                    "step": step,
                    "idx": idx,
                    "id": order.id,
                    "address": order.address,
                    "start": min_to_time_str(order.start_min),
                    "end": min_to_time_str(order.end_min),
                    "leg_km": round(leg_km, 2),
                    "travel_min": round(travel_min, 1),
                }
            )

        total_km = round(total_km_raw, 2)
        total_travel_min = round((total_km_raw / speed_kmh) * 60.0, 1) if speed_kmh > 0 else 0.0

        shipper_schedules.append(
            {
                "shipper_id": sid,
                "color": get_shipper_color(sid),
                "depot": DEPOT_HCMUE,
                "depot_km": depot_km,
                "depot_travel_min": depot_travel_min,
                "depot_depart_time": depot_depart_str,
                "depart_time": depot_depart_str,
                "depot_source": depot_src,
                "depot_path": depot_path,
                "depot_leg": {
                    "from_id": str(DEPOT_HCMUE["id"]),
                    "from_name": str(DEPOT_HCMUE["name"]),
                    "to_id": first_order.id,
                    "dist_km": depot_km,
                    "travel_min": depot_travel_min,
                    "depart_time": depot_depart_str,
                    "source": depot_src,
                    "path": depot_path,
                },
                "total_km": total_km,
                "total_travel_min": total_travel_min,
                "start": stops[0]["start"],
                "end": stops[-1]["end"],
                "google_maps_url": build_google_maps_dir_url([o for _, o in shift]),
                "stops": stops,
            }
        )

    algo_comparison = run_ordering_comparison(
        adj,
        random_trials=20,
        seed=42,
        orders=orders,
        dist_matrix_km=dist_matrix_km,
        depot_dists_km=depot_dists_km,
        enable_kempe=enable_kempe,
        kempe_traversal=kempe_traversal,
        kempe_mode=kempe_mode,
        include_bfs_dfs=bool(enable_kempe and len(orders) <= 150),
    )
    traffic_rows = run_traffic_scenario_benchmark(
        orders,
        speeds=(15.0, 25.0, 35.0),
        service_time_min=service_min,
        use_google=False,
        dist_matrix_km=dist_matrix_km,
        enable_kempe=enable_kempe,
        kempe_traversal=kempe_traversal,
        kempe_mode=kempe_mode,
    )

    edges_list = [[u, v] for u in range(len(orders)) for v in sorted(adj[u]) if u < v]
    degrees = [len(adj[u]) for u in range(len(orders))]
    color_list = [colors[u] for u in range(len(orders))]
    color_list_before = [base_colors[u] for u in range(len(orders))]
    shipper_colors = {str(s): get_shipper_color(s) for s in range(1, num_shippers + 1)}

    balance_before_dict = before_metrics.to_dict()
    balance_after_dict = after_metrics.to_dict()
    kempe_summary = {
        "enabled": enable_kempe,
        "traversal": kempe_traversal,
        "mode": kempe_mode,
        "swap_count": kempe_swaps,
        "num_swaps": kempe_swaps,
        "elapsed_ms": kempe_ms,
        "order_diff_before": balance_before_dict["order_spread"],
        "order_diff_after": balance_after_dict["order_spread"],
        "km_diff_before": balance_before_dict["km_spread"],
        "km_diff_after": balance_after_dict["km_spread"],
        "before": balance_before_dict,
        "after": balance_after_dict,
        "steps": kempe_step_dicts,
        "swap_history": kempe_step_dicts,
    }

    return JSONResponse(
        {
            "depot": DEPOT_HCMUE,
            "algorithm": algorithm,
            "orders": [_order_to_dict(o) for o in orders],
            "num_orders": len(orders),
            "num_edges": num_edges,
            "num_shippers": num_shippers,
            "elapsed_ms": round(elapsed_ms, 3),
            "is_valid": valid,
            "route_source": route_source,
            "clique_lower_bound": compute_clique_lower_bound(adj),
            "edges": edges_list,
            "degrees": degrees,
            "colors": color_list,
            "colors_before_kempe": color_list_before,
            "shipper_colors": shipper_colors,
            "visit_order": visit_order,
            "shipper_schedules": shipper_schedules,
            "kempe_enabled": enable_kempe,
            "kempe_traversal": kempe_traversal,
            "kempe_method": kempe_traversal,
            "kempe_mode": kempe_mode,
            "kempe_swaps": kempe_swaps,
            "kempe_ms": kempe_ms,
            "balance_before": balance_before_dict,
            "balance_after": balance_after_dict,
            "kempe_steps": kempe_step_dicts,
            "kempe_summary": kempe_summary,
            "benchmarks": {
                "algo_comparison": algo_comparison,
                "traffic_rows": traffic_rows,
            },
        }
    )


async def api_map_routes(request: Request) -> JSONResponse:
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp
    raw_orders = body.get("orders", [])
    colors_raw = body.get("colors", [])
    selected_shipper = str(body.get("selected_shipper", "ALL"))
    draw_routes = bool(body.get("draw_routes", True))
    api_key = str(body.get("api_key", "")).strip()
    speed_kmh, speed_err = _parse_positive_float(body.get("speed_kmh", DEFAULT_SPEED_KMH), "speed_kmh", 1.0, 120.0)
    if speed_err:
        speed_kmh = DEFAULT_SPEED_KMH

    orders, errors = _parse_orders_payload(raw_orders)
    if errors:
        return JSONResponse({"errors": errors}, status_code=400)

    colors_map, colors_err = _parse_colors_param(body, len(orders))
    if colors_err or colors_map is None:
        return JSONResponse({"errors": [colors_err or "Tham số 'colors' không hợp lệ."]}, status_code=400)

    groups: dict[int, list[tuple[int, Order]]] = {}
    for idx, o in enumerate(orders):
        sid = colors_map[idx]
        if selected_shipper != "ALL" and str(sid) != selected_shipper:
            continue
        groups.setdefault(sid, []).append((idx, o))

    allow_google_legs = draw_routes and bool(api_key) and len(orders) <= 30
    allow_osrm_legs = draw_routes and (not allow_google_legs) and len(orders) <= 30
    depot_lat = float(DEPOT_HCMUE["lat"])
    depot_lon = float(DEPOT_HCMUE["lon"])
    routes_payload: list[dict] = []

    for sid in sorted(groups.keys()):
        shift = sorted(groups[sid], key=lambda pair: (pair[1].start_min, pair[1].id))
        first_order = shift[0][1]

        # Chặng 0: ĐH Sư phạm TP.HCM -> Đơn #1
        depot_dist_km, depot_pts, depot_src = get_route_geometry(
            depot_lat,
            depot_lon,
            first_order.lat,
            first_order.lon,
            use_google=allow_google_legs,
            api_key=api_key,
            use_osrm=allow_osrm_legs,
        )
        depot_km = round(depot_dist_km, 2)
        depot_travel_min = round((depot_dist_km / speed_kmh) * 60.0, 1) if speed_kmh > 0 else 0.0
        depot_depart_min = max(0.0, first_order.start_min - depot_travel_min)
        depot_depart_str = min_to_time_str(depot_depart_min)

        depot_leg = {
            "leg_index": 0,
            "is_depot": True,
            "from_id": str(DEPOT_HCMUE["id"]),
            "from_name": str(DEPOT_HCMUE["name"]),
            "to_id": first_order.id,
            "dist_km": depot_km,
            "travel_min": depot_travel_min,
            "depart_time": depot_depart_str,
            "source": depot_src,
            "path": depot_pts,
        }

        legs = [depot_leg]
        total_km = depot_dist_km
        for k in range(len(shift) - 1):
            o1, o2 = shift[k][1], shift[k + 1][1]
            dist_km, pts, src = get_route_geometry(
                o1.lat,
                o1.lon,
                o2.lat,
                o2.lon,
                use_google=allow_google_legs,
                api_key=api_key,
                use_osrm=allow_osrm_legs,
            )
            total_km += dist_km
            leg_min = round((dist_km / speed_kmh) * 60.0, 1) if speed_kmh > 0 else 0.0
            legs.append(
                {
                    "leg_index": k + 1,
                    "is_depot": False,
                    "from_id": o1.id,
                    "to_id": o2.id,
                    "dist_km": round(dist_km, 2),
                    "travel_min": leg_min,
                    "source": src,
                    "path": pts,
                }
            )

        stops = []
        for step, (idx, o) in enumerate(shift, start=1):
            leg_info = legs[step - 1]
            stops.append(
                {
                    "step": step,
                    "idx": idx,
                    "label": f"S{sid}·{step}",
                    "id": o.id,
                    "address": o.address,
                    "time": f"{min_to_time_str(o.start_min)}–{min_to_time_str(o.end_min)}",
                    "lat": o.lat,
                    "lon": o.lon,
                    "leg_km": leg_info["dist_km"],
                    "travel_min": leg_info["travel_min"],
                    "leg_source": leg_info["source"],
                }
            )
        total_min = round((total_km / speed_kmh) * 60.0, 1) if speed_kmh > 0 else 0.0
        window_str = f"{min_to_time_str(shift[0][1].start_min)}–{min_to_time_str(shift[-1][1].end_min)}"
        routes_payload.append(
            {
                "shipper_id": sid,
                "color": get_shipper_color(sid),
                "depot": DEPOT_HCMUE,
                "depot_km": depot_km,
                "depot_travel_min": depot_travel_min,
                "depot_depart_time": depot_depart_str,
                "depart_time": depot_depart_str,
                "depot_source": depot_src,
                "depot_path": depot_pts,
                "depot_leg": depot_leg,
                "window": window_str,
                "total_km": round(total_km, 2),
                "total_travel_min": total_min,
                "google_maps_url": build_google_maps_dir_url([o for _, o in shift]),
                "stops": stops,
                "legs": legs,
            }
        )

    return JSONResponse({"depot": DEPOT_HCMUE, "routes": routes_payload})


async def api_geocode_search(request: Request) -> JSONResponse:
    """Tìm địa chỉ TP.HCM / bóc link Google Maps / tọa độ thô (3-trong-1, miễn phí 0 API Key)."""
    q = str(request.query_params.get("q", "")).strip()
    try:
        limit = max(1, min(10, int(request.query_params.get("limit", "6"))))
    except ValueError:
        limit = 6
    result = search_hcm_address(q, limit=limit)
    if result.get("error"):
        return JSONResponse({"errors": [result["error"]], "items": [], "mode": result.get("mode", "search")}, status_code=400)
    return JSONResponse(result)


async def api_geocode_reverse(request: Request) -> JSONResponse:
    """Gợi ý ngược tên đường/quận TP.HCM khi người dùng click trực tiếp lên bản đồ."""
    lat, err_lat = _parse_positive_float(request.query_params.get("lat"), "lat", -90.0, 90.0)
    if err_lat:
        return JSONResponse({"errors": [err_lat]}, status_code=400)
    lon, err_lon = _parse_positive_float(request.query_params.get("lon"), "lon", -180.0, 180.0)
    if err_lon:
        return JSONResponse({"errors": [err_lon]}, status_code=400)
    return JSONResponse(reverse_geocode_hcm(lat, lon))


async def api_geocode_parse_gmaps(request: Request) -> JSONResponse:
    """Bóc tọa độ và tên địa điểm từ đường link Google Maps người dùng dán vào."""
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp
    url = str(body.get("url", "")).strip()
    parsed = parse_google_maps_url(url)
    if not parsed:
        return JSONResponse(
            {"errors": ["Không đọc được tọa độ từ link Google Maps này. Hãy chọn 1 địa điểm cụ thể trên Google Maps rồi copy link."]},
            status_code=400,
        )
    return JSONResponse(parsed)


async def api_export_excel(request: Request) -> Response:
    body, err_resp = await _read_json_body(request)
    if err_resp is not None:
        return err_resp

    speed_kmh, err = _parse_positive_float(body.get("speed_kmh", DEFAULT_SPEED_KMH), "speed_kmh", 1.0, 120.0)
    if err:
        return JSONResponse({"errors": [err]}, status_code=400)
    service_min, err = _parse_positive_float(body.get("service_min", DEFAULT_SERVICE_MIN), "service_min", 0.0, 120.0)
    if err:
        return JSONResponse({"errors": [err]}, status_code=400)

    use_google = bool(body.get("use_google", False))
    api_key = str(body.get("api_key", "")).strip() or load_google_maps_api_key()

    orders, errors = _parse_orders_payload(body.get("orders", []), default_service_min=service_min)
    if errors:
        return JSONResponse({"errors": errors}, status_code=400)

    colors_map, colors_err = _parse_colors_param(body, len(orders))
    if colors_err or colors_map is None:
        return JSONResponse({"errors": [colors_err or "Tham số 'colors' không hợp lệ."]}, status_code=400)

    _, dist_matrix, _ = build_conflict_graph(
        orders,
        avg_speed_kmh=speed_kmh,
        service_time_min=service_min,
        use_google=use_google,
        api_key=api_key,
    )
    xlsx_bytes = export_schedule_to_excel(
        orders,
        colors_map,
        dist_matrix_km=dist_matrix,
        avg_speed_kmh=speed_kmh,
        service_time_min=service_min,
    )
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Lich_Trinh_Shipper_TPHCM.xlsx"'},
    )


async def api_health(request: Request) -> JSONResponse:
    return JSONResponse({"status": "ok"})


class _NoCacheStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope) -> Response:
        resp = await super().get_response(path, scope)
        if path == "" or path.endswith((".html", ".css", ".js")):
            resp.headers["Cache-Control"] = "no-cache"
        return resp


app = Starlette(
    routes=[
        Route("/api/health", api_health, methods=["GET"]),
        Route("/api/config", api_config, methods=["GET"]),
        Route("/api/orders/sample", api_sample_orders, methods=["GET"]),
        Route("/api/orders/large", api_large_orders, methods=["GET"]),
        Route("/api/orders/generate", api_generate_orders, methods=["POST"]),
        Route("/api/orders/upload", api_upload_orders, methods=["POST"]),
        Route("/api/orders/save", api_save_orders, methods=["POST"]),
        Route("/api/solve", api_solve, methods=["POST"]),
        Route("/api/map/routes", api_map_routes, methods=["POST"]),
        Route("/api/geocode/search", api_geocode_search, methods=["GET"]),
        Route("/api/geocode/reverse", api_geocode_reverse, methods=["GET"]),
        Route("/api/geocode/parse-gmaps", api_geocode_parse_gmaps, methods=["POST"]),
        Route("/api/benchmark/scale", api_benchmark_scale, methods=["POST"]),
        Route("/api/export/excel", api_export_excel, methods=["POST"]),
        Mount("/", app=_NoCacheStaticFiles(directory=str(WEB_DIR), html=True), name="web"),
    ]
)


def _open_browser_later(url: str) -> None:
    time.sleep(1.1)
    webbrowser.open(url)


if __name__ == "__main__":
    ensure_large_dataset_exists()
    host = "127.0.0.1"
    port = 8501
    url = f"http://{host}:{port}"
    print(f"Đang khởi chạy giao diện Apple Bento tại {url} ...")
    threading.Thread(target=_open_browser_later, args=(url,), daemon=True).start()
    uvicorn.run(app, host=host, port=port, log_level="warning")