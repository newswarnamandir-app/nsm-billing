import React, { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  FileSpreadsheet,
  Gem,
  Landmark,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AppTab,
  BillMode,
  BondhokiLoan,
  Invoice,
  ShopSettings,
  StaffPermissionKey,
  StockItem,
  SwarnaSanchayScheme,
} from '../types';
import {
  formatINR,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  isOpeningDueInvoice,
  isRevenueCountingBill,
  round2,
  round3,
} from '../utils/calculations';

interface HomeHubTabProps {
  settings: ShopSettings;
  userName: string;
  userRole: string;
  isAdmin: boolean;
  canUseTab: (perm: StaffPermissionKey) => boolean;
  bills: Invoice[];
  stockItems: StockItem[];
  bondhokiLoans: BondhokiLoan[];
  schemes: SwarnaSanchayScheme[];
  hasUnsavedDraft: boolean;
  draftInvoice: Invoice;
  onStartBillMode: (mode: Extract<BillMode, 'CASH_MEMO' | 'ORDER' | 'TAX_INVOICE'>) => void;
  onViewOrders: () => void;
  onResumeDraft: () => void;
  onClearDraft: () => void;
  onNavigateTab: (tab: AppTab) => void;
}

interface QuickActionCard {
  id: string;
  title: string;
  subtitle: string;
  metricLabel: string;
  metricValue: string;
  icon: React.ReactNode;
  featured?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onClick: () => void;
}

export const HomeHubTab: React.FC<HomeHubTabProps> = ({
  settings,
  userName,
  userRole,
  isAdmin,
  canUseTab,
  bills,
  stockItems,
  bondhokiLoans,
  schemes,
  hasUnsavedDraft,
  draftInvoice,
  onStartBillMode,
  onViewOrders,
  onResumeDraft,
  onClearDraft,
  onNavigateTab,
}) => {
  const todayStr = getTodayIST();

  const stats = useMemo(() => {
    let todaySalesCount = 0;
    let todayRevenue = 0;
    let activeOrdersCount = 0;
    let pendingDuesCount = 0;
    let pendingDuesTotal = 0;
    let gstBillsCount = 0;

    for (const b of bills) {
      if (b.status === 'CANCELLED' || isConvertedOrderInvoice(b)) continue;
      const isOrder = isAdvanceOrderInvoice(b);
      const isOpening = isOpeningDueInvoice(b);
      const due = Math.max(0, Number(b.balanceDue ?? b.dueAmount) || 0);

      if (!isOrder && due > 0.5) {
        pendingDuesCount += 1;
        pendingDuesTotal += due;
      }
      if (isOrder) {
        activeOrdersCount += 1;
      }
      if (isRevenueCountingBill(b) && b.billMode === 'TAX_INVOICE') {
        gstBillsCount += 1;
      }
      if (isRevenueCountingBill(b) && b.date === todayStr) {
        todaySalesCount += 1;
        todayRevenue += Number(b.grandTotal) || 0;
      }
      void isOpening;
    }

    const availableStock = stockItems.filter((s) => s.status === 'AVAILABLE');
    const availableStockPieces = availableStock.reduce(
      (sum, s) => sum + Math.max(0, Number(s.pieceCount) || 0),
      0
    );
    const availableGoldGm = round3(
      availableStock
        .filter((s) => s.metalCategory.startsWith('Gold'))
        .reduce((sum, s) => sum + Math.max(0, Number(s.netWeight) || 0), 0)
    );

    const activeLoans = bondhokiLoans.filter((l) => l.status === 'ACTIVE');
    const activeLoansPrincipal = round2(
      activeLoans.reduce((sum, l) => sum + Math.max(0, Number(l.principalAmount) || 0), 0)
    );

    const activeSchemes = schemes.filter((s) => s.status === 'ACTIVE' || s.status === 'MATURED');

    return {
      todaySalesCount,
      todayRevenue: round2(todayRevenue),
      activeOrdersCount,
      pendingDuesCount,
      pendingDuesTotal: round2(pendingDuesTotal),
      gstBillsCount,
      availableStockPieces,
      availableGoldGm,
      activeLoansCount: activeLoans.length,
      activeLoansPrincipal,
      activeSchemesCount: activeSchemes.length,
    };
  }, [bills, stockItems, bondhokiLoans, schemes, todayStr]);

  const canBill = canUseTab('new-bill');
  const canStock = canUseTab('ready-stock');
  const canKhata = canUseTab('bakir-khata');
  const canBondhoki = settings.enableBondhoki && canUseTab('bondhoki');
  const canScheme = settings.enableScheme && canUseTab('swarna-sanchay');
  const canDashboard = canUseTab('dashboard');

  const cards: QuickActionCard[] = [
    {
      id: 'cash-memo',
      title: 'Cash Memo (Non-GST)',
      subtitle: 'Clean Non-GST counter bill with Old Gold/Silver exchange & split payments',
      metricLabel: 'Today Sales',
      metricValue: `${stats.todaySalesCount} bill${stats.todaySalesCount === 1 ? '' : 's'} today`,
      icon: <Receipt className="h-6 w-6" />,
      featured: true,
      disabled: !canBill,
      disabledReason: 'Billing restricted for this account',
      onClick: () => onStartBillMode('CASH_MEMO'),
    },
    {
      id: 'advance-order',
      title: 'Advance Order',
      subtitle: 'Book custom ornaments with delivery date, exchange & 60% auto rate lock',
      metricLabel: 'Open Orders',
      metricValue: `${stats.activeOrdersCount} active`,
      icon: <CalendarClock className="h-6 w-6" />,
      disabled: !canBill,
      disabledReason: 'Billing restricted for this account',
      onClick: () => onStartBillMode('ORDER'),
    },
    {
      id: 'tax-invoice',
      title: 'Tax Invoice (GST 3%)',
      subtitle: 'CGST 1.5% + SGST 1.5% compliant invoice with HUID & PAN checks',
      metricLabel: 'GST Register',
      metricValue: `${stats.gstBillsCount} invoice${stats.gstBillsCount === 1 ? '' : 's'}`,
      icon: <FileSpreadsheet className="h-6 w-6" />,
      disabled: !canBill,
      disabledReason: 'Billing restricted for this account',
      onClick: () => onStartBillMode('TAX_INVOICE'),
    },
    {
      id: 'ready-stock',
      title: 'Ready Stock',
      subtitle: 'Tagged single pieces, HUID tags & bulk weight tray pools',
      metricLabel: 'Vault Gold',
      metricValue: `${stats.availableGoldGm.toFixed(2)} g · ${stats.availableStockPieces} pcs`,
      icon: <Gem className="h-6 w-6" />,
      disabled: !canStock,
      disabledReason: 'Stock access restricted',
      onClick: () => onNavigateTab('ready-stock'),
    },
    {
      id: 'bakir-khata',
      title: 'Bakir Khata',
      subtitle: 'Customer dues, Purono Khata opening balances & WhatsApp reminders',
      metricLabel: 'Pending Dues',
      metricValue:
        stats.pendingDuesTotal > 0
          ? `${formatINR(stats.pendingDuesTotal, false)} (${stats.pendingDuesCount})`
          : 'All Clear',
      icon: <BookOpen className="h-6 w-6" />,
      disabled: !canKhata,
      disabledReason: 'Khata access restricted',
      onClick: () => onNavigateTab('bakir-khata'),
    },
    {
      id: 'bondhoki',
      title: 'Bondhoki (Gold Loan)',
      subtitle: 'Girvi pledges, live monthly interest calculation & release receipts',
      metricLabel: 'Active Pledges',
      metricValue: canBondhoki
        ? `${stats.activeLoansCount} · ${formatINR(stats.activeLoansPrincipal, false)}`
        : 'Module Off',
      icon: <Landmark className="h-6 w-6" />,
      disabled: !canBondhoki,
      disabledReason: settings.enableBondhoki
        ? 'Bondhoki restricted for this account'
        : 'Enable Bondhoki in Settings',
      onClick: () => onNavigateTab('bondhoki'),
    },
    {
      id: 'swarna-sanchay',
      title: 'Swarna Sanchay',
      subtitle: 'Monthly gold savings schemes, passbook cards & maturity bonus',
      metricLabel: 'Active Schemes',
      metricValue: canScheme ? `${stats.activeSchemesCount} enrolled` : 'Module Off',
      icon: <Sparkles className="h-6 w-6" />,
      disabled: !canScheme,
      disabledReason: settings.enableScheme
        ? 'Scheme restricted for this account'
        : 'Enable Swarna Sanchay in Settings',
      onClick: () => onNavigateTab('swarna-sanchay'),
    },
    {
      id: 'galla-reports',
      title: "Today's Galla & Reports",
      subtitle: canDashboard
        ? 'Daily cashbox, CA GST ledger, AS-2 stock valuation & analytics'
        : 'View saved bills, orders, reprints & payment receipts',
      metricLabel: 'Today Turnover',
      metricValue: formatINR(stats.todayRevenue, false),
      icon: <BarChart3 className="h-6 w-6" />,
      disabled: !canDashboard && !canUseTab('saved-bills'),
      disabledReason: 'Reports restricted for this account',
      onClick: () => onNavigateTab(canDashboard ? 'dashboard' : 'saved-bills'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Unsaved Draft Recovery Banner (if mobile browser closed mid-bill) */}
      {hasUnsavedDraft && canBill && (
        <section className="flex flex-col justify-between gap-3 rounded-2xl border border-[#D4AF37] bg-[#FEF9EC] px-5 py-4 shadow-xs sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B132B] text-[#D4AF37]">
              <RotateCcw className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#0B132B]">
                Unsaved Bill Draft Restored ·{' '}
                <span className="font-mono text-[#B8860B]">{draftInvoice.invoiceNumber}</span>
              </div>
              <p className="mt-0.5 text-xs text-[#5C5346]">
                {draftInvoice.customerName
                  ? `Customer: ${draftInvoice.customerName}`
                  : 'In-progress counter bill'}{' '}
                · {draftInvoice.items.length} item{draftInvoice.items.length === 1 ? '' : 's'} · Total{' '}
                <strong className="font-mono text-[#0B132B] tabular-nums">
                  {formatINR(draftInvoice.grandTotal, false)}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResumeDraft}
              className="btn-gold inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold"
            >
              Resume Draft
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClearDraft}
              className="btn-danger-soft inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Draft
            </button>
          </div>
        </section>
      )}

      {/* Showroom Counter Welcome & Quick Status Strip */}
      <section className="overflow-hidden rounded-2xl border border-[#D4AF37]/45 bg-[#0B132B] text-white shadow-[0_18px_42px_-16px_rgba(11,19,43,0.4)]">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, #8C6209 0%, #D4AF37 40%, #F5E6C4 55%, #D4AF37 70%, #8C6209 100%)',
          }}
        />
        <div className="flex flex-col justify-between gap-4 px-5 py-5 sm:flex-row sm:items-center sm:px-7 sm:py-6">
          <div className="min-w-0">
            <div
              className="text-[11px] font-semibold tracking-[0.14em] text-[#D4AF37]"
              style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
            >
              লক্ষ্মী ঝাঁপি | Lokkhi Jhapi · Counter Desk
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-wide text-[#F5E6C4] sm:text-3xl">
              {settings.shopName}
              {settings.shopNameBn ? (
                <span
                  className="ml-2.5 text-lg font-semibold text-[#D4AF37]/90 sm:text-xl"
                  style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                >
                  ({settings.shopNameBn})
                </span>
              ) : null}
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              Welcome, <strong className="text-white">{userName}</strong> · {userRole} · Tap any
              counter module below to start working immediately.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 border-t border-white/10 pt-3 sm:border-t-0 sm:border-l sm:border-[#D4AF37]/25 sm:pl-6 sm:pt-0">
            <div>
              <div className="text-[11px] font-medium text-slate-300">Today&apos;s Billing</div>
              <div className="mt-0.5 font-mono text-lg font-extrabold text-[#F5E6C4] tabular-nums">
                {formatINR(stats.todayRevenue, false)}
              </div>
            </div>
            <div className="h-8 w-px bg-[#D4AF37]/25" />
            <div>
              <div className="text-[11px] font-medium text-slate-300">22K Gold Rate</div>
              <div className="mt-0.5 font-mono text-lg font-extrabold text-[#D4AF37] tabular-nums">
                ₹{Number(settings.defaultGold22kRate || 0).toLocaleString('en-IN')}/g
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8-Card Counter Quick-Action Home Grid */}
      <section aria-label="Counter Quick Actions">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 sm:gap-5">
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              disabled={card.disabled}
              onClick={card.onClick}
              title={card.disabled ? card.disabledReason : card.title}
              className={`group relative flex min-h-[172px] flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-150 focus-visible:ring-3 focus-visible:ring-[#D4AF37]/40 focus-visible:outline-none ${
                card.disabled
                  ? 'cursor-not-allowed border-[#E8DFD1] bg-white/55 opacity-55'
                  : card.featured
                    ? 'border-[#D4AF37] bg-white shadow-[0_12px_30px_-14px_rgba(184,134,11,0.3)] hover:-translate-y-0.5 hover:border-[#B8860B] hover:shadow-[0_16px_34px_-12px_rgba(184,134,11,0.4)]'
                    : 'border-[#E8DFD1] bg-white shadow-[0_10px_26px_-14px_rgba(11,19,43,0.1)] hover:-translate-y-0.5 hover:border-[#D4AF37] hover:shadow-[0_16px_32px_-14px_rgba(11,19,43,0.16)]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                      card.featured && !card.disabled
                        ? 'border-[#D4AF37] bg-gradient-to-br from-[#B8860B] to-[#D4AF37] text-white shadow-xs'
                        : 'border-[#E8DFD1] bg-[#FAF7F2] text-[#0B132B] group-hover:border-[#D4AF37] group-hover:bg-[#0B132B] group-hover:text-[#D4AF37]'
                    }`}
                  >
                    {card.icon}
                  </div>
                  <ArrowRight
                    className={`mt-1 h-4 w-4 transition-transform ${
                      card.disabled
                        ? 'text-slate-300'
                        : 'text-[#B8860B]/70 group-hover:translate-x-0.5 group-hover:text-[#B8860B]'
                    }`}
                  />
                </div>

                <h2 className="mt-4 font-display text-xl font-bold leading-snug text-[#0B132B]">
                  {card.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#6E6354]">{card.subtitle}</p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[#F1E9DC] pt-3 text-xs">
                <span className="font-medium text-[#8A7E6E]">{card.metricLabel}</span>
                <span className="font-mono font-bold text-[#0B132B] tabular-nums">
                  {card.metricValue}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Subtle Secondary Utilities Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8DFD1] bg-white px-5 py-3.5 text-xs text-[#6E6354]">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#B8860B]" />
          <span>
            Auto-draft protection &amp; local settings vault active
            {settings.gasWebAppUrl ? ' · Google Sheet cloud sync connected' : ''}.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canUseTab('saved-bills') && (
            <>
              <button
                type="button"
                onClick={onViewOrders}
                className="btn-navy inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold"
              >
                <CalendarClock className="h-3.5 w-3.5 text-[#D4AF37]" />
                View Orders
                {stats.activeOrdersCount > 0 && (
                  <span className="ml-0.5 rounded bg-[#D4AF37] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#0B132B]">
                    {stats.activeOrdersCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('saved-bills')}
                className="btn-secondary inline-flex min-h-[36px] items-center px-3 py-1.5 text-xs font-bold"
              >
                Saved Bills
              </button>
            </>
          )}
          {canKhata && (
            <button
              type="button"
              onClick={() => onNavigateTab('customers')}
              className="btn-secondary inline-flex min-h-[36px] items-center px-3 py-1.5 text-xs font-bold"
            >
              Customer Directory
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="btn-secondary inline-flex min-h-[36px] items-center px-3 py-1.5 text-xs font-bold"
            >
              Showroom Settings
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
