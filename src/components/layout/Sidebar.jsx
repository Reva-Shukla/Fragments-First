import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Home,
  FileText,
  Search,
  BookOpen,
  Headphones,
  Clock,
  Share2,
  CheckCircle2,
  GitFork,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SidebarBrandHeader, SidebarDecorativeFooter } from './SidebarChrome';

const NAV_BASE_ITEMS = [
  { subpath: '/dashboard', label: 'Professional Dashboard', icon: Home },
  { subpath: '/cases', label: 'Assigned Cases', icon: FileText },
  { subpath: '/evidence', label: 'Supporting Evidence', icon: Search },
  { subpath: '/statement-review', label: 'Narrative Review', icon: FileText },
  { subpath: '/timeline', label: 'Case Timeline', icon: Clock },
  { subpath: '/correlation', label: 'Record Correlation', icon: Share2 },
  { subpath: '/claim-verification', label: 'Claim Verification', icon: CheckCircle2 },
  { subpath: '/root-cause', label: 'Case Analysis', icon: GitFork },
  { subpath: '/reports', label: 'Reports', icon: BookOpen },
  { subpath: '/audit-logs', label: 'Audit Logs', icon: Headphones },
];

export const Sidebar = ({ mobileOpen, setMobileOpen }) => {
  const { logout } = useAuth();
  const location = useLocation();

  const isProfessionalPrefix = location.pathname.startsWith('/professional');
  const basePrefix = isProfessionalPrefix ? '/professional' : '/authority';

  const navItems = NAV_BASE_ITEMS.map((item) => ({
    ...item,
    path: `${basePrefix}${item.subpath}`,
    altPath: `${isProfessionalPrefix ? '/authority' : '/professional'}${item.subpath}`,
  }));

  useEffect(() => {
    if (!mobileOpen || !setMobileOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, setMobileOpen]);

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-[#0a1827]/60 backdrop-blur-xs z-40 lg:hidden"
          onClick={() => setMobileOpen?.(false)}
          aria-hidden="true"
        />
      )}

      <aside
        id="professional-sidebar-nav"
        aria-label="Professional workspace navigation"
        className={`ff-sidebar ff-sidebar-professional transition-transform duration-200 ease-in-out ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <SidebarBrandHeader
          subtitle="Professional Review"
          homeTo={`${basePrefix}/dashboard`}
          onNavigate={() => setMobileOpen?.(false)}
          showCloseButton={Boolean(mobileOpen)}
          onCloseMobile={() => setMobileOpen?.(false)}
        />

        {/* Independent Scrollable Navigation */}
        <nav
          className="ff-sidebar-nav custom-nav-scrollbar"
          aria-label="Professional sections"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              location.pathname === item.path || location.pathname === item.altPath;
            return (
              <NavLink
                key={item.subpath}
                to={item.path}
                onClick={() => setMobileOpen && setMobileOpen(false)}
                className={`ff-sidebar-pill${isActive ? ' active' : ''}`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="ff-sidebar-pill-label">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Unobstructed Logout Control */}
        <div className="ff-sidebar-actions-bar">
          <button
            type="button"
            id="authority-sidebar-logout-btn"
            onClick={logout}
            className="ff-sidebar-logout"
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="ff-sidebar-pill-label">Logout</span>
          </button>
        </div>

        {/* Bottom Cursive Quote, Arc Flourish & Layered Waves */}
        <SidebarDecorativeFooter
          quoteLines={['Every fragment', 'brings us closer', 'to the truth.']}
        />
      </aside>
    </>
  );
};
