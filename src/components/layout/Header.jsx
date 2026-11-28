import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { 
  Menu, 
  Bell, 
  ShieldCheck, 
  UserCheck, 
  ChevronDown, 
  FolderGit2,
  Check,
  LogOut,
  Sparkles
} from 'lucide-react';
import { useCase } from '../../context/CaseContext';
import { useAuth } from '../../context/AuthContext';
import PublicDemoSwitch from '../common/PublicDemoSwitch';

function getConsentScope(caseItem) {
  if (
    caseItem.patientConsentGranted !== true ||
    caseItem.patientConsentRevoked !== false ||
    caseItem.patientConsentScope === 'none'
  ) {
    return 'No active consent';
  }
  if (caseItem.patientConsentExpiresAt) {
    const expiresAt = new Date(caseItem.patientConsentExpiresAt).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return 'Consent expired';
  }
  if (caseItem.patientConsentScope === 'approved_only') return 'Approved narratives only';
  if (caseItem.patientConsentScope === 'all_submitted') return 'Legacy sharing disabled';
  return 'Not provided';
}

export const Header = ({ onMenuClick }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { cases, currentCase, selectCase, auditLogs } = useCase();
  const { currentUser, logout, isDemoSession } = useAuth();
  const [showRoleMenu, setShowRoleMenu] = useState(false);
  const [showCaseMenu, setShowCaseMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const consentScope = getConsentScope(currentCase);

  const handleLogout = async () => {
    await logout();
    navigate(location.pathname.startsWith('/professional') ? '/professional/login' : '/authority/login');
  };

  return (
    <header className="h-16 bg-[#FCFBF9]/95 backdrop-blur-xl border-b border-[#D8D2C6] px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30 shadow-[0_2px_14px_rgba(23,45,70,0.03)]">
      {/* Left: Mobile Toggle & Active Case Switcher */}
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuClick}
          className="lg:hidden p-2 text-[#5E7A91] hover:text-[#172D46] hover:bg-[#E8E4DC]/50 rounded-xl transition-colors"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Case Switcher Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setShowCaseMenu(!showCaseMenu);
              setShowRoleMenu(false);
            }}
            className="flex items-center gap-2.5 px-3.5 py-1.5 bg-[#F8F6F1] hover:bg-[#E8E4DC]/60 border border-[#D8D2C6] hover:border-[#294D6B] rounded-xl text-xs transition-all shadow-2xs group"
          >
            <FolderGit2 className="w-3.5 h-3.5 text-[#294D6B]" />
            <div className="text-left hidden sm:block">
              <span className="text-[10px] text-[#294D6B] font-sans uppercase tracking-wider block leading-none font-bold">ACTIVE PATIENT HISTORY</span>
              <span className="font-mono font-bold text-[#172D46] leading-none text-xs">{currentCase.id}</span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#294D6B] ml-1" />
          </button>

          {showCaseMenu && (
            <div 
              className="absolute left-0 mt-2 w-80 bg-[#FCFBF9]/98 backdrop-blur-2xl border border-[#D8D2C6] rounded-2xl shadow-[0_16px_40px_rgba(23,45,70,0.15)] p-2 z-50 text-xs"
              onClick={() => setShowCaseMenu(false)}
            >
              <div className="px-3 py-1.5 text-[10px] font-sans uppercase tracking-wider text-[#294D6B] font-bold border-b border-[#D8D2C6]">
                Switch Patient History
              </div>
              <div className="mt-1 space-y-1">
                {cases.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => selectCase(c.id)}
                    className={`w-full text-left p-2.5 rounded-xl flex items-start justify-between transition-all ${
                      c.id === currentCase.id
                        ? 'bg-[#E8E4DC]/80 border border-[#D8D2C6] text-[#172D46]'
                        : 'hover:bg-[#F8F6F1] text-[#233B54]'
                    }`}
                  >
                    <div>
                      <div className="font-mono font-bold text-xs text-[#294D6B]">{c.id}</div>
                      <div className="font-sans text-[11px] text-[#5E7A91] line-clamp-1 mt-0.5">{c.title}</div>
                      <div className="text-[10px] text-[#5E7A91] mt-1 font-sans">
                        <span className="px-1.5 py-0.5 bg-white text-[#294D6B] rounded border border-[#D8D2C6] font-medium">
                          Record status: {c.status}
                        </span>
                      </div>
                    </div>
                    {c.id === currentCase.id && <Check className="w-4 h-4 text-[#294D6B] shrink-0 mt-0.5" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Subtle Demo Environment Indicator */}
        {isDemoSession && (
          <div
            id="professional-demo-banner"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FAF6EF] border border-[#C5A77B]/60 text-[11px] font-mono font-semibold text-[#8E6E3C] shadow-2xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#C5A77B] shrink-0" />
            {currentUser?.is_public_demo ? <PublicDemoSwitch /> : <span>Demo Environment — Fictional Data</span>}
          </div>
        )}
      </div>

      {/* Right Controls: Role Switcher, Clearance Badge, Notifications */}
      <div className="flex items-center gap-2.5">
        {/* Role Switcher Pill */}
        <div className="relative">
          <button
            onClick={() => {
              setShowRoleMenu(!showRoleMenu);
              setShowCaseMenu(false);
            }}
            className="flex items-center gap-2 px-3.5 py-1.5 bg-[#F8F6F1] hover:bg-[#E8E4DC]/60 border border-[#D8D2C6] rounded-xl text-xs transition-all shadow-2xs"
          >
            <UserCheck className="w-3.5 h-3.5 text-[#294D6B]" />
            <span className="hidden md:inline text-[#172D46] font-sans font-bold">
              {currentUser?.role === 'admin' ? 'Administrator' : 'Professional'}
            </span>
            <ChevronDown className="w-3 h-3 text-[#294D6B]" />
          </button>

          {showRoleMenu && (
            <div 
              className="absolute right-0 mt-2 w-72 bg-[#FCFBF9]/98 backdrop-blur-2xl border border-[#D8D2C6] rounded-2xl shadow-[0_16px_40px_rgba(23,45,70,0.15)] p-3 z-50 text-xs"
              onClick={() => setShowRoleMenu(false)}
            >
              <div className="px-1 py-1 text-[10px] font-sans uppercase tracking-wider text-[#294D6B] font-bold border-b border-[#D8D2C6] mb-2">
                Professional Session
              </div>
              <div className="space-y-1.5 p-2.5 bg-[#F8F6F1] rounded-xl border border-[#D8D2C6]/60">
                <div className="font-serif-clean font-bold text-sm text-[#172D46]">{currentUser?.name || 'Professional'}</div>
                <div className="font-mono text-[11px] text-[#5E7A91] truncate">{currentUser?.email}</div>
                <div className="flex items-center gap-1.5 pt-1">
                  <span className="px-2 py-0.5 rounded-full bg-[#294D6B] text-[#E8E4DC] font-mono text-[9px] font-bold uppercase tracking-wider">
                    {currentUser?.role === 'admin' ? 'ADMIN' : 'PROFESSIONAL'}
                  </span>
                  <span className="text-[10px] text-[#5E7A91]">Authenticated session</span>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-[#D8D2C6]">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-2 px-3 rounded-xl text-left text-xs font-semibold text-[#9B2C2C] hover:bg-[#9B2C2C]/10 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Patient consent scope */}
        <div className="hidden sm:flex items-center gap-1.5 px-3 py-1 bg-white border border-[#D8D2C6] rounded-lg text-[10px] font-mono font-bold text-[#172D46] shadow-2xs">
          <ShieldCheck className="w-3.5 h-3.5 text-[#294D6B]" />
          <span className="truncate max-w-[150px] text-[#294D6B]" title={consentScope}>Consent: {consentScope}</span>
        </div>

        {/* Notifications Trigger with Antique Gold Dot */}
        <div className="relative">
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="p-2 text-[#5E7A91] hover:text-[#294D6B] hover:bg-[#E8E4DC]/50 rounded-xl relative transition-colors"
            title="Access activity"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#C5A77B] rounded-full animate-ping" />
            <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#C5A77B] rounded-full shadow-[0_0_6px_#C5A77B]" />
          </button>

          {showNotifications && (
            <div 
              className="absolute right-0 mt-2 w-80 bg-[#FCFBF9]/98 backdrop-blur-2xl border border-[#D8D2C6] rounded-2xl shadow-[0_16px_40px_rgba(23,45,70,0.15)] p-3 z-50 text-xs"
              onClick={() => setShowNotifications(false)}
            >
              <div className="flex items-center justify-between pb-2 border-b border-[#D8D2C6] mb-2">
                <span className="font-serif-clean font-bold text-[#172D46]">Access Activity</span>
                <span className="text-[10px] font-sans font-bold text-[#172D46] bg-[#C5A77B] px-2 py-0.5 rounded-full border border-[#A88A5E]">
                  {Math.min(auditLogs.length, 3)} RECENT
                </span>
              </div>
              <div className="space-y-2">
                {auditLogs.length === 0 ? (
                  <div className="p-3 text-center text-[11px] text-[#5E7A91]">
                    No recent case audit events.
                  </div>
                ) : (
                  auditLogs.slice(0, 3).map((log) => (
                    <div key={log.id} className="p-2.5 bg-white rounded-xl border border-[#D8D2C6] hover:border-[#294D6B] transition-colors shadow-2xs">
                      <div className="flex items-center justify-between text-[10px] text-[#294D6B] font-mono font-bold">
                        <span>{log.actionType}</span>
                        <span className="font-sans text-[10px] text-[#5E7A91]">
                          {log.timestamp ? new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Logged'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#233B54] mt-1 leading-relaxed font-sans line-clamp-2">
                        {log.details}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
