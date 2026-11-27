import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Printer,
  Download,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { useCase } from '../context/CaseContext';
import { reportsApi } from '../api/client';
import { Badge } from '../components/common/Badge';
import { EthicalNoticeBanner } from '../components/common/EthicalNoticeBanner';

function formatSafeDate(value) {
  if (!value) return 'Not provided';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Not provided';
  return parsed.toLocaleDateString();
}

export const InvestigationReports = () => {
  const {
    cases,
    currentCase,
    loading: casesLoading,
    error: casesError,
    fetchCases,
  } = useCase();

  const [generatedReports, setGeneratedReports] = useState([]);
  const [reportsStatus, setReportsStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'
  const [reportsError, setReportsError] = useState('');
  const [isWhatIfExpanded, setIsWhatIfExpanded] = useState(true);
  const [selectedWhatIf, setSelectedWhatIf] = useState(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadReports = useCallback(async (caseId) => {
    if (!caseId) {
      setGeneratedReports([]);
      setReportsStatus('ready');
      setReportsError('');
      return;
    }
    setReportsStatus('loading');
    setReportsError('');
    try {
      const { data } = await reportsApi.getByCase(caseId);
      if (!mountedRef.current) return;
      if (!Array.isArray(data)) {
        throw new Error('The archived report response was not in the expected format.');
      }
      setGeneratedReports(data);
      setReportsStatus('ready');
    } catch (err) {
      if (!mountedRef.current) return;
      setGeneratedReports([]);
      setReportsStatus('error');
      setReportsError(
        err.response?.data?.detail || err.message || 'Could not retrieve archived PDF reports for this case.'
      );
    }
  }, []);

  useEffect(() => {
    loadReports(currentCase?.id);
  }, [currentCase?.id, loadReports]);

  // Normalize all report & case collections cleanly so undefined never triggers .map TypeErrors
  const statements = currentCase?.statements || {
    raw: '',
    aiReconstructed: '',
    victimApproved: '',
    victimApprovalMetadata: {
      isApproved: false,
      approvedTimestamp: null,
    },
    versionHistory: [],
    phraseAnalysis: [],
  };

  const timeline = Array.isArray(currentCase?.timeline) ? currentCase.timeline : [];
  const claims = Array.isArray(currentCase?.claims) ? currentCase.claims : [];
  const rootCauses = Array.isArray(currentCase?.rootCauses) ? currentCase.rootCauses : [];

  const rawReport = currentCase?.report || {};
  const derivedClaimLimitations = claims.flatMap((c) =>
    Array.isArray(c.limitations) ? c.limitations : []
  );
  const limitations = Array.isArray(rawReport.limitations)
    ? rawReport.limitations
    : derivedClaimLimitations;
  const signatories = Array.isArray(rawReport.signatories) ? rawReport.signatories : [];
  const counterfactualWhatIfs = Array.isArray(rawReport.counterfactualWhatIfs)
    ? rawReport.counterfactualWhatIfs
    : [];

  const latestArchive = generatedReports[0] || null;
  const reportMeta = {
    reportId: rawReport.reportId || 'Not provided',
    classification: rawReport.classification || currentCase?.clearanceLevel || 'Not provided',
    reportingAuthority:
      rawReport.reportingAuthority || currentCase?.jurisdiction || 'Not provided',
    generatedDate:
      rawReport.generatedDate ||
      rawReport.generatedTimestamp ||
      latestArchive?.created_at ||
      null,
    executiveSummary:
      rawReport.executiveSummary ||
      'No executive summary has been recorded for this case docket yet.',
  };

  const effectiveSelectedWhatIf =
    selectedWhatIf && counterfactualWhatIfs.some((s) => s.id === selectedWhatIf.id)
      ? selectedWhatIf
      : counterfactualWhatIfs[0] || null;

  const handlePrint = () => window.print();

  const handleExportJson = () => {
    const dataStr =
      'data:text/json;charset=utf-8,' +
      encodeURIComponent(JSON.stringify({ case: currentCase, reports: generatedReports }, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `${currentCase.id}-INVESTIGATION-DOSSIER.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  if (casesLoading && cases.length === 0) {
    return (
      <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-3xl p-8 flex items-center gap-3 text-xs text-[#294D6B] shadow-xs">
        <div className="w-4 h-4 border-2 border-[#C5A77B]/30 border-t-[#294D6B] rounded-full animate-spin shrink-0" />
        <span>Loading formal case dossier and report records...</span>
      </div>
    );
  }

  if (casesError && cases.length === 0) {
    return (
      <div role="alert" className="bg-[#FCFBF9] border border-[#E8B4B4] border-l-4 border-l-[#9B2C2C] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-[#9B2C2C] shrink-0 mt-0.5" />
          <div>
            <h1 className="font-serif-clean text-lg font-bold text-[#172D46]">
              Could not load dossier records
            </h1>
            <p className="text-xs text-[#5E7A91] mt-1">{casesError}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchCases}
          className="px-4 py-2 bg-[#172D46] hover:bg-[#294D6B] text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!currentCase?.id) {
    return (
      <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-3xl p-10 text-center space-y-2 shadow-xs">
        <FileText className="w-8 h-8 text-[#8FAFC4] mx-auto" />
        <h1 className="font-serif-clean text-xl font-bold text-[#172D46]">
          No Assigned Case Dockets Available
        </h1>
        <p className="text-xs text-[#5E7A91] max-w-md mx-auto">
          Formal reports are assembled from assigned, patient-authorized case records. Select or receive an assigned case to view its dossier.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 print-hide">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-serif-clean text-2xl font-bold text-[#172D46] tracking-tight">
              Formal Medico-Legal Dossier &amp; Report
            </h1>
            <span className="px-2.5 py-0.5 rounded-full bg-[#FAF6EF] border border-[#C5A77B]/50 text-[#8E6E3C] font-mono text-[10px] font-semibold">
              DOSSIER SUMMARY
            </span>
          </div>
          <p className="text-xs text-[#5E7A91] mt-1">
            Docket Ref: <span className="text-[#294D6B] font-mono font-medium">{reportMeta.reportId}</span> · Generated: {formatSafeDate(reportMeta.generatedDate)}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-1.5 bg-white hover:bg-[#EAF1F7] text-[#294D6B] text-xs font-medium rounded-xl border border-[#D8D2C6] flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#294D6B]" />
            <span>Print / Export PDF</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="px-3.5 py-1.5 bg-white hover:bg-[#EAF1F7] text-[#294D6B] text-xs font-medium rounded-xl border border-[#D8D2C6] flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#294D6B]" />
            <span>Export JSON Dossier</span>
          </button>

        </div>
      </div>

      <div className="print-hide">
        <EthicalNoticeBanner />
      </div>

      {/* Report Archive Retrieval Status */}
      {reportsStatus === 'error' && (
        <div role="alert" className="bg-[#FCFBF9] border border-[#E8B4B4] border-l-4 border-l-[#9B2C2C] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs print-hide">
          <div className="flex items-center gap-2 text-[#9B2C2C]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{reportsError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadReports(currentCase.id)}
            className="px-3 py-1.5 bg-[#172D46] hover:bg-[#294D6B] text-white rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Official Dossier Document Body */}
      <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-3xl p-7 sm:p-12 shadow-sm space-y-8 font-sans print-card relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#C5A77B]/60 to-transparent" />

        {/* Document Header */}
        <div className="border-b border-[#D8D2C6] pb-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="text-[10px] font-mono tracking-widest uppercase text-[#8E6E3C] font-bold mb-1">
                {reportMeta.classification}
              </div>
              <h2 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
                {currentCase.title || 'COMPREHENSIVE INCIDENT DOSSIER'}
              </h2>
              <p className="text-xs text-[#294D6B] mt-1 font-mono font-medium">
                OVERSIGHT UNIT: {reportMeta.reportingAuthority}
              </p>
            </div>

            <div className="sm:text-right font-mono text-xs text-[#5E7A91] space-y-0.5">
              <div>REPORT ID: <span className="text-[#294D6B] font-bold">{reportMeta.reportId}</span></div>
              <div>CASE DOCKET: <span className="text-[#172D46] font-semibold">{currentCase.displayId || currentCase.id}</span></div>
              <div>DATE RECORDED: <span className="text-[#172D46]">{formatSafeDate(reportMeta.generatedDate)}</span></div>
            </div>
          </div>
        </div>

        {/* Section 1: Executive Summary */}
        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2 border-b border-[#D8D2C6]/80 pb-2">
            <span>01. EXECUTIVE SUMMARY &amp; INCIDENT SCOPE</span>
          </h3>
          <p className="text-xs text-[#233B54] leading-relaxed bg-white p-5 rounded-2xl border border-[#D8D2C6] font-reading shadow-xs">
            {reportMeta.executiveSummary}
          </p>
        </section>

        {/* Section 2: Statement Reconstruction & Patient Concurrence */}
        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2 border-b border-[#D8D2C6]/80 pb-2">
            <span>02. PATIENT STATEMENT ANALYSIS &amp; RECONSTRUCTION</span>
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl shadow-xs">
              <span className="text-[10px] font-mono text-[#8E6E3C] uppercase block mb-1 font-semibold">
                Patient Narrative Text
              </span>
              <p className="text-[#5E7A91] leading-relaxed italic font-reading">
                {statements.raw ? `"${statements.raw}"` : 'No patient statement text available for this docket yet.'}
              </p>
            </div>
            <div className="p-4 bg-[#EAF1F7] border border-[#294D6B]/30 rounded-2xl shadow-xs">
              <span className="text-[10px] font-mono text-[#294D6B] uppercase block mb-1 font-semibold">
                AI-Assisted Structured Reconstruction
              </span>
              <p className="text-[#172D46] leading-relaxed font-reading font-medium">
                {statements.aiReconstructed ? `"${statements.aiReconstructed}"` : 'No AI reconstruction has been generated yet.'}
              </p>
            </div>
          </div>
          <div className="p-3.5 bg-[#FAF6EF] border border-[#C5A77B]/50 rounded-2xl text-xs flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2 text-[#8E6E3C] font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#C5A77B]" />
              <span>
                {statements.victimApprovalMetadata?.isApproved
                  ? `Patient approval recorded (${formatSafeDate(statements.victimApprovalMetadata?.approvedTimestamp)})`
                  : 'Patient approval not recorded'}
              </span>
            </div>
            <span className="font-mono text-[10px] text-[#8E6E3C] font-semibold">
              Digital signature: not provided
            </span>
          </div>
        </section>

        {/* Section 3: Case Timeline */}
        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2 border-b border-[#D8D2C6]/80 pb-2">
            <span>03. CASE TIMELINE</span>
          </h3>
          {timeline.length === 0 ? (
            <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91] shadow-xs">
              No timeline events are available for this case.
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#D8D2C6] rounded-2xl bg-white shadow-xs">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F2EB] text-[#5E7A91] font-mono text-[10px] uppercase border-b border-[#D8D2C6]">
                  <tr>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Reported Time</th>
                    <th className="py-2.5 px-3">Event Description</th>
                    <th className="py-2.5 px-3">Time Precision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D8D2C6]/60">
                  {timeline.slice(0, 6).map((ev) => (
                    <tr key={ev.id} className="hover:bg-[#FAF9F5] transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-[#172D46]">{ev.service}</td>
                      <td className="py-2.5 px-3 font-mono text-[#294D6B] font-bold">{ev.time || 'Not provided'}</td>
                      <td className="py-2.5 px-3 text-[#233B54] font-reading">{ev.description || ev.eventTitle}</td>
                      <td className="py-2.5 px-3 font-mono text-[#5E7A91]">{ev.precision || 'Not provided'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Section 4: Claim Verification Results */}
        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2 border-b border-[#D8D2C6]/80 pb-2">
            <span>04. CLAIM CORROBORATION SUMMARY</span>
          </h3>
          {claims.length === 0 ? (
            <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91] shadow-xs">
              No claims are available for this case.
            </div>
          ) : (
            <div className="space-y-2.5">
              {claims.map((claim) => (
                <div key={claim.id} className="p-3.5 bg-white border border-[#D8D2C6] rounded-xl text-xs space-y-1.5 shadow-xs">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-[#294D6B] font-bold">{claim.id} • {claim.category}</span>
                    <Badge variant={claim.status} size="sm">
                      {claim.status}
                    </Badge>
                  </div>
                  <p className="text-[#172D46] font-medium font-reading">"{claim.claimText}"</p>
                  <p className="text-[#5E7A91] text-[11px] leading-relaxed">
                    {claim.explanation || 'No verification assessment is available.'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 5: Hypotheses / Root Cause Findings */}
        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2 border-b border-[#D8D2C6]/80 pb-2">
            <span>05. HYPOTHESIS EVALUATION</span>
          </h3>
          {rootCauses.length === 0 ? (
            <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91] shadow-xs">
              No case hypotheses are available for this dossier.
            </div>
          ) : (
            <div className="space-y-2">
              {rootCauses.map((hypothesis) => (
                <div key={hypothesis.id} className="p-5 bg-[#EAF1F7] border border-[#294D6B]/30 rounded-2xl space-y-2 text-xs shadow-xs">
                  <span className="font-bold text-[#172D46] text-sm">{hypothesis.title}</span>
                  <p className="text-[#233B54] leading-relaxed font-reading mb-0">
                    {hypothesis.hypothesisText || 'No additional hypothesis details are available.'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 6: Counterfactual Analysis */}
        <section className="space-y-3 print-hide">
          <div className="flex items-center justify-between">
            <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#C5A77B]" />
              <span>06. COUNTERFACTUAL SCENARIOS</span>
            </h3>
            <button
              type="button"
              onClick={() => setIsWhatIfExpanded(!isWhatIfExpanded)}
              className="text-xs text-[#294D6B] hover:text-[#172D46] flex items-center gap-1 font-mono transition-colors cursor-pointer"
            >
              <span>{isWhatIfExpanded ? 'Collapse Analysis' : 'Expand Analysis'}</span>
              {isWhatIfExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {isWhatIfExpanded && (
            <div className="p-6 bg-[#FAF9F5] border border-[#C5A77B]/40 rounded-2xl space-y-4 shadow-xs">
              {counterfactualWhatIfs.length === 0 ? (
                <p className="text-xs text-[#5E7A91] leading-relaxed font-reading mb-0">
                  No counterfactual scenario analyses are saved on this dossier.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {counterfactualWhatIfs.map((scenario) => (
                      <button
                        type="button"
                        key={scenario.id}
                        onClick={() => setSelectedWhatIf(scenario)}
                        className={`p-3.5 rounded-xl border text-left transition-all text-xs cursor-pointer ${
                          effectiveSelectedWhatIf?.id === scenario.id
                            ? 'bg-[#294D6B] text-white shadow-xs font-medium border-[#172D46]'
                            : 'bg-white border-[#D8D2C6] text-[#5E7A91] hover:text-[#172D46] hover:border-[#294D6B]'
                        }`}
                      >
                        <span
                          className={`font-mono text-[10px] block font-bold mb-1 ${
                            effectiveSelectedWhatIf?.id === scenario.id ? 'text-[#C5A77B]' : 'text-[#294D6B]'
                          }`}
                        >
                          {scenario.id}
                        </span>
                        <span className="line-clamp-2 leading-tight">{scenario.scenarioTitle}</span>
                      </button>
                    ))}
                  </div>

                  {effectiveSelectedWhatIf && (
                    <div className="p-4 rounded-xl bg-white border border-[#D8D2C6] text-xs space-y-2 shadow-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#172D46]">{effectiveSelectedWhatIf.scenarioTitle}</span>
                        <span className="font-mono text-[10px] px-2.5 py-0.5 rounded-md bg-[#FAF6EF] text-[#8E6E3C] border border-[#C5A77B]/50 font-semibold">
                          Score: not provided
                        </span>
                      </div>
                      <p className="text-[#233B54] leading-relaxed bg-[#F5F2EB]/60 p-3 rounded-xl border border-[#D8D2C6] font-reading">
                        {effectiveSelectedWhatIf.impactAnalysis}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>

        {/* Section 7: Evidentiary Limitations */}
        <section className="space-y-3">
          <h3 className="font-serif-clean text-sm font-bold tracking-wider uppercase text-[#172D46] flex items-center gap-2 border-b border-[#D8D2C6]/80 pb-2">
            <span>07. EVIDENTIARY LIMITATIONS &amp; SAFEGUARDS</span>
          </h3>
          {limitations.length === 0 ? (
            <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91] shadow-xs">
              No specific evidentiary limitations were recorded across current claim verifications.
            </div>
          ) : (
            <ul className="space-y-2 text-xs text-[#233B54] bg-white p-5 rounded-2xl border border-[#D8D2C6] font-reading shadow-xs">
              {limitations.map((limit, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="text-[#8E6E3C] font-mono font-bold">[{i + 1}]</span>
                  <span className="leading-relaxed">{limit}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Archived Generated Reports / Signatories */}
        <div className="pt-6 border-t border-[#D8D2C6] space-y-6">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#5E7A91] mb-3 font-semibold">
              EXPORTED REPORT ARCHIVES ({generatedReports.length})
            </div>
            {reportsStatus === 'loading' ? (
              <div className="text-xs text-[#5E7A91]">Checking exported PDF archives...</div>
            ) : reportsStatus === 'error' ? (
              <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#9B2C2C]">
                Archived report records are unavailable.
              </div>
            ) : generatedReports.length === 0 ? (
              <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
                No exported PDF report files on archive for this case yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {generatedReports.map((rep) => (
                  <div key={rep.id} className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs flex items-center justify-between gap-3 shadow-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#172D46] truncate">{rep.title}</div>
                      <div className="font-mono text-[10px] text-[#5E7A91] mt-0.5">
                        {rep.report_type} · {formatSafeDate(rep.created_at)}
                      </div>
                    </div>
                    <a
                      href={reportsApi.downloadUrl(rep.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-[#EAF1F7] text-[#294D6B] font-semibold text-[11px] hover:bg-[#294D6B] hover:text-white transition-colors shrink-0"
                    >
                      Download PDF
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#5E7A91] mb-3 font-semibold">
              ATTENDING SIGNATORIES
            </div>
            {signatories.length === 0 ? (
              <div className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs text-[#5E7A91]">
                No formal attestation signatures recorded on this view yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {signatories.map((sig, i) => (
                  <div key={i} className="p-4 bg-white border border-[#D8D2C6] rounded-2xl text-xs space-y-1 shadow-xs">
                    <div className="font-bold text-[#172D46]">{sig.name}</div>
                    <div className="text-[#5E7A91]">{sig.title} ({sig.badge})</div>
                    <div className="font-mono text-[10px] text-[#294D6B] font-medium">Signed: {sig.signedDate}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
