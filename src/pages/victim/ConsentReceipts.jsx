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
 * CONSENT RECEIPTS & CASE SHARING GOVERNANCE
 * Authority & Dignity Design System
 */

function ReceiptCard({ statement, caseTitle }) {
  const refId = `FF-STMT-${String(statement.id).padStart(6, '0')}`;
  const submittedAt = new Date(statement.created_at);

  return (
    <div className="receipt-card hover:border-[#C5A77B] transition-all">
      <div className="flex justify-between items-center flex-wrap gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Receipt className="w-4 h-4 text-[#C5A77B]" />
          <span className="receipt-id">{refId}</span>
        </div>
        <span className="badge badge-green flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3 text-[#1E6B52]" />
          <span>Patient Authorized</span>
        </span>
      </div>

      <div className="flex flex-col gap-2 my-2">
        <div className="receipt-detail-row">
          <strong>Submitted Record</strong>
          <span className="font-medium text-[#172D46]">Narrative Record (v{statement.version})</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Timestamp of Submission</strong>
          <span className="font-mono text-xs text-[#5E7A91]">{submittedAt.toLocaleString()}</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Permanent Reference ID</strong>
          <span className="font-mono text-xs font-semibold text-[#294D6B]">{refId}</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Associated Medical / Incident Record</strong>
          <span className="font-medium text-[#172D46]">{caseTitle}</span>
        </div>
        <div className="receipt-detail-row">
          <strong>Authorized Recipient</strong>
          <span className="text-[#5E7A91] text-xs">
            {statement.status === 'approved'
              ? 'Assigned Healthcare / Medico-Legal Reviewer (AI Synthesis Approved by Patient)'
              : 'Assigned Healthcare / Medico-Legal Reviewer (Patient Original Statement Only)'}
          </span>
        </div>
        <div className="receipt-detail-row border-b-0">
          <strong>AI Narrative Synthesis Status</strong>
          <span>
            {statement.status === 'approved' ? (
              <span className="badge badge-green">Approved by You</span>
            ) : statement.status === 'submitted' ? (
              <span className="badge badge-amber">Awaiting Review</span>
            ) : (
              <span className="badge badge-muted">Not Requested</span>
            )}
          </span>
        </div>
      </div>

      {statement.original_text && (
        <div className="statement-excerpt mt-3 text-xs leading-relaxed max-h-24 overflow-hidden">
          <span className="font-mono uppercase tracking-wider text-[10px] text-[#C5A77B] block mb-1 font-semibold">Exemplar Preview:</span>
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
  const [updatingConsent, setUpdatingConsent] = useState(false);
  const [assigningReviewer, setAssigningReviewer] = useState(false);
  const [consentHistory, setConsentHistory] = useState([]);

  // Form controls for consent
  const [scope, setScope] = useState('approved_only');
  const [expiryDays, setExpiryDays] = useState('30');

  const reloadData = useCallback(async () => {
    try {
      const { data: caseList } = await casesApi.list();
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
        setInvestigators(invList);
        if (invList.length > 0) {
          setSelectedInvestigatorId(String(invList[0].id));
        }
      } catch {
        // skip if not available
      }

      // Load receipts
      const all = [];
      for (const c of caseList) {
        try {
          const { data: stmts } = await statementsApi.getByCase(c.id);
          const submitted = stmts.filter((s) => !s.is_draft);
          submitted.forEach((s) => all.push({ ...s, caseTitle: c.title }));
        } catch { /* skip */ }
      }
      all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      setReceipts(all);
    } catch {
      toast('Could not retrieve case records.', 'error');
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
        .then(({ data }) => setConsentHistory(data || []))
        .catch(() => setConsentHistory([]));
    } else {
      setConsentHistory([]);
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
      toast(`Case-sharing consent granted successfully (${scope === 'approved_only' ? 'Approved Reconstructions Only' : 'All Submitted Records'} for ${days} days).`, 'success');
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
      toast('Case-sharing consent revoked immediately. Authorized professionals lose access at once.', 'info');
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
      toast('Authorized healthcare/medico-legal professional assigned to this case.', 'success');
      await reloadData();
    } catch (err) {
      toast(err.response?.data?.detail || 'Could not assign reviewer.', 'error');
    } finally {
      setAssigningReviewer(false);
    }
  };

  const isConsentActive =
    activeCase &&
    activeCase.patient_consent_granted &&
    !activeCase.patient_consent_revoked &&
    (!activeCase.patient_consent_expires_at || new Date(activeCase.patient_consent_expires_at) > new Date());

  const isConsentRevoked = activeCase && activeCase.patient_consent_revoked;
  const isConsentExpired =
    activeCase &&
    activeCase.patient_consent_granted &&
    !activeCase.patient_consent_revoked &&
    activeCase.patient_consent_expires_at &&
    new Date(activeCase.patient_consent_expires_at) <= new Date();

  return (
    <VictimLayout>
      <div className="page-header">
        <h1 className="page-header-title">Privacy, Consent &amp; Case Sharing Governance</h1>
        <p className="page-header-subtitle">
          Manage explicit sharing permissions, assign authorized healthcare or medico-legal reviewers, and review immutable submission receipts. You retain complete sovereignty over your records at all times.
        </p>
      </div>

      <div className="notice notice-muted shadow-xs mb-6">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="text-[#172D46] font-semibold">Patient Sovereignty Standard:</strong>
            <span className="text-[#5E7A91] block mt-0.5">
              Authorized reviewers can only access your case when you have explicitly granted consent and assigned them. You can revoke access immediately at any moment.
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
              <h2 className="section-title mb-0">Active Case Sharing &amp; Access Controls</h2>
            </div>
            {isConsentActive && (
              <span className="badge badge-green flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Sharing Active · {activeCase.patient_consent_scope === 'approved_only' ? 'Approved Only' : 'All Submitted'}</span>
              </span>
            )}
            {isConsentRevoked && (
              <span className="badge badge-rose flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Consent Revoked (Access Blocked)</span>
              </span>
            )}
            {isConsentExpired && (
              <span className="badge badge-amber flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <span>Consent Expired</span>
              </span>
            )}
            {!isConsentActive && !isConsentRevoked && !isConsentExpired && (
              <span className="badge badge-muted">Not Shared (Private to You)</span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
            {/* Case Selector */}
            <div className="form-group mb-0">
              <label htmlFor="case-governance-select" className="form-label">
                Select Medical / Incident Case Docket
              </label>
              <select
                id="case-governance-select"
                className="form-select text-xs"
                value={selectedCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} (FF-{String(c.id).padStart(6, '0')})
                  </option>
                ))}
              </select>
            </div>

            {/* Reviewer Assignment */}
            <div className="form-group mb-0">
              <label htmlFor="reviewer-select" className="form-label">
                Assigned Healthcare / Medico-Legal Professional
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="reviewer-select"
                  className="form-select text-xs flex-1"
                  value={selectedInvestigatorId}
                  onChange={(e) => setSelectedInvestigatorId(e.target.value)}
                >
                  <option value="">— Select an Authorized Professional —</option>
                  {investigators.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.full_name || inv.username} ({inv.role})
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
              <span>Consent Scope &amp; Time Boundary</span>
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
                      <span className="font-semibold text-[#172D46] block">Patient-Approved Records Only (Recommended)</span>
                      <span className="text-[#5E7A91] text-[11px]">
                        Reviewers can only see AI reconstructions that you have explicitly verified and approved.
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
                      <span className="font-semibold text-[#172D46] block">All Submitted Statements</span>
                      <span className="text-[#5E7A91] text-[11px]">
                        Reviewers can view statements you have submitted. Private drafts are visible only to you.
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <label htmlFor="expiry-select" className="form-label text-[11px]">
                  Consent Expiration Duration
                </label>
                <select
                  id="expiry-select"
                  className="form-select text-xs"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(e.target.value)}
                >
                  <option value="7">7 Days (Short-term consultation)</option>
                  <option value="30">30 Days (Standard care evaluation)</option>
                  <option value="90">90 Days (Quarterly legal/health review)</option>
                  <option value="365">1 Year (Long-term case follow-up)</option>
                </select>
                {activeCase?.patient_consent_expires_at && (
                  <span className="form-hint text-[11px] mt-1.5 block">
                    Current Expiration: {new Date(activeCase.patient_consent_expires_at).toLocaleDateString()}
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
              <span>{isConsentActive ? 'Update Consent Settings' : 'Grant Case-Sharing Consent'}</span>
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
          {consentHistory.length === 0 ? (
            <p className="text-xs text-[#5E7A91] mb-0">
              No consent or sharing changes recorded yet for this case.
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
                    <span className="text-[#172D46]">{item.details || 'Case governance event logged.'}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#5E7A91] shrink-0">
                    {new Date(item.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Receipts Section */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="section-title mb-0">Immutable Submission Receipts</h2>
        {receipts.length > 0 && (
          <span className="text-xs font-mono text-[#5E7A91]">
            {receipts.length} formal receipt{receipts.length !== 1 ? 's' : ''} on record
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-3 text-xs text-[#5E7A91] py-8">
          <Spinner />
          <span>Retrieving submission receipts...</span>
        </div>
      ) : receipts.length === 0 ? (
        <div className="empty-state">
          <div className="w-12 h-12 rounded-2xl bg-[#FAF6EF] border border-[#C5A77B]/50 flex items-center justify-center text-[#C5A77B] mx-auto mb-3">
            <Receipt className="w-6 h-6 text-[#C5A77B]" />
          </div>
          <div className="empty-title">No submissions on record</div>
          <p className="empty-desc">
            When you submit a completed narrative (not a draft), an official digital consent receipt will generate here with complete custody parameters.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {receipts.map((r) => (
            <ReceiptCard key={r.id} statement={r} caseTitle={r.caseTitle} />
          ))}
        </div>
      )}
    </VictimLayout>
  );
}
