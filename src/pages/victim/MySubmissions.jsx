import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import VictimLayout from '../../components/victim/VictimLayout';
import { casesApi, statementsApi, reconstructionApi } from '../../api/client';
import Spinner from '../../components/victim/Spinner';
import { 
  FileText, 
  Brain, 
  ChevronUp,
  Clock
} from 'lucide-react';

function StatementCard({ statement, onContinueDraft }) {
  const [recons, setRecons] = useState(null);
  const [loadingRecons, setLoadingRecons] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reconsError, setReconsError] = useState('');

  const loadRecons = async () => {
    if (recons !== null) { setExpanded((v) => !v); return; }
    setLoadingRecons(true);
    setReconsError('');
    try {
      const { data } = await reconstructionApi.getForStatement(statement.id);
      if (!Array.isArray(data)) {
        throw new Error('The reconstruction response was not in the expected format.');
      }
      setRecons(data);
      setExpanded(true);
    } catch (err) {
      setReconsError(err.response?.data?.detail || err.message || 'Could not load AI reconstructions.');
      setExpanded(true);
    } finally {
      setLoadingRecons(false);
    }
  };

  const excerpt = statement.original_text?.slice(0, 220);
  const truncated = statement.original_text?.length > 220;

  return (
    <div className={`statement-card ${statement.is_draft ? 'is-draft' : 'is-submitted'} hover:border-[#C5A77B]/80 transition-all`}>
      <div className="statement-meta">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="receipt-id">Narrative ID: {statement.id ?? 'Not provided'}</span>
          <span className={`badge ${statement.is_draft ? 'badge-amber' : 'badge-green'}`}>
            {statement.is_draft ? 'Private Draft' : 'Submitted'}
          </span>
          <span className="badge badge-muted">v{statement.version ?? 'Not provided'}</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[#5E7A91]">
          <Clock className="w-3.5 h-3.5 text-[#8FAFC4]" />
          <span>
            {statement.created_at && !Number.isNaN(new Date(statement.created_at).getTime())
              ? new Date(statement.created_at).toLocaleString()
              : 'Date not provided'}
          </span>
        </div>
      </div>

      <div className="statement-excerpt">
        {excerpt}{truncated && '…'}
      </div>

      <div className="flex items-center gap-2 flex-wrap pt-1">
        {statement.is_draft && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onContinueDraft(statement)}
          >
            Continue private draft
          </button>
        )}
        {!statement.is_draft && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={loadRecons}
            disabled={loadingRecons}
          >
            {loadingRecons ? (
              <Spinner />
            ) : reconsError ? (
              <>
                <Brain className="w-3.5 h-3.5 text-[#C5A77B]" />
                <span>Retry AI Reconstruction Lookup</span>
              </>
            ) : expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 text-[#8FAFC4]" />
                <span>Hide AI Reconstruction</span>
              </>
            ) : (
              <>
                <Brain className="w-3.5 h-3.5 text-[#C5A77B]" />
                <span>View AI Reconstruction</span>
              </>
            )}
          </button>
        )}
      </div>

      {expanded && reconsError && (
        <div role="alert" className="notice notice-rose mt-2 text-xs">
          {reconsError}
        </div>
      )}

      {expanded && !reconsError && recons !== null && (
        <div className="mt-2">
          {recons.length === 0 ? (
            <div className="notice notice-muted text-xs">
              No AI narrative reconstruction has been generated for this statement yet.
              Go to <strong>My Statement</strong> to generate one.
            </div>
          ) : (
            recons.map((r) => (
              <div key={r.id} className="recon-panel bg-[#FCFBF9] border border-[#D8D2C6] mb-3">
                <div className="flex justify-between items-center mb-2 flex-wrap gap-2">
                  <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[#294D6B] flex items-center gap-1.5">
                    <Brain className="w-3.5 h-3.5 text-[#C5A77B]" />
                    <span>AI Narrative Reconstruction</span>
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {r.ai_source === 'live' ? (
                      <span className="badge badge-blue">Live provider</span>
                    ) : r.ai_source === 'demo' ? (
                      <span className="badge badge-amber">Synthetic demo</span>
                    ) : (
                      <span className="badge badge-muted">Source not provided</span>
                    )}
                    {r.is_approved === true && <span className="badge badge-green">Approved by you</span>}
                    {r.is_approved === false && r.victim_feedback && <span className="badge badge-rose">Correction Requested</span>}
                    {!r.is_approved && !r.victim_feedback && (
                      <span className="badge badge-muted">Awaiting your review</span>
                    )}
                  </div>
                </div>
                <p className="recon-text text-sm leading-relaxed">{r.reconstructed_statement}</p>
                {r.preserved_uncertainties?.length > 0 && (
                  <div className="mt-3 pt-2 border-t border-[#D8D2C6]/50">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#8FAFC4] font-semibold">
                      Preserved Uncertainties:
                    </span>
                    <ul className="text-xs text-[#5E7A91] pl-4 list-disc mt-1 space-y-0.5">
                      {r.preserved_uncertainties.map((u, i) => <li key={i}>{u}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function MySubmissions() {
  const navigate = useNavigate();
  const location = useLocation();
  const basePrefix = location.pathname.startsWith('/patient') ? '/patient' : '/victim';
  const [statementsMap, setStatementsMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
  const [loadError, setLoadError] = useState('');

  const loadStatements = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data: caseList } = await casesApi.list();
      if (!Array.isArray(caseList)) {
        throw new Error('The case list response was not in the expected format.');
      }
      const results = await Promise.allSettled(
        caseList.map((c) => statementsApi.getByCase(c.id))
      );
      const map = {};
      let failedCases = 0;
      results.forEach((result, index) => {
        if (result.status === 'fulfilled' && Array.isArray(result.value?.data)) {
          map[caseList[index].id] = result.value.data;
        } else {
          failedCases += 1;
        }
      });
      setStatementsMap(map);
      if (failedCases > 0) {
        setLoadError(
          `Could not load statements for ${failedCases} of ${caseList.length} case record${failedCases === 1 ? '' : 's'}.`
        );
      }
    } catch (err) {
      setStatementsMap({});
      setLoadError(err.response?.data?.detail || err.message || 'Could not load your statements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatements();
  }, [loadStatements]);

  const allStatements = Object.values(statementsMap).flat();
  const drafts = allStatements.filter((s) => s.is_draft);
  const submitted = allStatements.filter((s) => !s.is_draft);
  const shown = activeTab === 'drafts' ? drafts : activeTab === 'submitted' ? submitted : allStatements;
  const continueDraft = (statement) => {
    navigate(`${basePrefix}/statement`, { state: { draftId: statement.id } });
  };

  return (
    <VictimLayout>
      {/* Header */}
      <div className="page-header">
        <h1 className="page-header-title">My Submissions</h1>
        <p className="page-header-subtitle">
          Review your health narratives and continue a private draft when you are ready.
          Drafts are excluded from assigned-professional sharing; administrators may have broader access. Submitted narratives are available to assigned professionals only when the health history's consent settings allow access.
        </p>
      </div>

      {/* Filter Tabs */}
      {loadError && (
        <div role="alert" className="notice notice-rose mb-4 flex flex-wrap items-center justify-between gap-3">
          <span>{loadError}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadStatements}>
            Retry
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 mb-6">
        {[
          { key: 'all', label: `All Records (${allStatements.length})` },
          { key: 'submitted', label: `Submitted (${submitted.length})` },
          { key: 'drafts', label: `Private Drafts (${drafts.length})` },
        ].map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              activeTab === key
                ? 'bg-[#294D6B] text-[#FCFBF9] shadow-sm'
                : 'bg-white/80 hover:bg-white text-[#5E7A91] border border-[#D8D2C6]'
            }`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-3 text-xs text-[#5E7A91] py-8">
          <Spinner />
          <span>Retrieving your narrative records...</span>
        </div>
      ) : shown.length === 0 ? (
        <div className="empty-state">
          <div className="w-12 h-12 rounded-2xl bg-[#EAF1F7] border border-[#8FAFC4]/50 flex items-center justify-center text-[#294D6B] mx-auto mb-3">
            <FileText className="w-6 h-6 text-[#294D6B]" />
          </div>
          <div className="empty-title">{loadError ? 'Results May Be Incomplete' : 'Nothing on record yet'}</div>
          <p className="empty-desc">
            {loadError
              ? 'Some records could not be retrieved. Retry before treating this list as complete.'
              : activeTab === 'drafts'
              ? "You haven't saved any drafts. Drafts are excluded from assigned-professional sharing; administrators may have broader access."
              : activeTab === 'submitted'
              ? "You haven't submitted any narratives yet. You can submit when you feel completely ready."
              : "You haven't documented any narratives yet. There is no rush — take your time."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {shown
            .slice()
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
            .map((s) => <StatementCard key={s.id} statement={s} onContinueDraft={continueDraft} />)}
        </div>
      )}
    </VictimLayout>
  );
}
