(function () {
  const SESSION_KEY = 'currentUser';

  function getCurrentUser() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setCurrentUser(user) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(user));
  }

  // CN-01 Strict Email Validation
  function isValidEmailClient(email) {
    if (!email || typeof email !== 'string') return false;
    const trimmed = email.trim();
    if (trimmed.startsWith('.') || trimmed.endsWith('.') || trimmed.includes('..')) return false;
    const parts = trimmed.split('@');
    if (parts.length !== 2) return false;
    const [local, domain] = parts;
    if (!local || !domain) return false;
    if (local.startsWith('.') || local.endsWith('.')) return false;
    if (domain.startsWith('.') || domain.endsWith('.')) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
  }

  // CN-03: Logout handler
  function handleLogout() {
    if (!confirm('Bạn có chắc chắn muốn đăng xuất không?')) {
      return;
    }
    sessionStorage.removeItem(SESSION_KEY);
    renderAuthArea();
    window.location.href = '/trangchu/trangchu1.html';
  }

  function openAuthModal(defaultTab = 'login') {
    const backdrop = document.getElementById('ft-auth-modal');
    if (!backdrop) return;
    backdrop.classList.add('open');
    switchAuthTab(defaultTab);
  }

  function closeAuthModal() {
    const backdrop = document.getElementById('ft-auth-modal');
    if (backdrop) backdrop.classList.remove('open');
  }

  function switchAuthTab(tab) {
    const loginForm = document.getElementById('ft-login-form');
    const regForm = document.getElementById('ft-register-form');
    const btnLogin = document.getElementById('ft-tab-login');
    const btnReg = document.getElementById('ft-tab-register');
    const title = document.getElementById('ft-auth-modal-title');

    if (tab === 'register') {
      loginForm.style.display = 'none';
      regForm.style.display = 'block';
      btnLogin.classList.remove('active');
      btnReg.classList.add('active');
      title.textContent = 'Đăng ký tài khoản Festicket';
    } else {
      loginForm.style.display = 'block';
      regForm.style.display = 'none';
      btnLogin.classList.add('active');
      btnReg.classList.remove('active');
      title.textContent = 'Đăng nhập Festicket';
    }
  }

  function renderAuthArea() {
    const area = document.getElementById('ft-auth-area');
    if (!area) return;
    const user = getCurrentUser();

    if (!user) {
      area.innerHTML = `
        <button type="button" class="ft-auth-btn" id="ft-open-auth-btn">Đăng nhập | Đăng ký</button>
      `;
      document.getElementById('ft-open-auth-btn').addEventListener('click', () => openAuthModal('login'));
      return;
    }

    const initial = (user.hoTen || user.email || 'U').trim().charAt(0).toUpperCase();
    const adminItem = user.role === 'Moderator'
      ? `<a href="/admin/admin-trangchu.html">🛡️ Trang Quản Trị (Admin)</a>`
      : '';

    area.innerHTML = `
      <div class="ft-user-menu">
        <button type="button" class="ft-user-trigger" id="ft-user-trigger">
          <span class="ft-avatar">${initial}</span>
          <span>${escapeHtml(user.hoTen || user.email)}</span>
          <span style="font-size:11px;opacity:.7;">▼</span>
        </button>
        <div class="ft-dropdown" id="ft-user-dropdown">
          ${adminItem}
          <a href="/taikhoancuatoi/taikhoancuatoi.html">👤 Hồ sơ cá nhân</a>
          <a href="/vecuatoi/vecuatoi.html">🎟️ Vé của tôi</a>
          <a href="/sukiencuatoi/sukiencuatoi.html">📅 Sự kiện của tôi</a>
          <a href="/taochuongtrinh/taochuongtrinh.html">➕ Tạo sự kiện mới</a>
          <hr style="border:none;border-top:1px solid rgba(255,255,255,.08);margin:4px 0;">
          <button type="button" class="danger" id="ft-logout-btn">🚪 Đăng xuất</button>
        </div>
      </div>
    `;

    const trigger = document.getElementById('ft-user-trigger');
    const dropdown = document.getElementById('ft-user-dropdown');
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdown.classList.toggle('open');
    });
    document.addEventListener('click', () => dropdown.classList.remove('open'));
    document.getElementById('ft-logout-btn').addEventListener('click', handleLogout);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatCurrency(val) {
    return Number(val || 0).toLocaleString('vi-VN') + ' đ';
  }

  function formatDateTime(str) {
    if (!str) return '';
    const d = new Date(str.replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return str;
    return d.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }

  function injectHeaderAndModals() {
    const mount = document.getElementById('app-header');
    if (mount) {
      const urlParams = new URLSearchParams(window.location.search);
      const currentKeyword = urlParams.get('keyword') || '';

      mount.innerHTML = `
        <header class="ft-header">
          <div class="container ft-header-inner">
            <a href="/trangchu/trangchu1.html" class="ft-logo">
              <span class="ft-logo-badge">F</span>
              <span>FES<span class="accent">TICKET</span></span>
            </a>

            <form class="ft-search-bar" id="ft-header-search-form">
              <input type="text" id="ft-header-search-input" placeholder="Tìm sự kiện, nghệ sĩ, địa điểm..." value="${escapeHtml(currentKeyword)}">
              <button type="submit">Tìm kiếm</button>
            </form>

            <nav class="ft-nav-actions">
              <a href="/taochuongtrinh/taochuongtrinh.html" class="ft-nav-link outline">+ Tạo sự kiện</a>
              <a href="/vecuatoi/vecuatoi.html" class="ft-nav-link">Vé của tôi</a>
              <a href="/sukiencuatoi/sukiencuatoi.html" class="ft-nav-link">Sự kiện của tôi</a>
              <div id="ft-auth-area"></div>
            </nav>
          </div>
        </header>
      `;

      document.getElementById('ft-header-search-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const kw = document.getElementById('ft-header-search-input').value.trim();
        window.location.href = `/timkiem/timkiem.html${kw ? '?keyword=' + encodeURIComponent(kw) : ''}`;
      });
    }

    // Inject Auth Modal (CN-01 & CN-02)
    if (!document.getElementById('ft-auth-modal')) {
      const modalWrap = document.createElement('div');
      modalWrap.id = 'ft-auth-modal';
      modalWrap.className = 'ft-modal-backdrop';
      modalWrap.innerHTML = `
        <div class="ft-modal">
          <div class="ft-modal-header">
            <h3 id="ft-auth-modal-title" style="margin:0;font-size:17px;">Đăng nhập Festicket</h3>
            <button type="button" class="ft-modal-close" id="ft-auth-close">&times;</button>
          </div>
          <div class="ft-modal-body">
            <div class="ft-tabs">
              <button type="button" class="ft-tab-btn active" id="ft-tab-login">Đăng nhập</button>
              <button type="button" class="ft-tab-btn" id="ft-tab-register">Đăng ký</button>
            </div>

            <!-- Login Form (CN-02) -->
            <form id="ft-login-form">
              <div class="form-group">
                <label>Email</label>
                <input type="email" class="form-control" id="ft-login-email" placeholder="example@festicket.vn" required>
              </div>
              <div class="form-group">
                <label>Mật khẩu</label>
                <input type="password" class="form-control" id="ft-login-password" placeholder="Nhập mật khẩu" required>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                <a href="/quenmatkhau/datlaimatkhau.html" style="font-size:13px;color:var(--primary);font-weight:600;">Quên mật khẩu?</a>
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%;">Đăng nhập</button>

              <div style="margin-top:16px;padding:12px;border-radius:10px;background:var(--bg-surface);border:1px solid var(--border);font-size:12.5px;color:var(--text-muted);">
                <div style="font-weight:700;color:var(--text-soft);margin-bottom:6px;">Tài khoản trải nghiệm nhanh:</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-sm" id="ft-demo-user">User (user@festicket.vn)</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="ft-demo-admin">Admin (admin@festicket.vn)</button>
                </div>
              </div>
            </form>

            <!-- Register Form (CN-01) -->
            <form id="ft-register-form" style="display:none;" novalidate>
              <div class="form-group">
                <label>Họ và tên</label>
                <input type="text" class="form-control" id="ft-reg-name" placeholder="Nguyễn Văn A">
              </div>
              <div class="form-group">
                <label>Email</label>
                <input type="email" class="form-control" id="ft-reg-email" placeholder="email@domain.com">
              </div>
              <div class="form-group">
                <label>Mật khẩu (tối thiểu 6 ký tự)</label>
                <input type="password" class="form-control" id="ft-reg-password" placeholder="••••••">
              </div>
              <div class="form-group">
                <label>Xác nhận mật khẩu</label>
                <input type="password" class="form-control" id="ft-reg-confirm" placeholder="••••••">
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%;">Đăng ký</button>
            </form>
          </div>
        </div>
      `;
      document.body.appendChild(modalWrap);

      document.getElementById('ft-auth-close').addEventListener('click', closeAuthModal);
      modalWrap.addEventListener('click', (e) => {
        if (e.target === modalWrap) closeAuthModal();
      });
      document.getElementById('ft-tab-login').addEventListener('click', () => switchAuthTab('login'));
      document.getElementById('ft-tab-register').addEventListener('click', () => switchAuthTab('register'));

      document.getElementById('ft-demo-user').addEventListener('click', () => {
        document.getElementById('ft-login-email').value = 'user@festicket.vn';
        document.getElementById('ft-login-password').value = '123456';
      });
      document.getElementById('ft-demo-admin').addEventListener('click', () => {
        document.getElementById('ft-login-email').value = 'admin@festicket.vn';
        document.getElementById('ft-login-password').value = 'admin123';
      });

      // CN-01 Register handler
      document.getElementById('ft-register-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const hoTen = document.getElementById('ft-reg-name').value.trim();
        const email = document.getElementById('ft-reg-email').value.trim();
        const matKhau = document.getElementById('ft-reg-password').value;
        const xacNhanMatKhau = document.getElementById('ft-reg-confirm').value;

        if (!hoTen || !email || !matKhau || !xacNhanMatKhau) {
          alert('Vui lòng điền đầy đủ thông tin.');
          return;
        }
        if (!isValidEmailClient(email)) {
          alert('Email không hợp lệ');
          return;
        }
        if (matKhau.length < 6) {
          alert('Mật khẩu phải có ít nhất 6 ký tự.');
          return;
        }
        if (matKhau !== xacNhanMatKhau) {
          alert('Mật khẩu nhập lại không khớp!');
          return;
        }

        try {
          const res = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hoTen, email, matKhau, xacNhanMatKhau })
          });
          const data = await res.json();
          if (!res.ok) {
            alert(data.message || 'Đăng ký thất bại.');
            return;
          }
          alert('Đăng ký thành công! Vui lòng đăng nhập.');
          document.getElementById('ft-register-form').reset();
          document.getElementById('ft-login-email').value = email;
          switchAuthTab('login');
        } catch (err) {
          alert('Không thể kết nối máy chủ.');
        }
      });

      // CN-02 Login handler
      document.getElementById('ft-login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('ft-login-email').value.trim();
        const matKhau = document.getElementById('ft-login-password').value;

        try {
          const res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, matKhau })
          });
          const data = await res.json();
          if (!res.ok) {
            alert(data.message || 'Đăng nhập thất bại.');
            return;
          }
          setCurrentUser(data.user);
          closeAuthModal();
          renderAuthArea();

          if (data.user.role === 'Moderator') {
            window.location.href = '/admin/admin-trangchu.html';
          } else if (window.location.pathname.includes('/quenmatkhau/')) {
            window.location.href = '/trangchu/trangchu1.html';
          } else {
            window.location.reload();
          }
        } catch {
          alert('Không thể kết nối máy chủ.');
        }
      });
    }

    const footerMount = document.getElementById('app-footer');
    if (footerMount) {
      footerMount.innerHTML = `
        <footer class="ft-footer">
          <div class="container ft-footer-grid">
            <div>
              <h4>FESTICKET</h4>
              <p>Hệ thống đặt vé sự kiện và quản lý chương trình trực tuyến hàng đầu Việt Nam.</p>
            </div>
            <div>
              <h4>Dành cho khách hàng</h4>
              <div style="display:flex;flex-direction:column;gap:6px;">
                <a href="/trangchu/trangchu1.html">Trang chủ</a>
                <a href="/timkiem/timkiem.html">Tìm kiếm sự kiện</a>
                <a href="/vecuatoi/vecuatoi.html">Vé của tôi</a>
                <a href="/taikhoancuatoi/taikhoancuatoi.html">Tài khoản cá nhân</a>
              </div>
            </div>
            <div>
              <h4>Dành cho Nhà tổ chức</h4>
              <div style="display:flex;flex-direction:column;gap:6px;">
                <a href="/taochuongtrinh/taochuongtrinh.html">Tạo chương trình mới</a>
                <a href="/sukiencuatoi/sukiencuatoi.html">Quản lý sự kiện của tôi</a>
                <a href="/quenmatkhau/datlaimatkhau.html">Khôi phục mật khẩu OTP</a>
              </div>
            </div>
          </div>
        </footer>
      `;
    }

    renderAuthArea();
  }

  document.addEventListener('DOMContentLoaded', injectHeaderAndModals);

  window.Festicket = {
    getCurrentUser,
    setCurrentUser,
    handleLogout,
    openAuthModal,
    closeAuthModal,
    escapeHtml,
    formatCurrency,
    formatDateTime
  };
})();
