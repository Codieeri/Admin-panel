import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createToken } from "@/lib/jwt";

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.password !== password || (user.role !== 'ADMIN' && user.role !== 'RECRUITER')) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const res = NextResponse.json({ ok: true });
    const token = await createToken({
    id: user.id,
    email: user.email,
    role: user.role,
});

res.cookies.set("auth", token, {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 7,
});

return res;
  } catch (error) {
    console.error('Admin login failed:', error);
    return NextResponse.json({ error: 'Server error during login' }, { status: 500 });
  }
}
