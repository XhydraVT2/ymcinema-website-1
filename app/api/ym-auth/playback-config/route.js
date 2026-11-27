import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
export function GET() {
  return NextResponse.json({ enforced: process.env.YM_PRIVATE_ACCESS_ENABLED === 'true' },
    { headers: { 'Cache-Control': 'no-store' } });
}
