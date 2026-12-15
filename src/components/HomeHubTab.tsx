import React, { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  FileStack,
  Landmark,
  Receipt,
  RotateCcw,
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
  formatDateDisplay,
  formatINR,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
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
  onNewBondhoki: () => void;
  onNewScheme: () => void;
  onResumeDraft: () => void;
  onClearDraft: () => void;
  onNavigateTab: (tab: AppTab) => void;
}

function getGreetingIST(): string {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      hour12: false,
    }).format(new Date());
    const hour = Number(hourStr);
    if (hour >= 5 && hour < 12) return 'Good Morning';
    if (hour >= 12 && hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  } catch {
    return 'Welcome';
  }
}

export const HomeHubTab: React.FC<HomeHubTabProps> = ({
  settings,
  userName,
  userRole,
  canUseTab,
  bills,
  stockItems,
  bondhokiLoans,
  schemes,
  hasUnsavedDraft,
  draftInvoice,
  onStartBillMode,
  onViewOrders,
  onNewBondhoki,
  onNewScheme,
  onResumeDraft,
  onClearDraft,
  onNavigateTab,
}) => {
  const todayStr = getTodayIST();
  const greeting = getGreetingIST();

  const stats = useMemo(() => {
    let todaySalesCount = 0;
    let todayRevenue = 0;
    let activeOrdersCount = 0;
    let totalSavedCount = 0;
    let pendingDuesCount = 0;
    let pendingDuesTotal = 0;

    for (const b of bills) {
      if (b.status === 'CANCELLED' || isConvertedOrderInvoice(b)) continue;
      totalSavedCount += 1;
      const isOrder = isAdvanceOrderInvoice(b);
      const due = Math.max(0, Number(b.balanceDue ?? b.dueAmount) || 0);

      if (!isOrder && due > 0.5) {
        pendingDuesCount += 1;
        pendingDuesTotal += due;
      }
      if (isOrder) {
        activeOrdersCount += 1;
      }
      if (isRevenueCountingBill(b) && b.date === todayStr) {
        todaySalesCount += 1;
        todayRevenue += Number(b.grandTotal) || 0;
      }
    }

    const availableGoldGm = round3(
      stockItems
        .filter((s) => s.status === 'AVAILABLE' && s.metalCategory.startsWith('Gold'))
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
      totalSavedCount,
      pendingDuesCount,
      pendingDuesTotal: round2(pendingDuesTotal),
      availableGoldGm,
      activeLoansCount: activeLoans.length,
      activeLoansPrincipal,
      activeSchemesCount: activeSchemes.length,
    };
  }, [bills, stockItems, bondhokiLoans, schemes, todayStr]);

  const canBill = canUseTab('new-bill');
  const canSavedBills = canUseTab('saved-bills');
  const canKhata = canUseTab('bakir-khata');
  const canBondhoki = settings.enableBondhoki && canUseTab('bondhoki');
  const canScheme = settings.enableScheme && canUseTab('swarna-sanchay');
  const canDashboard = canUseTab('dashboard');

  return (
    <div className="space-y-6">
      {/* Unsaved Draft Recovery Strip (Mobile Accidental Close Guard) */}
      {hasUnsavedDraft && canBill && (
        <section className="flex flex-col justify-between gap-3 rounded-2xl border border-[#D4AF37] bg-[#FEF9EC] px-5 py-3.5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0B132B] text-[#D4AF37]">
              <RotateCcw className="h-4 w-4" />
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
              className="btn-gold inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-4 py-1.5 text-xs font-bold"
            >
              Resume Draft
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClearDraft}
              className="btn-danger-soft inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Draft
            </button>
          </div>
        </section>
      )}

      {/* Quiet Greeting Line + 2 Subtle Counter KPIs */}
      <section className="flex flex-col justify-between gap-4 border-b border-[#E8DFD1] pb-5 md:flex-row md:items-end">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#6E6354]">
            {greeting}, <strong className="font-semibold text-[#0B132B]">{userName}</strong> ·{' '}
            {userRole} · {formatDateDisplay(todayStr)}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0B132B] sm:text-3xl">
            {settings.shopName}
            {settings.shopNameBn ? (
              <span
                className="ml-2.5 text-lg font-semibold text-[#B8860B] sm:text-xl"
                style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
              >
                {settings.shopNameBn}
              </span>
            ) : null}
          </h1>
        </div>

        {/* 2 Subtle KPIs */}
        <div className="flex flex-wrap items-center gap-6 sm:gap-8">
          <div className="text-left md:text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8A7E6E]">
              Today&apos;s Billing
            </div>
            <div className="mt-0.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
              {formatINR(stats.todayRevenue, false)}
            </div>
            <div className="text-[11px] text-[#6E6354] tabular-nums">
              {stats.todaySalesCount} finalized bill{stats.todaySalesCount === 1 ? '' : 's'}
            </div>
          </div>

          <div className="h-10 w-px bg-[#E8DFD1]" />

          <button
            type="button"
            disabled={!canKhata}
            onClick={() => onNavigateTab('bakir-khata')}
            className="group text-left md:text-right disabled:cursor-default"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8A7E6E] group-hover:text-[#1D4ED8]">
              Pending Dues
            </div>
            <div
              className={`mt-0.5 font-mono text-xl font-extrabold tabular-nums ${
                stats.pendingDuesTotal > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {stats.pendingDuesTotal > 0 ? formatINR(stats.pendingDuesTotal, false) : '₹0'}
            </div>
            <div className="text-[11px] text-[#6E6354] tabular-nums">
              {stats.pendingDuesCount > 0
                ? `${stats.pendingDuesCount} open khata account${stats.pendingDuesCount === 1 ? '' : 's'}`
                : 'All dues settled'}
            </div>
          </button>
        </div>
      </section>

      {/* Asymmetric 5-Tile Luxury Counter Bento Grid (2 Hero Top + 3 Balanced Bottom) */}
      <section aria-label="Counter Launcher Hub" className="grid grid-cols-1 gap-5 lg:grid-cols-6">
        {/* TILE 1 (HERO): New Bill — Sovereign Obsidian (#0B132B) + 22K Gold (#B8860B) */}
        <div
          className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#B8860B]/60 bg-[#0B132B] text-white shadow-[0_18px_40px_-20px_rgba(11,19,43,0.55)] transition-all duration-150 lg:col-span-3 ${
            canBill ? 'hover:-translate-y-0.5 hover:border-[#D4AF37]' : 'opacity-60'
          }`}
        >
          <div
            className="h-1 w-full"
            style={{
              background: 'linear-gradient(90deg, #8C6209 0%, #D4AF37 50%, #8C6209 100%)',
            }}
          />

          <div className="flex flex-1 flex-col justify-between p-6">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#D4AF37]/45 bg-[#B8860B]/20 text-[#D4AF37]">
                  <Receipt className="h-6 w-6" />
                </div>
                <button
                  type="button"
                  disabled={!canBill}
                  onClick={() => onStartBillMode('CASH_MEMO')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/50 bg-[#B8860B] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#9E7208] disabled:cursor-not-allowed"
                >
                  <span>Start Billing</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={!canBill}
                onClick={() => onStartBillMode('CASH_MEMO')}
                className="mt-5 block w-full text-left focus:outline-none disabled:cursor-not-allowed"
              >
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D4AF37]">
                  Counter Desk · নতুন বিল
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F5E6C4] sm:text-[28px]">
                  New Bill
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  Create Cash Memo, book Advance Orders with 60% rate lock, or issue GST 3% Tax
                  Invoices with Old Gold exchange and split payments.
                </p>
              </button>

              {/* Direct 1-Tap Document Launchers */}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canBill}
                  onClick={() => onStartBillMode('CASH_MEMO')}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-[#D4AF37]/45 bg-white/10 px-3 py-1.5 text-xs font-bold text-[#F5E6C4] transition-colors hover:bg-[#D4AF37] hover:text-[#0B132B] disabled:cursor-not-allowed"
                >
                  Cash Memo (Non-GST)
                </button>
                <button
                  type="button"
                  disabled={!canBill}
                  onClick={() => onStartBillMode('ORDER')}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-[#D4AF37]/60 hover:bg-white/15 hover:text-white disabled:cursor-not-allowed"
                >
                  Advance Order
                </button>
                <button
                  type="button"
                  disabled={!canBill}
                  onClick={() => onStartBillMode('TAX_INVOICE')}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-[#D4AF37]/60 hover:bg-white/15 hover:text-white disabled:cursor-not-allowed"
                >
                  Tax Invoice (GST 3%)
                </button>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-3.5 text-xs">
              <span className="text-slate-300">Live 22K Gold Rate</span>
              <span className="font-mono font-bold text-[#D4AF37] tabular-nums">
                ₹{Number(settings.defaultGold22kRate || 0).toLocaleString('en-IN')}/g
              </span>
            </div>
          </div>
        </div>

        {/* TILE 2 (HERO): Saved Bills — Royal Sapphire (#102A43) + #1D4ED8 */}
        <div
          className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#1D4ED8]/55 bg-[#102A43] text-white shadow-[0_18px_40px_-20px_rgba(16,42,67,0.55)] transition-all duration-150 lg:col-span-3 ${
            canSavedBills || canKhata
              ? 'hover:-translate-y-0.5 hover:border-[#60A5FA]'
              : 'opacity-60'
          }`}
        >
          <div
            className="h-1 w-full"
            style={{
              background: 'linear-gradient(90deg, #1E3A8A 0%, #3B82F6 50%, #1D4ED8 100%)',
            }}
          />

          <div className="flex flex-1 flex-col justify-between p-6">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#60A5FA]/40 bg-[#1D4ED8]/25 text-[#93C5FD]">
                  <FileStack className="h-6 w-6" />
                </div>
                <button
                  type="button"
                  disabled={!canSavedBills && !canKhata}
                  onClick={() => onNavigateTab(canSavedBills ? 'saved-bills' : 'bakir-khata')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#60A5FA]/40 bg-[#1D4ED8] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed"
                >
                  <span>Open Register</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={!canSavedBills && !canKhata}
                onClick={() => onNavigateTab(canSavedBills ? 'saved-bills' : 'bakir-khata')}
                className="mt-5 block w-full text-left focus:outline-none disabled:cursor-not-allowed"
              >
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#93C5FD]">
                  Bills, Orders &amp; Khata · পুরনো বিল ও খাতা
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-white sm:text-[28px]">
                  Saved Bills
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-200/85">
                  Reprint or edit invoices, convert Active Advance Orders to final delivery bills,
                  and collect pending balances from Bakir Khata.
                </p>
              </button>

              {/* Unified Sub-View Shortcuts */}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {canSavedBills && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('saved-bills')}
                      className="inline-flex min-h-[38px] items-center rounded-lg border border-[#60A5FA]/45 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#1D4ED8]"
                    >
                      All Bills ({stats.totalSavedCount})
                    </button>
                    <button
                      type="button"
                      onClick={onViewOrders}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-blue-100 transition-colors hover:border-[#60A5FA]/60 hover:bg-white/15 hover:text-white"
                    >
                      <span>Active Orders</span>
                      <span className="font-mono font-bold text-[#93C5FD] tabular-nums">
                        {stats.activeOrdersCount}
                      </span>
                    </button>
                  </>
                )}
                {canKhata && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('bakir-khata')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-blue-100 transition-colors hover:border-[#60A5FA]/60 hover:bg-white/15 hover:text-white"
                  >
                    <span>Bakir Khata</span>
                    {stats.pendingDuesCount > 0 && (
                      <span className="font-mono font-bold text-[#FDE68A] tabular-nums">
                        {stats.pendingDuesCount}
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-3.5 text-xs">
              <span className="text-slate-200/85">Active Orders Pending Delivery</span>
              <span className="font-mono font-bold text-[#93C5FD] tabular-nums">
                {stats.activeOrdersCount} order{stats.activeOrdersCount === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        {/* TILE 3: New Bondhok / Pledge — Heritage Emerald (#063B2C) + #047857 */}
        <button
          type="button"
          disabled={!canBondhoki}
          onClick={onNewBondhoki}
          className={`group relative flex min-h-[212px] flex-col justify-between overflow-hidden rounded-2xl border bg-white text-left transition-all duration-150 lg:col-span-2 ${
            canBondhoki
              ? 'border-[#E8DFD1] shadow-[0_12px_28px_-18px_rgba(6,59,44,0.22)] hover:-translate-y-0.5 hover:border-[#047857]'
              : 'cursor-not-allowed border-[#E8DFD1] opacity-55'
          }`}
        >
          <div className="h-1.5 w-full bg-[#063B2C]" />
          <div className="flex flex-1 flex-col justify-between p-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#063B2C] text-[#6EE7B7] transition-colors group-hover:bg-[#047857] group-hover:text-white">
                  <Landmark className="h-5 w-5" />
                </div>
                <ArrowRight className="mt-1 h-4 w-4 text-[#047857]/70 transition-transform group-hover:translate-x-0.5 group-hover:text-[#047857]" />
              </div>

              <div className="mt-4 text-[11px] font-bold uppercase tracking-[0.12em] text-[#047857]">
                Gold Loan Vault · বন্ধকী
              </div>
              <h2 className="mt-0.5 font-display text-xl font-bold text-[#0B132B]">
                New Bondhok / Pledge
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6354]">
                Record new gold &amp; silver girvi pledges, track monthly interest, and print
                release receipts.
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[#F1E9DC] pt-3 text-xs">
              <span className="font-medium text-[#8A7E6E]">Active Pledges</span>
              <span className="font-mono font-bold text-[#063B2C] tabular-nums">
                {canBondhoki
                  ? `${stats.activeLoansCount} · ${formatINR(stats.activeLoansPrincipal, false)}`
                  : 'Module Off'}
              </span>
            </div>
          </div>
        </button>

        {/* TILE 4: New Scheme of Swarna Sanchay — Imperial Ruby (#4C0E20) + #9F1239 */}
        <button
          type="button"
          disabled={!canScheme}
          onClick={onNewScheme}
          className={`group relative flex min-h-[212px] flex-col justify-between overflow-hidden rounded-2xl border bg-white text-left transition-all duration-150 lg:col-span-2 ${
            canScheme
              ? 'border-[#E8DFD1] shadow-[0_12px_28px_-18px_rgba(76,14,32,0.22)] hover:-translate-y-0.5 hover:border-[#9F1239]'
              : 'cursor-not-allowed border-[#E8DFD1] opacity-55'
          }`}
        >
          <div className="h-1.5 w-full bg-[#4C0E20]" />
          <div className="flex flex-1 flex-col justify-between p-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#4C0E20] text-[#FDA4AF] transition-colors group-hover:bg-[#9F1239] group-hover:text-white">
                  <Sparkles className="h-5 w-5" />
                </div>
                <ArrowRight className="mt-1 h-4 w-4 text-[#9F1239]/70 transition-transform group-hover:translate-x-0.5 group-hover:text-[#9F1239]" />
              </div>

              <div className="mt-4 text-[11px] font-bold uppercase tracking-[0.12em] text-[#9F1239]">
                Monthly Gold Plan · স্বর্ণ সঞ্চয়
              </div>
              <h2 className="mt-0.5 font-display text-xl font-bold text-[#0B132B]">
                New Scheme of Swarna Sanchay
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6354]">
                Enroll members in 11+1 monthly gold savings schemes, print passbooks, and collect
                installments.
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[#F1E9DC] pt-3 text-xs">
              <span className="font-medium text-[#8A7E6E]">Active Members</span>
              <span className="font-mono font-bold text-[#4C0E20] tabular-nums">
                {canScheme ? `${stats.activeSchemesCount} enrolled` : 'Module Off'}
              </span>
            </div>
          </div>
        </button>

        {/* TILE 5: Sales Dashboard — Burnished Charcoal (#1C1917) + Warm Amber (#B45309) */}
        <button
          type="button"
          disabled={!canDashboard}
          onClick={() => onNavigateTab('dashboard')}
          className={`group relative flex min-h-[212px] flex-col justify-between overflow-hidden rounded-2xl border bg-white text-left transition-all duration-150 lg:col-span-2 ${
            canDashboard
              ? 'border-[#E8DFD1] shadow-[0_12px_28px_-18px_rgba(28,25,23,0.22)] hover:-translate-y-0.5 hover:border-[#B45309]'
              : 'cursor-not-allowed border-[#E8DFD1] opacity-55'
          }`}
        >
          <div className="h-1.5 w-full bg-[#1C1917]" />
          <div className="flex flex-1 flex-col justify-between p-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1C1917] text-[#FCD34D] transition-colors group-hover:bg-[#B45309] group-hover:text-white">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <ArrowRight className="mt-1 h-4 w-4 text-[#B45309]/70 transition-transform group-hover:translate-x-0.5 group-hover:text-[#B45309]" />
              </div>

              <div className="mt-4 text-[11px] font-bold uppercase tracking-[0.12em] text-[#B45309]">
                Galla &amp; Accounts · দৈনিক গাল্লা
              </div>
              <h2 className="mt-0.5 font-display text-xl font-bold text-[#0B132B]">
                Sales Dashboard
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#6E6354]">
                Daily Galla drawer tally, 1-click closing slip, ₹40L GST threshold radar, and CA
                Excel ledger.
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[#F1E9DC] pt-3 text-xs">
              <span className="font-medium text-[#8A7E6E]">Vault Gold Ready</span>
              <span className="font-mono font-bold text-[#1C1917] tabular-nums">
                {stats.availableGoldGm.toFixed(2)} g
              </span>
            </div>
          </div>
        </button>
      </section>
    </div>
  );
};
