const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const { db, normalizeVietnamese } = require('./db');
const { sendOtpEmail, sendPaymentSuccessEmail, getOutbox, hasRealSmtp } = require('./mailer');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static assets
const PUBLIC_DIR = path.join(__dirname, 'public');
const IMAGES_DIR = path.join(PUBLIC_DIR, 'trangchu', 'images');
if (!fs.existsSync(IMAGES_DIR)) {
  fs.mkdirSync(IMAGES_DIR, { recursive: true });
}
app.use(express.static(PUBLIC_DIR));

app.get('/', (req, res) => {
  res.redirect('/trangchu/trangchu1.html');
});

// Helper: Validate email strictly (CN-01)
function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.startsWith('.') || trimmed.endsWith('.') || trimmed.includes('..')) {
    return false;
  }
  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || !domain) return false;
  if (local.startsWith('.') || local.endsWith('.')) return false;
  if (domain.startsWith('.') || domain.endsWith('.')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

// Helper: Save Base64 image to trangchu/images/ (CN-13)
function saveBase64Image(base64Str, prefix = 'event') {
  if (!base64Str || typeof base64Str !== 'string') return null;
  if (base64Str.startsWith('/trangchu/images/')) return base64Str;

  const match = base64Str.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Định dạng ảnh Base64 không hợp lệ.');
  }
  let ext = match[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  if (ext === 'svg+xml') ext = 'svg';
  const allowed = ['png', 'jpg', 'webp', 'gif', 'svg'];
  if (!allowed.includes(ext)) {
    throw new Error('Định dạng ảnh không được hỗ trợ.');
  }

  const buffer = Buffer.from(match[2], 'base64');
  const filename = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;
  const fullPath = path.join(IMAGES_DIR, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/trangchu/images/${filename}`;
}

function slugify(str) {
  return normalizeVietnamese(str)
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || `su-kien-${Date.now()}`;
}

function runTransaction(fn) {
  db.exec('BEGIN TRANSACTION');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ==========================================
// 1. TÀI KHOẢN & XÁC THỰC (CN-01 -> CN-05)
// ==========================================

// CN-01: Đăng ký tài khoản người mua vé
app.post('/api/register', async (req, res) => {
  try {
    const hoTen = (req.body.hoTen || req.body.HoTen || '').trim();
    const email = (req.body.email || req.body.Email || '').trim().toLowerCase();
    const matKhau = req.body.matKhau || req.body.MatKhau || '';
    const xacNhanMatKhau = req.body.xacNhanMatKhau ?? req.body.confirmPassword;

    if (!hoTen || !email || !matKhau || (xacNhanMatKhau !== undefined && !xacNhanMatKhau)) {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Email không hợp lệ' });
    }
    if (matKhau.length < 6) {
      return res.status(400).json({ success: false, message: 'Mật khẩu phải có ít nhất 6 ký tự.' });
    }
    if (xacNhanMatKhau !== undefined && matKhau !== xacNhanMatKhau) {
      return res.status(400).json({ success: false, message: 'Mật khẩu nhập lại không khớp!' });
    }

    const existingBuyer = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE LOWER(Email) = ?').get(email);
    const existingAdmin = db.prepare('SELECT MaQuanLy FROM NguoiQuanLy WHERE LOWER(Email) = ?').get(email);
    if (existingBuyer || existingAdmin) {
      return res.status(400).json({ success: false, message: 'Email này đã được sử dụng.' });
    }

    const hashed = await bcrypt.hash(matKhau, 10);
    const result = db.prepare(`
      INSERT INTO NguoiMuaVe (HoTen, Email, MatKhau, TrangThaiXacThuc)
      VALUES (?, ?, ?, 1)
    `).run(hoTen, email, hashed);

    return res.status(201).json({
      success: true,
      message: 'Đăng ký thành công! Vui lòng đăng nhập.',
      userId: Number(result.lastInsertRowid)
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(400).json({ success: false, message: 'Email này đã được sử dụng.' });
    }
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ: ' + err.message });
  }
});

// CN-02: Đăng nhập và Phân quyền hệ thống
app.post('/api/login', async (req, res) => {
  try {
    const email = (req.body.email || req.body.Email || '').trim().toLowerCase();
    const matKhau = req.body.matKhau || req.body.MatKhau || '';

    if (!email || !matKhau) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ Email và Mật khẩu.' });
    }

    // 1. Check NguoiQuanLy first (TrangThai = 1)
    const admin = db.prepare('SELECT * FROM NguoiQuanLy WHERE LOWER(Email) = ? AND TrangThai = 1').get(email);
    if (admin) {
      const match = await bcrypt.compare(matKhau, admin.MatKhau);
      if (!match) {
        return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng.' });
      }
      if (admin.VaiTro !== 'Moderator') {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập.' });
      }
      return res.json({
        success: true,
        user: {
          id: admin.MaQuanLy,
          hoTen: admin.HoTen,
          email: admin.Email,
          role: 'Moderator'
        },
        redirect: '/admin/admin-trangchu.html'
      });
    }

    // 2. Check NguoiMuaVe
    const buyer = db.prepare('SELECT * FROM NguoiMuaVe WHERE LOWER(Email) = ?').get(email);
    if (!buyer) {
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng.' });
    }
    const matchBuyer = await bcrypt.compare(matKhau, buyer.MatKhau);
    if (!matchBuyer) {
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng.' });
    }

    return res.json({
      success: true,
      user: {
        id: buyer.MaNguoiMua,
        hoTen: buyer.HoTen,
        email: buyer.Email,
        soDienThoai: buyer.SoDienThoai || '',
        ngaySinh: buyer.NgaySinh || '',
        gioiTinh: buyer.GioiTinh || '',
        role: 'User'
      },
      redirect: '/trangchu/trangchu1.html'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ: ' + err.message });
  }
});

// CN-04: Quên mật khẩu & Đặt lại mật khẩu bằng OTP
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
    }

    const buyer = db.prepare('SELECT MaNguoiMua, HoTen, Email FROM NguoiMuaVe WHERE LOWER(Email) = ?').get(email);
    if (buyer) {
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + 300000; // 5 minutes (300,000 ms)
      db.prepare('UPDATE NguoiMuaVe SET ResetToken = ?, ResetExpires = ? WHERE MaNguoiMua = ?')
        .run(otp, expiresAt, buyer.MaNguoiMua);
      await sendOtpEmail(buyer.Email, buyer.HoTen, otp);
    }

    // Always return neutral security message
    return res.json({
      success: true,
      message: 'Nếu email tồn tại trong hệ thống, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn (hiệu lực 5 phút).'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Không thể gửi OTP: ' + err.message });
  }
});

app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const otp = String(req.body.otp || '').trim();
    const newPassword = req.body.newPassword || '';

    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: 'Mã OTP không hợp lệ, đã hết hạn hoặc email không chính xác.'
      });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
    }

    const now = Date.now();
    const buyer = db.prepare(`
      SELECT MaNguoiMua FROM NguoiMuaVe
      WHERE LOWER(Email) = ? AND ResetToken = ? AND ResetExpires > ?
    `).get(email, otp, now);

    if (!buyer) {
      return res.status(400).json({
        success: false,
        message: 'Mã OTP không hợp lệ, đã hết hạn hoặc email không chính xác.'
      });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    db.prepare(`
      UPDATE NguoiMuaVe
      SET MatKhau = ?, ResetToken = NULL, ResetExpires = NULL
      WHERE MaNguoiMua = ?
    `).run(hashed, buyer.MaNguoiMua);

    return res.json({
      success: true,
      message: 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập với mật khẩu mới.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ: ' + err.message });
  }
});

// Local simulated email viewer (only active when no external SMTP server is configured)
app.get('/api/dev/outbox', (req, res) => {
  if (hasRealSmtp) {
    return res.json({ localMode: false, emails: [] });
  }
  const email = req.query.email || '';
  return res.json({ localMode: true, emails: getOutbox(email) });
});

// CN-05: Xem và Cập nhật hồ sơ cá nhân
app.get('/api/users/:id', (req, res) => {
  const user = db.prepare(`
    SELECT MaNguoiMua, HoTen, Email, SoDienThoai, NgaySinh, GioiTinh, TrangThaiXacThuc, NgayTao
    FROM NguoiMuaVe WHERE MaNguoiMua = ?
  `).get(req.params.id);

  if (!user) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
  }
  return res.json({ success: true, user });
});

app.put('/api/users/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM NguoiMuaVe WHERE MaNguoiMua = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
  }

  const hoTen = (req.body.hoTen ?? req.body.HoTen ?? existing.HoTen).trim();
  if (!hoTen) {
    return res.status(400).json({ success: false, message: 'Họ tên không được để trống.' });
  }
  let soDienThoai = (req.body.soDienThoai ?? req.body.SoDienThoai ?? existing.SoDienThoai ?? '').trim();
  if (soDienThoai && !soDienThoai.startsWith('+84')) {
    soDienThoai = '+84' + soDienThoai.replace(/^0+/, '');
  }
  const ngaySinh = req.body.ngaySinh ?? req.body.NgaySinh ?? existing.NgaySinh ?? '';
  const gioiTinh = req.body.gioiTinh ?? req.body.GioiTinh ?? existing.GioiTinh ?? '';

  db.prepare(`
    UPDATE NguoiMuaVe
    SET HoTen = ?, SoDienThoai = ?, NgaySinh = ?, GioiTinh = ?
    WHERE MaNguoiMua = ?
  `).run(hoTen, soDienThoai, ngaySinh, gioiTinh, req.params.id);

  const updated = db.prepare(`
    SELECT MaNguoiMua, HoTen, Email, SoDienThoai, NgaySinh, GioiTinh
    FROM NguoiMuaVe WHERE MaNguoiMua = ?
  `).get(req.params.id);

  return res.json({
    success: true,
    message: 'Cập nhật hồ sơ cá nhân thành công!',
    user: {
      id: updated.MaNguoiMua,
      hoTen: updated.HoTen,
      email: updated.Email,
      soDienThoai: updated.SoDienThoai,
      ngaySinh: updated.NgaySinh,
      gioiTinh: updated.GioiTinh,
      role: 'User'
    }
  });
});

// ==========================================
// 2. KHÁM PHÁ, TÌM KIẾM & XEM SỰ KIỆN (CN-06 -> CN-08)
// ==========================================

app.get('/api/categories', (req, res) => {
  const categories = db.prepare('SELECT * FROM LoaiChuongTrinh ORDER BY MaLoai ASC').all();
  res.json(categories);
});

// CN-06 & CN-07: Danh sách và tìm kiếm sự kiện
app.get('/api/events', (req, res) => {
  try {
    const keyword = (req.query.keyword || '').trim();
    const category = (req.query.category || '').trim();
    const location = (req.query.location || '').trim();
    const dateFrom = (req.query.dateFrom || '').trim();
    const dateTo = (req.query.dateTo || '').trim();
    const limit = Math.min(Math.max(parseInt(req.query.limit || '20', 10) || 20, 1), 100);

    const conditions = [`c.TrangThai = 'DangBan'`];
    const params = [];

    // Upcoming filter for homepage and general discovery unless user specifically filters past dates
    if (!dateFrom) {
      conditions.push(`datetime(c.NgayGioBatDau) >= datetime('now', 'localtime')`);
    } else {
      conditions.push(`date(c.NgayGioBatDau) >= date(?)`);
      params.push(dateFrom);
    }

    if (dateTo) {
      conditions.push(`date(c.NgayGioBatDau) <= date(?)`);
      params.push(dateTo);
    }

    if (keyword) {
      conditions.push(`(
        NORM_VI(c.TenChuongTrinh) LIKE '%' || NORM_VI(?) || '%'
        OR NORM_VI(c.DiaDiem) LIKE '%' || NORM_VI(?) || '%'
        OR NORM_VI(c.MoTa) LIKE '%' || NORM_VI(?) || '%'
        OR NORM_VI(COALESCE(l.TenLoai, '')) LIKE '%' || NORM_VI(?) || '%'
      )`);
      params.push(keyword, keyword, keyword, keyword);
    }

    if (category && normalizeVietnamese(category) !== 'tat ca') {
      if (/^\d+$/.test(category)) {
        conditions.push(`c.MaLoai = ?`);
        params.push(Number(category));
      } else {
        conditions.push(`NORM_VI(l.TenLoai) = NORM_VI(?)`);
        params.push(category);
      }
    }

    if (location && normalizeVietnamese(location) !== 'toan quoc') {
      const normLoc = normalizeVietnamese(location);
      if (normLoc === 'ho chi minh' || normLoc === 'tp.hcm' || normLoc === 'tphcm' || normLoc === 'hcm') {
        conditions.push(`(
          NORM_VI(c.DiaDiem) LIKE '%ho chi minh%'
          OR NORM_VI(c.DiaDiem) LIKE '%tp.hcm%'
          OR NORM_VI(c.DiaDiem) LIKE '%tphcm%'
          OR NORM_VI(c.DiaDiem) LIKE '%hcm%'
        )`);
      } else {
        conditions.push(`NORM_VI(c.DiaDiem) LIKE '%' || NORM_VI(?) || '%'`);
        params.push(location);
      }
    }

    const sql = `
      SELECT
        c.*,
        l.TenLoai,
        (
          SELECT MIN(lc.GiaVe)
          FROM SoDoChoNgoi sd
          JOIN LoaiChoNgoi lc ON lc.MaSoDo = sd.MaSoDo
          WHERE sd.MaChuongTrinh = c.MaChuongTrinh
        ) AS GiaKhoiDiem
      FROM ChuongTrinh c
      LEFT JOIN LoaiChuongTrinh l ON l.MaLoai = c.MaLoai
      WHERE ${conditions.join(' AND ')}
      ORDER BY datetime(c.NgayGioBatDau) ASC
      LIMIT ?
    `;
    params.push(limit);

    const rows = db.prepare(sql).all(...params);
    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi truy vấn sự kiện: ' + err.message });
  }
});

// CN-08: Chi tiết chương trình
app.get('/api/events/:id', (req, res) => {
  const event = db.prepare(`
    SELECT
      c.*,
      l.TenLoai,
      (
        SELECT MIN(lc.GiaVe)
        FROM SoDoChoNgoi sd
        JOIN LoaiChoNgoi lc ON lc.MaSoDo = sd.MaSoDo
        WHERE sd.MaChuongTrinh = c.MaChuongTrinh
      ) AS GiaKhoiDiem
    FROM ChuongTrinh c
    LEFT JOIN LoaiChuongTrinh l ON l.MaLoai = c.MaLoai
    WHERE c.MaChuongTrinh = ?
  `).get(req.params.id);

  if (!event) {
    return res.json(null);
  }
  return res.json(event);
});

// CN-08: Danh sách hạng vé của sự kiện
app.get('/api/events/:id/tickets', (req, res) => {
  const tiers = db.prepare(`
    SELECT
      lc.*,
      sd.TenSoDo,
      COALESCE((
        SELECT SUM(ct.SoLuong)
        FROM ChiTietDonHang ct
        JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
        WHERE ct.MaLoaiCho = lc.MaLoaiCho AND dh.TrangThai IN ('ChoThanhToan', 'DaThanhToan', 'HoanThanh')
      ), 0) AS DaBan
    FROM SoDoChoNgoi sd
    JOIN LoaiChoNgoi lc ON lc.MaSoDo = sd.MaSoDo
    WHERE sd.MaChuongTrinh = ?
    ORDER BY lc.GiaVe ASC
  `).all(req.params.id);

  const enriched = tiers.map((t) => ({
    ...t,
    ConLai: Math.max(0, Number(t.SoLuongCho) - Number(t.DaBan || 0))
  }));
  return res.json(enriched);
});

// ==========================================
// 3. ĐẶT VÉ, THANH TOÁN & VÉ CỦA TÔI (CN-09 -> CN-12)
// ==========================================

// CN-10: Khởi tạo đơn hàng & sinh vé điện tử
app.post('/api/order/initialize', (req, res) => {
  try {
    const userId = req.body.user_id || req.body.userId;
    const selectedTickets = req.body.selectedTickets;

    if (!userId || !Array.isArray(selectedTickets) || selectedTickets.length === 0) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin người mua hoặc danh sách vé.' });
    }

    const buyer = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE MaNguoiMua = ?').get(userId);
    if (!buyer) {
      return res.status(404).json({ success: false, message: 'Tài khoản người mua không tồn tại.' });
    }

    const result = runTransaction(() => {
      let computedTotal = 0;
      const verifiedItems = [];

      for (const item of selectedTickets) {
        const maLoaiCho = Number(item.maLoaiCho || item.MaLoaiCho);
        const soLuong = Number(item.soLuong || item.quantity || 0);
        if (!maLoaiCho || soLuong <= 0) continue;

        const tier = db.prepare(`
          SELECT lc.*,
            COALESCE((
              SELECT SUM(ct.SoLuong)
              FROM ChiTietDonHang ct
              JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
              WHERE ct.MaLoaiCho = lc.MaLoaiCho AND dh.TrangThai IN ('ChoThanhToan', 'DaThanhToan', 'HoanThanh')
            ), 0) AS DaBan
          FROM LoaiChoNgoi lc WHERE lc.MaLoaiCho = ?
        `).get(maLoaiCho);

        if (!tier) {
          throw new Error(`Hạng vé #${maLoaiCho} không tồn tại.`);
        }
        const remaining = Number(tier.SoLuongCho) - Number(tier.DaBan || 0);
        if (soLuong > remaining) {
          throw new Error(`Hạng vé "${tier.TenLoaiCho}" chỉ còn ${remaining} vé.`);
        }
        if (soLuong > Number(tier.MaxPerUser || 10)) {
          throw new Error(`Bạn chỉ có thể mua tối đa ${tier.MaxPerUser} vé cho hạng "${tier.TenLoaiCho}".`);
        }

        const thanhTien = Number(tier.GiaVe) * soLuong;
        computedTotal += thanhTien;
        verifiedItems.push({
          maLoaiCho,
          soLuong,
          donGia: Number(tier.GiaVe),
          thanhTien
        });
      }

      if (verifiedItems.length === 0) {
        throw new Error('Vui lòng chọn ít nhất 1 vé.');
      }

      // Generate unique ORD + 8 digits
      let orderCode = '';
      for (let i = 0; i < 10; i++) {
        const candidate = 'ORD' + String(Math.floor(10000000 + Math.random() * 90000000));
        const exists = db.prepare('SELECT MaDonHang FROM DonHang WHERE MaDonHangCode = ?').get(candidate);
        if (!exists) {
          orderCode = candidate;
          break;
        }
      }

      const orderRes = db.prepare(`
        INSERT INTO DonHang (MaDonHangCode, MaNguoiMua, TongTien, TrangThai)
        VALUES (?, ?, ?, 'ChoThanhToan')
      `).run(orderCode, userId, computedTotal);

      const orderId = Number(orderRes.lastInsertRowid);
      const insertDetail = db.prepare(`
        INSERT INTO ChiTietDonHang (MaDonHang, MaLoaiCho, SoLuong, DonGia, ThanhTien)
        VALUES (?, ?, ?, ?, ?)
      `);
      const insertTicket = db.prepare(`
        INSERT INTO VeDienTu (MaChiTiet, MaDonHang, MaLoaiCho, MaTokenQR, TrangThaiSuDung)
        VALUES (?, ?, ?, ?, 'ChuaSuDung')
      `);

      let ticketCount = 0;
      for (const item of verifiedItems) {
        const detailRes = insertDetail.run(orderId, item.maLoaiCho, item.soLuong, item.donGia, item.thanhTien);
        const detailId = Number(detailRes.lastInsertRowid);

        for (let k = 1; k <= item.soLuong; k++) {
          const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
          const token = `FTK-${orderCode}-${item.maLoaiCho}-${k}-${rand}`;
          insertTicket.run(detailId, orderId, item.maLoaiCho, token);
          ticketCount++;
        }
      }

      return { orderId, orderCode, tongTien: computedTotal, ticketCount };
    });

    return res.status(201).json({
      success: true,
      orderId: result.orderId,
      maDonHangCode: result.orderCode,
      tongTien: result.tongTien,
      ticketCount: result.ticketCount
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

// CN-10: Danh sách phương thức thanh toán
app.get('/api/payment/methods', (req, res) => {
  const methods = db.prepare('SELECT * FROM PhuongThucThanhToan WHERE TrangThai = 1 ORDER BY MaPhuongThuc ASC').all();
  res.json(methods);
});

// CN-10: Ghi nhận yêu cầu thanh toán
app.post('/api/payment/record', (req, res) => {
  try {
    const orderId = req.body.orderId || req.body.maDonHang;
    const paymentMethodId = req.body.paymentMethodId || req.body.maPhuongThuc;
    if (!orderId || !paymentMethodId) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin đơn hàng hoặc phương thức thanh toán.' });
    }

    const order = db.prepare('SELECT * FROM DonHang WHERE MaDonHang = ?').get(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
    }
    if (order.TrangThai === 'Huy') {
      return res.status(400).json({ success: false, message: 'Đơn hàng đã bị hủy.' });
    }

    const pm = db.prepare('SELECT * FROM PhuongThucThanhToan WHERE MaPhuongThuc = ?').get(paymentMethodId);
    if (!pm) {
      return res.status(400).json({ success: false, message: 'Phương thức thanh toán không hợp lệ.' });
    }

    const txnCode = req.body.transactionCode || `TXN${Date.now().toString().slice(-8)}${Math.floor(10 + Math.random() * 89)}`;
    const existingPayment = db.prepare('SELECT MaThanhToan FROM ThanhToan WHERE MaDonHang = ?').get(orderId);

    let paymentId;
    if (existingPayment) {
      db.prepare(`
        UPDATE ThanhToan
        SET MaPhuongThuc = ?, MaGiaoDich = ?, SoTien = ?, TrangThai = 'ChoXuLy', NgayThanhToan = datetime('now', 'localtime')
        WHERE MaThanhToan = ?
      `).run(paymentMethodId, txnCode, order.TongTien, existingPayment.MaThanhToan);
      paymentId = existingPayment.MaThanhToan;
    } else {
      const resPay = db.prepare(`
        INSERT INTO ThanhToan (MaDonHang, MaPhuongThuc, MaGiaoDich, SoTien, TrangThai)
        VALUES (?, ?, ?, ?, 'ChoXuLy')
      `).run(orderId, paymentMethodId, txnCode, order.TongTien);
      paymentId = Number(resPay.lastInsertRowid);
    }

    return res.status(201).json({
      success: true,
      paymentId,
      transactionCode: txnCode,
      message: 'Yêu cầu thanh toán đã được ghi nhận và đang chờ Quản trị viên duyệt.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi ghi nhận thanh toán: ' + err.message });
  }
});

// CN-11: Cập nhật trạng thái đơn hàng (Hủy khi thoát trang thanh toán)
app.put('/api/orders/:id/status', (req, res) => {
  const { status } = req.body;
  const allowed = ['ChoThanhToan', 'DaThanhToan', 'HoanThanh', 'Huy'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái đơn hàng không hợp lệ.' });
  }
  const order = db.prepare('SELECT * FROM DonHang WHERE MaDonHang = ?').get(req.params.id);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
  }
  if (status === 'Huy' && order.TrangThai !== 'ChoThanhToan') {
    return res.status(400).json({ success: false, message: 'Chỉ có thể hủy đơn hàng chưa hoàn tất thanh toán.' });
  }

  runTransaction(() => {
    db.prepare('UPDATE DonHang SET TrangThai = ? WHERE MaDonHang = ?').run(status, req.params.id);
    if (status === 'Huy') {
      db.prepare(`UPDATE ThanhToan SET TrangThai = 'ThatBai' WHERE MaDonHang = ? AND TrangThai = 'ChoXuLy'`).run(req.params.id);
    }
  });
  return res.json({ success: true, message: 'Đã cập nhật trạng thái đơn hàng.' });
});

// CN-11 & CN-20: Xóa đơn hàng
app.delete('/api/orders/:id', (req, res) => {
  const order = db.prepare('SELECT MaDonHang FROM DonHang WHERE MaDonHang = ?').get(req.params.id);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
  }

  runTransaction(() => {
    db.prepare('DELETE FROM VeDienTu WHERE MaDonHang = ?').run(req.params.id);
    db.prepare('DELETE FROM ChiTietDonHang WHERE MaDonHang = ?').run(req.params.id);
    db.prepare('DELETE FROM ThanhToan WHERE MaDonHang = ?').run(req.params.id);
    db.prepare('DELETE FROM DonHang WHERE MaDonHang = ?').run(req.params.id);
  });

  return res.json({ success: true, message: 'Đã xóa đơn hàng thành công.' });
});

// CN-12: Lịch sử đặt vé của người dùng
app.get('/api/users/:userId/orders', (req, res) => {
  const status = (req.query.status || '').trim();
  const params = [req.params.userId];
  let statusFilter = '';
  if (status && status !== 'all') {
    statusFilter = 'AND dh.TrangThai = ?';
    params.push(status);
  }

  const orders = db.prepare(`
    SELECT
      dh.*,
      tt.TrangThai AS TrangThaiThanhToan,
      tt.MaGiaoDich,
      pt.TenPhuongThuc,
      (
        SELECT c.MaChuongTrinh
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS MaChuongTrinh,
      (
        SELECT c.TenChuongTrinh
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS TenChuongTrinh,
      (
        SELECT c.Poster
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS Poster,
      (
        SELECT c.NgayGioBatDau
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS NgayGioBatDau,
      (
        SELECT c.DiaDiem
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS DiaDiem,
      (
        SELECT COALESCE(SUM(ct.SoLuong), 0)
        FROM ChiTietDonHang ct
        WHERE ct.MaDonHang = dh.MaDonHang
      ) AS TongSoVe
    FROM DonHang dh
    LEFT JOIN ThanhToan tt ON tt.MaDonHang = dh.MaDonHang
    LEFT JOIN PhuongThucThanhToan pt ON pt.MaPhuongThuc = tt.MaPhuongThuc
    WHERE dh.MaNguoiMua = ? ${statusFilter}
    ORDER BY datetime(dh.NgayDat) DESC, dh.MaDonHang DESC
  `).all(...params);

  res.json(orders);
});

// CN-12: Lấy danh sách vé QR của đơn hàng (chỉ trả QR khi DaThanhToan hoặc HoanThanh)
app.get('/api/orders/:orderCode/tickets', async (req, res) => {
  try {
    const param = req.params.orderCode;
    const order = db.prepare(`
      SELECT * FROM DonHang
      WHERE MaDonHangCode = ? OR MaDonHang = ?
    `).get(param, /^\d+$/.test(param) ? Number(param) : -1);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng.' });
    }
    if (!['DaThanhToan', 'HoanThanh'].includes(order.TrangThai)) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ đơn hàng đã thanh toán thành công mới có thể xem mã QR vé điện tử.'
      });
    }

    const tickets = db.prepare(`
      SELECT
        v.MaVe,
        v.MaTokenQR,
        v.TrangThaiSuDung,
        v.NgayTao,
        lc.TenLoaiCho,
        lc.GiaVe,
        lc.MauSac,
        c.TenChuongTrinh,
        c.NgayGioBatDau,
        c.DiaDiem
      FROM VeDienTu v
      JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = v.MaLoaiCho
      JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
      JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
      WHERE v.MaDonHang = ?
      ORDER BY v.MaVe ASC
    `).all(order.MaDonHang);

    const withQr = await Promise.all(
      tickets.map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(t.MaTokenQR, { width: 220, margin: 1 })
      }))
    );

    return res.json({ success: true, order, tickets: withQr });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi tải vé điện tử: ' + err.message });
  }
});

// ==========================================
// 4. NHÀ TỔ CHỨC SỰ KIỆN (ORGANIZER) (CN-13 -> CN-15)
// ==========================================

// CN-13: Tạo chương trình sự kiện mới
app.post('/api/admin/events', (req, res) => {
  try {
    const {
      tenChuongTrinh,
      slug,
      moTa,
      ngayGioBatDau,
      ngayGioKetThuc,
      diaDiem,
      maLoai,
      donViToChuc,
      moTaDonViToChuc,
      nguoiTaoChuongTrinhID,
      posterBase64,
      anhBiaBase64,
      trangThai,
      tickets
    } = req.body;

    if (!tenChuongTrinh || !ngayGioBatDau || !diaDiem) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập Tên chương trình, Thời gian bắt đầu và Địa điểm.' });
    }

    const posterPath = posterBase64
      ? saveBase64Image(posterBase64, 'poster')
      : '/trangchu/images/event-2.svg';
    const anhBiaPath = anhBiaBase64
      ? saveBase64Image(anhBiaBase64, 'cover')
      : posterPath;

    const finalSlug = (slug && slug.trim()) ? slugify(slug) : slugify(tenChuongTrinh);
    const finalStatus = trangThai || 'ChoDuyet';

    const createdId = runTransaction(() => {
      const evRes = db.prepare(`
        INSERT INTO ChuongTrinh (
          TenChuongTrinh, Slug, MoTa, NgayGioBatDau, NgayGioKetThuc,
          DiaDiem, Poster, AnhBia, MaLoai, DonViToChuc, MoTaDonViToChuc,
          NguoiTaoChuongTrinhID, TrangThai
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        tenChuongTrinh.trim(),
        finalSlug,
        moTa || '',
        ngayGioBatDau,
        ngayGioKetThuc || '',
        diaDiem.trim(),
        posterPath,
        anhBiaPath,
        maLoai || 1,
        donViToChuc || 'Ban Tổ Chức Sự Kiện',
        moTaDonViToChuc || '',
        nguoiTaoChuongTrinhID || null,
        finalStatus
      );

      const eventId = Number(evRes.lastInsertRowid);
      const sdRes = db.prepare(`
        INSERT INTO SoDoChoNgoi (MaChuongTrinh, TenSoDo, MoTa)
        VALUES (?, 'Sơ đồ mặc định', 'Sơ đồ chỗ ngồi của sự kiện')
      `).run(eventId);
      const soDoId = Number(sdRes.lastInsertRowid);

      const insertTier = db.prepare(`
        INSERT INTO LoaiChoNgoi (MaSoDo, TenLoaiCho, GiaVe, SoLuongCho, MaxPerUser, MoTa, MauSac)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const tierList = Array.isArray(tickets) && tickets.length > 0
        ? tickets
        : [{ tenLoaiCho: 'Vé Tiêu Chuẩn', giaVe: 350000, soLuongCho: 100, maxPerUser: 5, moTa: 'Vé tham dự sự kiện', mauSac: '#2DC275' }];

      for (const t of tierList) {
        insertTier.run(
          soDoId,
          t.tenLoaiCho || t.TenLoaiCho || 'Vé Phổ Thông',
          Number(t.giaVe ?? t.GiaVe ?? 0),
          Number(t.soLuongCho ?? t.SoLuongCho ?? 100),
          Number(t.maxPerUser ?? t.MaxPerUser ?? 5),
          t.moTa || t.MoTa || '',
          t.mauSac || t.MauSac || '#2DC275'
        );
      }
      return eventId;
    });

    return res.status(201).json({
      success: true,
      message: 'Tạo chương trình sự kiện thành công!',
      MaChuongTrinh: createdId,
      poster: posterPath
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi tạo sự kiện: ' + err.message });
  }
});

// CN-14: Quản lý danh sách sự kiện của tôi
app.get('/api/organizer/my-events', (req, res) => {
  const userId = req.query.userId;
  if (!userId) {
    return res.status(400).json({ success: false, message: 'Thiếu ID người dùng (userId) để truy vấn.' });
  }

  const status = (req.query.status || 'all').trim();
  const query = (req.query.query || '').trim();
  const conditions = ['c.NguoiTaoChuongTrinhID = ?'];
  const params = [Number(userId)];

  if (status === 'upcoming') {
    conditions.push(`c.TrangThai IN ('DangBan', 'ChoDuyet') AND datetime(c.NgayGioBatDau) >= datetime('now', 'localtime')`);
  } else if (status === 'past') {
    conditions.push(`(c.TrangThai = 'KetThuc' OR datetime(c.NgayGioBatDau) < datetime('now', 'localtime'))`);
  } else if (status && status !== 'all') {
    conditions.push(`c.TrangThai = ?`);
    params.push(status);
  }

  if (query) {
    conditions.push(`(NORM_VI(c.TenChuongTrinh) LIKE '%' || NORM_VI(?) || '%' OR NORM_VI(c.DiaDiem) LIKE '%' || NORM_VI(?) || '%')`);
    params.push(query, query);
  }

  const events = db.prepare(`
    SELECT
      c.*,
      l.TenLoai,
      COALESCE((
        SELECT SUM(ct.SoLuong)
        FROM ChiTietDonHang ct
        JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        WHERE sd.MaChuongTrinh = c.MaChuongTrinh AND dh.TrangThai IN ('DaThanhToan', 'HoanThanh')
      ), 0) AS VeDaBan,
      COALESCE((
        SELECT SUM(lc.SoLuongCho)
        FROM LoaiChoNgoi lc
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        WHERE sd.MaChuongTrinh = c.MaChuongTrinh
      ), 0) AS TongVe
    FROM ChuongTrinh c
    LEFT JOIN LoaiChuongTrinh l ON l.MaLoai = c.MaLoai
    WHERE ${conditions.join(' AND ')}
    ORDER BY datetime(c.NgayGioBatDau) DESC
  `).all(...params);

  return res.json(events);
});

// CN-15: Xóa sự kiện của nhà tổ chức
app.delete('/api/organizer/events/:id', (req, res) => {
  try {
    const eventId = req.params.id;
    const ev = db.prepare('SELECT MaChuongTrinh FROM ChuongTrinh WHERE MaChuongTrinh = ?').get(eventId);
    if (!ev) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện.' });
    }

    const soldCount = db.prepare(`
      SELECT COUNT(*) AS cnt
      FROM ChiTietDonHang ct
      JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
      JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
      WHERE sd.MaChuongTrinh = ?
    `).get(eventId);

    if (soldCount.cnt > 0) {
      return res.status(500).json({
        success: false,
        message: 'Không thể xóa sự kiện này (có thể do đã bán vé).'
      });
    }

    runTransaction(() => {
      const sodos = db.prepare('SELECT MaSoDo FROM SoDoChoNgoi WHERE MaChuongTrinh = ?').all(eventId);
      for (const sd of sodos) {
        db.prepare('DELETE FROM LoaiChoNgoi WHERE MaSoDo = ?').run(sd.MaSoDo);
      }
      db.prepare('DELETE FROM SoDoChoNgoi WHERE MaChuongTrinh = ?').run(eventId);
      db.prepare('DELETE FROM ChuongTrinh WHERE MaChuongTrinh = ?').run(eventId);
    });

    return res.json({ success: true, message: 'Đã xóa sự kiện thành công.' });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Không thể xóa sự kiện này (có thể do đã bán vé).'
    });
  }
});

// ==========================================
// 5. ADMIN DASHBOARD (CN-16 -> CN-20)
// ==========================================

// CN-16: Thống kê tổng quan
app.get('/api/admin/stats/daily', (req, res) => {
  try {
    const totalRevenue = db.prepare(`
      SELECT COALESCE(SUM(TongTien), 0) AS totalRevenue
      FROM DonHang WHERE TrangThai IN ('DaThanhToan', 'HoanThanh')
    `).get().totalRevenue;

    const ticketsSold = db.prepare(`
      SELECT COALESCE(SUM(ct.SoLuong), 0) AS ticketsSold
      FROM ChiTietDonHang ct
      JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
      WHERE dh.TrangThai IN ('DaThanhToan', 'HoanThanh')
    `).get().ticketsSold;

    const totalOrders = db.prepare(`SELECT COUNT(*) AS totalOrders FROM DonHang`).get().totalOrders;
    const newUsers = db.prepare(`
      SELECT COUNT(*) AS newUsers FROM NguoiMuaVe
      WHERE date(NgayTao) >= date('now', 'localtime', '-30 days')
    `).get().newUsers;

    const pendingPayments = db.prepare(`SELECT COUNT(*) AS cnt FROM ThanhToan WHERE TrangThai = 'ChoXuLy'`).get().cnt;
    const pendingEvents = db.prepare(`SELECT COUNT(*) AS cnt FROM ChuongTrinh WHERE TrangThai = 'ChoDuyet'`).get().cnt;

    res.json({
      totalRevenue,
      ticketsSold,
      totalOrders,
      newUsers,
      pendingPayments,
      pendingEvents
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// CN-16: Doanh thu 30 ngày gần nhất
app.get('/api/admin/stats/revenue-daily', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT date(NgayDat) AS date, COALESCE(SUM(TongTien), 0) AS revenue
      FROM DonHang
      WHERE TrangThai IN ('DaThanhToan', 'HoanThanh')
        AND date(NgayDat) >= date('now', 'localtime', '-29 days')
      GROUP BY date(NgayDat)
      ORDER BY date ASC
    `).all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// CN-16: Đơn hàng 30 ngày gần nhất
app.get('/api/admin/stats/orders-daily', (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT date(NgayDat) AS date, COUNT(*) AS count
      FROM DonHang
      WHERE date(NgayDat) >= date('now', 'localtime', '-29 days')
      GROUP BY date(NgayDat)
      ORDER BY date ASC
    `).all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// CN-16: Tỷ lệ vé theo phân khúc giá (>= 1 triệu vs < 1 triệu)
app.get('/api/admin/stats/ticket-ratio', (req, res) => {
  try {
    const over1M = db.prepare(`
      SELECT COALESCE(SUM(ct.SoLuong), 0) AS cnt
      FROM ChiTietDonHang ct
      JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
      WHERE dh.TrangThai IN ('DaThanhToan', 'HoanThanh') AND ct.DonGia >= 1000000
    `).get().cnt;

    const under1M = db.prepare(`
      SELECT COALESCE(SUM(ct.SoLuong), 0) AS cnt
      FROM ChiTietDonHang ct
      JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
      WHERE dh.TrangThai IN ('DaThanhToan', 'HoanThanh') AND ct.DonGia < 1000000
    `).get().cnt;

    res.json({ over1M, under1M });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// CN-17: Quản lý Người mua vé
app.get('/api/admin/users', (req, res) => {
  const search = (req.query.search || '').trim();
  let rows;
  if (search) {
    rows = db.prepare(`
      SELECT MaNguoiMua, HoTen, Email, SoDienThoai, NgaySinh, GioiTinh, TrangThaiXacThuc, NgayTao
      FROM NguoiMuaVe
      WHERE NORM_VI(HoTen) LIKE '%' || NORM_VI(?) || '%' OR NORM_VI(Email) LIKE '%' || NORM_VI(?) || '%'
      ORDER BY MaNguoiMua DESC
    `).all(search, search);
  } else {
    rows = db.prepare(`
      SELECT MaNguoiMua, HoTen, Email, SoDienThoai, NgaySinh, GioiTinh, TrangThaiXacThuc, NgayTao
      FROM NguoiMuaVe
      ORDER BY MaNguoiMua DESC
    `).all();
  }
  res.json(rows);
});

app.put('/api/admin/users/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM NguoiMuaVe WHERE MaNguoiMua = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
  }
  const hoTen = (req.body.HoTen ?? req.body.hoTen ?? existing.HoTen).trim();
  const soDienThoai = (req.body.SoDienThoai ?? req.body.soDienThoai ?? existing.SoDienThoai ?? '').trim();
  const email = (req.body.Email ?? req.body.email ?? existing.Email).trim().toLowerCase();
  const ngaySinh = req.body.NgaySinh ?? req.body.ngaySinh ?? existing.NgaySinh ?? '';
  const gioiTinh = req.body.GioiTinh ?? req.body.gioiTinh ?? existing.GioiTinh ?? '';

  if (!isValidEmail(email)) {
    return res.status(400).json({ success: false, message: 'Email không hợp lệ.' });
  }

  try {
    db.prepare(`
      UPDATE NguoiMuaVe
      SET HoTen = ?, SoDienThoai = ?, Email = ?, NgaySinh = ?, GioiTinh = ?
      WHERE MaNguoiMua = ?
    `).run(hoTen, soDienThoai, email, ngaySinh, gioiTinh, req.params.id);

    return res.json({ success: true, message: 'Cập nhật người dùng thành công.' });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(400).json({ success: false, message: 'Email này đã được sử dụng.' });
    }
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/admin/users/:id', (req, res) => {
  const existing = db.prepare('SELECT MaNguoiMua FROM NguoiMuaVe WHERE MaNguoiMua = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
  }

  runTransaction(() => {
    const orders = db.prepare('SELECT MaDonHang FROM DonHang WHERE MaNguoiMua = ?').all(req.params.id);
    for (const o of orders) {
      db.prepare('DELETE FROM VeDienTu WHERE MaDonHang = ?').run(o.MaDonHang);
      db.prepare('DELETE FROM ChiTietDonHang WHERE MaDonHang = ?').run(o.MaDonHang);
      db.prepare('DELETE FROM ThanhToan WHERE MaDonHang = ?').run(o.MaDonHang);
    }
    db.prepare('DELETE FROM DonHang WHERE MaNguoiMua = ?').run(req.params.id);
    db.prepare('UPDATE ChuongTrinh SET NguoiTaoChuongTrinhID = NULL WHERE NguoiTaoChuongTrinhID = ?').run(req.params.id);
    db.prepare('DELETE FROM NguoiMuaVe WHERE MaNguoiMua = ?').run(req.params.id);
  });

  return res.json({ success: true, message: 'Đã xóa người dùng và toàn bộ dữ liệu liên quan theo Transaction.' });
});

// CN-18: Quản lý Chương trình sự kiện (Admin)
app.get('/api/admin/events', (req, res) => {
  const events = db.prepare(`
    SELECT
      c.*,
      l.TenLoai,
      u.HoTen AS TenNguoiTao,
      (
        SELECT MIN(lc.GiaVe)
        FROM SoDoChoNgoi sd
        JOIN LoaiChoNgoi lc ON lc.MaSoDo = sd.MaSoDo
        WHERE sd.MaChuongTrinh = c.MaChuongTrinh
      ) AS GiaKhoiDiem,
      COALESCE((
        SELECT SUM(ct.SoLuong)
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN DonHang dh ON dh.MaDonHang = ct.MaDonHang
        WHERE sd.MaChuongTrinh = c.MaChuongTrinh AND dh.TrangThai IN ('DaThanhToan', 'HoanThanh')
      ), 0) AS VeDaBan
    FROM ChuongTrinh c
    LEFT JOIN LoaiChuongTrinh l ON l.MaLoai = c.MaLoai
    LEFT JOIN NguoiMuaVe u ON u.MaNguoiMua = c.NguoiTaoChuongTrinhID
    ORDER BY c.MaChuongTrinh DESC
  `).all();
  res.json(events);
});

app.post('/api/admin/events/basic', (req, res) => {
  try {
    const { TenChuongTrinh, NgayGioBatDau, DiaDiem, MaLoai, DonViToChuc, TrangThai, GiaVeCoBan, SoLuongVe, MoTa } = req.body;
    if (!TenChuongTrinh || !NgayGioBatDau || !DiaDiem) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập Tên chương trình, Thời gian và Địa điểm.' });
    }

    const evId = runTransaction(() => {
      const evRes = db.prepare(`
        INSERT INTO ChuongTrinh (TenChuongTrinh, Slug, MoTa, NgayGioBatDau, DiaDiem, Poster, AnhBia, MaLoai, DonViToChuc, TrangThai)
        VALUES (?, ?, ?, ?, ?, '/trangchu/images/event-1.svg', '/trangchu/images/event-1.svg', ?, ?, ?)
      `).run(
        TenChuongTrinh.trim(),
        slugify(TenChuongTrinh),
        MoTa || 'Sự kiện được tạo nhanh từ Admin Dashboard.',
        NgayGioBatDau,
        DiaDiem.trim(),
        MaLoai || 1,
        DonViToChuc || 'Festicket Official',
        TrangThai || 'DangBan'
      );
      const id = Number(evRes.lastInsertRowid);
      const sdId = Number(db.prepare(`INSERT INTO SoDoChoNgoi (MaChuongTrinh, TenSoDo) VALUES (?, 'Sơ đồ mặc định')`).run(id).lastInsertRowid);
      db.prepare(`
        INSERT INTO LoaiChoNgoi (MaSoDo, TenLoaiCho, GiaVe, SoLuongCho, MaxPerUser, MoTa, MauSac)
        VALUES (?, 'Vé Tiêu Chuẩn', ?, ?, 5, 'Vé phổ thông tham dự sự kiện', '#2DC275')
      `).run(sdId, Number(GiaVeCoBan || 500000), Number(SoLuongVe || 200));
      return id;
    });

    res.status(201).json({ success: true, message: 'Tạo nhanh sự kiện thành công!', MaChuongTrinh: evId });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/admin/events/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM ChuongTrinh WHERE MaChuongTrinh = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện.' });
  }

  const TenChuongTrinh = (req.body.TenChuongTrinh ?? existing.TenChuongTrinh).trim();
  const NgayGioBatDau = req.body.NgayGioBatDau ?? existing.NgayGioBatDau;
  const DiaDiem = (req.body.DiaDiem ?? existing.DiaDiem).trim();
  const MaLoai = req.body.MaLoai ?? existing.MaLoai;
  const DonViToChuc = req.body.DonViToChuc ?? existing.DonViToChuc;
  const MoTa = req.body.MoTa ?? existing.MoTa;
  const TrangThai = req.body.TrangThai ?? existing.TrangThai;

  db.prepare(`
    UPDATE ChuongTrinh
    SET TenChuongTrinh = ?, NgayGioBatDau = ?, DiaDiem = ?, MaLoai = ?, DonViToChuc = ?, MoTa = ?, TrangThai = ?
    WHERE MaChuongTrinh = ?
  `).run(TenChuongTrinh, NgayGioBatDau, DiaDiem, MaLoai, DonViToChuc, MoTa, TrangThai, req.params.id);

  res.json({ success: true, message: 'Cập nhật sự kiện thành công.' });
});

app.delete('/api/admin/events/:id', (req, res) => {
  const ev = db.prepare('SELECT MaChuongTrinh FROM ChuongTrinh WHERE MaChuongTrinh = ?').get(req.params.id);
  if (!ev) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy sự kiện.' });
  }

  const soldCount = db.prepare(`
    SELECT COUNT(*) AS cnt
    FROM ChiTietDonHang ct
    JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
    JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
    WHERE sd.MaChuongTrinh = ?
  `).get(req.params.id);

  if (soldCount.cnt > 0) {
    return res.status(400).json({ success: false, message: 'Không thể xóa sự kiện đã có vé bán ra.' });
  }

  runTransaction(() => {
    const sodos = db.prepare('SELECT MaSoDo FROM SoDoChoNgoi WHERE MaChuongTrinh = ?').all(req.params.id);
    for (const sd of sodos) {
      db.prepare('DELETE FROM LoaiChoNgoi WHERE MaSoDo = ?').run(sd.MaSoDo);
    }
    db.prepare('DELETE FROM SoDoChoNgoi WHERE MaChuongTrinh = ?').run(req.params.id);
    db.prepare('DELETE FROM ChuongTrinh WHERE MaChuongTrinh = ?').run(req.params.id);
  });

  res.json({ success: true, message: 'Đã xóa sự kiện.' });
});

// CN-19: Quản lý và Duyệt Thanh toán
app.get('/api/admin/payments', (req, res) => {
  const rows = db.prepare(`
    SELECT
      tt.*,
      dh.MaDonHangCode,
      dh.TrangThai AS TrangThaiDonHang,
      dh.MaNguoiMua,
      u.HoTen AS TenNguoiMua,
      u.Email AS EmailNguoiMua,
      pt.TenPhuongThuc,
      (
        SELECT c.TenChuongTrinh
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS TenChuongTrinh
    FROM ThanhToan tt
    JOIN DonHang dh ON dh.MaDonHang = tt.MaDonHang
    JOIN NguoiMuaVe u ON u.MaNguoiMua = dh.MaNguoiMua
    JOIN PhuongThucThanhToan pt ON pt.MaPhuongThuc = tt.MaPhuongThuc
    ORDER BY datetime(tt.NgayThanhToan) DESC, tt.MaThanhToan DESC
  `).all();

  res.json(rows);
});

app.put('/api/admin/payments/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    const statusMap = {
      ThanhCong: 'DaThanhToan',
      ThatBai: 'Huy',
      ChoXuLy: 'ChoThanhToan'
    };

    if (!statusMap[status]) {
      return res.status(400).json({ success: false, message: 'Trạng thái thanh toán không hợp lệ (ThanhCong / ThatBai / ChoXuLy).' });
    }

    const payment = db.prepare('SELECT * FROM ThanhToan WHERE MaThanhToan = ?').get(req.params.id);
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy giao dịch thanh toán.' });
    }

    const newOrderStatus = statusMap[status];

    runTransaction(() => {
      db.prepare('UPDATE ThanhToan SET TrangThai = ? WHERE MaThanhToan = ?').run(status, req.params.id);
      db.prepare('UPDATE DonHang SET TrangThai = ? WHERE MaDonHang = ?').run(newOrderStatus, payment.MaDonHang);
    });

    if (newOrderStatus === 'DaThanhToan') {
      const info = db.prepare(`
        SELECT
          dh.MaDonHangCode,
          dh.TongTien,
          u.HoTen,
          u.Email,
          (SELECT COALESCE(SUM(SoLuong), 0) FROM ChiTietDonHang WHERE MaDonHang = dh.MaDonHang) AS SoVe,
          (
            SELECT c.TenChuongTrinh
            FROM ChiTietDonHang ct
            JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
            JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
            JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
            WHERE ct.MaDonHang = dh.MaDonHang
            LIMIT 1
          ) AS TenChuongTrinh
        FROM DonHang dh
        JOIN NguoiMuaVe u ON u.MaNguoiMua = dh.MaNguoiMua
        WHERE dh.MaDonHang = ?
      `).get(payment.MaDonHang);

      if (info && info.Email) {
        await sendPaymentSuccessEmail(info.Email, info.HoTen, info);
      }
    }

    return res.json({
      success: true,
      message: `Đã cập nhật thanh toán thành "${status}" và đồng bộ đơn hàng thành "${newOrderStatus}".`
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// CN-20: Quản lý Đơn hàng và Tra cứu Vé điện tử (QR)
app.get('/api/orders/admin', (req, res) => {
  const rows = db.prepare(`
    SELECT
      dh.*,
      u.HoTen AS TenNguoiMua,
      u.Email AS EmailNguoiMua,
      (SELECT COALESCE(SUM(SoLuong), 0) FROM ChiTietDonHang WHERE MaDonHang = dh.MaDonHang) AS TongSoVe,
      (
        SELECT c.TenChuongTrinh
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS TenChuongTrinh
    FROM DonHang dh
    JOIN NguoiMuaVe u ON u.MaNguoiMua = dh.MaNguoiMua
    ORDER BY datetime(dh.NgayDat) DESC, dh.MaDonHang DESC
  `).all();
  res.json(rows);
});

app.get('/api/admin/tickets-by-order', (req, res) => {
  const rows = db.prepare(`
    SELECT
      dh.MaDonHang,
      dh.MaDonHangCode,
      dh.TongTien,
      dh.TrangThai,
      dh.NgayDat,
      u.HoTen AS TenNguoiMua,
      u.Email AS EmailNguoiMua,
      COUNT(v.MaVe) AS SoLuongVe,
      (
        SELECT c.TenChuongTrinh
        FROM ChiTietDonHang ct
        JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = ct.MaLoaiCho
        JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
        JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
        WHERE ct.MaDonHang = dh.MaDonHang
        LIMIT 1
      ) AS TenChuongTrinh
    FROM DonHang dh
    JOIN NguoiMuaVe u ON u.MaNguoiMua = dh.MaNguoiMua
    LEFT JOIN VeDienTu v ON v.MaDonHang = dh.MaDonHang
    WHERE dh.TrangThai IN ('DaThanhToan', 'HoanThanh')
    GROUP BY dh.MaDonHang
    ORDER BY datetime(dh.NgayDat) DESC
  `).all();
  res.json(rows);
});

app.get('/api/admin/tickets/:orderId', async (req, res) => {
  try {
    const order = db.prepare(`
      SELECT dh.*, u.HoTen, u.Email
      FROM DonHang dh
      JOIN NguoiMuaVe u ON u.MaNguoiMua = dh.MaNguoiMua
      WHERE dh.MaDonHang = ? AND dh.TrangThai IN ('DaThanhToan', 'HoanThanh')
    `).get(req.params.orderId);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng đã thanh toán.' });
    }

    const tickets = db.prepare(`
      SELECT v.*, lc.TenLoaiCho, lc.GiaVe, c.TenChuongTrinh
      FROM VeDienTu v
      JOIN LoaiChoNgoi lc ON lc.MaLoaiCho = v.MaLoaiCho
      JOIN SoDoChoNgoi sd ON sd.MaSoDo = lc.MaSoDo
      JOIN ChuongTrinh c ON c.MaChuongTrinh = sd.MaChuongTrinh
      WHERE v.MaDonHang = ?
      ORDER BY v.MaVe ASC
    `).all(req.params.orderId);

    const enriched = await Promise.all(
      tickets.map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(t.MaTokenQR, { width: 180, margin: 1 })
      }))
    );

    res.json({ success: true, order, tickets: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`FESTICKET server running at http://localhost:${PORT}`);
  });
}

module.exports = {
  app,
  isValidEmail,
  saveBase64Image,
  slugify,
  runTransaction
};
