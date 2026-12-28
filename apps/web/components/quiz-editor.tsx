'use client';

import type { UpsertQuizInput } from '@lms/shared/client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { saveQuizAction } from '../app/(console)/instructor/actions';

type Question = UpsertQuizInput['questions'][number];
type Kind = Question['kind'];
/** `key` keeps React and the radio groups steady while questions move. */
interface Draft extends Omit<Question, 'acceptedAnswers'> {
  key: number;
  /** One accepted answer per line. */
  accepted: string;
}

const KINDS: Record<Kind, string> = {
  SINGLE: 'One right answer',
  MULTI: 'Several right answers',
  TRUE_FALSE: 'True or false',
  SHORT_TEXT: 'Written answer',
};
const MAX_CHOICES = 10;
const EMPTY = { label: '', isCorrect: false };

/** The choices a question starts with, or keeps, when it becomes another kind. */
function choicesFor(kind: Kind, from: Draft): Draft['choices'] {
  if (kind === 'SHORT_TEXT') return [];
  if (kind === 'TRUE_FALSE') {
    return ['True', 'False'].map((label) => ({ label, isCorrect: false }));
  }
  if (from.choices.length === 0 || from.kind === 'TRUE_FALSE') return [EMPTY, EMPTY];
  // Going back to one right answer keeps the first of them.
  const first = from.choices.findIndex((choice) => choice.isCorrect);
  return kind === 'SINGLE'
    ? from.choices.map((choice, index) => ({ ...choice, isCorrect: index === first }))
    : from.choices;
}

export function QuizEditor({
  courseId,
  lessonId,
  initial,
}: {
  courseId: string;
  lessonId: string;
  initial: UpsertQuizInput;
}) {
  const nextKey = useRef(initial.questions.length);
  const [title, setTitle] = useState(initial.title);
  const [passingScore, setPassingScore] = useState(String(initial.passingScore));
  const [questions, setQuestions] = useState<Draft[]>(() =>
    initial.questions.map(({ acceptedAnswers, ...question }, key) => ({
      ...question,
      key,
      accepted: acceptedAnswers.join('\n'),
    })),
  );
  const [state, setState] = useState<'clean' | 'edited' | 'saved'>('clean');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const addButton = useRef<HTMLButtonElement>(null);
  const focusKey = useRef<number | null>(null);

  // Everything here lives in the page until it is saved.
  useEffect(() => {
    if (state !== 'edited') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  // A new question is where the next word gets typed.
  useEffect(() => {
    if (focusKey.current === null) return;
    document.getElementById(`prompt-${focusKey.current}`)?.focus();
    focusKey.current = null;
  }, [questions]);

  const edit = (change: (list: Draft[]) => Draft[]): void => {
    setQuestions(change);
    setState('edited');
  };
  const update = (key: number, change: (question: Draft) => Partial<Draft>): void =>
    edit((list) => list.map((q) => (q.key === key ? { ...q, ...change(q) } : q)));
  const move = (index: number, by: -1 | 1): void =>
    edit((list) => {
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by]!, next[index]!];
      return next;
    });

  const add = (): void => {
    const key = nextKey.current++;
    focusKey.current = key;
    edit((list) => [
      ...list,
      { key, kind: 'SINGLE', prompt: '', points: 1, accepted: '', choices: [EMPTY, EMPTY] },
    ]);
  };

  const save = (event: React.FormEvent): void => {
    event.preventDefault();
    start(async () => {
      const result = await saveQuizAction(courseId, lessonId, {
        title,
        passingScore: Number(passingScore),
        questions: questions.map(({ kind, prompt, points, choices, accepted }) => ({
          kind,
          prompt,
          points,
          choices,
          acceptedAnswers:
            kind === 'SHORT_TEXT' ? accepted.split('\n').filter((line) => line.trim()) : [],
        })),
      });
      setError(result.error ?? null);
      if (!result.error) setState('saved');
    });
  };

  return (
    <form className="quiz-editor" onSubmit={save}>
      <div className="card">
        <label>
          Quiz title
          <input
            required
            maxLength={160}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setState('edited');
            }}
          />
        </label>
        <label>
          Pass mark, %
          <input
            type="number"
            required
            min={0}
            max={100}
            value={passingScore}
            onChange={(event) => {
              setPassingScore(event.target.value);
              setState('edited');
            }}
          />
        </label>
      </div>

      {questions.length === 0 ? (
        <p className="empty">
          No questions yet. Students cannot finish the course until this quiz has some.
        </p>
      ) : null}

      {questions.map((question, index) => (
        <fieldset key={question.key} className="card" disabled={pending}>
          <legend>Question {index + 1}</legend>
          <label>
            Question
            <textarea
              id={`prompt-${question.key}`}
              required
              rows={2}
              maxLength={1000}
              value={question.prompt}
              onChange={(event) => update(question.key, () => ({ prompt: event.target.value }))}
            />
          </label>
          <label>
            Kind
            <select
              value={question.kind}
              onChange={(event) => {
                const kind = event.target.value as Kind;
                update(question.key, (q) => ({ kind, choices: choicesFor(kind, q) }));
              }}
            >
              {Object.entries(KINDS).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Points
            <input
              type="number"
              required
              min={1}
              max={20}
              value={question.points || ''}
              onChange={(event) =>
                update(question.key, () => ({ points: Number(event.target.value) }))
              }
            />
          </label>

          {question.kind === 'SHORT_TEXT' ? (
            <label>
              Accepted answers, one per line
              <textarea
                required
                rows={3}
                value={question.accepted}
                onChange={(event) => update(question.key, () => ({ accepted: event.target.value }))}
              />
            </label>
          ) : (
            <Choices
              question={question}
              onChange={(choices) => update(question.key, () => ({ choices }))}
            />
          )}

          <div className="row mt-4">
            <button
              type="button"
              className="btn"
              aria-label={`Move question ${index + 1} up`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              Up
            </button>
            <button
              type="button"
              className="btn"
              aria-label={`Move question ${index + 1} down`}
              disabled={index === questions.length - 1}
              onClick={() => move(index, 1)}
            >
              Down
            </button>
            <button
              type="button"
              className="btn"
              aria-label={`Remove question ${index + 1}`}
              onClick={() => {
                edit((list) => list.filter((q) => q.key !== question.key));
                addButton.current?.focus();
              }}
            >
              Remove
            </button>
          </div>
        </fieldset>
      ))}

      <div className="row mt-4">
        <button ref={addButton} type="button" className="btn" disabled={pending} onClick={add}>
          Add question
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={pending || questions.length === 0}
        >
          {pending ? 'Saving…' : 'Save quiz'}
        </button>
      </div>
      <p className="job-line mt-2" role="status">
        {state === 'edited'
          ? 'Not saved yet. Students still see the last saved version.'
          : state === 'saved'
            ? 'Saved. Students see these questions now.'
            : ''}
      </p>
      {error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function Choices({
  question,
  onChange,
}: {
  question: Draft;
  onChange: (choices: Draft['choices']) => void;
}) {
  const { choices, kind, key } = question;
  const several = kind === 'MULTI';
  const fixed = kind === 'TRUE_FALSE';
  return (
    <div role="group" aria-label="Choices">
      <p className="job-line">
        {several ? 'Mark every right answer.' : 'Mark the right answer.'} Students never see the
        marks.
      </p>
      {choices.map((choice, index) => {
        const name = fixed ? choice.label : `Choice ${index + 1}`;
        return (
          <div key={index} className="quiz-choice">
            <input
              type={several ? 'checkbox' : 'radio'}
              name={`right-${key}`}
              aria-label={`${name} is right`}
              // One radio of the group has to be picked before the form is sent.
              required={!several}
              checked={choice.isCorrect}
              onChange={(event) =>
                onChange(
                  choices.map((other, i) => ({
                    ...other,
                    isCorrect:
                      i === index ? event.target.checked : several ? other.isCorrect : false,
                  })),
                )
              }
            />
            {fixed ? (
              <span>{choice.label}</span>
            ) : (
              <input
                aria-label={name}
                required
                maxLength={300}
                value={choice.label}
                onChange={(event) =>
                  onChange(
                    choices.map((other, i) =>
                      i === index ? { ...other, label: event.target.value } : other,
                    ),
                  )
                }
              />
            )}
            {!fixed && choices.length > 2 ? (
              <button
                type="button"
                className="btn"
                aria-label={`Remove choice ${index + 1}`}
                onClick={() => onChange(choices.filter((_, i) => i !== index))}
              >
                Remove
              </button>
            ) : null}
          </div>
        );
      })}
      {!fixed && choices.length < MAX_CHOICES ? (
        <button type="button" className="btn" onClick={() => onChange([...choices, EMPTY])}>
          Add choice
        </button>
      ) : null}
    </div>
  );
}
