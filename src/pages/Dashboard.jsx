import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { useCase } from '../context/CaseContext';
import { statementsApi } from '../api/client';
import { MetricCard } from '../components/common/MetricCard';
import { EthicalNoticeBanner } from '../components/common/EthicalNoticeBanner';
import { CaseDataNotice } from '../components/common/CaseDataNotice';

function hasActiveConsent(caseItem) {
  if (
    caseItem.patientConsentGranted !== true ||
    caseItem.patientConsentRevoked !== false ||
    caseItem.patientConsentScope === 'none'
  ) {
    return false;
  }

  if (caseItem.patientConsentExpiresAt) {
    const expiresAt = new Date(caseItem.patientConsentExpiresAt).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  }

  return true;
}

function getErrorMessage(error) {
  return error.response?.data?.detail || error.message || 'Could not load recent submissions.';
}

function formatStatus(status) {
  if (!status) return 'Status not provided';
  if (status === 'approved') return 'Patient-approved';
  if (status === 'submitted') return 'Submitted';
  if (status === 'review' || status === 'under_review') return 'In review';
  return status.replaceAll('_', ' ');
}

export const Dashboard = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    cases,
    currentCase,
    selectCase,
    dashboardStats,
    dashboardStatsError,
    loading: casesLoading,
    error: casesError,
    fetchCases,
  } = useCase();
  const [recentSubmissions, setRecentSubmissions] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(true);
  const [submissionsError, setSubmissionsError] = useState('');
  const prefix = location.pathname.startsWith('/professional') ? '/professional' : '/authority';

  useEffect(() => {
    let active = true;

    if (cases.length === 0) {
      setRecentSubmissions([]);
      setSubmissionsError('');
      setSubmissionsLoading(false);
      return () => {
        active = false;
      };
    }

    setSubmissionsLoading(true);
    setSubmissionsError('');

    Promise.all(
      cases.map(async (caseItem) => {
        const { data } = await statementsApi.getByCase(caseItem.id);
        if (!Array.isArray(data)) {
          throw new Error(`Narrative records for ${caseItem.displayId || caseItem.id} were not returned in the expected format.`);
        }
        return data
          .filter((statement) => !statement.is_draft && statement.status !== 'draft')
          .map((statement) => ({
            ...statement,
            caseId: caseItem.id,
            displayId: caseItem.displayId || caseItem.id,
            caseTitle: caseItem.title,
          }));
      }),
    )
      .then((submissionGroups) => {
        if (!active) return;
        const submissions = submissionGroups
          .flat()
          .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
          .slice(0, 5);
        setRecentSubmissions(submissions);
      })
      .catch((error) => {
        if (!active) return;
        setRecentSubmissions([]);
        setSubmissionsError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setSubmissionsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cases]);

  const sharedHistories = cases.filter(hasActiveConsent).length;
  const clarificationItems = (currentCase.claims || []).filter((claim) => claim.missingInformation);

  const openPatientRecords = () => navigate(`${prefix}/cases`);
  const openInformationConsistency = () => navigate(`${prefix}/claim-verification`);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <header>
        <h1 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
          Clinical Overview
        </h1>
        <p className="text-xs text-[#5E7A91] mt-1">
          Consent-scoped patient histories, narrative review activity, and recent submissions.
        </p>
      </header>

      <section className="relative overflow-hidden rounded-3xl bg-[#fbf9f4] border border-[#D8D2C6] shadow-[0_6px_30px_rgba(23,45,70,0.06)]">
        <div className="pointer-events-none absolute -top-16 -left-16 w-56 h-56 rounded-full bg-[#C5A77B]/15 blur-3xl" />
        <div className="flex flex-col md:flex-row">
          <div className="flex-1 p-6 sm:p-8 lg:p-10 relative z-10 flex flex-col justify-between">
            <div>
              <h2 className="font-brand text-3xl sm:text-4xl font-bold text-[#172D46] tracking-tight">
                Fragments First
              </h2>
              <p className="font-brand italic text-lg sm:text-xl text-[#294D6B] mt-1.5 font-medium tracking-wide">
                Report. Reconstruct. Resolve.
              </p>
              <div className="w-16 h-[2px] bg-[#C5A77B] my-3.5" />
              <p className="font-sans text-xs sm:text-sm text-[#5E7A91] leading-relaxed max-w-xl font-medium">
                Support patient history reconstruction and clear clinical communication. Patient-reported narratives and AI-assisted drafts are not diagnoses or treatment recommendations.
              </p>
            </div>
            <div className="mt-6 flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={openPatientRecords}
                className="px-5 py-2.5 rounded-full bg-[#294D6B] hover:bg-[#172D46] text-[#E8E4DC] font-sans text-xs sm:text-sm font-semibold flex items-center gap-2.5 shadow-[0_4px_16px_rgba(41,77,107,0.3)] transition-all"
              >
                <FileText className="w-4 h-4 text-[#C5A77B]" />
                <span>Open Patient Records</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={openInformationConsistency}
                className="px-4 py-2.5 rounded-full bg-white/90 hover:bg-white text-[#294D6B] font-sans text-xs sm:text-sm font-semibold border border-[#D8D2C6] hover:border-[#294D6B] transition-all"
              >
                Review Information Consistency
              </button>
            </div>
          </div>
          <div className="md:w-5/12 lg:w-1/2 relative min-h-[190px] md:min-h-[280px] overflow-hidden bg-[#061833]">
            <div className="absolute inset-0 bg-gradient-to-tr from-[#021833] via-[#092c5a] to-[#04152d]" />
            <img
              src="/hero-puzzle-head.png"
              alt="Fragments First patient history reconstruction"
              className="w-full h-full object-cover object-center relative z-0 opacity-95"
            />
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_60%_45%,rgba(14,165,233,0.3)_0%,transparent_65%)] pointer-events-none z-10" />
          </div>
        </div>
      </section>

      <EthicalNoticeBanner clinical />
      <CaseDataNotice dataErrors={currentCase.dataErrors} sources={['claims', 'verifications']} />

      {(casesError || dashboardStatsError || submissionsError) && (
        <div role="alert" className="notice notice-rose space-y-2">
          {casesError && <p>Patient records are unavailable: {casesError}</p>}
          {dashboardStatsError && <p>Overview statistics are unavailable: {dashboardStatsError}</p>}
          {submissionsError && <p>Recent submissions are unavailable: {submissionsError}</p>}
          {casesError && (
            <button type="button" onClick={fetchCases} className="inline-flex items-center gap-1.5 font-semibold underline">
              <RefreshCw className="w-3.5 h-3.5" />
              Retry patient records
            </button>
          )}
        </div>
      )}

      <section aria-label="Clinical overview metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <MetricCard
          title="Shared Patient Histories"
          value={casesLoading && cases.length === 0 ? 'Loading' : sharedHistories}
          subtitle="Records with active patient consent"
          icon={FileText}
        />
        <MetricCard
          title="Narratives Awaiting Review"
          value={dashboardStats?.pending_reviews_count ?? 'Not provided'}
          subtitle="Review-item count returned by the dashboard API"
          icon={Clock}
        />
        <MetricCard
          title="Patient-Approved Narratives"
          value={dashboardStats?.approved_reconstructions_count ?? 'Not provided'}
          subtitle="Approval is not clinical verification"
          icon={FileText}
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 rounded-2xl bg-white/90 backdrop-blur-md border border-[#D8D2C6] p-5 sm:p-6 shadow-[0_4px_20px_rgba(23,45,70,0.05)]">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="font-serif-clean text-lg font-bold text-[#172D46]">Recent Submissions</h2>
              <p className="font-sans text-xs text-[#5E7A91] mt-0.5">
                Submitted patient narratives returned by the API; private drafts are excluded.
              </p>
            </div>
            <button
              type="button"
              onClick={openPatientRecords}
              className="text-xs font-semibold text-[#294D6B] hover:text-[#172D46] whitespace-nowrap"
            >
              All records
            </button>
          </div>

          {submissionsLoading ? (
            <div className="py-8 text-center text-xs text-[#5E7A91]">Loading submitted narratives…</div>
          ) : submissionsError ? (
            <div className="py-8 text-center text-xs text-[#9B2C2C]">Recent submissions could not be loaded.</div>
          ) : recentSubmissions.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#5E7A91]">
              No submitted narratives were returned for the available patient histories.
            </div>
          ) : (
            <ul className="divide-y divide-[#E8E4DC]">
              {recentSubmissions.map((submission) => (
                <li key={`${submission.caseId}-${submission.id}`} className="py-3 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => {
                      selectCase(submission.caseId);
                      navigate(`${prefix}/statement-review`);
                    }}
                    className="w-full text-left flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 group"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-sm text-[#172D46] group-hover:text-[#294D6B] truncate">
                        {submission.caseTitle || 'Patient history'}
                      </span>
                      <span className="block text-[11px] text-[#5E7A91] font-mono mt-0.5">
                        {submission.displayId} · {formatStatus(submission.status)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[#5E7A91] font-mono shrink-0">
                      <Clock className="w-3.5 h-3.5" />
                      {submission.created_at ? new Date(submission.created_at).toLocaleDateString() : 'Date not provided'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl bg-white/90 backdrop-blur-md border border-[#D8D2C6] p-5 sm:p-6 shadow-[0_4px_20px_rgba(23,45,70,0.05)]">
          <div className="flex items-center gap-2.5 mb-3">
            <AlertCircle className="w-4 h-4 text-[#8E6E3C]" />
            <h2 className="font-serif-clean text-base font-bold text-[#172D46]">Clarification Notes</h2>
          </div>
          <p className="text-[11px] text-[#5E7A91] mb-4">
            Information gaps returned for the selected patient history only.
          </p>
          {clarificationItems.length === 0 ? (
            <p className="text-xs text-[#5E7A91] leading-relaxed">
              No clarification notes were returned for {currentCase.displayId || 'the selected history'}. This does not indicate that no clarification is needed.
            </p>
          ) : (
            <ul className="space-y-3">
              {clarificationItems.slice(0, 4).map((claim) => (
                <li key={claim.id} className="border-l-2 border-[#C5A77B] pl-3">
                  <span className="block text-[10px] text-[#5E7A91] font-mono">{claim.id}</span>
                  <p className="text-xs text-[#233B54] leading-relaxed">{claim.missingInformation}</p>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={openInformationConsistency}
            className="mt-4 text-xs font-semibold text-[#294D6B] hover:text-[#172D46]"
          >
            View information consistency
          </button>
        </section>
      </div>
    </div>
  );
};
