import React, { useState } from 'react';
import { 
  Search, 
  Upload, 
  FileText,
  Filter
} from 'lucide-react';
import { useCase } from '../context/CaseContext';
import { Modal } from '../components/common/Modal';
import { evidenceApi } from '../api/client';

export const EvidenceExplorer = () => {
  const { currentCase, refreshAll } = useCase();

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [selectedEvidence, setSelectedEvidence] = useState(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);

  const [uploadTitle, setUploadTitle] = useState('');

  const evidenceList = currentCase.evidence || [];

  const filteredEvidence = evidenceList.filter((item) => {
    const matchesSearch = 
      String(item.id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(item.title || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(item.source || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(item.summary || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesType = typeFilter === 'ALL' || item.sourceType === typeFilter;

    return matchesSearch && matchesType;
  });

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) {
      setUploadError('Please select a file to upload.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      await evidenceApi.upload(currentCase.id, uploadFile, uploadTitle || uploadFile.name);
      setIsUploadModalOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      if (refreshAll) refreshAll();
    } catch (err) {
      setUploadError(err.response?.data?.detail || err.message || 'Failed to upload evidence.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-serif-clean text-2xl sm:text-3xl font-bold text-[#172D46] tracking-tight">
              Supporting Evidence &amp; Clinical Records Explorer
            </h1>
            <span className="px-2.5 py-0.5 rounded-full bg-[#EAF1F7] border border-[#8FAFC4]/60 text-[#294D6B] font-mono text-[10px] font-bold shadow-2xs">
              EVIDENTIARY VAULT
            </span>
          </div>
          <p className="text-xs text-[#5E7A91] mt-1 font-sans">
            Case Ref: <span className="text-[#294D6B] font-mono font-semibold">{currentCase.id}</span> • Record details shown are limited to data returned by the backend.
          </p>
        </div>

        <button
          onClick={() => setIsUploadModalOpen(true)}
          className="px-4 py-2 bg-[#294D6B] hover:bg-[#172D46] text-[#E8E4DC] text-xs font-semibold rounded-xl flex items-center gap-2 shadow-[0_2px_10px_rgba(41,77,107,0.25)] hover:shadow-[0_4px_16px_rgba(23,45,70,0.35)] transition-all self-start md:self-auto font-sans"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Supporting Record</span>
        </button>
      </div>

      {/* Search and Filters */}
      <div className="bg-white/90 backdrop-blur-md border border-[#D8D2C6] rounded-2xl p-5 shadow-[0_4px_20px_rgba(23,45,70,0.05)] space-y-3 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#C5A77B]/40 to-transparent" />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8FAFC4] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search records by ID, title, source, or extracted text..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl pl-9 pr-3 py-2 text-xs text-[#172D46] placeholder-[#8FAFC4] focus:outline-hidden focus:border-[#294D6B] focus:ring-1 focus:ring-[#294D6B]/30 transition-all font-mono"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#8FAFC4]" />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl px-3 py-2 text-xs text-[#172D46] focus:outline-hidden focus:border-[#294D6B] focus:ring-1 focus:ring-[#294D6B]/30 transition-all font-sans font-medium"
            >
              <option value="ALL">All Record Types</option>
              {Array.from(new Set(evidenceList.map((item) => item.sourceType).filter(Boolean))).map((sourceType) => (
                <option key={sourceType} value={sourceType}>{sourceType}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#5E7A91] font-mono pt-1 border-t border-[#E8E4DC]">
          <span>SHOWING {filteredEvidence.length} OF {evidenceList.length} RECORDS</span>
          <span className="text-[#294D6B] font-bold">INTEGRITY DETAILS SHOWN WHEN PROVIDED</span>
        </div>
      </div>

      {/* Evidence Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredEvidence.length === 0 ? (
          <p className="col-span-full p-8 text-center text-xs text-[#5E7A91]">
            {evidenceList.length === 0
              ? 'No supporting records were returned for this case.'
              : 'No records match the current search or filter.'}
          </p>
        ) : filteredEvidence.map((item) => {
          return (
            <div
              key={item.id}
              className="bg-[#FCFBF9] border border-[#D8D2C6] hover:border-[#294D6B] rounded-2xl p-5 shadow-[0_4px_20px_rgba(23,45,70,0.05)] hover:shadow-[0_8px_30px_rgba(23,45,70,0.1)] transition-all flex flex-col justify-between group relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#C5A77B]/40 to-transparent group-hover:via-[#C5A77B]/80 transition-all" />

              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2.5 rounded-xl bg-[#EAF1F7] border border-[#8FAFC4]/50 text-[#294D6B] group-hover:scale-105 transition-all shadow-2xs">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-mono font-bold text-xs text-[#294D6B] block">{item.id}</span>
                      <span className="text-[10px] text-[#5E7A91] font-sans">{item.fileType} • {item.fileSize}</span>
                    </div>
                  </div>
                </div>

                <h3 className="font-serif-clean text-sm font-bold text-[#172D46] line-clamp-1 mt-1 group-hover:text-[#294D6B] transition-colors">
                  {item.title}
                </h3>
                <p className="text-[11px] text-[#5E7A91] mt-0.5 font-sans font-medium">{item.source}</p>

                <p className="text-xs text-[#233B54] mt-2.5 line-clamp-2 leading-relaxed bg-[#F8F6F1] p-2.5 rounded-xl border border-[#E0D9CD] font-sans">
                  {item.summary}
                </p>

                <div className="mt-3.5 space-y-1 text-[11px] font-mono border-t border-[#E8E4DC] pt-2.5">
                  <div className="flex items-center justify-between text-[#5E7A91]">
                    <span className="text-[10px] font-semibold text-[#8FAFC4]">ACQUISITION:</span>
                    <span className="text-[#172D46]">{item.timestamp}</span>
                  </div>
                  <div className="flex items-center justify-between text-[#5E7A91]">
                    <span className="text-[10px] font-semibold text-[#8FAFC4]">CLOCK DRIFT:</span>
                    <span className="text-[#9B2C2C] font-bold">{item.clockDrift || 'Not provided'}</span>
                  </div>
                </div>

                <div className="mt-3">
                  <span className="text-[10px] font-mono text-[#8FAFC4] block mb-1 font-semibold">LINKS TO CLAIMS:</span>
                  <div className="flex flex-wrap gap-1">
                    {(item.linkedClaims || []).length > 0 ? (
                      (item.linkedClaims || []).map((claimId) => (
                        <span
                          key={claimId}
                          className="px-2 py-0.5 bg-[#EAF1F7] text-[#294D6B] border border-[#8FAFC4]/60 rounded-md text-[10px] font-mono font-bold shadow-2xs"
                        >
                          {claimId}
                        </span>
                      ))
                    ) : (
                      <span className="text-[10px] text-[#8FAFC4] italic font-sans">General case record</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#E8E4DC] flex items-center justify-between">
                <span className="text-[10px] text-[#5E7A91] font-mono truncate max-w-[140px]" title={item.hash || 'Not provided'}>
                  SHA-256: {item.hash ? `${item.hash.slice(0, 8)}...` : 'Not provided'}
                </span>
                <button
                  onClick={() => setSelectedEvidence(item)}
                  className="px-3 py-1.5 bg-white hover:bg-[#F8F6F1] text-[#294D6B] text-xs font-semibold rounded-xl border border-[#D8D2C6] hover:border-[#294D6B] transition-all shadow-2xs font-sans"
                >
                  Examine Item
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Examine Evidence Modal */}
      {selectedEvidence && (
        <Modal
          isOpen={!!selectedEvidence}
          onClose={() => setSelectedEvidence(null)}
          title={`Evidentiary Inspection: ${selectedEvidence.id}`}
          subtitle={`${selectedEvidence.source} • ${selectedEvidence.sourceType}`}
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4 text-xs">
            <div className="p-4 bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl">
              <h4 className="font-serif-clean text-base font-bold text-[#172D46]">{selectedEvidence.title}</h4>
              <p className="text-xs text-[#233B54] mt-1 leading-relaxed font-sans">{selectedEvidence.summary}</p>
            </div>

            <div className="p-6 bg-[#172D46] border border-[#294D6B] rounded-2xl flex flex-col items-center justify-center text-center py-8 text-[#E8E4DC] shadow-inner">
              <FileText className="w-10 h-10 text-[#8FAFC4] mb-2" />
              <span className="font-serif-clean font-bold text-base text-[#E8E4DC]">Preview unavailable</span>
              <span className="text-[11px] text-[#8FAFC4] font-mono mt-0.5">
                This interface does not provide playback for uploaded files.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-[11px]">
              <div className="p-3.5 bg-white border border-[#D8D2C6] rounded-xl shadow-2xs">
                <div className="flex items-center gap-1.5 text-[#5E7A91] text-[10px] mb-1 font-semibold">
                  <span>SHA-256 HASH</span>
                </div>
                <div className="text-[#294D6B] break-all select-all font-bold">{selectedEvidence.hash || 'Not provided'}</div>
              </div>

              <div className="p-3.5 bg-white border border-[#D8D2C6] rounded-xl shadow-2xs">
                <div className="flex items-center gap-1.5 text-[#5E7A91] text-[10px] mb-1 font-semibold">
                  <span>Clock drift</span>
                </div>
                <div className="text-[#9B2C2C] font-bold">{selectedEvidence.clockDrift || 'Not provided'}</div>
              </div>
            </div>

            <div className="p-4 bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl">
              <span className="text-[10px] font-mono text-[#294D6B] uppercase tracking-wider block mb-2 font-bold">
                Chain of Custody Ledger
              </span>
              <div className="space-y-2">
                {(selectedEvidence.chainOfCustody || []).length === 0 ? (
                  <p className="text-[11px] text-[#5E7A91]">Chain-of-custody details are not provided.</p>
                ) : (selectedEvidence.chainOfCustody || []).map((log, i) => (
                  <div key={i} className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-[#D8D2C6] text-[11px] shadow-2xs">
                    <div>
                      <span className="font-semibold text-[#172D46]">{log.action}</span>
                      <div className="text-[#5E7A91] text-[10px]">Actor: {log.actor}</div>
                    </div>
                    <span className="font-mono text-[#5E7A91]">{log.date}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Upload Modal */}
      {isUploadModalOpen && (
        <Modal
          isOpen={isUploadModalOpen}
          onClose={() => setIsUploadModalOpen(false)}
          title="Upload Supporting Record"
          subtitle="Only the file and title are stored by the current API."
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleUpload} className="space-y-4 text-xs font-sans">
            {uploadError && (
              <div className="p-3 bg-[#FAF0F0] border border-[#D8C6C6] rounded-xl text-[#8E3C3C] text-xs">
                {uploadError}
              </div>
            )}

            <div>
              <label className="block text-[#172D46] font-semibold mb-1">Evidence Title</label>
              <input
                type="text"
                required
                placeholder="Record title"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                className="w-full bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl px-3 py-2 text-[#172D46] focus:outline-hidden focus:border-[#294D6B]"
              />
            </div>

            <div>
              <label className="block text-[#172D46] font-semibold mb-1">Documentary / Physical File</label>
              <input
                type="file"
                required
                onChange={(e) => setUploadFile(e.target.files[0])}
                className="w-full bg-[#F8F6F1] border border-[#D8D2C6] rounded-xl px-3 py-2 text-[#172D46] focus:outline-hidden focus:border-[#294D6B]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="px-3.5 py-1.5 bg-white text-[#5E7A91] hover:text-[#172D46] rounded-xl border border-[#D8D2C6]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="px-4 py-1.5 bg-[#294D6B] hover:bg-[#172D46] disabled:opacity-50 text-[#E8E4DC] font-semibold rounded-xl shadow-xs"
              >
                {uploading ? 'Ingesting Record...' : 'Ingest Record'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
