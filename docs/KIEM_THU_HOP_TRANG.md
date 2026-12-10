# TÀI LIỆU KIỂM THỬ HỘP TRẮNG (WHITE-BOX TESTING) - HỆ THỐNG FESTICKET

Tài liệu này tổng hợp danh sách testcase kiểm thử hộp trắng (mức đơn vị và mức luồng API/CSDL), hướng dẫn thực thi bằng bộ test tự động tại `tests/whitebox.test.js` và kết quả độ phủ mã nguồn (Code Coverage) thực tế.

---

## 1. Danh sách Testcase Kiểm thử Hộp trắng

### Phần A: Kiểm thử mức đơn vị (Unit White-box — Branch & Condition Coverage)

| Mã TC | Hàm / Module mục tiêu | Tệp nguồn | Điều kiện / Nhánh bên trong mã nguồn cần phủ | Dữ liệu đầu vào kiểm thử | Kết quả mong đợi |
|---|---|---|---|---|---|
| **WB-U01** | `normalizeVietnamese(str)` | `db.js` | 1. `str === null \|\| str === undefined`<br>2. Chuỗi có dấu tiếng Việt, `đ`/`Đ`, khoảng trắng đầu/cuối | `null`, `undefined`, `"  Đêm Nhạc Ánh Sáng  "`, `"ĐÀ NẴNG - HỒ CHÍ MINH"` | Trả về `""` với `null`/`undefined`; `"dem nhac anh sang"`, `"da nang - ho chi minh"` |
| **WB-U02** | `isValidEmail(email)` | `server.js` | 1. `!email \|\| typeof email !== 'string'`<br>2. `startsWith('.')`, `endsWith('.')`, `includes('..')`<br>3. `parts.length !== 2`, `!local \|\| !domain`<br>4. `local`/`domain` bắt đầu hoặc kết thúc bằng `.`<br>5. Regex TLD `< 2` ký tự vs email hợp lệ | `""`, `null`, `12345`, `".user@domain.com"`, `"user@domain.com."`, `"user..name@domain.com"`, `"invalid-email"`, `"a@b@c.com"`, `"@domain.com"`, `"user@"`, `"user.@domain.com"`, `"user@.domain.com"`, `"user@domain.c"`, `"  User.Test@Festicket.VN  "` | Trả về `false` ở mọi nhánh lỗi; `true` với `"  User.Test@Festicket.VN  "` |
| **WB-U03** | `saveBase64Image(base64Str, prefix)` | `server.js` | 1. `!base64Str \|\| typeof base64Str !== 'string'`<br>2. Chuỗi đã bắt đầu bằng `/trangchu/images/`<br>3. Không khớp regex `data:image/...;base64,...`<br>4. Extension không thuộc `['png','jpg','webp','gif','svg']` (VD: `bmp`)<br>5. Chuẩn hóa `jpeg → jpg`, `svg+xml → svg`, `png` hợp lệ & ghi file | `null`, `123`, `"/trangchu/images/event-1.svg"`, `"not-base64"`, `"data:image/bmp;base64,Qk0="`, Base64 PNG/JPEG/SVG hợp lệ | Trả `null` hoặc passthrough đúng nhánh; ném Error đúng thông báo ở nhánh lỗi; ghi file thành công vào `public/trangchu/images/` |
| **WB-U04** | `slugify(str)` | `server.js` | 1. Chuyển chuỗi tiếng Việt thành slug ASCII<br>2. Nhánh fallback khi chuỗi rỗng sau lọc ký tự đặc biệt | `"Đêm Nhạc Mùa Xuân 2027!"`, `"!!!@@@###"` | `"dem-nhac-mua-xuan-2027"` và khớp `/^su-kien-\d+$/` |
| **WB-U05** | `runTransaction(fn)` | `server.js` | 1. Nhánh `COMMIT` khi `fn()` thành công<br>2. Nhánh `ROLLBACK` khi `fn()` ném ngoại lệ | `INSERT` vào `LoaiChuongTrinh` rồi ném `Error('FORCE_ROLLBACK')`; `INSERT` hợp lệ | Số lượng bản ghi không đổi sau `ROLLBACK`; tăng 1 sau `COMMIT` |

---

### Phần B: Kiểm thử mức luồng API & CSDL (Branch / Path / State-Transition Coverage)

| Mã TC | Endpoint & Chức năng | Các nhánh logic & kiểm tra trạng thái CSDL | Kết quả mong đợi |
|---|---|---|---|
| **WB-API-01** | `POST /api/register` (CN-01) | 1. Thiếu trường bắt buộc<br>2. `isValidEmail` false (`bad..@b.com`)<br>3. `matKhau.length < 6`<br>4. `matKhau !== xacNhanMatKhau`<br>5. Email trùng với bảng `NguoiQuanLy` (`admin@festicket.vn`)<br>6. Đăng ký hợp lệ & kiểm tra trực tiếp `MatKhau`, `TrangThaiXacThuc` trong `NguoiMuaVe` | Trả `400` cho các nhánh lỗi; `201` khi hợp lệ; `MatKhau` băm `$2...` khớp `bcrypt.compare`, `TrangThaiXacThuc = 1` |
| **WB-API-02** | `POST /api/login` (CN-02) | 1. Thiếu email/mật khẩu (`400`)<br>2. Tài khoản `NguoiQuanLy` sai mật khẩu (`401`)<br>3. Tài khoản `NguoiQuanLy` có `VaiTro !== 'Moderator'` (`staff@festicket.vn` → `403`)<br>4. `Moderator` hợp lệ (`200`, `redirect: /admin/admin-trangchu.html`)<br>5. `NguoiMuaVe` không tồn tại hoặc sai mật khẩu (`401`)<br>6. `User` hợp lệ (`200`) | Phân quyền và chuyển hướng chính xác theo từng nhánh |
| **WB-API-03** | `POST /api/auth/forgot-password` & `POST /api/auth/reset-password` (CN-04) | 1. Email sai định dạng (`400`)<br>2. Email không tồn tại → trả `200` trung tính bảo mật<br>3. Email hợp lệ → lưu `ResetToken` 6 số & `ResetExpires > now`<br>4. OTP sai định dạng / mật khẩu mới `< 6` ký tự (`400`)<br>5. Mô phỏng `ResetExpires < now` trong DB → quá hạn (`400`)<br>6. Đặt lại hợp lệ → xóa `ResetToken = NULL`, `ResetExpires = NULL`<br>7. Dùng lại OTP cũ → từ chối (`400`) | OTP có hiệu lực 5 phút và chỉ dùng 1 lần |
| **WB-API-04** | `GET/PUT /api/users/:id` (CN-05) | 1. ID không tồn tại (`404`)<br>2. `hoTen` rỗng/khoảng trắng (`400`)<br>3. Chuẩn hóa SĐT đầu `0` → `+84`<br>4. Gửi kèm `email` khác trong payload nhưng cột `Email` không đổi | Trả `404`/`400` đúng nhánh; giữ nguyên Email đăng ký |
| **WB-API-05** | `GET /api/events`, `/:id`, `/:id/tickets` (CN-06, CN-07, CN-08) | 1. Lọc `TrangThai = 'DangBan'`, tìm không dấu `NORM_VI` (`dem nhac`)<br>2. `location = 'Hồ Chí Minh'` mở rộng `TP.HCM`/`HCM`<br>3. `location = 'Toàn quốc'` bỏ qua điều kiện địa điểm + lọc `dateFrom`/`dateTo`<br>4. ID không tồn tại trả `null`; lấy danh sách hạng vé kèm `ConLai` | Lọc chính xác và trả về đầy đủ hạng vé |
| **WB-API-06** | `POST /api/order/initialize`, `/api/payment/record`, `PUT /api/orders/:id/status`, `PUT /api/admin/payments/:id/status`, `GET /api/orders/:code/tickets` (CN-10, 11, 12, 19, 20) | 1. Thiếu payload (`400`), user không tồn tại (`404`), hạng vé không tồn tại (`400`)<br>2. Vượt `MaxPerUser` (`400`), vượt `SoLuongCho` (`400`)<br>3. Tạo đơn hợp lệ sinh mã `ORD...` và `VeDienTu`<br>4. Chặn xem QR (`403`) khi đơn chưa thanh toán<br>5. Gọi `payment/record` lần 2 cập nhật đúng bản ghi `ThanhToan` hiện có<br>6. Admin duyệt với trạng thái sai (`400`) vs `ThanhCong` (`200`) → đồng bộ `DonHang.TrangThai = 'DaThanhToan'`<br>7. Cố hủy đơn đã thanh toán (`400`)<br>8. Lấy danh sách vé QR (`200`, `data:image/png;base64,...`) | Toàn bộ chuyển trạng thái và giao dịch nhất quán |
| **WB-API-07** | Organizer & Admin CRUD (CN-13 → CN-18) | 1. `GET /api/organizer/my-events` thiếu `userId` (`400`)<br>2. `POST /api/admin/events` upload ảnh Base64 (`201`)<br>3. `PUT /api/admin/events/:id` duyệt `ChoDuyet → DangBan` (`200`)<br>4. Xóa sự kiện chưa bán vé (`200`) vs từ chối xóa sự kiện đã bán vé (`500`/`400`)<br>5. Gọi 4 endpoint `/api/admin/stats/*` (`200`)<br>6. `DELETE /api/admin/users/:id` xóa dây chuyền theo Transaction (`VeDienTu → ChiTietDonHang → ThanhToan → DonHang → NguoiMuaVe`) | Toàn bộ bảng liên quan sạch dữ liệu theo Transaction |

---

## 2. Hướng dẫn chạy kiểm thử hộp trắng

Mã nguồn kiểm thử được đặt tại `tests/whitebox.test.js` và tự động sử dụng một file SQLite tạm (`FESTICKET_DB_PATH` trong `os.tmpdir()`) nên không làm thay đổi dữ liệu trong `data/festicket.db`.

### Cài đặt & Thực thi
Tại thư mục gốc dự án (`festicket`):

```powershell
# 1. Chạy toàn bộ 12 testcase kiểm thử hộp trắng
npm test

# 2. Chạy kiểm thử kèm báo cáo độ phủ mã nguồn (Line / Branch / Function Coverage)
npm run test:coverage
```

---

## 3. Kết quả kiểm thử & Độ phủ thực tế (`npm run test:coverage`)

- **Tổng số test:** `12` | **Pass:** `12` | **Fail:** `0`
- **Độ phủ mã nguồn đo được:**
  - `db.js`: Line `94.43%` | Branch `73.68%` | Funcs `100.00%`
  - `mailer.js`: Line `82.50%` | Branch `28.57%` | Funcs `75.00%`
  - `server.js`: Line `73.37%` | Branch `63.60%` | Funcs `67.31%`
  - **Tổng toàn dự án (`all files`):** Line `79.26%` | Branch `62.50%` | Funcs `70.97%`
