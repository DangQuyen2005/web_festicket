// CN-20: Tra cứu Vé điện tử (QR) của đơn hàng đã thanh toán
window.AdminQRCodes = (function () {
  async function load() {
    const container = document.getElementById('tab-qrcodes');
    const res = await fetch('/api/admin/tickets-by-order');
    const rows = await res.json();

    container.innerHTML = `
      <div style="margin-bottom:18px;">
        <h1 style="margin:0 0 4px;font-size:24px;">Vé đã mua &amp; Tra cứu Mã QR</h1>
        <p style="margin:0;color:var(--text-muted);font-size:13.5px;">Chỉ thống kê và tra cứu mã Token QR của các đơn hàng đã thanh toán thành công.</p>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Mã đơn</th>
              <th>Khách hàng</th>
              <th>Sự kiện</th>
              <th>Số vé QR</th>
              <th>Tổng tiền</th>
              <th>Chi tiết QR</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td><strong>${window.Festicket.escapeHtml(r.MaDonHangCode)}</strong></td>
                <td>
                  <div>${window.Festicket.escapeHtml(r.TenNguoiMua)}</div>
                  <div style="font-size:12px;color:var(--text-muted);">${window.Festicket.escapeHtml(r.EmailNguoiMua)}</div>
                </td>
                <td>${window.Festicket.escapeHtml(r.TenChuongTrinh || '-')}</td>
                <td><strong>${r.SoLuongVe} vé</strong></td>
                <td><strong style="color:var(--primary);">${window.Festicket.formatCurrency(r.TongTien)}</strong></td>
                <td>
                  <button type="button" class="btn btn-primary btn-sm aqr-view" data-id="${r.MaDonHang}">Xem danh sách QR</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có đơn hàng đã thanh toán nào.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.aqr-view').forEach((btn) => {
      btn.addEventListener('click', () => viewOrderTickets(btn.dataset.id));
    });
  }

  async function viewOrderTickets(orderId) {
    const res = await fetch(`/api/admin/tickets/${orderId}`);
    const data = await res.json();
    if (!res.ok) return alert(data.message);

    const html = `
      <div style="margin-bottom:12px;font-size:13.5px;color:var(--text-soft);">
        Đơn: <strong>${window.Festicket.escapeHtml(data.order.MaDonHangCode)}</strong> • Khách: <strong>${window.Festicket.escapeHtml(data.order.HoTen)}</strong>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;max-height:60vh;overflow-y:auto;">
        ${data.tickets.map((t, i) => `
          <div style="background:#fff;color:#0f172a;border-radius:12px;padding:12px;text-align:center;">
            <div style="font-size:12px;font-weight:700;color:#16a34a;">Vé #${i + 1} • ${window.Festicket.escapeHtml(t.TenLoaiCho)}</div>
            <img src="${t.qrDataUrl}" alt="QR" style="width:140px;height:140px;margin:8px auto;">
            <div style="font-family:monospace;font-size:11.5px;font-weight:700;background:#f1f5f9;padding:5px;border-radius:6px;word-break:break-all;">${window.Festicket.escapeHtml(t.MaTokenQR)}</div>
          </div>
        `).join('')}
      </div>
    `;
    window.AdminUI.openModal(`Danh sách vé QR - ${data.order.MaDonHangCode}`, html, '660px');
  }

  return { load };
})();
