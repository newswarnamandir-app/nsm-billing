import React, { useMemo, useState } from 'react';
import { Cake, Download, FileText, Heart, MessageCircle, Search, Sparkles } from 'lucide-react';
import { Customer, ShopSettings } from '../types';
import {
  buildMarketingWhatsAppUrl,
  formatDateDisplay,
  getDaysUntilMonthDay,
  isMonthDayThisMonth,
  isMonthDayToday,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';

interface WhatsAppMarketingTabProps {
  customers: Customer[];
  settings: ShopSettings;
}

type AudienceSegment = 'BIRTHDAYS' | 'ANNIVERSARIES' | 'FESTIVAL_ALL';

const FESTIVAL_PRESETS = [
  {
    id: 'dhanteras',
    label: 'Dhanteras Offer',
    text: 'Happy Dhanteras, {name}! Celebrate auspicious prosperity with {shopName}. Enjoy special festive savings on making charges across BIS 916 Gold & Diamond collections today!',
  },
  {
    id: 'akshaya',
    label: 'Akshaya Tritiya',
    text: 'Warm Akshaya Tritiya wishes from {shopName}, {name}! Book your auspicious gold & diamond jewellery today and avail exclusive festive benefits at our showroom.',
  },
  {
    id: 'durgapuja',
    label: 'Durga Puja',
    text: 'Sharadiya Shubhechha, {name}! Explore the latest Puja bridal & heritage gold jewellery collection at {shopName}. Visit our showroom this festive season!',
  },
  {
    id: 'poila',
    label: 'Poila Boishakh',
    text: 'Shubho Noboborsho, {name}! Wishing you a golden new year ahead from {shopName}. Visit us for our Poila Boishakh special collection & attractive making offers.',
  },
];

export const WhatsAppMarketingTab: React.FC<WhatsAppMarketingTabProps> = ({
  customers,
  settings,
}) => {
  const [segment, setSegment] = useState<AudienceSegment>('BIRTHDAYS');
  const [search, setSearch] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const [birthdayTemplate, setBirthdayTemplate] = useState(
    'Warmest Birthday Wishes to you, {name}! Wishing you a radiant year filled with joy and golden moments. Celebrate your special day with an exclusive gift offer at {shopName}!'
  );
  const [anniversaryTemplate, setAnniversaryTemplate] = useState(
    'Happy Anniversary, {name}! May your bond shine brighter every year. Visit {shopName} for a special anniversary privilege on gold & diamond jewellery!'
  );
  const [festivalTemplate, setFestivalTemplate] = useState(FESTIVAL_PRESETS[0].text);

  const activeTemplate =
    segment === 'BIRTHDAYS'
      ? birthdayTemplate
      : segment === 'ANNIVERSARIES'
        ? anniversaryTemplate
        : festivalTemplate;

  const setActiveTemplate = (val: string) => {
    if (segment === 'BIRTHDAYS') setBirthdayTemplate(val);
    else if (segment === 'ANNIVERSARIES') setAnniversaryTemplate(val);
    else setFestivalTemplate(val);
  };

  const renderPersonalizedMessage = (customerName: string) => {
    return activeTemplate
      .replace(/\{name\}/gi, customerName || 'Valued Patron')
      .replace(/\{shopName\}/gi, settings.shopName);
  };

  const birthdayCount = useMemo(
    () => customers.filter((c) => isMonthDayThisMonth(c.dob)).length,
    [customers]
  );
  const anniversaryCount = useMemo(
    () => customers.filter((c) => isMonthDayThisMonth(c.anniversary)).length,
    [customers]
  );

  const audienceList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (segment === 'BIRTHDAYS' && !isMonthDayThisMonth(c.dob)) return false;
      if (segment === 'ANNIVERSARIES' && !isMonthDayThisMonth(c.anniversary)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.customerId.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (segment === 'BIRTHDAYS') {
        const aDays = getDaysUntilMonthDay(a.dob) ?? 999;
        const bDays = getDaysUntilMonthDay(b.dob) ?? 999;
        return aDays - bDays;
      }
      if (segment === 'ANNIVERSARIES') {
        const aDays = getDaysUntilMonthDay(a.anniversary) ?? 999;
        const bDays = getDaysUntilMonthDay(b.anniversary) ?? 999;
        return aDays - bDays;
      }
      return (b.lastVisitDate || '').localeCompare(a.lastVisitDate || '');
    });
  }, [customers, segment, search]);

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      `whatsapp_marketing_${segment.toLowerCase()}`,
      ['Customer ID', 'Name', 'Mobile', 'DOB', 'Anniversary', 'Personalized Message'],
      audienceList.map((c) => [
        c.customerId,
        c.name,
        c.mobile,
        c.dob || '',
        c.anniversary || '',
        renderPersonalizedMessage(c.name),
      ])
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: `whatsapp_marketing_${segment.toLowerCase()}`,
        title: `WHATSAPP MARKETING LIST (${segment.replace('_', ' ')})`,
        subtitle: `${audienceList.length} Contacts`,
        settings,
        headers: ['Customer ID', 'Name', 'Mobile', 'Special Date', 'Message Preview'],
        rows: audienceList.map((c) => [
          c.customerId,
          c.name,
          c.mobile || '—',
          segment === 'BIRTHDAYS'
            ? formatDateDisplay(c.dob || '')
            : segment === 'ANNIVERSARIES'
              ? formatDateDisplay(c.anniversary || '')
              : formatDateDisplay(c.lastVisitDate),
          renderPersonalizedMessage(c.name).slice(0, 90) + '...',
        ]),
        orientation: 'landscape',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Audience Selector Tabs + Export */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
          <button
            type="button"
            onClick={() => setSegment('BIRTHDAYS')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              segment === 'BIRTHDAYS'
                ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                : 'text-[#5C5346] hover:text-[#0B132B]'
            }`}
          >
            <Cake className="h-3.5 w-3.5 text-[#D4AF37]" />
            This Month&apos;s Birthdays ({birthdayCount})
          </button>

          <button
            type="button"
            onClick={() => setSegment('ANNIVERSARIES')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              segment === 'ANNIVERSARIES'
                ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                : 'text-[#5C5346] hover:text-[#0B132B]'
            }`}
          >
            <Heart className="h-3.5 w-3.5 text-[#D4AF37]" />
            This Month&apos;s Anniversaries ({anniversaryCount})
          </button>

          <button
            type="button"
            onClick={() => setSegment('FESTIVAL_ALL')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              segment === 'FESTIVAL_ALL'
                ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                : 'text-[#5C5346] hover:text-[#0B132B]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
            All Customers (Festival Broadcast · {customers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
            <input
              type="text"
              placeholder="Search contact..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-xs text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={audienceList.length === 0}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-[#B8860B]" />
            Export CSV / Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf || audienceList.length === 0}
            className="btn-navy inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
            {exportingPdf ? 'Exporting...' : 'Export PDF'}
          </button>
        </div>
      </section>

      {/* Editable Auto-Drafted Template Editor */}
      <section className="luxury-card rounded-2xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#0B132B]">
              {segment === 'BIRTHDAYS'
                ? 'Birthday Wish Message Template'
                : segment === 'ANNIVERSARIES'
                  ? 'Anniversary Wish Message Template'
                  : 'Festival Promotional Offer Template'}
            </h3>
            <p className="text-xs text-[#6E6354]">
              Use <code className="font-mono font-semibold text-[#B8860B]">{'{name}'}</code> and{' '}
              <code className="font-mono font-semibold text-[#B8860B]">{'{shopName}'}</code> placeholders — personalized automatically per customer
            </p>
          </div>

          {segment === 'FESTIVAL_ALL' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {FESTIVAL_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFestivalTemplate(p.text)}
                  className="rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2.5 py-1 text-xs font-semibold text-[#785106] hover:bg-[#F5E6C4]/60"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <textarea
          rows={3}
          value={activeTemplate}
          onChange={(e) => setActiveTemplate(e.target.value)}
          className="w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 p-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
        />
      </section>

      {/* Audience Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {audienceList.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <MessageCircle className="mb-3 h-10 w-10 text-[#D4AF37]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              No customers match this month&apos;s {segment === 'BIRTHDAYS' ? 'Birthday' : segment === 'ANNIVERSARIES' ? 'Anniversary' : 'Broadcast'} list
            </h3>
            <p className="mt-1 max-w-md text-sm text-[#6E6354]">
              Record customer Date of Birth &amp; Anniversary in the KYC drawer on New Bill, or switch to All Customers (Festival Broadcast List).
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                  <th className="py-3.5 pl-5 pr-3">Customer &amp; ID</th>
                  <th className="px-3 py-3.5">Mobile</th>
                  <th className="px-3 py-3.5">
                    {segment === 'BIRTHDAYS'
                      ? 'Birthday (DOB)'
                      : segment === 'ANNIVERSARIES'
                        ? 'Anniversary'
                        : 'Last Visit'}
                  </th>
                  <th className="px-3 py-3.5">Personalized Preview</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Send WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD1] text-sm">
                {audienceList.map((c) => {
                  const dateField =
                    segment === 'BIRTHDAYS'
                      ? c.dob
                      : segment === 'ANNIVERSARIES'
                        ? c.anniversary
                        : c.lastVisitDate;
                  const isToday =
                    segment === 'BIRTHDAYS'
                      ? isMonthDayToday(c.dob)
                      : segment === 'ANNIVERSARIES'
                        ? isMonthDayToday(c.anniversary)
                        : false;
                  const personalized = renderPersonalizedMessage(c.name);
                  const hasValidMobile = sanitizeIndianMobile(c.mobile).length >= 10;

                  return (
                    <tr key={c.customerId} className="transition-colors hover:bg-[#FEF9EC]/60">
                      <td className="py-3.5 pl-5 pr-3">
                        <div className="font-semibold text-[#0B132B]">{c.name}</div>
                        <div className="font-mono text-xs font-bold text-[#B8860B]">
                          {c.customerId}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs font-semibold text-[#4A433B] tabular-nums">
                        {c.mobile || '—'}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs tabular-nums">
                        <span className={isToday ? 'font-extrabold text-[#B8860B]' : 'text-[#4A433B]'}>
                          {dateField ? formatDateDisplay(dateField) : '—'}
                        </span>
                        {isToday && (
                          <div className="font-sans text-[11px] font-bold text-emerald-700">
                            Today!
                          </div>
                        )}
                      </td>
                      <td className="max-w-md px-3 py-3.5 text-xs text-[#5C5346]">
                        {personalized}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right">
                        <a
                          href={buildMarketingWhatsAppUrl(c.mobile, personalized)}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-disabled={!hasValidMobile}
                          className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition-colors ${
                            hasValidMobile
                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'bg-[#FAF7F2] text-[#8A7E6E] border border-[#E8DFD1] hover:bg-[#E8DFD1]/50'
                          }`}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Send WhatsApp Wish
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
