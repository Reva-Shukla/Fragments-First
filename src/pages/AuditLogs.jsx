import React, { useState } from 'react';
import { 
  Search, 
  Filter, 
  Download, 
  FileText
} from 'lucide-react';
import { useCase } from '../context/CaseContext';

export const AuditLogs = () => {
  const { auditLogs, auditLogsError, refreshAll } = useCase();

  const [searchTerm, setSearchTerm] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');

  const filteredLogs = auditLogs.filter((log) => {
    const matchesSearch = 
      String(log.id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.user || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.details || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(log.caseId || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesAction = actionFilter === 'ALL' || log.actionType === actionFilter;

    return matchesSearch && matchesAction;
  });

  const handleExportCSV = () => {
    const headers = ['Log ID', 'Timestamp', 'Target', 'Action Type', 'User', 'Role', 'IP Address', 'Details'];
    const rows = filteredLogs.map(l => [
      l.id,
      l.timestamp,
      l.caseId,
      l.actionType,
      l.user,
      l.role,
      l.ipAddress,
      `"${l.details.replace(/"/g, '""')}"`
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `PATIENT-HISTORY-ACCESS-LOGS-${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-serif-clean text-2xl font-bold text-[#172D46] tracking-tight">Access &amp; Audit Logs</h1>
            <span className="px-2.5 py-0.5 rounded-full bg-[#EAF1F7] border border-[#294D6B]/30 text-[#294D6B] font-mono text-[10px] font-semibold">
              Backend Records
            </span>
          </div>
          <p className="text-xs text-[#5E7A91] mt-1">
            Access and audit entries returned by the API. Cryptographic integrity status is not provided.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={refreshAll}
            className="px-3.5 py-1.5 bg-white hover:bg-[#EAF1F7] text-[#294D6B] text-xs font-medium rounded-xl border border-[#D8D2C6] flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#294D6B]" />
            <span>Refresh Records</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="px-4 py-1.5 bg-[#294D6B] hover:bg-[#172D46] text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Access Logs</span>
          </button>
        </div>
      </div>

      {auditLogsError && (
        <div role="alert" className="notice notice-rose">{auditLogsError}</div>
      )}

      {/* Search and Filters */}
      <div className="bg-[#FCFBF9] border border-[#D8D2C6] rounded-2xl p-5 shadow-xs space-y-3 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#C5A77B]/40 to-transparent" />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8FAFC4] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by actor, details, or record ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white border border-[#D8D2C6] rounded-xl pl-9 pr-3 py-2 text-xs text-[#172D46] placeholder-[#8FAFC4] focus:outline-hidden focus:border-[#294D6B] transition-all font-mono shadow-xs"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#8FAFC4]" />
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full bg-white border border-[#D8D2C6] rounded-xl px-3 py-2 text-xs text-[#172D46] focus:outline-hidden focus:border-[#294D6B] transition-all font-mono shadow-xs"
            >
              <option value="ALL">All Action Categories</option>
              {Array.from(new Set(auditLogs.map((log) => log.actionType).filter(Boolean))).map((action) => (
                <option key={action} value={action}>{action}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#5E7A91] font-mono pt-1">
          <span>SHOWING {filteredLogs.length} OF {auditLogs.length} AUDIT RECORDS</span>
          <span className="text-[#294D6B] font-semibold">INTEGRITY STATUS: NOT PROVIDED</span>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white border border-[#D8D2C6] rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F2EB] text-[#5E7A91] font-mono text-[10px] uppercase border-b border-[#D8D2C6]">
              <tr>
                <th className="py-3 px-4">Record ID</th>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action Type</th>
                <th className="py-3 px-4">Professional Actor</th>
                <th className="py-3 px-4">Action Narrative</th>
                <th className="py-3 px-4 text-right">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D8D2C6]/60 font-mono">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#5E7A91] font-sans">
                    {auditLogsError ? 'Access and audit records are unavailable.' : 'No records match the current filter or search criteria.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAF9F5] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#172D46]">{log.id}</div>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-[#172D46]">
                        <div>{log.timestamp ? new Date(log.timestamp).toLocaleString() : 'Not provided'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border text-[#294D6B] bg-[#EAF1F7] border-[#294D6B]/30">
                          {log.actionType}
                        </span>
                        <div className="text-[10px] text-[#5E7A91] mt-1">Scope: {log.caseId}</div>
                      </td>
                      <td className="py-3 px-4 font-sans">
                        <div className="font-bold text-[#172D46] text-xs">{log.user}</div>
                        <div className="text-[10px] text-[#294D6B] font-mono font-medium">{log.role}</div>
                      </td>
                      <td className="py-3 px-4 font-sans text-[#233B54] max-w-md">
                        <p className="line-clamp-2 leading-relaxed text-xs font-reading">
                          {log.details}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="text-[10px] text-[#5E7A91] font-mono font-medium">
                          {log.ipAddress || 'Not provided'}
                        </span>
                      </td>
                    </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
