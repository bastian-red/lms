'use server';

import type { UpsertQuizInput } from '@lms/shared';
import { revalidatePath, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { ApiError, apiFetch } from '../../../lib/api';

export interface ActionState {
  error?: string;
  /** Set after a success. A new object each time, so a form can react to every one. */
  added?: true;
}

export async function createCourseAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let created: { id: string };
  try {
    created = await apiFetch<{ id: string }>('/instructor/courses', {
      method: 'POST',
      body: JSON.stringify({
        title: String(formData.get('title') ?? ''),
        summary: String(formData.get('summary') ?? ''),
        description: String(formData.get('description') ?? ''),
      }),
    });
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : 'Could not create the course.' };
  }
  redirect(`/instructor/courses/${created.id}`);
}

export async function addModuleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const courseId = String(formData.get('courseId') ?? '');
  try {
    await apiFetch(`/instructor/courses/${courseId}/modules`, {
      method: 'POST',
      body: JSON.stringify({ title: String(formData.get('title') ?? '') }),
    });
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : 'Could not add the module.' };
  }
  revalidatePath(`/instructor/courses/${courseId}`);
  return { added: true };
}

export async function addLessonAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const courseId = String(formData.get('courseId') ?? '');
  try {
    await apiFetch(`/instructor/courses/${courseId}/lessons`, {
      method: 'POST',
      body: JSON.stringify({
        moduleId: String(formData.get('moduleId') ?? ''),
        title: String(formData.get('title') ?? ''),
        kind: String(formData.get('kind') ?? 'VIDEO'),
        isPreview: formData.get('isPreview') === 'on',
      }),
    });
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : 'Could not add the lesson.' };
  }
  revalidatePath(`/instructor/courses/${courseId}`);
  return { added: true };
}

/** Run a change and say what went wrong, instead of letting the page fall over. */
async function change(fallback: string, run: () => Promise<unknown>): Promise<ActionState> {
  try {
    await run();
    return {};
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : fallback };
  }
}

export async function setCourseStatusAction(
  courseId: string,
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED',
): Promise<ActionState> {
  const result = await change('Could not change the course. Try again.', () =>
    apiFetch(`/instructor/courses/${courseId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  );
  // The public catalogue is cached with this tag, so publishing shows up
  // immediately rather than after the revalidation window.
  if (!result.error) updateTag('courses');
  revalidatePath(`/instructor/courses/${courseId}`);
  return result;
}

export async function saveQuizAction(
  courseId: string,
  lessonId: string,
  quiz: UpsertQuizInput,
): Promise<ActionState> {
  const result = await change('Could not save the quiz. Try again.', () =>
    apiFetch(`/instructor/lessons/${encodeURIComponent(lessonId)}/quiz`, {
      method: 'POST',
      body: JSON.stringify(quiz),
    }),
  );
  revalidatePath(`/instructor/courses/${courseId}`);
  return result;
}

export async function setAccessAction(
  enrollmentId: string,
  courseId: string,
  access: 'revoke' | 'reinstate',
): Promise<ActionState> {
  const result = await change('Could not change the access. Try again.', () =>
    apiFetch(`/instructor/enrollments/${enrollmentId}/${access}`, { method: 'POST' }),
  );
  revalidatePath(`/instructor/courses/${courseId}`);
  return result;
}
