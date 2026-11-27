import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, FileText, RefreshCw, Search, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCase } from '../context/CaseContext';
import { casesApi, statementsApi } from '../api/client';

function consentFor(caseItem) {
  if (
    caseItem.patientConsentGranted === null ||
    caseItem.patientConsentGranted === undefined ||
    caseItem.patientConsentRevoked === null ||
    caseItem.patientConsentRevoked === undefined ||
    !caseItem.patientConsentScope
  ) {
    return { label: 'Not provided', active: false, scope: '' };
  }
  if (caseItem.patientConsentRevoked || !caseItem.patientConsentGranted || caseItem.patientConsentScope === 'none') {
    return { label: 'Inactive', active: false, scope: '' };
  }
  if (caseItem.patientConsentExpiresAt) {
    const expiresAt = new Date(caseItem.patientConsentExpiresAt).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      return { label: 'Expired', active: false, scope: '' };
    }
  }
  if (caseItem.patientConsentScope !== 'approved_only') {
    return { label: 'Unavailable', active: false, scope: '' };
  }
  return { label: 'Active', active: true, scope: 'Approved narratives only' };
}

function formatDate(value) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not provided' : date.toLocaleDateString();
}

function getNarrativeStatus(record) {
  if (record?.statementsError) return 'Unavailable';
  if (!record?.latestStatement) return 'No submitted narrative';
  const status = record.latestStatement.status;
  if (status === 'approved') return 'Patient-approved';
  if (status === 'submitted' || status === 'review' || status === 'under_review') return 'Awaiting review';
  return status ? status.replaceAll('_', ' ') : 'Not provided';
}

function errorText(result) {
  return result.reason?.response?.data?.detail || result.reason?.message || 'Request failed.';
}

export const CaseManagement = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser } = useAuth();
  const {
    cases,
    currentCase,
    selectCase,
    loading: casesLoading,
    error: casesError,
    fetchCases,
  } = useCase();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [records, setRecords] = useState({});
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsError, setRecordsError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const prefix = location.pathname.startsWith('/professional') ? '/professional' : '/authority';

  useEffect(() => {
    let active = true;
    if (cases.length === 0) {
      setRecords({});
      setRecordsError('');
      setRecordsLoading(false);
      return () => {
        active = false;
      };
    }

    setRecordsLoading(true);
    setRecordsError('');
    Promise.all(cases.map(async (caseItem) => {
      const consent = consentFor(caseItem);
      if (!consent.active && currentUser?.role !== 'admin') {
        return { id: caseItem.id, blocked: true };
      }

      const [detailResult, statementsResult] = await Promise.allSettled([
        casesApi.get(caseItem.id),
        statementsApi.getByCase(caseItem.id),
      ]);
      const statements = statementsResult.status === 'fulfilled' && Array.isArray(statementsResult.value.data)
        ? statementsResult.value.data.filter((statement) => !statement.is_draft && statement.status !== 'draft')
        : [];
      const statementsError = statementsResult.status === 'rejected'
        ? errorText(statementsResult)
        : statementsResult.status === 'fulfilled' && !Array.isArray(statementsResult.value.data)
        ? 'Narrative records were not returned in the expected format.'
        : '';
      const latestStatement = statements
        .slice()
        .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0] || null;

      return {
        id: caseItem.id,
        evidenceCount: detailResult.status === 'fulfilled'
          ? detailResult.value.data?.evidence_count ?? null
          : null,
        detailError: detailResult.status === 'rejected' ? errorText(detailResult) : '',
        latestStatement,
        statementsError,
      };
    }))
      .then((recordResults) => {
        if (!active) return;
        const recordMap = Object.fromEntries(recordResults.map((record) => [record.id, record]));
        setRecords(recordMap);
        const unavailable = recordResults.filter((record) => record.detailError || record.statementsError).length;
        setRecordsError(unavailable ? `Some patient record details could not be loaded (${unavailable} of ${recordResults.length}).` : '');
      })
      .finally(() => {
        if (active) setRecordsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cases, currentUser?.role, reloadKey]);

  const filteredCases = cases.filter((caseItem) => {
    const patientRef = caseItem.victim?.username || caseItem.victimId || '';
    const query = searchTerm.toLowerCase();
    const matchesSearch = [
      caseItem.displayId,
      caseItem.id,
      caseItem.title,
      patientRef,
    ].some((value) => String(value || '').toLowerCase().includes(query));
    const matchesStatus = statusFilter === 'ALL' || caseItem.rawStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const openRecord = (caseId) => {
    selectCase(caseId);
    navigate(`${prefix}/statement-review`);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
        <div>
          <h1 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
            Patient Records
          </h1>
          <p className="text-xs text-[#5E7A91] mt-1">
            Review consent-scoped patient histories, narrative status, and available supporting documents.
          </p>
        </div>
        <span className="inline-flex items-center gap-2 text-xs text-[#294D6B] bg-white/90 border border-[#D8D2C6] rounded-xl px-3 py-2">
          <Users className="w-4 h-4" />
          {cases.length} accessible {cases.length === 1 ? 'record' : 'records'}
        </span>
      </header>

      {(casesError || recordsError) && (
        <div role="alert" className="notice notice-rose flex flex-wrap items-center justify-between gap-3">
          <span>
            {casesError ? `Patient records could not be loaded: ${casesError}` : recordsError}
          </span>
          <button
            type="button"
            onClick={() => {
              if (casesError) fetchCases();
              setReloadKey((value) => value + 1);
            }}
            className="inline-flex items-center gap-1.5 font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      <section className="bg-white/90 backdrop-blur-md border border-[#D8D2C6] rounded-2xl p-4 sm:p-5 shadow-[0_4px_20px_rgba(23,45,70,0.05)]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="relative">
            <span className="sr-only">Search patient records</span>
            <Search className="w-4 h-4 text-[#8FAFC4] absolute left-3 top-2.5" aria-hidden="true" />
            <input
              type="search"
              placeholder="Search by patient reference, record ID, or title"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              className="w-full bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl pl-9 pr-3 py-2 text-xs text-[#172D46] placeholder-[#8FAFC4] focus:outline-hidden focus:border-[#294D6B] focus:ring-1 focus:ring-[#294D6B]/30 transition-all"
            />
          </label>
          <label>
            <span className="sr-only">Filter patient records by status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl px-3 py-2 text-xs text-[#172D46] focus:outline-hidden focus:border-[#294D6B] focus:ring-1 focus:ring-[#294D6B]/30 transition-all"
            >
              <option value="ALL">All record statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="review">Under review</option>
              <option value="closed">Closed</option>
            </select>
          </label>
        </div>
        <div className="mt-3 pt-3 border-t border-[#E8E4DC] text-[11px] text-[#5E7A91] font-mono">
          Showing {filteredCases.length} of {cases.length} accessible records
        </div>
      </section>

      {casesLoading && cases.length === 0 ? (
        <div className="p-10 text-center text-xs text-[#5E7A91]">Loading patient records…</div>
      ) : filteredCases.length === 0 ? (
        <div className="bg-white/90 border border-[#D8D2C6] rounded-2xl p-10 text-center shadow-[0_4px_20px_rgba(23,45,70,0.05)]">
          <FileText className="w-8 h-8 text-[#8FAFC4] mx-auto mb-2" />
          <h2 className="font-serif-clean text-base font-bold text-[#172D46]">
            {cases.length === 0 ? 'No accessible patient records' : 'No records match this search'}
          </h2>
          <p className="text-xs text-[#5E7A91] mt-1">
            {cases.length === 0
              ? 'Records appear here when they are assigned and available under the current access permissions.'
              : 'Try a different patient reference, record ID, title, or status filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredCases.map((caseItem) => {
            const record = records[caseItem.id];
            const consent = consentFor(caseItem);
            const canOpen = consent.active || currentUser?.role === 'admin';
            const patientRef = caseItem.victim?.username || caseItem.victimId || 'Not provided';
            const latestStatement = record?.latestStatement;
            const narrativeStatus = recordsLoading && !record ? 'Loading' : getNarrativeStatus(record);

            return (
              <article
                key={caseItem.id}
                className={`bg-[#FCFBF9] border rounded-2xl p-5 sm:p-6 shadow-[0_4px_20px_rgba(23,45,70,0.05)] flex flex-col gap-4 ${
                  caseItem.id === currentCase.id ? 'border-[#294D6B] ring-1 ring-[#294D6B]/20' : 'border-[#D8D2C6]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-[#294D6B]">{caseItem.displayId || caseItem.id}</p>
                    <h2 className="font-serif-clean text-base font-bold text-[#172D46] mt-1 break-words">
                      {caseItem.title || 'Patient history'}
                    </h2>
                    <p className="text-xs text-[#5E7A91] mt-1">Patient reference: {patientRef}</p>
                  </div>
                  {caseItem.id === currentCase.id && (
                    <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg bg-[#EAF1F7] text-[#294D6B] border border-[#8FAFC4]/60 self-start">
                      ACTIVE RECORD
                    </span>
                  )}
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 border-t border-[#E8E4DC] pt-4 text-xs">
                  <div>
                    <dt className="text-[10px] text-[#5E7A91] uppercase font-mono">Latest submission</dt>
                    <dd className="text-[#172D46] font-medium mt-1">
                      {record?.statementsError
                        ? 'Unavailable'
                        : latestStatement
                        ? formatDate(latestStatement.created_at)
                        : recordsLoading
                        ? 'Loading'
                        : 'No submitted narrative'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-[#5E7A91] uppercase font-mono">Narrative review status</dt>
                    <dd className="text-[#172D46] font-medium mt-1">{narrativeStatus}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-[#5E7A91] uppercase font-mono">Patient consent</dt>
                    <dd className="text-[#172D46] font-medium mt-1">
                      {consent.label}{consent.scope ? ` · ${consent.scope}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-[#5E7A91] uppercase font-mono">Supporting documents</dt>
                    <dd className="text-[#172D46] font-medium mt-1">
                      {record?.detailError
                        ? 'Unavailable'
                        : Number.isFinite(record?.evidenceCount)
                        ? record.evidenceCount
                        : recordsLoading
                        ? 'Loading'
                        : 'Not provided'}
                    </dd>
                  </div>
                </dl>

                {(record?.detailError || record?.statementsError) && (
                  <p className="text-[11px] text-[#9B2C2C] flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    {record.detailError || record.statementsError}
                  </p>
                )}

                <div className="mt-auto pt-3 border-t border-[#E8E4DC] flex justify-end">
                  <button
                    type="button"
                    onClick={() => openRecord(caseItem.id)}
                    disabled={!canOpen}
                    className="px-4 py-2 bg-[#294D6B] hover:bg-[#172D46] disabled:opacity-50 disabled:cursor-not-allowed text-[#E8E4DC] rounded-xl text-xs font-semibold transition-colors"
                    title={!canOpen ? 'This record is not available under its current consent settings.' : undefined}
                  >
                    Open Patient Record
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
