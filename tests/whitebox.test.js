const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

// Isolate test database so white-box tests never mutate production data/festicket.db
const TEMP_DB = path.join(os.tmpdir(), `festicket-whitebox-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
process.env.FESTICKET_DB_PATH = TEMP_DB;

const { db, normalizeVietnamese } = require('../db');
const {
  app,
  isValidEmail,
  saveBase64Image,
  slugify,
  runTransaction
} = require('../server');

let server;
let baseUrl;
const createdImageFiles = [];

async function api(method, urlPath, body) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

test.before(async () => {
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try { db.close(); } catch {}
  for (const rel of createdImageFiles) {
    const p = path.join(__dirname, '..', 'public', rel.replace(/^\//, ''));
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
  if (fs.existsSync(TEMP_DB)) fs.unlinkSync(TEMP_DB);
});

// ============================================================================
// PHẦN A: KIỂM THỬ HỘP TRẮNG CẤP ĐƠN VỊ (UNIT WHITE-BOX - BRANCH COVERAGE)
// ============================================================================

test('WB-U01: normalizeVietnamese() - phủ mọi nhánh null/undefined/dấu tiếng Việt/đ/Đ', () => {
  assert.equal(normalizeVietnamese(null), '');
  assert.equal(normalizeVietnamese(undefined), '');
  assert.equal(normalizeVietnamese('  Đêm Nhạc Ánh Sáng  '), 'dem nhac anh sang');
  assert.equal(normalizeVietnamese('ĐÀ NẴNG - HỒ CHÍ MINH'), 'da nang - ho chi minh');
});

test('WB-U02: isValidEmail() - phủ 100% các nhánh điều kiện biên (CN-01)', () => {
  // Nhánh !email || typeof email !== 'string'
  assert.equal(isValidEmail(''), false);
  assert.equal(isValidEmail(null), false);
  assert.equal(isValidEmail(12345), false);

  // Nhánh startsWith('.') / endsWith('.') / includes('..')
  assert.equal(isValidEmail('.user@domain.com'), false);
  assert.equal(isValidEmail('user@domain.com.'), false);
  assert.equal(isValidEmail('user..name@domain.com'), false);

  // Nhánh parts.length !== 2 và !local || !domain
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidEmail('a@b@c.com'), false);
  assert.equal(isValidEmail('@domain.com'), false);
  assert.equal(isValidEmail('user@'), false);

  // Nhánh local/domain có dấu chấm ở biên
  assert.equal(isValidEmail('user.@domain.com'), false);
  assert.equal(isValidEmail('user@.domain.com'), false);

  // Nhánh regex TLD >= 2 ký tự
  assert.equal(isValidEmail('user@domain.c'), false);
  assert.equal(isValidEmail('  User.Test@Festicket.VN  '), true);
});

test('WB-U03: saveBase64Image() - phủ mọi nhánh định dạng & ghi file Base64 (CN-13)', () => {
  assert.equal(saveBase64Image(null), null);
  assert.equal(saveBase64Image(123), null);
  assert.equal(saveBase64Image('/trangchu/images/event-1.svg'), '/trangchu/images/event-1.svg');

  // Nhánh không khớp regex Base64
  assert.throws(() => saveBase64Image('not-base64'), /Định dạng ảnh Base64 không hợp lệ/);

  // Nhánh extension không được phép
  assert.throws(
    () => saveBase64Image('data:image/bmp;base64,Qk0='),
    /Định dạng ảnh không được hỗ trợ/
  );

  // Nhánh jpeg -> jpg, svg+xml -> svg, png hợp lệ
  const pngPath = saveBase64Image(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'wb'
  );
  assert.match(pngPath, /^\/trangchu\/images\/wb-\d+-\d+\.png$/);
  createdImageFiles.push(pngPath);

  const jpgPath = saveBase64Image('data:image/jpeg;base64,/9j/4AAQSkZJRg==', 'wb');
  assert.match(jpgPath, /\.jpg$/);
  createdImageFiles.push(jpgPath);

  const svgPath = saveBase64Image('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'wb');
  assert.match(svgPath, /\.svg$/);
  createdImageFiles.push(svgPath);
});

test('WB-U04: slugify() - phủ nhánh ký tự tiếng Việt & fallback khi rỗng', () => {
  assert.equal(slugify('Đêm Nhạc Mùa Xuân 2027!'), 'dem-nhac-mua-xuan-2027');
  assert.match(slugify('!!!@@@###'), /^su-kien-\d+$/);
});

test('WB-U05: runTransaction() - phủ nhánh COMMIT và ROLLBACK thực tế trong SQLite', () => {
  const beforeCount = db.prepare('SELECT COUNT(*) AS cnt FROM LoaiChuongTrinh').get().cnt;

  assert.throws(() => {
    runTransaction(() => {
      db.prepare('INSERT INTO LoaiChuongTrinh (TenLoai) VALUES (?)').run('Temp Rollback Category');
      throw new Error('FORCE_ROLLBACK');
    });
  }, /FORCE_ROLLBACK/);

  const afterRollback = db.prepare('SELECT COUNT(*) AS cnt FROM LoaiChuongTrinh').get().cnt;
  assert.equal(afterRollback, beforeCount, 'ROLLBACK phải hoàn tác bản ghi đã INSERT');

  const insertedId = runTransaction(() => {
    return Number(db.prepare('INSERT INTO LoaiChuongTrinh (TenLoai) VALUES (?)').run('Temp Commit Category').lastInsertRowid);
  });
  const afterCommit = db.prepare('SELECT COUNT(*) AS cnt FROM LoaiChuongTrinh').get().cnt;
  assert.equal(afterCommit, beforeCount + 1);
  db.prepare('DELETE FROM LoaiChuongTrinh WHERE MaLoai = ?').run(insertedId);
});

// ============================================================================
// PHẦN B: KIỂM THỬ HỘP TRẮNG LUỒNG API & CSDL (BRANCH & PATH COVERAGE)
// ============================================================================

test('WB-API-01 (CN-01): POST /api/register - kiểm tra từng nhánh rẽ lỗi & bcrypt 10 rounds', async () => {
  let r = await api('POST', '/api/register', { hoTen: '', email: 'a@b.com', matKhau: '123456' });
  assert.equal(r.status, 400);

  r = await api('POST', '/api/register', { hoTen: 'A', email: 'bad..@b.com', matKhau: '123456', xacNhanMatKhau: '123456' });
  assert.equal(r.status, 400);

  r = await api('POST', '/api/register', { hoTen: 'A', email: 'a@b.com', matKhau: '12345', xacNhanMatKhau: '12345' });
  assert.equal(r.status, 400);

  r = await api('POST', '/api/register', { hoTen: 'A', email: 'a@b.com', matKhau: '123456', xacNhanMatKhau: '654321' });
  assert.equal(r.status, 400);

  // Trùng email với NguoiQuanLy (admin@festicket.vn)
  r = await api('POST', '/api/register', { hoTen: 'Admin Fake', email: 'admin@festicket.vn', matKhau: '123456', xacNhanMatKhau: '123456' });
  assert.equal(r.status, 400);

  // Đăng ký hợp lệ & kiểm tra hash trực tiếp trong DB
  r = await api('POST', '/api/register', { hoTen: 'Whitebox User', email: 'wb_user@festicket.vn', matKhau: 'secret123', xacNhanMatKhau: 'secret123' });
  assert.equal(r.status, 201);
  const row = db.prepare('SELECT MatKhau, TrangThaiXacThuc FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  assert.equal(row.TrangThaiXacThuc, 1);
  assert.ok(row.MatKhau.startsWith('$2'));
  assert.equal(await bcrypt.compare('secret123', row.MatKhau), true);
});

test('WB-API-02 (CN-02): POST /api/login - phủ đủ 6 nhánh phân quyền & sai thông tin', async () => {
  assert.equal((await api('POST', '/api/login', { email: '', matKhau: '' })).status, 400);
  assert.equal((await api('POST', '/api/login', { email: 'admin@festicket.vn', matKhau: 'wrong' })).status, 401);
  assert.equal((await api('POST', '/api/login', { email: 'staff@festicket.vn', matKhau: 'staff123' })).status, 403);

  const modRes = await api('POST', '/api/login', { email: 'admin@festicket.vn', matKhau: 'admin123' });
  assert.equal(modRes.status, 200);
  assert.equal(modRes.json.user.role, 'Moderator');
  assert.equal(modRes.json.redirect, '/admin/admin-trangchu.html');

  assert.equal((await api('POST', '/api/login', { email: 'unknown@festicket.vn', matKhau: '123456' })).status, 401);
  assert.equal((await api('POST', '/api/login', { email: 'wb_user@festicket.vn', matKhau: 'wrong' })).status, 401);

  const usrRes = await api('POST', '/api/login', { email: 'wb_user@festicket.vn', matKhau: 'secret123' });
  assert.equal(usrRes.status, 200);
  assert.equal(usrRes.json.user.role, 'User');
});

test('WB-API-03 (CN-04): OTP Quên/Đặt lại mật khẩu - phủ nhánh bảo mật trung tính, hết hạn & dùng 1 lần', async () => {
  // Email sai định dạng -> 400
  assert.equal((await api('POST', '/api/auth/forgot-password', { email: 'bad' })).status, 400);

  // Email không tồn tại -> vẫn 200 trung tính
  const ghostRes = await api('POST', '/api/auth/forgot-password', { email: 'nobody@festicket.vn' });
  assert.equal(ghostRes.status, 200);

  // Email hợp lệ -> lưu ResetToken 6 số & ResetExpires > now
  const okRes = await api('POST', '/api/auth/forgot-password', { email: 'wb_user@festicket.vn' });
  assert.equal(okRes.status, 200);
  const tokenRow = db.prepare('SELECT ResetToken, ResetExpires FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  assert.match(tokenRow.ResetToken, /^\d{6}$/);
  assert.ok(tokenRow.ResetExpires > Date.now());

  // Nhánh OTP sai định dạng & mật khẩu < 6 ký tự
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: '12ab', newPassword: 'abcdef' })).status, 400);
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: '123' })).status, 400);

  // Mô phỏng OTP hết hạn trực tiếp trong DB
  db.prepare('UPDATE NguoiMuaVe SET ResetExpires = ? WHERE Email = ?').run(Date.now() - 1000, 'wb_user@festicket.vn');
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: 'newpassword' })).status, 400);

  // Gia hạn lại & đặt lại thành công -> ResetToken/ResetExpires phải về NULL
  db.prepare('UPDATE NguoiMuaVe SET ResetExpires = ? WHERE Email = ?').run(Date.now() + 300000, 'wb_user@festicket.vn');
  const resetOk = await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: 'newpassword' });
  assert.equal(resetOk.status, 200);

  const cleared = db.prepare('SELECT ResetToken, ResetExpires FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  assert.equal(cleared.ResetToken, null);
  assert.equal(cleared.ResetExpires, null);

  // Dùng lại OTP cũ -> 400
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: 'anotherpass' })).status, 400);
});

test('WB-API-04 (CN-05): Hồ sơ cá nhân - nhánh 404, +84 và bất biến Email', async () => {
  const user = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');

  assert.equal((await api('GET', '/api/users/999999')).status, 404);
  assert.equal((await api('PUT', '/api/users/999999', { hoTen: 'X' })).status, 404);
  assert.equal((await api('PUT', `/api/users/${user.MaNguoiMua}`, { hoTen: '   ' })).status, 400);

  const upd = await api('PUT', `/api/users/${user.MaNguoiMua}`, {
    hoTen: 'WB Updated',
    email: 'hacked@evil.com',
    soDienThoai: '0912345678',
    ngaySinh: '2000-01-01',
    gioiTinh: 'Nam'
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.json.user.soDienThoai, '+84912345678');
  assert.equal(upd.json.user.email, 'wb_user@festicket.vn', 'Email không được phép thay đổi');
});

test('WB-API-05 (CN-06, CN-07, CN-08): Lọc sự kiện tiếng Việt không dấu, alias HCM và chi tiết', async () => {
  const resKw = await api('GET', '/api/events?keyword=dem%20nhac&category=Nh%E1%BA%A1c%20s%E1%BB%91ng');
  assert.equal(resKw.status, 200);
  assert.ok(resKw.json.every((e) => e.TrangThai === 'DangBan'));

  const resHcm = await api('GET', '/api/events?location=' + encodeURIComponent('Hồ Chí Minh'));
  assert.equal(resHcm.status, 200);
  assert.ok(resHcm.json.some((e) => /TP\.HCM|HCM|Hồ Chí Minh/i.test(e.DiaDiem)));

  const resAll = await api('GET', '/api/events?location=' + encodeURIComponent('Toàn quốc') + '&dateFrom=2026-01-01&dateTo=2028-01-01');
  assert.equal(resAll.status, 200);
  assert.ok(resAll.json.length >= 6);

  assert.equal((await api('GET', '/api/events/999999')).json, null);
  const tickets = await api('GET', '/api/events/1/tickets');
  assert.equal(tickets.status, 200);
  assert.ok(tickets.json.length >= 2);
});

test('WB-API-06 (CN-10, CN-11, CN-12, CN-19, CN-20): Khởi tạo đơn, rollback vượt giới hạn, hủy, duyệt thanh toán & QR', async () => {
  const user = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  const tier = db.prepare('SELECT MaLoaiCho, SoLuongCho, MaxPerUser FROM LoaiChoNgoi LIMIT 1').get();

  // Nhánh lỗi đầu vào
  assert.equal((await api('POST', '/api/order/initialize', {})).status, 400);
  assert.equal((await api('POST', '/api/order/initialize', { user_id: 999999, selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: 1 }] })).status, 404);
  assert.equal((await api('POST', '/api/order/initialize', { user_id: user.MaNguoiMua, selectedTickets: [{ maLoaiCho: 999999, soLuong: 1 }] })).status, 400);

  // Vượt MaxPerUser
  assert.equal((await api('POST', '/api/order/initialize', { user_id: user.MaNguoiMua, selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: tier.MaxPerUser + 1 }] })).status, 400);

  // Vượt SoLuongCho
  assert.equal((await api('POST', '/api/order/initialize', { user_id: user.MaNguoiMua, selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: tier.SoLuongCho + 10 }] })).status, 400);

  // Khởi tạo đơn hợp lệ -> kiểm tra sinh VeDienTu và chặn QR khi chưa thanh toán
  const initOk = await api('POST', '/api/order/initialize', {
    user_id: user.MaNguoiMua,
    selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: 2 }]
  });
  assert.equal(initOk.status, 201);
  assert.equal(initOk.json.ticketCount, 2);
  const { orderId, maDonHangCode } = initOk.json;

  assert.equal((await api('GET', `/api/orders/${maDonHangCode}/tickets`)).status, 403);

  // Ghi nhận thanh toán & cập nhật lại nếu gọi lần 2
  const pay1 = await api('POST', '/api/payment/record', { orderId, paymentMethodId: 1 });
  assert.equal(pay1.status, 201);
  const pay2 = await api('POST', '/api/payment/record', { orderId, paymentMethodId: 2 });
  assert.equal(pay2.status, 201);
  assert.equal(pay2.json.paymentId, pay1.json.paymentId, 'Gọi record lần 2 phải cập nhật bản ghi ThanhToan hiện có');

  // Duyệt thanh toán -> đồng bộ DaThanhToan & mở khóa QR
  assert.equal((await api('PUT', `/api/admin/payments/${pay2.json.paymentId}/status`, { status: 'Invalid' })).status, 400);
  const approvePay = await api('PUT', `/api/admin/payments/${pay2.json.paymentId}/status`, { status: 'ThanhCong' });
  assert.equal(approvePay.status, 200);

  const ordRow = db.prepare('SELECT TrangThai FROM DonHang WHERE MaDonHang = ?').get(orderId);
  assert.equal(ordRow.TrangThai, 'DaThanhToan');

  // Không cho phép hủy đơn đã thanh toán
  assert.equal((await api('PUT', `/api/orders/${orderId}/status`, { status: 'Huy' })).status, 400);

  // Lấy QR thành công
  const qrRes = await api('GET', `/api/orders/${maDonHangCode}/tickets`);
  assert.equal(qrRes.status, 200);
  assert.equal(qrRes.json.tickets.length, 2);
  assert.ok(qrRes.json.tickets[0].qrDataUrl.startsWith('data:image/png;base64,'));
});

test('WB-API-07 (CN-13, CN-14, CN-15, CN-16, CN-17, CN-18): Organizer, Admin & Cascade Delete Transaction', async () => {
  const user = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');

  assert.equal((await api('GET', '/api/organizer/my-events')).status, 400);

  const createEv = await api('POST', '/api/admin/events', {
    tenChuongTrinh: 'Sự Kiện Whitebox',
    ngayGioBatDau: '2027-05-01 19:00:00',
    diaDiem: 'TP.HCM',
    maLoai: 1,
    nguoiTaoChuongTrinhID: user.MaNguoiMua,
    posterBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    tickets: [{ tenLoaiCho: 'VIP', giaVe: 1200000, soLuongCho: 30 }]
  });
  assert.equal(createEv.status, 201);
  createdImageFiles.push(createEv.json.poster);

  const myEv = await api('GET', `/api/organizer/my-events?userId=${user.MaNguoiMua}&status=ChoDuyet&query=whitebox`);
  assert.equal(myEv.status, 200);
  assert.equal(myEv.json.length, 1);

  // Duyệt lên DangBan qua Admin PUT
  const updEv = await api('PUT', `/api/admin/events/${createEv.json.MaChuongTrinh}`, { TrangThai: 'DangBan' });
  assert.equal(updEv.status, 200);

  // Xóa sự kiện chưa có vé bán -> thành công
  assert.equal((await api('DELETE', `/api/organizer/events/${createEv.json.MaChuongTrinh}`)).status, 200);

  // Không cho xóa sự kiện #1 vì đã có vé bán
  assert.equal((await api('DELETE', '/api/organizer/events/1')).status, 500);
  assert.equal((await api('DELETE', '/api/admin/events/1')).status, 400);

  // Admin stats
  for (const ep of [
    '/api/admin/stats/daily',
    '/api/admin/stats/revenue-daily',
    '/api/admin/stats/orders-daily',
    '/api/admin/stats/ticket-ratio'
  ]) {
    assert.equal((await api('GET', ep)).status, 200);
  }

  // Transaction xóa dây chuyền người mua (VeDienTu -> ChiTietDonHang -> ThanhToan -> DonHang -> NguoiMuaVe)
  const delUser = await api('DELETE', `/api/admin/users/${user.MaNguoiMua}`);
  assert.equal(delUser.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM DonHang WHERE MaNguoiMua = ?').get(user.MaNguoiMua).cnt, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM NguoiMuaVe WHERE MaNguoiMua = ?').get(user.MaNguoiMua).cnt, 0);
});
