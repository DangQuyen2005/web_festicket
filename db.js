const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = process.env.FESTICKET_DB_PATH || path.join(DATA_DIR, 'festicket.db');
const db = new DatabaseSync(DB_PATH);

// Enable foreign keys
db.exec('PRAGMA foreign_keys = ON;');

function normalizeVietnamese(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

// Register custom SQLite function for Vietnamese accent-insensitive search (CN-07)
db.function('NORM_VI', (val) => normalizeVietnamese(val));

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS NguoiMuaVe (
      MaNguoiMua INTEGER PRIMARY KEY AUTOINCREMENT,
      HoTen TEXT NOT NULL,
      Email TEXT NOT NULL UNIQUE,
      MatKhau TEXT NOT NULL,
      SoDienThoai TEXT DEFAULT '',
      NgaySinh TEXT DEFAULT '',
      GioiTinh TEXT DEFAULT '',
      TrangThaiXacThuc INTEGER DEFAULT 1,
      ResetToken TEXT DEFAULT NULL,
      ResetExpires INTEGER DEFAULT NULL,
      NgayTao TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS NguoiQuanLy (
      MaQuanLy INTEGER PRIMARY KEY AUTOINCREMENT,
      HoTen TEXT NOT NULL,
      Email TEXT NOT NULL UNIQUE,
      MatKhau TEXT NOT NULL,
      VaiTro TEXT NOT NULL DEFAULT 'Moderator',
      TrangThai INTEGER DEFAULT 1,
      NgayTao TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS LoaiChuongTrinh (
      MaLoai INTEGER PRIMARY KEY AUTOINCREMENT,
      TenLoai TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS ChuongTrinh (
      MaChuongTrinh INTEGER PRIMARY KEY AUTOINCREMENT,
      TenChuongTrinh TEXT NOT NULL,
      Slug TEXT,
      MoTa TEXT DEFAULT '',
      NgayGioBatDau TEXT NOT NULL,
      NgayGioKetThuc TEXT DEFAULT '',
      DiaDiem TEXT NOT NULL,
      Poster TEXT DEFAULT '',
      AnhBia TEXT DEFAULT '',
      MaLoai INTEGER,
      DonViToChuc TEXT DEFAULT '',
      MoTaDonViToChuc TEXT DEFAULT '',
      NguoiTaoChuongTrinhID INTEGER DEFAULT NULL,
      TrangThai TEXT NOT NULL DEFAULT 'ChoDuyet',
      NgayTao TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (MaLoai) REFERENCES LoaiChuongTrinh(MaLoai),
      FOREIGN KEY (NguoiTaoChuongTrinhID) REFERENCES NguoiMuaVe(MaNguoiMua) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS SoDoChoNgoi (
      MaSoDo INTEGER PRIMARY KEY AUTOINCREMENT,
      MaChuongTrinh INTEGER NOT NULL,
      TenSoDo TEXT NOT NULL DEFAULT 'Sơ đồ mặc định',
      MoTa TEXT DEFAULT '',
      FOREIGN KEY (MaChuongTrinh) REFERENCES ChuongTrinh(MaChuongTrinh) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS LoaiChoNgoi (
      MaLoaiCho INTEGER PRIMARY KEY AUTOINCREMENT,
      MaSoDo INTEGER NOT NULL,
      TenLoaiCho TEXT NOT NULL,
      GiaVe REAL NOT NULL,
      SoLuongCho INTEGER NOT NULL DEFAULT 100,
      MaxPerUser INTEGER NOT NULL DEFAULT 5,
      MoTa TEXT DEFAULT '',
      MauSac TEXT DEFAULT '#2DC275',
      FOREIGN KEY (MaSoDo) REFERENCES SoDoChoNgoi(MaSoDo) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS DonHang (
      MaDonHang INTEGER PRIMARY KEY AUTOINCREMENT,
      MaDonHangCode TEXT NOT NULL UNIQUE,
      MaNguoiMua INTEGER NOT NULL,
      TongTien REAL NOT NULL DEFAULT 0,
      TrangThai TEXT NOT NULL DEFAULT 'ChoThanhToan',
      NgayDat TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (MaNguoiMua) REFERENCES NguoiMuaVe(MaNguoiMua)
    );

    CREATE TABLE IF NOT EXISTS ChiTietDonHang (
      MaChiTiet INTEGER PRIMARY KEY AUTOINCREMENT,
      MaDonHang INTEGER NOT NULL,
      MaLoaiCho INTEGER NOT NULL,
      SoLuong INTEGER NOT NULL,
      DonGia REAL NOT NULL,
      ThanhTien REAL NOT NULL,
      FOREIGN KEY (MaDonHang) REFERENCES DonHang(MaDonHang),
      FOREIGN KEY (MaLoaiCho) REFERENCES LoaiChoNgoi(MaLoaiCho)
    );

    CREATE TABLE IF NOT EXISTS VeDienTu (
      MaVe INTEGER PRIMARY KEY AUTOINCREMENT,
      MaChiTiet INTEGER NOT NULL,
      MaDonHang INTEGER NOT NULL,
      MaLoaiCho INTEGER NOT NULL,
      MaTokenQR TEXT NOT NULL UNIQUE,
      TrangThaiSuDung TEXT NOT NULL DEFAULT 'ChuaSuDung',
      NgayTao TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (MaChiTiet) REFERENCES ChiTietDonHang(MaChiTiet),
      FOREIGN KEY (MaDonHang) REFERENCES DonHang(MaDonHang),
      FOREIGN KEY (MaLoaiCho) REFERENCES LoaiChoNgoi(MaLoaiCho)
    );

    CREATE TABLE IF NOT EXISTS PhuongThucThanhToan (
      MaPhuongThuc INTEGER PRIMARY KEY AUTOINCREMENT,
      TenPhuongThuc TEXT NOT NULL,
      Code TEXT NOT NULL UNIQUE,
      MoTa TEXT DEFAULT '',
      TrangThai INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS ThanhToan (
      MaThanhToan INTEGER PRIMARY KEY AUTOINCREMENT,
      MaDonHang INTEGER NOT NULL,
      MaPhuongThuc INTEGER NOT NULL,
      MaGiaoDich TEXT NOT NULL,
      SoTien REAL NOT NULL,
      TrangThai TEXT NOT NULL DEFAULT 'ChoXuLy',
      NgayThanhToan TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (MaDonHang) REFERENCES DonHang(MaDonHang) ON DELETE CASCADE,
      FOREIGN KEY (MaPhuongThuc) REFERENCES PhuongThucThanhToan(MaPhuongThuc)
    );
  `);
}

function ensureSvgPosters() {
  const imgDir = path.join(__dirname, 'public', 'trangchu', 'images');
  if (!fs.existsSync(imgDir)) {
    fs.mkdirSync(imgDir, { recursive: true });
  }

  const posters = [
    {
      file: 'event-1.svg',
      c1: '#1a0b2e',
      c2: '#e11d48',
      badge: 'NHẠC SỐNG • LIVE CONCERT',
      title: 'ĐÊM NHẠC ÁNH SÁNG 2026',
      sub: 'Sân vận động Mỹ Đình • Hà Nội',
      accent: '#fbbf24'
    },
    {
      file: 'event-2.svg',
      c1: '#062c30',
      c2: '#10b981',
      badge: 'FESTIVAL • TP.HCM',
      title: 'SAIGON SOUNDWAVE FEST',
      sub: 'Công viên Bờ sông Thủ Đức • TP.HCM',
      accent: '#34d399'
    },
    {
      file: 'event-3.svg',
      c1: '#2e1065',
      c2: '#7c3aed',
      badge: 'SÂN KHẤU & NGHỆ THUẬT',
      title: 'KỊCH ĐƯƠNG ĐẠI: MIỀN KÝ ỨC',
      sub: 'Nhà hát Thành phố • Hồ Chí Minh',
      accent: '#c084fc'
    },
    {
      file: 'event-4.svg',
      c1: '#0f172a',
      c2: '#0284c7',
      badge: 'HỘI THẢO & CÔNG NGHỆ',
      title: 'VIETNAM AI & TECH SUMMIT',
      sub: 'GEM Center • Quận 1, TP.HCM',
      accent: '#38bdf8'
    },
    {
      file: 'event-5.svg',
      c1: '#3b0764',
      c2: '#db2777',
      badge: 'THỂ THAO • MARATHON',
      title: 'ĐÀ NẴNG NIGHT RUN 2027',
      sub: 'Công viên Biển Đông • Đà Nẵng',
      accent: '#f472b6'
    },
    {
      file: 'event-6.svg',
      c1: '#1e293b',
      c2: '#d97706',
      badge: 'NHẠC ACOUSTIC • ĐÀ LẠT',
      title: 'MÂY LANG THANG: ĐÔNG ẤM',
      sub: 'Đồi Mây Đà Lạt • Lâm Đồng',
      accent: '#fcd34d'
    },
    {
      file: 'event-7.svg',
      c1: '#064e3b',
      c2: '#059669',
      badge: 'LỄ HỘI ẨM THỰC & ÂM NHẠC',
      title: 'HỘI CHỢ MÙA XUÂN 2027',
      sub: 'Phú Mỹ Hưng • Quận 7, HCM',
      accent: '#a7f3d0'
    },
    {
      file: 'event-8.svg',
      c1: '#312e81',
      c2: '#4f46e5',
      badge: 'CHỜ DUYỆT • WORKSHOP',
      title: 'DESIGN SYSTEM MASTERCLASS',
      sub: 'Toong Co-working • Hồ Chí Minh',
      accent: '#818cf8'
    }
  ];

  for (const p of posters) {
    const filePath = path.join(imgDir, p.file);
    if (!fs.existsSync(filePath)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.c1}"/>
      <stop offset="100%" stop-color="${p.c2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="78%" cy="30%" r="55%">
      <stop offset="0%" stop-color="${p.accent}" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="${p.c1}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <circle cx="960" cy="180" r="210" fill="none" stroke="${p.accent}" stroke-opacity="0.22" stroke-width="2"/>
  <circle cx="960" cy="180" r="145" fill="none" stroke="${p.accent}" stroke-opacity="0.35" stroke-width="2"/>
  <circle cx="150" cy="540" r="180" fill="${p.accent}" fill-opacity="0.08"/>
  <rect x="72" y="96" width="330" height="42" rx="21" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.28)"/>
  <text x="94" y="123" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700" fill="${p.accent}" letter-spacing="1.5">${p.badge}</text>
  <text x="72" y="295" font-family="Segoe UI, Arial, sans-serif" font-size="56" font-weight="800" fill="#ffffff">${p.title}</text>
  <text x="72" y="365" font-family="Segoe UI, Arial, sans-serif" font-size="26" font-weight="500" fill="rgba(255,255,255,0.85)">${p.sub}</text>
  <rect x="72" y="430" width="210" height="54" rx="12" fill="${p.accent}"/>
  <text x="177" y="464" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="800" fill="#0f172a">FESTICKET LIVE</text>
</svg>`;
      fs.writeFileSync(filePath, svg, 'utf8');
    }
  }
}

function seedDatabase() {
  ensureSvgPosters();

  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM NguoiMuaVe').get();
  if (existingUsers.cnt > 0) {
    return;
  }

  const hash123456 = bcrypt.hashSync('123456', 10);
  const hashAdmin = bcrypt.hashSync('admin123', 10);
  const hashStaff = bcrypt.hashSync('staff123', 10);

  // 1. Admin / Moderator accounts
  db.prepare(`
    INSERT INTO NguoiQuanLy (HoTen, Email, MatKhau, VaiTro, TrangThai)
    VALUES (?, ?, ?, ?, ?)
  `).run('Quản trị viên Festicket', 'admin@festicket.vn', hashAdmin, 'Moderator', 1);

  db.prepare(`
    INSERT INTO NguoiQuanLy (HoTen, Email, MatKhau, VaiTro, TrangThai)
    VALUES (?, ?, ?, ?, ?)
  `).run('Nhân viên Kiểm duyệt', 'staff@festicket.vn', hashStaff, 'Staff', 1);

  // 2. Buyers / Organizers
  const insertUser = db.prepare(`
    INSERT INTO NguoiMuaVe (HoTen, Email, MatKhau, SoDienThoai, NgaySinh, GioiTinh, TrangThaiXacThuc, NgayTao)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const u1 = insertUser.run('Nguyễn Minh Anh', 'user@festicket.vn', hash123456, '+84901234567', '1998-05-14', 'Nữ', '2026-11-15 09:30:00').lastInsertRowid;
  const u2 = insertUser.run('Trần Hoàng Nam', 'organizer@festicket.vn', hash123456, '+84912345678', '1994-10-22', 'Nam', '2026-11-18 14:20:00').lastInsertRowid;
  const u3 = insertUser.run('Lê Bảo Ngọc', 'baongoc@festicket.vn', hash123456, '+84987654321', '2000-02-08', 'Nữ', '2026-12-02 11:05:00').lastInsertRowid;
  const u4 = insertUser.run('Phạm Đức Thịnh', 'thinhpham@festicket.vn', hash123456, '+84933221100', '1996-08-19', 'Nam', '2026-12-07 16:45:00').lastInsertRowid;

  // 3. Categories
  const insertCat = db.prepare('INSERT INTO LoaiChuongTrinh (TenLoai) VALUES (?)');
  const catMusic = insertCat.run('Nhạc sống').lastInsertRowid;
  const catStage = insertCat.run('Sân khấu & Nghệ thuật').lastInsertRowid;
  const catSport = insertCat.run('Thể thao').lastInsertRowid;
  const catWorkshop = insertCat.run('Hội thảo & Workshop').lastInsertRowid;
  const catFestival = insertCat.run('Lễ hội & Giải trí').lastInsertRowid;

  // 4. Payment Methods
  const insertPM = db.prepare('INSERT INTO PhuongThucThanhToan (TenPhuongThuc, Code, MoTa, TrangThai) VALUES (?, ?, ?, 1)');
  const pmVietQR = insertPM.run('Chuyển khoản ngân hàng (VietQR)', 'vietqr', 'Quét mã QR ngân hàng 24/7, xác nhận nhanh chóng').lastInsertRowid;
  const pmMomo = insertPM.run('Ví điện tử MoMo', 'momo', 'Thanh toán qua ứng dụng MoMo').lastInsertRowid;
  const pmNapas = insertPM.run('Thẻ ATM nội địa / NAPAS', 'napas', 'Hỗ trợ hơn 40 ngân hàng nội địa').lastInsertRowid;
  const pmCard = insertPM.run('Thẻ quốc tế Visa / Mastercard', 'card', 'Thanh toán an toàn qua cổng thẻ quốc tế').lastInsertRowid;

  // 5. Events + Seating Charts + Ticket Tiers
  const eventsData = [
    {
      ten: 'Đêm Nhạc Ánh Sáng 2026 - Light Up The Night',
      slug: 'dem-nhac-anh-sang-2026',
      moTa: 'Đại nhạc hội âm thanh ánh sáng quy mô lớn nhất cuối năm 2026 tại Hà Nội, quy tụ dàn nghệ sĩ hàng đầu V-Pop và DJ quốc tế với hệ thống sân khấu 360 độ.',
      batDau: '2026-12-28 19:30:00',
      ketThuc: '2026-12-28 23:30:00',
      diaDiem: 'Sân vận động Quốc gia Mỹ Đình, Nam Từ Liêm, Hà Nội',
      poster: '/trangchu/images/event-1.svg',
      anhBia: '/trangchu/images/event-1.svg',
      maLoai: catMusic,
      donVi: 'Horizon Live Entertainment',
      moTaDonVi: 'Đơn vị tổ chức các lễ hội âm nhạc quy mô sân vận động hàng đầu Việt Nam.',
      nguoiTao: u2,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'GA Standing (Khu vực đứng)', gia: 650000, sl: 500, max: 6, moTa: 'Khu vực đứng tự do gần sân khấu phụ', mau: '#10b981' },
        { ten: 'CAT 1 - Khán đài A', gia: 1250000, sl: 300, max: 6, moTa: 'Ghế ngồi có mái che, tầm nhìn thẳng sân khấu chính', mau: '#3b82f6' },
        { ten: 'SVIP Lounge', gia: 2800000, sl: 100, max: 4, moTa: 'Khu vực VIP gần sân khấu, kèm đồ uống chào mừng & lối đi riêng', mau: '#f59e0b' }
      ]
    },
    {
      ten: 'Saigon Soundwave Fest 2026',
      slug: 'saigon-soundwave-fest-2026',
      moTa: 'Lễ hội âm nhạc ngoài trời bên bờ sông Sài Gòn với 12 tiếng biểu diễn liên tục, khu ẩm thực đường phố và không gian nghệ thuật tương tác.',
      batDau: '2026-12-24 16:00:00',
      ketThuc: '2026-12-24 23:59:00',
      diaDiem: 'Công viên Bờ sông Thủ Đức, TP.HCM',
      poster: '/trangchu/images/event-2.svg',
      anhBia: '/trangchu/images/event-2.svg',
      maLoai: catMusic,
      donVi: 'Saigon Vibe Production',
      moTaDonVi: 'Tổ chức các sự kiện âm nhạc trẻ trung và sáng tạo tại TP. Hồ Chí Minh.',
      nguoiTao: u2,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'Early Bird', gia: 490000, sl: 400, max: 5, moTa: 'Vé ưu đãi khu vực phổ thông', mau: '#2DC275' },
        { ten: 'Standard Zone', gia: 850000, sl: 400, max: 6, moTa: 'Vé tiêu chuẩn kèm vòng tay check-in phát sáng', mau: '#06b6d4' },
        { ten: 'VIP Skydeck', gia: 1950000, sl: 120, max: 4, moTa: 'Đài quan sát trên cao view toàn cảnh sân khấu và sông Sài Gòn', mau: '#ec4899' }
      ]
    },
    {
      ten: 'Kịch Đương Đại: Miền Ký Ức',
      slug: 'kich-duong-dai-mien-ky-uc',
      moTa: 'Vở kịch kết hợp nghệ thuật thị giác mapping 3D kể câu chuyện về Sài Gòn qua ba thế hệ, mang đến trải nghiệm sân khấu giàu cảm xúc.',
      batDau: '2027-01-10 20:00:00',
      ketThuc: '2027-01-10 22:15:00',
      diaDiem: 'Nhà hát Thành phố, Quận 1, Hồ Chí Minh',
      poster: '/trangchu/images/event-3.svg',
      anhBia: '/trangchu/images/event-3.svg',
      maLoai: catStage,
      donVi: 'Sân khấu Kịch Nghệ Thuật Mới',
      moTaDonVi: 'Quy tụ các đạo diễn và diễn viên sân khấu gạo cội cùng thế hệ nghệ sĩ trẻ.',
      nguoiTao: u2,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'Lầu 2 - Phổ thông', gia: 350000, sl: 150, max: 6, moTa: 'Ghế tầng 2 toàn cảnh khán phòng', mau: '#8b5cf6' },
        { ten: 'Tầng Trệt - Hạng B', gia: 600000, sl: 180, max: 6, moTa: 'Khu vực tầng trệt âm thanh chuẩn', mau: '#6366f1' },
        { ten: 'Tầng Trệt - Hạng Vàng', gia: 1100000, sl: 80, max: 4, moTa: '5 hàng ghế đầu trung tâm kèm sách chương trình', mau: '#f59e0b' }
      ]
    },
    {
      ten: 'Vietnam AI & Tech Summit 2027',
      slug: 'vietnam-ai-tech-summit-2027',
      moTa: 'Hội nghị công nghệ thường niên dành cho kỹ sư phần mềm, nhà sáng lập startup và lãnh đạo sản phẩm với hơn 30 diễn giả từ các tập đoàn công nghệ lớn.',
      batDau: '2027-01-18 08:30:00',
      ketThuc: '2027-01-18 17:30:00',
      diaDiem: 'GEM Center, 08 Nguyễn Bỉnh Khiêm, Quận 1, TP.HCM',
      poster: '/trangchu/images/event-4.svg',
      anhBia: '/trangchu/images/event-4.svg',
      maLoai: catWorkshop,
      donVi: 'TechViet Alliance',
      moTaDonVi: 'Cộng đồng kết nối chuyên gia công nghệ và đổi mới sáng tạo.',
      nguoiTao: u2,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'Developer Pass', gia: 450000, sl: 350, max: 5, moTa: 'Tham dự tất cả phiên hội thảo & khu triển lãm công nghệ', mau: '#0ea5e9' },
        { ten: 'Business & Networking Pass', gia: 1490000, sl: 120, max: 4, moTa: 'Kèm tiệc trưa kết nối B2B & tài liệu hội nghị', mau: '#2563eb' }
      ]
    },
    {
      ten: 'Đà Nẵng Night Run 2027',
      slug: 'da-nang-night-run-2027',
      moTa: 'Giải chạy đêm ven biển Mỹ Khê và cầu Rồng rực rỡ ánh đèn. Các cự ly 5KM, 10KM và 21KM dành cho mọi đối tượng yêu thích thể thao.',
      batDau: '2027-02-06 18:00:00',
      ketThuc: '2027-02-06 23:00:00',
      diaDiem: 'Công viên Biển Đông, Sơn Trà, Đà Nẵng',
      poster: '/trangchu/images/event-5.svg',
      anhBia: '/trangchu/images/event-5.svg',
      maLoai: catSport,
      donVi: 'Central Sports Club',
      moTaDonVi: 'Ban tổ chức các giải chạy phong trào và chuyên nghiệp miền Trung.',
      nguoiTao: u2,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'Cự ly 5KM Fun Run', gia: 390000, sl: 600, max: 8, moTa: 'Bao gồm Race-kit, áo chạy và huy chương hoàn thành', mau: '#ec4899' },
        { ten: 'Cự ly 10KM Challenge', gia: 590000, sl: 500, max: 6, moTa: 'Bao gồm Race-kit, chip tính giờ điện tử và huy chương', mau: '#f43f5e' },
        { ten: 'Cự ly 21KM Half Marathon', gia: 1050000, sl: 300, max: 4, moTa: 'Race-kit cao cấp, áo Finisher và dịch vụ phục hồi sau chạy', mau: '#e11d48' }
      ]
    },
    {
      ten: 'Mây Lang Thang: Đêm Nhạc Đông Ấm Đà Lạt',
      slug: 'may-lang-thang-dong-am-da-lat',
      moTa: 'Không gian âm nhạc acoustic giữa rừng thông Đà Lạt se lạnh, thưởng thức trà nóng và những bản tình ca bất hủ.',
      batDau: '2026-12-20 17:30:00',
      ketThuc: '2026-12-20 21:00:00',
      diaDiem: 'Đồi Mây Đà Lạt, Phường 11, TP. Đà Lạt, Lâm Đồng',
      poster: '/trangchu/images/event-6.svg',
      anhBia: '/trangchu/images/event-6.svg',
      maLoai: catMusic,
      donVi: 'Mây Acoustic Studio',
      moTaDonVi: 'Chuỗi sân khấu âm nhạc ngoài trời giữa thiên nhiên Đà Lạt.',
      nguoiTao: u1,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'Khu Vườn Thông', gia: 550000, sl: 200, max: 6, moTa: 'Ghế gỗ ngoài trời kèm 1 phần nước ấm', mau: '#d97706' },
        { ten: 'Khu Sân Khấu Chính', gia: 1200000, sl: 100, max: 4, moTa: 'Hàng ghế gần nghệ sĩ nhất kèm set trà bánh', mau: '#b45309' }
      ]
    },
    {
      ten: 'Lễ Hội Ẩm Thực & Âm Nhạc Mùa Xuân 2027',
      slug: 'le-hoi-am-thuc-am-nhac-2027',
      moTa: 'Hơn 80 gian hàng ẩm thực ba miền, trình diễn lân sư rồng và sân khấu DJ sôi động chào năm mới.',
      batDau: '2027-01-25 10:00:00',
      ketThuc: '2027-01-25 22:00:00',
      diaDiem: 'Khu đô thị Phú Mỹ Hưng, Quận 7, HCM',
      poster: '/trangchu/images/event-7.svg',
      anhBia: '/trangchu/images/event-7.svg',
      maLoai: catFestival,
      donVi: 'Saigon Vibe Production',
      moTaDonVi: 'Tổ chức sự kiện lễ hội văn hóa và giải trí.',
      nguoiTao: u2,
      trangThai: 'DangBan',
      tiers: [
        { ten: 'Vé vào cổng + Voucher 100K', gia: 250000, sl: 800, max: 10, moTa: 'Tham quan toàn bộ khu lễ hội và đổi món ăn', mau: '#10b981' },
        { ten: 'Combo Gia Đình (4 người)', gia: 880000, sl: 150, max: 3, moTa: '4 vé vào cổng + 4 phần quà lưu niệm', mau: '#059669' }
      ]
    },
    {
      ten: 'Design System Masterclass 2027',
      slug: 'design-system-masterclass-2027',
      moTa: 'Workshop thực chiến xây dựng hệ thống thiết kế từ Figma đến React & Design Tokens dành cho UI/UX Designer và Frontend Engineer.',
      batDau: '2027-02-14 09:00:00',
      ketThuc: '2027-02-14 17:00:00',
      diaDiem: 'Toong Co-working Space, Quận 3, Hồ Chí Minh',
      poster: '/trangchu/images/event-8.svg',
      anhBia: '/trangchu/images/event-8.svg',
      maLoai: catWorkshop,
      donVi: 'PixelCraft VN',
      moTaDonVi: 'Đào tạo chuyên sâu về thiết kế sản phẩm số.',
      nguoiTao: u2,
      trangThai: 'ChoDuyet',
      tiers: [
        { ten: 'Standard Seat', gia: 790000, sl: 60, max: 3, moTa: 'Tham gia toàn bộ workshop và nhận bộ Figma UI Kit', mau: '#6366f1' }
      ]
    },
    {
      ten: 'Hòa Nhạc Thu Hà Nội 2026 (Đã kết thúc)',
      slug: 'hoa-nhac-thu-ha-noi-2026',
      moTa: 'Đêm nhạc giao hưởng thính phòng tôn vinh âm nhạc Việt Nam đương đại.',
      batDau: '2026-10-15 20:00:00',
      ketThuc: '2026-10-15 22:30:00',
      diaDiem: 'Nhà hát Lớn Hà Nội, Hoàn Kiếm, Hà Nội',
      poster: '/trangchu/images/event-3.svg',
      anhBia: '/trangchu/images/event-3.svg',
      maLoai: catStage,
      donVi: 'Hanoi Symphony',
      moTaDonVi: 'Dàn nhạc giao hưởng thính phòng Hà Nội.',
      nguoiTao: u2,
      trangThai: 'KetThuc',
      tiers: [
        { ten: 'Hạng Standard', gia: 500000, sl: 200, max: 4, moTa: 'Khu vực tiêu chuẩn', mau: '#64748b' },
        { ten: 'Hạng VIP', gia: 1500000, sl: 80, max: 4, moTa: 'Khu vực trung tâm', mau: '#eab308' }
      ]
    }
  ];

  const insertEvent = db.prepare(`
    INSERT INTO ChuongTrinh (TenChuongTrinh, Slug, MoTa, NgayGioBatDau, NgayGioKetThuc, DiaDiem, Poster, AnhBia, MaLoai, DonViToChuc, MoTaDonViToChuc, NguoiTaoChuongTrinhID, TrangThai)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSodo = db.prepare(`INSERT INTO SoDoChoNgoi (MaChuongTrinh, TenSoDo, MoTa) VALUES (?, ?, ?)`);
  const insertTier = db.prepare(`INSERT INTO LoaiChoNgoi (MaSoDo, TenLoaiCho, GiaVe, SoLuongCho, MaxPerUser, MoTa, MauSac) VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const createdTiers = [];
  for (const ev of eventsData) {
    const evId = insertEvent.run(
      ev.ten, ev.slug, ev.moTa, ev.batDau, ev.ketThuc, ev.diaDiem,
      ev.poster, ev.anhBia, ev.maLoai, ev.donVi, ev.moTaDonVi, ev.nguoiTao, ev.trangThai
    ).lastInsertRowid;

    const sdId = insertSodo.run(evId, 'Sơ đồ chính thức', 'Sơ đồ chỗ ngồi tiêu chuẩn của sự kiện').lastInsertRowid;
    for (const t of ev.tiers) {
      const tierId = insertTier.run(sdId, t.ten, t.gia, t.sl, t.max, t.moTa, t.mau).lastInsertRowid;
      createdTiers.push({ tierId, evId, gia: t.gia, ten: t.ten });
    }
  }

  // 6. Seed historical Orders, Tickets & Payments across last 30 days for rich Dashboard & My Tickets
  const insertOrder = db.prepare(`INSERT INTO DonHang (MaDonHangCode, MaNguoiMua, TongTien, TrangThai, NgayDat) VALUES (?, ?, ?, ?, ?)`);
  const insertDetail = db.prepare(`INSERT INTO ChiTietDonHang (MaDonHang, MaLoaiCho, SoLuong, DonGia, ThanhTien) VALUES (?, ?, ?, ?, ?)`);
  const insertTicket = db.prepare(`INSERT INTO VeDienTu (MaChiTiet, MaDonHang, MaLoaiCho, MaTokenQR, TrangThaiSuDung, NgayTao) VALUES (?, ?, ?, ?, ?, ?)`);
  const insertPayment = db.prepare(`INSERT INTO ThanhToan (MaDonHang, MaPhuongThuc, MaGiaoDich, SoTien, TrangThai, NgayThanhToan) VALUES (?, ?, ?, ?, ?, ?)`);

  const sampleOrders = [
    { code: 'ORD20261118', user: u1, tierIdx: 0, qty: 2, status: 'DaThanhToan', payStatus: 'ThanhCong', pm: pmVietQR, date: '2026-11-18 10:15:00' },
    { code: 'ORD20261122', user: u3, tierIdx: 2, qty: 1, status: 'DaThanhToan', payStatus: 'ThanhCong', pm: pmMomo, date: '2026-11-22 15:40:00' },
    { code: 'ORD20261127', user: u1, tierIdx: 3, qty: 2, status: 'DaThanhToan', payStatus: 'ThanhCong', pm: pmVietQR, date: '2026-11-27 19:20:00' },
    { code: 'ORD20261201', user: u4, tierIdx: 5, qty: 2, status: 'DaThanhToan', payStatus: 'ThanhCong', pm: pmCard, date: '2026-12-01 09:05:00' },
    { code: 'ORD20261203', user: u3, tierIdx: 8, qty: 1, status: 'DaThanhToan', payStatus: 'ThanhCong', pm: pmNapas, date: '2026-12-03 14:50:00' },
    { code: 'ORD20261205', user: u1, tierIdx: 10, qty: 2, status: 'ChoThanhToan', payStatus: 'ChoXuLy', pm: pmVietQR, date: '2026-12-05 20:10:00' },
    { code: 'ORD20261207', user: u4, tierIdx: 1, qty: 2, status: 'DaThanhToan', payStatus: 'ThanhCong', pm: pmMomo, date: '2026-12-07 11:30:00' },
    { code: 'ORD20261208', user: u1, tierIdx: 12, qty: 1, status: 'HoanThanh', payStatus: 'ThanhCong', pm: pmVietQR, date: '2026-12-08 17:00:00' },
    { code: 'ORD20261209', user: u3, tierIdx: 6, qty: 3, status: 'Huy', payStatus: 'ThatBai', pm: pmNapas, date: '2026-12-09 08:45:00' }
  ];

  sampleOrders.forEach((o, idx) => {
    const tier = createdTiers[o.tierIdx];
    const total = tier.gia * o.qty;
    const orderId = insertOrder.run(o.code, o.user, total, o.status, o.date).lastInsertRowid;
    const detailId = insertDetail.run(orderId, tier.tierId, o.qty, tier.gia, total).lastInsertRowid;

    for (let i = 1; i <= o.qty; i++) {
      const token = `FTK-${o.code}-${tier.tierId}-${i}-${100 + idx * 7 + i}`;
      insertTicket.run(detailId, orderId, tier.tierId, token, 'ChuaSuDung', o.date);
    }

    insertPayment.run(orderId, o.pm, `TXN${o.code.slice(3)}`, total, o.payStatus, o.date);
  });
}

initSchema();
seedDatabase();

module.exports = {
  db,
  normalizeVietnamese
};
