import { NextResponse } from 'next/server';
import { browserToken } from '../../../lib/api';

/**
 * A new service token for a page that has been open longer than its first one lives.
 * It gives the holder of the session cookie nothing they do not get by reloading the page.
 */
export async function GET(): Promise<Response> {
  const token = await browserToken();
  const headers = { 'cache-control': 'no-store' };
  if (!token) return NextResponse.json({ message: 'Not signed in' }, { status: 401, headers });
  return NextResponse.json({ token }, { headers });
}
