import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const runtime = 'nodejs';

const isValidHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const encodeInlineFileName = (value: string) => value.replace(/[\r\n"]/g, '_') || 'resume.pdf';

const decodeDataUrl = (dataUrl: string) => {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;

  const [, contentType, base64Data] = match;
  return {
    contentType,
    data: Uint8Array.from(Buffer.from(base64Data, 'base64')),
  };
};

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const appId = params.id;

  const application = await prisma.application.findUnique({
    where: { id: appId },
    select: {
      id: true,
      resume: true,
      resumeFileUrl: true,
      resumeFileName: true,
      resumeMimeType: true,
      resumeAsset: {
        select: {
          fileName: true,
          contentType: true,
          data: true,
        },
      },
    },
  });

  if (!application) {
    return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  }

  if (application.resumeAsset?.data) {
    const contentType = application.resumeAsset.contentType || application.resumeMimeType || 'application/pdf';
    const filename = encodeInlineFileName(application.resumeAsset.fileName || application.resumeFileName || 'resume.pdf');

    return new NextResponse(Uint8Array.from(application.resumeAsset.data), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Resume-Storage': 'postgres',
      },
    });
  }

  const legacyResume = application.resume?.trim() || '';

  if (legacyResume && isValidHttpUrl(legacyResume)) {
    return NextResponse.redirect(legacyResume);
  }

  const decodedDataUrl = decodeDataUrl(legacyResume);
  if (decodedDataUrl) {
    const filename = encodeInlineFileName(application.resumeFileName || 'resume.pdf');
    return new NextResponse(decodedDataUrl.data, {
      status: 200,
      headers: {
        'Content-Type': application.resumeMimeType || decodedDataUrl.contentType || 'application/pdf',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Resume-Storage': 'legacy-inline',
      },
    });
  }

  return NextResponse.json({ error: 'Resume is not available for this application.' }, { status: 404 });
}
