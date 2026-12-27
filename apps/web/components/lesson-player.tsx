'use client';

import type { HeartbeatResult, LessonPlayback } from '@lms/shared/client';
import Hls, { type ErrorData, type Events } from 'hls.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SignedOutError, tokenFetch, type TokenSource } from '../lib/api-token';
import { clock } from '../lib/clock';
import { drain, emptySampler, requeue, sample, type SamplerState } from '../lib/watch-intervals';

/**
 * The video player.
 *
 * Three jobs, and each one is a place a naive implementation gets it wrong:
 *
 *  1. **Play the encrypted stream.** hls.js handles AES-128 natively once it can
 *     fetch the key, which it does from the URL the API rewrote into the
 *     playlist. Safari plays HLS natively and ignores hls.js entirely, so both
 *     paths exist.
 *
 *  2. **Report what was actually watched.** Not `currentTime` — the ranges
 *     covered. The player samples its own position on a timer and accumulates
 *     contiguous runs, breaking the run whenever a seek moves the position by
 *     more than a sample's worth. That is what makes dragging the scrubber
 *     produce two short intervals instead of one long one.
 *
 *  3. **Survive an expired ticket.** Tickets live two hours; a lesson left open
 *     over lunch outlives one. A 403 on a segment or key fetch re-fetches the
 *     manifest once, which mints a fresh ticket, and playback resumes at the
 *     same position. A second refusal means the access is gone, and says so.
 */

/** How often the position is sampled, in milliseconds. */
const SAMPLE_MS = 1_000;
/** How often accumulated intervals are posted to the server. */
const BEAT_MS = 10_000;

/** How long to wait before another try after the network failed. */
const RETRY_MS = 3_000;

const NOT_SAVED = 'Your progress is not being saved. Check your connection; it will be sent again.';

interface Props {
  lesson: LessonPlayback;
  tokens: TokenSource;
  onProgress?: (progress: HeartbeatResult) => void;
  apiBaseUrl: string;
}

export function LessonPlayer({ lesson, tokens, onProgress, apiBaseUrl }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // A ref, not state: the sampler is advanced by a 1s timer and must not
  // re-render the component sixty times a minute. The reducer itself lives in
  // lib/watch-intervals.ts, where it is unit tested without a browser.
  const samplerRef = useRef<SamplerState>(emptySampler());

  // The page refreshes itself when a lesson completes. The place to resume from
  // is the one it was opened with, or a refresh would move a playing video.
  const [resumeAt] = useState(lesson.resumeAtSeconds);
  const [level, setLevel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [watched, setWatched] = useState(lesson.secondsWatched);

  /** Post whatever has accumulated. */
  const flush = useCallback(async () => {
    // Drained before the await, so an interval sampled while the request is in
    // flight belongs to the next beat rather than being dropped.
    const { intervals, state } = drain(samplerRef.current);
    samplerRef.current = state;

    try {
      if (intervals.length === 0) {
        // Keeps the token alive while the video is paused, so the last report on
        // the way out of the page never has to wait for a new one.
        await tokens.fresh();
        return;
      }
      const response = await tokenFetch(
        tokens,
        `${apiBaseUrl}/lessons/${lesson.lessonId}/progress`,
        // keepalive lets the last report finish after the tab is closed.
        { method: 'POST', body: JSON.stringify({ intervals }), keepalive: true },
      );
      if (response.status === 403) {
        setUnsaved(
          'You no longer have access to this lesson, so your progress is not being saved.',
        );
        return;
      }
      if (!response.ok) throw new Error(`Progress was refused with ${response.status}`);
      const result = (await response.json()) as HeartbeatResult;
      setUnsaved(null);
      setWatched(result.secondsWatched);
      onProgress?.(result);
    } catch (cause) {
      samplerRef.current = requeue(samplerRef.current, intervals);
      setUnsaved(cause instanceof SignedOutError ? cause.message : NOT_SAVED);
    }
  }, [apiBaseUrl, lesson.lessonId, onProgress, tokens]);

  // ---- Attach the stream -------------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    const manifest = lesson.manifestUrl;
    if (!video || !manifest) return;

    const manifestUrl = (): string => `${manifest}?token=${encodeURIComponent(tokens.current())}`;

    if (Hls.isSupported()) {
      const hls = new Hls({
        // The manifest is the only request that needs the bearer token; every
        // request after it carries a ticket in the URL that the API rewrote in.
        xhrSetup: (xhr, url) => {
          if (url.includes('/manifest.m3u8')) {
            xhr.setRequestHeader('authorization', `Bearer ${tokens.current()}`);
          }
        },
        enableWorker: true,
        lowLatencyMode: false,
        // Loading starts by hand, because it needs the position to start from.
        autoStartLoad: false,
      });

      let position = resumeAt;
      let playing = false;
      // 'asked' while a new manifest is on its way, 'renewed' until it has played.
      let access: 'ok' | 'asked' | 'renewed' = 'ok';
      let retry: ReturnType<typeof setTimeout> | undefined;

      /** Load the manifest again with a fresh token, and go on from the same second. */
      const reload = async (): Promise<void> => {
        // Read before the source is replaced, which puts the element back at zero.
        // Kept when a reload fails before the video has loaded.
        if (video.readyState > 0) {
          position = video.currentTime;
          playing = !video.paused;
        }
        try {
          await tokens.fresh();
          hls.loadSource(manifestUrl());
        } catch (cause) {
          setError(
            cause instanceof SignedOutError ? cause.message : 'This video could not be loaded.',
          );
        }
      };

      hls.on(Hls.Events.MANIFEST_PARSED as Events.MANIFEST_PARSED, () => {
        if (access === 'asked') access = 'renewed';
        hls.startLoad(position > 0 ? position : -1);
        if (playing) void video.play().catch(() => undefined);
      });

      hls.on(Hls.Events.FRAG_BUFFERED as Events.FRAG_BUFFERED, () => {
        if (access === 'renewed') access = 'ok';
        setError(null);
      });

      hls.on(Hls.Events.LEVEL_SWITCHED as Events.LEVEL_SWITCHED, (_event, data) => {
        const height = hls.levels[data.level]?.height;
        setLevel(height ? `${height}p` : null);
      });

      hls.on(Hls.Events.ERROR as Events.ERROR, (_event, data: ErrorData) => {
        const status = data.response?.code;
        if (status === 401 || status === 403) {
          // Either the ticket expired or access was revoked. A new manifest
          // tells the two apart: it mints a fresh ticket if the student is still
          // enrolled, and is refused again if they are not.
          const manifestRefused = data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR;
          if (access === 'renewed' || (access === 'asked' && manifestRefused)) {
            setError('You no longer have access to this video.');
            hls.stopLoad();
            return;
          }
          // A segment that was already on its way with the old ticket.
          if (access === 'asked') return;
          access = 'asked';
          setError('Reconnecting…');
          void reload();
          return;
        }
        if (!data.fatal) return;
        switch (data.type) {
          case Hls.ErrorTypes.NETWORK_ERROR:
            setError('The connection was lost. Trying again…');
            clearTimeout(retry);
            retry = setTimeout(() => void reload(), RETRY_MS);
            break;
          case Hls.ErrorTypes.MEDIA_ERROR:
            hls.recoverMediaError();
            break;
          default:
            setError('This video could not be played.');
            hls.destroy();
        }
      });

      hls.loadSource(manifestUrl());
      hls.attachMedia(video);

      return () => {
        clearTimeout(retry);
        hls.destroy();
      };
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // Safari. It plays HLS and handles AES-128 itself, but it cannot send an
      // Authorization header, so the token rides in the query string, which the
      // manifest route accepts for exactly this case.
      const start = (): void => {
        video.currentTime = resumeAt;
      };
      if (resumeAt > 0) video.addEventListener('loadedmetadata', start, { once: true });
      video.src = manifestUrl();
      return () => video.removeEventListener('loadedmetadata', start);
    }

    setError('This browser cannot play HLS video.');
    return;
  }, [lesson.manifestUrl, resumeAt, tokens]);

  // ---- Sample the position ----------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const sampler = setInterval(() => {
      const playing = !video.paused && !video.seeking && !video.ended;
      samplerRef.current = sample(samplerRef.current, video.currentTime, playing);
    }, SAMPLE_MS);

    const beat = setInterval(() => void flush(), BEAT_MS);

    // A student who closes the tab mid-lesson must not lose the last ten
    // seconds. `pagehide` fires where `beforeunload` does not on mobile Safari.
    const onLeave = (): void => void flush();
    window.addEventListener('pagehide', onLeave);
    video.addEventListener('pause', onLeave);

    return () => {
      clearInterval(sampler);
      clearInterval(beat);
      window.removeEventListener('pagehide', onLeave);
      video.removeEventListener('pause', onLeave);
      void flush();
    };
  }, [flush]);

  const percent =
    lesson.durationSeconds > 0 ? Math.min(100, (watched / lesson.durationSeconds) * 100) : 0;

  return (
    <div>
      <div className="player-frame">
        <video ref={videoRef} controls playsInline preload="metadata" data-testid="lesson-video" />
      </div>
      {error ? (
        <p className="notice mt-4" role="alert" data-testid="player-error">
          {error}
        </p>
      ) : null}
      <div className="player-bar">
        <span data-testid="rendition-readout" className="rendition-readout">
          Quality
          {lesson.renditions.map((rendition) => (
            <span
              key={rendition.name}
              className={`rendition-pill${level === rendition.name ? ' active' : ''}`}
            >
              {rendition.name}
              {level === rendition.name ? <span className="sr-only"> (playing)</span> : null}
            </span>
          ))}
        </span>
        {resumeAt > 0 ? (
          <span data-testid="resumed">
            Resumed at {clock(resumeAt)}{' '}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                if (videoRef.current) videoRef.current.currentTime = 0;
              }}
            >
              Start over
            </button>
          </span>
        ) : null}
      </div>
      <div className="mt-4">
        <div className="progress-line">
          <span>
            Watched{' '}
            <strong data-testid="seconds-watched" data-seconds={Math.floor(watched)}>
              {clock(watched)}
            </strong>{' '}
            of {clock(lesson.durationSeconds)}
          </span>
          <b data-testid="coverage-percent">{percent.toFixed(0)}%</b>
        </div>
        <div className="meter" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </div>
        {percent < lesson.completionPercent ? (
          <p className="progress-detail">
            The lesson is finished when you have watched {lesson.completionPercent}% of it.
          </p>
        ) : null}
      </div>
      {unsaved ? (
        <p className="notice mt-4" role="alert" data-testid="progress-unsaved">
          {unsaved}
        </p>
      ) : null}
    </div>
  );
}
