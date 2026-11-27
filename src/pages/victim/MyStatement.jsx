import { useState, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import VictimLayout from '../../components/victim/VictimLayout';
import { useToast } from '../../components/victim/Toast';
import { casesApi, statementsApi, reconstructionApi } from '../../api/client';
import Spinner from '../../components/victim/Spinner';
import VoiceStatementRecorder from '../../components/victim/VoiceStatementRecorder';
import GuidedHistoryIntake from '../../components/victim/GuidedHistoryIntake';
import { 
  Save, 
  Send, 
  Sparkles, 
  CheckCircle2, 
  XCircle, 
  RotateCcw, 
  Plus, 
  AlertCircle,
  Keyboard,
  Mic
} from 'lucide-react';

const CASE_DESCRIPTION = 'Patient-created health history record';

function getConsentState(caseItem) {
  if (
    !caseItem ||
    typeof caseItem.patient_consent_granted !== 'boolean' ||
    typeof caseItem.patient_consent_revoked !== 'boolean' ||
    typeof caseItem.patient_consent_scope !== 'string'
  ) {
    return 'unavailable';
  }
  if (
    !caseItem.patient_consent_granted ||
    caseItem.patient_consent_revoked ||
    caseItem.patient_consent_scope === 'none'
  ) {
    return 'private';
  }
  if (caseItem.patient_consent_expires_at) {
    const expiresAt = new Date(caseItem.patient_consent_expires_at).getTime();
    if (!Number.isFinite(expiresAt)) return 'unavailable';
    if (expiresAt <= Date.now()) return 'expired';
  }
  return 'active';
}

export default function MyStatement() {
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const basePrefix = location.pathname.startsWith('/patient') ? '/patient' : '/victim';

  const [inputMode, setInputMode] = useState('type'); // 'type' | 'voice'
  const [voiceDirty, setVoiceDirty] = useState(false);
  const [cases, setCases] = useState([]);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [draftLoadError, setDraftLoadError] = useState('');
  const [text, setText] = useState('');
  const [loadingCases, setLoadingCases] = useState(true);
  const [casesError, setCasesError] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(null);
  const [reconstruction, setReconstruction] = useState(null);
  const [rerunning, setRerunning] = useState(false);
  const [approving, setApproving] = useState(false);
  const [correctionText, setCorrectionText] = useState('');
  const [creatingCase, setCreatingCase] = useState(false);
  const [guidedSession, setGuidedSession] = useState(0);
  const [appendedGuidedDetails, setAppendedGuidedDetails] = useState('');

  const selectedCase = cases.find((caseItem) => String(caseItem.id) === String(selectedCaseId));
  const selectedConsentState = getConsentState(selectedCase);
  const allSubmittedConsentActive =
    selectedConsentState === 'active' && selectedCase?.patient_consent_scope === 'all_submitted';

  const handleVoiceDirtyChange = useCallback((isDirty) => {
    setVoiceDirty(isDirty);
  }, []);

  const loadCases = useCallback(async () => {
    setLoadingCases(true);
    setCasesError('');
    try {
      const { data } = await casesApi.list();
      if (!Array.isArray(data)) {
        throw new Error('The case list response was not in the expected format.');
      }
      setCases(data);
    } catch (err) {
      setCasesError(err.response?.data?.detail || err.message || 'Could not load your case records.');
    } finally {
      setLoadingCases(false);
    }
  }, []);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  const requestedDraftId = location.state?.draftId;
  useEffect(() => {
    if (!requestedDraftId) return undefined;
    let active = true;
    setLoadingDraft(true);
    setDraftLoadError('');

    statementsApi
      .getOne(requestedDraftId)
      .then(({ data }) => {
        if (!active) return;
        if (!data?.id || !data.is_draft) {
          throw new Error('This record is no longer an available private draft.');
        }
        setText(data.original_text || '');
        setAppendedGuidedDetails('');
        setSelectedCaseId(String(data.case_id));
        setActiveDraftId(data.id);
      })
      .catch((error) => {
        if (active) {
          setDraftLoadError(error.response?.data?.detail || error.message || 'Could not load this private draft.');
        }
      })
      .finally(() => {
        if (active) {
          setLoadingDraft(false);
          navigate(location.pathname, { replace: true, state: null });
        }
      });

    return () => {
      active = false;
    };
  }, [location.pathname, navigate, requestedDraftId]);

  async function ensureCase() {
    if (selectedCaseId) return parseInt(selectedCaseId, 10);
    if (casesError) {
      throw new Error('Your case records could not be loaded. Retry before saving or submitting.');
    }
    setCreatingCase(true);
    try {
      const { data } = await casesApi.create({
        title: `My Health History — ${new Date().toLocaleDateString()}`,
        description: CASE_DESCRIPTION,
        patient_consent_granted: false,
        patient_consent_revoked: false,
        patient_consent_scope: 'approved_only',
      });
      if (!data?.id) throw new Error('The server did not confirm creation of a health history record.');
      setCases((prev) => [...prev, data]);
      setSelectedCaseId(String(data.id));
      return data.id;
    } finally {
      setCreatingCase(false);
    }
  }

  const handleSaveDraft = async (overrideText) => {
    const content = (typeof overrideText === 'string' ? overrideText : text).trim();
    if (!content) { toast('Please write something first.', 'info'); return false; }
    setSavingDraft(true);
    try {
      const caseId = await ensureCase();
      const { data } = activeDraftId
        ? await statementsApi.update(activeDraftId, { original_text: content, is_draft: true })
        : await statementsApi.submit({ case_id: caseId, original_text: content, is_draft: true });
      if (!data?.id || !data.is_draft) {
        throw new Error('The server did not confirm that this narrative was saved as a private draft.');
      }
      setActiveDraftId(data.id);
      toast('Draft saved. It is excluded from assigned-professional sharing; administrators may have broader system access.', 'success');
      return true;
    } catch (err) {
      toast(err.response?.data?.detail || err.message || 'Could not save draft.', 'error');
      return false;
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (overrideText) => {
    const content = (typeof overrideText === 'string' ? overrideText : text).trim();
    if (!content) { toast('Please write something first.', 'info'); return false; }
    if (allSubmittedConsentActive) {
      toast(
        'This record currently allows sharing of all submitted narratives. Revoke that consent or change its scope before submitting if you want to review this narrative before sharing.',
        'error',
      );
      return false;
    }
    if (selectedCase && selectedConsentState === 'unavailable') {
      toast('Sharing status is unavailable. Reload your records before submitting.', 'error');
      return false;
    }
    setSubmitting(true);
    try {
      const caseId = await ensureCase();
      const { data } = activeDraftId
        ? await statementsApi.update(activeDraftId, { original_text: content, is_draft: false })
        : await statementsApi.submit({ case_id: caseId, original_text: content, is_draft: false });
      if (!data?.id || data.is_draft) {
        throw new Error('The server did not confirm submission of this narrative.');
      }
      setSubmitted(data);
      setActiveDraftId(null);
      toast('The server confirmed your narrative submission.', 'success');
      return true;
    } catch (err) {
      toast(err.response?.data?.detail || err.message || 'Submission failed.', 'error');
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReconstruction = async () => {
    if (!submitted) return;
    setRerunning(true);
    try {
      const { data } = await reconstructionApi.submit(submitted.id);
      setReconstruction(data);
      toast('AI reconstruction generated. Please review it below.', 'info');
    } catch (err) {
      toast(err.response?.data?.detail || 'Reconstruction failed.', 'error');
    } finally {
      setRerunning(false);
    }
  };

  const handleApprove = async (isApproved) => {
    if (!reconstruction) return;
    setApproving(true);
    try {
      const { data } = await reconstructionApi.approve(reconstruction.id, {
        is_approved: isApproved,
        feedback: isApproved ? 'Approved by victim.' : 'Rejected by victim.',
      });
      setReconstruction(data);
      toast(
        isApproved
          ? 'Reconstruction approved. Thank you for reviewing.'
          : 'Reconstruction rejected. Your original statement remains unchanged.',
        'success',
      );
    } catch (err) {
      toast(err.response?.data?.detail || 'Could not record approval.', 'error');
    } finally {
      setApproving(false);
    }
  };

  const handleRequestCorrection = async () => {
    if (!reconstruction || !correctionText.trim()) { toast('Please describe the correction needed.', 'info'); return; }
    setRerunning(true);
    try {
      const { data } = await reconstructionApi.correct(reconstruction.id, correctionText.trim());
      setReconstruction(data);
      setCorrectionText('');
      toast('A revised reconstruction has been generated. Please review it above.', 'info');
    } catch (err) {
      toast(err.response?.data?.detail || 'Correction request failed.', 'error');
    } finally {
      setRerunning(false);
    }
  };

  const handleNewStatement = () => {
    setText('');
    setActiveDraftId(null);
    setSubmitted(null);
    setReconstruction(null);
    setCorrectionText('');
    setGuidedSession((current) => current + 1);
    setAppendedGuidedDetails('');
  };

  const handleAddGuidedDetails = (details) => {
    setText((current) => {
      const sectionStart = '\n\nAdditional details from optional prompts (patient-reported):\n';
      const previousSection = appendedGuidedDetails
        ? `${sectionStart}${appendedGuidedDetails}`
        : '';
      const base = previousSection && current.includes(previousSection)
        ? current.replace(previousSection, '').trimEnd()
        : current.trimEnd();
      return `${base}${sectionStart}${details}`;
    });
    setAppendedGuidedDetails(details);
    toast('Added to your narrative text. Review it before saving or submitting.', 'info');
  };

  return (
    <VictimLayout>
      {/* Header */}
      <div className="page-header">
        <h1 className="page-header-title">My Health Narrative</h1>
        <p className="page-header-subtitle">
          Share what matters to you in your own words — health concerns, symptoms, care, or personal experiences.
          Incomplete memories, approximate times, and partial thoughts are all respected. Save a private draft anytime, and return whenever you feel comfortable.
        </p>
      </div>

      {casesError && (
        <div role="alert" className="notice notice-rose mb-6 flex flex-wrap items-center justify-between gap-3">
          <span>{casesError}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadCases}>
            Retry loading records
          </button>
        </div>
      )}

      {draftLoadError && (
        <div role="alert" className="notice notice-rose mb-6 flex flex-wrap items-center justify-between gap-3">
          <span>{draftLoadError}</span>
          <Link to={`${basePrefix}/submissions`} className="btn btn-ghost btn-sm">
            Return to My Submissions
          </Link>
        </div>
      )}

      {/* Writing Area */}
      {!submitted && (
        <div className="card card-glow-rose mb-6">
          <div className="notice notice-muted mb-5">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" />
              <div>
                <strong className="text-[#172D46] font-semibold">Your narrative is patient-reported information, not a diagnosis:</strong>
                <span className="text-xs text-[#5E7A91] block mt-0.5 leading-relaxed">
                  There is no wrong way to begin. Approximate times, disjointed fragments, and raw memories are welcome.
                </span>
              </div>
            </div>
          </div>

          {loadingDraft && (
            <div className="flex items-center gap-2 text-xs text-[#5E7A91] mb-4" role="status">
              <Spinner />
              <span>Opening your private draft...</span>
            </div>
          )}

          {activeDraftId && (
            <div className="notice notice-cerulean mb-4" role="status">
              Continuing private draft {activeDraftId}. It is excluded from assigned-professional sharing; administrators may have broader system access.
            </div>
          )}

          {/* Case Selector */}
          {!loadingCases && cases.length > 0 && (
            <div className="form-group mb-5">
              <label htmlFor="case-select" className="form-label">Link to a health history (Optional)</label>
              <select
                id="case-select"
                className="form-select"
                value={selectedCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                disabled={Boolean(activeDraftId)}
              >
                <option value="">— Create a new private health history —</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>{c.title || `Health history ${c.id}`}</option>
                ))}
              </select>
            </div>
          )}

          {selectedCase && selectedConsentState === 'active' && selectedCase.patient_consent_scope === 'all_submitted' && (
            <div role="alert" className="notice notice-rose mb-5">
              The current API allows assigned professionals to access submitted narratives under this scope. This page pauses submission so you can revoke existing consent or switch to approved-only in{' '}
              <Link to={`${basePrefix}/receipts`} className="font-semibold underline">Manage Consent</Link>.
              {' '}This form does not replace backend access controls.
            </div>
          )}

          {selectedCase && selectedConsentState === 'active' && selectedCase.patient_consent_scope === 'approved_only' && (
            <div className="notice notice-muted mb-5">
              Approved-only sharing is already active for this health history. The backend limits professional access to patient-approved narratives and reconstructions.
            </div>
          )}

          {selectedCase && selectedConsentState === 'unavailable' && (
            <div role="alert" className="notice notice-rose mb-5">
              Current sharing status could not be confirmed. Save a private draft, or reload your health histories before submitting.
            </div>
          )}

          {/* Input Method Selector — Type Statement vs Record Voice */}
          <div className="mb-5">
            <div
              role="tablist"
              aria-label="Choose how to share your statement"
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const next = inputMode === 'type' ? 'voice' : 'type';
                  setInputMode(next);
                  document.getElementById(next === 'type' ? 'mode-type-tab' : 'mode-voice-tab')?.focus();
                }
              }}
              className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-[#F8F6F1] border border-[#D8D2C6] w-full sm:w-auto"
            >
              <button
                id="mode-type-tab"
                type="button"
                role="tab"
                tabIndex={inputMode === 'type' ? 0 : -1}
                aria-selected={inputMode === 'type'}
                aria-controls="panel-type-statement"
                onClick={() => setInputMode('type')}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  inputMode === 'type'
                    ? 'bg-[#294D6B] text-[#FCFBF9] shadow-xs'
                    : 'text-[#5E7A91] hover:text-[#172D46] hover:bg-[#FCFBF9]'
                }`}
              >
                <Keyboard className="w-4 h-4" />
                <span>Type Narrative</span>
              </button>

              <button
                id="mode-voice-tab"
                type="button"
                role="tab"
                tabIndex={inputMode === 'voice' ? 0 : -1}
                aria-selected={inputMode === 'voice'}
                aria-controls="panel-record-voice"
                onClick={() => setInputMode('voice')}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  inputMode === 'voice'
                    ? 'bg-[#294D6B] text-[#FCFBF9] shadow-xs'
                    : 'text-[#5E7A91] hover:text-[#172D46] hover:bg-[#FCFBF9]'
                }`}
              >
                <Mic className="w-4 h-4" />
                <span>Record Voice</span>
                {voiceDirty && inputMode !== 'voice' && (
                  <span
                    className="w-2 h-2 rounded-full bg-[#C5A77B]"
                    title="Local voice recording ready"
                    aria-label="Local voice recording in memory"
                  />
                )}
              </button>
            </div>
          </div>

          {/* Panel 1: Type Statement */}
          <div
            id="panel-type-statement"
            role="tabpanel"
            aria-labelledby="mode-type-tab"
            hidden={inputMode !== 'type'}
          >
            {/* Text Area */}
            <div className="form-group">
              <label htmlFor="statement-text" className="form-label">Your health narrative</label>
              <textarea
                id="statement-text"
                className="form-textarea"
                rows={11}
                placeholder="Start wherever feels comfortable. You can describe a health concern, symptoms, care, or anything else that matters to you. There is no pressure to be complete or chronological."
                value={text}
                onChange={(e) => setText(e.target.value)}
                style={{ minHeight: '220px', lineHeight: 1.7 }}
              />
              <div className="flex items-center justify-between mt-1.5">
                <span className="form-hint">
                  {text.length > 0 ? `${text.length} characters written` : 'Your writing remains strictly on this page until you choose to save or submit.'}
                </span>
                <span className="text-[11px] font-mono text-[#8FAFC4]">Patient-reported information</span>
              </div>
            </div>

            <GuidedHistoryIntake key={guidedSession} onAddToNarrative={handleAddGuidedDetails} />

            {/* Actions */}
            <div className="flex items-center gap-3 mt-6 flex-wrap">
              <button
                id="save-draft-btn"
                type="button"
                className="btn btn-ghost"
                onClick={() => handleSaveDraft()}
                disabled={savingDraft || submitting || creatingCase || loadingCases || loadingDraft || Boolean(casesError)}
              >
                {savingDraft || creatingCase ? <Spinner /> : <Save className="w-4 h-4 text-[#8FAFC4]" />}
                <span>Save Draft</span>
              </button>

              <button
                id="submit-statement-btn"
                type="button"
                className="btn btn-primary"
                onClick={() => handleSubmit()}
                disabled={
                  submitting ||
                  savingDraft ||
                  creatingCase ||
                  loadingCases ||
                  loadingDraft ||
                  Boolean(casesError) ||
                  allSubmittedConsentActive ||
                  Boolean(selectedCase && selectedConsentState === 'unavailable')
                }
              >
                {submitting ? <Spinner /> : <Send className="w-4 h-4 text-[#FCFBF9]" />}
                <span>Submit Narrative</span>
              </button>
            </div>

            <p className="form-hint mt-3">
              Saving a draft excludes it from assigned-professional sharing. Platform administrators may have broader access. Submitting makes it eligible for assigned-professional access according to the health history's backend-enforced consent and assignment settings.
            </p>
          </div>

          {/* Panel 2: Record Voice */}
          <div
            id="panel-record-voice"
            role="tabpanel"
            aria-labelledby="mode-voice-tab"
            hidden={inputMode !== 'voice'}
          >
            <VoiceStatementRecorder
              onSubmitConfirmedTranscript={(confirmedText) => handleSubmit(confirmedText)}
              onSaveDraftTranscript={(draftText) => handleSaveDraft(draftText)}
              onSwitchToType={() => setInputMode('type')}
              onDirtyChange={handleVoiceDirtyChange}
              submitting={submitting || creatingCase}
              savingDraft={savingDraft || creatingCase}
              disabled={submitting || savingDraft || creatingCase || Boolean(casesError)}
            />
          </div>
        </div>
      )}

      {/* Submitted State */}
      {submitted && (
        <>
          <div className="card card-glow-cerulean mb-6">
            <div className="flex justify-between items-start flex-wrap gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-[#1E6B52]" />
                  <span className="font-semibold text-base text-[#172D46]">Narrative Submitted</span>
                </div>
                <div className="text-xs text-[#5E7A91] font-mono mt-1">
                  Submission ID: {submitted.id ?? 'Not provided'} · {submitted.created_at && !Number.isNaN(new Date(submitted.created_at).getTime()) ? new Date(submitted.created_at).toLocaleString() : 'Date not provided'}
                </div>
              </div>
              <span className="badge badge-green">Submitted</span>
            </div>

            <div className="p-4 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6]/80">
              <p className="text-xs font-mono uppercase tracking-wider text-[#C5A77B] mb-2 font-semibold">Your original narrative</p>
              <p className="recon-text whitespace-pre-wrap">{submitted.original_text}</p>
            </div>
            <p className="form-hint mt-3">
              Your submitted text is preserved by the current API. Later edits create a new version rather than changing this submission.
            </p>
          </div>

          <div className="notice notice-muted mb-6">
            {selectedConsentState === 'active' && selectedCase?.patient_consent_scope === 'approved_only' ? (
              <span>
                Approved-only sharing is already active. If you approve an AI reconstruction, it may become available under that existing permission.
              </span>
            ) : selectedConsentState === 'active' && selectedCase?.patient_consent_scope === 'all_submitted' ? (
              <span>
                Current consent permits access to submitted narratives. Review the sharing scope in{' '}
                <Link to={`${basePrefix}/receipts`} className="font-semibold underline">Manage Consent</Link>.
              </span>
            ) : selectedConsentState === 'unavailable' ? (
              <span>Current sharing status is unavailable. Check Manage Consent before relying on who can access this submission.</span>
            ) : (
              <span>
              No active assigned-professional consent is recorded for this health history; administrators may have broader access. Patient approval alone does not grant assigned-professional access.{' '}
                <Link to={`${basePrefix}/receipts`} className="font-semibold underline">Manage Consent</Link>
                {' '}after you have reviewed the reconstruction.
              </span>
            )}
          </div>

          {/* AI Reconstruction Section */}
          <div className="card mb-6">
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="w-4 h-4 text-[#C5A77B]" />
              <h2 className="font-serif-clean text-lg font-bold text-[#172D46]">AI-assisted narrative reconstruction</h2>
            </div>
            <p className="text-xs text-[#5E7A91] leading-relaxed mb-4">
              This optional tool may organize the narrative you submitted. Review it carefully; it may be incomplete or inaccurate and does not provide a diagnosis or treatment advice.
              <strong className="text-[#172D46]"> Your approval records your review of the draft, not clinical verification.</strong>
            </p>

            <div className="notice notice-muted mb-4 py-2 px-3 text-[11px] text-[#5E7A91]">
              <span className="font-semibold text-[#172D46]">Notice:</span> Patient-reported information; this is not a clinical assessment.
            </div>

            {!reconstruction && (
              <button
                id="request-reconstruction-btn"
                type="button"
                className="btn btn-ghost"
                onClick={handleRequestReconstruction}
                disabled={rerunning}
              >
                {rerunning ? <Spinner /> : <Sparkles className="w-4 h-4 text-[#C5A77B]" />}
                <span>Generate AI Narrative Reconstruction</span>
              </button>
            )}

            {rerunning && !reconstruction && (
              <div className="flex items-center gap-3 text-xs text-[#5E7A91] mt-3">
                <Spinner />
                <span>Generating a reconstruction from your submitted narrative...</span>
              </div>
            )}

            {reconstruction && (
              <div>
                <div className="recon-panel bg-[#FCFBF9] border border-[#D8D2C6]">
                  <div className="flex justify-between items-center gap-2 flex-wrap mb-3">
                    <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[#294D6B]">
                      AI Reconstruction — {reconstruction.is_approved ? 'Approved' : 'Awaiting Your Review'}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {reconstruction.ai_source === 'live' ? (
                        <span className="badge badge-blue">Live provider</span>
                      ) : reconstruction.ai_source === 'demo' ? (
                        <span className="badge badge-amber">Synthetic demo</span>
                      ) : (
                        <span className="badge badge-muted">Source not provided</span>
                      )}
                      {reconstruction.is_approved === true && <span className="badge badge-green">Approved by You</span>}
                      {reconstruction.is_approved === false && reconstruction.victim_feedback && (
                        <span className="badge badge-rose">
                          {reconstruction.victim_feedback === 'Rejected by victim.' ? 'Rejected' : 'Revision Generated'}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="recon-text text-sm leading-relaxed">{reconstruction.reconstructed_statement}</p>
                </div>

                {/* Preserved Uncertainties */}
                {reconstruction.preserved_uncertainties?.length > 0 && (
                  <div className="notice notice-muted mt-3">
                    <strong className="text-xs text-[#172D46] uppercase font-mono tracking-wider">Preserved Uncertainties &amp; Hesitations:</strong>
                    <ul className="text-xs text-[#5E7A91] mt-1.5 pl-4 list-disc space-y-0.5">
                      {reconstruction.preserved_uncertainties.map((u, i) => <li key={i}>{u}</li>)}
                    </ul>
                  </div>
                )}

                {/* Unclear Portions */}
                {reconstruction.unclear_portions?.length > 0 && (
                  <div className="notice notice-cerulean mt-2">
                    <strong className="text-xs uppercase font-mono tracking-wider">Unclear Portions (Marked for Your Clarification):</strong>
                    <ul className="text-xs mt-1.5 pl-4 list-disc space-y-0.5">
                      {reconstruction.unclear_portions.map((u, i) => <li key={i}>{u}</li>)}
                    </ul>
                  </div>
                )}

                {/* Approval Buttons */}
                {reconstruction.is_approved ? (
                  <div className="notice notice-cerulean mt-3">
                    <CheckCircle2 className="w-4 h-4 text-[#1E6B52] inline-block mr-1.5" />
                    <span>You approved this reconstruction. This records your review only; it is not clinical verification.</span>
                  </div>
                ) : reconstruction.victim_feedback === 'Rejected by victim.' ? (
                  <div className="notice notice-rose mt-3">
                    <AlertCircle className="w-4 h-4 text-[#9B2C2C] inline-block mr-1.5" />
                    <span>You rejected this reconstruction. You can request a revised version below.</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 mt-4 flex-wrap">
                    <button
                      id="approve-reconstruction-btn"
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleApprove(true)}
                      disabled={approving}
                    >
                      {approving ? <Spinner /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>Approve This Reconstruction</span>
                    </button>
                    <button
                      id="reject-reconstruction-btn"
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => handleApprove(false)}
                      disabled={approving}
                    >
                      {approving ? <Spinner /> : <XCircle className="w-4 h-4 text-[#9B2C2C]" />}
                      <span>Reject</span>
                    </button>
                  </div>
                )}

                {reconstruction.is_approved && (
                  <div className="notice notice-muted mt-3">
                    {selectedConsentState === 'active' ? (
                      <span>
                        An active sharing permission already exists for this health history. Its scope and assigned professional are shown in{' '}
                        <Link to={`${basePrefix}/receipts`} className="font-semibold underline">Manage Consent</Link>.
                      </span>
                    ) : selectedConsentState === 'unavailable' ? (
                      <span>Sharing status could not be confirmed. Check Manage Consent before assuming this narrative is private or shared.</span>
                    ) : (
                      <span>
                        Approval alone does not grant assigned-professional access without active consent and an assignment. You can manage consent in{' '}
                        <Link to={`${basePrefix}/receipts`} className="font-semibold underline">Manage Consent</Link>.
                      </span>
                    )}
                  </div>
                )}

                {/* Request Correction */}
                <div className="mt-5 pt-4 border-t border-[#D8D2C6]/60">
                  <div className="form-group mb-2">
                    <label htmlFor="correction-text" className="form-label">Request an AI Revision or Correction</label>
                    <textarea
                      id="correction-text"
                      className="form-textarea"
                      rows={3}
                      placeholder="Explain what part was misunderstood or requires adjustment..."
                      value={correctionText}
                      onChange={(e) => setCorrectionText(e.target.value)}
                    />
                  </div>
                  <button
                    id="request-correction-btn"
                    type="button"
                    className="btn btn-ghost btn-sm mt-2"
                    onClick={handleRequestCorrection}
                    disabled={rerunning}
                  >
                    {rerunning ? <Spinner /> : <RotateCcw className="w-3.5 h-3.5" />}
                    <span>Request Revised Reconstruction</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            id="new-statement-btn"
            type="button"
            className="btn btn-ghost"
            onClick={handleNewStatement}
          >
            <Plus className="w-4 h-4" />
            <span>Write Another Statement</span>
          </button>
        </>
      )}
    </VictimLayout>
  );
}
