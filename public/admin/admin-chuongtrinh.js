// CN-18: Quản lý Chương trình sự kiện (Admin)
window.AdminEvents = (function () {
  let eventsCache = [];
  let categoriesCache = [];

  function badge(status) {
    const map = {
      DangBan: ['DangBan (Đang bán)', 'badge-success'],
      ChoDuyet: ['ChoDuyet (Chờ duyệt)', 'badge-warning'],
      Nhap: ['Nhap (Nháp)', 'badge-muted'],
      KetThuc: ['KetThuc (Kết thúc)', 'badge-info']
    };
    const [lbl, cls] = map[status] || [status, 'badge-muted'];
    return `<span class="badge ${cls}">${lbl}</span>`;
  }

  async function load() {
    const container = document.getElementById('tab-events');
    const [evRes, catRes] = await Promise.all([
      fetch('/api/admin/events'),
      fetch('/api/categories')
    ]);
    eventsCache = await evRes.json();
    categoriesCache = await catRes.json();

    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px;">
        <div>
          <h1 style="margin:0 0 4px;font-size:24px;">Quản lý Chương trình sự kiện</h1>
          <p style="margin:0;color:var(--text-muted);font-size:13.5px;">Duyệt sự kiện từ ChoDuyet &rarr; DangBan, tạo nhanh hoặc chỉnh sửa thông tin.</p>
        </div>
        <button type="button" id="ae-quick-add" class="btn btn-primary">+ Tạo nhanh sự kiện</button>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Tên chương trình</th>
              <th>Thời gian</th>
              <th>Địa điểm</th>
              <th>Đã bán</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${eventsCache.map((ev) => `
              <tr>
                <td>#${ev.MaChuongTrinh}</td>
                <td>
                  <strong>${window.Festicket.escapeHtml(ev.TenChuongTrinh)}</strong>
                  <div style="font-size:12px;color:var(--text-muted);">${window.Festicket.escapeHtml(ev.TenLoai || '')} • ${window.Festicket.escapeHtml(ev.DonViToChuc || '')}</div>
                </td>
                <td>${window.Festicket.formatDateTime(ev.NgayGioBatDau)}</td>
                <td>${window.Festicket.escapeHtml(ev.DiaDiem)}</td>
                <td>${ev.VeDaBan || 0}</td>
                <td>${badge(ev.TrangThai)}</td>
                <td style="white-space:nowrap;">
                  ${ev.TrangThai === 'ChoDuyet' ? `<button type="button" class="btn btn-primary btn-sm ae-approve" data-id="${ev.MaChuongTrinh}">Duyệt bán</button>` : ''}
                  <button type="button" class="btn btn-secondary btn-sm ae-edit" data-id="${ev.MaChuongTrinh}">Sửa</button>
                  <button type="button" class="btn btn-danger btn-sm ae-del" data-id="${ev.MaChuongTrinh}">Xóa</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById('ae-quick-add').addEventListener('click', openQuickAdd);
    container.querySelectorAll('.ae-approve').forEach((b) => {
      b.addEventListener('click', () => approveEvent(Number(b.dataset.id)));
    });
    container.querySelectorAll('.ae-edit').forEach((b) => {
      b.addEventListener('click', () => openEdit(Number(b.dataset.id)));
    });
    container.querySelectorAll('.ae-del').forEach((b) => {
      b.addEventListener('click', () => deleteEvent(Number(b.dataset.id)));
    });
  }

  async function approveEvent(id) {
    const res = await fetch(`/api/admin/events/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ TrangThai: 'DangBan' })
    });
    const data = await res.json();
    if (!res.ok) return alert(data.message);
    load();
  }

  function openQuickAdd() {
    window.AdminUI.openModal('Tạo nhanh sự kiện cơ bản', `
      <form id="ae-add-form">
        <div class="form-group">
          <label>Tên chương trình *</label>
          <input type="text" id="aea-name" class="form-control" required>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="form-group">
            <label>Danh mục</label>
            <select id="aea-cat" class="form-control">
              ${categoriesCache.map((c) => `<option value="${c.MaLoai}">${window.Festicket.escapeHtml(c.TenLoai)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Thời gian bắt đầu *</label>
            <input type="datetime-local" id="aea-start" class="form-control" required>
          </div>
        </div>
        <div class="form-group">
          <label>Địa điểm *</label>
          <input type="text" id="aea-loc" class="form-control" required>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">
          <div class="form-group">
            <label>Giá vé mặc định</label>
            <input type="number" id="aea-price" class="form-control" value="500000">
          </div>
          <div class="form-group">
            <label>Số lượng vé</label>
            <input type="number" id="aea-qty" class="form-control" value="200">
          </div>
          <div class="form-group">
            <label>Trạng thái</label>
            <select id="aea-status" class="form-control">
              <option value="DangBan">DangBan</option>
              <option value="ChoDuyet">ChoDuyet</option>
              <option value="Nhap">Nhap</option>
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          <button type="button" class="btn btn-secondary" onclick="window.AdminUI.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">Tạo sự kiện</button>
        </div>
      </form>
    `);

    document.getElementById('ae-add-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await fetch('/api/admin/events/basic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          TenChuongTrinh: document.getElementById('aea-name').value.trim(),
          MaLoai: Number(document.getElementById('aea-cat').value),
          NgayGioBatDau: document.getElementById('aea-start').value.replace('T', ' ') + ':00',
          DiaDiem: document.getElementById('aea-loc').value.trim(),
          GiaVeCoBan: Number(document.getElementById('aea-price').value),
          SoLuongVe: Number(document.getElementById('aea-qty').value),
          TrangThai: document.getElementById('aea-status').value
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.message);
      window.AdminUI.closeModal();
      load();
    });
  }

  function openEdit(id) {
    const ev = eventsCache.find((x) => x.MaChuongTrinh === id);
    if (!ev) return;
    window.AdminUI.openModal(`Chỉnh sửa sự kiện #${id}`, `
      <form id="ae-edit-form">
        <div class="form-group">
          <label>Tên chương trình</label>
          <input type="text" id="aee-name" class="form-control" value="${window.Festicket.escapeHtml(ev.TenChuongTrinh)}" required>
        </div>
        <div class="form-group">
          <label>Địa điểm</label>
          <input type="text" id="aee-loc" class="form-control" value="${window.Festicket.escapeHtml(ev.DiaDiem)}" required>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="form-group">
            <label>Đơn vị tổ chức</label>
            <input type="text" id="aee-org" class="form-control" value="${window.Festicket.escapeHtml(ev.DonViToChuc || '')}">
          </div>
          <div class="form-group">
            <label>Trạng thái</label>
            <select id="aee-status" class="form-control">
              <option value="DangBan" ${ev.TrangThai === 'DangBan' ? 'selected' : ''}>DangBan</option>
              <option value="ChoDuyet" ${ev.TrangThai === 'ChoDuyet' ? 'selected' : ''}>ChoDuyet</option>
              <option value="Nhap" ${ev.TrangThai === 'Nhap' ? 'selected' : ''}>Nhap</option>
              <option value="KetThuc" ${ev.TrangThai === 'KetThuc' ? 'selected' : ''}>KetThuc</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label>Mô tả</label>
          <textarea id="aee-desc" class="form-control" rows="3">${window.Festicket.escapeHtml(ev.MoTa || '')}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          <button type="button" class="btn btn-secondary" onclick="window.AdminUI.closeModal()">Hủy</button>
          <button type="submit" class="btn btn-primary">Lưu thay đổi</button>
        </div>
      </form>
    `);

    document.getElementById('ae-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await fetch(`/api/admin/events/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          TenChuongTrinh: document.getElementById('aee-name').value.trim(),
          DiaDiem: document.getElementById('aee-loc').value.trim(),
          DonViToChuc: document.getElementById('aee-org').value.trim(),
          TrangThai: document.getElementById('aee-status').value,
          MoTa: document.getElementById('aee-desc').value.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) return alert(data.message);
      window.AdminUI.closeModal();
      load();
    });
  }

  async function deleteEvent(id) {
    if (!confirm('Xóa sự kiện này?')) return;
    const res = await fetch(`/api/admin/events/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) return alert(data.message);
    load();
  }

  return { load };
})();
