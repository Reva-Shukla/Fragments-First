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
      return { label: status || 'Status not provided', badgeClass: 'badge-muted' };
  }
}

function getSharingState(caseItem) {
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
  if (caseItem.patient_consent_scope !== 'approved_only') return 'unavailable';
  if (caseItem.patient_consent_expires_at) {
    const expiresAt = new Date(caseItem.patient_consent_expires_at).getTime();
    if (!Number.isFinite(expiresAt)) return 'unavailable';
    if (expiresAt <= Date.now()) return 'expired';
  }
  return 'active';
}

export default function VictimDashboard() {
  const { displayName } = useAuth();
  const location = useLocation();
  const basePrefix = location.pathname.startsWith('/patient') ? '/patient' : '/victim';

  const [greeting] = useState(getTimeGreeting);
  const [loading, setLoading] = useState(true);
  const [cases, setCases] = useState([]);
  const [privateDrafts, setPrivateDrafts] = useState([]);
  const [supportingRecords, setSupportingRecords] = useState([]);
  const [loadError, setLoadError] = useState('');
  const [stats, setStats] = useState({
    total: null,
    drafts: null,
    submitted: null,
    approved: null,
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

      if (!Array.isArray(data)) {
        throw new Error('The health history response was not in the expected format.');
      }
      const caseList = data;
      setCases(caseList);

      if (caseList.length === 0) {
        setPrivateDrafts([]);
        setSupportingRecords([]);
        setStats({ total: 0, drafts: 0, submitted: 0, approved: 0, evidence: 0 });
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
      let approved = 0;
      let stmtFailures = 0;
      const allNarratives = [];
      statementResults.forEach((res) => {
        if (res.status !== 'fulfilled' || !Array.isArray(res.value?.data)) {
          stmtFailures += 1;
          return;
        }
        allNarratives.push(...res.value.data);
      });
      allNarratives.forEach((statement) => {
        if (statement.is_draft || statement.status === 'draft') {
          drafts += 1;
        } else {
          submitted += 1;
          if (
            statement.status === 'approved' ||
            statement.reconstructions?.some((reconstruction) => reconstruction.is_approved === true)
          ) {
            approved += 1;
          }
        }
      });
      const draftItems = statementResults.flatMap((res, index) => {
        if (res.status !== 'fulfilled' || !Array.isArray(res.value?.data)) return [];
        return res.value.data
          .filter((statement) => statement.is_draft || statement.status === 'draft')
          .map((statement) => ({
            ...statement,
            caseId: caseList[index].id,
            caseTitle: caseList[index].title || `Health history ${caseList[index].id}`,
          }));
      });
      draftItems.sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0));
      setPrivateDrafts(draftItems.slice(0, 3));

      const allEvidence = [];
      let evFailures = 0;
      evidenceResults.forEach((res, idx) => {
        if (res.status === 'fulfilled' && Array.isArray(res.value?.data?.items)) {
          const items = res.value.data.items;
          const parentTitle = caseList[idx]?.title || `Health history ${caseList[idx]?.id}`;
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
        approved: statementsStatus === 'error' ? null : approved,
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
      setPrivateDrafts([]);
      setSupportingRecords([]);
      setStats({ total: null, drafts: null, submitted: null, approved: null, evidence: null });
      setDataHealth({ cases: 'error', statements: 'error', evidence: 'error' });
      setLoadError('Your health histories could not be retrieved. Please retry.');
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
    setLoadError('');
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
      label: 'Health Histories',
      value: stats.total,
      sub:
        stats.total === null
          ? 'Unable to retrieve'
          : stats.total === 0
            ? 'No health histories yet'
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
          : 'Excluded from assigned-professional sharing',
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
      title: 'Start a health narrative',
      description: 'Write or record in your own words, with optional prompts and private drafts.',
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
      badge: 'Prototype only',
      description: 'Local masking preview; not secure document redaction.',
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

  const sharingCounts = cases.reduce(
    (counts, caseItem) => {
      counts[getSharingState(caseItem)] += 1;
      return counts;
    },
    { active: 0, inactive: 0, expired: 0, unavailable: 0 },
  );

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
          Start a health narrative in your own words, continue a private draft, or review previous submissions. You decide when to manage sharing.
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
                {loadError || 'Record counts are hidden rather than shown as zero while the connection is unavailable.'}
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
                    ? 'Narrative counts for some health histories could not be retrieved. '
                    : ''}
                {dataHealth.evidence === 'error'
                  ? 'Supporting record counts are temporarily unavailable.'
                  : dataHealth.evidence === 'partial'
                    ? 'Supporting files for some health histories could not be retrieved.'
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
            <span>Start or continue a health narrative</span>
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
              <p className="text-xs text-[#40566B] mt-3 mb-0">
                Patient-approved narratives: {stats.approved === null ? 'Unavailable' : stats.approved}. Patient approval is not clinical verification.
              </p>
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
                Drafts remain private. Assigned professionals require an active, versioned consent, an assignment, and patient approval of each shared narrative and reconstruction.
              </p>
              <div className="text-xs text-[#40566B] space-y-1 mb-4" aria-live="polite">
                <p className="m-0">
                  Sharing status:{' '}
                  {loading
                    ? 'Loading'
                    : dataHealth.cases === 'error'
                      ? 'Unavailable'
                      : cases.length === 0
                        ? 'No health histories yet'
                        : `${sharingCounts.active} active · ${sharingCounts.inactive} inactive · ${sharingCounts.expired} expired · ${sharingCounts.unavailable} unavailable`}
                </p>
                {!loading && dataHealth.cases === 'ready' && (
                  <p className="m-0">
                    Patient-approved narratives: {stats.approved === null ? 'Unavailable' : stats.approved}
                  </p>
                )}
              </div>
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

      <section aria-labelledby="continue-drafts-heading" className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 id="continue-drafts-heading" className="section-title mb-0">Continue private drafts</h2>
          <Link to={`${basePrefix}/submissions`} className="victim-inline-action-link">
            <span>Review all submissions</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
        {loading ? (
          <div className="card text-sm text-[#40566B]" role="status">Loading your private drafts...</div>
        ) : dataHealth.statements === 'error' ? (
          <div className="card text-sm text-[#40566B]" role="alert">
            Private drafts are unavailable right now. Retry to check again.
          </div>
        ) : privateDrafts.length > 0 ? (
          <div className="flex flex-col gap-3">
            {privateDrafts.map((draft) => (
              <div key={draft.id} className="card victim-record-row">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-[#172D46]">{draft.caseTitle}</div>
                  <p className="text-xs text-[#40566B] mt-1 mb-0">
                    Private draft · {draft.updated_at || draft.created_at
                      ? formatRecordDate(draft.updated_at || draft.created_at)
                      : 'Date not provided'}
                  </p>
                </div>
                <Link
                  to={`${basePrefix}/statement`}
                  state={{ draftId: draft.id }}
                  className="victim-inline-action-link shrink-0"
                  aria-label={`Continue private draft for ${draft.caseTitle}`}
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            ))}
            {dataHealth.statements === 'partial' && (
              <p className="text-xs text-[#805C30] mb-0">Some health histories could not be checked; more drafts may exist.</p>
            )}
          </div>
        ) : dataHealth.statements === 'partial' ? (
          <div className="card text-sm text-[#40566B]" role="status">
            Drafts could not be confirmed for every health history. Retry or review submissions for available records.
          </div>
        ) : (
          <div className="card text-sm text-[#40566B]">
            No private drafts were returned. Start a health narrative whenever you feel ready.
          </div>
        )}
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

      {/* Health Histories List */}
      {!loading && dataHealth.cases === 'ready' && cases.length > 0 && (
        <section aria-labelledby="case-records-heading" className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 id="case-records-heading" className="section-title mb-0">
              Your Health Histories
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
                        Health history ID {c.id} · Created {formatRecordDate(c.created_at)}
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
            You have not created a health history yet. Start{' '}
            <Link
              to={`${basePrefix}/statement`}
              className="font-semibold underline text-[#172D46] hover:text-[#294D6B]"
            >
              a health narrative
            </Link>{' '}
            to begin in your own time whenever you feel ready.
          </span>
        </div>
      )}
    </VictimLayout>
  );
}
