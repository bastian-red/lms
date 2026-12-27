'use client';

import type { HeartbeatResult, LessonPlayback } from '@lms/shared/client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { createTokenSource } from '../lib/api-token';
import { LessonPlayer } from './lesson-player';
import { QuizForm } from './quiz-form';

/**
 * The lesson body: a player or a quiz, plus whatever follows from finishing it.
 *
 * A client component because completion changes the page without a navigation —
 * the "next lesson" affordance has to appear the moment the last second is
 * credited, not on a reload the student has no reason to perform.
 */
export function LessonView({
  lesson,
  token,
  apiBaseUrl,
  nextHref,
  courseHref,
}: {
  lesson: LessonPlayback;
  token: string;
  apiBaseUrl: string;
  nextHref: string | null;
  courseHref: string;
}) {
  const router = useRouter();
  const [tokens] = useState(() => createTokenSource(token));
  const [completed, setCompleted] = useState(lesson.completed);
  const [clamped, setClamped] = useState(false);
  const refreshed = useRef(lesson.completed);

  // Stable, because the player's timers are set up around it.
  const onProgress = useCallback(
    (progress: HeartbeatResult) => {
      setClamped(progress.clamped);
      if (!progress.completed) return;
      setCompleted(true);
      if (refreshed.current) return;
      refreshed.current = true;
      // Refresh the server components so the syllabus marker updates without a
      // full navigation.
      router.refresh();
    },
    [router],
  );

  return (
    <div>
      {lesson.kind === 'VIDEO' ? (
        <LessonPlayer
          lesson={lesson}
          tokens={tokens}
          apiBaseUrl={apiBaseUrl}
          onProgress={onProgress}
        />
      ) : lesson.quiz ? (
        <QuizForm
          lessonId={lesson.lessonId}
          quiz={lesson.quiz}
          tokens={tokens}
          apiBaseUrl={apiBaseUrl}
          bestScorePercent={lesson.bestScorePercent}
          alreadyPassed={lesson.quizPassed}
          onPassed={() => {
            setCompleted(true);
            router.refresh();
          }}
        />
      ) : (
        <p className="empty">
          This quiz has no questions yet. Your instructor still has to add them.
        </p>
      )}

      {clamped ? (
        <p className="notice mt-4" data-testid="progress-clamped">
          Some of that did not count. Progress grows with the time you spend watching, so playing
          faster or jumping ahead counts for less.
        </p>
      ) : null}

      {completed ? (
        <div className="notice notice-ok mt-4" role="status" data-testid="lesson-complete">
          <p>Lesson complete.</p>
          {nextHref ? (
            <Link href={nextHref} className="btn btn-primary" data-testid="next-lesson">
              Next lesson
            </Link>
          ) : (
            <Link href={courseHref} className="btn btn-primary" data-testid="back-to-course">
              Back to the course
            </Link>
          )}
        </div>
      ) : null}
    </div>
  );
}
