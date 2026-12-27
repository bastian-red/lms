import Link from 'next/link';
import { MessagePage } from '../../components/message-page';

export default function NotFound() {
  return (
    <MessagePage title="This course is not here">
      <p className="muted">It may have been removed, or it belongs to another instructor.</p>
      <Link href="/instructor" className="btn btn-primary">
        Your courses
      </Link>
    </MessagePage>
  );
}
