const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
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

test('WB-U01: normalizeVietnamese() - phủ nhánh null/undefined/dấu tiếng Việt/đ/Đ', () => {
  assert.equal(normalizeVietnamese(null), '');
  assert.equal(normalizeVietnamese(undefined), '');
  assert.equal(normalizeVietnamese('  Đêm Nhạc Ánh Sáng  '), 'dem nhac anh sang');
  assert.equal(normalizeVietnamese('ĐÀ NẴNG - HỒ CHÍ MINH'), 'da nang - ho chi minh');
});

test('WB-U02: isValidEmail() - phủ 100% các nhánh điều kiện biên (CN-01)', () => {
  assert.equal(isValidEmail(''), false);
  assert.equal(isValidEmail(null), false);
  assert.equal(isValidEmail(12345), false);
  assert.equal(isValidEmail('.user@domain.com'), false);
  assert.equal(isValidEmail('user@domain.com.'), false);
  assert.equal(isValidEmail('user..name@domain.com'), false);
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidEmail('a@b@c.com'), false);
  assert.equal(isValidEmail('@domain.com'), false);
  assert.equal(isValidEmail('user@'), false);
  assert.equal(isValidEmail('user.@domain.com'), false);
  assert.equal(isValidEmail('user@.domain.com'), false);
  assert.equal(isValidEmail('user@domain.c'), false);
  assert.equal(isValidEmail('  User.Test@Festicket.VN  '), true);
});

test('WB-U03: saveBase64Image() - phủ mọi nhánh định dạng & ghi file Base64 (CN-13)', () => {
  assert.equal(saveBase64Image(null), null);
  assert.equal(saveBase64Image(123), null);
  assert.equal(saveBase64Image('/trangchu/images/event-1.svg'), '/trangchu/images/event-1.svg');
  assert.throws(() => saveBase64Image('not-base64'), /Định dạng ảnh Base64 không hợp lệ/);
  assert.throws(() => saveBase64Image('data:image/bmp;base64,Qk0='), /Định dạng ảnh không được hỗ trợ/);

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

  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM LoaiChuongTrinh').get().cnt, beforeCount);

  const insertedId = runTransaction(() => {
    return Number(db.prepare('INSERT INTO LoaiChuongTrinh (TenLoai) VALUES (?)').run('Temp Commit Category').lastInsertRowid);
  });
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM LoaiChuongTrinh').get().cnt, beforeCount + 1);
  db.prepare('DELETE FROM LoaiChuongTrinh WHERE MaLoai = ?').run(insertedId);
});

// ============================================================================
// PHẦN B: KIỂM THỬ HỘP TRẮNG LOGIC CLIENT (CN-03, CN-09)
// ============================================================================

test('WB-CL-01 (CN-03): header.js handleLogout() - phủ nhánh Cancel và OK xóa sessionStorage', () => {
  const headerCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'header.js'), 'utf8');
  const store = new Map([['currentUser', JSON.stringify({ id: 1, hoTen: 'Tester' })]]);
  let confirmResult = false;
  const authArea = { innerHTML: '', querySelectorAll: () => [] };

  const sandbox = {
    sessionStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    confirm: () => confirmResult,
    document: {
      addEventListener: () => {},
      getElementById: (id) => (id === 'ft-auth-area' ? authArea : { addEventListener: () => {} })
    },
    window: { location: { href: '/vecuatoi/vecuatoi.html', search: '' } }
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(headerCode, sandbox);

  // Nhánh 1: Cancel -> giữ nguyên currentUser & URL
  confirmResult = false;
  sandbox.window.Festicket.handleLogout();
  assert.ok(store.has('currentUser'));
  assert.equal(sandbox.window.location.href, '/vecuatoi/vecuatoi.html');

  // Nhánh 2: OK -> xóa currentUser & chuyển về /trangchu/trangchu1.html
  confirmResult = true;
  sandbox.window.Festicket.handleLogout();
  assert.equal(store.has('currentUser'), false);
  assert.equal(sandbox.window.location.href, '/trangchu/trangchu1.html');
});

test('WB-CL-02 (CN-09): chonve.js - kiểm tra ràng buộc tăng/giảm số lượng, MaxPerUser, ConLai & đăng nhập', async () => {
  const chonveCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'chonve', 'chonve.js'), 'utf8');
  const alerts = [];
  let openedLogin = false;
  const store = new Map();
  const elements = {
    'back-link': { href: '' },
    'ev-subtitle': { textContent: '' },
    'summary-event-title': { textContent: '' },
    'summary-event-meta': { innerHTML: '' },
    'ticket-tier-list': { innerHTML: '', appendChild: () => {}, addEventListener: () => {} },
    'summary-items': { innerHTML: '' },
    'summary-qty': { textContent: '' },
    'summary-total': { textContent: '' },
    'continue-btn': { disabled: true, addEventListener: (ev, fn) => { elements['continue-btn'].onclick = fn; } },
    'qty-1': { textContent: '0' }
  };

  let domReadyFn;
  const sandbox = {
    URLSearchParams: class { get() { return '1'; } },
    alert: (m) => alerts.push(m),
    sessionStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v))
    },
    fetch: async (url) => ({
      json: async () => url.endsWith('/tickets')
        ? [{ MaLoaiCho: 1, TenLoaiCho: 'VIP', GiaVe: 500000, SoLuongCho: 10, ConLai: 2, MaxPerUser: 3, MauSac: '#fff' }]
        : { MaChuongTrinh: 1, TenChuongTrinh: 'Live Show', NgayGioBatDau: '2027-01-01 20:00:00', DiaDiem: 'HCM' }
    }),
    document: {
      createElement: () => ({ className: '', innerHTML: '' }),
      addEventListener: (ev, fn) => { if (ev === 'DOMContentLoaded') domReadyFn = fn; },
      getElementById: (id) => elements[id] || { textContent: '', innerHTML: '' }
    },
    window: {
      location: { search: '?id=1', href: '' },
      Festicket: {
        escapeHtml: (s) => String(s || ''),
        formatCurrency: (v) => `${v} đ`,
        formatDateTime: (s) => s,
        getCurrentUser: () => (store.get('currentUser') ? JSON.parse(store.get('currentUser')) : null),
        openAuthModal: () => { openedLogin = true; }
      }
    }
  };

  // Expose changeQty for white-box unit probing by capturing event listener on ticket-tier-list
  let tierClickFn;
  elements['ticket-tier-list'].addEventListener = (ev, fn) => { if (ev === 'click') tierClickFn = fn; };
  vm.runInNewContext(chonveCode, sandbox);
  await domReadyFn();

  const clickQty = (action) => tierClickFn({ target: { closest: () => ({ dataset: { id: '1', action } }) } });

  // Nhánh giảm khi đang 0 -> bỏ qua
  clickQty('minus');
  assert.equal(elements['qty-1'].textContent, '0');
  assert.equal(elements['continue-btn'].disabled, true);

  // Tăng hợp lệ lên 2 -> cập nhật summary
  clickQty('plus');
  clickQty('plus');
  assert.equal(elements['qty-1'].textContent, 2);
  assert.equal(elements['summary-qty'].textContent, '2 vé');
  assert.equal(elements['summary-total'].textContent, '1000000 đ');
  assert.equal(elements['continue-btn'].disabled, false);

  // Vượt ConLai (2) -> báo lỗi
  clickQty('plus');
  assert.match(alerts[0], /chỉ còn 2 vé/);

  // Nhấn Tiếp tục khi chưa đăng nhập -> cảnh báo & mở modal đăng nhập
  elements['continue-btn'].onclick();
  assert.equal(openedLogin, true);
  assert.match(alerts[1], /Vui lòng đăng nhập/);

  // Đăng nhập xong -> lưu festicket_cart & chuyển trang thanh toán
  store.set('currentUser', JSON.stringify({ id: 1, hoTen: 'Buyer' }));
  elements['continue-btn'].onclick();
  assert.ok(store.has('festicket_cart'));
  assert.equal(sandbox.window.location.href, '/phuongthucthanhtoan/phuongthucthanhtoan.html');
});

// ============================================================================
// PHẦN C: KIỂM THỬ HỘP TRẮNG API & CSDL ĐẦY ĐỦ CN-01 -> CN-20
// ============================================================================

test('WB-API-01 (CN-01): POST /api/register - mọi nhánh kiểm tra hợp lệ & bcrypt', async () => {
  assert.equal((await api('POST', '/api/register', { hoTen: '', email: 'a@b.com', matKhau: '123456' })).status, 400);
  assert.equal((await api('POST', '/api/register', { hoTen: 'A', email: 'bad..@b.com', matKhau: '123456', xacNhanMatKhau: '123456' })).status, 400);
  assert.equal((await api('POST', '/api/register', { hoTen: 'A', email: 'a@b.com', matKhau: '12345', xacNhanMatKhau: '12345' })).status, 400);
  assert.equal((await api('POST', '/api/register', { hoTen: 'A', email: 'a@b.com', matKhau: '123456', xacNhanMatKhau: '654321' })).status, 400);
  assert.equal((await api('POST', '/api/register', { hoTen: 'Fake', email: 'admin@festicket.vn', matKhau: '123456', xacNhanMatKhau: '123456' })).status, 400);

  const ok = await api('POST', '/api/register', { hoTen: 'Whitebox User', email: 'wb_user@festicket.vn', matKhau: 'secret123', xacNhanMatKhau: 'secret123' });
  assert.equal(ok.status, 201);
  assert.equal((await api('POST', '/api/register', { hoTen: 'Dup', email: 'wb_user@festicket.vn', matKhau: 'secret123', xacNhanMatKhau: 'secret123' })).status, 400);

  const row = db.prepare('SELECT MatKhau, TrangThaiXacThuc FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  assert.equal(row.TrangThaiXacThuc, 1);
  assert.equal(await bcrypt.compare('secret123', row.MatKhau), true);
});

test('WB-API-02 (CN-02): POST /api/login - 6 nhánh phân quyền User / Moderator / 403 / 401', async () => {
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

test('WB-API-03 (CN-04): Quên mật khẩu & Đặt lại bằng OTP 6 số (hạn 5 phút, dùng 1 lần)', async () => {
  assert.equal((await api('POST', '/api/auth/forgot-password', { email: 'bad' })).status, 400);
  assert.equal((await api('POST', '/api/auth/forgot-password', { email: 'nobody@festicket.vn' })).status, 200);

  assert.equal((await api('POST', '/api/auth/forgot-password', { email: 'wb_user@festicket.vn' })).status, 200);
  const outbox = await api('GET', '/api/dev/outbox?email=wb_user@festicket.vn');
  assert.equal(outbox.status, 200);
  assert.equal(outbox.json.localMode, true);

  const tokenRow = db.prepare('SELECT ResetToken, ResetExpires FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  assert.match(tokenRow.ResetToken, /^\d{6}$/);
  assert.ok(tokenRow.ResetExpires > Date.now());

  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: '12ab', newPassword: 'abcdef' })).status, 400);
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: '123' })).status, 400);

  db.prepare('UPDATE NguoiMuaVe SET ResetExpires = ? WHERE Email = ?').run(Date.now() - 1000, 'wb_user@festicket.vn');
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: 'newpassword' })).status, 400);

  db.prepare('UPDATE NguoiMuaVe SET ResetExpires = ? WHERE Email = ?').run(Date.now() + 300000, 'wb_user@festicket.vn');
  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: 'newpassword' })).status, 200);

  const cleared = db.prepare('SELECT ResetToken, ResetExpires FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  assert.equal(cleared.ResetToken, null);
  assert.equal(cleared.ResetExpires, null);

  assert.equal((await api('POST', '/api/auth/reset-password', { email: 'wb_user@festicket.vn', otp: tokenRow.ResetToken, newPassword: 'anotherpass' })).status, 400);
});

test('WB-API-04 (CN-05): Xem & cập nhật hồ sơ cá nhân', async () => {
  const user = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');

  assert.equal((await api('GET', '/api/users/999999')).status, 404);
  const getOk = await api('GET', `/api/users/${user.MaNguoiMua}`);
  assert.equal(getOk.status, 200);
  assert.equal(getOk.json.user.Email, 'wb_user@festicket.vn');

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
  assert.equal(upd.json.user.email, 'wb_user@festicket.vn');
});

test('WB-API-05 (CN-06, CN-07, CN-08): Danh mục, sự kiện trang chủ, tìm kiếm đa tiêu chí & chi tiết vé', async () => {
  const cats = await api('GET', '/api/categories');
  assert.equal(cats.status, 200);
  assert.ok(cats.json.length >= 5);

  // CN-06: Trang chủ mặc định chỉ DangBan & sắp diễn ra
  const home = await api('GET', '/api/events');
  assert.equal(home.status, 200);
  assert.ok(home.json.every((e) => e.TrangThai === 'DangBan'));

  // CN-07: Tìm kiếm không dấu + category numeric/string + location HCM + Toàn quốc + dateFrom/dateTo
  const resKw = await api('GET', '/api/events?keyword=dem%20nhac&category=1');
  assert.equal(resKw.status, 200);
  assert.ok(resKw.json.some((e) => e.TenChuongTrinh.includes('Đêm Nhạc')));

  const resCatText = await api('GET', '/api/events?category=' + encodeURIComponent('Nhạc sống'));
  assert.equal(resCatText.status, 200);

  const resHcm = await api('GET', '/api/events?location=' + encodeURIComponent('Hồ Chí Minh'));
  assert.equal(resHcm.status, 200);
  assert.ok(resHcm.json.some((e) => /TP\.HCM|HCM|Hồ Chí Minh/i.test(e.DiaDiem)));

  const resOtherLoc = await api('GET', '/api/events?location=' + encodeURIComponent('Hà Nội') + '&dateFrom=2026-01-01&dateTo=2028-01-01');
  assert.equal(resOtherLoc.status, 200);
  assert.ok(resOtherLoc.json.some((e) => e.DiaDiem.includes('Hà Nội')));

  // CN-08: Chi tiết & hạng vé
  assert.equal((await api('GET', '/api/events/999999')).json, null);
  const detail = await api('GET', '/api/events/1');
  assert.equal(detail.status, 200);
  assert.ok(detail.json.TenChuongTrinh);

  const tickets = await api('GET', '/api/events/1/tickets');
  assert.equal(tickets.status, 200);
  assert.ok(tickets.json.length >= 2);
});

test('WB-API-06 (CN-10, CN-11, CN-12, CN-19, CN-20): Đặt vé, Thanh toán, Hủy đơn, Duyệt Admin & QR', async () => {
  const user = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');
  const tier = db.prepare('SELECT MaLoaiCho, SoLuongCho, MaxPerUser FROM LoaiChoNgoi LIMIT 1').get();

  // CN-10: Danh sách phương thức thanh toán
  const methods = await api('GET', '/api/payment/methods');
  assert.equal(methods.status, 200);
  assert.ok(methods.json.length >= 1);

  // CN-10: Các nhánh lỗi khởi tạo đơn
  assert.equal((await api('POST', '/api/order/initialize', {})).status, 400);
  assert.equal((await api('POST', '/api/order/initialize', { user_id: 999999, selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: 1 }] })).status, 404);
  assert.equal((await api('POST', '/api/order/initialize', { user_id: user.MaNguoiMua, selectedTickets: [{ maLoaiCho: 999999, soLuong: 1 }] })).status, 400);
  assert.equal((await api('POST', '/api/order/initialize', { user_id: user.MaNguoiMua, selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: tier.MaxPerUser + 1 }] })).status, 400);
  assert.equal((await api('POST', '/api/order/initialize', { user_id: user.MaNguoiMua, selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: tier.SoLuongCho + 10 }] })).status, 400);

  // Khởi tạo đơn hợp lệ
  const initOk = await api('POST', '/api/order/initialize', {
    user_id: user.MaNguoiMua,
    selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: 2 }]
  });
  assert.equal(initOk.status, 201);
  const { orderId, maDonHangCode } = initOk.json;

  // Các nhánh lỗi payment/record
  assert.equal((await api('POST', '/api/payment/record', {})).status, 400);
  assert.equal((await api('POST', '/api/payment/record', { orderId: 999999, paymentMethodId: 1 })).status, 404);
  assert.equal((await api('POST', '/api/payment/record', { orderId, paymentMethodId: 999999 })).status, 400);

  // Ghi nhận thanh toán lần 1 & lần 2 (nhánh cập nhật bản ghi hiện có)
  const pay1 = await api('POST', '/api/payment/record', { orderId, paymentMethodId: 1 });
  assert.equal(pay1.status, 201);
  const pay2 = await api('POST', '/api/payment/record', { orderId, paymentMethodId: 2 });
  assert.equal(pay2.status, 201);
  assert.equal(pay2.json.paymentId, pay1.json.paymentId);

  // CN-12: Đơn chưa thanh toán không được lấy QR
  assert.equal((await api('GET', `/api/orders/${maDonHangCode}/tickets`)).status, 403);
  assert.equal((await api('GET', '/api/orders/ORD00000000/tickets')).status, 404);

  // CN-12: Lịch sử đặt vé của người dùng (all & lọc status)
  const myOrdersAll = await api('GET', `/api/users/${user.MaNguoiMua}/orders`);
  assert.equal(myOrdersAll.status, 200);
  assert.ok(myOrdersAll.json.some((o) => o.MaDonHangCode === maDonHangCode));
  const myOrdersFiltered = await api('GET', `/api/users/${user.MaNguoiMua}/orders?status=ChoThanhToan`);
  assert.equal(myOrdersFiltered.status, 200);
  assert.ok(myOrdersFiltered.json.every((o) => o.TrangThai === 'ChoThanhToan'));

  // CN-19: Admin xem danh sách thanh toán & thử tất cả trạng thái (Invalid / 404 / ChoXuLy / ThatBai / ThanhCong)
  assert.equal((await api('GET', '/api/admin/payments')).status, 200);
  assert.equal((await api('PUT', `/api/admin/payments/${pay2.json.paymentId}/status`, { status: 'Invalid' })).status, 400);
  assert.equal((await api('PUT', '/api/admin/payments/999999/status', { status: 'ThanhCong' })).status, 404);

  assert.equal((await api('PUT', `/api/admin/payments/${pay2.json.paymentId}/status`, { status: 'ChoXuLy' })).status, 200);
  assert.equal(db.prepare('SELECT TrangThai FROM DonHang WHERE MaDonHang = ?').get(orderId).TrangThai, 'ChoThanhToan');

  assert.equal((await api('PUT', `/api/admin/payments/${pay2.json.paymentId}/status`, { status: 'ThanhCong' })).status, 200);
  assert.equal(db.prepare('SELECT TrangThai FROM DonHang WHERE MaDonHang = ?').get(orderId).TrangThai, 'DaThanhToan');

  // CN-12: Lấy QR thành công sau khi DaThanhToan
  const qrRes = await api('GET', `/api/orders/${maDonHangCode}/tickets`);
  assert.equal(qrRes.status, 200);
  assert.equal(qrRes.json.tickets.length, 2);
  assert.ok(qrRes.json.tickets[0].qrDataUrl.startsWith('data:image/png;base64,'));

  // CN-11: Không cho hủy đơn đã thanh toán
  assert.equal((await api('PUT', `/api/orders/${orderId}/status`, { status: 'Invalid' })).status, 400);
  assert.equal((await api('PUT', '/api/orders/999999/status', { status: 'Huy' })).status, 404);
  assert.equal((await api('PUT', `/api/orders/${orderId}/status`, { status: 'Huy' })).status, 400);

  // CN-11 & CN-20: Tạo đơn thứ 2 -> Hủy -> Ghi nhận thanh toán bị chặn (Huy) -> Admin xem & xóa đơn
  const ord2 = await api('POST', '/api/order/initialize', {
    user_id: user.MaNguoiMua,
    selectedTickets: [{ maLoaiCho: tier.MaLoaiCho, soLuong: 1 }]
  });
  const ord2Id = ord2.json.orderId;
  await api('POST', '/api/payment/record', { orderId: ord2Id, paymentMethodId: 1 });
  assert.equal((await api('PUT', `/api/orders/${ord2Id}/status`, { status: 'Huy' })).status, 200);
  assert.equal((await api('POST', '/api/payment/record', { orderId: ord2Id, paymentMethodId: 1 })).status, 400);

  // CN-20: Admin quản lý đơn hàng & tra cứu vé QR
  assert.equal((await api('GET', '/api/orders/admin')).status, 200);
  assert.equal((await api('DELETE', '/api/orders/999999')).status, 404);
  assert.equal((await api('DELETE', `/api/orders/${ord2Id}`)).status, 200);

  const paidOrders = await api('GET', '/api/admin/tickets-by-order');
  assert.equal(paidOrders.status, 200);
  assert.ok(paidOrders.json.some((o) => o.MaDonHangCode === maDonHangCode));
  assert.equal((await api('GET', '/api/admin/tickets/999999')).status, 404);
  const adminQr = await api('GET', `/api/admin/tickets/${orderId}`);
  assert.equal(adminQr.status, 200);
  assert.equal(adminQr.json.tickets.length, 2);
});

test('WB-API-07 (CN-13, CN-14, CN-15, CN-16, CN-17, CN-18): Organizer & Admin CRUD', async () => {
  const user = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE Email = ?').get('wb_user@festicket.vn');

  // CN-13: Thiếu trường -> 400, đầy đủ -> 201
  assert.equal((await api('POST', '/api/admin/events', { tenChuongTrinh: '' })).status, 400);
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

  // CN-14: Organizer my-events (thiếu userId, status upcoming/past/ChoDuyet + query)
  assert.equal((await api('GET', '/api/organizer/my-events')).status, 400);
  const myEv = await api('GET', `/api/organizer/my-events?userId=${user.MaNguoiMua}&status=ChoDuyet&query=whitebox`);
  assert.equal(myEv.status, 200);
  assert.equal(myEv.json.length, 1);
  assert.equal((await api('GET', `/api/organizer/my-events?userId=${user.MaNguoiMua}&status=upcoming`)).status, 200);
  assert.equal((await api('GET', `/api/organizer/my-events?userId=${user.MaNguoiMua}&status=past`)).status, 200);

  // CN-15: Xóa sự kiện không tồn tại (404), chưa bán vé (200), đã bán vé (500)
  assert.equal((await api('DELETE', '/api/organizer/events/999999')).status, 404);
  assert.equal((await api('DELETE', `/api/organizer/events/${createEv.json.MaChuongTrinh}`)).status, 200);
  assert.equal((await api('DELETE', '/api/organizer/events/1')).status, 500);

  // CN-16: 4 endpoint thống kê Admin Dashboard
  for (const ep of [
    '/api/admin/stats/daily',
    '/api/admin/stats/revenue-daily',
    '/api/admin/stats/orders-daily',
    '/api/admin/stats/ticket-ratio'
  ]) {
    assert.equal((await api('GET', ep)).status, 200);
  }

  // CN-18: Admin Events (list, basic create, update, delete)
  assert.equal((await api('GET', '/api/admin/events')).status, 200);
  assert.equal((await api('POST', '/api/admin/events/basic', { TenChuongTrinh: '' })).status, 400);
  const basicEv = await api('POST', '/api/admin/events/basic', {
    TenChuongTrinh: 'Quick Admin Event',
    NgayGioBatDau: '2027-06-01 18:00:00',
    DiaDiem: 'Hà Nội',
    TrangThai: 'ChoDuyet'
  });
  assert.equal(basicEv.status, 201);
  assert.equal((await api('PUT', '/api/admin/events/999999', { TrangThai: 'DangBan' })).status, 404);
  assert.equal((await api('PUT', `/api/admin/events/${basicEv.json.MaChuongTrinh}`, { TrangThai: 'DangBan' })).status, 200);
  assert.equal((await api('DELETE', '/api/admin/events/999999')).status, 404);
  assert.equal((await api('DELETE', '/api/admin/events/1')).status, 400);
  assert.equal((await api('DELETE', `/api/admin/events/${basicEv.json.MaChuongTrinh}`)).status, 200);

  // CN-17: Admin Users (list, search, update validation, cascade delete transaction)
  assert.equal((await api('GET', '/api/admin/users')).status, 200);
  assert.equal((await api('GET', '/api/admin/users?search=wb_user')).status, 200);
  assert.equal((await api('PUT', '/api/admin/users/999999', { HoTen: 'X' })).status, 404);
  assert.equal((await api('PUT', `/api/admin/users/${user.MaNguoiMua}`, { Email: 'invalid' })).status, 400);
  assert.equal((await api('PUT', `/api/admin/users/${user.MaNguoiMua}`, { Email: 'user@festicket.vn' })).status, 400);
  assert.equal((await api('PUT', `/api/admin/users/${user.MaNguoiMua}`, { HoTen: 'Admin Edited WB' })).status, 200);

  assert.equal((await api('DELETE', '/api/admin/users/999999')).status, 404);
  assert.equal((await api('DELETE', `/api/admin/users/${user.MaNguoiMua}`)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM DonHang WHERE MaNguoiMua = ?').get(user.MaNguoiMua).cnt, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM NguoiMuaVe WHERE MaNguoiMua = ?').get(user.MaNguoiMua).cnt, 0);
});
