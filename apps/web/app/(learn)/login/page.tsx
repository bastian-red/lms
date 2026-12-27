import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthForm } from '../../../components/auth-form';
import { loginAction } from '../../auth-actions';
import { authHref, safeNext } from '../../../lib/safe-next';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await searchParams).next);
  return (
    <main className="container auth-wrap">
      <h1>Sign in</h1>
      <AuthForm mode="login" action={loginAction} next={next} />
      <p className="muted">
        No account? <Link href={authHref('/signup', next)}>Sign up</Link>
      </p>
    </main>
  );
}
