import path from 'path';

export const RESUME_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const RESUME_ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx'] as const;

export const MAX_RESUME_SIZE_BYTES = 8 * 1024 * 1024;

export const sanitizeResumeFileName = (fileName: string) => {
  const ext = path.extname(fileName || '').toLowerCase();
  const base = path.basename(fileName || 'resume', ext);
  const sanitizedBase = base
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '') || 'resume';

  return `${sanitizedBase}${ext}`;
};

export const getResumeExtension = (fileName: string) => path.extname(fileName || '').toLowerCase();
