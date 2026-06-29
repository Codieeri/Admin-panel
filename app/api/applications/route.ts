import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  MAX_RESUME_SIZE_BYTES,
  RESUME_ALLOWED_EXTENSIONS,
  RESUME_ALLOWED_MIME_TYPES,
  getResumeExtension,
  sanitizeResumeFileName,
} from '@/lib/resume';
import { isUnpaidSalary } from '@/lib/job-salary';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const form = await req.formData();

    const jobId = String(form.get('jobId') || '');
    const fullName = String(form.get('fullName') || '').trim();
    const email = String(form.get('email') || '').trim().toLowerCase();
    const phone = String(form.get('phone') || '').trim();
    const location = String(form.get('location') || '').trim();
    const experience = String(form.get('experience') || '').trim();
    const currentCompany = String(form.get('currentCompany') || '').trim();
    const linkedin = String(form.get('linkedin') || '').trim();
    const github = String(form.get('github') || '').trim();
    const portfolio = String(form.get('portfolio') || '').trim();
    const expectedSalary = String(form.get('expectedSalary') || '').trim();
    const coverLetter = String(form.get('coverLetter') || '').trim();
    const resume = form.get('resume');

    if (!jobId || !fullName || !email || !phone || !linkedin || !github || !(resume instanceof File)) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const originalFileName = resume.name || 'resume.pdf';
    const resumeExtension = getResumeExtension(originalFileName);
    if (!RESUME_ALLOWED_EXTENSIONS.includes(resumeExtension as (typeof RESUME_ALLOWED_EXTENSIONS)[number])) {
      return NextResponse.json({ error: 'Resume must be a PDF, DOC, or DOCX file.' }, { status: 400 });
    }

    const resumeMimeType = resume.type || 'application/pdf';
    if (!RESUME_ALLOWED_MIME_TYPES.includes(resumeMimeType as (typeof RESUME_ALLOWED_MIME_TYPES)[number])) {
      return NextResponse.json({ error: 'Unsupported resume file type.' }, { status: 400 });
    }

    const arrayBuffer = await resume.arrayBuffer();
    const resumeBytes = Buffer.from(arrayBuffer);
    if (resumeBytes.byteLength > MAX_RESUME_SIZE_BYTES) {
      return NextResponse.json({ error: 'Resume file is too large. Maximum size is 8MB.' }, { status: 400 });
    }

    const user = await prisma.user.upsert({
      where: { email },
      update: { name: fullName },
      create: { name: fullName, email, role: 'CANDIDATE' },
    });

    const storedName = sanitizeResumeFileName(originalFileName);

    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { id: true, salary: true },
    });
    if (!job) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 });
    }

    const shouldStoreExpectedSalary = !isUnpaidSalary(job.salary);

    const application = await prisma.application.create({
      data: {
        userId: user.id,
        jobId,
        resume: `db-asset://${Date.now()}-${storedName}`,
        resumeFileUrl: null,
        resumeFileKey: null,
        resumeFileName: originalFileName,
        resumeMimeType: resumeMimeType || 'application/pdf',
        resumeAsset: {
          create: {
            fileName: originalFileName,
            contentType: resumeMimeType || 'application/pdf',
            data: resumeBytes,
          },
        },
        linkedin,
        github,
        portfolio: portfolio || null,
        phone,
        location: location || null,
        yearsExperience: experience || null,
        currentCompany: currentCompany || null,
        expectedSalary: shouldStoreExpectedSalary ? (expectedSalary || null) : null,
        coverLetter: coverLetter || null,
      },
    });

    return NextResponse.json({ ok: true, id: application.id });
  } catch (error) {
    console.error('Application submit failed:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to submit application' }, { status: 500 });
  }
}
