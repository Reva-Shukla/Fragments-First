import { useState, useEffect, useCallback } from 'react';
import VictimLayout from '../../components/victim/VictimLayout';
import { casesApi, statementsApi, usersApi } from '../../api/client';
import { useToast } from '../../components/victim/Toast';
import Spinner from '../../components/victim/Spinner';
import { 
  Receipt, 
  ShieldCheck, 
  CheckCircle2,
  Lock,
  UserCheck,
  UserPlus,
  ShieldAlert,
  Clock,
  Sparkles
} from 'lucide-react';

/**
 * Patient consent and sharing controls.
 */

function getConsentState(caseItem) {
  if (
    typeof caseItem?.patient_consent_granted !== 'boolean' ||
    typeof caseItem?.patient_consent_revoked !== 'boolean' ||
    typeof caseItem?.patient_consent_scope !== 'string'
  ) {
    return 'unavailable';
  }
  if (
    !caseItem.patient_consent_granted ||
    caseItem.patient_consent_revoked ||
    caseItem.patient_consent_scope === 'none'
  ) {
    return 'inactive';
  }
  if (caseItem.patient_consent_expires_at) {
    const expiresAt = new Date(caseItem.patient_consent_expires_at).getTime();
    if (!Number.isFinite(expiresAt)) return 'unavailable';
    if (expiresAt <= Date.now()) return 'expired';
  }
  return 'active';
}

function getApprovalLabel(statement) {
  if (
    statement.status === 'approved' ||
    statement.reconstructions?.some((reconstruction) => reconstruction.is_approved === true)
  ) {
    return 'Patient-approved';
  }
  if (statement.reconstructions?.length > 0) return 'Reconstruction awaiting your review';
  if (statement.status === 'submitted') return 'No approval recorded';
  return statement.status || 'Status not provided';
}

function ReceiptCard({ statement, caseItem }) {
  const consentState = getConsentState(caseItem);
  const hasAssignedProfessional = Boolean(caseItem?.investigator_id);
  const consentScope =
    caseItem?.patient_consent_scope === 'approved_only'
      ? 'Patient-approved narratives only'
      : caseItem?.patient_consent_scope === 'all_submitted'
        ? 'All submitted narratives'
        : 'Scope not provided';
  const consentLabel =
    consentState === 'active'
      ? hasAssignedProfessional
        ? `Active · ${consentScope}`
        : 'Active · no professional assigned'
      : consentState === 'expired'
        ? 'Expired'
        : consentState === 'inactive'
            ? 'No active consent'
          : 'Status unavailable';
  const submittedAt = statement.created_at ? new Date(statement.created_at) : null;

  return (
    <div className="receipt-card hover:border-[#C5A77B] transition-all">
      <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Receipt className="w-4 h-4 text-[#C5A77B]" />
          <span className="receipt-id">Submission #{statement.id ?? 'Not provided'}</span>
        </div>
        <span className={`badge ${consentState === 'active' ? 'badge-green' : consentState === 'unavailable' ? 'badge-amber' : 'badge-muted'} flex items-center gap-1`}>
          {consentState === 'active' ? <CheckCircle2 className="w-3 h-3 text-[#1E6B52]" /> : <ShieldCheck className="w-3 h-3" />}
          <span>{consentLabel}</span>
        </span>
      </div>

      <div className="flex flex-col gap-2 my-2">
        <div className="receipt-detail-row">
          <strong>Patient review</strong>
          <span className="font-medium text-[#172D46]">{getApprovalLabel(statement)}</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Timestamp of Submission</strong>
          <span className="font-mono text-xs text-[#5E7A91]">
            {submittedAt && !Number.isNaN(submittedAt.getTime()) ? submittedAt.toLocaleString() : 'Not provided'}
          </span>
        </div>
        <div className="receipt-detail-row">
          <strong>Version</strong>
          <span className="font-mono text-xs font-semibold text-[#294D6B]">{statement.version ?? 'Not provided'}</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Health history</strong>
          <span className="font-medium text-[#172D46]">{caseItem?.title || 'Not provided'}</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Assigned professional</strong>
          <span className="text-[#5E7A91] text-xs">
            {caseItem?.investigator?.full_name ||
              caseItem?.investigator?.username ||
              (caseItem?.investigator_id ? `Professional #${caseItem.investigator_id}` : 'No professional assigned')}
          </span>
        </div>
        <div className="receipt-detail-row border-b-0">
          <strong>Sharing status</strong>
          <span className="text-xs text-[#5E7A91]">
            {consentState === 'active' && caseItem?.investigator_id
              ? 'Consent and assignment are active; access remains subject to backend enforcement.'
              : consentState === 'active'
                ? 'Consent is active, but no professional is assigned.'
                : consentState === 'unavailable'
                  ? 'Consent details could not be confirmed.'
                  : 'No active assigned-professional consent is recorded; administrators may have broader access.'}
          </span>
        </div>
      </div>

      {statement.original_text && (
        <div className="statement-excerpt mt-3 text-xs leading-relaxed max-h-24 overflow-hidden">
          <span className="font-mono uppercase tracking-wider text-[10px] text-[#C5A77B] block mb-1 font-semibold">Narrative preview:</span>
          {statement.original_text.slice(0, 180)}{statement.original_text.length > 180 ? '…' : ''}
        </div>
      )}
    </div>
  );
}

export default function ConsentReceipts() {
  const toast = useToast();
  const [cases, setCases] = useState([]);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [investigators, setInvestigators] = useState([]);
  const [selectedInvestigatorId, setSelectedInvestigatorId] = useState('');
  const [receipts, setReceipts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [recordsError, setRecordsError] = useState('');
  const [investigatorError, setInvestigatorError] = useState('');
  const [updatingConsent, setUpdatingConsent] = useState(false);
  const [assigningReviewer, setAssigningReviewer] = useState(false);
  const [consentHistory, setConsentHistory] = useState([]);
  const [consentHistoryError, setConsentHistoryError] = useState('');

  // Form controls for consent
  const [scope, setScope] = useState('approved_only');
  const [expiryDays, setExpiryDays] = useState('30');

  const reloadData = useCallback(async () => {
    setLoading(true);
    setRecordsError('');
    setInvestigatorError('');
    try {
      const { data: caseList } = await casesApi.list();
      if (!Array.isArray(caseList)) {
        throw new Error('The health history response was not in the expected format.');
      }
      setCases(caseList);

      if (caseList.length > 0) {
        setSelectedCaseId((prev) => {
          if (prev && caseList.some((c) => String(c.id) === String(prev))) {
            return prev;
          }
          return String(caseList[0].id);
        });
      }

      // Load available investigators
      try {
        const { data: invList } = await usersApi.getInvestigators();
        if (!Array.isArray(invList)) {
          throw new Error('The professional list response was not in the expected format.');
        }
        setInvestigators(invList);
        if (invList.length > 0) {
          setSelectedInvestigatorId(String(invList[0].id));
        }
      } catch (error) {
        setInvestigators([]);
        setInvestigatorError(error.response?.data?.detail || error.message || 'Assigned professionals could not be loaded.');
      }

      // Load receipts
      const all = [];
      let failedCases = 0;
      for (const c of caseList) {
        try {
          const { data: stmts } = await statementsApi.getByCase(c.id);
          if (!Array.isArray(stmts)) {
            throw new Error('The narrative response was not in the expected format.');
          }
          const submitted = stmts.filter((s) => !s.is_draft && s.status !== 'draft');
          submitted.forEach((s) => all.push({ ...s, caseItem: c }));
        } catch {
          failedCases += 1;
        }
      }
      all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      setReceipts(all);
      if (failedCases > 0) {
        setRecordsError(`Narratives could not be loaded for ${failedCases} of ${caseList.length} health histories.`);
      }
    } catch (error) {
      setCases([]);
      setReceipts([]);
      const message = error.response?.data?.detail || error.message || 'Could not retrieve health histories.';
      setRecordsError(message);
      toast(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    reloadData();
  }, [reloadData]);

  const activeCase = cases.find((c) => String(c.id) === String(selectedCaseId));

  useEffect(() => {
    if (activeCase) {
      if (activeCase.patient_consent_scope) {
        setScope(activeCase.patient_consent_scope);
      }
      if (activeCase.investigator_id) {
        setSelectedInvestigatorId(String(activeCase.investigator_id));
      }
      casesApi
        .activity(activeCase.id)
        .then(({ data }) => {
          if (!Array.isArray(data)) throw new Error('The consent history response was not in the expected format.');
          setConsentHistory(data);
          setConsentHistoryError('');
        })
        .catch((error) => {
          setConsentHistory([]);
          setConsentHistoryError(error.response?.data?.detail || error.message || 'Consent history could not be loaded.');
        });
    } else {
      setConsentHistory([]);
      setConsentHistoryError('');
    }
  }, [activeCase]);

  const handleGrantConsent = async () => {
    if (!activeCase) return;
    setUpdatingConsent(true);
    try {
      const days = parseInt(expiryDays, 10) || 30;
      const expiryDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
      await casesApi.updateConsent(activeCase.id, {
        patient_consent_granted: true,
        patient_consent_revoked: false,
        patient_consent_scope: scope,
        patient_consent_expires_at: expiryDate,
      });
      toast(`Sharing consent granted (${scope === 'approved_only' ? 'patient-approved narratives only' : 'all submitted narratives'} for ${days} days).`, 'success');
      await reloadData();
    } catch (err) {
      toast(err.response?.data?.detail || 'Could not update consent settings.', 'error');
    } finally {
      setUpdatingConsent(false);
    }
  };

  const handleRevokeConsent = async () => {
    if (!activeCase) return;
    setUpdatingConsent(true);
    try {
      await casesApi.updateConsent(activeCase.id, {
        patient_consent_granted: false,
        patient_consent_revoked: true,
      });
      toast('Consent revoked. Assigned-professional access is blocked under the updated case settings; administrators may have broader access.', 'info');
      await reloadData();
    } catch (err) {
      toast(err.response?.data?.detail || 'Could not revoke consent.', 'error');
    } finally {
      setUpdatingConsent(false);
    }
  };

  const handleAssignInvestigator = async () => {
    if (!activeCase || !selectedInvestigatorId) return;
    setAssigningReviewer(true);
    try {
      await casesApi.assign(activeCase.id, parseInt(selectedInvestigatorId, 10));
      toast('Professional assignment updated.', 'success');
      await reloadData();
    } catch (err) {
      toast(err.response?.data?.detail || 'Could not assign reviewer.', 'error');
    } finally {
      setAssigningReviewer(false);
    }
  };

  const consentState = getConsentState(activeCase);
  const isConsentActive = consentState === 'active';
  const isConsentRevoked = activeCase?.patient_consent_revoked === true;
  const isConsentExpired = consentState === 'expired';

  return (
    <VictimLayout>
      <div className="page-header">
        <h1 className="page-header-title">Privacy, Consent &amp; Sharing</h1>
        <p className="page-header-subtitle">
          Choose whether assigned health professionals may access submitted narratives, review current sharing settings, or revoke consent.
        </p>
      </div>

      <div className="notice notice-muted shadow-xs mb-6">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="text-[#172D46] font-semibold">Your sharing choices:</strong>
            <span className="text-[#5E7A91] block mt-0.5">
              Assigned-professional access requires active consent and an assignment. Drafts are excluded from that workflow; administrators may have broader system access. You can revoke consent at any time.
            </span>
          </div>
        </div>
      </div>

      {/* Case Sharing Governance Card */}
      {!loading && cases.length > 0 && (
        <div className="card card-glow-cerulean mb-8">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#294D6B]" />
              <h2 className="section-title mb-0">Health History Sharing Settings</h2>
            </div>
            {isConsentActive && (
              <span className="badge badge-green flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Consent Active · {activeCase.patient_consent_scope === 'approved_only' ? 'Approved Only' : 'All Submitted'}</span>
              </span>
            )}
            {isConsentRevoked && (
              <span className="badge badge-rose flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Consent Revoked</span>
              </span>
            )}
            {isConsentExpired && (
              <span className="badge badge-amber flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <span>Consent Expired</span>
              </span>
            )}
            {!isConsentActive && !isConsentRevoked && !isConsentExpired && (
              <span className={`badge ${consentState === 'unavailable' ? 'badge-amber' : 'badge-muted'}`}>
                {consentState === 'unavailable' ? 'Sharing status unavailable' : 'No active consent'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            {/* Case Selector */}
            <div className="form-group mb-0">
              <label htmlFor="case-governance-select" className="form-label">
                Select health history
              </label>
              <select
                id="case-governance-select"
                className="form-select text-xs"
                value={selectedCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title || `Health history ${c.id}`} (Record {c.id})
                  </option>
                ))}
              </select>
            </div>

            {/* Reviewer Assignment */}
            <div className="form-group mb-0">
              <label htmlFor="reviewer-select" className="form-label">
                Assigned health professional
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="reviewer-select"
                  className="form-select text-xs flex-1"
                  value={selectedInvestigatorId}
                  onChange={(e) => setSelectedInvestigatorId(e.target.value)}
                >
                  <option value="">— Select a health professional —</option>
                  {investigators.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.full_name || inv.username}
                    </option>
                  ))}
                </select>
                <button
                  id="assign-reviewer-btn"
                  type="button"
                  className="btn btn-ghost btn-sm whitespace-nowrap"
                  onClick={handleAssignInvestigator}
                  disabled={assigningReviewer || !selectedInvestigatorId || (activeCase && activeCase.investigator_id === parseInt(selectedInvestigatorId, 10))}
                >
                  {assigningReviewer ? <Spinner /> : <UserPlus className="w-3.5 h-3.5 text-[#294D6B]" />}
                  <span>{activeCase && activeCase.investigator_id ? 'Reassign' : 'Assign'}</span>
                </button>
              </div>
              {investigatorError && (
                <span role="alert" className="form-hint text-[11px] text-[#9B2C2C] mt-1 block">
                  {investigatorError}
                </span>
              )}
              {activeCase && activeCase.investigator && (
                <span className="form-hint text-[11px] text-[#294D6B] mt-1 block">
                  Currently assigned: <strong>{activeCase.investigator.full_name || activeCase.investigator.username}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Consent Parameters */}
          <div className="p-4 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6] mb-5">
            <h3 className="text-xs font-mono font-semibold uppercase tracking-wider text-[#172D46] mb-3 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#C5A77B]" />
              <span>Sharing scope and expiration</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="form-label text-[11px]">Sharing Scope</label>
                <div className="space-y-2 mt-1">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="consent_scope"
                      value="approved_only"
                      checked={scope === 'approved_only'}
                      onChange={(e) => setScope(e.target.value)}
                      className="mt-0.5 accent-[#294D6B]"
                    />
                    <div>
                      <span className="font-semibold text-[#172D46] block">Patient-approved narratives only</span>
                      <span className="text-[#5E7A91] text-[11px]">
                        Under active consent, assigned professionals can access narratives after you approve them. Your approval is not clinical verification.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="consent_scope"
                      value="all_submitted"
                      checked={scope === 'all_submitted'}
                      onChange={(e) => setScope(e.target.value)}
                      className="mt-0.5 accent-[#294D6B]"
                    />
                    <div>
                      <span className="font-semibold text-[#172D46] block">All submitted narratives</span>
                      <span className="text-[#5E7A91] text-[11px]">
                        Assigned professionals may access submitted original narratives before AI review. Drafts are excluded from assigned-professional sharing; administrators may have broader access.
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <label htmlFor="expiry-select" className="form-label text-[11px]">
                  New consent duration
                </label>
                <select
                  id="expiry-select"
                  className="form-select text-xs"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(e.target.value)}
                >
                  <option value="7">7 days</option>
                  <option value="30">30 days</option>
                  <option value="90">90 days</option>
                  <option value="365">1 year</option>
                </select>
                {activeCase?.patient_consent_expires_at && (
                  <span className="form-hint text-[11px] mt-1.5 block">
                    Current expiration: {Number.isNaN(new Date(activeCase.patient_consent_expires_at).getTime())
                      ? 'Date unavailable'
                      : new Date(activeCase.patient_consent_expires_at).toLocaleDateString()}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 flex-wrap">
            <button
              id="grant-consent-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleGrantConsent}
              disabled={updatingConsent || !activeCase}
            >
              {updatingConsent ? <Spinner /> : <UserCheck className="w-4 h-4" />}
              <span>{isConsentActive ? 'Update Consent Settings' : 'Grant Sharing Consent'}</span>
            </button>

            {isConsentActive && (
              <button
                id="revoke-consent-btn"
                type="button"
                className="btn btn-ghost btn-sm text-[#9B2C2C] hover:bg-rose-50"
                onClick={handleRevokeConsent}
                disabled={updatingConsent || !activeCase}
              >
                {updatingConsent ? <Spinner /> : <ShieldAlert className="w-4 h-4 text-[#9B2C2C]" />}
                <span>Revoke Consent Immediately</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Consent & Sharing Audit History */}
      {!loading && activeCase && (
        <div className="card mb-8">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#C5A77B]" />
              <h2 className="section-title mb-0">Consent &amp; Sharing History</h2>
            </div>
            <span className="text-xs font-mono text-[#5E7A91]">
              {consentHistory.length} event{consentHistory.length !== 1 ? 's' : ''} recorded
            </span>
          </div>
          {consentHistoryError ? (
            <p role="alert" className="text-xs text-[#9B2C2C] mb-0">{consentHistoryError}</p>
          ) : consentHistory.length === 0 ? (
            <p className="text-xs text-[#5E7A91] mb-0">
              No history events were returned for this health history.
            </p>
          ) : (
            <div className="space-y-2.5">
              {consentHistory.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[#294D6B] mr-2">{item.action}</span>
                    <span className="text-[#172D46]">{item.details || 'Details not provided.'}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#5E7A91] shrink-0">
                    {item.timestamp && !Number.isNaN(new Date(item.timestamp).getTime())
                      ? new Date(item.timestamp).toLocaleString()
                      : 'Date not provided'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Receipts Section */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="section-title mb-0">Submitted Narratives</h2>
        {receipts.length > 0 && (
          <span className="text-xs font-mono text-[#5E7A91]">
            {receipts.length} submission record{receipts.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {recordsError && (
        <div role="alert" className="notice notice-rose mb-4 flex flex-wrap items-center justify-between gap-3">
          <span>{recordsError}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={reloadData}>Retry</button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-3 text-xs text-[#5E7A91] py-8">
          <Spinner />
          <span>Loading your health histories and submitted narratives...</span>
        </div>
      ) : receipts.length === 0 && recordsError ? (
        <div className="empty-state">
          <div className="empty-title">Submissions could not be confirmed</div>
          <p className="empty-desc">Retry before treating this list as complete.</p>
        </div>
      ) : receipts.length === 0 ? (
        <div className="empty-state">
          <div className="w-12 h-12 rounded-2xl bg-[#FAF6EF] border border-[#C5A77B]/50 flex items-center justify-center text-[#C5A77B] mx-auto mb-3">
            <Receipt className="w-6 h-6 text-[#C5A77B]" />
          </div>
          <div className="empty-title">No submissions on record</div>
          <p className="empty-desc">
            Submitted narratives will appear here with their patient review and current sharing status. Private drafts are listed in My Submissions.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {receipts.map((r) => (
            <ReceiptCard key={r.id} statement={r} caseItem={r.caseItem} />
          ))}
        </div>
      )}
    </VictimLayout>
  );
}
