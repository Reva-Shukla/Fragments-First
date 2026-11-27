import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import VictimLayout from '../../components/victim/VictimLayout';
import KintsugiHeartEmblem from '../../components/landing/KintsugiHeartEmblem';
import { useAuth } from '../../context/AuthContext';
import { casesApi, statementsApi, evidenceApi } from '../../api/client';
import {
  PenTool,
  FileCheck2,
  ShieldCheck,
  HelpCircle,
  Lock,
  FolderGit2,
  ArrowRight,
  Clock,
  FileText,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatRecordDate(value) {
  if (!value) return 'Date unavailable';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatCaseStatus(status) {
  switch (status) {
    case 'open':
      return { label: 'Open', badgeClass: 'badge-blue' };
    case 'in_progress':
      return { label: 'In Progress', badgeClass: 'badge-amber' };
    case 'review':
      return { label: 'Under Review', badgeClass: 'badge-amber' };
    case 'closed':
      return { label: 'Closed', badgeClass: 'badge-muted' };
    default:
      return { label: status || 'Recorded', badgeClass: 'badge-blue' };
  }
}

export default function VictimDashboard() {
  const { displayName } = useAuth();
  const location = useLocation();
  const basePrefix = location.pathname.startsWith('/patient') ? '/patient' : '/victim';

  const [greeting] = useState(getTimeGreeting);
  const [loading, setLoading] = useState(true);
  const [cases, setCases] = useState([]);
  const [supportingRecords, setSupportingRecords] = useState([]);
  const [stats, setStats] = useState({
    total: null,
    drafts: null,
    submitted: null,
    evidence: null,
  });
  const [dataHealth, setDataHealth] = useState({
    cases: 'loading', // 'loading' | 'ready' | 'error'
    statements: 'loading', // 'loading' | 'ready' | 'partial' | 'error'
    evidence: 'loading', // 'loading' | 'ready' | 'partial' | 'error'
  });

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyFetchResult = useCallback(async (seq) => {
    try {
      const { data } = await casesApi.list();
      if (!mountedRef.current || requestSeqRef.current !== seq) return;

      const caseList = Array.isArray(data) ? data : [];
      setCases(caseList);

      if (caseList.length === 0) {
        setSupportingRecords([]);
        setStats({ total: 0, drafts: 0, submitted: 0, evidence: 0 });
        setDataHealth({ cases: 'ready', statements: 'ready', evidence: 'ready' });
        return;
      }

      const [statementResults, evidenceResults] = await Promise.all([
        Promise.allSettled(caseList.map((c) => statementsApi.getByCase(c.id))),
        Promise.allSettled(caseList.map((c) => evidenceApi.getByCase(c.id))),
      ]);

      if (!mountedRef.current || requestSeqRef.current !== seq) return;

      let drafts = 0;
      let submitted = 0;
      let stmtFailures = 0;
      statementResults.forEach((res) => {
        if (res.status === 'fulfilled') {
          const stmts = Array.isArray(res.value?.data) ? res.value.data : [];
          drafts += stmts.filter((s) => s.is_draft).length;
          submitted += stmts.filter((s) => !s.is_draft).length;
        } else {
          stmtFailures += 1;
        }
      });

      const allEvidence = [];
      let evFailures = 0;
      evidenceResults.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          const items = Array.isArray(res.value?.data?.items) ? res.value.data.items : [];
          const parentTitle = caseList[idx]?.title || `Case #${caseList[idx]?.id}`;
          items.forEach((ev) => allEvidence.push({ ...ev, caseTitle: parentTitle }));
        } else {
          evFailures += 1;
        }
      });

      const statementsStatus =
        stmtFailures === 0
          ? 'ready'
          : stmtFailures < caseList.length
            ? 'partial'
            : 'error';
      const evidenceStatus =
        evFailures === 0
          ? 'ready'
          : evFailures < caseList.length
            ? 'partial'
            : 'error';

      setSupportingRecords(allEvidence);
      setStats({
        total: caseList.length,
        drafts: statementsStatus === 'error' ? null : drafts,
        submitted: statementsStatus === 'error' ? null : submitted,
        evidence: evidenceStatus === 'error' ? null : allEvidence.length,
      });
      setDataHealth({
        cases: 'ready',
        statements: statementsStatus,
        evidence: evidenceStatus,
      });
    } catch {
      if (!mountedRef.current || requestSeqRef.current !== seq) return;
      setCases([]);
      setSupportingRecords([]);
      setStats({ total: null, drafts: null, submitted: null, evidence: null });
      setDataHealth({ cases: 'error', statements: 'error', evidence: 'error' });
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    applyFetchResult(seq);
  }, [applyFetchResult]);

  const loadDashboard = () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setDataHealth({ cases: 'loading', statements: 'loading', evidence: 'loading' });
    applyFetchResult(seq);
  };

  const submittedCount = stats.submitted ?? 0;
  const draftCount = stats.drafts ?? 0;
  const narrativeTotal = submittedCount + draftCount;
  const submittedWidthPct = narrativeTotal > 0 ? (submittedCount / narrativeTotal) * 100 : 0;
  const draftWidthPct = narrativeTotal > 0 ? (draftCount / narrativeTotal) * 100 : 0;

  const hasCompleteFailure = !loading && dataHealth.cases === 'error';
  const hasPartialFailure =
    !loading &&
    dataHealth.cases === 'ready' &&
    (dataHealth.statements !== 'ready' || dataHealth.evidence !== 'ready');

  const statItems = [
    {
      id: 'stat-case-records',
      label: 'Case Records',
      value: stats.total,
      sub:
        stats.total === null
          ? 'Unable to retrieve'
          : stats.total === 0
            ? 'No case records yet'
            : 'Total associated records',
    },
    {
      id: 'stat-submitted-narratives',
      label: 'Submitted Narratives',
      value: stats.submitted,
      sub:
        stats.submitted === null
          ? 'Unable to retrieve'
          : 'Submitted in your workspace',
    },
    {
      id: 'stat-private-drafts',
      label: 'Private Drafts',
      value: stats.drafts,
      sub:
        stats.drafts === null
          ? 'Unable to retrieve'
          : 'Saved privately for your eyes',
    },
    {
      id: 'stat-supporting-records',
      label: 'Supporting Records',
      value: stats.evidence,
      sub:
        stats.evidence === null
          ? 'Unable to retrieve'
          : 'Files linked across records',
    },
  ];

  const quickActions = [
    {
      id: 'dash-write-statement',
      to: `${basePrefix}/statement`,
      icon: PenTool,
      iconTone: 'blue',
      title: 'Document Narrative',
      description: 'Write or record memories at your own pace and save drafts privately.',
    },
    {
      id: 'dash-view-submissions',
      to: `${basePrefix}/submissions`,
      icon: FileCheck2,
      iconTone: 'blue',
      title: 'My Submissions',
      description: 'Review your entries, AI-organized reconstructions, and revision history.',
    },
    {
      id: 'dash-redaction-studio',
      to: `${basePrefix}/redaction`,
      icon: ShieldCheck,
      iconTone: 'gold',
      title: 'Supporting Records & Redaction',
      badge: 'On-Device Privacy Tool',
      description: 'Mask sensitive details from medical or lab records inside your browser.',
    },
    {
      id: 'dash-help',
      to: `${basePrefix}/help`,
      icon: HelpCircle,
      iconTone: 'blue',
      title: 'Help & Resources',
      description: 'Understand how drafts, consent controls, and AI assistance work.',
    },
  ];

  return (
    <VictimLayout>
      {/* Editorial Welcome Section */}
      <header className="victim-welcome-header victim-dash-enter-1">
        <div className="victim-greeting-pill">
          <Clock className="w-3.5 h-3.5 text-[#805C30] shrink-0" aria-hidden="true" />
          <span>{greeting}</span>
        </div>

        <h1 className="page-header-title">{displayName || 'Patient Workspace'}</h1>
        <p className="font-script victim-welcome-cursive">
          Your story unfolds at your own pace.
        </p>
        <p className="victim-welcome-subtitle">
          Document health incidents, symptoms, and care timelines in your own words. Drafts stay private until you choose to submit them.
        </p>
      </header>

      {/* Complete or Partial Data Retrieval Feedback */}
      {hasCompleteFailure && (
        <div id="dash-error-banner" role="alert" className="victim-fetch-banner victim-fetch-banner-error">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#9B2C2C] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong className="text-[#172D46] text-sm font-semibold block">
                We could not retrieve your workspace records.
              </strong>
              <p className="text-xs text-[#40566B] mt-0.5 mb-0">
                Record counts are hidden rather than shown as zero while the connection is unavailable.
              </p>
            </div>
          </div>
          <button
            type="button"
            id="dash-retry-btn"
            onClick={loadDashboard}
            className="victim-retry-btn"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {hasPartialFailure && (
        <div id="dash-partial-banner" role="status" className="victim-fetch-banner victim-fetch-banner-warn">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#805C30] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong className="text-[#172D46] text-sm font-semibold block">
                Some workspace details could not be fully loaded.
              </strong>
              <p className="text-xs text-[#40566B] mt-0.5 mb-0">
                {dataHealth.statements === 'error'
                  ? 'Narrative counts are temporarily unavailable. '
                  : dataHealth.statements === 'partial'
                    ? 'Narrative counts for some case records could not be retrieved. '
                    : ''}
                {dataHealth.evidence === 'error'
                  ? 'Supporting record counts are temporarily unavailable.'
                  : dataHealth.evidence === 'partial'
                    ? 'Supporting files for some case records could not be retrieved.'
                    : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            id="dash-retry-btn"
            onClick={loadDashboard}
            className="victim-retry-btn"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Full-Width Signature Midnight Navy Narrative Card */}
      <section className="victim-signature-card victim-dash-enter-2" aria-labelledby="signature-narrative-heading">
        <div className="victim-signature-glow" aria-hidden="true" />
        <div className="victim-signature-content">
          <div className="victim-signature-kicker">YOUR NARRATIVE SPACE</div>
          <h2 id="signature-narrative-heading" className="victim-signature-heading">
            Every fragment is a beginning.
          </h2>
          <p className="victim-signature-text">
            Write or record whenever you feel ready.
          </p>
          <Link
            to={`${basePrefix}/statement`}
            id="dash-signature-cta"
            className="victim-signature-cta"
          >
            <span>Open your narrative</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="victim-signature-emblem" aria-hidden="true">
          <div className="victim-signature-emblem-aura" />
          <KintsugiHeartEmblem staticEmblem outlineSilhouette />
        </div>
      </section>

      {/* Four Real Database-Backed Stat Cards */}
      <section aria-label="Workspace Statistics" className="victim-dash-enter-3">
        {loading ? (
          <div className="stat-grid" aria-busy="true" aria-label="Loading workspace metrics">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="stat-card victim-skeleton-card">
                <div className="victim-skeleton-line w-24 h-3" />
                <div className="victim-skeleton-line w-14 h-8 mt-2 mb-1" />
                <div className="victim-skeleton-line w-36 h-3" />
              </div>
            ))}
          </div>
        ) : (
          <div className="stat-grid">
            {statItems.map((item) => (
              <div key={item.id} id={item.id} className="stat-card victim-stat-card">
                <span className="stat-label">{item.label}</span>
                <span className="stat-value">
                  {item.value === null ? '—' : item.value}
                </span>
                <span className="stat-sub">{item.sub}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Narrative Overview Visualization & Privacy / Consent Card */}
      <section className="victim-insights-row victim-dash-enter-4" aria-label="Narrative Overview and Consent Controls">
        {/* Narrative Overview Card */}
        <div id="dash-narrative-overview" className="card victim-overview-card">
          <div className="victim-card-head-row">
            <div>
              <div className="victim-mini-kicker">NARRATIVE OVERVIEW</div>
              <h2 className="section-title mb-0">Submitted Narratives &amp; Drafts</h2>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 mt-4" aria-busy="true">
              <div className="victim-skeleton-line w-full h-3" />
              <div className="victim-skeleton-line w-2/3 h-4" />
            </div>
          ) : dataHealth.statements === 'error' ? (
            <p className="text-sm text-[#40566B] mt-3 mb-0">
              Narrative distribution could not be retrieved right now. Use Retry above to refresh.
            </p>
          ) : (
            <div className="mt-4">
              {narrativeTotal === 0 ? (
                <>
                  <div className="victim-segmented-track" aria-hidden="true" />
                  <p className="text-xs text-[#40566B] mt-3 mb-3 leading-relaxed">
                    No narratives or drafts recorded yet. Write or record whenever you feel ready.
                  </p>
                </>
              ) : (
                <div
                  className="victim-segmented-track"
                  role="img"
                  aria-label={`${submittedCount} submitted narratives and ${draftCount} private drafts`}
                >
                  {submittedCount > 0 && (
                    <div
                      className="victim-segment-submitted"
                      style={{ width: `${submittedWidthPct}%` }}
                    />
                  )}
                  {draftCount > 0 && (
                    <div
                      className="victim-segment-draft"
                      style={{ width: `${draftWidthPct}%` }}
                    />
                  )}
                </div>
              )}

              <div className="victim-overview-legend">
                <div className="victim-legend-item">
                  <span className="victim-legend-dot victim-dot-navy" aria-hidden="true" />
                  <span className="victim-legend-label">Submitted Narratives</span>
                  <strong className="victim-legend-count">{submittedCount}</strong>
                </div>
                <div className="victim-legend-item">
                  <span className="victim-legend-dot victim-dot-gold" aria-hidden="true" />
                  <span className="victim-legend-label">Private Drafts</span>
                  <strong className="victim-legend-count">{draftCount}</strong>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Privacy & Consent Card */}
        <div id="dash-privacy-consent-card" className="card victim-consent-card">
          <div className="flex items-start gap-3">
            <div className="victim-consent-icon" aria-hidden="true">
              <Lock className="w-4 h-4 text-[#805C30]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="victim-mini-kicker">PRIVACY &amp; CONSENT</div>
              <h2 className="section-title mb-2">Consent-Controlled Access</h2>
              <p className="text-[13.5px] text-[#40566B] leading-relaxed mb-4">
                Private drafts stay hidden from reviewing professionals. Submitting a narrative makes it eligible for review only when matching consent is granted — review, scope, or revoke sharing anytime.
              </p>
              <Link
                to={`${basePrefix}/receipts`}
                id="dash-manage-consent"
                className="victim-consent-link"
              >
                <span>Manage Consent</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Secondary Quick Actions */}
      <section aria-labelledby="quick-actions-heading" className="mt-8 victim-dash-enter-5">
        <h2 id="quick-actions-heading" className="section-title mb-3">
          Workspace Tools
        </h2>

        <div className="victim-actions-grid">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.id}
                to={action.to}
                id={action.id}
                className="card victim-action-card group"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`victim-action-icon ${
                      action.iconTone === 'gold'
                        ? 'victim-action-icon-gold'
                        : 'victim-action-icon-blue'
                    }`}
                    aria-hidden="true"
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="victim-action-title">{action.title}</span>
                      <ArrowRight className="victim-action-arrow w-4 h-4 shrink-0" aria-hidden="true" />
                    </div>
                    {action.badge && (
                      <span className="victim-tool-tag">{action.badge}</span>
                    )}
                    <p className="victim-action-desc">{action.description}</p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Associated Case Records List */}
      {!loading && dataHealth.cases === 'ready' && cases.length > 0 && (
        <section aria-labelledby="case-records-heading" className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 id="case-records-heading" className="section-title mb-0">
              Your Associated Case Records
            </h2>
            <span className="text-xs font-mono text-[#40566B]">
              {cases.length} {cases.length === 1 ? 'record' : 'records'}
            </span>
          </div>
          <div className="flex flex-col gap-3">
            {cases.slice(0, 5).map((c) => {
              const statusInfo = formatCaseStatus(c.status);
              return (
                <div key={c.id} className="card victim-record-row">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="victim-record-icon victim-action-icon-blue" aria-hidden="true">
                      <FolderGit2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[14px] text-[#172D46] break-words">
                        {c.title}
                      </div>
                      <div className="text-xs text-[#40566B] font-mono mt-0.5">
                        Record FF-{String(c.id).padStart(6, '0')} · Opened {formatRecordDate(c.created_at)}
                      </div>
                    </div>
                  </div>
                  <span className={`badge ${statusInfo.badgeClass} shrink-0`}>
                    {statusInfo.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Linked Supporting Records List */}
      {!loading && supportingRecords.length > 0 && (
        <section aria-labelledby="supporting-records-heading" className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 id="supporting-records-heading" className="section-title mb-0">
              Supporting Records on File
            </h2>
            <Link
              to={`${basePrefix}/redaction`}
              className="victim-inline-action-link"
            >
              <span>Open Redaction Studio</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="flex flex-col gap-3">
            {supportingRecords.slice(0, 4).map((ev) => (
              <div key={ev.id} className="card victim-record-row">
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="victim-record-icon victim-action-icon-gold" aria-hidden="true">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-[14px] text-[#172D46] break-words">
                      {ev.title || ev.original_filename}
                    </div>
                    <div className="text-xs text-[#40566B] font-mono mt-0.5 break-words">
                      {ev.caseTitle} · {(ev.file_type || 'file').toUpperCase()}
                      {ev.created_at ? ` · Added ${formatRecordDate(ev.created_at)}` : ''}
                    </div>
                  </div>
                </div>
                <span className="badge badge-blue shrink-0">On Record</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Genuine Empty State */}
      {!loading && dataHealth.cases === 'ready' && cases.length === 0 && (
        <div id="dash-empty-notice" className="notice notice-cerulean mt-8">
          <span>
            You have not initiated a narrative record yet. Open{' '}
            <Link
              to={`${basePrefix}/statement`}
              className="font-semibold underline text-[#172D46] hover:text-[#294D6B]"
            >
              Health &amp; Incident Narrative
            </Link>{' '}
            to begin in your own time whenever you feel ready.
          </span>
        </div>
      )}
    </VictimLayout>
  );
}
