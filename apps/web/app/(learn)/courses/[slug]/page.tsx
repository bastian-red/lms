import type { CourseDetail } from '@lms/shared/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { auth } from '../../../../auth';
import { CertificatePanel } from '../../../../components/certificate-panel';
import { EnrollButton } from '../../../../components/enroll-button';
import { ApiError, optionalApiFetch } from '../../../../lib/api';
import { clock } from '../../../../lib/clock';
import { authHref } from '../../../../lib/safe-next';

type Params = Promise<{ slug: string }>;

/** Read once per request, for the title and for the page. */
const loadCourse = cache(async (slug: string): Promise<CourseDetail> => {
  try {
    return await optionalApiFetch<CourseDetail>(`/courses/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const course = await loadCourse((await params).slug);
  return { title: course.title, description: course.summary };
}

export default async function CoursePage({ params }: { params: Params }) {
  const course = await loadCourse((await params).slug);

  const session = await auth();
  const enrolled =
    course.enrollment?.status === 'ACTIVE' || course.enrollment?.status === 'COMPLETED';
  const completed = new Set(course.enrollment?.completedLessonIds ?? []);
  const revoked = course.enrollment?.status === 'REVOKED';
  const isOwner = session?.user.id === course.instructor.id;
  const lessons = course.modules.flatMap((module) => module.lessons);
  const finished = lessons.length > 0 && completed.size >= lessons.length;
  const preview = lessons.find((lesson) => lesson.isPreview);
  const next = course.enrollment?.nextLesson ?? null;
  // Everything is done: the button opens the course again from the start.
  const target = next ?? lessons[0] ?? null;

  return (
    <main className="container">
      <p className="mono muted">{course.instructor.name ?? 'Instructor'}</p>
      <h1>{course.title}</h1>
      <p>{course.description || course.summary}</p>

      <div className="course-meta flush-top">
        <span>
          <strong>{course.lessonCount}</strong> {course.lessonCount === 1 ? 'lesson' : 'lessons'}
        </span>
        <span>
          <strong>{clock(course.totalDurationSeconds)}</strong> of video
        </span>
        <span>
          <strong>{course.enrolledCount}</strong> enrolled
        </span>
      </div>

      {course.enrollment ? (
        <div className="course-progress">
          <div className="progress-line">
            <span>Your progress</span>
            <b data-testid="course-progress">{Math.round(course.enrollment.progress * 100)}%</b>
          </div>
          {/* role=progressbar so the value is announced. A bar that is only
              drawn tells a screen-reader user nothing at all. */}
          <div
            className="meter"
            role="progressbar"
            aria-valuenow={Math.round(course.enrollment.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Course progress"
          >
            <span style={{ width: `${course.enrollment.progress * 100}%` }} />
          </div>
          {/* The same fact in words. A percentage answers "how far", this
              answers "how much is left", which is the question people ask. */}
          <p className="progress-detail" data-testid="progress-detail">
            {completed.size} of {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'}{' '}
            complete
          </p>
        </div>
      ) : null}

      {enrolled ? (
        target ? (
          <div className="mt-6">
            <Link
              href={`/learn/${course.slug}/${target.id}`}
              className={finished ? 'btn' : 'btn btn-primary'}
              data-testid="continue"
            >
              {finished ? 'Watch again' : completed.size > 0 ? 'Continue' : 'Start'}
            </Link>
            {finished ? null : (
              <p className="progress-detail" data-testid="next-up">
                Next: {target.title}
              </p>
            )}
          </div>
        ) : (
          <p className="notice mt-6">This course has no lessons yet.</p>
        )
      ) : revoked ? (
        <p className="notice mt-6" data-testid="access-revoked">
          Your access to this course was removed. Ask {course.instructor.name ?? 'the instructor'}{' '}
          if you think this is a mistake.
        </p>
      ) : isOwner ? (
        <div className="mt-6" data-testid="owner-note">
          {course.status === 'PUBLISHED' ? null : (
            <p className="notice">This course is not published. Only you can see this page.</p>
          )}
          <Link href={`/instructor/courses/${course.id}`} className="btn">
            Edit this course
          </Link>
        </div>
      ) : (
        <div className="row mt-6">
          {session ? (
            <EnrollButton courseId={course.id} slug={course.slug} />
          ) : (
            <Link href={authHref('/login', `/courses/${course.slug}`)} className="btn btn-primary">
              Sign in to enroll
            </Link>
          )}
          {session && preview ? (
            <Link href={`/learn/${course.slug}/${preview.id}`} className="btn">
              Watch the free lesson
            </Link>
          ) : null}
        </div>
      )}

      {enrolled || course.enrollment?.certificateSerial ? (
        <CertificatePanel
          courseId={course.id}
          existingSerial={course.enrollment?.certificateSerial ?? null}
          ready={finished}
        />
      ) : null}

      <h2 className="section-head">Syllabus</h2>
      <div className="syllabus" data-testid="syllabus">
        {lessons.length === 0 ? <p className="empty">No lessons yet</p> : null}
        {course.modules.map((module) => (
          <section key={module.id} className="syllabus-module">
            <header>
              <span>{module.title}</span>
              <span>
                {module.lessons.length} {module.lessons.length === 1 ? 'lesson' : 'lessons'}
              </span>
            </header>
            {module.lessons.map((lesson) => {
              const openable = enrolled || isOwner || lesson.isPreview;
              return (
                <div key={lesson.id} className="lesson-row">
                  {/* The marker is decorative, so it stays aria-hidden — but the
                      state it encodes is not, and a sighted user reads it off a
                      tick or a dashed ring. The visually-hidden word is that
                      same information for everyone else. */}
                  <span
                    className={`lesson-state${completed.has(lesson.id) ? ' done' : openable ? '' : ' locked'}`}
                    aria-hidden="true"
                  />
                  <span className="sr-only">
                    {completed.has(lesson.id)
                      ? 'Completed:'
                      : openable
                        ? 'Not started:'
                        : 'Locked, enroll to open:'}
                  </span>
                  {openable ? (
                    <Link href={`/learn/${course.slug}/${lesson.id}`}>{lesson.title}</Link>
                  ) : (
                    <span className="grow">{lesson.title}</span>
                  )}
                  {lesson.isPreview ? <span className="badge">Free</span> : null}
                  {lesson.kind === 'QUIZ' ? (
                    <span className="badge">Quiz</span>
                  ) : (
                    <span className="lesson-time">
                      {lesson.durationSeconds > 0 ? clock(lesson.durationSeconds) : 'Soon'}
                    </span>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </main>
  );
}
