# TÀI LIỆU KIỂM THỬ HỘP TRẮNG (WHITE-BOX TESTING) - HỆ THỐNG FESTICKET

Tài liệu này cung cấp danh sách **toàn bộ testcase kiểm thử hộp trắng** cho cả **20 chức năng (CN-01 → CN-20)** cùng các hàm xử lý lõi (Unit & Client Logic), kèm mã nguồn kiểm thử tự động tại `tests/whitebox.test.js` và kết quả độ phủ thực tế.

---

## 1. Danh sách toàn bộ Testcase Kiểm thử Hộp trắng

### A. Kiểm thử hộp trắng mức Đơn vị (Unit White-box — `WB-U01` → `WB-U05`)

| Mã TC | Hàm / Module | Đường dẫn | Nhánh / Điều kiện kiểm thử bên trong mã nguồn | Kết quả mong đợi |
|---|---|---|---|---|
| **WB-U01** | `normalizeVietnamese(str)` | `db.js` | `str === null`, `str === undefined`, chuỗi tiếng Việt có dấu + `đ`/`Đ` + khoảng trắng biên | `""` với null/undefined; chuỗi không dấu viết thường |
| **WB-U02** | `isValidEmail(email)` | `server.js` | `!email`, non-string, `.` đầu/cuối, `..`, `parts.length !== 2`, `!local \|\| !domain`, `local`/`domain` có `.` biên, regex TLD `< 2`, email hợp lệ | `false` ở mọi nhánh lỗi; `true` khi hợp lệ |
| **WB-U03** | `saveBase64Image(base64Str, prefix)` | `server.js` | `null`/number, passthrough `/trangchu/images/...`, sai regex Base64, extension cấm (`bmp`), chuẩn hóa `jpeg→jpg`, `svg+xml→svg`, ghi file `png` | `null`/passthrough hoặc throw đúng lỗi; ghi file thành công |
| **WB-U04** | `slugify(str)` | `server.js` | Chuỗi tiếng Việt có ký tự đặc biệt; chuỗi rỗng sau lọc → nhánh fallback `su-kien-<timestamp>` | Slug ASCII chuẩn hoặc fallback |
| **WB-U05** | `runTransaction(fn)` | `server.js` | Nhánh `COMMIT` khi `fn()` thành công; nhánh `ROLLBACK` khi `fn()` throw | SQLite giữ nguyên trạng thái trước khi lỗi khi `ROLLBACK` |

---

### B. Kiểm thử hộp trắng Logic Client (`WB-CL-01` → `WB-CL-02`)

| Mã TC | Chức năng & Tệp | Nhánh / Điều kiện kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| **WB-CL-01** | **CN-03**: `handleLogout()` (`public/shared/header.js`) | 1. Người dùng bấm Cancel (`confirm() === false`)<br>2. Người dùng bấm OK (`confirm() === true`) | Cancel: giữ `currentUser` & URL; OK: xóa `currentUser` trong `sessionStorage` và chuyển về `/trangchu/trangchu1.html` |
| **WB-CL-02** | **CN-09**: `changeQty()`, `updateSummary()`, `continue` (`public/chonve/chonve.js`) | 1. Giảm khi số lượng = `0`<br>2. Tăng hợp lệ → cập nhật `summary-qty`, `summary-total`, `continue-btn.disabled`<br>3. Tăng vượt `ConLai`/`MaxPerUser`<br>4. Tiếp tục khi chưa đăng nhập vs đã đăng nhập | Chặn giảm âm, báo lỗi vượt giới hạn, mở modal đăng nhập khi chưa login, lưu `festicket_cart` khi hợp lệ |

---

### C. Kiểm thử hộp trắng đầy đủ 20 chức năng (`CN-01` → `CN-20`)

| Mã CN | Nhóm Testcase | Các nhánh rẽ & điều kiện SQL/HTTP được kiểm thử | Mã HTTP / Trạng thái DB mong đợi |
|---|---|---|---|
| **CN-01** | `WB-API-01` (`POST /api/register`) | Thiếu trường; `isValidEmail` false; `matKhau < 6`; không khớp xác nhận; trùng email trong `NguoiQuanLy` hoặc `NguoiMuaVe`; đăng ký thành công | `400` cho nhánh lỗi; `201`, `TrangThaiXacThuc = 1`, `MatKhau` băm bcrypt khớp |
| **CN-02** | `WB-API-02` (`POST /api/login`) | Thiếu input (`400`); `NguoiQuanLy` sai mật khẩu (`401`); `VaiTro !== 'Moderator'` (`403`); `Moderator` (`200`); `NguoiMuaVe` không tồn tại/sai mật khẩu (`401`); `User` (`200`) | Đúng mã HTTP và `redirect` (`/admin/admin-trangchu.html` vs `/trangchu/trangchu1.html`) |
| **CN-03** | `WB-CL-01` (`handleLogout`) | Cancel vs OK trên hộp thoại xác nhận | Xóa `currentUser` và điều hướng trang chủ khi OK |
| **CN-04** | `WB-API-03` (`/api/auth/forgot-password`, `/reset-password`) | Email sai (`400`); Email không tồn tại (trả `200` trung tính); tạo OTP 6 số + `ResetExpires`; OTP sai định dạng (`400`); `newPassword < 6` (`400`); `ResetExpires <= now` (`400`); Reset thành công → xóa `ResetToken`/`ResetExpires` về `NULL`; dùng lại OTP cũ (`400`) | OTP hợp lệ 5 phút và dùng 1 lần |
| **CN-05** | `WB-API-04` (`GET/PUT /api/users/:id`) | User 404; `hoTen` rỗng (`400`); tự ghép `+84` khi SĐT đầu `0`; cố gửi `email` mới nhưng cột `Email` bất biến | Email không bị ghi đè; SĐT chuẩn hóa `+84` |
| **CN-06** | `WB-API-05` (`GET /api/events`) | Lọc mặc định `TrangThai = 'DangBan'` & `NgayGioBatDau >= now`, sắp xếp tăng dần | Chỉ trả sự kiện đang bán sắp diễn ra |
| **CN-07** | `WB-API-05` (`GET /api/events?...`) | Tìm không dấu `NORM_VI`; `category` theo ID & tên; `location = 'Hồ Chí Minh'` mở rộng `TP.HCM`/`HCM`; `Toàn quốc`; khoảng `dateFrom`–`dateTo` | Kết quả khớp bộ lọc đa tiêu chí |
| **CN-08** | `WB-API-05` (`GET /api/events/:id`, `/tickets`) | ID không tồn tại trả `null`; lấy hạng vé kèm `ConLai` | Trả `null` hoặc chi tiết + hạng vé |
| **CN-09** | `WB-CL-02` (`chonve.js`) | `+`/`-` số lượng, `MaxPerUser`, `ConLai`, kiểm tra đăng nhập | Lưu `festicket_cart` vào `sessionStorage` |
| **CN-10** | `WB-API-06` (`/order/initialize`, `/payment/methods`, `/payment/record`) | Thiếu payload (`400`); user 404; tier không tồn tại (`400`); vượt `MaxPerUser` (`400`); vượt `SoLuongCho` (`400`); tạo `ORD...` + `VeDienTu`; `payment/record` nhánh `INSERT` mới & `UPDATE` bản ghi `ThanhToan` hiện có | `201`, sinh đúng số lượng `VeDienTu` |
| **CN-11** | `WB-API-06` (`PUT /api/orders/:id/status`, `DELETE /api/orders/:id`) | Status không hợp lệ (`400`); đơn 404; hủy đơn đã `DaThanhToan` (`400`); hủy đơn `ChoThanhToan` (`200` + đồng bộ `ThanhToan = 'ThatBai'`); chặn `payment/record` vào đơn `Huy` (`400`) | Chỉ hủy được đơn `ChoThanhToan` |
| **CN-12** | `WB-API-06` (`GET /users/:userId/orders`, `/orders/:code/tickets`) | Lọc `status` đơn hàng; đơn chưa thanh toán bị chặn QR (`403`); mã đơn 404; đơn `DaThanhToan` trả QR PNG Base64 | QR chỉ mở khóa khi đã thanh toán |
| **CN-13** | `WB-API-07` (`POST /api/admin/events`) | Thiếu tên/thời gian/địa điểm (`400`); tạo sự kiện + ảnh Base64 + `SoDoChoNgoi` + `LoaiChoNgoi` trong Transaction (`201`) | Ảnh lưu vào `public/trangchu/images/` |
| **CN-14** | `WB-API-07` (`GET /api/organizer/my-events`) | Thiếu `userId` (`400`); lọc `status = upcoming / past / ChoDuyet` + `query` không dấu | Chỉ trả sự kiện của `NguoiTaoChuongTrinhID` |
| **CN-15** | `WB-API-07` (`DELETE /api/organizer/events/:id`) | ID 404; xóa sự kiện chưa bán vé (`200`); từ chối xóa sự kiện đã có vé bán (`500`) | Bảo toàn toàn vẹn khóa ngoại |
| **CN-16** | `WB-API-07` (`GET /api/admin/stats/*`) | Kiểm tra 4 API: `daily`, `revenue-daily`, `orders-daily`, `ticket-ratio` | Trả JSON thống kê `200` |
| **CN-17** | `WB-API-07` (`/api/admin/users*`) | `GET` tìm kiếm; `PUT` nhánh 404, email sai (`400`), email trùng (`400`), hợp lệ (`200`); `DELETE` nhánh 404 & Transaction xóa dây chuyền | Sạch `VeDienTu → ChiTietDonHang → ThanhToan → DonHang → NguoiMuaVe` |
| **CN-18** | `WB-API-07` (`/api/admin/events*`) | `GET` danh sách; `POST /basic` thiếu trường (`400`) & hợp lệ (`201`); `PUT` nhánh 404 & duyệt `ChoDuyet → DangBan`; `DELETE` nhánh 404, đã bán vé (`400`), chưa bán vé (`200`) | Kiểm soát duyệt bán & xóa an toàn |
| **CN-19** | `WB-API-06` (`/api/admin/payments*`) | `GET` danh sách; `PUT /status` nhánh status sai (`400`), 404, `ChoXuLy → ChoThanhToan`, `ThanhCong → DaThanhToan` + gửi email xác nhận | Đồng bộ tự động `ThanhToan` & `DonHang` |
| **CN-20** | `WB-API-06` (`/api/orders/admin`, `/admin/tickets*`, `DELETE /orders/:id`) | `GET /orders/admin`; `DELETE /orders/:id` (404 & 200); `GET /tickets-by-order`; `GET /tickets/:orderId` (404 & 200 kèm QR) | Đối soát đơn & mã QR chính xác |

---

## 2. Chạy bộ kiểm thử hộp trắng (`tests/whitebox.test.js`)

```powershell
# Chạy toàn bộ 14 testcase hộp trắng
npm test

# Chạy kèm báo cáo độ phủ mã nguồn
npm run test:coverage
```

### Kết quả đo được thực tế (`npm run test:coverage`)
- **Tổng số test:** `14` | **Pass:** `14` | **Fail:** `0`
- **Độ phủ mã nguồn:**
  - `db.js`: Line **94.43%** | Branch **73.68%** | Funcs **100.00%**
  - `mailer.js`: Line **89.17%** | Branch **31.58%** | Funcs **100.00%**
  - `server.js`: Line **96.60%** | Branch **78.57%** | Funcs **96.36%**
  - **Toàn dự án (`all files`):** Line **95.64%** | Branch **75.83%** | Funcs **96.97%**
