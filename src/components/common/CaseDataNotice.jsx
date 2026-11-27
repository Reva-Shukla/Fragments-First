import React from 'react';

const SOURCE_LABELS = {
  statements: 'Submitted narratives',
  reconstructions: 'AI-assisted reconstruction',
  evidence: 'Supporting documents',
  claims: 'Patient-reported information items',
  verifications: 'Record comparison data',
  timeline: 'Patient history timeline',
  investigations: 'Legacy investigation data',
  details: 'Patient history details',
};

export const CaseDataNotice = ({ dataErrors = {}, sources }) => {
  const selectedSources = sources || Object.keys(SOURCE_LABELS);
  const errors = selectedSources
    .filter((source) => dataErrors[source])
    .map((source) => ({ source, message: dataErrors[source] }));

  if (errors.length === 0) return null;

  return (
    <div role="alert" className="notice notice-rose">
      <p className="font-semibold">Some patient history data could not be loaded:</p>
      <ul className="mt-1 list-disc pl-5 space-y-0.5">
        {errors.map(({ source, message }) => (
          <li key={source}>
            {SOURCE_LABELS[source] || source}: {message}
          </li>
        ))}
      </ul>
    </div>
  );
};
