import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, FileText, Printer, RefreshCw } from 'lucide-react';
import { useCase } from '../context/CaseContext';
import { reportsApi } from '../api/client';
import { EthicalNoticeBanner } from '../components/common/EthicalNoticeBanner';
import { CaseDataNotice } from '../components/common/CaseDataNotice';

function formatDate(value, options = { dateStyle: 'medium' }) {
  if (!value) return 'Not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not provided' : date.toLocaleString(undefined, options);
}

function comparisonLabel(status) {
  return ({
    SUPPORTED: 'No discrepancy recorded',
    CONTRADICTED: 'Record details differ',
    'PARTIALLY SUPPORTED': 'Partial record match',
    UNVERIFIED: 'Not yet compared',
    NOT_EVALUATED: 'Not evaluated',
  })[status] || 'Status not provided';
}

export const InvestigationReports = () => {
  const {
    cases,
    currentCase,
    loading: casesLoading,
    error: casesError,
    fetchCases,
  } = useCase();
  const [archive, setArchive] = useState({ caseId: null, reports: [] });
  const archivedReports = archive.caseId === currentCase?.id ? archive.reports : [];
  const [download, setDownload] = useState({ id: null, error: '' });
  const [reportsStatus, setReportsStatus] = useState('idle');
  const [reportsError, setReportsError] = useState('');
  const mountedRef = useRef(true);
  const requestRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadReports = useCallback(async (caseId) => {
    const request = ++requestRef.current;
    if (!caseId) {
      setArchive({ caseId: null, reports: [] });
      setReportsStatus('ready');
      setReportsError('');
      return;
    }

    setArchive({ caseId, reports: [] });
    setReportsStatus('loading');
    setReportsError('');
    try {
      const { data } = await reportsApi.getByCase(caseId);
      if (!Array.isArray(data)) {
        throw new Error('The archived report response was not in the expected format.');
      }
      if (!mountedRef.current || request !== requestRef.current) return;
      setArchive({ caseId, reports: data });
      setReportsStatus('ready');
    } catch (error) {
      if (!mountedRef.current || request !== requestRef.current) return;
      setArchive({ caseId, reports: [] });
      if (error.response?.status === 403) {
        setReportsStatus('restricted');
        return;
      }
      setReportsStatus('error');
      setReportsError(error.response?.data?.detail || error.message || 'Could not load archived patient history reports.');
    }
  }, []);

  useEffect(() => {
    loadReports(currentCase?.id);
  }, [currentCase?.id, loadReports]);

  const statements = currentCase?.statements || {};
  const timeline = Array.isArray(currentCase?.timeline) ? currentCase.timeline : [];
  const informationItems = Array.isArray(currentCase?.claims) ? currentCase.claims : [];
  const documents = Array.isArray(currentCase?.evidence) ? currentCase.evidence : [];
  const latestArchive = archivedReports[0] || null;

  const handleDownload = async (reportId) => {
    setDownload({ id: reportId, error: '' });
    try {
      const { data } = await reportsApi.download(reportId);
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `patient-history-report-${reportId}.pdf`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownload({ id: null, error: '' });
    } catch {
      setDownload({ id: null, error: 'Could not download the report. Check access and try again.' });
    }
  };

  const handleExportJson = () => {
    const data = {
      patientHistory: currentCase,
      archivedReports,
    };
    const file = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${currentCase.displayId || currentCase.id}-patient-history.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  if (casesLoading && cases.length === 0) {
    return (
      <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-3xl p-8 flex items-center gap-3 text-xs text-[#294D6B] shadow-xs">
        <div className="w-4 h-4 border-2 border-[#C5A77B]/30 border-t-[#294D6B] rounded-full animate-spin shrink-0" />
        <span>Loading patient history records…</span>
      </div>
    );
  }

  if (casesError && cases.length === 0) {
    return (
      <div role="alert" className="bg-[#FCFBF9] border border-[#E8B4B4] border-l-4 border-l-[#9B2C2C] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-[#9B2C2C] shrink-0 mt-0.5" />
          <div>
            <h1 className="font-serif-clean text-lg font-bold text-[#172D46]">Could not load patient records</h1>
            <p className="text-xs text-[#5E7A91] mt-1">{casesError}</p>
          </div>
        </div>
        <button type="button" onClick={fetchCases} className="px-4 py-2 bg-[#172D46] hover:bg-[#294D6B] text-white text-xs font-semibold rounded-xl flex items-center gap-1.5">
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      </div>
    );
  }

  if (!currentCase?.id) {
    return (
      <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-3xl p-10 text-center space-y-2 shadow-xs">
        <FileText className="w-8 h-8 text-[#8FAFC4] mx-auto" />
        <h1 className="font-serif-clean text-xl font-bold text-[#172D46]">No Patient History Selected</h1>
        <p className="text-xs text-[#5E7A91] max-w-md mx-auto">
          Select an accessible patient record to view its narrative, timeline, and supporting documents.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 print-hide">
        <div>
          <h1 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
            Patient History Reports
          </h1>
          <p className="text-xs text-[#5E7A91] mt-1">
            Patient history: <span className="text-[#294D6B] font-mono font-medium">{currentCase.displayId || currentCase.id}</span>
            {' '}· Report archive date: {formatDate(latestArchive?.created_at, { dateStyle: 'medium' })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-1.5 bg-white hover:bg-[#EAF1F7] text-[#294D6B] text-xs font-medium rounded-xl border border-[#D8D2C6] flex items-center gap-1.5 transition-colors shadow-xs"
          >
            <Printer className="w-4 h-4" />
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="px-3.5 py-1.5 bg-white hover:bg-[#EAF1F7] text-[#294D6B] text-xs font-medium rounded-xl border border-[#D8D2C6] flex items-center gap-1.5 transition-colors shadow-xs"
          >
            <Download className="w-4 h-4" />
            Export JSON
          </button>
        </div>
      </header>

      <div className="print-hide">
        <EthicalNoticeBanner clinical />
      </div>
      <div className="print-hide">
        <CaseDataNotice
          dataErrors={currentCase.dataErrors}
          sources={['statements', 'reconstructions', 'timeline', 'claims', 'verifications', 'evidence']}
        />
      </div>

      {reportsStatus === 'error' && (
        <div role="alert" className="bg-[#FCFBF9] border border-[#E8B4B4] border-l-4 border-l-[#9B2C2C] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs print-hide">
          <div className="flex items-center gap-2 text-[#9B2C2C]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{reportsError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadReports(currentCase.id)}
            className="px-3 py-1.5 bg-[#172D46] hover:bg-[#294D6B] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      <article className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-3xl p-5 sm:p-8 lg:p-10 shadow-sm space-y-8 print-card">
        <header className="border-b border-[#D8D2C6] pb-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <p className="text-[10px] font-mono tracking-widest uppercase text-[#8E6E3C] font-bold mb-1">Patient history report</p>
            <h2 className="font-serif-clean text-2xl font-bold text-[#172D46]">{currentCase.title || 'Patient History'}</h2>
            <p className="text-xs text-[#5E7A91] mt-1">Patient reference: {currentCase.victimId || 'Not provided'}</p>
          </div>
          <div className="sm:text-right font-mono text-xs text-[#5E7A91] space-y-0.5">
            <div>RECORD: <span className="text-[#294D6B] font-bold">{currentCase.displayId || currentCase.id}</span></div>
            <div>SUBMITTED: <span className="text-[#172D46]">{formatDate(statements.rawCreatedAt, { dateStyle: 'medium' })}</span></div>
          </div>
        </header>

        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] border-b border-[#D8D2C6]/80 pb-2">
            Patient-Reported Narrative and AI-Assisted Draft
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl">
              <span className="text-[10px] font-mono text-[#8E6E3C] uppercase block mb-1 font-semibold">Original patient-reported information</span>
              <p className="text-[#5E7A91] leading-relaxed font-reading">
                {statements.raw ? `“${statements.raw}”` : 'No original narrative was returned.'}
              </p>
            </div>
            <div className="p-4 bg-[#EAF1F7] border border-[#294D6B]/30 rounded-2xl">
              <span className="text-[10px] font-mono text-[#294D6B] uppercase block mb-1 font-semibold">AI-assisted reconstruction</span>
              <p className="text-[#172D46] leading-relaxed font-reading font-medium">
                {statements.aiReconstructed ? `“${statements.aiReconstructed}”` : 'No AI-assisted reconstruction was returned.'}
              </p>
              <p className="text-[10px] text-[#5E7A91] mt-2">
                Source: {statements.aiSource === 'live' ? 'Live provider' : statements.aiSource === 'demo' ? 'Synthetic demo' : 'Not provided'}
              </p>
            </div>
          </div>
          <div className="p-3.5 bg-[#FAF6EF] border border-[#C5A77B]/50 rounded-2xl text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#8E6E3C] font-medium">
              {statements.victimApprovalMetadata?.isApproved
                ? `Patient approval recorded (${formatDate(statements.victimApprovalMetadata.approvedTimestamp)})`
                : 'Patient approval not recorded'}
            </span>
            <span className="text-[11px] text-[#5B4727]">Patient approval is not clinical verification.</span>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] border-b border-[#D8D2C6]/80 pb-2">
            Patient History Timeline
          </h3>
          {timeline.length === 0 ? (
            <p className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
              No timeline events were returned for this patient history.
            </p>
          ) : (
            <div className="overflow-x-auto border border-[#D8D2C6] rounded-2xl bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F2EB] text-[#5E7A91] font-mono text-[10px] uppercase border-b border-[#D8D2C6]">
                  <tr>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Reported time</th>
                    <th className="py-2.5 px-3">Event description</th>
                    <th className="py-2.5 px-3">Time detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D8D2C6]/60">
                  {timeline.slice(0, 10).map((event) => (
                    <tr key={event.id} className="hover:bg-[#FAF9F5]">
                      <td className="py-2.5 px-3 font-semibold text-[#172D46]">{event.service || 'Not provided'}</td>
                      <td className="py-2.5 px-3 font-mono text-[#294D6B]">{event.time || 'Not provided'}</td>
                      <td className="py-2.5 px-3 text-[#233B54] font-reading">{event.description || event.eventTitle || 'Not provided'}</td>
                      <td className="py-2.5 px-3 font-mono text-[#5E7A91]">{event.precision || 'Not provided'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] border-b border-[#D8D2C6]/80 pb-2">
            Information Consistency and Clarification
          </h3>
          {informationItems.length === 0 ? (
            <p className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
              No information comparison items were returned.
            </p>
          ) : (
            <div className="space-y-2.5">
              {informationItems.map((item) => (
                <div key={item.id} className="p-3.5 bg-white border border-[#D8D2C6] rounded-xl text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-[#294D6B] font-bold">{item.id} · {item.category || 'Information item'}</span>
                    <span className="text-[10px] text-[#5E7A91]">{comparisonLabel(item.status)}</span>
                  </div>
                  <p className="text-[#172D46] font-medium font-reading">“{item.claimText || 'Not provided'}”</p>
                  {item.explanation && <p className="text-[#5E7A91] text-[11px] leading-relaxed">{item.explanation}</p>}
                  {item.missingInformation && (
                    <p className="text-[#8E6E3C] text-[11px] leading-relaxed">
                      Clarification details: {item.missingInformation}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] border-b border-[#D8D2C6]/80 pb-2">
            Supporting Documents
          </h3>
          {documents.length === 0 ? (
            <p className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
              No supporting documents were returned for this patient history.
            </p>
          ) : (
            <ul className="divide-y divide-[#E8E4DC] bg-white border border-[#D8D2C6] rounded-2xl px-4">
              {documents.map((document) => (
                <li key={document.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs">
                  <span className="font-semibold text-[#172D46]">{document.title || document.id}</span>
                  <span className="text-[#5E7A91]">{document.fileType} · {document.source}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pt-5 border-t border-[#D8D2C6]">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#5E7A91] mb-3 font-semibold">
            Archived Patient History Reports ({archivedReports.length})
          </div>
          {download.error && <p role="alert" className="text-xs text-red-800">{download.error}</p>}
          {reportsStatus === 'loading' ? (
            <p className="text-xs text-[#5E7A91]">Loading archived report records…</p>
          ) : reportsStatus === 'error' ? (
            <p className="text-xs text-[#9B2C2C]">Archived report records are unavailable.</p>
          ) : reportsStatus === 'restricted' ? (
            <p className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
              Archived reports are private to the patient who owns this health history.
            </p>
          ) : archivedReports.length === 0 ? (
            <p className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
              No archived reports were returned for this patient history.
            </p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {archivedReports.map((report) => (
                <li key={report.id} className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-semibold text-[#172D46] truncate">{report.title || 'Archived report'}</span>
                    <span className="block font-mono text-[10px] text-[#5E7A91] mt-0.5">
                      {report.report_type || 'Type not provided'} · {formatDate(report.created_at)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDownload(report.id)}
                    disabled={download.id !== null}
                    className="px-3 py-1.5 rounded-lg bg-[#EAF1F7] text-[#294D6B] font-semibold text-[11px] hover:bg-[#294D6B] hover:text-white transition-colors shrink-0"
                  >
                    {download.id === report.id ? 'Downloading…' : 'Download'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </article>
    </div>
  );
};
