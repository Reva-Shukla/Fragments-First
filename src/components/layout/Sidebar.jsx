import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Home,
  FileText,
  Search,
  BookOpen,
  Users,
  Clock,
  CheckCircle2,
  ShieldCheck,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { SidebarBrandHeader, SidebarDecorativeFooter } from './SidebarChrome';

const NAV_BASE_ITEMS = [
  { subpath: '/dashboard', label: 'Clinical Overview', icon: Home },
  { subpath: '/cases', label: 'Patient Records', icon: Users },
  { subpath: '/statement-review', label: 'Narrative Review', icon: FileText },
  { subpath: '/evidence', label: 'Supporting Documents', icon: Search },
  { subpath: '/claim-verification', label: 'Information Consistency', icon: CheckCircle2 },
  { subpath: '/timeline', label: 'Patient History Timeline', icon: Clock },
  { subpath: '/reports', label: 'Patient History Reports', icon: BookOpen },
  { subpath: '/audit-logs', label: 'Access & Audit Logs', icon: ShieldCheck },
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
          subtitle="Clinical Documentation"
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
