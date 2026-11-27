import VictimLayout from '../../components/victim/VictimLayout';
import { useAuth } from '../../context/AuthContext';
import { 
  UserCheck, 
  ShieldCheck, 
  Key, 
  Sparkles
} from 'lucide-react';

export default function PrivacyIdentity() {
  const { user, displayName } = useAuth();
  const accountDate = user?.created_at ? new Date(user.created_at) : null;

  return (
    <VictimLayout>
      <div className="page-header">
        <h1 className="page-header-title">Account Security &amp; Privacy</h1>
        <p className="page-header-subtitle">
          Account details shown by the platform and how narrative sharing is controlled.
        </p>
      </div>

      {/* Display Identity Card */}
      <div className="card card-glow-cerulean mb-6">
        <div className="flex items-center gap-2 mb-4">
          <UserCheck className="w-4 h-4 text-[#C5A77B]" />
          <h2 className="section-title mb-0">Your Display Identity</h2>
        </div>

        <div className="flex items-center gap-4 mb-5 flex-wrap">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#294D6B] to-[#172D46] border border-[#C5A77B]/60 flex items-center justify-center text-xl font-bold text-[#FCFBF9] font-serif-clean shrink-0 shadow-md">
            {(displayName || 'P').charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="font-brand text-xl font-bold text-[#172D46]">{displayName || 'Patient Account'}</div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#FAF6EF] border border-[#C5A77B]/50 mt-1">
              <span className="text-[10px] font-mono text-[#8E6E3C] uppercase tracking-wider font-semibold">Display name</span>
            </div>
          </div>
        </div>

        <button
          id="edit-alias-btn"
          type="button"
          className="btn btn-ghost btn-sm"
          disabled
          title="Profile editing is not supported by the current API."
        >
          <span>Edit Display Alias (Unavailable)</span>
        </button>
        <p className="form-hint mt-2">
          Profile editing is not available in this version. Your current account name is shown above.
        </p>
      </div>

      {/* Account Details */}
      <div className="card mb-6">
        <div className="flex items-center gap-2 mb-3">
          <Key className="w-4 h-4 text-[#294D6B]" />
          <h2 className="section-title mb-0">Account Information</h2>
        </div>
        <div className="flex flex-col gap-2">
          <div className="receipt-detail-row">
            <strong>Account ID</strong>
            <span className="font-mono text-xs text-[#294D6B] font-semibold">
              {user?.id ?? 'Not provided'}
            </span>
          </div>
          <div className="receipt-detail-row">
            <strong>Account Type</strong>
            <span className="font-medium text-[#172D46]">Patient</span>
          </div>
          <div className="receipt-detail-row">
            <strong>Account Established</strong>
            <span className="text-xs text-[#5E7A91]">
              {accountDate && !Number.isNaN(accountDate.getTime()) ? accountDate.toLocaleDateString() : 'Not provided'}
            </span>
          </div>
          <div className="receipt-detail-row border-b-0">
            <strong>Sign-In Credential (Email)</strong>
            <span className="font-mono text-xs text-[#8FAFC4]">Not displayed</span>
          </div>
        </div>
        <p className="form-hint mt-3">
          Your email is associated with this account and used to sign in. The full address is not displayed on this page.
        </p>
      </div>

      {/* Access and sharing */}
      <div className="card mb-6">
        <div className="flex items-center gap-2 mb-3">
          <ShieldCheck className="w-4 h-4 text-[#1E6B52]" />
          <h2 className="section-title mb-0">Narrative Access &amp; Sharing</h2>
        </div>
        <ul className="info-list text-xs space-y-2">
          <li>Assigned professionals may access submitted narratives when the health history has active consent and an assignment. The consent scope determines which records are available.</li>
          <li>Drafts are excluded from assigned-professional sharing.</li>
          <li>Platform administrators may have broader system access, including access beyond assigned-professional sharing rules.</li>
          <li>Patient approval records your review of an AI-assisted reconstruction; it does not mean the content was clinically verified.</li>
        </ul>
        <div className="notice notice-muted mt-4">
          <strong className="text-xs text-[#172D46]">About draft access:</strong>
          <span className="text-xs text-[#5E7A91] block mt-0.5">
            Drafts are excluded from assigned-professional sharing, but this page is not a complete system-access or audit log.
          </span>
        </div>
      </div>

      {/* Platform information */}
      <div className="card card-glow-rose">
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="w-4 h-4 text-[#C5A77B]" />
          <h2 className="section-title mb-0">Platform Information</h2>
        </div>
        <ul className="info-list text-xs space-y-2.5">
          <li>
            Your account is associated with the sign-in email address. A display name does not make the account anonymous.
          </li>
          <li>
            Review AI-assisted text against your original narrative. Generated content may contain errors or omissions.
          </li>
          <li>
            This page displays the account fields returned by the platform; it does not show every access event or system permission.
          </li>
        </ul>
      </div>
    </VictimLayout>
  );
}
