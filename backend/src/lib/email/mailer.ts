import nodemailer from "nodemailer";

function getTransporter() {
  const host = process.env.SMTP_HOST;
  if (!host) return null;

  return nodemailer.createTransport({
    host,
    port: Number.parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

const FROM = process.env.SMTP_FROM || "Router <noreply@router.app>";
const APP_URL = process.env.APP_URL || "http://localhost:5173";

export async function sendVerificationEmail(email: string, token: string) {
  const link = `${APP_URL}/VerifyEmail?token=${token}`;

  const transporter = getTransporter();
  if (!transporter) {
    console.log(`\n[EMAIL - VERIFY] To: ${email}\nLink: ${link}\n`);
    return;
  }

  await transporter.sendMail({
    from: FROM,
    to: email,
    subject: "אמת את כתובת האימייל שלך – Router",
    html: `
      <div dir="rtl" style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:12px">
        <h2 style="color:#0d9e6e">ברוך הבא ל-Router 🧭</h2>
        <p style="color:#374151">כדי להשלים את ההרשמה, לחץ על הכפתור למטה לאימות כתובת האימייל שלך:</p>
        <a href="${link}" style="display:inline-block;margin:16px 0;padding:14px 28px;background:#0d9e6e;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold;font-size:16px">
          אמת אימייל
        </a>
        <p style="color:#6b7280;font-size:13px">הקישור תקף ל-24 שעות. אם לא נרשמת, התעלם מאימייל זה.</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
        <p style="color:#9ca3af;font-size:12px">Router – גלה את ישראל</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(email: string, token: string) {
  const link = `${APP_URL}/ResetPassword?token=${token}`;

  const transporter = getTransporter();
  if (!transporter) {
    console.log(`\n[EMAIL - RESET] To: ${email}\nLink: ${link}\n`);
    return;
  }

  await transporter.sendMail({
    from: FROM,
    to: email,
    subject: "איפוס סיסמה – Router",
    html: `
      <div dir="rtl" style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:12px">
        <h2 style="color:#0f172a">איפוס סיסמה 🔐</h2>
        <p style="color:#374151">קיבלנו בקשה לאיפוס הסיסמה שלך. לחץ על הכפתור למטה כדי לבחור סיסמה חדשה:</p>
        <a href="${link}" style="display:inline-block;margin:16px 0;padding:14px 28px;background:#0f172a;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold;font-size:16px">
          איפוס סיסמה
        </a>
        <p style="color:#6b7280;font-size:13px">הקישור תקף לשעה אחת. אם לא ביקשת איפוס, התעלם מאימייל זה.</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
        <p style="color:#9ca3af;font-size:12px">Router – גלה את ישראל</p>
      </div>
    `,
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The user asked to hear when a plan is ready. `jobId` is ours (a uuid); the title is not. */
export async function sendPlanReadyEmail(email: string, jobId: string, title: string) {
  const link = `${process.env.FRONTEND_URL || APP_URL}/plan?id=${jobId}`;
  const transporter = getTransporter();
  if (!transporter) {
    console.log(`\n[EMAIL - PLAN READY] Link: ${link}\n`);
    return;
  }
  await transporter.sendMail({
    from: FROM,
    to: email,
    subject: "המסלול שלך מוכן – Router",
    html: `
      <div dir="rtl" style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:12px">
        <h2 style="color:#0d9e6e">המסלול שלך מוכן</h2>
        <p style="color:#374151">סיימנו לתכנן את "${escapeHtml(title)}". הוא מחכה לך באתר, עם השעות, הנסיעות והטיפים.</p>
        <a href="${link}" style="display:inline-block;margin:16px 0;padding:14px 28px;background:#047857;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold;font-size:16px">
          פתיחת המסלול
        </a>
        <p style="color:#6b7280;font-size:13px">קיבלת את המייל כי ביקשת הודעה כשהתכנון מסתיים. אפשר לבטל את זה במסך התכנון הבא.</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
        <p style="color:#9ca3af;font-size:12px">Router · routeril.com</p>
      </div>
    `,
  });
}

/** True when real email can be sent (SMTP configured). Without it links are only logged. */
export function canSendEmail(): boolean {
  return !!process.env.SMTP_HOST;
}

export async function sendEmailChangeEmail(newEmail: string, token: string) {
  const base = process.env.FRONTEND_URL || APP_URL;
  const link = `${base}/confirm-email?token=${encodeURIComponent(token)}`;

  const transporter = getTransporter();
  if (!transporter) {
    console.log(`\n[EMAIL - CHANGE] To: ${newEmail}\nLink: ${link}\n`);
    return;
  }

  await transporter.sendMail({
    from: FROM,
    to: newEmail,
    subject: "אישור כתובת אימייל חדשה – Router",
    html: `
      <div dir="rtl" style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:12px">
        <h2 style="color:#0d9e6e">אישור כתובת אימייל חדשה</h2>
        <p style="color:#374151">ביקשתם להחליף את כתובת האימייל של החשבון ב־Router לכתובת זו. לחצו על הכפתור כדי לאשר:</p>
        <a href="${link}" style="display:inline-block;margin:16px 0;padding:14px 28px;background:#0d9e6e;color:#fff;border-radius:10px;text-decoration:none;font-weight:bold;font-size:16px">
          אישור הכתובת
        </a>
        <p style="color:#6b7280;font-size:13px">הקישור תקף לשעה אחת. אם לא ביקשתם את השינוי, התעלמו מאימייל זה והכתובת הקודמת תישאר.</p>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0">
        <p style="color:#9ca3af;font-size:12px">Router · routeril.com</p>
      </div>
    `,
  });
}
