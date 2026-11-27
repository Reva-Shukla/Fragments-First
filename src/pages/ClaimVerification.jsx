import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  FileCheck2,
  Filter,
  HelpCircle,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useCase } from '../context/CaseContext';
import { Badge } from '../components/common/Badge';
import { EthicalNoticeBanner } from '../components/common/EthicalNoticeBanner';
import { Modal } from '../components/common/Modal';
import { CaseDataNotice } from '../components/common/CaseDataNotice';

const STATUS_OPTIONS = [
  { value: 'SUPPORTED', label: 'No discrepancy recorded' },
  { value: 'CONTRADICTED', label: 'Record details differ' },
  { value: 'PARTIALLY SUPPORTED', label: 'Partial record match' },
  { value: 'UNVERIFIED', label: 'Not yet compared' },
  { value: 'NOT_EVALUATED', label: 'Not evaluated' },
];

function statusLabel(status) {
  return STATUS_OPTIONS.find((option) => option.value === status)?.label || 'Status not provided';
}

function statusIcon(status) {
  if (status === 'SUPPORTED') return <CheckCircle2 className="w-4 h-4 text-[#294D6B]" />;
  if (status === 'CONTRADICTED') return <XCircle className="w-4 h-4 text-[#9B2C2C]" />;
  if (status === 'PARTIALLY SUPPORTED') return <AlertCircle className="w-4 h-4 text-[#C5A77B]" />;
  return <HelpCircle className="w-4 h-4 text-[#8FAFC4]" />;
}

export const ClaimVerification = () => {
  const { currentCase, updateClaimStatus } = useCase();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [editingItem, setEditingItem] = useState(null);
  const [newStatus, setNewStatus] = useState('SUPPORTED');
  const [newNotes, setNewNotes] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [saveError, setSaveError] = useState('');
  const informationItems = Array.isArray(currentCase.claims) ? currentCase.claims : [];

  const filteredItems = informationItems.filter((item) => {
    const query = searchTerm.toLowerCase();
    const matchesSearch = [
      item.id,
      item.claimText,
      item.category,
      item.explanation,
      item.missingInformation,
    ].some((value) => String(value || '').toLowerCase().includes(query));
    return matchesSearch && (statusFilter === 'ALL' || item.status === statusFilter);
  });

  const handleOpenReview = (item) => {
    if (!item.verificationId) return;
    setEditingItem(item);
    setNewStatus(item.status);
    setNewNotes(item.reviewerNotes || '');
    setSaveError('');
  };

  const handleSaveReview = async (event) => {
    event.preventDefault();
    if (!editingItem || savingReview) return;

    setSavingReview(true);
    setSaveError('');
    try {
      await updateClaimStatus(editingItem.id, newStatus, newNotes);
      setEditingItem(null);
    } catch (error) {
      setSaveError(error.response?.data?.detail || error.message || 'Could not save this review.');
    } finally {
      setSavingReview(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <header>
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
            Information Consistency
          </h1>
          <span className="px-2.5 py-0.5 rounded-full bg-[#EAF1F7] border border-[#294D6B]/30 text-[#294D6B] font-mono text-[10px] font-semibold">
            RECORD COMPARISON
          </span>
        </div>
        <p className="text-xs text-[#5E7A91] mt-1">
          Patient history: <span className="text-[#294D6B] font-mono font-medium">{currentCase.displayId || currentCase.id}</span>
          {' '}· Review missing details and record differences returned by available data. This does not assess patient credibility, diagnose conditions, or recommend treatment.
        </p>
      </header>

      <CaseDataNotice dataErrors={currentCase.dataErrors} sources={['claims', 'verifications']} />
      <EthicalNoticeBanner clinical />

      <section className="bg-white/90 border border-[#D8D2C6] rounded-2xl p-4 sm:p-5 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="md:col-span-2 relative">
            <span className="sr-only">Search information consistency items</span>
            <Search className="w-4 h-4 text-[#8FAFC4] absolute left-3 top-2.5" aria-hidden="true" />
            <input
              type="search"
              placeholder="Search patient-reported details, record IDs, or clarification notes"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              className="w-full bg-white border border-[#D8D2C6] rounded-xl pl-9 pr-3 py-2 text-xs text-[#172D46] placeholder-[#8FAFC4] focus:outline-hidden focus:border-[#294D6B] transition-all"
            />
          </label>
          <label className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#8FAFC4]" aria-hidden="true" />
            <span className="sr-only">Filter by comparison status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full bg-white border border-[#D8D2C6] rounded-xl px-3 py-2 text-xs text-[#172D46] focus:outline-hidden focus:border-[#294D6B] transition-all"
            >
              <option value="ALL">All comparison statuses</option>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-3 pt-3 border-t border-[#E8E4DC] text-[11px] text-[#5E7A91] font-mono">
          Showing {filteredItems.length} of {informationItems.length} information items
        </p>
      </section>

      <section aria-label="Patient-reported information and record comparisons" className="space-y-4">
        {filteredItems.length === 0 ? (
          <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-2xl p-10 text-center text-[#5E7A91] text-xs">
            <FileCheck2 className="w-8 h-8 text-[#8FAFC4] mx-auto mb-2 opacity-60" />
            <h2 className="font-serif-clean text-base font-bold text-[#172D46]">No Information Items Returned</h2>
            <p className="mt-1">
              No patient-reported details or record comparison items matched this view. This does not indicate that no clarification is needed.
            </p>
          </div>
        ) : filteredItems.map((item) => (
          <article
            key={item.id}
            className="bg-[#FCFBF9] border border-[#D8D2C6] hover:border-[#294D6B] rounded-2xl p-5 sm:p-6 shadow-sm transition-all"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-[#D8D2C6]/70 mb-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-bold text-xs text-[#294D6B] px-2.5 py-0.5 rounded-lg bg-[#EAF1F7] border border-[#294D6B]/30">
                  {item.id}
                </span>
                <span className="text-xs text-[#5E7A91]">{item.category || 'Information item'}</span>
              </div>
              <Badge variant={item.status} size="md">
                {statusIcon(item.status)}
                <span>{statusLabel(item.status)}</span>
              </Badge>
            </div>

            <div className="text-xs font-medium text-[#172D46] bg-white p-3.5 rounded-xl border border-[#D8D2C6] leading-relaxed font-reading">
              <span className="block text-[10px] font-mono text-[#5E7A91] uppercase mb-1">Patient-reported information</span>
              &ldquo;{item.claimText || 'Not provided'}&rdquo;
            </div>

            <div className="mt-3">
              <span className="text-[10px] font-mono text-[#294D6B] uppercase tracking-wider block mb-1 font-semibold">
                Record comparison note
              </span>
              <p className="text-xs text-[#233B54] leading-relaxed bg-[#F5F2EB]/60 p-3.5 rounded-xl border border-[#D8D2C6]">
                {item.explanation || 'No record comparison note was returned.'}
              </p>
              {item.reviewerNotes && (
                <p className="text-xs text-[#233B54] leading-relaxed mt-2">
                  Professional note: {item.reviewerNotes}
                </p>
              )}
            </div>

            {item.missingInformation && (
              <div className="mt-3 p-3 rounded-xl bg-[#FAF6EF] border border-[#C5A77B]/50 text-xs text-[#8E6E3C] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold block font-mono text-[10px] uppercase">Clarification details</span>
                  <p className="mt-0.5 text-[#5B4727] text-[11px] leading-relaxed">{item.missingInformation}</p>
                </div>
              </div>
            )}

            <div className="mt-4 pt-3 border-t border-[#D8D2C6]/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2 flex-wrap">
                <span className="text-[10px] font-mono text-[#5E7A91]">SUPPORTING RECORDS:</span>
                {(item.corroboratingEvidenceIds || []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {item.corroboratingEvidenceIds.map((recordId) => (
                      <span key={recordId} className="px-2 py-0.5 bg-[#EAF1F7] text-[#294D6B] border border-[#294D6B]/30 rounded-md text-[10px] font-mono">
                        {recordId}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-[11px] text-[#8FAFC4] italic">None linked in the returned data</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleOpenReview(item)}
                disabled={!item.verificationId}
                title={!item.verificationId ? 'No saved record comparison is available to review.' : undefined}
                className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#EAF1F7] disabled:opacity-50 disabled:cursor-not-allowed text-[#294D6B] text-xs font-medium border border-[#D8D2C6] hover:border-[#294D6B] flex items-center gap-1.5 transition-all self-start sm:self-auto"
              >
                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                {item.verificationId ? 'Review Record Comparison' : 'No Saved Comparison'}
              </button>
            </div>
          </article>
        ))}
      </section>

      {editingItem && (
        <Modal
          isOpen={Boolean(editingItem)}
          onClose={() => !savingReview && setEditingItem(null)}
          title={`Review Record Comparison: ${editingItem.id}`}
          subtitle="The saved record changes only after the backend confirms this review."
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleSaveReview} className="space-y-4 text-xs">
            {saveError && <div role="alert" className="notice notice-rose">{saveError}</div>}
            <div className="p-3.5 bg-white rounded-xl border border-[#D8D2C6]">
              <span className="text-[10px] font-mono text-[#294D6B] block mb-1 font-semibold">PATIENT-REPORTED INFORMATION</span>
              <p className="text-[#172D46] font-medium font-reading">&ldquo;{editingItem.claimText}&rdquo;</p>
            </div>
            <div>
              <label htmlFor="record-comparison-status" className="block text-[#172D46] font-semibold mb-1">Record comparison</label>
              <select
                id="record-comparison-status"
                value={newStatus}
                onChange={(event) => setNewStatus(event.target.value)}
                className="w-full bg-white border border-[#D8D2C6] rounded-xl px-3 py-2 text-[#172D46] focus:outline-hidden focus:border-[#294D6B]"
              >
                {STATUS_OPTIONS.filter((option) => option.value !== 'NOT_EVALUATED').map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="record-comparison-notes" className="block text-[#172D46] font-semibold mb-1">Record comparison notes</label>
              <textarea
                id="record-comparison-notes"
                rows={4}
                required
                value={newNotes}
                onChange={(event) => setNewNotes(event.target.value)}
                className="w-full bg-white border border-[#D8D2C6] rounded-xl px-3 py-2 text-[#172D46] focus:outline-hidden focus:border-[#294D6B] leading-relaxed"
                placeholder="Describe the information available for comparison. Do not infer credibility or clinical significance."
              />
            </div>
            <div className="p-3 rounded-xl bg-[#FAF6EF] border border-[#C5A77B]/50 text-[11px] text-[#8E6E3C] flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 text-[#C5A77B]" />
              <span>Use only information available in the records. Do not infer patient credibility or clinical significance.</span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => !savingReview && setEditingItem(null)}
                disabled={savingReview}
                className="px-3.5 py-1.5 bg-white text-[#5E7A91] hover:text-[#172D46] rounded-xl border border-[#D8D2C6]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingReview}
                className="px-4 py-2 bg-[#294D6B] hover:bg-[#172D46] disabled:opacity-50 text-white font-medium rounded-xl"
              >
                {savingReview ? 'Saving review…' : 'Save Review'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
