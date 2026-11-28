import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/victim/Toast';
import { authApi } from '../../api/client';
import AuthLayout from '../../components/auth/AuthLayout';
import AuthPasswordField from '../../components/auth/AuthPasswordField';
import Spinner from '../../components/victim/Spinner';
import {
  User,
  Mail,
  Check,
  X,
  ShieldCheck,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';

// ── Password strength scoring in Midnight Trust tones ──────────────────────
function scorePassword(pw) {
  if (!pw) return { score: 0, label: '', color: '' };
  let score = 0;
  if (pw.length >= 12) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  const levels = [
    { label: 'Too short', color: '#9B2C2C' },
    { label: 'Meets minimum', color: '#8E6E3C' },
    { label: 'Fair', color: '#A98045' },
    { label: 'Good', color: '#294D6B' },
    { label: 'Strong', color: '#1E6B52' },
    { label: 'Very strong', color: '#1E6B52' },
  ];
  return { score, ...levels[Math.min(score, 5)] };
}

// ── Username availability hook ─────────────────────────────────────────────
function useUsernameCheck(username) {
  const trimmed = username ? username.trim() : '';
  const [state, setState] = useState({ target: '', checking: false, available: null, message: '' });

  useEffect(() => {
    if (trimmed.length < 2) return undefined;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { data } = await authApi.checkUsername(trimmed);
        if (!cancelled) {
          setState({ target: trimmed, checking: false, available: data.available, message: data.message });
        }
      } catch {
        if (!cancelled) {
          setState({
            target: trimmed,
            checking: false,
            available: null,
            message: 'Could not check alias availability.',
          });
        }
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  if (trimmed.length < 2) {
    return { checking: false, available: null, message: '' };
  }
  if (state.target !== trimmed) {
    return { checking: true, available: null, message: '' };
  }
  return state;
}

// ── Password strength bar ──────────────────────────────────────────────────
function PasswordStrength({ password }) {
  const { score, label, color } = scorePassword(password);
  if (!password) return null;
  return (
    <div className="mt-2">
      <div className="flex gap-1.5 mb-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex-1 h-1.5 rounded-full transition-all duration-200"
            style={{
              backgroundColor: i < score ? color : '#E8E4DC',
            }}
          />
        ))}
      </div>
      <span className="text-[12px] font-medium" style={{ color }}>
        Password strength: {label}
      </span>
    </div>
  );
}

// ── Mandatory policy vs optional strength recommendations ──────────────────
function PasswordRequirements({ password }) {
  const minimumMet = password.length >= 12;
  const recommendations = [
    { label: 'Uppercase letter', met: /[A-Z]/.test(password) },
    { label: 'Number', met: /[0-9]/.test(password) },
    { label: 'Symbol', met: /[^A-Za-z0-9]/.test(password) },
    { label: '12+ characters', met: password.length >= 12 },
  ];

  return (
    <div id="reg-password-policy" className="mt-2 space-y-1.5">
      <div className="flex items-center gap-1.5 text-[12px]">
        {minimumMet ? (
          <Check className="w-3.5 h-3.5 text-[#1E6B52] shrink-0" aria-hidden="true" />
        ) : (
          <X className="w-3.5 h-3.5 text-[#4A657C] shrink-0" aria-hidden="true" />
        )}
        <span className={minimumMet ? 'text-[#1E6B52] font-semibold' : 'text-[#172D46] font-medium'}>
          Required: At least 12 characters
        </span>
      </div>

      {password && (
        <div className="pt-0.5">
          <div className="text-[11.5px] font-medium text-[#4A657C] mb-1">
            Optional recommendations for a stronger password:
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {recommendations.map((rec) => (
              <div
                key={rec.label}
                className={`flex items-center gap-1 text-[11.5px] ${
                  rec.met ? 'text-[#1E6B52] font-medium' : 'text-[#4A657C]'
                }`}
              >
                {rec.met ? (
                  <Check className="w-3 h-3 text-[#1E6B52]" aria-hidden="true" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#C5A77B]" aria-hidden="true" />
                )}
                <span>{rec.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Register Component ────────────────────────────────────────────────
export default function VictimRegister() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const basePrefix = location.pathname.startsWith('/patient') ? '/patient' : '/victim';

  const [form, setForm] = useState({
    username: '',
    email: '',
    password: '',
    confirm: '',
  });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    authApi
      .getDemoStatus()
      .then(({ data }) => {
        if (active) setDemoEnabled(Boolean(data?.enabled && data?.allowed_roles?.includes('victim')));
      })
      .catch(() => {
        if (active) setDemoEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const set = (field) => (e) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (submitError) setSubmitError('');
  };

  const usernameCheck = useUsernameCheck(form.username);

  function validate() {
    const errs = {};
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const usernameRe = /^[A-Za-z0-9_.-]{2,50}$/;

    if (!form.username.trim())
      errs.username = 'Please choose a preferred display alias.';
    else if (!usernameRe.test(form.username.trim()))
      errs.username = 'Use letters, numbers, underscores (_), hyphens (-), or dots (.) only (2–50 chars).';
    else if (usernameCheck.available === false)
      errs.username = usernameCheck.message || 'This alias is not available.';

    if (!form.email.trim())
      errs.email = 'Account email is required.';
    else if (!emailRe.test(form.email))
      errs.email = 'Please enter a valid email address.';

    if (!form.password)
      errs.password = 'Password is required.';
    else if (form.password.length < 12)
      errs.password = 'Password must be at least 12 characters.';

    if (form.password !== form.confirm)
      errs.confirm = 'Passwords do not match.';

    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');
    if (!validate()) return;
    setSubmitting(true);
    try {
      const user = await register({
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        role: 'victim',
      });
      toast(`Welcome, ${user.username || user.full_name || 'Friend'}. Your private account is ready.`, 'success');
      navigate(`${basePrefix}/dashboard`);
    } catch (err) {
      const msg = err.response?.data?.detail || 'Registration could not be completed. Please try again.';
      setSubmitError(msg);
      toast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const renderUsernameStatus = () => {
    if (!form.username || form.username.trim().length < 2) return null;
    if (usernameCheck.checking) {
      return (
        <span className="flex items-center gap-1 text-[12px] text-[#4A657C]">
          <Spinner /> Checking...
        </span>
      );
    }
    if (usernameCheck.available === true) {
      return (
        <span className="flex items-center gap-1 text-[12px] text-[#1E6B52] font-semibold">
          <Check className="w-3.5 h-3.5 text-[#1E6B52]" aria-hidden="true" /> Available
        </span>
      );
    }
    if (usernameCheck.available === false) {
      return (
        <span className="flex items-center gap-1 text-[12px] text-[#9B2C2C] font-semibold">
          <X className="w-3.5 h-3.5 text-[#9B2C2C]" aria-hidden="true" /> {usernameCheck.message}
        </span>
      );
    }
    return null;
  };

  return (
    <AuthLayout
      variant="patient"
      badgeLabel="Patient Portal · Trauma-Informed Care"
      headline="A space for your story."
      cursiveAccent="Begin wherever you are."
      supportingText="Set up your account with a chosen display alias. Document fragments at your own pace, organize records with AI assistance, and choose what you share."
      asideNoteTitle="Alias-Based Identity"
      asideNote="Your chosen alias is displayed in workspace and shared views, while your login email is stored separately for account authentication and access control."
      footerLinks={
        <Link to="/" className="auth-footer-link auth-focus-ring">
          ← Return to Fragments First Home
        </Link>
      }
    >
      <div className="auth-card-header">
        <div className="auth-card-kicker">Create Account</div>
        <h2 className="auth-card-title">Set up your private space</h2>
        <p className="auth-card-desc">
          Choose an alias to represent you inside your workspace.
        </p>
      </div>

      {/* Accurate Alias & Account Privacy Notice */}
      <div className="mb-5 p-3.5 bg-[#FAF6EF] border border-[#C5A77B]/50 rounded-xl text-[13px] text-[#172D46] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#A98045] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="leading-relaxed">
          <strong className="text-[#172D46] font-semibold">Alias-Based Identity &amp; Account Privacy:</strong>
          <span className="text-[#3E5970] block mt-0.5 text-[12.5px]">
            Your preferred alias represents you across workspace and consented review views. Your email is used for authentication and access control and is kept separate from narrative text.
          </span>
        </div>
      </div>

      {submitError && (
        <div
          role="alert"
          className="mb-4 p-3 bg-[#9B2C2C]/10 border border-[#9B2C2C]/30 rounded-xl text-[13px] text-[#9B2C2C] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{submitError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Preferred Alias */}
        <div>
          <label htmlFor="reg-username" className="auth-label">
            Preferred Alias / Display Name <span className="text-[#8E6E3C]">*</span>
          </label>
          <div className="auth-input-wrap">
            <User className="auth-input-icon" aria-hidden="true" />
            <input
              id="reg-username"
              type="text"
              value={form.username}
              onChange={set('username')}
              autoComplete="username"
              autoFocus
              maxLength={50}
              placeholder="e.g. River_Calm, Phoenix, M.S."
              aria-invalid={Boolean(errors.username)}
              aria-describedby={errors.username ? 'reg-username-error reg-username-hint' : 'reg-username-hint'}
              className={`auth-input${errors.username ? ' auth-input-error' : ''}`}
            />
          </div>
          <div className="flex flex-wrap justify-between items-center gap-2 mt-1.5">
            <span id="reg-username-hint" className="text-[12px] text-[#4A657C]">
              Letters, numbers, _ – . only (2–50 chars)
            </span>
            <span aria-live="polite">{renderUsernameStatus()}</span>
          </div>
          {errors.username && (
            <p id="reg-username-error" role="alert" className="auth-field-error">
              {errors.username}
            </p>
          )}
        </div>

        {/* Email */}
        <div>
          <label htmlFor="reg-email" className="auth-label">
            Account Email <span className="text-[#8E6E3C]">*</span>
          </label>
          <div className="auth-input-wrap">
            <Mail className="auth-input-icon" aria-hidden="true" />
            <input
              id="reg-email"
              type="email"
              value={form.email}
              onChange={set('email')}
              autoComplete="email"
              placeholder="you@example.com"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'reg-email-error reg-email-hint' : 'reg-email-hint'}
              className={`auth-input${errors.email ? ' auth-input-error' : ''}`}
            />
          </div>
          <span id="reg-email-hint" className="auth-helper block">
            Used for sign-in authentication and kept separate from your display alias.
          </span>
          {errors.email && (
            <p id="reg-email-error" role="alert" className="auth-field-error">
              {errors.email}
            </p>
          )}
        </div>

        {/* Password */}
        <div>
          <label htmlFor="reg-password" className="auth-label">
            Password <span className="text-[#8E6E3C]">*</span>
          </label>
          <AuthPasswordField
            id="reg-password"
            value={form.password}
            onChange={set('password')}
            placeholder="Create a password (min. 12 characters)"
            autoComplete="new-password"
            error={errors.password}
            describedBy={
              errors.password ? 'reg-password-error reg-password-policy' : 'reg-password-policy'
            }
          />
          {form.password && <PasswordStrength password={form.password} />}
          <PasswordRequirements password={form.password} />
          {errors.password && (
            <p id="reg-password-error" role="alert" className="auth-field-error">
              {errors.password}
            </p>
          )}
        </div>

        {/* Confirm Password */}
        <div>
          <label htmlFor="reg-confirm" className="auth-label">
            Confirm Password <span className="text-[#8E6E3C]">*</span>
          </label>
          <AuthPasswordField
            id="reg-confirm"
            value={form.confirm}
            onChange={set('confirm')}
            placeholder="Re-enter your password"
            autoComplete="new-password"
            error={errors.confirm}
            describedBy={errors.confirm ? 'reg-confirm-error' : undefined}
          />
          {errors.confirm && (
            <p id="reg-confirm-error" role="alert" className="auth-field-error">
              {errors.confirm}
            </p>
          )}
          {!errors.confirm && form.confirm && form.password === form.confirm && (
            <span className="flex items-center gap-1.5 text-[12px] text-[#1E6B52] font-semibold mt-1.5">
              <Check className="w-3.5 h-3.5 text-[#1E6B52]" aria-hidden="true" /> Passwords match
            </span>
          )}
        </div>

        {/* Submit */}
        <button
          id="register-submit-btn"
          type="submit"
          disabled={submitting || usernameCheck.checking}
          className="auth-submit-btn auth-focus-ring mt-2"
        >
          {submitting ? (
            <>
              <Spinner />
              <span>Creating Private Account...</span>
            </>
          ) : (
            <>
              <span>Begin Safely &amp; Create Account</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <div className="mt-6 pt-4 border-t border-[#D8D2C6]/80 flex flex-col gap-2 text-center text-[13px] text-[#3E5970]">
        <p className="m-0">
          Already have an account?{' '}
          <Link to={`${basePrefix}/login`} className="auth-inline-link auth-focus-ring">
            Sign in to your space
          </Link>
        </p>
        {demoEnabled && (
          <p className="text-[12.5px] text-[#7A5C2E] m-0">
            Evaluating the workspace?{' '}
            <Link to={`${basePrefix}/login`} className="auth-gold-link auth-focus-ring">
              Launch Patient Demo →
            </Link>
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
