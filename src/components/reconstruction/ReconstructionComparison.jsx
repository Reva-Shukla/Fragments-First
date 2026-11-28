import { useId } from 'react';
import { Brain, Clock, FileText } from 'lucide-react';

function formatDate(value) {
  if (!value) return 'Date not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

function formatItem(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return 'No text returned.';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function OutputList({ title, value, hasReconstruction }) {
  let content;
  if (!hasReconstruction) {
    content = 'No reconstruction is available in the records returned for this narrative.';
  } else if (value === undefined || value === null) {
    content = 'Not provided by the current API.';
  } else if (!Array.isArray(value)) {
    content = 'The API returned this field in an unsupported format.';
  } else if (value.length === 0) {
    content = 'No entries were returned by the reconstruction service.';
  }

  return (
    <section className="rounded-xl border border-[#D8D2C6] bg-white p-3" aria-label={title}>
      <h3 className="text-xs font-semibold text-[#294D6B] mb-2">{title}</h3>
      {content ? (
        <p className="text-xs text-[#5E7A91] mb-0">{content}</p>
      ) : (
        <ul className="space-y-2 pl-4 list-disc text-xs text-[#40566B]">
          {value.map((item, index) => (
            <li key={index} className="whitespace-pre-wrap break-words">{formatItem(item)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ReconstructionComparison({
  originalText,
  originalCreatedAt,
  reconstruction,
  loading = false,
}) {
  const id = useId();
  const hasReconstruction = Boolean(reconstruction);
  const reconstructedText =
    typeof reconstruction?.reconstructed_statement === 'string'
      ? reconstruction.reconstructed_statement
      : '';
  const sourceLabel =
    reconstruction?.ai_source === 'live'
      ? 'Live model output'
      : reconstruction?.ai_source === 'demo'
        ? 'Synthetic demo fallback'
        : 'Source not provided';
  const reviewLabel =
    reconstruction?.is_approved === true
      ? 'Patient approval recorded'
      : reconstruction?.is_approved === false
        ? reconstruction?.victim_feedback === 'Rejected by victim.'
          ? 'Patient rejected this version'
          : 'Awaiting patient review'
        : 'Approval status unavailable';

  return (
    <section className="space-y-4" aria-label="Narrative reconstruction comparison" aria-busy={loading}>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section
          className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-4 sm:p-5"
          aria-labelledby={`${id}-original-heading`}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#E8E4DC] pb-3 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-[#5E7A91] shrink-0" aria-hidden="true" />
              <h2 id={`${id}-original-heading`} className="font-serif-clean text-base font-bold text-[#172D46]">
                Original patient-reported narrative
              </h2>
            </div>
            <span className="badge badge-muted shrink-0">Original text</span>
          </div>
          <div className="min-h-36 rounded-xl border border-[#E0D9CD] bg-[#F8F6F1] p-4 text-sm leading-relaxed text-[#233B54] whitespace-pre-wrap break-words">
            {typeof originalText === 'string' && originalText.trim()
              ? originalText
              : 'No original narrative was returned.'}
          </div>
          <p className="mt-3 mb-0 flex items-center gap-1.5 text-[11px] font-mono text-[#5E7A91]">
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Submitted: {formatDate(originalCreatedAt)}
          </p>
        </section>

        <section
          className="rounded-2xl border-2 border-[#294D6B]/40 bg-[#FCFBF9] p-4 sm:p-5"
          aria-labelledby={`${id}-reconstruction-heading`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E4DC] pb-3 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Brain className="w-4 h-4 text-[#294D6B] shrink-0" aria-hidden="true" />
              <h2 id={`${id}-reconstruction-heading`} className="font-serif-clean text-base font-bold text-[#172D46]">
                AI-generated organization
              </h2>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className={`badge ${reconstruction?.ai_source === 'demo' ? 'badge-amber' : reconstruction?.ai_source === 'live' ? 'badge-blue' : 'badge-muted'}`}>
                {sourceLabel}
              </span>
              <span className="badge badge-muted">{reviewLabel}</span>
            </div>
          </div>
          <div className="min-h-36 rounded-xl border border-[#C5D8E4] bg-[#F4F8FA] p-4 text-sm leading-relaxed text-[#172D46] whitespace-pre-wrap break-words">
            {loading ? (
              <span role="status">Loading reconstruction…</span>
            ) : reconstructedText.trim() ? (
              reconstructedText
            ) : (
              <span className="text-[#5E7A91]">
                {hasReconstruction
                  ? 'The API did not return reconstruction text.'
                  : 'No reconstruction is available in the records returned for this narrative.'}
              </span>
            )}
          </div>
          {reconstruction?.created_at && (
            <p className="mt-3 mb-0 flex items-center gap-1.5 text-[11px] font-mono text-[#5E7A91]">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Generated: {formatDate(reconstruction.created_at)}
            </p>
          )}
          <p className="text-[11px] text-[#5E7A91] mt-2 mb-0">
            Patient approval records review only; it is not clinical verification.
          </p>
        </section>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <OutputList title="Unclear portions returned by AI" value={reconstruction?.unclear_portions} hasReconstruction={hasReconstruction} />
        <OutputList title="Missing-information notes returned by AI" value={reconstruction?.missing_information} hasReconstruction={hasReconstruction} />
        <OutputList title="Uncertainty notes returned by AI" value={reconstruction?.preserved_uncertainties} hasReconstruction={hasReconstruction} />
      </div>

      {!!reconstruction?.narrative_sources?.length && (
        <OutputList
          title="Verified excerpts from the original narrative"
          value={reconstruction.narrative_sources.map(({ excerpt }) => excerpt)}
          hasReconstruction
        />
      )}
      {reconstruction?.patient_history && (
        <details className="card">
          <summary className="cursor-pointer font-semibold text-sm">Patient-reported intake for this version</summary>
          {['chief_concerns', 'onset', 'existing_conditions', 'medications', 'allergies', 'previous_treatments', 'relevant_events'].map((field) => (
            reconstruction.patient_history[field]?.map(({ prompt, answer, temporal_precision }, index) => (
              <div key={`${field}-${index}`} className="mt-3 text-xs">
                <p className="font-semibold mb-1">{prompt}</p>
                <p className="whitespace-pre-wrap break-words mb-0">{answer}</p>
                {temporal_precision && <p className="mb-0">Timing: {temporal_precision}</p>}
              </div>
            ))
          ))}
          {reconstruction.patient_history.source_excerpt && (
            <p className="mt-3 text-xs whitespace-pre-wrap">Original narrative excerpt: {reconstruction.patient_history.source_excerpt}</p>
          )}
        </details>
      )}
    </section>
  );
}
