import type { CourseSummary, EnrollmentSummary } from '@lms/shared/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '../../../../auth';
import { apiFetch } from '../../../../lib/api';
import { ProgressRing } from '../../../../components/progress-ring';
import { authHref } from '../../../../lib/safe-next';

export const metadata: Metadata = { title: 'My courses' };

type Enrolled = CourseSummary & { enrollment: EnrollmentSummary };

export default async function MyCoursesPage() {
  const session = await auth();
  if (!session?.user) redirect(authHref('/login', '/my/courses'));

  const courses = await apiFetch<Enrolled[]>('/me/courses');

  return (
    <main className="container">
      <h1>My courses</h1>
      {courses.length === 0 ? (
        <p className="empty">
          You have not joined a course yet. <Link href="/">See the courses</Link>
        </p>
      ) : (
        <div className="courses" data-testid="my-courses">
          {courses.map((course) => (
            <article key={course.id} className="course-card">
              {/* The ring leads. On a list of enrolled courses the question is
                  "which am I nearly done with", and a bar answers that only
                  after the label beside it has been read. */}
              <div className="row" style={{ gap: 'var(--s-4)', alignItems: 'flex-start' }}>
                <ProgressRing progress={course.enrollment.progress} />
                <h2 className="grow card-title">
                  <Link href={`/courses/${course.slug}`}>{course.title}</Link>
                </h2>
              </div>
              <div className="meter" aria-hidden="true">
                <span style={{ width: `${course.enrollment.progress * 100}%` }} />
              </div>
              <div className="course-meta">
                {course.enrollment.nextLesson ? (
                  <Link
                    href={`/learn/${course.slug}/${course.enrollment.nextLesson.id}`}
                    data-testid={`continue-${course.slug}`}
                  >
                    {course.enrollment.completedLessonIds.length > 0 ? 'Continue' : 'Start'}:{' '}
                    {course.enrollment.nextLesson.title}
                  </Link>
                ) : course.enrollment.progress >= 1 && !course.enrollment.certificateSerial ? (
                  <Link href={`/courses/${course.slug}`}>Get your certificate</Link>
                ) : null}
                {course.enrollment.certificateSerial ? (
                  <Link href={`/verify/${course.enrollment.certificateSerial}`}>Certificate</Link>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
