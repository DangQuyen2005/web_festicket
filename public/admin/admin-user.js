// CN-17: Quản lý Người mua vé
window.AdminUsers = (function () {
  let usersCache = [];

  async function load(search = '') {
    const container = document.getElementById('tab-users');
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    const res = await fetch('/api/admin/users' + qs);
    usersCache = await res.json();

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px;">
        <div>
          <h1 style="margin:0 0 4px;font-size:24px;">Quản lý Người mua vé</h1>
          <p style="margin:0;color:var(--text-muted);font-size:13.5px;">Xem, chỉnh sửa hoặc xóa tài khoản người dùng (Transaction xóa dây chuyền).</p>
        </div>
        <div style="display:flex;gap:8px;">
          <input type="text" id="au-search" class="form-control" placeholder="Tìm theo tên hoặc email..." value="${window.Festicket.escapeHtml(search)}" style="width:240px;">
          <button type="button" id="au-search-btn" class="btn btn-primary">Tìm</button>
        </div>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Họ tên</th>
              <th>Email</th>
              <th>Số điện thoại</th>
              <th>Ngày sinh</th>
              <th>Giới tính</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${usersCache.map((u) => `
              <tr>
                <td>#${u.MaNguoiMua}</td>
                <td><strong>${window.Festicket.escapeHtml(u.HoTen)}</strong></td>
                <td>${window.Festicket.escapeHtml(u.Email)}</td>
                <td>${window.Festicket.escapeHtml(u.SoDienThoai || '-')}</td>
                <td>${window.Festicket.escapeHtml(u.NgaySinh || '-')}</td>
                <td>${window.Festicket.escapeHtml(u.GioiTinh || '-')}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="btn btn-secondary btn-sm au-edit" data-id="${u.MaNguoiMua}">Sửa</button>
                  <button type="button" class="btn btn-danger btn-sm au-del" data-id="${u.MaNguoiMua}">Xóa</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">Không có người dùng nào.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById('au-search-btn').addEventListener('click', () => {
      load(document.getElementById('au-search').value.trim());
    });

    container.querySelectorAll('.au-edit').forEach((btn) => {
      btn.addEventListener('click', () => openEdit(Number(btn.dataset.id)));
    });
    container.querySelectorAll('.au-del').forEach((btn) => {
      btn.addEventListener('click', () => deleteUser(Number(btn.dataset.id)));
    });
  }

  function openEdit(id) {
    const u = usersCache.find((x) => x.MaNguoiMua === id);
    if (!u) return;
    window.AdminUI.openModal(`Chỉnh sửa người dùng #${id}`, `
      <form id="au-edit-form">
        <div class="form-group">
          <label>Họ tên</label>
          <input type="text" id="aue-name" class="form-control" value="${window.Festicket.escapeHtml(u.HoTen)}" required>
        </div>
        <div class="form-group">
          <label>Email</label>
          <input type="email" id="aue-email" class="form-control" value="${window.Festicket.escapeHtml(u.Email)}" required>
        </div>
        <div class="form-group">
          <label>Số điện thoại</label>
          <input type="text" id="aue-phone" class="form-control" value="${window.Festicket.escapeHtml(u.SoDienThoai || '')}">
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="form-group">
            <label>Ngày sinh</label>
            <input type="date" id="aue-dob" class="form-control" value="${window.Festicket.escapeHtml(u.NgaySinh || '')}">
          </div>
          <div class="form-group">
            <label>Giới tính</label>
            <select id="aue-gender" class="form-control">
              <option value="" ${!u.GioiTinh ? 'selected' : ''}>--</option>
              <option value="Nam" ${u.GioiTinh === 'Nam' ? 'selected' : ''}>Nam</option>
              <option value="Nữ" ${u.GioiTinh === 'Nữ' ? 'selected' : ''}>Nữ</option>
              <option value="Khác" ${u.GioiTinh === 'Khác' ? 'selected' : ''}>Khác</option>
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
          <button type="button" class="btn btn-secondary" onclick="window.AdminUI.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">Lưu thay đổi</button>
        </div>
      </form>
    `);

    document.getElementById('au-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await fetch(`/api/admin/users/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          HoTen: document.getElementById('aue-name').value.trim(),
          Email: document.getElementById('aue-email').value.trim(),
          SoDienThoai: document.getElementById('aue-phone').value.trim(),
          NgaySinh: document.getElementById('aue-dob').value,
          GioiTinh: document.getElementById('aue-gender').value
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.message);
      window.AdminUI.closeModal();
      load();
    });
  }

  async function deleteUser(id) {
    if (!confirm('Xóa người dùng sẽ xóa toàn bộ đơn hàng và vé điện tử liên quan. Tiếp tục?')) return;
    const res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) return alert(data.message);
    alert(data.message);
    load();
  }

  return { load };
})();
