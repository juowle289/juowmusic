import { Outlet } from 'react-router-dom';
import AuthShowcase from '@/components/AuthShowcase';

/** Layout for login/signup - no site header, no global audio player. Animated
 * brand panel on the left (large screens), the form on the right. */
export default function AuthLayout() {
  return (
    <div className="grid min-h-screen bg-[#efeff1] lg:grid-cols-[1.1fr_1fr]">
      <AuthShowcase />
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <Outlet />
      </div>
    </div>
  );
}
