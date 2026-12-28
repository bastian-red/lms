'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import {
  addLessonAction,
  addModuleAction,
  setCourseStatusAction,
  type ActionState,
} from '../app/(console)/instructor/actions';
import { createTokenSource, type TokenSource } from '../lib/api-token';
import { clock } from '../lib/clock';
import { keepFields } from '../lib/submit-form';
import { isInProgress, VIDEO_STATUS_LABEL, videoStep } from '../lib/video-status';
import { SubmitButton } from './submit-button';
import { VideoUpload } from './video-upload';

/** How often the page asks how a video is going, while one is being processed. */
const POLL_MS = 4_000;

interface Lesson {
  id: string;
  title: string;
  kind: 'VIDEO' | 'QUIZ';
  isPreview: boolean;
  published: boolean;
  quiz: { id: string; title: string; _count: { questions: number } } | null;
  videoAsset: {
    status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
    durationSeconds: number;
    width: number;
    height: number;
    lastError: string | null;
    jobs: { status: string; attempts: number; maxAttempts: number }[];
  } | null;
}

interface Module {
  id: string;
  title: string;
  lessons: Lesson[];
}

interface Course {
  id: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  modules: Module[];
}

export function CourseEditor({
  course,
  apiBaseUrl,
  token,
}: {
  course: Course;
  apiBaseUrl: string;
  token: string;
}) {
  const router = useRouter();
  const [tokens] = useState(() => createTokenSource(token));

  const working = course.modules.some((module) =>
    module.lessons.some((lesson) => isInProgress(lesson.videoAsset)),
  );
  useEffect(() => {
    if (!working) return;
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, POLL_MS);
    return () => clearInterval(poll);
  }, [router, working]);

  return (
    <div>
      <PublishControl course={course} />

      <div className="syllabus" data-testid="course-modules">
        {course.modules.length === 0 ? (
          <p className="empty">No modules yet. Add the first one below, then its lessons.</p>
        ) : null}
        {course.modules.map((module) => (
          <section key={module.id} className="syllabus-module">
            <header>
              <span>{module.title}</span>
              <span>
                {module.lessons.length} {module.lessons.length === 1 ? 'lesson' : 'lessons'}
              </span>
            </header>
            {module.lessons.map((lesson) => (
              <LessonRow key={lesson.id} courseId={course.id} lesson={lesson} apiBaseUrl={apiBaseUrl} tokens={tokens} />
            ))}
            <NewLesson courseId={course.id} module={module} />
          </section>
        ))}
      </div>

      <NewModule courseId={course.id} />
    </div>
  );
}

function PublishControl({ course }: { course: Course }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const published = course.status === 'PUBLISHED';
  const empty = course.modules.every((module) => module.lessons.length === 0);

  return (
    <div>
      <button
        type="button"
        className={published ? 'btn' : 'btn btn-primary'}
        disabled={pending}
        data-testid={published ? 'unpublish-course' : 'publish-course'}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await setCourseStatusAction(course.id, published ? 'DRAFT' : 'PUBLISHED');
            if (result.error) setError(result.error);
          })
        }
      >
        {pending ? 'Working…' : published ? 'Unpublish' : 'Publish'}
      </button>
      <p className="job-line mt-2">
        {published
          ? 'In the catalog. Unpublishing closes it for enrolled students too.'
          : empty
            ? 'Only you can see it. It has no lessons yet.'
            : 'Only you can see it. Publishing puts it in the catalog.'}
      </p>
      {error ? (
        <p className="notice" role="alert" data-testid="publish-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function LessonRow({
  courseId,
  lesson,
  apiBaseUrl,
  tokens,
}: {
  courseId: string;
  lesson: Lesson;
  apiBaseUrl: string;
  tokens: TokenSource;
}) {
  const asset = lesson.videoAsset;
  const step = asset ? videoStep(asset) : null;
  return (
    <div className="editor-lesson">
      <div className="lesson-row bare">
        <span className="grow">{lesson.title}</span>
        <span className="badge">{lesson.kind === 'VIDEO' ? 'Video' : 'Quiz'}</span>
        {lesson.isPreview ? <span className="badge">Free</span> : null}
        {asset ? (
          <span
            className={`badge badge-${asset.status.toLowerCase()}`}
            data-testid={`asset-status-${lesson.id}`}
          >
            {VIDEO_STATUS_LABEL[asset.status]}
          </span>
        ) : null}
      </div>

      {lesson.kind === 'VIDEO' ? (
        <>
          {asset ? null : (
            <p className="job-line">No video yet. Students cannot open or finish this lesson.</p>
          )}
          <p className="job-line" role="status" data-testid={`asset-step-${lesson.id}`}>
            {step}
          </p>
          {asset?.status === 'READY' ? (
            <p className="job-line">
              {asset.width}×{asset.height} · {clock(asset.durationSeconds)}
            </p>
          ) : null}
          {asset?.lastError ? (
            <details className="job-details">
              <summary>What the server said</summary>
              <pre className="job-error" data-testid={`asset-error-${lesson.id}`}>
                {asset.lastError}
              </pre>
            </details>
          ) : null}
          <VideoUpload
            lessonId={lesson.id}
            lessonTitle={lesson.title}
            apiBaseUrl={apiBaseUrl}
            tokens={tokens}
            replaces={asset?.status === 'READY'}
          />
        </>
      ) : (
        <>
          <p className="job-line">
            {lesson.quiz
              ? `${lesson.quiz._count.questions} ${lesson.quiz._count.questions === 1 ? 'question' : 'questions'}`
              : 'No questions yet. Students cannot finish the course until it has some.'}
          </p>
          <Link
            className="btn"
            href={`/instructor/courses/${courseId}/lessons/${lesson.id}/quiz`}
            aria-label={`${lesson.quiz ? 'Edit' : 'Write'} the questions of ${lesson.title}`}
          >
            {lesson.quiz ? 'Edit the questions' : 'Write the questions'}
          </Link>
        </>
      )}
    </div>
  );
}

/** Empties the form after a success, so the next title can be typed at once. */
function useResetOnSuccess(state: ActionState) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.added) form.current?.reset();
  }, [state]);
  return form;
}

function NewLesson({ courseId, module }: { courseId: string; module: Module }) {
  const [state, action] = useActionState<ActionState, FormData>(addLessonAction, {});
  const form = useResetOnSuccess(state);
  return (
    <form
      ref={form}
      action={action}
      onSubmit={keepFields(action)}
      className="editor-lesson"
      aria-label={`New lesson in ${module.title}`}
    >
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="moduleId" value={module.id} />
      <label>
        New lesson
        <input name="title" required maxLength={160} data-testid={`lesson-title-${module.id}`} />
      </label>
      <label>
        Kind
        <select name="kind" data-testid={`lesson-kind-${module.id}`}>
          <option value="VIDEO">Video</option>
          <option value="QUIZ">Quiz</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" name="isPreview" />
        Free: anyone signed in can watch it. A course has one free lesson.
      </label>
      <p className="mt-4">
        <SubmitButton pendingLabel="Adding…" testId={`add-lesson-${module.id}`}>
          Add lesson
        </SubmitButton>
      </p>
      {state.error ? (
        <p className="notice" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

function NewModule({ courseId }: { courseId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addModuleAction, {});
  const form = useResetOnSuccess(state);
  return (
    <form ref={form} action={action} onSubmit={keepFields(action)} className="card mt-4">
      <input type="hidden" name="courseId" value={courseId} />
      <label>
        New module
        <input name="title" required maxLength={160} data-testid="module-title" />
      </label>
      <p className="mt-4">
        <SubmitButton pendingLabel="Adding…" testId="add-module">
          Add module
        </SubmitButton>
      </p>
      {state.error ? (
        <p className="notice" role="alert" data-testid="module-error">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
