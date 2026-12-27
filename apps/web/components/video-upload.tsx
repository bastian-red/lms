'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { TokenSource } from '../lib/api-token';

/**
 * Direct-to-API upload with a real progress bar.
 *
 * `XMLHttpRequest`, not `fetch`, and that is not nostalgia: `fetch` still has no
 * upload progress event in any shipping browser, and a 500MB video with no
 * feedback is indistinguishable from a hung page.
 *
 * The file goes straight to the API rather than through a Server Action.
 * Server Actions buffer the whole body in the Next process before forwarding it,
 * which doubles peak memory and adds a second copy of the bytes for no benefit.
 */
export function VideoUpload({
  lessonId,
  apiBaseUrl,
  tokens,
  lessonTitle,
  replaces,
}: {
  lessonId: string;
  apiBaseUrl: string;
  tokens: TokenSource;
  /** Which lesson this uploads to. The editor lists several at once, so
      "Choose file" alone does not say which one a screen reader is on. */
  lessonTitle: string;
  /** A new file takes the place of a video that already plays. */
  replaces: boolean;
}) {
  const router = useRouter();
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File): Promise<void> => {
    setError(null);
    setPercent(0);

    let token: string;
    try {
      token = await tokens.fresh();
    } catch (cause) {
      setPercent(null);
      setError(cause instanceof Error ? cause.message : 'Upload failed. Try again.');
      return;
    }

    const body = new FormData();
    body.append('file', file);

    const request = new XMLHttpRequest();
    request.open('POST', `${apiBaseUrl}/instructor/lessons/${lessonId}/video`);
    request.setRequestHeader('authorization', `Bearer ${token}`);

    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) setPercent(Math.round((event.loaded / event.total) * 100));
    });
    request.addEventListener('load', () => {
      setPercent(null);
      if (request.status >= 200 && request.status < 300) {
        // The transcode is now queued. This shows the first step, and the editor
        // keeps asking until the video is ready or has failed.
        router.refresh();
        return;
      }
      try {
        const body = JSON.parse(request.responseText) as { message?: string };
        setError(body.message ?? `Upload failed (${request.status})`);
      } catch {
        setError(`Upload failed (${request.status})`);
      }
    });
    request.addEventListener('error', () => {
      setPercent(null);
      setError('Upload failed. Check your connection and try again.');
    });

    request.send(body);
  };

  return (
    <div className="mt-2">
      <label htmlFor={`upload-input-${lessonId}`}>
        {replaces ? 'Replace the video' : 'Upload a video'}
        <span className="sr-only"> of {lessonTitle}</span> (MP4, MOV, MKV or WebM)
      </label>
      <input
        id={`upload-input-${lessonId}`}
        type="file"
        accept="video/mp4,video/quicktime,video/x-matroska,video/webm"
        data-testid={`upload-${lessonId}`}
        disabled={percent !== null}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared, so choosing the same file again after a failure still counts.
          event.target.value = '';
          if (file) void upload(file);
        }}
      />
      {percent !== null ? (
        <div className="mt-2">
          <div className="progress-line">
            <span>{percent < 100 ? 'Uploading…' : 'Uploaded. Saving…'}</span>
            <b>{percent}%</b>
          </div>
          {/* role=progressbar so the percentage is announced, not just drawn. */}
          <div
            className="meter"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Upload progress for ${lessonTitle}`}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="job-error" role="alert" data-testid={`upload-error-${lessonId}`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
