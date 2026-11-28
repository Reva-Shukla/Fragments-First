import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';

export default function PublicDemoSwitch() {
  const { user, demoLogin } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState(false);
  if (!user?.is_public_demo) return null;

  const patient = user.role === 'victim';
  async function switchRole() {
    setError(false);
    setSwitching(true);
    try {
      await demoLogin(patient ? 'investigator' : 'victim', true);
      window.location.replace(patient ? '/professional/dashboard' : '/patient/dashboard');
    } catch {
      setError(true);
      setSwitching(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span>Simulated AI · Fictional data</span>
      <button type="button" onClick={switchRole} disabled={switching} className="underline underline-offset-2">
        Switch to {patient ? 'professional' : 'patient'}
      </button>
      {error && <span role="alert">Could not switch roles. Try again.</span>}
    </span>
  );
}
