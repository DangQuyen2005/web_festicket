(function () {
  let eventInfo = null;
  let tiers = [];
  const quantities = {};

  function updateSummary() {
    const itemsEl = document.getElementById('summary-items');
    const qtyEl = document.getElementById('summary-qty');
    const totalEl = document.getElementById('summary-total');
    const continueBtn = document.getElementById('continue-btn');

    let totalQty = 0;
    let grandTotal = 0;
    const selectedLines = [];

    tiers.forEach((t) => {
      const q = quantities[t.MaLoaiCho] || 0;
      if (q > 0) {
        totalQty += q;
        grandTotal += q * Number(t.GiaVe);
        selectedLines.push(`
          <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:13.5px;">
            <span>${window.Festicket.escapeHtml(t.TenLoaiCho)} x <strong>${q}</strong></span>
            <span>${window.Festicket.formatCurrency(q * Number(t.GiaVe))}</span>
          </div>
        `);
      }
    });

    itemsEl.innerHTML = selectedLines.length
      ? selectedLines.join('')
      : '<span style="color:var(--text-muted);font-size:13.5px;">Chưa chọn vé nào</span>';
    qtyEl.textContent = `${totalQty} vé`;
    totalEl.textContent = window.Festicket.formatCurrency(grandTotal);
    continueBtn.disabled = totalQty === 0;
  }

  function changeQty(tierId, delta) {
    const tier = tiers.find((t) => t.MaLoaiCho === tierId);
    if (!tier) return;

    const current = quantities[tierId] || 0;
    const next = current + delta;
    if (next < 0) return;

    const maxPerUser = Number(tier.MaxPerUser || 5);
    const remaining = Number(tier.ConLai ?? tier.SoLuongCho);

    if (next > maxPerUser) {
      alert(`Bạn chỉ có thể mua tối đa ${maxPerUser} vé cho hạng "${tier.TenLoaiCho}".`);
      return;
    }
    if (next > remaining) {
      alert(`Hạng vé "${tier.TenLoaiCho}" chỉ còn ${remaining} vé.`);
      return;
    }

    quantities[tierId] = next;
    document.getElementById(`qty-${tierId}`).textContent = next;
    updateSummary();
  }

  async function init() {
    const id = new URLSearchParams(window.location.search).get('id');
    if (!id) {
      window.location.href = '/trangchu/trangchu1.html';
      return;
    }

    document.getElementById('back-link').href = `/chuongtrinh/chuongtrinh.html?id=${id}`;

    const [evRes, tRes] = await Promise.all([
      fetch(`/api/events/${encodeURIComponent(id)}`),
      fetch(`/api/events/${encodeURIComponent(id)}/tickets`)
    ]);
    eventInfo = await evRes.json();
    tiers = await tRes.json();

    if (!eventInfo) {
      alert('Không tìm thấy sự kiện.');
      window.location.href = '/trangchu/trangchu1.html';
      return;
    }

    document.getElementById('ev-subtitle').textContent = eventInfo.TenChuongTrinh;
    document.getElementById('summary-event-title').textContent = eventInfo.TenChuongTrinh;
    document.getElementById('summary-event-meta').innerHTML = `
      <div>📅 ${window.Festicket.formatDateTime(eventInfo.NgayGioBatDau)}</div>
      <div>📍 ${window.Festicket.escapeHtml(eventInfo.DiaDiem)}</div>
    `;

    const listEl = document.getElementById('ticket-tier-list');
    listEl.innerHTML = '';

    tiers.forEach((t) => {
      quantities[t.MaLoaiCho] = 0;
      const row = document.createElement('div');
      row.className = 'ticket-row';
      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;">
          <span style="width:10px;height:44px;border-radius:5px;background:${window.Festicket.escapeHtml(t.MauSac || '#2DC275')};flex-shrink:0;"></span>
          <div>
            <div style="font-weight:700;font-size:15.5px;">${window.Festicket.escapeHtml(t.TenLoaiCho)}</div>
            <div style="color:var(--primary);font-weight:800;font-size:14.5px;margin:2px 0;">${window.Festicket.formatCurrency(t.GiaVe)}</div>
            <div style="font-size:12.5px;color:var(--text-muted);">${window.Festicket.escapeHtml(t.MoTa || '')} • Còn ${t.ConLai} vé (Tối đa ${t.MaxPerUser}/người)</div>
          </div>
        </div>
        <div class="qty-box">
          <button type="button" class="qty-btn" data-action="minus" data-id="${t.MaLoaiCho}">-</button>
          <span class="qty-val" id="qty-${t.MaLoaiCho}">0</span>
          <button type="button" class="qty-btn" data-action="plus" data-id="${t.MaLoaiCho}">+</button>
        </div>
      `;
      listEl.appendChild(row);
    });

    listEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.qty-btn');
      if (!btn) return;
      const tierId = Number(btn.dataset.id);
      const delta = btn.dataset.action === 'plus' ? 1 : -1;
      changeQty(tierId, delta);
    });

    document.getElementById('continue-btn').addEventListener('click', () => {
      const currentUser = window.Festicket.getCurrentUser();
      if (!currentUser || !currentUser.id) {
        alert('Vui lòng đăng nhập để tiếp tục mua vé!');
        window.Festicket.openAuthModal('login');
        return;
      }

      const selectedTickets = [];
      let grandTotal = 0;
      tiers.forEach((t) => {
        const q = quantities[t.MaLoaiCho] || 0;
        if (q > 0) {
          selectedTickets.push({
            maLoaiCho: t.MaLoaiCho,
            tenLoaiCho: t.TenLoaiCho,
            soLuong: q,
            donGia: Number(t.GiaVe)
          });
          grandTotal += q * Number(t.GiaVe);
        }
      });

      if (selectedTickets.length === 0) return;

      sessionStorage.setItem('festicket_cart', JSON.stringify({
        event: {
          MaChuongTrinh: eventInfo.MaChuongTrinh,
          TenChuongTrinh: eventInfo.TenChuongTrinh,
          NgayGioBatDau: eventInfo.NgayGioBatDau,
          DiaDiem: eventInfo.DiaDiem,
          Poster: eventInfo.Poster
        },
        selectedTickets,
        grandTotal
      }));

      window.location.href = '/phuongthucthanhtoan/phuongthucthanhtoan.html';
    });

    updateSummary();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
