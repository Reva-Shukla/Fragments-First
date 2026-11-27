import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/victim/Toast';
import { authApi } from '../../api/client';
import AuthLayout from '../../components/auth/AuthLayout';
import AuthPasswordField from '../../components/auth/AuthPasswordField';
import Spinner from '../../components/victim/Spinner';
import { Mail, ArrowRight, Sparkles, AlertCircle } from 'lucide-react';

export default function VictimLogin() {
  const { login, demoLogin } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const basePrefix = location.pathname.startsWith('/patient') ? '/patient' : '/victim';

  const [form, setForm] = useState({ email: '', password: '' });
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [errors, setErrors] = useState({});
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    let active = true;
    authApi
      .getDemoStatus()
      .then(({ data }) => {
        if (active) {
          setDemoEnabled(Boolean(data?.enabled && data?.allowed_roles?.includes('victim')));
        }
      })
      .catch(() => {
        if (active) setDemoEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const set = (field) => (e) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (authError) setAuthError('');
  };

  const validate = () => {
    const errs = {};
    if (!form.email.trim()) errs.email = 'Account email is required.';
    if (!form.password) errs.password = 'Password is required.';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!validate()) return;
    setSubmitting(true);
    try {
      const user = await login(form.email.trim().toLowerCase(), form.password);
      if (user.role === 'investigator' || user.role === 'admin') {
        navigate('/authority/dashboard');
      } else {
        navigate(`${basePrefix}/dashboard`);
      }
    } catch (err) {
      const msg = err.response?.data?.detail || 'Incorrect email or password.';
      setAuthError(msg);
      toast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setAuthError('');
    setDemoLoading(true);
    try {
      await demoLogin('victim');
      toast('Demo session initialized successfully.', 'success');
      navigate(`${basePrefix}/dashboard`);
    } catch (err) {
      const msg =
        err.response?.data?.detail ||
        'Demo login is currently unavailable. Ensure LOCAL_DEMO_MODE=True in backend configuration.';
      setAuthError(msg);
      toast(msg, 'error');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <AuthLayout
      variant="patient"
      badgeLabel="Patient Portal · Trauma-Informed Care"
      headline="Your story. Your pace."
      cursiveAccent="Every fragment matters."
      supportingText="Sign in to continue documenting at your own pace. Sharing with assigned professionals depends on each health history's consent settings and assignment."
      asideNoteTitle="Consent & Privacy"
      asideNote="Your display name may appear in shared views. Drafts are excluded from assigned-professional sharing; platform administrators may have broader access."
      footerLinks={
        <Link to="/" className="auth-footer-link auth-focus-ring">
          ← Return to Fragments First Home
        </Link>
      }
    >
      <div className="auth-card-header">
        <div className="auth-card-kicker">Patient Portal Sign-In</div>
        <h2 className="auth-card-title">Welcome back</h2>
        <p className="auth-card-desc">
          Take your time. Enter your account details to resume your workspace.
        </p>
      </div>

      {authError && (
        <div
          role="alert"
          className="mb-4 p-3 bg-[#9B2C2C]/10 border border-[#9B2C2C]/30 rounded-xl text-[13px] text-[#9B2C2C] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{authError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="login-email" className="auth-label">
            Account Email
          </label>
          <div className="auth-input-wrap">
            <Mail className="auth-input-icon" aria-hidden="true" />
            <input
              id="login-email"
              type="email"
              value={form.email}
              onChange={set('email')}
              autoComplete="email"
              autoFocus
              placeholder="you@example.com"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'login-email-error' : undefined}
              className={`auth-input${errors.email ? ' auth-input-error' : ''}`}
            />
          </div>
          {errors.email && (
            <p id="login-email-error" role="alert" className="auth-field-error">
              {errors.email}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="login-password" className="auth-label">
            Password
          </label>
          <AuthPasswordField
            id="login-password"
            value={form.password}
            onChange={set('password')}
            placeholder="Enter your password"
            autoComplete="current-password"
            error={errors.password}
            describedBy={errors.password ? 'login-password-error' : undefined}
          />
          {errors.password && (
            <p id="login-password-error" role="alert" className="auth-field-error">
              {errors.password}
            </p>
          )}
        </div>

        <button
          id="login-submit-btn"
          type="submit"
          disabled={submitting || demoLoading}
          className="auth-submit-btn auth-focus-ring"
        >
          {submitting ? (
            <>
              <Spinner />
              <span>Verifying Credentials...</span>
            </>
          ) : (
            <>
              <span>Sign In Safely</span>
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
            <span className="text-[10px] font-mono text-[#294D6B] bg-[#E8E4DC]/80 px-2 py-0.5 rounded-full">
              fictional data
            </span>
          </div>
          <button
            type="button"
            id="victim-demo-btn"
            disabled={demoLoading || submitting}
            onClick={handleDemoLogin}
            className="auth-demo-btn auth-focus-ring group"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#C5A77B]/20 text-[#8E6E3C] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#A98045]" aria-hidden="true" />
              </div>
              <div>
                <div className="font-semibold text-[13.5px] text-[#172D46] group-hover:text-[#294D6B] transition-colors">
                  Explore Patient Demo
                </div>
                <div className="text-[11.5px] text-[#4A657C]">
                  Sample alias SafeHarbor_42 · Fictional records &amp; consent receipts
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

      <div className="mt-6 pt-4 border-t border-[#D8D2C6]/80 flex flex-col gap-2.5 text-center text-[13px]">
        <p className="text-[#3E5970] m-0">
          New to Fragments First?{' '}
          <Link to={`${basePrefix}/register`} className="auth-inline-link auth-focus-ring">
            Create a patient account
          </Link>
        </p>
        <p className="text-[#4A657C] text-[12.5px] m-0">
          Healthcare or clinical professional?{' '}
          <Link to="/authority/login" className="auth-gold-link auth-focus-ring">
            Go to Professional Portal →
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
