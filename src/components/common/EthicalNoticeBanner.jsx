import React, { useState } from 'react';
import { ShieldCheck, X, Sparkles } from 'lucide-react';

export const EthicalNoticeBanner = ({ compact = false, clinical = false }) => {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  if (compact) {
    return (
      <div className="flex items-center justify-between px-3.5 py-2 bg-white/90 backdrop-blur-md border border-[#D8D2C6] text-xs text-[#172D46] rounded-xl shadow-xs">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#294D6B] shrink-0" aria-hidden="true" />
          <span className="font-sans text-xs">
            {clinical ? (
              <>
                <strong className="text-[#294D6B] font-semibold">Clinical Documentation Safeguard:</strong> AI-assisted reconstruction is a drafting aid, not a diagnosis or treatment decision. Patient approval is not clinical verification.
              </>
            ) : (
              <>
                <strong className="text-[#294D6B] font-semibold">Patient History Documentation:</strong> AI-assisted organization supports communication; it does not diagnose, make treatment decisions, or assess credibility.
              </>
            )}
          </span>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="text-[#5E7A91] hover:text-[#172D46] ml-3 transition-colors"
          type="button"
          aria-label="Dismiss documentation notice"
          title="Dismiss banner"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-white/90 via-[#F8F6F1]/90 to-white/90 backdrop-blur-md border border-[#D8D2C6] p-5 my-4 shadow-[0_4px_24px_rgba(23,45,70,0.05)] group transition-all">
      {/* Radiant Ambient Accents */}
      <div className="pointer-events-none absolute -top-12 -right-12 w-48 h-48 rounded-full bg-[#C5A77B]/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-12 -left-12 w-48 h-48 rounded-full bg-[#8FAFC4]/15 blur-3xl" />

      {/* Antique Gold to Steel Blue Top Edge Line */}
      <div className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-[#294D6B] via-[#C5A77B] to-[#294D6B]" />

      <div className="relative z-10 flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          {/* Steel Blue Shield with Antique Gold Border */}
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#EAF1F7] to-[#FAF6EF] border border-[#D8D2C6] flex items-center justify-center text-[#294D6B] shadow-[0_2px_10px_rgba(23,45,70,0.08)] shrink-0 mt-0.5">
            <ShieldCheck className="w-5 h-5 text-[#294D6B]" aria-hidden="true" />
          </div>

          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-serif-clean text-base font-bold tracking-wide uppercase text-[#172D46] flex items-center gap-1.5">
                {clinical ? (
                  <>
                    <span>Clinical Documentation</span>
                    <span className="text-[#294D6B]">Safeguard</span>
                  </>
                ) : (
                  <>
                    <span>Patient History</span>
                    <span className="text-[#294D6B]">Documentation Safeguard</span>
                  </>
                )}
              </span>
              <Sparkles className="w-4 h-4 text-[#C5A77B]" aria-hidden="true" />
            </div>
            <p className="font-sans text-xs text-[#5E7A91] mt-1.5 leading-relaxed">
              {clinical ? (
                <>
                  AI-assisted reconstruction may organize a patient-reported narrative and return notes about unclear or missing information.
                  <span className="text-[#172D46] font-semibold"> It does not determine credibility, diagnose conditions, make treatment decisions, or clinically verify patient-approved content.</span> Clinical interpretation and decisions remain with qualified professionals.
                </>
              ) : (
                <>
                  AI-assisted organization helps communicate patient-reported histories.
                  <span className="text-[#172D46] font-semibold"> It does not diagnose, make treatment decisions, or assess credibility.</span> Clinical interpretation and decisions remain with qualified professionals.
                </>
              )}
            </p>
          </div>
        </div>

        <button
          onClick={() => setDismissed(true)}
          className="text-[#5E7A91] hover:text-[#172D46] p-1.5 rounded-lg hover:bg-white/90 border border-transparent hover:border-[#D8D2C6] transition-all shrink-0"
          aria-label="Dismiss"
          title="Dismiss banner"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
