import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Download,
  Hammer,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { KarigorEntry, KarigorStatus } from '../types';
import {
  formatDateDisplay,
  formatINR,
  getPurityPercentForMetalLabel,
  getTodayIST,
  round2,
  round3,
} from '../utils/calculations';
import { exportRowsToCsvWithBom } from '../utils/exportUtils';

interface KarigorLedgerTabProps {
  entries: KarigorEntry[];
  isAdmin: boolean;
  onSaveEntry: (entry: KarigorEntry) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
}

const METAL_OPTIONS = [
  'Gold 24K (Fine)',
  'Gold 22K',
  'Gold 18K',
  'Gold 14K',
  'Gold 9K',
  'Silver',
  'Sterling Silver (925)',
];

const STATUS_LABELS: Record<KarigorStatus, string> = {
  IN_PROGRESS: 'In Progress',
  RECEIVED: 'Ornament Received',
  SETTLED: 'Settled',
};

function computeEntryFineMetrics(e: KarigorEntry) {
  const purity =
    typeof e.purityPercent === 'number' && e.purityPercent > 0
      ? e.purityPercent
      : getPurityPercentForMetalLabel(e.metal);
  const issuedGm = Math.max(0, Number(e.goldIssuedGm) || 0);
  const receivedGm = Math.max(0, Number(e.ornamentReceivedGm) || 0);
  const wastageGm = Math.max(0, Number(e.wastageLossGm) || 0);

  const fineIssued =
    typeof e.fineGoldIssuedGm === 'number'
      ? round3(Math.max(0, e.fineGoldIssuedGm))
      : round3((issuedGm * purity) / 100);
  const fineReceived =
    typeof e.fineGoldReceivedGm === 'number'
      ? round3(Math.max(0, e.fineGoldReceivedGm))
      : round3((receivedGm * purity) / 100);
  const fineWastage =
    typeof e.approvedWastageFineGm === 'number'
      ? round3(Math.max(0, e.approvedWastageFineGm))
      : round3((wastageGm * purity) / 100);
  const netFineBalance = round3(fineIssued - fineReceived - fineWastage);

  const majuriTotal = Math.max(0, round2(Number(e.majuriAmount) || 0));
  const majuriPaid = Math.max(0, round2(Number(e.majuriPaid) || 0));
  const pendingMajuri = Math.max(0, round2(majuriTotal - majuriPaid));

  return {
    purity,
    fineIssued,
    fineReceived,
    fineWastage,
    netFineBalance,
    majuriTotal,
    majuriPaid,
    pendingMajuri,
  };
}

export const KarigorLedgerTab: React.FC<KarigorLedgerTabProps> = ({
  entries,
  isAdmin,
  onSaveEntry,
  onDeleteEntry,
}) => {
  const todayIso = getTodayIST();
  const [search, setSearch] = useState('');
  const [selectedKarigorFilter, setSelectedKarigorFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | KarigorStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<KarigorEntry | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state
  const [date, setDate] = useState(todayIso);
  const [karigorName, setKarigorName] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [metal, setMetal] = useState('Gold 22K');
  const [purityPercent, setPurityPercent] = useState('91.6');
  const [goldIssued, setGoldIssued] = useState('');
  const [ornamentReceived, setOrnamentReceived] = useState('');
  const [wastageOverride, setWastageOverride] = useState('');
  const [majuriAmount, setMajuriAmount] = useState('');
  const [majuriPaid, setMajuriPaid] = useState('');
  const [status, setStatus] = useState<KarigorStatus>('IN_PROGRESS');
  const [note, setNote] = useState('');

  const knownKarigors = useMemo(() => {
    const names = new Set<string>();
    for (const e of entries) {
      if (e.karigorName.trim()) names.add(e.karigorName.trim());
    }
    return Array.from(names).sort();
  }, [entries]);

  // Per-Karigor Running Fine-Gold & Pending Majuri Summary
  const karigorBalances = useMemo(() => {
    const map = new Map<
      string,
      {
        karigorName: string;
        totalJobs: number;
        activeJobs: number;
        fineIssuedGm: number;
        fineReceivedGm: number;
        approvedWastageFineGm: number;
        netFineBalanceGm: number;
        totalMajuri: number;
        majuriPaid: number;
        pendingMajuri: number;
      }
    >();

    for (const e of entries) {
      const name = (e.karigorName || '').trim() || 'Unnamed Karigor';
      const key = name.toLowerCase();
      const cur = map.get(key) || {
        karigorName: name,
        totalJobs: 0,
        activeJobs: 0,
        fineIssuedGm: 0,
        fineReceivedGm: 0,
        approvedWastageFineGm: 0,
        netFineBalanceGm: 0,
        totalMajuri: 0,
        majuriPaid: 0,
        pendingMajuri: 0,
      };
      const m = computeEntryFineMetrics(e);
      cur.totalJobs += 1;
      if (e.status === 'IN_PROGRESS') cur.activeJobs += 1;
      cur.fineIssuedGm = round3(cur.fineIssuedGm + m.fineIssued);
      cur.fineReceivedGm = round3(cur.fineReceivedGm + m.fineReceived);
      cur.approvedWastageFineGm = round3(cur.approvedWastageFineGm + m.fineWastage);
      cur.netFineBalanceGm = round3(
        cur.fineIssuedGm - cur.fineReceivedGm - cur.approvedWastageFineGm
      );
      cur.totalMajuri = round2(cur.totalMajuri + m.majuriTotal);
      cur.majuriPaid = round2(cur.majuriPaid + m.majuriPaid);
      cur.pendingMajuri = Math.max(0, round2(cur.totalMajuri - cur.majuriPaid));
      map.set(key, cur);
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        Math.abs(b.netFineBalanceGm) - Math.abs(a.netFineBalanceGm) ||
        b.pendingMajuri - a.pendingMajuri ||
        a.karigorName.localeCompare(b.karigorName)
    );
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...entries]
      .filter((e) => {
        if (
          selectedKarigorFilter &&
          e.karigorName.trim().toLowerCase() !== selectedKarigorFilter.toLowerCase()
        ) {
          return false;
        }
        if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
        if (!q) return true;
        return (
          e.karigorName.toLowerCase().includes(q) ||
          e.orderRef.toLowerCase().includes(q) ||
          e.metal.toLowerCase().includes(q) ||
          (e.note || '').toLowerCase().includes(q) ||
          (e.sizeNote || '').toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          (b.date || '').localeCompare(a.date || '') ||
          (b.createdAt || '').localeCompare(a.createdAt || '')
      );
  }, [entries, search, statusFilter, selectedKarigorFilter]);

  const kpis = useMemo(() => {
    let totalFineBalance = 0;
    let totalIssuedFine = 0;
    let totalReceivedFine = 0;
    let totalPendingMajuri = 0;
    let activeCount = 0;

    for (const e of entries) {
      const m = computeEntryFineMetrics(e);
      totalIssuedFine += m.fineIssued;
      totalReceivedFine += m.fineReceived;
      totalFineBalance += m.netFineBalance;
      totalPendingMajuri += m.pendingMajuri;
      if (e.status === 'IN_PROGRESS') activeCount += 1;
    }

    return {
      activeCount,
      totalFineBalance: round3(totalFineBalance),
      totalIssuedFine: round3(totalIssuedFine),
      totalReceivedFine: round3(totalReceivedFine),
      totalPendingMajuri: round2(totalPendingMajuri),
    };
  }, [entries]);

  const openNewModal = (presetKarigor?: string) => {
    setEditingEntry(null);
    setDate(todayIso);
    setKarigorName(presetKarigor || '');
    setOrderRef('');
    setMetal('Gold 22K');
    setPurityPercent('91.6');
    setGoldIssued('');
    setOrnamentReceived('0');
    setWastageOverride('');
    setMajuriAmount('');
    setMajuriPaid('0');
    setStatus('IN_PROGRESS');
    setNote('');
    setModalOpen(true);
  };

  const openEditModal = (entry: KarigorEntry, presetStatus?: KarigorStatus) => {
    setEditingEntry(entry);
    setDate(entry.date || todayIso);
    setKarigorName(entry.karigorName);
    setOrderRef(entry.orderRef);
    setMetal(entry.metal || 'Gold 22K');
    setPurityPercent(
      String(
        typeof entry.purityPercent === 'number' && entry.purityPercent > 0
          ? entry.purityPercent
          : getPurityPercentForMetalLabel(entry.metal)
      )
    );
    setGoldIssued(String(entry.goldIssuedGm || 0));
    setOrnamentReceived(String(entry.ornamentReceivedGm || 0));
    setWastageOverride(entry.wastageLossGm ? String(entry.wastageLossGm) : '');
    setMajuriAmount(entry.majuriAmount ? String(entry.majuriAmount) : '');
    setMajuriPaid(entry.majuriPaid ? String(entry.majuriPaid) : '0');
    setStatus(presetStatus || entry.status);
    setNote(entry.note || '');
    setModalOpen(true);
  };

  const parsedIssued = Math.max(0, round3(parseFloat(goldIssued) || 0));
  const parsedReceived = Math.max(0, round3(parseFloat(ornamentReceived) || 0));
  const parsedPurity = Math.min(100, Math.max(0, parseFloat(purityPercent) || 91.6));
  const autoWastage =
    parsedReceived > 0 ? round3(Math.max(0, parsedIssued - parsedReceived)) : 0;
  const effectiveWastage =
    wastageOverride.trim() !== ''
      ? Math.max(0, round3(parseFloat(wastageOverride) || 0))
      : autoWastage;

  const previewFineIssued = round3((parsedIssued * parsedPurity) / 100);
  const previewFineReceived = round3((parsedReceived * parsedPurity) / 100);
  const previewFineWastage = round3((effectiveWastage * parsedPurity) / 100);
  const previewNetFineBal = round3(previewFineIssued - previewFineReceived - previewFineWastage);
  const parsedMajuriAmt = Math.max(0, round2(parseFloat(majuriAmount) || 0));
  const parsedMajuriPaid = Math.max(0, round2(parseFloat(majuriPaid) || 0));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!karigorName.trim()) return;
    if (parsedIssued <= 0 && parsedMajuriAmt <= 0 && parsedReceived <= 0) return;

    setSaving(true);
    const nowIso = new Date().toISOString();
    const entry: KarigorEntry = {
      id: editingEntry?.id || `kar-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date,
      karigorName: karigorName.trim(),
      orderRef: orderRef.trim() || 'General Work',
      metal,
      goldIssuedGm: parsedIssued,
      ornamentReceivedGm: parsedReceived,
      wastageLossGm: effectiveWastage,
      purityPercent: parsedPurity,
      fineGoldIssuedGm: previewFineIssued,
      fineGoldReceivedGm: previewFineReceived,
      approvedWastageFineGm: previewFineWastage,
      majuriAmount: parsedMajuriAmt,
      majuriPaid: parsedMajuriPaid,
      designPhotoBase64: editingEntry?.designPhotoBase64,
      deliveryDate: editingEntry?.deliveryDate,
      sizeNote: editingEntry?.sizeNote,
      status,
      note: note.trim(),
      createdAt: editingEntry?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    try {
      await onSaveEntry(entry);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'Karigor_Gold_And_Majuri_Ledger',
      [
        'Date',
        'Karigor Name',
        'Order / Ref',
        'Metal',
        'Purity (%)',
        'Issued Gross (gm)',
        'Received Gross (gm)',
        'Approved Wastage (gm)',
        'Fine Issued (gm)',
        'Fine Received (gm)',
        'Fine Wastage (gm)',
        'Net Fine Balance (gm)',
        'Majuri Total (Rs)',
        'Majuri Paid (Rs)',
        'Pending Majuri (Rs)',
        'Status',
        'Notes',
      ],
      filteredEntries.map((e) => {
        const m = computeEntryFineMetrics(e);
        return [
          e.date,
          e.karigorName,
          e.orderRef,
          e.metal,
          m.purity.toFixed(1),
          round3(e.goldIssuedGm).toFixed(3),
          round3(e.ornamentReceivedGm).toFixed(3),
          round3(e.wastageLossGm).toFixed(3),
          m.fineIssued.toFixed(3),
          m.fineReceived.toFixed(3),
          m.fineWastage.toFixed(3),
          m.netFineBalance.toFixed(3),
          m.majuriTotal.toFixed(2),
          m.majuriPaid.toFixed(2),
          m.pendingMajuri.toFixed(2),
          STATUS_LABELS[e.status],
          e.note || '',
        ];
      })
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <h2 className="font-display flex items-center gap-2 text-xl font-bold text-[#0B132B]">
            <Hammer className="h-5 w-5 text-[#B8860B]" />
            Karigor Fine-Gold &amp; Majuri Ledger
          </h2>
          <p className="text-xs text-[#6E6354]">
            Running Net Fine-Gold Balance (Issued Fine − Received Fine − Approved Wastage) &amp; Pending Majuri Payable per Karigor
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEntries.length === 0}
            className="btn-secondary inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-[#B8860B]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => openNewModal()}
            className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-4 text-xs font-bold"
          >
            <Plus className="h-4 w-4" />
            Issue Gold / Log Job
          </button>
        </div>
      </section>

      {/* 4 Summary KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">
            Net Fine-Gold with Karigors ({kpis.activeCount} active)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
            {kpis.totalFineBalance.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">
            Issued Fine − Received Fine − Wastage
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Fine Metal Issued</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {kpis.totalIssuedFine.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">
            Across {entries.length} ledger entr{entries.length === 1 ? 'y' : 'ies'}
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Fine Received</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-700 tabular-nums">
            {kpis.totalReceivedFine.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">Finished ornament fine gold</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Pending Majuri (Labour)</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-rose-700 tabular-nums">
            {formatINR(kpis.totalPendingMajuri, false)}
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">
            Payable across {karigorBalances.length} karigor{karigorBalances.length === 1 ? '' : 's'}
          </div>
        </div>
      </section>

      {/* Per-Karigor Fine-Gold & Majuri Balance Summary Cards */}
      {karigorBalances.length > 0 && (
        <section className="luxury-card rounded-2xl p-5">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display flex items-center gap-2 text-lg font-bold text-[#0B132B]">
                <Users className="h-4 w-4 text-[#B8860B]" />
                Per-Karigor Fine-Gold &amp; Majuri Balance
              </h3>
              <p className="text-xs text-[#6E6354]">
                Tap any Karigor card to filter their job history below
              </p>
            </div>
            {selectedKarigorFilter && (
              <button
                type="button"
                onClick={() => setSelectedKarigorFilter('')}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37] bg-[#FEF9EC] px-3 py-1 text-xs font-bold text-[#785106] hover:bg-[#F5E6C4]/70"
              >
                <X className="h-3.5 w-3.5" />
                Showing: {selectedKarigorFilter} (Clear)
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {karigorBalances.map((kb) => {
              const isSelected =
                selectedKarigorFilter.toLowerCase() === kb.karigorName.toLowerCase();
              const fineColor =
                kb.netFineBalanceGm > 0.005
                  ? 'text-[#B8860B]'
                  : kb.netFineBalanceGm < -0.005
                    ? 'text-blue-700'
                    : 'text-emerald-700';

              return (
                <button
                  key={kb.karigorName}
                  type="button"
                  onClick={() =>
                    setSelectedKarigorFilter((prev) =>
                      prev.toLowerCase() === kb.karigorName.toLowerCase() ? '' : kb.karigorName
                    )
                  }
                  className={`rounded-xl border p-4 text-left transition-all ${
                    isSelected
                      ? 'border-[#B8860B] bg-[#FEF9EC] shadow-md ring-2 ring-[#D4AF37]/30'
                      : 'border-[#E8DFD1] bg-[#FAF7F2]/60 hover:border-[#D4AF37] hover:bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-base font-bold text-[#0B132B]">
                        {kb.karigorName}
                      </div>
                      <div className="text-[11px] font-semibold text-[#6E6354]">
                        {kb.totalJobs} job{kb.totalJobs === 1 ? '' : 's'}
                        {kb.activeJobs > 0 ? ` · ${kb.activeJobs} in progress` : ' · All returned'}
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-extrabold ${
                        kb.netFineBalanceGm > 0.005
                          ? 'bg-amber-100 text-amber-900'
                          : kb.netFineBalanceGm < -0.005
                            ? 'bg-blue-100 text-blue-900'
                            : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {kb.netFineBalanceGm > 0.005
                        ? 'Due from Karigor'
                        : kb.netFineBalanceGm < -0.005
                          ? 'Excess Returned'
                          : 'Metal Settled'}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-lg border border-[#E8DEC8] bg-white p-2.5">
                    <div>
                      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#6E6354]">
                        <Coins className="h-3 w-3 text-[#B8860B]" />
                        Net Fine-Gold
                      </div>
                      <div className={`mt-0.5 font-mono text-base font-extrabold tabular-nums ${fineColor}`}>
                        {kb.netFineBalanceGm > 0 ? '+' : ''}
                        {kb.netFineBalanceGm.toFixed(3)} g
                      </div>
                      <div className="font-mono text-[10px] text-[#8A7E6E] tabular-nums">
                        Iss {kb.fineIssuedGm.toFixed(2)} · Rec {kb.fineReceivedGm.toFixed(2)} · Wst{' '}
                        {kb.approvedWastageFineGm.toFixed(2)}
                      </div>
                    </div>

                    <div className="border-l border-[#E8DEC8] pl-2.5">
                      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#6E6354]">
                        <Wallet className="h-3 w-3 text-rose-600" />
                        Pending Majuri
                      </div>
                      <div
                        className={`mt-0.5 font-mono text-base font-extrabold tabular-nums ${
                          kb.pendingMajuri > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatINR(kb.pendingMajuri, false)}
                      </div>
                      <div className="font-mono text-[10px] text-[#8A7E6E] tabular-nums">
                        Paid {formatINR(kb.majuriPaid, false)} / {formatINR(kb.totalMajuri, false)}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Status Filter */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
          <input
            type="text"
            placeholder="Search by Karigor Name, Order Ref, Size, or Metal..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
          {(
            [
              { id: 'ALL', label: 'All Entries' },
              { id: 'IN_PROGRESS', label: 'In Progress' },
              { id: 'RECEIVED', label: 'Received' },
              { id: 'SETTLED', label: 'Settled' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === f.id
                  ? 'bg-[#0B132B] text-[#F5E6C4]'
                  : 'text-[#5C5346] hover:text-[#0B132B]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </section>

      {/* Karigor Ledger Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Hammer className="mb-3 h-10 w-10 text-[#D4AF37]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              {entries.length === 0 ? 'No Karigor gold entries yet' : 'No matching entries found'}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              Dispatch an Advance Order via &quot;Send to Karigor&quot; or log raw gold issued here to track fine-gold balances and Majuri automatically.
            </p>
            {entries.length === 0 && (
              <button
                type="button"
                onClick={() => openNewModal()}
                className="btn-gold mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-bold"
              >
                <Plus className="h-4 w-4" />
                Issue First Gold Entry
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                  <th className="py-3.5 pl-5 pr-3">Date</th>
                  <th className="px-3 py-3.5">Karigor &amp; Purity</th>
                  <th className="px-3 py-3.5">Order / Job Ref</th>
                  <th className="px-3 py-3.5 text-right">Issued (Gross / Fine)</th>
                  <th className="px-3 py-3.5 text-right">Recd (Gross / Fine)</th>
                  <th className="px-3 py-3.5 text-right">Wastage &amp; Net Fine</th>
                  <th className="px-3 py-3.5 text-right">Pending Majuri</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD1] text-sm">
                {filteredEntries.map((entry) => {
                  const m = computeEntryFineMetrics(entry);
                  return (
                    <tr key={entry.id} className="transition-colors hover:bg-[#FEF9EC]/60">
                      <td className="py-3 pl-5 pr-3 font-mono text-xs text-[#5C5346] tabular-nums">
                        <div>{formatDateDisplay(entry.date)}</div>
                        {entry.deliveryDate && (
                          <div className="mt-0.5 text-[10px] font-bold text-[#B8860B]">
                            Due: {formatDateDisplay(entry.deliveryDate)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-[#0B132B]">{entry.karigorName}</div>
                        <div className="text-xs text-[#6E6354]">
                          {entry.metal} · <span className="font-mono font-semibold">{m.purity}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-start gap-2.5">
                          {entry.designPhotoBase64 && (
                            <img
                              src={entry.designPhotoBase64}
                              alt="Order Design"
                              className="h-10 w-10 shrink-0 rounded-lg border border-[#D4AF37]/60 object-cover"
                            />
                          )}
                          <div>
                            <div className="font-mono text-xs font-bold text-[#785106]">
                              {entry.orderRef}
                            </div>
                            {entry.note && (
                              <div className="mt-0.5 text-xs text-[#6E6354]">{entry.note}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div className="font-bold text-[#0B132B]">
                          {round3(entry.goldIssuedGm).toFixed(3)} g
                        </div>
                        <div className="text-[11px] font-semibold text-[#785106]">
                          Fine: {m.fineIssued.toFixed(3)} g
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div className="font-bold text-emerald-700">
                          {entry.ornamentReceivedGm > 0
                            ? `${round3(entry.ornamentReceivedGm).toFixed(3)} g`
                            : '—'}
                        </div>
                        {m.fineReceived > 0 && (
                          <div className="text-[11px] font-semibold text-emerald-800">
                            Fine: {m.fineReceived.toFixed(3)} g
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-red-700">
                          Wst: {m.fineWastage.toFixed(3)} g
                        </div>
                        <div
                          className={`text-xs font-extrabold ${
                            m.netFineBalance > 0.005
                              ? 'text-[#B8860B]'
                              : m.netFineBalance < -0.005
                                ? 'text-blue-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          Bal: {m.netFineBalance > 0 ? '+' : ''}
                          {m.netFineBalance.toFixed(3)} g
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        <div
                          className={`text-xs font-extrabold ${
                            m.pendingMajuri > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {m.majuriTotal > 0 ? formatINR(m.pendingMajuri, false) : '—'}
                        </div>
                        {m.majuriTotal > 0 && (
                          <div className="text-[10px] text-[#6E6354]">
                            Paid {formatINR(m.majuriPaid, false)} / {formatINR(m.majuriTotal, false)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs font-bold">
                        <span
                          className={
                            entry.status === 'SETTLED'
                              ? 'text-emerald-700'
                              : entry.status === 'RECEIVED'
                                ? 'text-[#B8860B]'
                                : 'text-amber-700'
                          }
                        >
                          {STATUS_LABELS[entry.status]}
                        </span>
                      </td>
                      <td className="py-3 pl-3 pr-5">
                        <div className="flex items-center justify-end gap-2">
                          {entry.status === 'IN_PROGRESS' ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(entry, 'RECEIVED')}
                              className="btn-gold inline-flex h-8 items-center gap-1 whitespace-nowrap px-3 text-xs font-bold"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Record Return
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditModal(entry)}
                              className="btn-secondary inline-flex h-8 items-center px-3 text-xs font-semibold"
                            >
                              Edit
                            </button>
                          )}

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => onDeleteEntry(entry.id)}
                              title="Delete Karigor entry"
                              className="btn-danger-soft inline-flex h-8 w-8 items-center justify-center"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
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

      {/* Issue / Return & Majuri Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/30 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  {editingEntry ? 'Update Karigor Entry / Record Return' : 'Issue Gold to Karigor'}
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Tracks fine-gold balance (Issued Fine − Received Fine − Approved Wastage) &amp; Majuri
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Date *</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Karigor Name *
                  </label>
                  <input
                    type="text"
                    required
                    list="known-karigors-list"
                    placeholder="e.g. Tapas Karmakar"
                    value={karigorName}
                    onChange={(e) => setKarigorName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm font-medium text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                  <datalist id="known-karigors-list">
                    {knownKarigors.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Order No / Item Ref *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ORD-2026-004"
                    value={orderRef}
                    onChange={(e) => setOrderRef(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Metal</label>
                  <select
                    value={metal}
                    onChange={(e) => {
                      const nextMetal = e.target.value;
                      setMetal(nextMetal);
                      setPurityPercent(String(getPurityPercentForMetalLabel(nextMetal)));
                    }}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  >
                    {METAL_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Purity / Tunch (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={purityPercent}
                    onChange={(e) => setPurityPercent(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-right font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Gold Issued (gm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder="12.500"
                    value={goldIssued}
                    onChange={(e) => setGoldIssued(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Ornament Recd (gm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder="0.000"
                    value={ornamentReceived}
                    onChange={(e) => setOrnamentReceived(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-right font-mono text-sm font-bold text-emerald-800 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Approved Wastage (gm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder={autoWastage.toFixed(3)}
                    value={wastageOverride}
                    onChange={(e) => setWastageOverride(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-right font-mono text-sm font-bold text-red-700 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              {/* Live Fine-Gold Math Preview */}
              <div className="grid grid-cols-4 gap-2 rounded-xl border border-[#D4AF37]/50 bg-[#FEF9EC] p-3 text-center font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[10px] font-sans font-semibold text-[#6E6354]">Fine Issued</div>
                  <div className="font-bold text-[#0B132B]">{previewFineIssued.toFixed(3)}g</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans font-semibold text-[#6E6354]">Fine Recd</div>
                  <div className="font-bold text-emerald-700">{previewFineReceived.toFixed(3)}g</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans font-semibold text-[#6E6354]">Fine Wastage</div>
                  <div className="font-bold text-red-700">{previewFineWastage.toFixed(3)}g</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans font-semibold text-[#6E6354]">Net Fine Bal</div>
                  <div className="font-extrabold text-[#B8860B]">{previewNetFineBal.toFixed(3)}g</div>
                </div>
              </div>

              {/* Majuri (Labour) Payable & Paid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Majuri / Labour Total (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={majuriAmount}
                    onChange={(e) => setMajuriAmount(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Majuri Paid (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={majuriPaid}
                    onChange={(e) => setMajuriPaid(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-right font-mono text-sm font-bold text-emerald-700 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <div className="flex h-10 items-center justify-between rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] px-3">
                    <span className="text-[11px] font-semibold text-[#6E6354]">Pending:</span>
                    <span className="font-mono text-sm font-extrabold text-rose-700 tabular-nums">
                      {formatINR(Math.max(0, round2(parsedMajuriAmt - parsedMajuriPaid)), false)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as KarigorStatus)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  >
                    <option value="IN_PROGRESS">In Progress (With Karigor)</option>
                    <option value="RECEIVED">Ornament Received</option>
                    <option value="SETTLED">Settled</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Remarks / Majuri Note
                  </label>
                  <input
                    type="text"
                    placeholder="Optional design or wastage note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary h-10 px-4 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-gold h-10 px-5 text-xs font-bold disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingEntry ? 'Update Entry' : 'Save Karigor Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
