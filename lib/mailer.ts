import nodemailer from 'nodemailer';

const SMTP_HOST = process.env.SMTP_HOST?.trim();
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_USER = process.env.SMTP_USER?.trim();
const SMTP_PASS_RAW = process.env.SMTP_PASS || '';
const SMTP_PASS = SMTP_PASS_RAW.trim();
const MAIL_FROM = (process.env.MAIL_FROM || SMTP_USER || 'no-reply@example.com').trim();
const COMPANY_NAME = process.env.COMPANY_NAME || 'LocalSM';

const APPS_SCRIPT_WEBHOOK_URL = process.env.APPS_SCRIPT_WEBHOOK_URL?.trim();
const APPS_SCRIPT_SHARED_SECRET = process.env.APPS_SCRIPT_SHARED_SECRET?.trim();

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_API_URL = 'https://api.resend.com/emails';

export type MailAttempt = { provider: 'apps_script' | 'smtp' | 'resend'; status: 'sent' | 'failed' | 'skipped'; detail?: string };
export type MailResult = { success: boolean; provider: 'apps_script' | 'smtp' | 'resend' | null; attempts: MailAttempt[] };

const mask = (value?: string | null) => {
  if (!value) return null;
  if (value.length <= 4) return '***';
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
};

const hasAppsScriptConfig = Boolean(APPS_SCRIPT_WEBHOOK_URL && APPS_SCRIPT_SHARED_SECRET);
const hasSmtpConfig = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);

const transporter = hasSmtpConfig
  ? nodemailer.createTransport({ host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_PORT === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } })
  : null;

const buildShortlistMessage = ({ candidateName, jobRole }: { candidateName: string; jobRole: string }) => {
  const subject = `You are shortlisted for ${jobRole} at ${COMPANY_NAME}`;
  const text = `Dear ${candidateName},\n\nWe are pleased to inform you that you have been shortlisted for the position of ${jobRole} at ${COMPANY_NAME}.\n\nYour profile and qualifications stood out during our review process, and we would like to move forward with the next stage of the recruitment process. Further details regarding the interview schedule and additional instructions will be shared with you shortly.\n\nWe appreciate your interest in joining ${COMPANY_NAME} and look forward to connecting with you.\n\nBest regards,\nHiring Team\n${COMPANY_NAME}\n`;
  return { subject, text };
};

const sendViaAppsScript = async ({ to, subject, text, candidateName, jobRole }: { to: string; subject: string; text: string; candidateName: string; jobRole: string }) => {
  if (!hasAppsScriptConfig) throw new Error('APPS_SCRIPT_NOT_CONFIGURED');
  const response = await fetch(APPS_SCRIPT_WEBHOOK_URL as string, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-shared-secret': APPS_SCRIPT_SHARED_SECRET as string },
    body: JSON.stringify({ event: 'APPLICATION_SHORTLISTED', to, subject, text, candidateName, jobRole, companyName: COMPANY_NAME, mailFrom: MAIL_FROM }),
  });
  if (!response.ok) throw new Error(`APPS_SCRIPT_SEND_FAILED:${response.status}:${await response.text().catch(() => '')}`);
};

const sendViaResend = async ({ to, subject, text }: { to: string; subject: string; text: string }) => {
  if (!RESEND_API_KEY) throw new Error('RESEND_NOT_CONFIGURED');
  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text }),
  });
  if (!response.ok) throw new Error(`RESEND_SEND_FAILED:${response.status}:${await response.text().catch(() => '')}`);
};

export const sendShortlistedEmail = async ({ candidateName, candidateEmail, jobRole }: { candidateName: string; candidateEmail: string; jobRole: string }): Promise<MailResult> => {
  const { subject, text } = buildShortlistMessage({ candidateName, jobRole });
  const attempts: MailAttempt[] = [];

  console.info('shortlist_mail_start', {
    candidateEmailMasked: mask(candidateEmail),
    appsScriptConfigured: hasAppsScriptConfig,
    smtpConfigured: hasSmtpConfig,
    resendConfigured: Boolean(RESEND_API_KEY),
    env: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown',
  });

  if (hasAppsScriptConfig) {
    try {
      await sendViaAppsScript({ to: candidateEmail, subject, text, candidateName, jobRole });
      console.info('shortlist_mail_attempt', { provider: 'apps_script', attemptStatus: 'sent' });
      attempts.push({ provider: 'apps_script', status: 'sent' });
      return { success: true, provider: 'apps_script', attempts };
    } catch (e) {
      console.error('shortlist_mail_attempt', { provider: 'apps_script', attemptStatus: 'failed', error: e instanceof Error ? e.message : 'UNKNOWN_APPS_SCRIPT_ERROR' });
      attempts.push({ provider: 'apps_script', status: 'failed', detail: e instanceof Error ? e.message : 'UNKNOWN_APPS_SCRIPT_ERROR' });
      if (!hasSmtpConfig && !RESEND_API_KEY) throw Object.assign(new Error(attempts[attempts.length - 1].detail), { attempts });
    }
  } else {
    console.info('shortlist_mail_attempt', { provider: 'apps_script', attemptStatus: 'skipped', detail: 'APPS_SCRIPT_NOT_CONFIGURED' });
    attempts.push({ provider: 'apps_script', status: 'skipped', detail: 'APPS_SCRIPT_NOT_CONFIGURED' });
  }

  if (transporter) {
    try {
      await transporter.sendMail({ from: MAIL_FROM, to: candidateEmail, subject, text });
      console.info('shortlist_mail_attempt', { provider: 'smtp', attemptStatus: 'sent' });
      attempts.push({ provider: 'smtp', status: 'sent' });
      return { success: true, provider: 'smtp', attempts };
    } catch (e) {
      console.error('shortlist_mail_attempt', { provider: 'smtp', attemptStatus: 'failed', error: e instanceof Error ? e.message : 'UNKNOWN_SMTP_ERROR' });
      attempts.push({ provider: 'smtp', status: 'failed', detail: e instanceof Error ? e.message : 'UNKNOWN_SMTP_ERROR' });
      if (!RESEND_API_KEY) throw Object.assign(new Error(attempts[attempts.length - 1].detail), { attempts });
    }
  } else {
    console.info('shortlist_mail_attempt', { provider: 'smtp', attemptStatus: 'skipped', detail: 'SMTP_NOT_CONFIGURED' });
    attempts.push({ provider: 'smtp', status: 'skipped', detail: 'SMTP_NOT_CONFIGURED' });
  }

  try {
    await sendViaResend({ to: candidateEmail, subject, text });
    console.info('shortlist_mail_attempt', { provider: 'resend', attemptStatus: 'sent' });
    attempts.push({ provider: 'resend', status: 'sent' });
    return { success: true, provider: 'resend', attempts };
  } catch (e) {
    console.error('shortlist_mail_attempt', { provider: 'resend', attemptStatus: 'failed', error: e instanceof Error ? e.message : 'UNKNOWN_RESEND_ERROR' });
    attempts.push({ provider: 'resend', status: 'failed', detail: e instanceof Error ? e.message : 'UNKNOWN_RESEND_ERROR' });
    throw Object.assign(new Error(attempts[attempts.length - 1].detail), { attempts });
  }
};
