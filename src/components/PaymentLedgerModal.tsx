import React, { useState } from 'react';
import {
  Check,
  FileText,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Invoice, PaymentHistoryEntry, PaymentMode, ShopSettings } from '../types';
import {
  formatDateDisplay,
  formatINR,
  normalizePaymentHistory,
  round2,
  sumPaymentHistory,
} from '../utils/calculations';

interface PaymentLedgerModalProps {
  invoice: Invoice | null;
  settings: ShopSettings;
  onClose: () => void;
  onUpdatePaymentHistory: (
    invoiceNumber: string,
    nextHistory: PaymentHistoryEntry[]
  ) => Promise<Invoice | null>;
  onOpenStatement: (invoice: Invoice) => void;
}

const MODES: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Split/Due'];

export const PaymentLedgerModal: React.FC<PaymentLedgerModalProps> = ({
  invoice,
  onClose,
  onUpdatePaymentHistory,
  onOpenStatement,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editMode, setEditMode] = useState<PaymentMode>('Cash');
  const [editNote, setEditNote] = useState('');
  const [editAmount, setEditAmount] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newAmount, setNewAmount] = useState('');
  const [newMode, setNewMode] = useState<PaymentMode>('Cash');
  const [newNote, setNewNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!invoice) return null;

  const history = normalizePaymentHistory(invoice);
  const paidTotal = sumPaymentHistory(history);
  const grandTotal = round2(Number(invoice.grandTotal) || 0);
  const dueTotal = round2(Math.max(0, grandTotal - paidTotal));

  const startEdit = (entry: PaymentHistoryEntry) => {
    setEditingId(entry.id);
    setEditDate(entry.date);
    setEditMode(entry.mode);
    setEditNote(entry.note);
    setEditAmount(String(entry.amount));
    setConfirmDeleteId(null);
    setErrorMsg(null);
  };

  const handleSaveEdit = async (id: string) => {
    const parsedAmt = round2(Number(editAmount) || 0);
    if (parsedAmt <= 0) {
      setErrorMsg('Amount must be greater than 0.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    const nextHistory = history.map((item) =>
      item.id === id
        ? {
            ...item,
            date: editDate || invoice.date,
            mode: editMode,
            note: editNote.trim(),
            amount: parsedAmt,
          }
        : item
    );
    await onUpdatePaymentHistory(invoice.invoiceNumber, nextHistory);
    setEditingId(null);
    setSaving(false);
  };

  const handleDeleteEntry = async (id: string) => {
    setSaving(true);
    setErrorMsg(null);
    const nextHistory = history.filter((item) => item.id !== id);
    await onUpdatePaymentHistory(invoice.invoiceNumber, nextHistory);
    setConfirmDeleteId(null);
    setSaving(false);
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmt = round2(Number(newAmount) || 0);
    if (parsedAmt <= 0) {
      setErrorMsg('Please enter an amount greater than 0.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);

    const newEntry: PaymentHistoryEntry = {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: newDate || new Date().toISOString().slice(0, 10),
      amount: parsedAmt,
      mode: newMode,
      note: newNote.trim() || (invoice.billMode === 'ESTIMATE' ? 'Advance / Installment' : 'Due Payment'),
    };
    const nextHistory = [...history, newEntry];
    await onUpdatePaymentHistory(invoice.invoiceNumber, nextHistory);
    setNewAmount('');
    setNewNote('');
    setSaving(false);
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div>
            <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
              Payment Ledger &amp; History · {invoice.invoiceNumber}
            </h3>
            <p className="text-xs text-[#C7CDD8]">
              {invoice.customerName || 'Walk-in Customer'}
              {invoice.customerId ? ` (${invoice.customerId})` : ''}
              {invoice.customerMobile ? ` · ${invoice.customerMobile}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment ledger"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto bg-[#FAF7F2]/40 p-5">
          {/* Totals Strip + Statement Action */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E8DFD1] bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <div className="text-[11px] font-semibold text-[#6E6354]">Grand Total</div>
                <div className="font-mono text-base font-extrabold text-[#0B132B] tabular-nums">
                  {formatINR(grandTotal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#6E6354]">Total Paid</div>
                <div className="font-mono text-base font-extrabold text-emerald-700 tabular-nums">
                  {formatINR(paidTotal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-[#6E6354]">Remaining Due</div>
                <div
                  className={`font-mono text-base font-extrabold tabular-nums ${
                    dueTotal > 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {formatINR(dueTotal)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenStatement(invoice)}
              className="btn-navy inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold"
            >
              <FileText className="h-4 w-4 text-[#D4AF37]" />
              Generate Payment Statement (PDF / Print / WhatsApp)
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {errorMsg}
            </div>
          )}

          {/* Recorded Payments Table */}
          <div className="overflow-hidden rounded-xl border border-[#E8DFD1] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                    <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                    <th className="px-2 py-2.5">Date</th>
                    <th className="px-2 py-2.5">Mode</th>
                    <th className="px-2 py-2.5">Note</th>
                    <th className="px-2 py-2.5 text-right">Amount (₹)</th>
                    <th className="py-2.5 pl-2 pr-4 text-right w-32">Edit / Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DFD1]">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[#6E6354]">
                        No payment installments recorded yet. Use the form below to add an advance or payment.
                      </td>
                    </tr>
                  ) : (
                    history.map((entry, idx) => {
                      const isRowEditing = editingId === entry.id;
                      return (
                        <tr key={entry.id} className="hover:bg-[#FEF9EC]/60">
                          <td className="py-2.5 pl-4 pr-2 font-mono text-xs text-[#8A7E6E]">
                            {idx + 1}
                          </td>

                          <td className="px-2 py-2.5">
                            {isRowEditing ? (
                              <input
                                type="date"
                                value={editDate}
                                onChange={(e) => setEditDate(e.target.value)}
                                className="h-9 rounded-md border border-[#E8DFD1] px-2 font-mono text-xs focus:border-[#D4AF37] focus:outline-none"
                              />
                            ) : (
                              <span className="font-mono text-xs text-[#4A433B] tabular-nums">
                                {formatDateDisplay(entry.date)}
                              </span>
                            )}
                          </td>

                          <td className="px-2 py-2.5">
                            {isRowEditing ? (
                              <select
                                value={editMode}
                                onChange={(e) => setEditMode(e.target.value as PaymentMode)}
                                className="h-9 rounded-md border border-[#E8DFD1] bg-white px-2 text-xs font-semibold focus:border-[#D4AF37] focus:outline-none"
                              >
                                {MODES.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-xs font-semibold text-[#0B132B]">
                                {entry.mode}
                              </span>
                            )}
                          </td>

                          <td className="px-2 py-2.5">
                            {isRowEditing ? (
                              <input
                                type="text"
                                value={editNote}
                                onChange={(e) => setEditNote(e.target.value)}
                                className="h-9 w-full rounded-md border border-[#E8DFD1] px-2 text-xs focus:border-[#D4AF37] focus:outline-none"
                              />
                            ) : (
                              <span className="text-xs text-[#5C5346]">{entry.note || '—'}</span>
                            )}
                          </td>

                          <td className="px-2 py-2.5 text-right">
                            {isRowEditing ? (
                              <input
                                type="number"
                                step="any"
                                min="1"
                                value={editAmount}
                                onChange={(e) => setEditAmount(e.target.value)}
                                className="h-9 w-28 rounded-md border border-[#D4AF37] px-2 text-right font-mono text-xs font-bold tabular-nums focus:outline-none"
                              />
                            ) : (
                              <span className="font-mono font-bold text-[#0B132B] tabular-nums">
                                {formatINR(entry.amount)}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 pl-2 pr-4 text-right">
                            {isRowEditing ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleSaveEdit(entry.id)}
                                  title="Save edit"
                                  className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="inline-flex h-8 items-center rounded-md border border-[#E8DFD1] px-2 text-xs font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : confirmDeleteId === entry.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleDeleteEntry(entry.id)}
                                  className="h-8 rounded-md bg-red-600 px-2.5 text-xs font-bold text-white hover:bg-red-700"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-8 rounded-md border border-[#E8DFD1] px-2 text-xs font-semibold text-[#5C5346]"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startEdit(entry)}
                                  title="Edit payment entry"
                                  aria-label="Edit payment entry"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E8DFD1] text-[#0B132B] hover:bg-[#FEF9EC] hover:text-[#B8860B]"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(entry.id)}
                                  title="Delete payment entry"
                                  aria-label="Delete payment entry"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E8DFD1] text-[#8A7E6E] hover:bg-red-50 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Add New Payment / Advance Form */}
          <form
            onSubmit={handleAddPayment}
            className="rounded-xl border border-[#D4AF37]/50 bg-[#FEF9EC]/60 p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display text-base font-bold text-[#0B132B]">
                + Add New Payment / Advance
              </h4>
              {dueTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setNewAmount(String(dueTotal))}
                  className="text-xs font-bold text-[#B8860B] hover:underline"
                >
                  Fill Remaining Due ({formatINR(dueTotal)})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Date</label>
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-2.5 font-mono text-xs focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  placeholder="0"
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Mode</label>
                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value as PaymentMode)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-2 text-xs font-semibold focus:border-[#D4AF37] focus:outline-none"
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-4">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Note (e.g., 2nd Advance)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="2nd Advance / Delivery Payment"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    className="h-10 flex-1 rounded-lg border border-[#E8DFD1] bg-white px-2.5 text-xs focus:border-[#D4AF37] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-gold inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold disabled:opacity-60"
                  >
                    <Plus className="h-4 w-4" />
                    Add
                  </button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
