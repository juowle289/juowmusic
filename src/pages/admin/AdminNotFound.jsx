import { Link } from 'react-router-dom';
import useDocumentTitle from '@/hooks/useDocumentTitle';

/** Unknown /admin/... URL (it used to render an empty page inside the admin shell). */
export default function AdminNotFound() {
  useDocumentTitle('Admin · Not found');
  return (
    <div className="max-w-md">
      <h1 className="mb-2 font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Page not found</h1>
      <p className="mb-4 text-sm text-muted-foreground">There is no admin page at this address.</p>
      <Link to="/admin" className="text-sm text-[#8a6d00] underline-offset-4 hover:underline dark:text-juow-accent">
        &larr; Back to the dashboard
      </Link>
    </div>
  );
}
