import { useState } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';

export default function AuthPasswordField({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  error,
  describedBy,
  required = false,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="auth-input-wrap">
      <Lock className="auth-input-icon" aria-hidden="true" />
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
        className={`auth-input auth-input-has-toggle${error ? ' auth-input-error' : ''}`}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        className="auth-password-toggle auth-focus-ring"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
