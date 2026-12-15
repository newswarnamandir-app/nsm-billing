import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Hammer,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { KarigorEntry, KarigorStatus } from '../types';
import { formatDateDisplay, getTodayIST, round3 } from '../utils/calculations';
import { exportRowsToCsvWithBom } from '../utils/exportUtils';

interface KarigorLedgerTabProps {
  entries: KarigorEntry[];
  isAdmin: boolean;
  onSaveEntry: (entry: KarigorEntry) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
}

const METAL_OPTIONS = [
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

export const KarigorLedgerTab: React.FC<KarigorLedgerTabProps> = ({
  entries,
  isAdmin,
  onSaveEntry,
  onDeleteEntry,
}) => {
  const todayIso = getTodayIST();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | KarigorStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<KarigorEntry | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state
  const [date, setDate] = useState(todayIso);
  const [karigorName, setKarigorName] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [metal, setMetal] = useState('Gold 22K');
  const [goldIssued, setGoldIssued] = useState('');
  const [ornamentReceived, setOrnamentReceived] = useState('');
  const [wastageOverride, setWastageOverride] = useState('');
  const [status, setStatus] = useState<KarigorStatus>('IN_PROGRESS');
  const [note, setNote] = useState('');

  const knownKarigors = useMemo(() => {
    const names = new Set<string>();
    for (const e of entries) {
      if (e.karigorName.trim()) names.add(e.karigorName.trim());
    }
    return Array.from(names).sort();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...entries]
      .filter((e) => {
        if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
        if (!q) return true;
        return (
          e.karigorName.toLowerCase().includes(q) ||
          e.orderRef.toLowerCase().includes(q) ||
          e.metal.toLowerCase().includes(q) ||
          (e.note || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [entries, search, statusFilter]);

  const kpis = useMemo(() => {
    let activeGoldWithKarigors = 0;
    let totalIssued = 0;
    let totalReceived = 0;
    let totalWastage = 0;
    let activeCount = 0;

    for (const e of entries) {
      const issued = Number(e.goldIssuedGm) || 0;
      const received = Number(e.ornamentReceivedGm) || 0;
      const wastage = Number(e.wastageLossGm) || 0;
      totalIssued += issued;
      totalReceived += received;
      totalWastage += wastage;
      if (e.status === 'IN_PROGRESS') {
        activeCount += 1;
        activeGoldWithKarigors += Math.max(0, issued - received);
      }
    }

    return {
      activeCount,
      activeGoldWithKarigors: round3(activeGoldWithKarigors),
      totalIssued: round3(totalIssued),
      totalReceived: round3(totalReceived),
      totalWastage: round3(totalWastage),
    };
  }, [entries]);

  const openNewModal = () => {
    setEditingEntry(null);
    setDate(todayIso);
    setKarigorName('');
    setOrderRef('');
    setMetal('Gold 22K');
    setGoldIssued('');
    setOrnamentReceived('0');
    setWastageOverride('');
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
    setGoldIssued(String(entry.goldIssuedGm || 0));
    setOrnamentReceived(String(entry.ornamentReceivedGm || 0));
    setWastageOverride(entry.wastageLossGm ? String(entry.wastageLossGm) : '');
    setStatus(presetStatus || entry.status);
    setNote(entry.note || '');
    setModalOpen(true);
  };

  const parsedIssued = Math.max(0, round3(parseFloat(goldIssued) || 0));
  const parsedReceived = Math.max(0, round3(parseFloat(ornamentReceived) || 0));
  const autoWastage =
    parsedReceived > 0 ? round3(Math.max(0, parsedIssued - parsedReceived)) : 0;
  const effectiveWastage =
    wastageOverride.trim() !== ''
      ? Math.max(0, round3(parseFloat(wastageOverride) || 0))
      : autoWastage;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!karigorName.trim() || parsedIssued <= 0) return;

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
      'Karigor_Gold_Ledger',
      [
        'Date',
        'Karigor Name',
        'Order / Ref',
        'Metal',
        'Gold Issued (gm)',
        'Ornament Received (gm)',
        'Wastage / Loss (gm)',
        'Status',
        'Notes',
      ],
      filteredEntries.map((e) => [
        e.date,
        e.karigorName,
        e.orderRef,
        e.metal,
        round3(e.goldIssuedGm).toFixed(3),
        round3(e.ornamentReceivedGm).toFixed(3),
        round3(e.wastageLossGm).toFixed(3),
        STATUS_LABELS[e.status],
        e.note || '',
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <h2 className="font-display flex items-center gap-2 text-xl font-bold text-[#0B132B]">
            <Hammer className="h-5 w-5 text-[#B8860B]" />
            Karigor Gold Ledger (Workshop Issue &amp; Return)
          </h2>
          <p className="text-xs text-[#6E6354]">
            Track raw gold issued to karigors, finished ornaments received, and making wastage/loss per order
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
            onClick={openNewModal}
            className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-4 text-xs font-bold"
          >
            <Plus className="h-4 w-4" />
            Issue Gold to Karigor
          </button>
        </div>
      </section>

      {/* 4 Summary KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">
            Active Gold with Karigors ({kpis.activeCount} jobs)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
            {kpis.activeGoldWithKarigors.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">Pending return from workshop</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Metal Issued</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {kpis.totalIssued.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">Across {entries.length} ledger entries</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Ornaments Received</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-700 tabular-nums">
            {kpis.totalReceived.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">Finished weight weighed in</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Cumulative Wastage / Loss</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-red-700 tabular-nums">
            {kpis.totalWastage.toFixed(3)} g
          </div>
          <div className="mt-1 text-[11px] text-[#8A7E6E]">
            {kpis.totalIssued > 0
              ? `${((kpis.totalWastage / kpis.totalIssued) * 100).toFixed(2)}% of total issued`
              : '0.00% wastage ratio'}
          </div>
        </div>
      </section>

      {/* Search & Status Filter */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
          <input
            type="text"
            placeholder="Search by Karigor Name, Order Ref, or Metal..."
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
              Log gold or silver issued to your karigor for custom orders so you never lose track of workshop metal weight and wastage.
            </p>
            {entries.length === 0 && (
              <button
                type="button"
                onClick={openNewModal}
                className="btn-gold mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-bold"
              >
                <Plus className="h-4 w-4" />
                Issue First Gold Entry
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                  <th className="py-3.5 pl-5 pr-3">Date</th>
                  <th className="px-3 py-3.5">Karigor Name</th>
                  <th className="px-3 py-3.5">Order / Ref</th>
                  <th className="px-3 py-3.5 text-right">Gold Issued (gm)</th>
                  <th className="px-3 py-3.5 text-right">Ornament Received (gm)</th>
                  <th className="px-3 py-3.5 text-right">Wastage / Loss (gm)</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD1] text-sm">
                {filteredEntries.map((entry) => (
                  <tr key={entry.id} className="transition-colors hover:bg-[#FEF9EC]/60">
                    <td className="py-3 pl-5 pr-3 font-mono text-xs text-[#5C5346] tabular-nums">
                      {formatDateDisplay(entry.date)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-[#0B132B]">{entry.karigorName}</div>
                      <div className="text-xs text-[#6E6354]">{entry.metal}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-mono text-xs font-bold text-[#785106]">
                        {entry.orderRef}
                      </div>
                      {entry.note && (
                        <div className="mt-0.5 text-xs text-[#6E6354]">{entry.note}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-[#0B132B] tabular-nums">
                      {round3(entry.goldIssuedGm).toFixed(3)} g
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-emerald-700 tabular-nums">
                      {entry.ornamentReceivedGm > 0
                        ? `${round3(entry.ornamentReceivedGm).toFixed(3)} g`
                        : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-bold text-red-700 tabular-nums">
                      {entry.wastageLossGm > 0
                        ? `${round3(entry.wastageLossGm).toFixed(3)} g`
                        : '0.000 g'}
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Issue / Return Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/30 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  {editingEntry ? 'Update Karigor Entry / Record Return' : 'Issue Gold to Karigor'}
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Auto-computes making wastage when finished ornament weight is entered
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Order No / Item Ref *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ORD-2026-004 · Bridal Bala"
                    value={orderRef}
                    onChange={(e) => setOrderRef(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Metal</label>
                  <select
                    value={metal}
                    onChange={(e) => setMetal(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  >
                    {METAL_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Gold Issued (gm) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.001"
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
                    Wastage / Loss (gm)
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
