import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { auth } from '../../../../../auth';
import { CourseEditor } from '../../../../../components/course-editor';
import { RetentionCharts } from '../../../../../components/retention-charts';
import { RosterControls } from '../../../../../components/roster-controls';
import { ApiError, apiFetch, browserToken } from '../../../../../lib/api';
import { PUBLIC_API_BASE_URL } from '../../../../../lib/config';
import { COURSE_STATUS_LABEL, ENROLLMENT_STATUS_LABEL } from '../../../../../lib/labels';
import { authHref } from '../../../../../lib/safe-next';

export const metadata: Metadata = { title: 'Edit course' };

interface EditableCourse {
  id: string;
  slug: string;
  title: string;
  summary: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  modules: {
    id: string;
    title: string;
    position: number;
    lessons: {
      id: string;
      title: string;
      kind: 'VIDEO' | 'QUIZ';
      position: number;
      isPreview: boolean;
      published: boolean;
      quiz: { id: string; title: string; _count: { questions: number } } | null;
      videoAsset: {
        id: string;
        status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
        durationSeconds: number;
        width: number;
        height: number;
        renditions: unknown;
        lastError: string | null;
        jobs: { status: string; attempts: number; maxAttempts: number }[];
      } | null;
    }[];
  }[];
  _count: { enrollments: number };
}

interface Analytics {
  enrolled: number;
  lessons: {
    id: string;
    title: string;
    durationSeconds: number;
    engagement: {
      starters: number;
      finishers: number;
      averageCoverage: number;
      biggestDropAtSeconds: number | null;
    };
    curve: { fromSeconds: number; toSeconds: number; watchers: number; retention: number }[];
  }[];
}

interface RosterRow {
  id: string;
  status: 'ACTIVE' | 'REVOKED' | 'COMPLETED';
  enrolledAt: string;
  student: { id: string; name: string | null; email: string };
  completedLessons: number;
  lessonCount: number;
  certificateSerial: string | null;
}

export default async function InstructorCoursePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;
  const session = await auth();
  if (!session?.user) redirect(authHref('/login', `/instructor/courses/${courseId}`));
  if (session.user.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN') redirect('/');

  const [course, analytics, roster, token] = await Promise.all([
    apiFetch<EditableCourse>(`/instructor/courses/${courseId}`),
    apiFetch<Analytics>(`/instructor/courses/${courseId}/analytics`),
    apiFetch<RosterRow[]>(`/instructor/courses/${courseId}/roster`),
    browserToken(),
  ]).catch((error: unknown) => {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) notFound();
    throw error;
  });

  return (
    <main className="container-wide">
      <p className="mono muted">
        <Link href="/instructor">Your courses</Link>
      </p>
      <h1>{course.title}</h1>
      <p className="mono muted">
        <span className={`badge badge-${course.status.toLowerCase()}`}>
          {COURSE_STATUS_LABEL[course.status]}
        </span>{' '}
        <Link href={`/courses/${course.slug}`}>See it as a student</Link>
      </p>

      <CourseEditor course={course} apiBaseUrl={PUBLIC_API_BASE_URL} token={token ?? ''} />

      <h2 className="section-head">Retention</h2>
      <div className="stat-row">
        <div className="stat">
          <span className="label">Enrolled</span>
          <span className="value">{analytics.enrolled}</span>
        </div>
        <div className="stat">
          <span className="label">Video lessons</span>
          <span className="value">{analytics.lessons.length}</span>
        </div>
        <div className="stat">
          <span className="label">Certificates</span>
          <span className="value">
            {roster.filter((row) => row.certificateSerial !== null).length}
          </span>
        </div>
      </div>
      <RetentionCharts lessons={analytics.lessons} />

      <h2 className="section-head">Roster</h2>
      {roster.length === 0 ? (
        <p className="empty">
          Nobody is enrolled yet.
          {course.status === 'PUBLISHED' ? '' : ' Publish the course so students can join.'}
        </p>
      ) : (
        <div className="table-wrap">
          <table className="table stack-table" data-testid="roster">
            <thead>
              <tr>
                <th>Student</th>
                <th>Status</th>
                <th className="num">Lessons done</th>
                <th>Certificate</th>
                <th>Access</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`roster-${row.student.email}`}
                  data-enrollment-id={row.id}
                >
                  <td>
                    {row.student.name ?? row.student.email}
                    <br />
                    <span className="mono muted">{row.student.email}</span>
                  </td>
                  <td data-label="Status">
                    <span className={`badge badge-${row.status.toLowerCase()}`}>
                      {ENROLLMENT_STATUS_LABEL[row.status]}
                    </span>
                  </td>
                  <td className="num" data-label="Lessons done">
                    {row.completedLessons}/{row.lessonCount}
                  </td>
                  <td className="mono" data-label="Certificate">
                    {row.certificateSerial ?? '—'}
                  </td>
                  <td data-label="Access">
                    <RosterControls
                      enrollmentId={row.id}
                      courseId={course.id}
                      status={row.status}
                      studentLabel={row.student.name ?? row.student.email}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
