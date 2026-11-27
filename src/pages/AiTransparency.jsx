import { useEffect } from 'react';
import { ArrowLeft, BookOpenCheck, CircleHelp, FlaskConical, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

const METRICS = [
  'Fact extraction precision',
  'Fact extraction recall',
  'Hallucination rate',
  'Chronology accuracy',
  'Uncertainty preservation',
];

const EXAMPLES = [
  {
    title: 'Approximate onset',
    prompt: '“The tingling started maybe sometime in early spring.”',
    focus: 'Keep the timing approximate; do not add a precise date or diagnosis.',
    failure: 'Potential failure mode: turning an uncertain timeframe into a precise date.',
  },
  {
    title: 'Conflicting timing',
    prompt: '“I took my tablet before lunch — no, perhaps after dinner.”',
    focus: 'Keep the discrepancy unresolved unless the patient clarifies it.',
    failure: 'Potential failure mode: choosing one time and presenting it as certain.',
  },
  {
    title: 'Symptom without diagnosis',
    prompt: '“My hands felt tingly after carrying groceries.”',
    focus: 'Keep this as a patient-reported symptom.',
    failure: 'Potential failure mode: adding a condition that the patient did not report.',
  },
];

function SectionHeading({ eyebrow, children, id }) {
  return (
    <div className="mb-5">
      <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E6E3C]">
        {eyebrow}
      </p>
      <h2 id={id} className="mt-1 font-serif-clean text-xl font-bold text-[#172D46] sm:text-2xl">
        {children}
      </h2>
    </div>
  );
}

export default function AiTransparency() {
  useEffect(() => {
    const previousTitle = document.title;
    const description = document.querySelector('meta[name="description"]');
    const previousDescription = description?.getAttribute('content');

    document.title = 'AI Transparency & Evaluation | Fragments First';
    description?.setAttribute(
      'content',
      'Evaluation status, planned methods, limitations, and synthetic test examples for Fragments First.'
    );

    return () => {
      document.title = previousTitle;
      if (description && previousDescription !== null) {
        description.setAttribute('content', previousDescription);
      }
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#E8E4DC] text-[#172D46]">
      <header className="border-b border-[#D8D2C6] bg-[#172D46] text-[#FCFBF9]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#E8E4DC] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C5A77B]"
          >
            <ArrowLeft className="h-4 w-4 text-[#C5A77B]" aria-hidden="true" />
            Fragments First
          </Link>
          <span className="text-right text-xs text-[#D8D2C6]">Public information</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-12">
        <section aria-labelledby="transparency-title" className="max-w-3xl">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8E6E3C]">
            Responsible AI · Evaluation status
          </p>
          <h1
            id="transparency-title"
            className="mt-2 font-serif-clean text-3xl font-bold tracking-tight text-[#172D46] sm:text-4xl"
          >
            AI Transparency &amp; Evaluation
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-[#294D6B] sm:text-base">
            We plan to evaluate how well AI-assisted reconstruction organizes patient-reported
            information while preserving facts, chronology, and uncertainty. This page separates
            planned work from results that have actually been measured.
          </p>
        </section>

        <section
          aria-labelledby="results-heading"
          className="rounded-2xl border border-[#C5A77B]/60 bg-[#FCFBF9] p-5 shadow-[0_4px_20px_rgba(23,45,70,0.05)] sm:p-7"
        >
          <div className="flex items-start gap-3">
            <div className="rounded-xl border border-[#C5A77B]/50 bg-[#FAF6EF] p-2.5">
              <CircleHelp className="h-5 w-5 text-[#8E6E3C]" aria-hidden="true" />
            </div>
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#8E6E3C]">
                Medical evaluation results
              </p>
              <h2 id="results-heading" className="mt-1 font-serif-clean text-xl font-bold">
                Not yet evaluated
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[#294D6B]">
                No reproducible results for the proposed medical evaluation are available. Legacy
                evaluation scores are not presented as medical performance.
              </p>
            </div>
          </div>

          <dl className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {METRICS.map((metric) => (
              <div
                key={metric}
                className="rounded-xl border border-[#D8D2C6] bg-[#F8F6F1] p-4"
              >
                <dt className="text-sm font-semibold text-[#172D46]">{metric}</dt>
                <dd className="mt-2 inline-flex rounded-full border border-[#C5A77B]/60 bg-[#FAF6EF] px-2.5 py-1 text-xs font-medium text-[#765A32]">
                  Not yet evaluated
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="design-heading">
          <SectionHeading eyebrow="Proposed, not yet implemented" id="design-heading">
            Evaluation design
          </SectionHeading>

          <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="min-w-0 rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-5 sm:p-6">
              <h3 className="font-serif-clean text-base font-bold">Planned synthetic dataset</h3>
              <p className="mt-2 text-sm leading-6 text-[#294D6B]">
                The proposed set contains synthetic patient narratives only. It is a plan, not a
                completed or currently available dataset.
              </p>
              <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
                {[
                  ['40', 'narratives'],
                  ['10', 'development'],
                  ['30', 'held-out test'],
                ].map(([count, label]) => (
                  <div key={label} className="rounded-xl bg-[#F5F2EB] px-2 py-3">
                    <dt className="font-serif-clean text-xl font-bold text-[#172D46]">{count}</dt>
                    <dd className="mt-1 text-[11px] leading-4 text-[#5E7A91]">{label}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs leading-5 text-[#5E7A91]">
                No real patient records are included or displayed on this page.
              </p>
            </div>

            <div className="min-w-0 rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-5 sm:p-6">
              <h3 className="font-serif-clean text-base font-bold">Planned comparison</h3>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[420px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#D8D2C6] text-[11px] uppercase tracking-wide text-[#5E7A91]">
                      <th scope="col" className="py-2 pr-3 font-semibold">Approach</th>
                      <th scope="col" className="py-2 pr-3 font-semibold">Role</th>
                      <th scope="col" className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-[#E8E4DC]">
                      <th scope="row" className="py-3 pr-3 font-semibold">Fragments First</th>
                      <td className="py-3 pr-3 text-[#5E7A91]">Proposed reconstruction</td>
                      <td className="py-3 text-[#765A32]">Planned</td>
                    </tr>
                    <tr>
                      <th scope="row" className="py-3 pr-3 font-semibold">Standard LLM</th>
                      <td className="py-3 pr-3 text-[#5E7A91]">Summarization baseline</td>
                      <td className="py-3 text-[#765A32]">Planned</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs leading-5 text-[#5E7A91]">
                Both approaches are intended to be compared on the same held-out examples. Model
                versions, prompts, and scoring rules still need to be fixed and published.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="method-heading">
          <SectionHeading eyebrow="Planned protocol" id="method-heading">
            Dataset and methodology
          </SectionHeading>
          <div className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-5 sm:p-6">
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="font-serif-clean text-base font-bold">What the evaluation aims to measure</h3>
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[#294D6B]">
                  <li>Compare extracted facts with annotated reference facts.</li>
                  <li>Check whether unsupported additions appear in reconstructions.</li>
                  <li>Compare event ordering with annotated chronology.</li>
                  <li>Check whether uncertainty in the source is retained.</li>
                </ul>
              </div>
              <div>
                <h3 className="font-serif-clean text-base font-bold">What must be published first</h3>
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[#294D6B]">
                  <li>Versioned synthetic narratives and reference annotations.</li>
                  <li>Scoring definitions, annotation guidance, and adjudication process.</li>
                  <li>Model/provider versions, prompts, settings, and code revision.</li>
                  <li>Per-example outcomes and failure cases for both approaches.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="examples-heading">
          <SectionHeading eyebrow="Synthetic examples · planned test cases" id="examples-heading">
            Examples and failure modes
          </SectionHeading>
          <p className="mb-4 max-w-3xl text-sm leading-6 text-[#5E7A91]">
            These fictional prompts illustrate what the proposed evaluation could test. They are
            not model outputs, scored examples, or observed failures.
          </p>
          <div className="grid gap-4 lg:grid-cols-3">
            {EXAMPLES.map((example) => (
              <article
                key={example.title}
                className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-5"
              >
                <h3 className="font-serif-clean text-base font-bold">{example.title}</h3>
                <blockquote className="mt-3 rounded-xl border-l-2 border-[#C5A77B] bg-[#F8F6F1] px-3 py-2.5 text-sm leading-6 text-[#294D6B]">
                  {example.prompt}
                </blockquote>
                <p className="mt-3 text-xs leading-5 text-[#294D6B]">{example.focus}</p>
                <p className="mt-2 text-xs leading-5 text-[#765A32]">{example.failure}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="limits-heading">
          <SectionHeading eyebrow="Transparency and reproducibility" id="limits-heading">
            Limitations and next steps
          </SectionHeading>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#8E6E3C]" aria-hidden="true" />
                <h3 className="font-serif-clean text-base font-bold">Important limitations</h3>
              </div>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[#294D6B]">
                <li>Technical evaluation does not establish clinical effectiveness or diagnostic accuracy.</li>
                <li>Synthetic examples cannot represent the full range of real patient experiences.</li>
                <li>No proposed medical benchmark results are available yet.</li>
                <li>A legacy 10-scenario medico-legal suite is not used as medical evaluation evidence.</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="h-4 w-4 text-[#8E6E3C]" aria-hidden="true" />
                <h3 className="font-serif-clean text-base font-bold">Reproducibility instructions</h3>
              </div>
              <p className="mt-3 text-sm leading-6 text-[#294D6B]">
                Not runnable yet. Once the planned evaluation artifacts are available:
              </p>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs leading-5 text-[#294D6B]">
                <li>Use the published dataset version and held-out split.</li>
                <li>Pin both approaches, model/provider versions, prompts, and settings.</li>
                <li>Run both approaches on the same 30 held-out narratives.</li>
                <li>Apply the published annotations and scoring rules; retain outputs and failures.</li>
              </ol>
              <p className="mt-3 text-xs leading-5 text-[#5E7A91]">
                No command or evaluation artifact currently reproduces the proposed 40-narrative comparison.
              </p>
            </div>
          </div>
        </section>

        <aside className="rounded-2xl border border-[#C5A77B]/50 bg-[#FAF6EF] p-4 text-sm leading-6 text-[#765A32] sm:px-5">
          Fragments First supports patient-history documentation and communication. It does not
          provide diagnoses or treatment decisions. Patient narratives should not be treated as
          clinical verification.
        </aside>
      </main>

      <footer className="border-t border-[#D8D2C6] bg-[#172D46] px-4 py-5 text-center text-xs text-[#D8D2C6]">
        <FlaskConical className="mr-1.5 inline h-3.5 w-3.5 text-[#C5A77B]" aria-hidden="true" />
        Evaluation status is updated only when reproducible evidence is available.
      </footer>
    </div>
  );
}
