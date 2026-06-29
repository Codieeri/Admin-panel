import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isUnpaidSalary } from '@/lib/job-salary';

export async function GET() {
  const jobs = await prisma.job.findMany({ orderBy: { createdAt: 'desc' } });
  return NextResponse.json(
    jobs.map((job) => ({
      ...job,
      isUnpaid: isUnpaidSalary(job.salary),
      showExpectedSalary: !isUnpaidSalary(job.salary),
    })),
  );
}

export async function POST(req: Request) {
  const data = await req.json();
  const openingsValue = Number(data?.openings);
  const customQuestions = Array.isArray(data?.customQuestions)
    ? Array.from(new Set(data.customQuestions.map((q: unknown) => String(q || '').trim()).filter(Boolean)))
    : [];

  return NextResponse.json(
    await prisma.job.create({
      data: {
        ...data,
        customQuestions,
        openings: Number.isFinite(openingsValue) && openingsValue > 0 ? Math.floor(openingsValue) : 1,
      },
    }),
  );
}
