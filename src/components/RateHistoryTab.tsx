import React, { useMemo, useState } from 'react';
import { Download, Edit3, FileText } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RateHistoryEntry, ShopSettings } from '../types';
import { formatDateDisplay, formatRs } from '../utils/calculations';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';

interface RateHistoryTabProps {
  rateHistory: RateHistoryEntry[];
  settings: ShopSettings;
  onOpenRateEditor: () => void;
}

export const RateHistoryTab: React.FC<RateHistoryTabProps> = ({
  rateHistory,
  settings,
  onOpenRateEditor,
}) => {
  const [exportingPdf, setExportingPdf] = useState(false);

  const sortedAsc = useMemo(
    () =>
      [...rateHistory]
        .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
        .map((r) => ({
          ...r,
          rate14k: r.rate14k ?? Math.round((r.rate22k || 0) * 0.64),
          rate9k: r.rate9k ?? Math.round((r.rate22k || 0) * 0.41),
          rateSilver925: r.rateSilver925 ?? Math.round((r.rateSilver || 0) * 1.22),
          dateLabel: formatDateDisplay(r.date),
        })),
    [rateHistory]
  );

  const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'Bullion_Rate_History',
      [
        'Date',
        '22K Gold (Rs/gm)',
        '18K Gold (Rs/gm)',
        '14K Gold (Rs/gm)',
        '9K Gold (Rs/gm)',
        'Silver (Rs/gm)',
        'Sterling 925 (Rs/gm)',
        'Updated By',
      ],
      sortedDesc.map((r) => [
        r.date,
        r.rate22k,
        r.rate18k,
        r.rate14k,
        r.rate9k,
        r.rateSilver,
        r.rateSilver925,
        r.updatedBy || 'Admin',
      ])
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'Bullion_Rate_History',
        title: 'BULLION RATE HISTORY (22K / 18K / 14K / 9K / SILVER / 925)',
        subtitle: `${sortedDesc.length} Recorded Market Dates`,
        settings,
        kpis: [
          { label: '22K Gold', value: `${formatRs(settings.defaultGold22kRate, false)}/gm` },
          { label: '18K Gold', value: `${formatRs(settings.defaultGold18kRate, false)}/gm` },
          { label: '14K Gold', value: `${formatRs(settings.defaultGold14kRate, false)}/gm` },
          { label: 'Silver / 925', value: `${formatRs(settings.defaultSilverRate, false)} / ${formatRs(settings.defaultSilver925Rate, false)}` },
        ],
        headers: ['Date', '22K', '18K', '14K', '9K', 'Silver', '925', 'By'],
        rows: sortedDesc.map((r) => [
          formatDateDisplay(r.date),
          formatRs(r.rate22k, false),
          formatRs(r.rate18k, false),
          formatRs(r.rate14k, false),
          formatRs(r.rate9k, false),
          formatRs(r.rateSilver, false),
          formatRs(r.rateSilver925, false),
          r.updatedBy || 'Admin',
        ]),
        rightAlignCols: [1, 2, 3, 4, 5, 6],
        orientation: 'landscape',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="luxury-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B132B]">
            Bullion Rate History
          </h1>
          <p className="text-xs text-[#6E6354]">
            Daily historical log of all 6 bullion rates synced to your Google Sheet RateHistory tab
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenRateEditor}
            className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-4 text-xs font-bold"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Update Today&apos;s Rates
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={sortedDesc.length === 0}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3.5 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-[#B8860B]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={sortedDesc.length === 0 || exportingPdf}
            className="btn-navy inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
            {exportingPdf ? 'Exporting...' : 'Export PDF'}
          </button>
        </div>
      </section>

      {/* Current Active 6 Bullion Rates */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: '22K Gold (916)', val: settings.defaultGold22kRate, accent: 'text-[#B8860B]' },
          { label: '18K Gold (750)', val: settings.defaultGold18kRate, accent: 'text-[#785106]' },
          { label: '14K Gold (585)', val: settings.defaultGold14kRate, accent: 'text-[#0B132B]' },
          { label: '9K Gold (375)', val: settings.defaultGold9kRate, accent: 'text-[#0B132B]' },
          { label: 'Silver (Fine)', val: settings.defaultSilverRate, accent: 'text-teal-800' },
          { label: 'Sterling Silver 925', val: settings.defaultSilver925Rate, accent: 'text-slate-700' },
        ].map((card) => (
          <div key={card.label} className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">{card.label}</div>
            <div className={`mt-1.5 font-mono text-xl font-extrabold tabular-nums ${card.accent}`}>
              ₹{Number(card.val || 0).toLocaleString('en-IN')}
              <span className="text-xs font-medium text-[#8A7E6E]">/gm</span>
            </div>
          </div>
        ))}
      </section>

      {/* Trend Chart */}
      <section className="luxury-card rounded-2xl p-5">
        <h2 className="font-display mb-4 text-lg font-bold text-[#0B132B]">
          Gold Purity &amp; Silver Movement (₹/gm)
        </h2>
        {sortedAsc.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-sm text-[#8A7E6E]">
            No daily rate history recorded yet. Click &quot;Update Today&apos;s Rates&quot; to log your first entry.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sortedAsc} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD1" vertical={false} />
                <XAxis
                  dataKey="dateLabel"
                  tick={{ fontSize: 11, fill: '#5C5346' }}
                  axisLine={{ stroke: '#E8DFD1' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="gold"
                  tick={{ fontSize: 11, fill: '#785106' }}
                  axisLine={false}
                  tickLine={false}
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `₹${Number(v).toLocaleString('en-IN')}`}
                />
                <YAxis
                  yAxisId="silver"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#0f766e' }}
                  axisLine={false}
                  tickLine={false}
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `₹${v}`}
                />
                <Tooltip
                  formatter={(val, name) => [
                    `₹${Number(val).toLocaleString('en-IN')}/gm`,
                    String(name),
                  ]}
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E8DFD1',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line yAxisId="gold" type="monotone" dataKey="rate22k" name="22K Gold" stroke="#B8860B" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line yAxisId="gold" type="monotone" dataKey="rate18k" name="18K Gold" stroke="#0B132B" strokeWidth={2} dot={{ r: 3 }} />
                <Line yAxisId="gold" type="monotone" dataKey="rate14k" name="14K Gold" stroke="#D97706" strokeWidth={1.8} dot={{ r: 2.5 }} />
                <Line yAxisId="gold" type="monotone" dataKey="rate9k" name="9K Gold" stroke="#64748b" strokeWidth={1.6} dot={{ r: 2.5 }} />
                <Line yAxisId="silver" type="monotone" dataKey="rateSilver" name="Silver (Right)" stroke="#0f766e" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 2.5 }} />
                <Line yAxisId="silver" type="monotone" dataKey="rateSilver925" name="925 Sterling (Right)" stroke="#0369a1" strokeWidth={1.8} strokeDasharray="2 2" dot={{ r: 2.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Complete 6-Metal Date-Wise Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        <div className="border-b border-[#E8DFD1] px-5 py-3.5">
          <h2 className="font-display text-lg font-bold text-[#0B132B]">
            Complete Date-Wise Bullion Log
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                <th className="py-3 pl-5 pr-3">Date</th>
                <th className="px-3 py-3 text-right">22K Gold</th>
                <th className="px-3 py-3 text-right">18K Gold</th>
                <th className="px-3 py-3 text-right">14K Gold</th>
                <th className="px-3 py-3 text-right">9K Gold</th>
                <th className="px-3 py-3 text-right">Silver</th>
                <th className="px-3 py-3 text-right">Sterling 925</th>
                <th className="py-3 pl-3 pr-5 text-right">Updated By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8DFD1]">
              {sortedDesc.map((entry) => (
                <tr key={entry.id || entry.date} className="hover:bg-[#FEF9EC]/60">
                  <td className="py-2.5 pl-5 pr-3 font-mono text-xs font-bold text-[#0B132B]">
                    {formatDateDisplay(entry.date)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold text-[#B8860B] tabular-nums">
                    ₹{Number(entry.rate22k).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0B132B] tabular-nums">
                    ₹{Number(entry.rate18k).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#4A433B] tabular-nums">
                    ₹{Number(entry.rate14k).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#6E6354] tabular-nums">
                    ₹{Number(entry.rate9k).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-teal-800 tabular-nums">
                    ₹{Number(entry.rateSilver).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-700 tabular-nums">
                    ₹{Number(entry.rateSilver925).toLocaleString('en-IN')}
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-right text-xs text-[#6E6354]">
                    {entry.updatedBy || 'Admin'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
