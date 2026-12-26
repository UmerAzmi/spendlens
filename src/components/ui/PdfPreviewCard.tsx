import React from 'react';
import { FileText } from 'lucide-react';
import type { PdfSnippet } from '../../types';

interface PdfPreviewCardProps {
  snippets: PdfSnippet[];
}

/**
 * Renders a crisp paper-style reconstructed preview of how each source PDF row looks,
 * including exact file name, page number, columns, and multi-line text.
 */
export const PdfPreviewCard: React.FC<PdfPreviewCardProps> = ({ snippets }) => {
  return (
    <div className="space-y-2.5">
      {snippets.map((sn, idx) => (
        <div
          key={`${sn.fileName}-${idx}`}
          className="rounded-xl overflow-hidden border border-slate-300 dark:border-slate-700 bg-white text-slate-900 shadow-xs"
        >
          {/* Paper header bar */}
          <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-600">
            <span className="flex items-center gap-1.5 truncate">
              <FileText className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate">{sn.fileName}</span>
            </span>
            <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-700 font-bold">
              {sn.page ? `Page ${sn.page}` : 'Row Preview'}
            </span>
          </div>

          {/* Format-specific table slice */}
          {sn.format === 'bank_table' || sn.format === 'generic_row' ? (
            <div className="overflow-x-auto touch-pan-x">
              <table className="w-full text-[10px] border-collapse">
                <thead>
                  <tr className="bg-slate-800 text-white text-left">
                    <th className="px-1.5 py-1 font-semibold whitespace-nowrap">Date</th>
                    <th className="px-1.5 py-1 font-semibold">Details</th>
                    <th className="px-1.5 py-1 font-semibold text-right whitespace-nowrap">Debit</th>
                    <th className="px-1.5 py-1 font-semibold text-right whitespace-nowrap">Credit</th>
                    {sn.balanceText && (
                      <th className="px-1.5 py-1 font-semibold text-right whitespace-nowrap">Bal</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  <tr className="align-top">
                    <td className="px-1.5 py-2 whitespace-nowrap font-mono border-r border-slate-200 text-slate-700">
                      {sn.dateText}
                    </td>
                    <td className="px-1.5 py-2 font-mono text-[9.5px] leading-snug border-r border-slate-200 text-slate-800 min-w-[120px] break-words">
                      {sn.lines.map((line, i) => (
                        <div key={i}>{line}</div>
                      ))}
                    </td>
                    <td className="px-1.5 py-2 text-right font-mono whitespace-nowrap border-r border-slate-200 text-rose-700 font-semibold">
                      {sn.debitText || '-'}
                    </td>
                    <td className="px-1.5 py-2 text-right font-mono whitespace-nowrap border-r border-slate-200 text-emerald-700 font-semibold">
                      {sn.creditText || '-'}
                    </td>
                    {sn.balanceText && (
                      <td className="px-1.5 py-2 text-right font-mono whitespace-nowrap text-slate-800">
                        {sn.balanceText}
                      </td>
                    )}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : sn.format === 'supermoney_row' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead>
                  <tr className="bg-slate-800 text-white text-left">
                    <th className="px-2 py-1 font-semibold">Name</th>
                    <th className="px-2 py-1 font-semibold whitespace-nowrap">Bank</th>
                    <th className="px-2 py-1 font-semibold text-right whitespace-nowrap">Amount</th>
                    <th className="px-2 py-1 font-semibold whitespace-nowrap">Date</th>
                    <th className="px-2 py-1 font-semibold whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="align-top">
                    <td className="px-2 py-2 border-r border-slate-200 font-medium text-slate-900">
                      {sn.lines.join(' ')}
                    </td>
                    <td className="px-2 py-2 border-r border-slate-200 whitespace-nowrap text-slate-700">
                      {sn.accountText || '-'}
                    </td>
                    <td className="px-2 py-2 border-r border-slate-200 text-right font-mono whitespace-nowrap font-semibold text-slate-900">
                      {sn.debitText ? `-${sn.debitText}` : sn.creditText || '-'}
                    </td>
                    <td className="px-2 py-2 border-r border-slate-200 whitespace-nowrap text-slate-700">
                      {sn.dateText}
                    </td>
                    <td
                      className={`px-2 py-2 whitespace-nowrap font-bold ${
                        (sn.statusText || '').toUpperCase().includes('FAIL')
                          ? 'text-rose-700'
                          : (sn.statusText || '').toUpperCase().includes('RESTOR')
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {sn.statusText || 'SUCCESS'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : sn.format === 'credit_card_row' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead>
                  <tr className="bg-slate-800 text-white text-left">
                    <th className="px-2 py-1 font-semibold whitespace-nowrap">Date</th>
                    <th className="px-2 py-1 font-semibold whitespace-nowrap">Mode</th>
                    <th className="px-2 py-1 font-semibold">Description</th>
                    <th className="px-2 py-1 font-semibold text-right whitespace-nowrap">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="align-top">
                    <td className="px-2 py-2 border-r border-slate-200 whitespace-nowrap text-slate-700">
                      {sn.dateText}
                    </td>
                    <td className="px-2 py-2 border-r border-slate-200 whitespace-nowrap text-slate-600">
                      {sn.modeText || '-'}
                    </td>
                    <td className="px-2 py-2 border-r border-slate-200 font-medium text-slate-900">
                      {sn.lines.join(' ')}
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-mono whitespace-nowrap font-bold ${
                        sn.creditText ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {sn.creditText ? `- ${sn.creditText}` : sn.debitText || '-'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-3 py-2.5 flex items-start justify-between gap-2.5 text-[10.5px]">
              <div className="text-slate-600 whitespace-nowrap font-mono text-[9.5px] pt-0.5">{sn.dateText}</div>
              <div className="flex-1 min-w-0 font-mono text-[10px] leading-relaxed text-slate-800 break-words">
                {sn.lines.map((line, i) => (
                  <div key={i} className={i === 0 ? 'font-bold text-slate-900' : 'text-slate-600'}>
                    {line}
                  </div>
                ))}
              </div>
              <div
                className={`font-mono font-bold whitespace-nowrap pt-0.5 ${
                  sn.creditText ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {sn.creditText ? `+${sn.creditText}` : sn.debitText}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
