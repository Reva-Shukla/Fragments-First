import { useState } from 'react';
import { CheckCircle2, Clock, GitCompare, History } from 'lucide-react';
import { useCase } from '../context/CaseContext';
import { EthicalNoticeBanner } from '../components/common/EthicalNoticeBanner';
import { CaseDataNotice } from '../components/common/CaseDataNotice';
import ReconstructionComparison from '../components/reconstruction/ReconstructionComparison';

function formatDate(value) {
  if (!value) return 'Date not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

function ReconstructionHistory({ items }) {
  if (items.length === 0) {
    return <p className="text-xs text-[#5E7A91]">No reconstruction versions were returned by the API.</p>;
  }

  return (
    <ol className="space-y-3">
      {items.map((item, index) => (
        <li key={item.id ?? `reconstruction-${index}`} className="rounded-xl border border-[#D8D2C6] bg-[#F8F6F1] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#172D46]">
              {item.id ? `Reconstruction record #${item.id}` : 'Reconstruction record'}
            </span>
            <span className="text-[11px] font-mono text-[#5E7A91]">
              {formatDate(item.created_at)}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={`badge ${item.ai_source === 'live' ? 'badge-blue' : item.ai_source === 'demo' ? 'badge-amber' : 'badge-muted'}`}>
              {item.ai_source === 'live'
                ? 'Live model output'
                : item.ai_source === 'demo'
                  ? 'Synthetic demo fallback'
                  : 'Source not provided'}
            </span>
            <span className="badge badge-muted">
              {item.is_approved === true
                ? 'Patient approval recorded'
                : item.is_approved === false
                  ? item.victim_feedback === 'Rejected by victim.'
                    ? 'Patient rejected this version'
                    : 'Awaiting patient review'
                  : 'Approval status unavailable'}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export const StatementReview = () => {
  const { currentCase, caseDetailsLoading, refreshAll } = useCase();
  const statements = currentCase.statements || {};
  const latestReconstruction = statements.latestReconstruction || null;
  const reconstructionHistory = Array.isArray(statements.reconstructionHistory)
    ? statements.reconstructionHistory
    : [];
  const versionHistory = Array.isArray(statements.versionHistory) ? statements.versionHistory : [];
  const approval = statements.victimApprovalMetadata || {};
  const [activeTab, setActiveTab] = useState('comparison');
  const hasDataError = Boolean(
    currentCase.dataErrors?.statements || currentCase.dataErrors?.reconstructions
  );
  const statusLabel = caseDetailsLoading
    ? 'Loading patient history'
    : latestReconstruction?.is_approved === true
      ? 'Patient approved'
      : latestReconstruction?.victim_feedback === 'Rejected by victim.'
        ? 'Patient rejected this version'
      : latestReconstruction
        ? 'Patient review required'
        : hasDataError
          ? 'Reconstruction unavailable'
          : 'No reconstruction returned in available records';

  const tabs = [
    { id: 'comparison', label: 'Narrative Comparison', icon: GitCompare },
    { id: 'approved', label: 'Patient-Approved Version', icon: CheckCircle2 },
    { id: 'history', label: 'Version History', icon: History },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <div className="flex flex-col gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
              Narrative Review
            </h1>
            <span className={`badge ${latestReconstruction?.ai_source === 'demo' ? 'badge-amber' : 'badge-muted'}`}>
              {statusLabel}
            </span>
          </div>
          <p className="text-xs text-[#5E7A91] mt-1 font-sans">
            Patient history: <span className="text-[#294D6B] font-mono font-semibold">{currentCase.displayId || currentCase.id}</span>
            {' · '}Patient reference: <span className="text-[#172D46] font-semibold">{currentCase.victimId || 'Not provided'}</span>
            {' · '}AI-assisted organization is a drafting aid, not clinical verification.
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1.5 bg-white/90 border border-[#D8D2C6] rounded-2xl shadow-2xs w-full overflow-x-auto" role="tablist" aria-label="Narrative review views">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              id={`narrative-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              aria-controls={`narrative-panel-${id}`}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => setActiveTab(id)}
              className={`flex shrink-0 items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeTab === id
                  ? 'bg-[#294D6B] text-[#E8E4DC] shadow-xs'
                  : 'text-[#5E7A91] hover:text-[#172D46] hover:bg-[#F8F6F1]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <CaseDataNotice dataErrors={currentCase.dataErrors} sources={['statements', 'reconstructions']} />
        {hasDataError && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={refreshAll}
            disabled={caseDetailsLoading}
          >
            {caseDetailsLoading ? 'Retrying…' : 'Retry loading narratives'}
          </button>
        )}
      </div>
      <EthicalNoticeBanner clinical />

      {activeTab === 'comparison' && (
        <div
          id="narrative-panel-comparison"
          role="tabpanel"
          aria-labelledby="narrative-tab-comparison"
          tabIndex={0}
          className="space-y-5"
        >
          <ReconstructionComparison
            originalText={statements.raw}
            originalCreatedAt={statements.rawCreatedAt}
            reconstruction={latestReconstruction}
            loading={caseDetailsLoading}
          />
        </div>
      )}

      {activeTab === 'approved' && (
        <section
          id="narrative-panel-approved"
          role="tabpanel"
          aria-labelledby="narrative-tab-approved"
          tabIndex={0}
          className="space-y-4 rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-4 sm:p-6"
        >
          <div className="flex items-start gap-3 border-b border-[#E8E4DC] pb-4">
            <CheckCircle2 className="w-5 h-5 text-[#294D6B] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-serif-clean text-lg font-bold text-[#172D46]">Latest Patient-Approved Reconstruction</h2>
              <p className="text-xs text-[#5E7A91] mt-1 mb-0">
                Patient approval reflects the patient&apos;s review; it is not clinical verification and is separate from sharing consent.
              </p>
            </div>
          </div>
          {caseDetailsLoading ? (
            <p role="status" className="text-xs text-[#5E7A91]">Loading patient approval details…</p>
          ) : approval.hasApprovedVersion && statements.victimApproved ? (
            <>
              {latestReconstruction?.id !== approval.approvedReconstructionId && (
                <p className="notice notice-muted text-xs">
                  Showing the most recent approved version. A newer reconstruction may still be awaiting patient review.
                </p>
              )}
              <div className="rounded-xl border border-[#E0D9CD] bg-[#F8F6F1] p-4 text-sm leading-relaxed text-[#172D46] whitespace-pre-wrap break-words">
                {statements.victimApproved}
              </div>
              <p className="flex items-center gap-1.5 text-[11px] font-mono text-[#5E7A91] mb-0">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                Approval recorded: {formatDate(approval.approvedTimestamp)}
              </p>
            </>
          ) : (
            <p className="text-xs text-[#5E7A91]">
              {hasDataError
                ? 'Approval details are unavailable because the narrative records could not be loaded.'
                : 'No patient-approved reconstruction was returned in the records available under current access settings.'}
            </p>
          )}
        </section>
      )}

      {activeTab === 'history' && (
        <section
          id="narrative-panel-history"
          role="tabpanel"
          aria-labelledby="narrative-tab-history"
          tabIndex={0}
          className="space-y-6 rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-4 sm:p-6"
        >
          <div>
            <h2 className="font-serif-clean text-lg font-bold text-[#172D46]">Narrative Versions</h2>
            <p className="text-xs text-[#5E7A91] mt-1">
              Submitted versions returned by the backend. This is not a cryptographic audit trail.
            </p>
            {caseDetailsLoading ? (
              <p role="status" className="text-xs text-[#5E7A91]">Loading narrative history…</p>
            ) : versionHistory.length === 0 ? (
              <p className="text-xs text-[#5E7A91]">No narrative versions were returned for this patient history.</p>
            ) : (
              <ol className="space-y-2">
                {versionHistory.map((item, index) => (
                  <li key={`${item.version}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D8D2C6] bg-[#F8F6F1] p-3">
                    <span className="text-xs font-semibold text-[#294D6B]">{item.version || 'Version not provided'}</span>
                    <span className="text-[11px] font-mono text-[#5E7A91]">{item.date || 'Date not provided'}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="border-t border-[#E8E4DC] pt-5">
            <h2 className="font-serif-clean text-lg font-bold text-[#172D46] mb-1">AI Reconstruction Versions</h2>
            <p className="text-xs text-[#5E7A91] mt-0 mb-3">
              Revision history is shown as returned; a prior approval does not approve a later reconstruction.
            </p>
            {caseDetailsLoading
              ? <p role="status" className="text-xs text-[#5E7A91]">Loading reconstruction history…</p>
              : <ReconstructionHistory items={reconstructionHistory} />}
          </div>
        </section>
      )}
    </div>
  );
};
