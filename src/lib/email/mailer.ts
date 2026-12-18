import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface PasswordResetEmail {
  subject: string;
  text: string;
  html: string;
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (cachedTransporter) {
    return cachedTransporter;
  }

  const host = process.env.SMTP_HOST;
  const portRaw = process.env.SMTP_PORT;
  const port = portRaw ? Number(portRaw) : 587;
  const secure = process.env.SMTP_SECURE === 'true';
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD ?? '';

  cachedTransporter = nodemailer.createTransport({
    host,
    port: Number.isFinite(port) ? port : 587,
    secure,
    ...(user ? { auth: { user, pass } } : {}),
  });

  return cachedTransporter;
}

export async function sendEmail(msg: EmailMessage): Promise<void> {
  const smtpHost = process.env.SMTP_HOST;
  if (!smtpHost) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Email delivery is not configured (SMTP_HOST missing).');
    }

    console.info(
      [
        '--- DEV EMAIL ---',
        `To: ${msg.to}`,
        `Subject: ${msg.subject}`,
        '',
        msg.text,
        '-----------------',
      ].join('\n'),
    );
    return;
  }

  const from = process.env.SMTP_FROM;
  if (!from) {
    throw new Error('Email delivery is misconfigured (SMTP_FROM missing).');
  }

  const transporter = getTransporter();
  await transporter.sendMail({
    from,
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildPasswordResetEmail(resetUrl: string): PasswordResetEmail {
  const subject = 'Reset your Project y password';
  const safeUrl = escapeHtml(resetUrl);

  const text = [
    'Someone asked to reset the password for this account.',
    '',
    `Reset your password using this link (works once and expires in 30 minutes):`,
    resetUrl,
    '',
    'If you did not ask for this, you can ignore this email and your password will stay the same.',
  ].join('\n');

  const html = [
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; line-height: 1.5; color: #111827; max-width: 520px; margin: 0 auto; padding: 24px;">',
    '<h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 600;">Reset your Project y password</h2>',
    '<p style="margin: 0 0 16px;">Someone asked to reset the password for this account.</p>',
    '<p style="margin: 0 0 20px;">',
    `<a href="${safeUrl}" style="display: inline-block; background-color: #111827; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: 500;">Reset password</a>`,
    '</p>',
    '<p style="margin: 0 0 12px; font-size: 14px; color: #4b5563;">This link works once and expires in 30 minutes.</p>',
    `<p style="margin: 0 0 16px; font-size: 13px; color: #6b7280; word-break: break-all;">Or copy and paste this link: ${safeUrl}</p>`,
    '<p style="margin: 0; font-size: 14px; color: #4b5563;">If you did not ask for this, ignore this email and your password stays the same.</p>',
    '</div>',
  ].join('');

  return { subject, text, html };
}
