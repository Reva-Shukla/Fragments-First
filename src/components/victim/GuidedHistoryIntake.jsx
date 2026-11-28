import { useState } from 'react';
import { ChevronLeft, ChevronRight, HelpCircle, Info } from 'lucide-react';

const PROMPTS = [
  {
    id: 'concern',
    field: 'chief_concerns',
    section: 'Presenting concerns',
    question: 'What health concern feels most important to describe?',
    hint: 'Use your own words. You can also leave this blank.',
  },
  {
    id: 'symptoms',
    field: 'onset',
    section: 'Symptom chronology',
    question: 'What symptoms have you noticed, and about when did they begin?',
    hint: 'Approximate dates or phrases like "around last spring" are okay.',
    uncertainTiming: true,
  },
  {
    id: 'duration',
    field: 'onset',
    section: 'Symptom chronology',
    question: 'How long have you noticed these symptoms, and how have they changed?',
    hint: 'It is okay if you are unsure or do not remember.',
  },
  {
    id: 'medications',
    field: 'medications',
    section: 'Medications and treatments',
    question: 'What medications or treatments have you tried or been given?',
    hint: 'Only include what you remember or want to share.',
  },
  {
    id: 'previousTreatments',
    field: 'previous_treatments',
    section: 'Previous treatments',
    question: 'Have you had any earlier treatments or procedures you want to mention?',
    hint: 'Describe what you remember and any uncertainty about timing.',
  },
  {
    id: 'medicalHistory',
    field: 'existing_conditions',
    section: 'Reported medical history',
    question: 'Is there any medical history you feel is relevant?',
    hint: 'You can skip this if you prefer.',
  },
  {
    id: 'allergies',
    field: 'allergies',
    section: 'Allergies',
    question: 'Are there any allergies you would like to mention?',
    hint: "You can write \"I don't know\" or leave this blank.",
  },
  {
    id: 'consultations',
    field: 'relevant_events',
    section: 'Previous consultations',
    question: 'Have you spoken with or visited a health professional about this?',
    hint: 'Approximate timing and what you remember are enough.',
  },
  {
    id: 'dailyImpact',
    field: 'relevant_events',
    section: 'Impact on daily activities',
    question: 'Has this affected your daily activities or routines?',
    hint: 'Share only what feels useful to you.',
  },
  {
    id: 'additional',
    field: 'chief_concerns',
    section: 'Additional concerns',
    question: 'Is there anything else you would like a care professional to know?',
    hint: 'This is optional; your free-text narrative is always enough.',
  },
];

function isUncertainAnswer(answer) {
  return answer === "I don't know" || answer === "I'm unsure about when this began.";
}

function formatPreview(answers) {
  const sections = [];
  for (const prompt of PROMPTS) {
    const answer = answers[prompt.id]?.trim();
    if (!answer) continue;

    let section = sections.find((item) => item.title === prompt.section);
    if (!section) {
      section = { title: prompt.section, entries: [] };
      sections.push(section);
    }
    section.entries.push({ question: prompt.question, answer });
  }
  return sections;
}

export function buildPatientHistory(answers) {
  const history = {};
  for (const { id, field, question } of PROMPTS) {
    const answer = answers[id]?.trim();
    if (!answer) continue;
    (history[field] ??= []).push({
      prompt: question,
      answer,
      ...(answer === "I'm unsure about when this began." ? { temporal_precision: 'unknown' } : {}),
    });
  }
  const unknowns = PROMPTS.filter(({ id }) => isUncertainAnswer(answers[id]?.trim()));
  if (unknowns.length) history.missing_information = unknowns.map(({ question }) => question);
  return Object.keys(history).length ? history : null;
}

export function restoreHistoryAnswers(history) {
  return Object.fromEntries(PROMPTS.map(({ id, field, question }) => [
    id, history?.[field]?.find(({ prompt }) => prompt === question)?.answer || '',
  ]));
}

export default function GuidedHistoryIntake({ onAddToNarrative, answers, setAnswers }) {
  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState({});
  const [summaryAdded, setSummaryAdded] = useState(false);

  const prompt = PROMPTS[step];
  const previewSections = formatPreview(answers);
  const uncertainItems = PROMPTS.filter((item) => isUncertainAnswer(answers[item.id]?.trim()));
  const skippedItems = PROMPTS.filter((item) => skipped[item.id]);
  const hasPreview = previewSections.length > 0 || skippedItems.length > 0;

  const updateAnswer = (value) => {
    setAnswers((current) => ({ ...current, [prompt.id]: value }));
    setSkipped((current) => ({ ...current, [prompt.id]: false }));
    setSummaryAdded(false);
  };

  const advance = (skip = false) => {
    if (skip || !answers[prompt.id]?.trim()) {
      if (skip) {
        setAnswers((current) => ({ ...current, [prompt.id]: '' }));
      }
      setSkipped((current) => ({ ...current, [prompt.id]: true }));
      setSummaryAdded(false);
    }
    setStep((current) => Math.min(current + 1, PROMPTS.length));
  };

  const addSummary = () => {
    const text = previewSections
      .map(({ title, entries }) => `${title}\n${entries.map(({ question, answer }) => `- ${question}\n  ${answer}`).join('\n')}`)
      .join('\n\n');
    if (!text) return;
    onAddToNarrative(text);
    setSummaryAdded(true);
  };

  return (
    <details className="card mb-6">
      <summary className="cursor-pointer font-semibold text-sm text-[#172D46]">
        Optional guided prompts
        <span className="block text-xs font-normal text-[#5E7A91] mt-1">
          Take one prompt at a time, skip any question, or answer "I don't know".
        </span>
      </summary>

      <div className="mt-5 space-y-4">
        <div className="notice notice-muted flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#294D6B] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-xs text-[#5E7A91] m-0">
            Your answers are saved alongside your narrative when you save a draft or submit. You can also add a copy to the narrative text.
          </p>
        </div>

        {prompt ? (
          <section aria-labelledby="guided-prompt-question" aria-live="polite" className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 mb-3">
              <span className="text-[11px] font-mono text-[#5E7A91]">
                Optional prompt {step + 1} of {PROMPTS.length}
              </span>
              <span className="text-[11px] text-[#805C30] font-semibold">{prompt.section}</span>
            </div>
            <h3 id="guided-prompt-question" className="font-serif-clean text-base font-bold text-[#172D46]">
              {prompt.question}
            </h3>
            <p className="text-xs text-[#5E7A91] mt-1 mb-3">{prompt.hint}</p>
            <label htmlFor={`guided-answer-${prompt.id}`} className="sr-only">
              Optional response to: {prompt.question}
            </label>
            <textarea
              id={`guided-answer-${prompt.id}`}
              className="form-textarea"
              rows={3}
              value={answers[prompt.id] || ''}
              onChange={(event) => updateAnswer(event.target.value)}
              placeholder="Your words, approximate timing, or anything you remember..."
            />
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateAnswer("I don't know")}>
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                I don't know
              </button>
              {prompt.uncertainTiming && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateAnswer("I'm unsure about when this began.")}>
                  Timing is uncertain
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-[#E8E4DC]">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setStep((current) => Math.max(current - 1, 0))}
                disabled={step === 0}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back
              </button>
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => advance(true)}>
                  Skip
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => advance()}>
                  {step === PROMPTS.length - 1 ? 'Finish prompts' : 'Next'}
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-[#D8D2C6] bg-[#FCFBF9] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-serif-clean text-base font-bold text-[#172D46]">Optional prompts complete</h3>
                <p className="text-xs text-[#5E7A91] mt-1 mb-0">You can return to any question or leave the unanswered ones blank.</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep(PROMPTS.length - 1)}>
                Review answers
              </button>
            </div>
          </section>
        )}

        {hasPreview && step === PROMPTS.length && (
          <section aria-label="Structured history preview" className="rounded-2xl border border-[#D8D2C6] bg-[#F8F6F1] p-4 sm:p-5">
            <h3 className="font-serif-clean text-base font-bold text-[#172D46]">Structured history preview</h3>
            <p className="text-xs text-[#5E7A91] mt-1">
              Your answers will be saved as patient-reported details.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
              {previewSections.map((section) => (
                <div key={section.title} className="rounded-xl border border-[#D8D2C6] bg-white p-3">
                  <h4 className="text-xs font-semibold text-[#294D6B] mb-2">{section.title}</h4>
                  <ul className="space-y-2 m-0 pl-4 text-xs text-[#40566B]">
                    {section.entries.map((entry) => (
                      <li key={entry.question}>
                        <span className="font-medium">{entry.question}</span>
                        <span className="block whitespace-pre-wrap mt-0.5">{entry.answer}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {(uncertainItems.length > 0 || skippedItems.length > 0) && (
                <div className="rounded-xl border border-[#C5A77B]/60 bg-[#FAF6EF] p-3">
                  <h4 className="text-xs font-semibold text-[#805C30] mb-2">Missing or uncertain details</h4>
                  <ul className="space-y-1 m-0 pl-4 text-xs text-[#5B4727]">
                    {uncertainItems.map((item) => (
                      <li key={item.id}>{item.section}: {answers[item.id]}</li>
                    ))}
                    {skippedItems.map((item) => (
                      <li key={item.id}>Not answered in optional prompts: {item.section}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {previewSections.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm mt-4"
                onClick={addSummary}
                disabled={summaryAdded}
              >
                {summaryAdded ? 'Added to narrative text' : 'Add these responses to my narrative'}
              </button>
            )}
          </section>
        )}
      </div>
    </details>
  );
}
