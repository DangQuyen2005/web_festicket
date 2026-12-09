const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

const OUTBOX_PATH = path.join(__dirname, 'data', 'email-outbox.json');

let transporter;
const hasRealSmtp = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

if (hasRealSmtp) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
} else {
  // Local JSON transport fallback so Nodemailer works out-of-the-box without external SMTP
  transporter = nodemailer.createTransport({
    jsonTransport: true
  });
}

function recordOutbox(entry) {
  try {
    let list = [];
    if (fs.existsSync(OUTBOX_PATH)) {
      list = JSON.parse(fs.readFileSync(OUTBOX_PATH, 'utf8'));
    }
    list.unshift({
      ...entry,
      sentAt: new Date().toISOString()
    });
    fs.writeFileSync(OUTBOX_PATH, JSON.stringify(list.slice(0, 50), null, 2), 'utf8');
  } catch (err) {
    console.error('Outbox log error:', err.message);
  }
}

function getOutbox(email) {
  try {
    if (!fs.existsSync(OUTBOX_PATH)) return [];
    const list = JSON.parse(fs.readFileSync(OUTBOX_PATH, 'utf8'));
    if (!email) return list;
    return list.filter((item) => item.to && item.to.toLowerCase() === String(email).toLowerCase());
  } catch {
    return [];
  }
}

async function sendOtpEmail(toEmail, hoTen, otpCode) {
  const subject = '[FESTICKET] Mã OTP đặt lại mật khẩu của bạn';
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="color:#16a34a;margin-top:0;">FESTICKET - Xác minh đặt lại mật khẩu</h2>
      <p>Xin chào <strong>${hoTen || 'Quý khách'}</strong>,</p>
      <p>Bạn vừa yêu cầu đặt lại mật khẩu tài khoản Festicket. Mã OTP xác minh của bạn là:</p>
      <div style="font-size:32px;font-weight:800;letter-spacing:8px;text-align:center;background:#f0fdf4;color:#15803d;padding:16px;border-radius:10px;margin:18px 0;">
        ${otpCode}
      </div>
      <p style="color:#64748b;font-size:13px;">Mã OTP có hiệu lực trong vòng <strong>5 phút</strong> và chỉ sử dụng 1 lần.</p>
    </div>
  `;

  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM || '"Festicket Support" <no-reply@festicket.vn>',
    to: toEmail,
    subject,
    text: `Ma OTP dat lai mat khau Festicket cua ban la: ${otpCode} (hieu luc 5 phut).`,
    html
  });

  recordOutbox({ type: 'OTP', to: toEmail, subject, otpCode, previewText: `Mã OTP: ${otpCode}` });
  console.log(`[MAILER] Sent OTP to ${toEmail}: ${otpCode}`);
  return info;
}

async function sendPaymentSuccessEmail(toEmail, hoTen, orderInfo) {
  const subject = `[FESTICKET] Xác nhận thanh toán thành công đơn hàng ${orderInfo.MaDonHangCode}`;
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="color:#16a34a;margin-top:0;">Thanh toán thành công!</h2>
      <p>Xin chào <strong>${hoTen || 'Quý khách'}</strong>,</p>
      <p>Đơn hàng <strong>${orderInfo.MaDonHangCode}</strong> cho sự kiện <strong>${orderInfo.TenChuongTrinh || 'Sự kiện Festicket'}</strong> đã được xác nhận thanh toán thành công.</p>
      <ul>
        <li>Tổng tiền: <strong>${Number(orderInfo.TongTien || 0).toLocaleString('vi-VN')} đ</strong></li>
        <li>Số lượng vé điện tử: <strong>${orderInfo.SoVe || 1} vé</strong></li>
      </ul>
      <p>Vui lòng truy cập mục <strong>Vé của tôi</strong> trên website Festicket để xem mã QR check-in.</p>
    </div>
  `;

  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM || '"Festicket Tickets" <tickets@festicket.vn>',
    to: toEmail,
    subject,
    text: `Don hang ${orderInfo.MaDonHangCode} da thanh toan thanh cong. Vui long xem ma QR trong muc Ve cua toi.`,
    html
  });

  recordOutbox({
    type: 'PAYMENT_SUCCESS',
    to: toEmail,
    subject,
    orderCode: orderInfo.MaDonHangCode,
    previewText: `Đơn ${orderInfo.MaDonHangCode} đã được duyệt thanh toán (${Number(orderInfo.TongTien || 0).toLocaleString('vi-VN')} đ)`
  });
  console.log(`[MAILER] Sent payment confirmation to ${toEmail} for ${orderInfo.MaDonHangCode}`);
  return info;
}

module.exports = {
  sendOtpEmail,
  sendPaymentSuccessEmail,
  getOutbox,
  hasRealSmtp
};
