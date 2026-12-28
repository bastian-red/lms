import type { UpsertQuizInput } from '@lms/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../../../../../../auth';
import { QuizEditor } from '../../../../../../../../components/quiz-editor';
import { ApiError, apiFetch } from '../../../../../../../../lib/api';
import { authHref } from '../../../../../../../../lib/safe-next';

export const metadata: Metadata = { title: 'Quiz questions' };

interface EditableQuiz {
  lesson: { id: string; title: string; courseId: string; courseTitle: string };
  quiz: UpsertQuizInput | null;
  attempts: number;
}

export default async function QuizEditorPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
}) {
  const { courseId, lessonId } = await params;
  const session = await auth();
  if (!session?.user) {
    redirect(authHref('/login', `/instructor/courses/${courseId}/lessons/${lessonId}/quiz`));
  }
  if (session.user.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN') redirect('/');

  const { lesson, quiz, attempts } = await apiFetch<EditableQuiz>(
    `/instructor/lessons/${encodeURIComponent(lessonId)}/quiz`,
  ).catch((error: unknown) => {
    if (error instanceof ApiError && [400, 403, 404].includes(error.status)) notFound();
    throw error;
  });

  return (
    <main className="container-wide">
      <p className="mono muted">
        <Link href={`/instructor/courses/${lesson.courseId}`}>{lesson.courseTitle}</Link>
      </p>
      <h1>{lesson.title}</h1>
      {attempts > 0 ? (
        <p className="muted">
          Answered {attempts} {attempts === 1 ? 'time' : 'times'}. Whoever passed keeps the pass
          when you change the questions.
        </p>
      ) : null}
      <QuizEditor
        courseId={lesson.courseId}
        lessonId={lesson.id}
        initial={quiz ?? { title: lesson.title, passingScore: 70, questions: [] }}
      />
    </main>
  );
}
