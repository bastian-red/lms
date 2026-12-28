'use server';

import { loginSchema, signupSchema } from '@lms/shared/client';
import { visitorHeaders } from '@lms/shared/server';
import { AuthError, CredentialsSignin } from 'next-auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { signIn, signOut } from '../auth';
import { API_BASE_URL, authSecret } from '../lib/config';
import { safeNext } from '../lib/safe-next';

const UNREACHABLE = 'We could not reach the server. Nothing was saved. Try again in a moment.';

export interface FormState {
  error?: string;
}

/** Why a sign-in failed, without blaming a password nobody checked. */
function signInError(error: AuthError): string {
  if (!(error instanceof CredentialsSignin)) return UNREACHABLE;
  if (error.code === 'too_many') return 'Too many attempts. Wait a few minutes and try again.';
  if (error.code === 'unavailable') return UNREACHABLE;
  return 'Invalid email or password.';
}

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: '/' });
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return { error: 'Enter your email and password.' };

  try {
    await signIn('credentials', { ...parsed.data, redirect: false });
  } catch (error) {
    // One message for both "no such account" and "wrong password". Telling them
    // apart is an account-enumeration oracle.
    if (error instanceof AuthError) {
      return { error: signInError(error) };
    }
    throw error;
  }
  redirect(safeNext(formData.get('next')) ?? '/my/courses');
}

export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  // The honeypot. A field hidden from layout and from assistive technology, so
  // a person never fills it and a naive bot always does.
  if (typeof formData.get('website') === 'string' && formData.get('website') !== '') {
    return { error: 'Something went wrong. Try again.' };
  }

  const parsed = signupSchema.safeParse({
    email: formData.get('email'),
    name: formData.get('name'),
    password: formData.get('password'),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Check the form and try again.' };
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/auth/signup`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...visitorHeaders(await headers(), authSecret()),
      },
      body: JSON.stringify(parsed.data),
    });
  } catch {
    return { error: UNREACHABLE };
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    return { error: body.message ?? 'Could not create the account.' };
  }

  await signIn('credentials', {
    email: parsed.data.email,
    password: parsed.data.password,
    redirect: false,
  });
  redirect(safeNext(formData.get('next')) ?? '/my/courses');
}
