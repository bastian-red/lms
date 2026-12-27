import type { CourseDetail, LessonPlayback } from '@lms/shared/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { auth } from '../../../../../auth';
import { LessonView } from '../../../../../components/lesson-view';
import { ApiError, apiFetch, browserToken, optionalApiFetch } from '../../../../../lib/api';
import { PUBLIC_API_BASE_URL } from '../../../../../lib/config';
import { authHref } from '../../../../../lib/safe-next';

type Params = Promise<{ slug: string; lessonId: string }>;

/** Read once per request, for the title and for the page. */
const loadCourse = cache(async (slug: string): Promise<CourseDetail> => {
  try {
    return await optionalApiFetch<CourseDetail>(`/courses/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
});

/** The lesson as the page needs it, or why this person cannot open it. */
async function loadLesson(
  lessonId: string,
): Promise<{ lesson: LessonPlayback } | { refused: 'access' | 'not-ready' }> {
  try {
    return {
      lesson: await apiFetch<LessonPlayback>(`/lessons/${encodeURIComponent(lessonId)}/playback`),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { refused: 'access' };
    if (error instanceof ApiError && error.status === 404) return { refused: 'not-ready' };
    throw error;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, lessonId } = await params;
  // A signed-out visitor is about to be sent to the login, whatever the address says.
  if (!(await browserToken())) return {};
  const course = await loadCourse(slug);
  const entry = course.modules
    .flatMap((module) => module.lessons)
    .find((lesson) => lesson.id === lessonId);
  return { title: entry ? `${entry.title} · ${course.title}` : course.title };
}

export default async function LearnPage({ params }: { params: Params }) {
  const { slug, lessonId } = await params;
  const [token, session] = await Promise.all([browserToken(), auth()]);
  if (!token) redirect(authHref('/login', `/learn/${slug}/${lessonId}`));

  const [course, result] = await Promise.all([loadCourse(slug), loadLesson(lessonId)]);
  const allLessons = course.modules.flatMap((module) => module.lessons);

  if ('refused' in result) {
    const entry = allLessons.find((lesson) => lesson.id === lessonId);
    if (!entry) notFound();
    const revoked = course.enrollment?.status === 'REVOKED';
    return (
      <main className="container message">
        <h1>{entry.title}</h1>
        {result.refused === 'not-ready' ? (
          <p className="notice" data-testid="lesson-not-ready">
            This video is not ready yet. It will open here as soon as it is.
          </p>
        ) : (
          <p className="notice" data-testid="access-denied">
            {revoked
              ? 'Your access to this course was removed.'
              : 'This lesson is for enrolled students. Enroll in the course to open it.'}
          </p>
        )}
        <Link href={`/courses/${course.slug}`} className="btn btn-primary">
          Back to the course
        </Link>
      </main>
    );
  }

  const { lesson } = result;
  const enrolled =
    course.enrollment?.status === 'ACTIVE' || course.enrollment?.status === 'COMPLETED';
  const openable = (entry: { isPreview: boolean }): boolean =>
    entry.isPreview || enrolled || session?.user.id === course.instructor.id;
  const completed = new Set(course.enrollment?.completedLessonIds ?? []);
  const index = allLessons.findIndex((entry) => entry.id === lessonId);
  const after = index >= 0 ? allLessons[index + 1] : undefined;
  const next = after && openable(after) ? after : undefined;

  return (
    <main className="container-wide">
      <p className="mono muted">
        <Link href={`/courses/${course.slug}`}>{course.title}</Link>
      </p>
      <h1>{lesson.title}</h1>

      <div className="player-layout">
        <LessonView
          lesson={lesson}
          token={token}
          apiBaseUrl={PUBLIC_API_BASE_URL}
          nextHref={next ? `/learn/${course.slug}/${next.id}` : null}
          courseHref={`/courses/${course.slug}`}
          key={lesson.lessonId}
        />

        <aside aria-label="Lessons in this course">
          <div className="syllabus flush-top" data-testid="lesson-nav">
            {course.modules.map((module) => (
              <section key={module.id} className="syllabus-module">
                <header>
                  <span>{module.title}</span>
                </header>
                {module.lessons.map((entry) => (
                  <div
                    key={entry.id}
                    className={`lesson-row${entry.id === lessonId ? ' current' : ''}`}
                  >
                    <span
                      className={`lesson-state${completed.has(entry.id) ? ' done' : ''}`}
                      aria-hidden="true"
                    />
                    {completed.has(entry.id) ? <span className="sr-only">Completed:</span> : null}
                    {openable(entry) ? (
                      <Link
                        href={`/learn/${course.slug}/${entry.id}`}
                        aria-current={entry.id === lessonId ? 'page' : undefined}
                      >
                        {entry.title}
                      </Link>
                    ) : (
                      <span className="grow">{entry.title}</span>
                    )}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </aside>
      </div>
    </main>
  );
}
