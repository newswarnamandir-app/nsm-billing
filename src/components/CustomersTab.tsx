import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cake,
  CheckCircle2,
  Download,
  FileText,
  MessageCircle,
  Search,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Customer, Invoice, ShopSettings } from '../types';
import {
  buildCustomerWishWhatsAppUrl,
  formatDateDisplay,
  formatINR,
  formatRs,
  getDaysUntilMonthDay,
  maskAadhaar,
  sanitizeIndianMobile,
} from '../utils/calculations';
import {
  downloadCustomersSampleCsv,
  ParsedCustomersImportResult,
  parseCustomersCsv,
} from '../utils/csvImport';
import { exportSummaryReportPdf } from '../utils/exportUtils';
import { exportCustomersCSV } from '../utils/storage';

interface CustomersTabProps {
  customers: Customer[];
  bills: Invoice[];
  settings: ShopSettings;
  isAdmin: boolean;
  initialSearch?: string;
  searchTrigger?: number;
  onBulkImportCustomers: (imported: Customer[]) => Promise<void>;
  onOpenCustomerStatement: (customerInvoices: Invoice[]) => void;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

type CustomerFilter = 'ALL' | 'UPCOMING_DATES' | 'WITH_DUE';

export const CustomersTab: React.FC<CustomersTabProps> = ({
  customers,
  bills,
  settings,
  isAdmin,
  initialSearch,
  searchTrigger,
  onBulkImportCustomers,
  onOpenCustomerStatement,
  onNotify,
}) => {
  const [search, setSearch] = useState(initialSearch || '');
  const [filter, setFilter] = useState<CustomerFilter>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (searchTrigger && searchTrigger > 0 && initialSearch !== undefined) {
      setSearch(initialSearch);
      setFilter('ALL');
    }
  }, [initialSearch, searchTrigger]);

  // Bulk Import Customers CSV Modal State
  const [importOpen, setImportOpen] = useState(false);
  const [csvFileName, setCsvFileName] = useState('');
  const [parsedResult, setParsedResult] = useState<ParsedCustomersImportResult | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleOpenImport = () => {
    setCsvFileName('');
    setParsedResult(null);
    setImportOpen(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseCustomersCsv(text, customers, settings.shopPrefix);
      setParsedResult(parsed);
    } catch {
      onNotify?.('Could not read the selected CSV file.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!parsedResult || parsedResult.customers.length === 0) return;
    setImporting(true);
    await onBulkImportCustomers(parsedResult.customers);
    setImporting(false);
    setImportOpen(false);
    setParsedResult(null);
    setCsvFileName('');
  };

  const getUpcomingOccasion = (
    c: Customer
  ): { occasion: 'Birthday' | 'Anniversary'; daysAway: number } | null => {
    const dobDays = getDaysUntilMonthDay(c.dob);
    const annDays = getDaysUntilMonthDay(c.anniversary);

    const candidates: { occasion: 'Birthday' | 'Anniversary'; daysAway: number }[] = [];
    if (dobDays !== null && dobDays <= 30) {
      candidates.push({ occasion: 'Birthday', daysAway: dobDays });
    }
    if (annDays !== null && annDays <= 30) {
      candidates.push({ occasion: 'Anniversary', daysAway: annDays });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.daysAway - b.daysAway);
    return candidates[0];
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filter === 'UPCOMING_DATES' && !getUpcomingOccasion(c)) return false;
      if (filter === 'WITH_DUE' && (Number(c.totalDue) || 0) <= 0.01) return false;
      if (!q) return true;
      return (
        c.customerId.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        (c.pan || '').toLowerCase().includes(q) ||
        (c.aadhaar || '').toLowerCase().includes(q)
      );
    });
  }, [customers, search, filter]);

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const totalSpent = filtered.reduce((s, c) => s + (Number(c.totalSpent) || 0), 0);
      const totalDue = filtered.reduce((s, c) => s + (Number(c.totalDue) || 0), 0);
      await exportSummaryReportPdf({
        filenamePrefix: 'Customers_Directory',
        title: 'CUSTOMERS DATABASE',
        subtitle: `${filtered.length} Customers`,
        settings,
        kpis: [
          { label: 'Total Customers', value: String(filtered.length) },
          { label: 'Cumulative Sales', value: formatRs(totalSpent) },
          { label: 'Total Customer Dues', value: formatRs(totalDue) },
        ],
        headers: [
          'Customer ID',
          'Name',
          'Mobile',
          'Address',
          'PAN / Aadhaar',
          'Bills',
          'Total Spent',
          'Total Due',
        ],
        rows: filtered.map((c) => [
          c.customerId,
          c.name,
          c.mobile || '-',
          c.address || '-',
          [c.pan ? `PAN:${c.pan}` : '', c.aadhaar ? `UID:${maskAadhaar(c.aadhaar)}` : ''].filter(Boolean).join(' ') || '-',
          c.totalBills,
          formatRs(c.totalSpent),
          formatRs(c.totalDue),
        ]),
        rightAlignCols: [5, 6, 7],
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Search, Filter & Export Bar */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
          <input
            type="text"
            placeholder="Search by Customer ID, Name, Mobile, PAN, or Address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
            {(
              [
                { id: 'ALL', label: 'All Customers' },
                { id: 'UPCOMING_DATES', label: 'Upcoming Wishes (30d)' },
                { id: 'WITH_DUE', label: 'Pending Dues' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[38px] whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  filter === item.id
                    ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                    : 'text-[#5C5346] hover:text-[#0B132B]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenImport}
              className="btn-gold inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold"
            >
              <Upload className="h-3.5 w-3.5" />
              Bulk Import Customers (CSV)
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => exportCustomersCSV(filtered)}
                  disabled={filtered.length === 0}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2 text-xs font-bold text-[#0B132B] transition-colors hover:bg-[#FAF7F2] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                  Export CSV / Excel
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={filtered.length === 0 || exportingPdf}
                  className="btn-navy inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {exportingPdf ? 'Exporting...' : 'Export PDF'}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Customers Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Users className="mb-3 h-10 w-10 text-[#D4AF37]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              {customers.length === 0 ? 'No customers recorded yet' : 'No matching customers'}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              {customers.length === 0
                ? 'Customers are automatically assigned a unique Customer ID and added here whenever you save a bill.'
                : 'Try adjusting your search query or filter tab.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                  <th className="py-3.5 pl-5 pr-3">Customer ID</th>
                  <th className="px-3 py-3.5">Name &amp; Address</th>
                  <th className="px-3 py-3.5">Mobile</th>
                  <th className="px-3 py-3.5">PAN / Aadhaar</th>
                  <th className="px-3 py-3.5">DOB &amp; Anniversary</th>
                  <th className="px-3 py-3.5 text-right">Bills</th>
                  <th className="px-3 py-3.5 text-right">Total Spent (₹)</th>
                  <th className="px-3 py-3.5 text-right">Total Due (₹)</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Actions &amp; Statement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD1] text-sm">
                {filtered.map((c) => {
                  const upcoming = getUpcomingOccasion(c);
                  const wishOccasion: 'Birthday' | 'Anniversary' | 'Greeting' = upcoming
                    ? upcoming.occasion
                    : c.dob
                      ? 'Birthday'
                      : c.anniversary
                        ? 'Anniversary'
                        : 'Greeting';

                  return (
                    <tr key={c.customerId} className="transition-colors hover:bg-[#FEF9EC]/60">
                      <td className="py-3.5 pl-5 pr-3 font-mono text-xs font-extrabold text-[#B8860B] whitespace-nowrap">
                        {c.customerId}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="font-semibold text-[#0B132B]">{c.name}</div>
                        <div className="text-xs text-[#6E6354]">
                          {c.address || 'No address'} · Last: {formatDateDisplay(c.lastVisitDate)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs font-semibold text-[#4A433B] tabular-nums whitespace-nowrap">
                        {c.mobile || '—'}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-[#4A433B]">
                        {c.pan || c.aadhaar ? (
                          <div className="space-y-0.5">
                            {c.pan && <div>PAN: {c.pan}</div>}
                            {c.aadhaar && <div>UID: {maskAadhaar(c.aadhaar)}</div>}
                          </div>
                        ) : (
                          <span className="text-[#9B8E7E]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-xs text-[#4A433B]">
                        {c.dob || c.anniversary ? (
                          <div className="space-y-0.5 font-mono tabular-nums">
                            {c.dob && <div>DOB: {formatDateDisplay(c.dob)}</div>}
                            {c.anniversary && <div>Anniv: {formatDateDisplay(c.anniversary)}</div>}
                            {upcoming && (
                              <div className="font-sans font-bold text-[#B8860B]">
                                {upcoming.daysAway === 0
                                  ? `${upcoming.occasion} Today`
                                  : `${upcoming.occasion} in ${upcoming.daysAway}d`}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#9B8E7E]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono font-semibold text-[#0B132B] tabular-nums">
                        {c.totalBills}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono font-bold text-[#0B132B] tabular-nums whitespace-nowrap">
                        {formatINR(c.totalSpent)}
                      </td>
                      <td
                        className={`px-3 py-3.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          (c.totalDue || 0) > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {(c.totalDue || 0) > 0 ? formatINR(c.totalDue) : 'Paid'}
                      </td>
                      <td className="py-3.5 pl-3 pr-5">
                        <div className="flex items-center justify-end gap-2">
                          {(() => {
                            const cMob = sanitizeIndianMobile(c.mobile);
                            const cName = c.name.trim().toLowerCase();
                            const customerInvoices = bills
                              .filter((b) => {
                                if (b.status === 'CANCELLED') return false;
                                if (b.customerId && b.customerId === c.customerId) return true;
                                const bMob = sanitizeIndianMobile(b.customerMobile);
                                if (cMob && bMob && bMob === cMob) return true;
                                return (b.customerName || '').trim().toLowerCase() === cName;
                              })
                              .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
                            return (
                              <button
                                type="button"
                                disabled={customerInvoices.length === 0}
                                onClick={() => onOpenCustomerStatement(customerInvoices)}
                                title="Generate Payment History Statement"
                                className="btn-navy inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold disabled:opacity-40"
                              >
                                <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                                Generate Payment Statement
                              </button>
                            );
                          })()}
                          <a
                            href={buildCustomerWishWhatsAppUrl({
                              name: c.name,
                              mobile: c.mobile,
                              occasion: wishOccasion,
                              settings,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                              upcoming
                                ? 'btn-gold'
                                : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {upcoming ? (
                              <Cake className="h-3.5 w-3.5" />
                            ) : (
                              <MessageCircle className="h-3.5 w-3.5" />
                            )}
                            {upcoming ? `Wish ${upcoming.occasion}` : 'WhatsApp Wish'}
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bulk Import Customers (CSV) Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  Bulk Import Customers (CSV)
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Import your existing customer phonebook in seconds with automatic Customer IDs &amp; mobile deduplication.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5D3B3] bg-[#FAF7F2] p-4">
                <div className="max-w-md">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#B8860B]">
                    Step 1 · Sample Template
                  </div>
                  <p className="mt-1 text-xs text-[#4A433B]">
                    Columns:{' '}
                    <span className="font-mono text-[11px] font-semibold text-[#0B132B]">
                      CustomerName, Mobile, Address, DOB, Anniversary
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadCustomersSampleCsv}
                  className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold"
                >
                  <Download className="h-4 w-4 text-[#B8860B]" />
                  Download Sample CSV Template
                </button>
              </div>

              <div className="rounded-xl border-2 border-dashed border-[#D6C7B2] bg-[#FAF7F2]/50 p-5 text-center">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,.tsv,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Upload className="mx-auto mb-2 h-8 w-8 text-[#B8860B]" />
                <div className="text-sm font-bold text-[#0B132B]">
                  {csvFileName ? `Selected: ${csvFileName}` : 'Choose your Customer CSV file'}
                </div>
                <p className="mt-0.5 text-xs text-[#6E6354]">
                  Existing 10-digit mobiles are enriched with Address/DOB/Anniversary without losing bill history.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-navy mt-3 inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-bold"
                >
                  <Upload className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {csvFileName ? 'Choose Different CSV File' : 'Select CSV File'}
                </button>
              </div>

              {parsedResult && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      Ready to import {parsedResult.customers.length} customer{parsedResult.customers.length === 1 ? '' : 's'} ({parsedResult.newCount} new, {parsedResult.updateCount} updated)
                    </span>
                    {parsedResult.errors.length > 0 && (
                      <span className="text-amber-800">{parsedResult.errors.length} skipped</span>
                    )}
                  </div>

                  {parsedResult.errors.length > 0 && (
                    <div className="max-h-24 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      {parsedResult.errors.slice(0, 8).map((err, idx) => (
                        <div key={idx}>• {err}</div>
                      ))}
                    </div>
                  )}

                  {parsedResult.customers.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-[#E8DFD1]">
                      <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-[#0B132B] text-[#F5E6C4]">
                            <th className="px-3 py-2">Assigned ID</th>
                            <th className="px-3 py-2">Customer Name</th>
                            <th className="px-3 py-2">Mobile</th>
                            <th className="px-3 py-2">Address</th>
                            <th className="px-3 py-2">DOB / Anniv</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8DFD1]">
                          {parsedResult.customers.slice(0, 8).map((c) => (
                            <tr key={c.customerId} className="bg-white">
                              <td className="px-3 py-2 font-mono font-bold text-[#B8860B]">
                                {c.customerId}
                              </td>
                              <td className="px-3 py-2 font-semibold text-[#0B132B]">{c.name}</td>
                              <td className="px-3 py-2 font-mono text-[#4A433B]">{c.mobile || '—'}</td>
                              <td className="px-3 py-2 text-[#4A433B]">{c.address || '—'}</td>
                              <td className="px-3 py-2 font-mono text-[11px] text-[#6E6354]">
                                {[c.dob, c.anniversary].filter(Boolean).join(' · ') || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {parsedResult.customers.length > 8 && (
                        <div className="border-t border-[#E8DFD1] bg-[#FAF7F2] px-3 py-2 text-center text-[11px] font-semibold text-[#6E6354]">
                          Showing first 8 of {parsedResult.customers.length} customers
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="btn-secondary inline-flex h-11 items-center px-4 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || !parsedResult || parsedResult.customers.length === 0}
                  onClick={handleConfirmImport}
                  className="btn-gold inline-flex h-11 items-center gap-1.5 px-5 text-xs font-bold disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  {importing
                    ? 'Importing...'
                    : `Import ${parsedResult?.customers.length || 0} Customers`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
