import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthForm } from '../../../components/auth-form';
import { signupAction } from '../../auth-actions';
import { authHref, safeNext } from '../../../lib/safe-next';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await searchParams).next);
  return (
    <main className="container auth-wrap">
      <h1>Create account</h1>
      <AuthForm mode="signup" action={signupAction} next={next} />
      <p className="muted">
        Already registered? <Link href={authHref('/login', next)}>Sign in</Link>
      </p>
    </main>
  );
}
