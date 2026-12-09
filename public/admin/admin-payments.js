// CN-19: Quản lý và Duyệt Thanh toán
window.AdminPayments = (function () {
  function payBadge(status) {
    const map = {
      ThanhCong: ['ThanhCong', 'badge-success'],
      ChoXuLy: ['ChoXuLy', 'badge-warning'],
      ThatBai: ['ThatBai', 'badge-danger']
    };
    const [lbl, cls] = map[status] || [status, 'badge-muted'];
    return `<span class="badge ${cls}">${lbl}</span>`;
  }

  async function load() {
    const container = document.getElementById('tab-payments');
    const res = await fetch('/api/admin/payments');
    const rows = await res.json();

    container.innerHTML = `
      <div style="margin-bottom:18px;">
        <h1 style="margin:0 0 4px;font-size:24px;">Quản lý và Duyệt Thanh toán</h1>
        <p style="margin:0;color:var(--text-muted);font-size:13.5px;">Duyệt giao dịch sẽ tự động đồng bộ trạng thái Đơn hàng và gửi email xác nhận vé cho khách.</p>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Mã GD</th>
              <th>Đơn hàng</th>
              <th>Khách hàng</th>
              <th>Phương thức</th>
              <th>Số tiền</th>
              <th>Trạng thái</th>
              <th>Duyệt trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((p) => `
              <tr>
                <td><strong>${window.Festicket.escapeHtml(p.MaGiaoDich)}</strong></td>
                <td>
                  <div><strong>${window.Festicket.escapeHtml(p.MaDonHangCode)}</strong></div>
                  <div style="font-size:12px;color:var(--text-muted);">Đơn: ${window.Festicket.escapeHtml(p.TrangThaiDonHang)}</div>
                </td>
                <td>
                  <div>${window.Festicket.escapeHtml(p.TenNguoiMua)}</div>
                  <div style="font-size:12px;color:var(--text-muted);">${window.Festicket.escapeHtml(p.EmailNguoiMua)}</div>
                </td>
                <td>${window.Festicket.escapeHtml(p.TenPhuongThuc)}</td>
                <td><strong style="color:var(--primary);">${window.Festicket.formatCurrency(p.SoTien)}</strong></td>
                <td>${payBadge(p.TrangThai)}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="btn btn-primary btn-sm ap-set" data-id="${p.MaThanhToan}" data-status="ThanhCong">Duyệt (ThanhCong)</button>
                  <button type="button" class="btn btn-danger btn-sm ap-set" data-id="${p.MaThanhToan}" data-status="ThatBai">Từ chối</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có giao dịch thanh toán nào.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.ap-set').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const status = btn.dataset.status;
        const resUpd = await fetch(`/api/admin/payments/${id}/status`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status })
        });
        const data = await resUpd.json();
        if (!resUpd.ok) return alert(data.message);
        alert(data.message);
        load();
      });
    });
  }

  return { load };
})();
