import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import {
  KeyRound,
  Mail,
  ArrowRight,
  AlertCircle,
  Fingerprint,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api/client';
import AuthLayout from '../components/auth/AuthLayout';
import AuthPasswordField from '../components/auth/AuthPasswordField';

export const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, demoLogin, logout } = useAuth();
  const basePrefix = location.pathname.startsWith('/professional') ? '/professional' : '/authority';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  const forgotTriggerRef = useRef(null);
  const recoveryCloseRef = useRef(null);

  useEffect(() => {
    let active = true;
    authApi
      .getDemoStatus()
      .then(({ data }) => {
        if (active) {
          setDemoEnabled(Boolean(data?.enabled && data?.allowed_roles?.includes('investigator')));
        }
      })
      .catch(() => {
        if (active) setDemoEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Accessible Escape-key handling and focus management for the informational dialog
  useEffect(() => {
    if (!showForgotPassword) return undefined;

    const focusTimer = setTimeout(() => {
      recoveryCloseRef.current?.focus();
    }, 0);

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowForgotPassword(false);
        forgotTriggerRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showForgotPassword]);

  const closeRecoveryDialog = () => {
    setShowForgotPassword(false);
    setTimeout(() => {
      forgotTriggerRef.current?.focus();
    }, 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const nextErrors = {};
    if (!email.trim()) nextErrors.email = 'Authorized account email is required.';
    if (!password) nextErrors.password = 'Password is required.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const user = await login(email.trim().toLowerCase(), password);

      // Verify authorized professional role — patient accounts cannot enter this portal
      if (user.role === 'victim') {
        await logout();
        setErrorMessage(
          'Access denied. This portal is restricted to authorized healthcare, clinical oversight, and legal personnel.'
        );
        return;
      }

      navigate(`${basePrefix}/dashboard`);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (typeof detail === 'string') {
        setErrorMessage(detail);
      } else if (Array.isArray(detail)) {
        setErrorMessage(detail[0]?.msg || 'Validation error.');
      } else {
        setErrorMessage('Unable to verify credentials. Please check your email and password.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setErrorMessage('');
    setFieldErrors({});
    setDemoLoading(true);
    try {
      const user = await demoLogin('investigator');
      if (user.role === 'victim') {
        await logout();
        setErrorMessage('Access denied. Authorized professional demo role required.');
        return;
      }
      navigate(`${basePrefix}/dashboard`);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (typeof detail === 'string') {
        setErrorMessage(detail);
      } else {
        setErrorMessage(
          'Professional demo login unavailable. Ensure LOCAL_DEMO_MODE=True in backend configuration.'
        );
      }
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <AuthLayout
      variant="professional"
      badgeLabel="Authorized Personnel · Clinical & Medico-Legal Review"
      headline="Clarity with compassion."
      cursiveAccent="Every detail matters."
      supportingText="Sign in to access patient-authorized narratives, corroborated clinical chronologies, and supporting records under structured consent oversight."
      asideNoteTitle="Role-Verified Access"
      asideNote="Access is restricted to assigned professional accounts and patient-approved dockets. Patient accounts are redirected to the Patient Space."
      footerLinks={
        <>
          <Link to="/victim/login" className="auth-footer-link auth-footer-link-gold auth-focus-ring">
            Switch to Patient Space →
          </Link>
          <Link to="/" className="auth-footer-link auth-focus-ring">
            ← Return to Fragments First Home
          </Link>
        </>
      }
    >
      <div className="auth-card-header">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-lg bg-[#172D46] border border-[#C5A77B]/60 flex items-center justify-center text-[#C5A77B] shrink-0">
            <Fingerprint className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="auth-card-kicker m-0">Professional Oversight</div>
        </div>
        <h2 className="auth-card-title">Professional Portal Sign-In</h2>
        <p className="auth-card-desc">
          Enter your credentials to review patient-consented documentation and case records.
        </p>
      </div>

      {/* Error Alert Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="mb-4 p-3 bg-[#9B2C2C]/10 border border-[#9B2C2C]/30 rounded-xl text-[13px] text-[#9B2C2C] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="authority-email" className="auth-label">
            Official Account Email
          </label>
          <div className="auth-input-wrap">
            <Mail className="auth-input-icon" aria-hidden="true" />
            <input
              id="authority-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
                if (errorMessage) setErrorMessage('');
              }}
              required
              autoComplete="email"
              autoFocus
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'authority-email-error' : undefined}
              className={`auth-input font-mono${fieldErrors.email ? ' auth-input-error' : ''}`}
              placeholder="name@organization.org"
            />
          </div>
          {fieldErrors.email && (
            <p id="authority-email-error" role="alert" className="auth-field-error">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label htmlFor="authority-password" className="auth-label m-0">
              Password
            </label>
            <button
              ref={forgotTriggerRef}
              id="authority-forgot-btn"
              type="button"
              onClick={() => setShowForgotPassword(true)}
              className="text-[12.5px] font-medium text-[#294D6B] hover:text-[#172D46] underline decoration-[#C5A77B]/70 underline-offset-2 cursor-pointer rounded px-1 py-0.5 auth-focus-ring transition-colors"
            >
              Forgot password?
            </button>
          </div>
          <AuthPasswordField
            id="authority-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: '' }));
              if (errorMessage) setErrorMessage('');
            }}
            placeholder="Enter your password"
            autoComplete="current-password"
            error={fieldErrors.password}
            describedBy={fieldErrors.password ? 'authority-password-error' : undefined}
            required
          />
          {fieldErrors.password && (
            <p id="authority-password-error" role="alert" className="auth-field-error">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <button
          id="authority-submit-btn"
          type="submit"
          disabled={loading || demoLoading}
          className="auth-submit-btn auth-submit-btn-professional auth-focus-ring mt-2"
        >
          {loading ? (
            <>
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>Verifying Credentials...</span>
            </>
          ) : (
            <>
              <span>Sign In to Professional Portal</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      {/* Conditional Local Demo Launch (only when LOCAL_DEMO_MODE=true) */}
      {demoEnabled && (
        <div className="auth-demo-box">
          <div className="text-[11px] font-semibold text-[#7A5C2E] uppercase tracking-wider mb-2.5 flex items-center justify-between font-mono">
            <span>Demo Environment</span>
            <span className="text-[10px] text-[#294D6B] bg-[#E8E4DC]/80 px-2 py-0.5 rounded-full font-mono">
              fictional data
            </span>
          </div>
          <button
            type="button"
            id="authority-demo-btn"
            disabled={demoLoading || loading}
            onClick={handleDemoLogin}
            className="auth-demo-btn auth-focus-ring group"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#C5A77B]/20 text-[#8E6E3C] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#A98045]" aria-hidden="true" />
              </div>
              <div>
                <div className="font-semibold text-[13.5px] text-[#172D46] group-hover:text-[#294D6B] transition-colors">
                  Explore Professional Demo
                </div>
                <div className="text-[11.5px] text-[#4A657C]">
                  Det. Marcus Vance · Sample medico-legal dockets
                </div>
              </div>
            </div>
            {demoLoading ? (
              <div className="w-4 h-4 border-2 border-[#C5A77B]/30 border-t-[#A98045] rounded-full animate-spin shrink-0" />
            ) : (
              <ArrowRight className="w-4 h-4 text-[#A98045] group-hover:translate-x-0.5 transition-transform shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>
      )}

      {/* Honest Informational Password Recovery Dialog */}
      {showForgotPassword && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D1A2B]/65 backdrop-blur-xs"
          onClick={closeRecoveryDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="authority-recovery-title"
            aria-describedby="authority-recovery-desc"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-2xl p-6 max-w-sm w-full space-y-3 shadow-2xl relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#172D46] via-[#C5A77B] to-[#172D46]" />
            <div className="flex items-center gap-2.5 text-[#172D46] pt-1">
              <div className="w-8 h-8 rounded-lg bg-[#EAF1F7] border border-[#8FAFC4]/50 flex items-center justify-center text-[#294D6B] shrink-0">
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </div>
              <h3 id="authority-recovery-title" className="font-brand font-semibold text-base text-[#172D46] m-0">
                Password Recovery Unavailable
              </h3>
            </div>
            <p id="authority-recovery-desc" className="text-[13.5px] text-[#3E5970] leading-relaxed m-0">
              Automated self-service password recovery is currently unavailable in this environment. Please contact your organization or system administrator directly to verify and update your credentials.
            </p>
            <div className="flex justify-end pt-2">
              <button
                ref={recoveryCloseRef}
                id="authority-recovery-close-btn"
                type="button"
                onClick={closeRecoveryDialog}
                className="px-4 py-2 bg-[#172D46] hover:bg-[#294D6B] text-white text-[13px] font-semibold rounded-xl cursor-pointer transition-colors auth-focus-ring"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-6 pt-3.5 border-t border-[#D8D2C6] text-[11px] text-[#4A657C] text-center font-mono tracking-wide">
        ROLE-VERIFIED ACCESS · CONSENT-CONTROLLED CASE VISIBILITY
      </div>
    </AuthLayout>
  );
};
