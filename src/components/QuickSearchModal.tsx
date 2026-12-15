import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Gem,
  Receipt,
  Search,
  User,
  X,
} from 'lucide-react';
import { Customer, Invoice, StockItem } from '../types';
import {
  formatDateDisplay,
  formatINR,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
} from '../utils/calculations';

interface QuickSearchModalProps {
  open: boolean;
  bills: Invoice[];
  customers: Customer[];
  stockItems: StockItem[];
  canViewBills: boolean;
  canViewCustomers: boolean;
  canViewStock: boolean;
  onClose: () => void;
  onSelectBill: (invoice: Invoice) => void;
  onSelectCustomer: (customer: Customer) => void;
  onSelectStock: (stockItem: StockItem) => void;
}

type SearchResultItem =
  | {
      kind: 'bill';
      id: string;
      title: string;
      subtitle: string;
      metaRight: string;
      subRight?: string;
      invoice: Invoice;
    }
  | {
      kind: 'customer';
      id: string;
      title: string;
      subtitle: string;
      metaRight: string;
      subRight?: string;
      customer: Customer;
    }
  | {
      kind: 'stock';
      id: string;
      title: string;
      subtitle: string;
      metaRight: string;
      subRight?: string;
      stockItem: StockItem;
    };

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  bills,
  customers,
  stockItems,
  canViewBills,
  canViewCustomers,
  canViewStock,
  onClose,
  onSelectBill,
  onSelectCustomer,
  onSelectStock,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const out: SearchResultItem[] = [];

    if (canViewBills) {
      const matchedBills = (q
        ? bills.filter((b) => {
            const hay = `${b.invoiceNumber} ${b.customerName} ${b.customerMobile} ${b.billMode} ${b.items
              .map((i) => `${i.itemName} ${i.huidCode || ''} ${i.stockTagCode || ''}`)
              .join(' ')}`.toLowerCase();
            return hay.includes(q);
          })
        : bills
      ).slice(0, q ? 8 : 5);

      for (const b of matchedBills) {
        const modeLabel = isConvertedOrderInvoice(b)
          ? 'Converted Order'
          : isAdvanceOrderInvoice(b)
            ? 'Advance Order'
            : b.billMode === 'TAX_INVOICE'
              ? 'Tax Invoice'
              : b.billMode === 'OPENING_DUE'
                ? 'Purono Khata'
                : 'Cash Memo';
        const due = Math.max(0, Number(b.balanceDue ?? b.dueAmount) || 0);
        out.push({
          kind: 'bill',
          id: `bill-${b.invoiceNumber}`,
          title: `${b.invoiceNumber} · ${b.customerName || 'Walk-in Customer'}`,
          subtitle: `${modeLabel} · ${formatDateDisplay(b.date)}${
            b.customerMobile ? ` · ${b.customerMobile}` : ''
          }${b.status === 'CANCELLED' ? ' · CANCELLED' : ''}`,
          metaRight: formatINR(b.grandTotal, false),
          subRight: due > 0.5 && b.status !== 'CANCELLED' ? `Due ${formatINR(due, false)}` : 'Settled',
          invoice: b,
        });
      }
    }

    if (canViewCustomers) {
      const matchedCustomers = (q
        ? customers.filter((c) => {
            const hay = `${c.name} ${c.mobile} ${c.customerId} ${c.address || ''}`.toLowerCase();
            return hay.includes(q);
          })
        : customers
      ).slice(0, q ? 6 : 3);

      for (const c of matchedCustomers) {
        out.push({
          kind: 'customer',
          id: `cust-${c.customerId || c.mobile || c.name}`,
          title: c.name,
          subtitle: `${c.mobile || 'No mobile'}${c.address ? ` · ${c.address}` : ''}`,
          metaRight: `${c.totalBills || 0} bill${c.totalBills === 1 ? '' : 's'}`,
          subRight: c.totalSpent > 0 ? formatINR(c.totalSpent, false) : 'Customer',
          customer: c,
        });
      }
    }

    if (canViewStock) {
      const matchedStock = (q
        ? stockItems.filter((s) => {
            const hay = `${s.tagCode} ${s.huidCode || ''} ${s.itemName} ${s.metalCategory}`.toLowerCase();
            return hay.includes(q);
          })
        : stockItems.filter((s) => s.status === 'AVAILABLE')
      ).slice(0, q ? 6 : 3);

      for (const s of matchedStock) {
        out.push({
          kind: 'stock',
          id: `stock-${s.id}`,
          title: `${s.tagCode} · ${s.itemName}`,
          subtitle: `${s.metalCategory} · ${Number(s.netWeight || 0).toFixed(3)} g${
            s.huidCode ? ` · HUID ${s.huidCode}` : ''
          } · ${s.status}`,
          metaRight: `${s.pieceCount} pc${s.pieceCount === 1 ? '' : 's'}`,
          subRight: s.stockType === 'BULK' ? 'Bulk Tray' : 'Tagged',
          stockItem: s,
        });
      }
    }

    return out;
  }, [query, bills, customers, stockItems, canViewBills, canViewCustomers, canViewStock]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelectItem = (item: SearchResultItem) => {
    onClose();
    if (item.kind === 'bill') {
      onSelectBill(item.invoice);
    } else if (item.kind === 'customer') {
      onSelectCustomer(item.customer);
    } else {
      onSelectStock(item.stockItem);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0
        );
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        handleSelectItem(results[activeIndex]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, results, activeIndex]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-[#0B132B]/70 px-3 pt-12 pb-6 backdrop-blur-xs sm:pt-20"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick counter search"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white text-[#0B132B] shadow-2xl"
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-[#E8DFD1] bg-[#FAF7F2] px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-[#B8860B]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer name, mobile, invoice no, tag ID, or HUID..."
            className="w-full bg-transparent text-sm font-medium text-[#0B132B] placeholder:text-[#8A7E6E] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-md px-2 py-1 text-[11px] font-semibold text-[#6E6354] hover:bg-[#EFE7DA]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick search"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6E6354] hover:bg-[#EFE7DA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-semibold text-[#0B132B]">
                No matching bills, customers, or stock tags found
              </p>
              <p className="mt-1 text-xs text-[#6E6354]">
                Try a 10-digit mobile number, invoice number (e.g. INV-2026), or ready stock tag code.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {!query.trim() && (
                <div className="px-3 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#8A7E6E]">
                  Recent Counter Activity &amp; Vault Quick Jump
                </div>
              )}
              {results.map((item, idx) => {
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelectItem(item)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      isSelected ? 'bg-[#FEF9EC] ring-1 ring-[#D4AF37]/60' : 'hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          item.kind === 'bill'
                            ? 'bg-[#102A43] text-[#93C5FD]'
                            : item.kind === 'customer'
                              ? 'bg-[#0B132B] text-[#D4AF37]'
                              : 'bg-[#063B2C] text-[#6EE7B7]'
                        }`}
                      >
                        {item.kind === 'bill' ? (
                          <Receipt className="h-4 w-4" />
                        ) : item.kind === 'customer' ? (
                          <User className="h-4 w-4" />
                        ) : (
                          <Gem className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[#0B132B]">
                          {item.title}
                        </div>
                        <div className="truncate text-xs text-[#6E6354]">{item.subtitle}</div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5 text-right">
                      <div>
                        <div className="font-mono text-xs font-bold text-[#0B132B] tabular-nums">
                          {item.metaRight}
                        </div>
                        {item.subRight && (
                          <div className="text-[10px] font-semibold text-[#8A7E6E] tabular-nums">
                            {item.subRight}
                          </div>
                        )}
                      </div>
                      <ArrowRight
                        className={`h-3.5 w-3.5 ${
                          isSelected ? 'text-[#B8860B]' : 'text-slate-300'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8DFD1] bg-[#FAF7F2] px-4 py-2 text-[11px] text-[#6E6354]">
          <span>↑↓ Navigate · Enter to open · Esc to close</span>
          <span className="font-mono text-[10px] font-semibold text-[#8A7E6E]">
            {bills.length} bills · {customers.length} customers · {stockItems.length} stock
          </span>
        </div>
      </div>
    </div>
  );
};
