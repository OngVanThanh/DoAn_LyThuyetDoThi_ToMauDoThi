# Đồ án Lý thuyết Đồ thị — Phân bổ Shipper Giao hàng TP.HCM (Tô màu Đồ thị)

Hệ thống mô hình hóa bài toán lập lịch giao hàng tại **TP. Hồ Chí Minh** thành bài toán **Tô màu Đồ thị Xung đột** $G = (V, E)$, sử dụng thuật toán lõi **Welsh-Powell + Largest-First Greedy** ($O(V \log V + E)$), đối chứng với **DSATUR** và **Greedy ngẫu nhiên**, tích hợp **Bản đồ Leaflet Tối giản (Esri World Gray Canvas + OSRM Public API, 0 API Key)**, điểm xuất phát **ĐH Sư phạm TP.HCM**, **nhập địa điểm 3-trong-1** (tìm địa chỉ TP.HCM, bóc link Google Maps kể cả `maps.app.goo.gl`, click bản đồ gợi ý tên đường) và cơ chế dự phòng **Bản đồ Vector TP.HCM + Haversine × 1.3** chạy mượt khi mất mạng.

---

## 1. Mô hình Toán học & Thuật toán

- **Đồ thị xung đột $G = (V, E)$ (chiến lược bảo toàn khung giờ cam kết — *Fixed-slot*):**
  Mỗi đơn hàng $i \in V$ có tọa độ $(lat_i, lon_i)$, khung giờ $[b_i, e_i]$ (lưu nội bộ bằng **phút** để tránh sai số thập phân) và thời gian bàn giao tại chỗ $s_i$ (mặc định `5 phút`). Hai đơn $(i, j)$ có cạnh xung đột khi không thể phục vụ nối tiếp theo cả hai chiều:
  $$\big(e_i + s_i + t(i, j) > b_j\big) \;\land\; \big(e_j + s_j + t(j, i) > b_i\big)$$
  trong đó $t(i, j) = \frac{d(i, j)}{v} \times 60$ phút ($d(i, j)$ lấy từ Haversine × 1.3 hoặc Google Routes Matrix; $v$ là tốc độ xe máy `15–45 km/h`).
- **Điểm xuất phát (Depot) lộ trình Shipper:**
  Mỗi ca giao hàng trên Tab 2 và liên kết chỉ đường Google Maps Directions đều xuất phát từ **Trường ĐH Sư phạm TP.HCM** (`280 An Dương Vương, Quận 5`, tọa độ `10.76115, 106.68217`) tới lần lượt các điểm dừng được phân công.
- **Thuật toán chính (`Source/core/algorithms.py` — thuần Python 100%):**
  - **Welsh-Powell + Largest-First Greedy:** Sắp xếp đỉnh theo `(-deg(u), index)` (khớp 100% bài giải tay), gán màu nhỏ nhất chưa dùng ở láng giềng. Đã chứng minh bằng kiểm thử tự động cho bảng màu trùng khớp 100% với Welsh-Powell quét từng lớp màu nhưng tối ưu độ phức tạp xuống $O(V \log V + E)$.
  - **DSATUR:** Chọn đỉnh có bậc bão hòa lớn nhất để đối chứng.
  - **Cận dưới lý thuyết Clique $\omega(G)$:** Tính bằng `networkx` trên đồ thị nhỏ ($N \le 30$) để kiểm chứng độ sát tối ưu $\omega(G) \le \chi(G)$.

---

## 2. Kiến trúc Hệ thống 4 Tầng

```mermaid
flowchart TD
    subgraph FE["1. Tầng Giao diện — Apple Bento 100vh (Source/web)"]
        HTML["index.html + styles.css + vendor/leaflet (Light/Dark, 0 CDN)"]
        MAIN["js/main.js + js/api.js (State, Debounce, Timeout, Toast)"]
        T1["Tab 1: graphView.js (Đồ thị + Từng bước + Lịch trình)"]
        T2["Tab 2: mapView.js (Leaflet Esri Gray Canvas + OSRM + Thêm 3-trong-1)"]
        T3["Tab 3: editorView.js (Bảng CSV + Modal Link GMaps & Bản đồ mini)"]
        T4["Tab 4: chartsView.js (Biểu đồ + Thực nghiệm 5 mốc)"]
    end

    subgraph API["2. Tầng API Server (Source/server.py)"]
        SRV["Starlette + Uvicorn (http://127.0.0.1:8501)"]
    end

    subgraph CORE["3. Tầng Lõi Thuật toán — Thuần Python (Source/core)"]
        MOD["models.py (Order, HH:MM, validate_orders)"]
        GB["graph_builder.py (Dựng đồ thị xung đột adj)"]
        ALG["algorithms.py (Welsh-Powell, DSATUR, Clique LB)"]
        BM["benchmark.py (So sánh thuật toán & 15/25/35 km/h)"]
    end

    subgraph SVC["4. Tầng Dịch vụ & Dữ liệu (Source/services & data)"]
        RT["routing_service.py (OSRM / Google Routes + Haversine + Depot ĐHSP)"]
        GEO["geocoding_service.py (Tìm địa chỉ, Parse Link GMaps, Reverse)"]
        DL["data_loader.py (CSV/Excel I/O & xuất .xlsx 2 sheet)"]
        DG["data_generator.py (Sinh cụm 14 quận TP.HCM)"]
        CSV["data/orders_hcm_small.csv (12) & orders_hcm_large.csv (100)"]
    end

    MAIN --> SRV
    T1 & T2 & T3 & T4 --> MAIN
    SRV --> MOD & GB & ALG & BM & RT & GEO & DL & DG
    GB --> RT
    BM --> GB & ALG
    DL --> CSV
    DG --> CSV
```

### Danh sách REST API Endpoints (`Source/server.py`)
| Method | Endpoint | Chức năng |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Kiểm tra trạng thái hoạt động server |
| `GET` | `/api/config` | Trả cấu hình hệ thống & thông số mặc định |
| `GET` | `/api/orders/sample` | Đọc tập chuẩn 12 đơn TP.HCM (`orders_hcm_small.csv`) |
| `GET` | `/api/orders/large` | Đọc tập thực nghiệm 100 đơn TP.HCM (`orders_hcm_large.csv`) |
| `POST` | `/api/orders/generate` | Sinh ngẫu nhiên `1–500` đơn theo 14 cụm quận TP.HCM |
| `POST` | `/api/orders/upload` | Tải lên file `.csv` / `.xlsx` kèm kiểm tra hợp lệ |
| `POST` | `/api/orders/save` | Lưu danh sách đơn xuống `orders_hcm_small.csv` |
| `POST` | `/api/solve` | Dựng đồ thị, tô màu, kiểm chứng hợp lệ & tính benchmark |
| `POST` | `/api/map/routes` | Lấy tuyến đường phố OSRM/Haversine từ ĐH Sư phạm TP.HCM cho Tab 2 |
| `GET` | `/api/geocode/search` | Tìm địa chỉ TP.HCM / đọc link Google Maps / tọa độ thô (3-trong-1) |
| `GET` | `/api/geocode/reverse` | Gợi ý ngược tên đường/quận TP.HCM từ `(lat, lon)` khi click bản đồ |
| `POST` | `/api/geocode/parse-gmaps` | Bóc tọa độ & tên địa điểm từ link Google Maps (kể cả `maps.app.goo.gl`) |
| `POST` | `/api/benchmark/scale` | Chạy thực nghiệm 5 mốc quy mô (`12, 50, 100, 300, 500` đơn) |
| `POST` | `/api/export/excel` | Xuất lịch trình phân công Shipper thành file `.xlsx` 2 sheet |

---

## 3. Cấu trúc Thư mục Nộp bài (`Source/` – `Release/`)

```text
DoAn_LyThuyetDoThi_ToMauDoThi/
├── .gitignore
├── README.md
├── Source/
│   ├── .env.example                 # Mẫu cấu hình GOOGLE_MAPS_API_KEY (tùy chọn)
│   ├── server.py                    # Backend Starlette + Uvicorn (REST API & Static Web)
│   ├── config.py                    # Hằng số, Depot ĐH Sư phạm TP.HCM, bảng màu Hex/HSL
│   ├── pytest.ini                   # Cấu hình pythonpath cho pytest
│   ├── requirements.txt             # Thư viện Python khóa phiên bản ổn định
│   ├── core/                        # models.py, graph_builder.py, algorithms.py, benchmark.py
│   ├── services/                    # routing_service.py, geocoding_service.py, data_loader.py, data_generator.py
│   ├── web/                         # index.html, styles.css, vendor/leaflet/, js/{api,graphView,mapView,editorView,chartsView,main}.js
│   ├── data/                        # orders_hcm_small.csv (12 đơn), orders_hcm_large.csv (100 đơn)
│   └── tests/                       # test_algorithms.py, test_api.py
└── Release/
    ├── 1_Cai_Dat_Moi_Truong.bat     # Cài đặt môi trường 1-click trên Windows
    ├── 2_Chay_Chuong_Trinh.bat      # Khởi chạy Web App tại http://127.0.0.1:8501
    └── Huong_Dan_Su_Dung.txt
```

---

## 4. Hướng dẫn Cài đặt & Chạy từ Đầu

### Yêu cầu hệ thống
- Windows 10/11 (hoặc macOS/Linux)
- **Python 3.10+** *(trên Windows nhớ tick chọn **Add python.exe to PATH**)*
- Kết nối Internet cho lần cài đặt thư viện đầu tiên

### Cách 1: Chạy nhanh 1-click trên Windows (Khuyên dùng)
1. Click đúp **`Release\1_Cai_Dat_Moi_Truong.bat`** *(chỉ chạy 1 lần đầu để tự tạo `Source\.venv` và cài `requirements.txt`)*.
2. Click đúp **`Release\2_Chay_Chuong_Trinh.bat`** — trình duyệt sẽ tự động mở tại **`http://127.0.0.1:8501`**.

### Cách 2: Chạy thủ công từ Terminal (PowerShell)
```powershell
# 1. Di chuyển vào thư mục Source
cd DoAn_LyThuyetDoThi_ToMauDoThi\Source

# 2. Tạo và kích hoạt môi trường ảo
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 3. Cài đặt toàn bộ thư viện
pip install -r requirements.txt

# 4. Khởi chạy ứng dụng Web
python server.py
```
*(Mở trình duyệt tại `http://127.0.0.1:8501`. Nếu PowerShell chặn script kích hoạt `.venv`, chạy 1 lần lệnh `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` hoặc chạy trực tiếp `.\.venv\Scripts\python.exe server.py`.)*

### Các tính năng Giao diện Mới (4 Tab Apple Bento)
- **Tab 1 — Đồ thị & Lịch trình:** Đồ thị xung đột kéo thả đỉnh, chạy từng bước Welsh-Powell, bảng thứ tự duyệt & bậc đỉnh, lịch trình Shipper kèm link Google Maps Directions xuất phát từ **ĐH Sư phạm TP.HCM**, và xuất Excel `.xlsx` 2 sheet.
- **Tab 2 — Live Map TP.HCM:** Bản đồ tối giản **Leaflet (Esri World Gray Canvas Light/Dark)** đóng gói cục bộ + bám phố **OSRM** miễn phí (0 API Key), hiển thị điểm xuất phát **ĐH Sư phạm TP.HCM** (`ĐHSP`), lọc từng Shipper đồng bộ 2 chiều và form **Thêm đơn mới (3-trong-1)**.
- **Tab 3 — Quản lý Dữ liệu:** Bảng chỉnh sửa trực tiếp, kiểm tra lỗi biên tự động, lưu CSV mẫu. Bấm **`+ Thêm dòng mới`** để mở hộp thoại chọn địa điểm song song:
  1. **Dán Link Google Maps / Tìm địa chỉ TP.HCM** (hỗ trợ cả link đầy đủ lẫn link rút gọn `maps.app.goo.gl`).
  2. **Bản đồ Leaflet Tối giản mini** (click trực tiếp thả ghim lấy `lat, lon` và tự gợi ý tên đường qua `/api/geocode/reverse`).
  Kèm ô chỉnh nhanh địa chỉ, giờ bắt đầu/kết thúc để chèn dòng mới với mã `DHxx` tự tăng không trùng.
- **Tab 4 — Thực nghiệm & So sánh:** Biểu đồ so sánh thuật toán với cận dưới Clique $\omega(G)$, biểu đồ kẹt xe `15 / 25 / 35 km/h` và thực nghiệm 5 mốc quy mô (`12 · 50 · 100 · 300 · 500` đơn).

---

## 5. Chạy Bộ Kiểm thử Tự động (`pytest`)

Đứng tại thư mục `Source/` và chạy:
```powershell
.\.venv\Scripts\pytest.exe -v
```

Bộ kiểm thử (`20 test cases`) xác minh tự động toàn bộ:
- **Thuật toán lõi (`tests/test_algorithms.py`):** Đồ thị rỗng, $K_5$, $C_4/C_5$, 50 đồ thị ngẫu nhiên (Welsh-Powell & DSATUR), chứng minh Welsh-Powell kinh điển = Largest-First Greedy 100%, bộ 12 đơn chuẩn TP.HCM, validation dữ liệu biên, giải mã Google Polyline & URL chỉ đường, và dự phòng offline khi gặp `ConnectionError`/`Timeout`/`HTTPError`.
- **Tích hợp HTTP, Geocoding & Luồng lỗi (`tests/test_api.py`):** Tải HTML/CSS/6 module JS & thư viện Leaflet cục bộ, nạp 12 & 100 đơn CSV, sinh `n = 1` đơn ở `/api/orders/generate`, xác minh điểm xuất phát **ĐH Sư phạm TP.HCM** trong `/api/map/routes` & link Google Maps, chạy cả 3 thuật toán, xuất Excel `.xlsx`, chạy thực nghiệm đa quy mô, kiểm thử nhập đơn 3-trong-1 + Tab 3 Map Picker + giải mã link rút gọn `maps.app.goo.gl`, upload CSV hợp lệ và bắt lỗi `400` cho các trường hợp biên.

---

## 6. Xử lý Sự cố Thường gặp
- **Cổng `8501` đang bị chiếm:** Đóng cửa sổ terminal cũ (`server.py` đang chạy trước đó) rồi chạy lại `2_Chay_Chuong_Trinh.bat`.
- **Mất Wi-Fi khi trình diễn:** Giao diện HTML/CSS/JS và thư viện Leaflet được đóng gói cục bộ (0 phụ thuộc CDN ngoài). Khi mất mạng, hệ thống tự chuyển mượt sang **Bản đồ Vector TP.HCM**, từ điển 33 địa danh TP.HCM nội bộ và khoảng cách **Haversine × 1.3**.
- **Tùy chọn Google Routes API (`GOOGLE_MAPS_API_KEY`):** Mặc định hệ thống chạy miễn phí 100% với **Esri Gray Canvas + OSRM + Nominatim**. Nếu muốn dùng Google Routes Matrix (cho $N \le 25$), sao chép `Source\.env.example` thành `Source\.env` và điền `GOOGLE_MAPS_API_KEY`.
