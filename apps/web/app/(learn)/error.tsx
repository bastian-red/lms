'use client';

import { FailurePage } from '../../components/failure-page';

export default function RouteError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <FailurePage retry={retry} digest={error.digest} />;
}
