# Đồ án Lý thuyết Đồ thị — Phân bổ Shipper Giao hàng TP.HCM (Tô màu Đồ thị)

Hệ thống mô hình hóa bài toán lập lịch giao hàng tại **TP. Hồ Chí Minh** thành bài toán **Tô màu Đồ thị Xung đột** $G = (V, E)$, sử dụng thuật toán lõi **Welsh-Powell + Largest-First Greedy** ($O(V \log V + E)$), đối chứng với **DSATUR** và **Greedy ngẫu nhiên**, tích hợp **Google Maps Platform** (Maps JavaScript API + Routes API) với cơ chế dự phòng **Haversine × 1.3** chạy độc lập khi mất mạng.

---

## 1. Mô hình Toán học & Thuật toán

- **Đồ thị xung đột $G = (V, E)$ (chiến lược bảo toàn khung giờ cam kết — *Fixed-slot*):**
  Mỗi đơn hàng $i \in V$ có tọa độ $(lat_i, lon_i)$, khung giờ $[b_i, e_i]$ (lưu nội bộ bằng **phút** để tránh sai số thập phân) và thời gian bàn giao tại chỗ $s_i$ (mặc định `5 phút`). Hai đơn $(i, j)$ có cạnh xung đột khi không thể phục vụ nối tiếp theo cả hai chiều:
  $$\big(e_i + s_i + t(i, j) > b_j\big) \;\land\; \big(e_j + s_j + t(j, i) > b_i\big)$$
  trong đó $t(i, j) = \frac{d(i, j)}{v} \times 60$ phút ($d(i, j)$ lấy từ Google Routes API hoặc Haversine × 1.3; $v$ là tốc độ xe máy `15–45 km/h`).
- **Thuật toán chính (`Source/core/algorithms.py` — thuần Python 100%):**
  - **Welsh-Powell + Largest-First Greedy:** Sắp xếp đỉnh theo `(-deg(u), index)` (khớp 100% bài giải tay), gán màu nhỏ nhất chưa dùng ở láng giềng. Đã chứng minh bằng kiểm thử tự động cho bảng màu trùng khớp 100% với Welsh-Powell quét từng lớp màu nhưng tối ưu độ phức tạp xuống $O(V \log V + E)$.
  - **DSATUR:** Chọn đỉnh có bậc bão hòa lớn nhất để đối chứng.
  - **Cận dưới lý thuyết Clique $\omega(G)$:** Tính bằng `networkx` trên đồ thị nhỏ ($N \le 30$) để kiểm chứng độ sát tối ưu $\omega(G) \le \chi(G)$.

---

## 2. Kiến trúc Hệ thống 4 Tầng

```mermaid
flowchart TD
    subgraph FE["1. Tầng Giao diện — Apple Bento 100vh (Source/web)"]
        HTML["index.html + styles.css (Light/Dark, không cần CDN)"]
        MAIN["js/main.js + js/api.js (State, Debounce, Timeout, Toast)"]
        T1["Tab 1: graphView.js (Đồ thị + Từng bước + Lịch trình)"]
        T2["Tab 2: mapView.js (Google Maps JS API + Vector Fallback)"]
        T3["Tab 3: editorView.js (Bảng chỉnh sửa & Validation)"]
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
        RT["routing_service.py (Google Routes Matrix/Polyline + Haversine)"]
        DL["data_loader.py (CSV/Excel I/O & xuất .xlsx 2 sheet)"]
        DG["data_generator.py (Sinh cụm 14 quận TP.HCM)"]
        CSV["data/orders_hcm_small.csv (12) & orders_hcm_large.csv (100)"]
    end

    MAIN --> SRV
    T1 & T2 & T3 & T4 --> MAIN
    SRV --> MOD & GB & ALG & BM & RT & DL & DG
    GB --> RT
    BM --> GB & ALG
    DL --> CSV
    DG --> CSV
```

### Danh sách REST API Endpoints (`Source/server.py`)
| Method | Endpoint | Chức năng |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Kiểm tra trạng thái hoạt động server |
| `GET` | `/api/config` | Trả cấu hình hệ thống & trạng thái `GOOGLE_MAPS_API_KEY` |
| `GET` | `/api/orders/sample` | Đọc tập chuẩn 12 đơn TP.HCM (`orders_hcm_small.csv`) |
| `GET` | `/api/orders/large` | Đọc tập thực nghiệm 100 đơn TP.HCM (`orders_hcm_large.csv`) |
| `POST` | `/api/orders/generate` | Sinh ngẫu nhiên 10–500 đơn theo 14 cụm quận TP.HCM |
| `POST` | `/api/orders/upload` | Tải lên file `.csv` / `.xlsx` kèm kiểm tra hợp lệ |
| `POST` | `/api/orders/save` | Lưu danh sách đơn xuống `orders_hcm_small.csv` |
| `POST` | `/api/solve` | Dựng đồ thị, tô màu, kiểm chứng hợp lệ & tính benchmark |
| `POST` | `/api/map/routes` | Lấy tuyến đường phố Google Routes (hoặc Haversine) cho Tab 2 |
| `POST` | `/api/benchmark/scale` | Chạy thực nghiệm 5 mốc quy mô (`12, 50, 100, 300, 500` đơn) |
| `POST` | `/api/export/excel` | Xuất lịch trình phân công Shipper thành file `.xlsx` 2 sheet |

---

## 3. Cấu trúc Thư mục Nộp bài (`Source/` – `Release/`)

```text
DoAn_LyThuyetDoThi_ToMauDoThi/
├── .gitignore
├── README.md
├── Source/
│   ├── .env.example                 # Mẫu cấu hình GOOGLE_MAPS_API_KEY
│   ├── server.py                    # Backend Starlette + Uvicorn (REST API & Static Web)
│   ├── config.py                    # Hằng số, bảng màu Hex/HSL, đọc .env
│   ├── pytest.ini                   # Cấu hình pythonpath cho pytest
│   ├── requirements.txt             # Thư viện Python khóa phiên bản ổn định
│   ├── core/                        # models.py, graph_builder.py, algorithms.py, benchmark.py
│   ├── services/                    # routing_service.py, data_loader.py, data_generator.py
│   ├── web/                         # index.html, styles.css, js/{api,graphView,mapView,editorView,chartsView,main}.js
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

### Cấu hình Google Maps Platform (Phương án B)
1. Trên Google Cloud Console, bật 2 API: **Maps JavaScript API** và **Routes API**.
2. Nạp API Key bằng 1 trong 2 cách *(không commit Key lên GitHub — `.env` đã nằm trong `.gitignore`)*:
   - **Cách A (File `.env`):** Sao chép `Source\.env.example` thành `Source\.env` và điền:
     ```env
     GOOGLE_MAPS_API_KEY=your_api_key_here
     ```
   - **Cách B (Trực tiếp trên Web):** Bấm nút **Menu** góc trên trái $\rightarrow$ mục **Google Maps API** $\rightarrow$ dán Key vào ô mật khẩu.
3. **Dự phòng tự động:** Khi chưa có Key, mất Wi-Fi, hoặc số đơn $N > 25$ (vượt giới hạn 625 phần tử/request của Google Routes Matrix), hệ thống tự chuyển mượt sang **Haversine × 1.3** và **Bản đồ Vector TP.HCM** mà không gây lỗi.

---

## 5. Chạy Bộ Kiểm thử Tự động (`pytest`)

Đứng tại thư mục `Source/` và chạy:
```powershell
.\.venv\Scripts\pytest.exe -v
```

Bộ kiểm thử (`17 test cases`) xác minh tự động toàn bộ:
- **Thuật toán lõi (`tests/test_algorithms.py`):** Đồ thị rỗng, $K_5$, $C_4/C_5$, 50 đồ thị ngẫu nhiên (Welsh-Powell & DSATUR), chứng minh Welsh-Powell kinh điển = Largest-First Greedy 100%, bộ 12 đơn chuẩn TP.HCM, validation dữ liệu biên, giải mã Google Polyline & URL chỉ đường, và dự phòng offline khi gặp `ConnectionError`/`Timeout`/`HTTPError`.
- **Tích hợp HTTP & Luồng lỗi (`tests/test_api.py`):** Tải HTML/CSS/6 module JS, nạp 12 & 100 đơn CSV, chạy cả 3 thuật toán, lọc tuyến bản đồ, xuất Excel `.xlsx`, chạy thực nghiệm đa quy mô, upload CSV hợp lệ và bắt lỗi `400` cho JSON hỏng, danh sách rỗng, tốc độ $\le 0$, thuật toán lạ, file 0 byte, sai đuôi file, thiếu cột và file `.xlsx` lỗi.

---

## 6. Xử lý Sự cố Thường gặp
- **Cổng `8501` đang bị chiếm:** Đóng cửa sổ terminal cũ (Streamlit hoặc `server.py` đang chạy trước đó) rồi chạy lại `2_Chay_Chuong_Trinh.bat`.
- **Mất Wi-Fi khi trình diễn:** Giao diện HTML/CSS/JS không phụ thuộc CDN ngoài nên vẫn chạy mượt 100%; Google Maps JS sau tối đa 6 giây sẽ tự chuyển về Bản đồ Vector TP.HCM và khoảng cách Haversine × 1.3.
- **Google Maps báo lỗi xác thực Key:** Kiểm tra đã bật đủ **Maps JavaScript API** + **Routes API**, đã gắn Billing Account trên Google Cloud và không chặn referrer `http://127.0.0.1:8501/*`.
