'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, apiFetch } from '../../../lib/api';

export async function setRoleAction(
  userId: string,
  role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN',
): Promise<{ error?: string }> {
  try {
    await apiFetch(`/admin/users/${userId}/role`, {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : 'Could not change the role.' };
  }
  revalidatePath('/admin');
  return {};
}
