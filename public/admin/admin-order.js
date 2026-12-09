// CN-20: Quản lý Đơn hàng (Admin)
window.AdminOrders = (function () {
  function ordBadge(status) {
    const map = {
      DaThanhToan: ['DaThanhToan', 'badge-success'],
      HoanThanh: ['HoanThanh', 'badge-info'],
      ChoThanhToan: ['ChoThanhToan', 'badge-warning'],
      Huy: ['Huy', 'badge-danger']
    };
    const [lbl, cls] = map[status] || [status, 'badge-muted'];
    return `<span class="badge ${cls}">${lbl}</span>`;
  }

  async function load() {
    const container = document.getElementById('tab-orders');
    const res = await fetch('/api/orders/admin');
    const rows = await res.json();

    container.innerHTML = `
      <div style="margin-bottom:18px;">
        <h1 style="margin:0 0 4px;font-size:24px;">Quản lý Đơn hàng</h1>
        <p style="margin:0;color:var(--text-muted);font-size:13.5px;">Theo dõi toàn bộ đơn hàng trên hệ thống.</p>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Mã đơn</th>
              <th>Khách hàng</th>
              <th>Sự kiện</th>
              <th>Số vé</th>
              <th>Tổng tiền</th>
              <th>Trạng thái</th>
              <th>Ngày đặt</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((o) => `
              <tr>
                <td><strong>${window.Festicket.escapeHtml(o.MaDonHangCode)}</strong></td>
                <td>
                  <div>${window.Festicket.escapeHtml(o.TenNguoiMua)}</div>
                  <div style="font-size:12px;color:var(--text-muted);">${window.Festicket.escapeHtml(o.EmailNguoiMua)}</div>
                </td>
                <td>${window.Festicket.escapeHtml(o.TenChuongTrinh || '-')}</td>
                <td>${o.TongSoVe}</td>
                <td><strong style="color:var(--primary);">${window.Festicket.formatCurrency(o.TongTien)}</strong></td>
                <td>${ordBadge(o.TrangThai)}</td>
                <td>${window.Festicket.formatDateTime(o.NgayDat)}</td>
                <td>
                  <button type="button" class="btn btn-danger btn-sm ao-del" data-id="${o.MaDonHang}">Xóa đơn</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có đơn hàng nào.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.ao-del').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Xóa đơn hàng này và toàn bộ vé điện tử liên quan?')) return;
        const delRes = await fetch(`/api/orders/${btn.dataset.id}`, { method: 'DELETE' });
        const data = await delRes.json();
        if (!delRes.ok) return alert(data.message);
        load();
      });
    });
  }

  return { load };
})();
