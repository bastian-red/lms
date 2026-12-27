import type { VideoStatus } from '@lms/shared/client';

export interface VideoAssetState {
  status: VideoStatus;
  jobs: { status: string; attempts: number; maxAttempts: number }[];
}

export const VIDEO_STATUS_LABEL: Record<VideoStatus, string> = {
  PENDING: 'Waiting',
  PROCESSING: 'Processing',
  READY: 'Ready',
  FAILED: 'Failed',
};

/** Whether the server still has work to do on this video. */
export function isInProgress(asset: { status: VideoStatus } | null): boolean {
  return asset?.status === 'PENDING' || asset?.status === 'PROCESSING';
}

/** What is happening to an uploaded video, in a sentence. Null when it is ready. */
export function videoStep({ status, jobs }: VideoAssetState): string | null {
  const job = jobs[0];
  switch (status) {
    case 'READY':
      return null;
    case 'FAILED':
      return 'This video could not be processed. Upload it again or try another file.';
    case 'PROCESSING':
      return job && job.attempts > 1
        ? `Step 2 of 2: making the video qualities (try ${job.attempts} of ${job.maxAttempts}).`
        : 'Step 2 of 2: making the video qualities. This page updates by itself.';
    case 'PENDING':
      return job && job.attempts > 0
        ? `Try ${job.attempts} of ${job.maxAttempts} did not work. The next one starts by itself.`
        : 'Step 1 of 2: uploaded, waiting for its turn. This page updates by itself.';
  }
}
