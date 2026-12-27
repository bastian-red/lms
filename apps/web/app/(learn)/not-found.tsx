import Link from 'next/link';
import { MessagePage } from '../../components/message-page';

/** The same words as the root page. The surrounding layout already draws the nav. */
export default function NotFound() {
  return (
    <MessagePage title="There is nothing at this address">
      <p className="muted">The link may be old, or the course may no longer be published.</p>
      <Link href="/" className="btn btn-primary">
        See the courses
      </Link>
    </MessagePage>
  );
}
