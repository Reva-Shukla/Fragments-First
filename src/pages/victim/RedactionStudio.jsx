import { useState, useCallback, useEffect } from 'react';
import VictimLayout from '../../components/victim/VictimLayout';
import { useToast } from '../../components/victim/Toast';
import { useAuth } from '../../context/AuthContext';
import { casesApi, evidenceApi, reportsApi } from '../../api/client';
import { 
  ShieldCheck, 
  Copy, 
  RotateCcw, 
  ArrowRight, 
  CheckCircle2, 
  AlertTriangle,
  FileText
} from 'lucide-react';

/**
 * REDACTION STUDIO — Client-Side Prototype
 * Authority & Dignity Design System
 */

function RedactableText({ text, redacted, onToggle }) {
  const words = text.split(/(\s+)/);

  return (
    <div className="leading-relaxed text-sm text-[#172D46] font-reading">
      {words.map((word, i) => {
        if (/^\s+$/.test(word)) return <span key={i}>{word}</span>;
        const isRedacted = redacted.has(i);
        return (
          <span
            key={i}
            onClick={() => onToggle(i)}
            title={isRedacted ? 'Click to un-redact this word' : 'Click to redact this word'}
            className={`inline-block cursor-pointer rounded-sm px-1 py-0.5 mx-0.5 transition-all text-xs select-none ${
              isRedacted
                ? 'bg-[#172D46] text-[#172D46] border border-[#172D46] shadow-2xs'
                : 'hover:bg-[#EAF1F7] text-[#172D46] border border-transparent'
            }`}
          >
            {word}
          </span>
        );
      })}
    </div>
  );
}

function RedactedPreview({ text, redacted }) {
  const words = text.split(/(\s+)/);
  return (
    <div className="leading-relaxed text-xs text-[#172D46] font-mono whitespace-pre-wrap">
      {words.map((word, i) => {
        if (/^\s+$/.test(word)) return <span key={i}>{word}</span>;
        const isRedacted = redacted.has(i);
        return isRedacted ? (
          <span
            key={i}
            className="inline-block bg-[#172D46] text-[#172D46] rounded-xs px-1 mx-0.5 select-none"
            title="[REDACTED]"
          >
            {'█'.repeat(Math.min(word.length, 8))}
          </span>
        ) : (
          <span key={i}>{word}</span>
        );
      })}
    </div>
  );
}

export default function RedactionStudio() {
  const toast = useToast();
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [redacted, setRedacted] = useState(new Set());
  const [mode, setMode] = useState('edit'); // 'edit' | 'mark' | 'preview'
  const [confirmed, setConfirmed] = useState(false);
  const [exported, setExported] = useState('');
  const [supportingRecords, setSupportingRecords] = useState([]);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [cases, setCases] = useState([]);
  const [recordsError, setRecordsError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [downloadingReport, setDownloadingReport] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadSupportingRecords() {
      try {
        const { data: caseList } = await casesApi.list();
        if (!Array.isArray(caseList)) throw new Error('The case list could not be loaded.');
        if (!active) return;
        setCases(caseList);
        const results = await Promise.allSettled(caseList.map(async (caseItem) => {
          const { data } = await evidenceApi.getByCase(caseItem.id);
          if (!Array.isArray(data?.items)) throw new Error('Invalid records response.');
          return data.items.map((record) => ({ ...record, caseTitle: caseItem.title }));
        }));
        if (!active) return;
        setSupportingRecords(results.flatMap((result) => result.status === 'fulfilled' ? result.value : []));
        if (results.some((result) => result.status === 'rejected')) setRecordsError('Some supporting records could not be loaded.');
      } catch {
        if (active) setRecordsError('Could not load your health histories and supporting records.');
      } finally {
        if (active) setLoadingRecords(false);
      }
    }
    loadSupportingRecords();
    return () => {
      active = false;
    };
  }, []);

  const handleUpload = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const caseItem = cases.find(({ id }) => String(id) === values.get('caseId'));
    const file = values.get('record');
    if (!caseItem || !file?.size) return;
    setUploading(true);
    setUploadError('');
    try {
      const { data } = await evidenceApi.upload(caseItem.id, file);
      if (!data?.id || data.case_id !== caseItem.id) throw new Error('The server did not confirm the upload.');
      setSupportingRecords((current) => [{ ...data, caseTitle: caseItem.title }, ...current]);
      form.reset();
      toast('Supporting record uploaded privately.', 'success');
    } catch (error) {
      const detail = error.response?.data?.detail;
      setUploadError(typeof detail === 'string' ? detail : error.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const downloadReport = async (event) => {
    const caseId = new FormData(event.currentTarget.form).get('caseId');
    if (!caseId) {
      toast('Select a health history first.', 'info');
      return;
    }
    setDownloadingReport(true);
    try {
      const { data: report } = await reportsApi.generate(Number(caseId));
      if (!report?.id) throw new Error('The server did not confirm creation of a PDF.');
      const { data: pdf } = await reportsApi.download(report.id);
      const url = URL.createObjectURL(pdf);
      const link = document.createElement('a');
      link.href = url;
      link.download = `patient-history-${caseId}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast('Could not download your private health history PDF. Try again.', 'error');
    } finally {
      setDownloadingReport(false);
    }
  };

  const toggleRedact = useCallback((wordIndex) => {
    setRedacted((prev) => {
      const next = new Set(prev);
      if (next.has(wordIndex)) next.delete(wordIndex);
      else next.add(wordIndex);
      return next;
    });
  }, []);

  const buildRedactedText = () => {
    const words = text.split(/(\s+)/);
    return words.map((word, i) => {
      if (/^\s+$/.test(word)) return word;
      return redacted.has(i) ? '[REDACTED]' : word;
    }).join('');
  };

  const handleConfirmAndExport = () => {
    if (!confirmed) { setConfirmed(true); return; }
    const result = buildRedactedText();
    setExported(result);
    toast('Redacted copy ready for copying.', 'success');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exported || buildRedactedText());
      toast('Redacted text copied to clipboard.', 'success');
    } catch {
      toast('Clipboard access failed. Select and copy the redacted text manually.', 'error');
    }
  };

  const handleClear = () => {
    setText('');
    setRedacted(new Set());
    setMode('edit');
    setConfirmed(false);
    setExported('');
  };

  return (
    <VictimLayout>
      {/* Header */}
      <div className="page-header">
        <div className="flex items-center gap-3 mb-1">
          <h1 className="page-header-title mb-0">Supporting Records &amp; Redaction</h1>
          <span className="prototype-label">Prototype Only — Local Preview</span>
        </div>
        <p className="page-header-subtitle">
          Upload supporting files to your private health history or make a redacted copy of text in your browser.
        </p>
      </div>

      {/* Security Note */}
      <div className="notice notice-muted mb-6">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="text-[#172D46] font-semibold">Prototype only — local preview:</strong>
            <span className="text-[#5E7A91] block mt-0.5">
              Text is processed in this browser session. This tool does not alter submitted records or verify secure document redaction.
            </span>
          </div>
        </div>
      </div>

      <section className="card mb-6">
        <h2 className="section-title">Upload a supporting record</h2>
        {loadingRecords && <p role="status" className="text-xs">Loading health histories and supporting records…</p>}
        {recordsError && <p role="alert" className="notice notice-rose text-xs">{recordsError}</p>}
        {!loadingRecords && !recordsError && cases.length === 0 && (
          <p className="text-xs">Save a health narrative first to create a history for your upload.</p>
        )}
        {user?.is_public_demo && <p className="text-xs">Uploads and PDF generation are disabled in the public demo.</p>}
        {!user?.is_public_demo && !!cases.length && (
          <form onSubmit={handleUpload} className="space-y-3">
            <label className="block text-sm">
              Health history
              <select className="form-input mt-1" name="caseId" required defaultValue="">
                <option value="" disabled>Select a health history</option>
                {cases.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              Supporting file
              <input className="form-input mt-1" type="file" name="record" required />
            </label>
            {uploadError && <p role="alert" className="notice notice-rose text-xs">{uploadError}</p>}
            <button type="submit" className="btn btn-primary btn-sm" disabled={uploading || loadingRecords}>
              {uploading ? 'Uploading…' : 'Upload privately'}
            </button>
            <button type="button" onClick={downloadReport} className="btn btn-ghost btn-sm" disabled={downloadingReport}>
              {downloadingReport ? 'Preparing PDF…' : 'Download private health history PDF'}
            </button>
          </form>
        )}
      </section>

      {!loadingRecords && !recordsError && !!cases.length && supportingRecords.length === 0 && (
        <p className="notice notice-muted mb-6 text-xs">There are no supporting records on file.</p>
      )}
      {/* Database-Backed Supporting Records */}
      {!loadingRecords && supportingRecords.length > 0 && (
        <div className="card mb-6">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#294D6B]" />
              <h2 className="section-title mb-0">Supporting Records on File ({supportingRecords.length})</h2>
            </div>
            <span className="text-[11px] font-mono text-[#5E7A91]">Associated with your active cases</span>
          </div>
          <div className="space-y-2.5">
            {supportingRecords.map((rec) => (
              <div
                key={rec.id}
                className="p-3.5 rounded-xl bg-[#F8F6F1] border border-[#D8D2C6] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-xs text-[#172D46] truncate">
                    {rec.title || rec.original_filename}
                  </div>
                  <div className="text-[11px] text-[#5E7A91] font-mono mt-0.5">
                    {rec.caseTitle} · {(rec.file_type || 'txt').toUpperCase()} · {rec.file_size ? `${Math.max(1, Math.round(rec.file_size / 1024))} KB` : 'Text'}
                  </div>
                  {rec.extracted_text && (
                    <p className="text-[11px] text-[#233B54] mt-1 line-clamp-2 font-reading">
                      {rec.extracted_text}
                    </p>
                  )}
                </div>
                {rec.extracted_text && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm shrink-0"
                    onClick={() => {
                      setText(rec.extracted_text);
                      setRedacted(new Set());
                      setMode('mark');
                      setConfirmed(false);
                      setExported('');
                      toast('Supporting record loaded locally into Redaction Studio.', 'info');
                    }}
                  >
                    <span>Load into Redactor</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Step Indicators */}
      <div className="flex items-center gap-2 mb-6 flex-wrap">
        {[
          { key: 'edit', label: '1. Enter Document / Record' },
          { key: 'mark', label: '2. Mark Sensitive Words' },
          { key: 'preview', label: '3. Preview & Export' },
        ].map(({ key, label }) => (
          <button
            key={key}
            id={`redaction-step-${key}`}
            type="button"
            className={`btn btn-sm ${mode === key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { setMode(key); setConfirmed(false); setExported(''); }}
            disabled={key !== 'edit' && !text.trim()}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Step 1: Enter text */}
      {mode === 'edit' && (
        <div className="card">
          <div className="form-group mb-4">
            <label htmlFor="redaction-input" className="form-label">Paste or Type Supporting Record</label>
            <textarea
              id="redaction-input"
              className="form-textarea font-mono text-xs"
              rows={11}
              placeholder="Paste the medical bill, visit summary, or health-history notes you wish to redact. Nothing typed here leaves your computer."
              value={text}
              onChange={(e) => { setText(e.target.value); setRedacted(new Set()); }}
              style={{ minHeight: '220px' }}
            />
          </div>
          <div className="flex items-center gap-3">
            <button
              id="redaction-proceed-btn"
              type="button"
              className="btn btn-primary"
              onClick={() => setMode('mark')}
              disabled={!text.trim()}
            >
              <span>Continue to Mark Words</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            {text && (
              <button 
                type="button" 
                className="btn btn-ghost btn-sm" 
                onClick={handleClear}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Mark words */}
      {mode === 'mark' && (
        <>
          <div className="card mb-4">
            <div className="flex justify-between items-center mb-3">
              <span className="text-xs text-[#5E7A91]">
                Click on any word to mask it. Click again to un-mask.
              </span>
              <span className="badge badge-amber font-mono">
                {redacted.size} word{redacted.size !== 1 ? 's' : ''} masked
              </span>
            </div>
            <div className="redaction-canvas">
              <RedactableText text={text} redacted={redacted} onToggle={toggleRedact} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              id="redaction-preview-btn"
              type="button"
              className="btn btn-primary"
              onClick={() => setMode('preview')}
              disabled={redacted.size === 0}
            >
              <span>Preview Redacted Document</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setMode('edit')}
            >
              ← Back to Edit Text
            </button>
          </div>
          {redacted.size === 0 && (
            <p className="form-hint mt-2">Select at least one word to mask before previewing.</p>
          )}
        </>
      )}

      {/* Step 3: Preview */}
      {mode === 'preview' && (
        <>
          <div className="grid-2 mb-4">
            <div className="card">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#8FAFC4] font-semibold block mb-2">
                ● Original (Unchanged)
              </span>
              <div className="text-xs text-[#5E7A91] leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto">
                {text}
              </div>
            </div>

            <div className="card border-[#C5A77B]/60">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#294D6B] font-semibold block mb-2">
                ◈ Redacted Preview
              </span>
              <div className="max-h-72 overflow-y-auto">
                <RedactedPreview text={text} redacted={redacted} />
              </div>
            </div>
          </div>

          <div className="card card-glow-rose mb-4">
            <div className="flex items-center gap-2 mb-1">
              <AlertTriangle className="w-4 h-4 text-[#C5A77B]" />
              <strong className="text-sm text-[#172D46]">
                {confirmed ? 'Confirm Redacted Copy Generation' : 'Review Before Sharing'}
              </strong>
            </div>
            <p className="text-xs text-[#5E7A91] mb-4">
              {confirmed
                ? `You are about to generate a clean redacted copy with ${redacted.size} word(s) replaced with [REDACTED]. This creates a local copy only.`
                : 'Inspect the preview above carefully to ensure all identifying and sensitive details have been obscured.'}
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <button
                id="redaction-confirm-btn"
                type="button"
                className="btn btn-rose"
                onClick={handleConfirmAndExport}
              >
                {confirmed ? 'Create Redacted Copy' : 'Confirm Redactions'}
              </button>
              {!confirmed && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setMode('mark')}
                >
                  ← Adjust Masked Words
                </button>
              )}
            </div>
          </div>

          {exported && (
            <div className="card card-glow-cerulean">
              <div className="flex items-center gap-2 mb-2">
                <CheckCircle2 className="w-4 h-4 text-[#1E6B52]" />
                <span className="font-semibold text-sm text-[#172D46]">Redacted Document Ready</span>
              </div>
              <div className="redaction-canvas text-xs font-mono text-[#172D46] whitespace-pre-wrap mb-4 max-h-60 overflow-y-auto">
                {exported}
              </div>
              <div className="flex items-center gap-3">
                <button 
                  id="copy-redacted-btn" 
                  type="button" 
                  className="btn btn-primary btn-sm" 
                  onClick={handleCopy}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Redacted Text</span>
                </button>
                <button 
                  type="button" 
                  className="btn btn-ghost btn-sm" 
                  onClick={handleClear}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Start Over</span>
                </button>
              </div>
              <p className="form-hint mt-2">
                Your original text remains completely untouched on your device. Only this sanitized copy is ready for distribution.
              </p>
            </div>
          )}
        </>
      )}
    </VictimLayout>
  );
}
