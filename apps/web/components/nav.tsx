import Link from 'next/link';
import { signOut } from '@/app/login/actions';
import { currentUser } from '@/lib/auth';
import { listMyInvitations } from '@/lib/services/orgs';
import { adminDb } from '@/lib/supabase/admin';
import { NavLinks } from './nav-links';
import { ThemeToggle } from './theme-toggle';

export async function Nav() {
  const user = await currentUser();
  let pending = 0;
  if (user) {
    try {
      pending = (await listMyInvitations(adminDb(), user.email ?? '')).length;
    } catch (e) {
      console.error('[nav]', e);
    }
  }
  const links = [
    { href: '/', label: '市集' },
    ...(user ? [{ href: '/projects', label: '我的專案' }, { href: '/cloud', label: '我的雲端' }, { href: '/orgs', label: pending > 0 ? `組織 (${pending})` : '組織' }, { href: '/creator', label: '我上架的 agent' }] : []),
  ];
  return (
    // 安全區域加在 header（底色延伸到瀏海旁），nav 的 px-4 不動，連結列的 -mx-4 滿版才對得上
    <header id="site-nav" className="material scroll-edge sticky top-0 z-30 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]">
      <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
        <Link href="/" className="font-display text-xl font-bold text-ink">AgentHub</Link>

        {/* 帳號區在手機排第一行右側，桌面排最右 */}
        <div className="ml-auto flex items-center gap-3 text-sm sm:order-last">
          <ThemeToggle />
          {user ? (
            <>
              <span className="hidden text-muted md:inline">{user.email}</span>
              <form action={signOut}>
                <button className="btn btn-secondary btn-sm">登出</button>
              </form>
            </>
          ) : (
            <Link href="/login" className="btn btn-primary btn-sm">登入</Link>
          )}
        </div>

        {/* 頁面連結：手機獨占第二行、可橫向捲；桌面接在品牌後面 */}
        <div className="-mx-4 flex w-[calc(100%+2rem)] gap-x-1 overflow-x-auto whitespace-nowrap scrollbar-none px-3 pb-1 sm:mx-0 sm:w-auto sm:overflow-visible sm:p-0">
          <NavLinks links={links} />
        </div>
      </nav>
    </header>
  );
}
