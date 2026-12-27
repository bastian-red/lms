import type { Metadata } from 'next';
import Link from 'next/link';
import { MessagePage } from '../components/message-page';
import { Nav } from '../components/nav';

export const metadata: Metadata = { title: 'Not found' };

export default function NotFound() {
  return (
    <div data-surface="learn">
      <Nav />
      <MessagePage title="There is nothing at this address">
        <p className="muted">The link may be old, or the course may no longer be published.</p>
        <Link href="/" className="btn btn-primary">
          See the courses
        </Link>
      </MessagePage>
    </div>
  );
}
