import { NextResponse } from 'next/server';
import { ApplicationStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { sendShortlistedEmail } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const runtime = 'nodejs';

const VALID_STATUSES = new Set<ApplicationStatus>([
  'PENDING',
  'REVIEWING',
  'SHORTLISTED',
  'REJECTED',
  'HIRED',
]);

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const payload = await req.json();
  const status = typeof payload?.status === 'string' ? payload.status : undefined;
  const note = typeof payload?.note === 'string' ? payload.note.trim() : '';

  if (note && !status) {
    const createdNote = await prisma.adminNotes.create({ data: { applicationId: params.id, note } });
    return NextResponse.json({ ok: true, note: createdNote });
  }

  if (!status || !VALID_STATUSES.has(status as ApplicationStatus)) {
    return NextResponse.json({ error: 'Invalid application status.' }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.application.findUnique({
        where: { id: params.id },
        select: { id: true, status: true, jobId: true },
      });

      if (!current) {
        throw new Error('APPLICATION_NOT_FOUND');
      }

      const previousStatus = current.status as ApplicationStatus;
      const nextStatus = status as ApplicationStatus;

      if (previousStatus === nextStatus) {
        if (note) {
          await tx.adminNotes.create({ data: { applicationId: params.id, note } });
        }
        const app = await tx.application.findUnique({
          where: { id: params.id },
          include: { user: { select: { name: true, email: true } }, job: { select: { title: true } } },
        });
        if (!app) throw new Error('APPLICATION_NOT_FOUND');
        return { app, previousStatus, nextStatus };
      }

      const delta =
        previousStatus !== 'SHORTLISTED' && nextStatus === 'SHORTLISTED'
          ? -1
          : previousStatus === 'SHORTLISTED' && nextStatus !== 'SHORTLISTED'
            ? 1
            : 0;

      if (delta < 0) {
        const job = await tx.job.findUnique({ where: { id: current.jobId }, select: { openings: true } });
        if (!job) throw new Error('JOB_NOT_FOUND');
        if (job.openings <= 0) {
          throw new Error('NO_OPENINGS_LEFT');
        }
      }

      const app = await tx.application.update({
        where: { id: params.id },
        data: { status: nextStatus },
        include: { user: { select: { name: true, email: true } }, job: { select: { title: true } } },
      });

      if (delta !== 0) {
        await tx.job.update({
          where: { id: current.jobId },
          data: { openings: { increment: delta } },
        });
      }

      if (note) {
        await tx.adminNotes.create({ data: { applicationId: params.id, note } });
      }

      return { app, previousStatus, nextStatus };
    });

    let mailWarning: string | null = null;
    let mailErrorCode: string | null = null;
    let mailReport: Record<string, unknown> | null = null;
    if (result.previousStatus !== 'SHORTLISTED' && result.nextStatus === 'SHORTLISTED') {
      const appsScriptMissing = [
        !process.env.APPS_SCRIPT_WEBHOOK_URL ? 'APPS_SCRIPT_WEBHOOK_URL' : null,
        !process.env.APPS_SCRIPT_SHARED_SECRET ? 'APPS_SCRIPT_SHARED_SECRET' : null,
      ].filter(Boolean) as string[];
      const smtpMissing = [
        !process.env.SMTP_HOST ? 'SMTP_HOST' : null,
        !process.env.SMTP_USER ? 'SMTP_USER' : null,
        !process.env.SMTP_PASS ? 'SMTP_PASS' : null,
      ].filter(Boolean) as string[];
      try {
        console.info('shortlist_mail_start', { applicationId: params.id, env: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown' });
        const mailResult = await sendShortlistedEmail({
          candidateName: result.app.user?.name || 'Candidate',
          candidateEmail: result.app.user?.email || '',
          jobRole: result.app.job?.title || 'the role',
        });
        mailReport = { ok: mailResult.success, provider: mailResult.provider, attempts: mailResult.attempts };
        console.info('shortlist_mail_success', { applicationId: params.id, provider: mailResult.provider, attempts: mailResult.attempts });
      } catch (emailError) {
        console.error('Failed to send shortlisted email:', emailError);
        const raw = emailError instanceof Error ? emailError.message : 'UNKNOWN_EMAIL_ERROR';
        mailReport = {
          ok: false,
          message: raw,
          attempts: emailError && typeof emailError === 'object' && 'attempts' in emailError ? (emailError as { attempts?: unknown }).attempts : [],
          config: {
            appsScriptPresent: Boolean(process.env.APPS_SCRIPT_WEBHOOK_URL && process.env.APPS_SCRIPT_SHARED_SECRET),
            smtpPresent: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS),
            resendPresent: Boolean(process.env.RESEND_API_KEY),
            appsScriptMissing,
            smtpMissing,
            env: process.env.VERCEL_ENV || process.env.NODE_ENV || null,
          },
        };
        const attempts = Array.isArray(mailReport.attempts) ? mailReport.attempts as Array<{ provider?: string; status?: string; detail?: string }> : [];
        const failedAttempt = [...attempts].reverse().find((a) => a?.status === 'failed');
        const provider = failedAttempt?.provider;
        const detail = failedAttempt?.detail || raw;

        console.error('shortlist_mail_failure', { applicationId: params.id, provider, detail, attempts, config: mailReport.config });

        const appsScriptSkipped = attempts.some((a) => a.provider === 'apps_script' && a.status === 'skipped');
        if (appsScriptSkipped && provider === 'smtp') {
          mailErrorCode = 'APPS_SCRIPT_NOT_CONFIGURED';
          mailWarning = 'Status updated, but Apps Script is not configured in this deployment.';
        } else if (provider === 'apps_script' || /APPS_SCRIPT_/i.test(detail)) {
          mailErrorCode = /NOT_CONFIGURED/i.test(detail) ? 'APPS_SCRIPT_NOT_CONFIGURED' : 'APPS_SCRIPT_SEND_FAILED';
          mailWarning = 'Status updated, but Google Apps Script mail delivery failed.';
        } else if (provider === 'smtp') {
          mailErrorCode = /auth|invalid login|username and password not accepted/i.test(detail) ? 'SMTP_AUTH_FAILED' : 'SMTP_SEND_FAILED';
          mailWarning = 'Status updated, but SMTP mail delivery failed.';
        } else if (provider === 'resend' || /RESEND_/i.test(detail)) {
          mailErrorCode = /NOT_CONFIGURED/i.test(detail) ? 'MAIL_NOT_CONFIGURED' : 'RESEND_SEND_FAILED';
          mailWarning = 'Status updated, but Resend mail delivery failed.';
        } else {
          mailErrorCode = 'MAIL_SEND_FAILED';
          mailWarning = 'Status updated, but shortlist email could not be sent.';
        }
      }
    }

    return NextResponse.json({ ...result.app, mailWarning, mailErrorCode, mailReport });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'UNKNOWN';
    if (code === 'APPLICATION_NOT_FOUND') {
      return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
    }
    if (code === 'NO_OPENINGS_LEFT') {
      return NextResponse.json({ error: 'No openings left for this job. Increase openings before shortlisting.' }, { status: 400 });
    }
    if (code === 'JOB_NOT_FOUND') {
      return NextResponse.json({ error: 'Related job not found.' }, { status: 404 });
    }
    return NextResponse.json({ error: 'Failed to update application.' }, { status: 500 });
  }
}
