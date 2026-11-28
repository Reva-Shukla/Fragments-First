import { useEffect, useState } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import PublicDemoSwitch from '../common/PublicDemoSwitch';
import { SidebarBrandHeader, SidebarDecorativeFooter } from '../layout/SidebarChrome';
import KintsugiHeartEmblem from '../landing/KintsugiHeartEmblem';
import {
  Home,
  PenTool,
  FileCheck2,
  ShieldCheck,
  Receipt,
  UserCheck,
  HelpCircle,
  LogOut,
  Menu,
  X,
  Sparkles,
} from 'lucide-react';

const NAV_BASE_ITEMS = [
  { subpath: '/dashboard', icon: Home, label: 'Patient Dashboard' },
  { subpath: '/statement', icon: PenTool, label: 'Health History Narrative' },
  { subpath: '/submissions', icon: FileCheck2, label: 'My Submissions' },
  { subpath: '/redaction', icon: ShieldCheck, label: 'Supporting Records' },
  { subpath: '/receipts', icon: Receipt, label: 'Privacy & Consent' },
  { subpath: '/privacy', icon: UserCheck, label: 'Account Security' },
  { subpath: '/help', icon: HelpCircle, label: 'Help & Resources' },
];

export default function VictimLayout({ children }) {
  const { displayName, logout, isDemoSession, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Preserve whichever prefix the user navigated with (/patient or /victim)
  const isPatientPrefix = location.pathname.startsWith('/patient');
  const basePrefix = isPatientPrefix ? '/patient' : '/victim';

  const navItems = NAV_BASE_ITEMS.map((item) => ({
    ...item,
    path: `${basePrefix}${item.subpath}`,
    altPath: `${isPatientPrefix ? '/victim' : '/patient'}${item.subpath}`,
  }));

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const patientSessionSlot = (
    <div className="ff-sidebar-patient-session">
      <span className="ff-sidebar-alias-dot" aria-hidden="true" />
      <span className="ff-sidebar-alias-name" title={displayName || 'Patient Account'}>
        {displayName || 'Patient Account'}
      </span>
      {isDemoSession && <span className="ff-sidebar-demo-pill">Demo</span>}
    </div>
  );

  const sidebar = (
    <aside
      id="victim-sidebar-nav"
      className={`ff-sidebar ff-sidebar-patient victim-sidebar${sidebarOpen ? ' open' : ''}`}
      aria-label="Patient Portal navigation"
    >
      <SidebarBrandHeader
        subtitle="Patient Portal"
        homeTo={`${basePrefix}/dashboard`}
        onNavigate={() => setSidebarOpen(false)}
        showCloseButton={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        badgeSlot={patientSessionSlot}
      />

      {/* Independent Scrollable Navigation */}
      <nav className="ff-sidebar-nav custom-nav-scrollbar" aria-label="Patient sections">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            location.pathname === item.path || location.pathname === item.altPath;
          return (
            <NavLink
              key={item.subpath}
              to={item.path}
              className={`ff-sidebar-pill${isActive ? ' active' : ''}`}
              onClick={() => setSidebarOpen(false)}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              <span className="ff-sidebar-pill-label">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Unobstructed Sign Out Control */}
      <div className="ff-sidebar-actions-bar">
        <button
          type="button"
          id="sidebar-logout-btn"
          className="ff-sidebar-logout"
          onClick={handleLogout}
        >
          <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="ff-sidebar-pill-label">Sign Out Safely</span>
        </button>
      </div>

      {/* Bottom Cursive Quote, Arc Flourish & Layered Waves */}
      <SidebarDecorativeFooter
        quoteLines={['Every fragment', 'deserves to be', 'heard.']}
      />
    </aside>
  );

  return (
    <div className="victim-layout">
      {/* Mobile Drawer Scrim */}
      <div
        className={`sidebar-overlay${sidebarOpen ? ' visible' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      {sidebar}

      <div className="victim-content-column">
        {/* Mobile Header */}
        <header className="mobile-header">
          <Link to={`${basePrefix}/dashboard`} className="mobile-brand-link">
            <KintsugiHeartEmblem staticEmblem outlineSilhouette size="sm" />
            <span className="font-brand text-base font-semibold text-[#FCFBF9]">
              Fragments First
            </span>
          </Link>
          <button
            type="button"
            id="mobile-menu-btn"
            className="mobile-menu-btn"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={sidebarOpen}
            aria-controls="victim-sidebar-nav"
          >
            {sidebarOpen ? (
              <X className="w-5 h-5 text-[#FCFBF9]" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5 text-[#FCFBF9]" aria-hidden="true" />
            )}
          </button>
        </header>

        {/* Restrained Ambient Lighting */}
        <div
          className="fixed top-[-10%] left-[-5%] w-[45vw] h-[45vw] rounded-full bg-gradient-to-br from-[#C5A77B]/10 via-transparent to-transparent blur-[140px] pointer-events-none z-0"
          aria-hidden="true"
        />
        <div
          className="fixed bottom-[-10%] right-[-5%] w-[45vw] h-[45vw] rounded-full bg-gradient-to-tl from-[#294D6B]/10 via-transparent to-transparent blur-[150px] pointer-events-none z-0"
          aria-hidden="true"
        />

        {/* Main Workspace Canvas */}
        <main className="victim-main relative z-10">
          {isDemoSession && (
            <div id="patient-demo-banner" className="victim-demo-banner">
              <Sparkles className="w-3.5 h-3.5 text-[#805C30] shrink-0" aria-hidden="true" />
              {user?.is_public_demo ? <PublicDemoSwitch /> : <span>Demo Environment — Fictional Data</span>}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
