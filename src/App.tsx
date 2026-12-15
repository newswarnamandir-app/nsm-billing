import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Edit3,
  Globe,
  Home,
  LogOut,
  Menu,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import { BakirKhataTab } from './components/BakirKhataTab';
import { BondhokiTab } from './components/BondhokiTab';
import { CashOutflowModal } from './components/CashOutflowModal';
import { CustomersTab } from './components/CustomersTab';
import { DashboardTab } from './components/DashboardTab';
import { HomeHubTab } from './components/HomeHubTab';
import { PrintPreviewModal } from './components/InvoicePrintView';
import { LoginScreen } from './components/LoginScreen';
import { KarigorLedgerTab } from './components/KarigorLedgerTab';
import { createEmptyBillItem, NewBillTab } from './components/NewBillTab';
import { PaymentLedgerModal } from './components/PaymentLedgerModal';
import { PaymentStatementModal } from './components/PaymentStatementModal';
import { QuickPriceEstimatorModal } from './components/QuickPriceEstimatorModal';
import { RateHistoryTab } from './components/RateHistoryTab';
import { ReadyStockTab } from './components/ReadyStockTab';
import { SavedBillsTab } from './components/SavedBillsTab';
import { SettingsTab } from './components/SettingsTab';
import { SwarnaSanchayTab } from './components/SwarnaSanchayTab';
import { WhatsAppMarketingTab } from './components/WhatsAppMarketingTab';
import {
  AppTab,
  AppUser,
  BillItem,
  BillMode,
  BondhokiLoan,
  CashOutflowEntry,
  Customer,
  DuePaymentRecord,
  Invoice,
  KarigorEntry,
  PaymentHistoryEntry,
  PaymentMode,
  PrintSize,
  RateHistoryEntry,
  SessionUser,
  ShopSettings,
  StaffPermissionKey,
  StockItem,
  SwarnaSanchayScheme,
} from './types';
import {
  aggregateOldExchangeItems,
  calculateDerivedGoldRates,
  calculateInvoiceTotals,
  calculateOldExchange,
  derive24kFrom22k,
  generateNextInvoiceNumber,
  generateNextOrderNumber,
  getDefaultRateForCategory,
  getEffectiveStaffPermissions,
  getTodayIST,
  isAdvanceOrderInvoice,
  maskAadhaar,
  normalizeOldExchangeItems,
  normalizePaymentHistory,
  normalizeSplitPayments,
  recalculateItem,
  round2,
  round3,
  sanitizeIndianMobile,
  summarizePaymentMode,
  sumPaymentHistory,
} from './utils/calculations';
import { fetchAllFromGas, postToGas } from './utils/gasSync';
import {
  createDefaultAdminUser,
  deriveCustomersFromBills,
  generateCustomerId,
  getStoredGasUrl,
  loadBills,
  loadBondhokiLoans,
  loadCashOutflows,
  loadDraftInvoice,
  loadKarigorEntries,
  loadRateHistory,
  loadSchemes,
  loadSession,
  loadSettings,
  loadStockItems,
  loadStoredCustomers,
  loadUsers,
  mergeRemoteSettingsSafely,
  saveBills,
  saveBondhokiLoans,
  saveCashOutflows,
  saveCustomers,
  saveDraftInvoice,
  saveKarigorEntries,
  saveRateHistory,
  saveSchemes,
  saveSession,
  saveSettings,
  saveStockItems,
  saveUsers,
  setStoredGasUrl,
} from './utils/storage';

type NavGroupId = 'billing' | 'stock-rates' | 'bondhoki' | 'scheme' | 'crm' | 'admin';

interface NavMenuItem {
  id: string;
  label: string;
  description?: string;
  isActive?: boolean;
  onSelect: () => void;
}

interface NavGroup {
  id: NavGroupId;
  label: string;
  isActive: boolean;
  items: NavMenuItem[];
}

function resolveDefaultBillMode(settings: ShopSettings): BillMode {
  const hasGstin = Boolean((settings.gstin || '').trim());
  if (hasGstin && settings.defaultBillMode === 'TAX_INVOICE') {
    return 'TAX_INVOICE';
  }
  return 'CASH_MEMO';
}

function createFreshInvoice(
  bills: Invoice[],
  settings: ShopSettings,
  createdBy?: string,
  modeOverride?: Extract<BillMode, 'CASH_MEMO' | 'ORDER' | 'TAX_INVOICE'>
): Invoice {
  const today = getTodayIST();
  const effectiveMode: BillMode = modeOverride || resolveDefaultBillMode(settings);
  const item = createEmptyBillItem(settings, 'Gold 22K');
  const oldExchange = calculateOldExchange({
    grossWeight: 0,
    purityPercent: 91.6,
    ratePerGm: 0,
  });
  const totals = calculateInvoiceTotals([item], oldExchange, 0, effectiveMode, 0);
  const nowIso = new Date().toISOString();

  const isOrder = effectiveMode === 'ORDER';
  const defaultDeliveryDate = getTodayIST(10);
  const initialLocked = isOrder ? (settings.minAdvanceLockPct ?? 60) <= 0 : undefined;

  return {
    id: `inv-${Date.now()}`,
    invoiceNumber: isOrder ? generateNextOrderNumber(bills) : generateNextInvoiceNumber(bills),
    date: today,
    expectedDeliveryDate: isOrder ? defaultDeliveryDate : undefined,
    billMode: effectiveMode,
    billType: effectiveMode,
    rateLocked: initialLocked,
    isRateLocked: initialLocked,
    rateLockedDate: isOrder ? today : undefined,
    createdBy: createdBy || 'Admin',
    customerMobile: '',
    customerName: '',
    customerAddress: '',
    items: [item],
    oldExchange,
    oldExchangeItems: [],
    discount: 0,
    paymentMode: 'Cash',
    splitPayments: [],
    amountPaid: 0,
    ...totals,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function parseIsoMs(val?: string): number {
  if (!val) return 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isDemoSampleId(id?: string): boolean {
  if (!id) return false;
  return id.toLowerCase().includes('sample');
}

/**
 * Safely merges local and cloud collections without ever wiping offline-created
 * or locally newer records. Starter demo sample rows are skipped when the cloud
 * sheet already contains real shop data so demo records never pollute live sheets.
 */
function mergeByKeyNewest<T>(
  localItems: T[],
  remoteItems: T[],
  getKey: (item: T) => string,
  getTimestamp: (item: T) => number,
  isDemoItem: (item: T) => boolean
): { merged: T[]; localToPush: T[] } {
  if (remoteItems.length === 0) {
    return { merged: localItems, localToPush: [] };
  }

  const byKey = new Map<string, T>();
  for (const r of remoteItems) {
    const key = getKey(r).trim();
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || getTimestamp(r) >= getTimestamp(prev)) {
      byKey.set(key, r);
    }
  }

  const localToPush: T[] = [];
  for (const l of localItems) {
    if (isDemoItem(l)) continue;
    const key = getKey(l).trim();
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, l);
      localToPush.push(l);
    } else if (getTimestamp(l) > getTimestamp(existing) + 1000) {
      byKey.set(key, l);
      localToPush.push(l);
    }
  }

  return { merged: Array.from(byKey.values()), localToPush };
}

export default function App() {
  const [users, setUsers] = useState<AppUser[]>(() => loadUsers());
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(() => loadSession());

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [openDropdown, setOpenDropdown] = useState<NavGroupId | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navContainerRef = useRef<HTMLDivElement>(null);
  const autoSyncedOnSessionRef = useRef<string | null>(null);

  const [settings, setSettings] = useState<ShopSettings>(() => loadSettings());
  const [bills, setBills] = useState<Invoice[]>(() => loadBills());
  const [customers, setCustomers] = useState<Customer[]>(() => {
    const initialBills = loadBills();
    const storedCustomers = loadStoredCustomers();
    const initialSettings = loadSettings();
    const derived = deriveCustomersFromBills(
      initialBills,
      storedCustomers,
      initialSettings.shopPrefix
    );
    saveCustomers(derived);
    return derived;
  });

  const [bondhokiLoans, setBondhokiLoans] = useState<BondhokiLoan[]>(() => loadBondhokiLoans());
  const [schemes, setSchemes] = useState<SwarnaSanchayScheme[]>(() => loadSchemes());
  const [stockItems, setStockItems] = useState<StockItem[]>(() => loadStockItems());
  const [rateHistory, setRateHistory] = useState<RateHistoryEntry[]>(() =>
    loadRateHistory(loadSettings())
  );
  const [karigorEntries, setKarigorEntries] = useState<KarigorEntry[]>(() =>
    loadKarigorEntries()
  );
  const [cashOutflows, setCashOutflows] = useState<CashOutflowEntry[]>(() => loadCashOutflows());
  const [cashOutflowModalOpen, setCashOutflowModalOpen] = useState(false);

  // Module sub-navigation state (Bondhoki filters/new trigger & Swarna Sanchay enroll trigger)
  const [bondhokiStatusFilter, setBondhokiStatusFilter] = useState<'ACTIVE' | 'RELEASED' | 'ALL'>(
    'ACTIVE'
  );
  const [bondhokiNewTrigger, setBondhokiNewTrigger] = useState(0);
  const [schemeStatusFilter, setSchemeStatusFilter] = useState<
    'ALL' | 'ACTIVE' | 'MATURED' | 'REDEEMED' | 'CLOSED_EARLY'
  >('ALL');
  const [schemeEnrollTrigger, setSchemeEnrollTrigger] = useState(0);
  const [savedBillsFilter, setSavedBillsFilter] = useState<
    'ALL' | 'ORDER' | 'CASH_MEMO' | 'TAX_INVOICE' | 'OPENING_DUE' | 'CANCELLED'
  >('ALL');
  const [savedBillsFilterTrigger, setSavedBillsFilterTrigger] = useState(0);
  const [estimatorOpen, setEstimatorOpen] = useState(false);

  // Expanded 24K Master + 6-Metal Daily Rate Editor state
  const [rateEditorOpen, setRateEditorOpen] = useState(false);
  const [rateDraft24k, setRateDraft24k] = useState('');
  const [rateDraft22k, setRateDraft22k] = useState('');
  const [rateDraft18k, setRateDraft18k] = useState('');
  const [rateDraft14k, setRateDraft14k] = useState('');
  const [rateDraft9k, setRateDraft9k] = useState('');
  const [rateDraftSilver, setRateDraftSilver] = useState('');
  const [rateDraftSilver925, setRateDraftSilver925] = useState('');
  const [savingRate, setSavingRate] = useState(false);
  const [fetchingLiveRate, setFetchingLiveRate] = useState(false);
  const [liveRateNotice, setLiveRateNotice] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const restoredDraftRef = useRef(false);
  const [draftInvoice, setDraftInvoice] = useState<Invoice>(() => {
    const initialBills = loadBills();
    const savedDraft = loadDraftInvoice();
    if (
      savedDraft &&
      Array.isArray(savedDraft.items) &&
      savedDraft.items.length > 0 &&
      !initialBills.some((b) => b.invoiceNumber === savedDraft.invoiceNumber)
    ) {
      restoredDraftRef.current = true;
      return savedDraft;
    }
    return createFreshInvoice(initialBills, loadSettings(), loadSession()?.fullName || 'Admin');
  });
  const [editingOriginalInvoiceNo, setEditingOriginalInvoiceNo] = useState<string | null>(null);
  const [savingBill, setSavingBill] = useState(false);
  const [syncingSheet, setSyncingSheet] = useState(false);

  const [printPreview, setPrintPreview] = useState<{
    invoice: Invoice;
    size: PrintSize;
  } | null>(null);

  const [paymentLedgerTarget, setPaymentLedgerTarget] = useState<
    { mode: 'saved'; invoiceNumber: string } | { mode: 'draft' } | null
  >(null);

  const [statementModalState, setStatementModalState] = useState<{
    invoice: Invoice;
    allCustomerInvoices?: Invoice[];
  } | null>(null);

  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'info' | 'error' } | null>(
    null
  );

  const isAdmin = currentUser?.role === 'ADMIN';
  const activeUserRecord = useMemo(
    () => (currentUser ? users.find((u) => u.id === currentUser.id) || currentUser : null),
    [currentUser, users]
  );
  const userPermissions = useMemo(
    () => getEffectiveStaffPermissions(activeUserRecord),
    [activeUserRecord]
  );
  const canUseTab = useCallback(
    (perm: StaffPermissionKey) => isAdmin || userPermissions.has(perm),
    [isAdmin, userPermissions]
  );
  const canAccessDashboard = canUseTab('dashboard');
  const canLogCashOutflow = canUseTab('cash-outflow');

  const showToast = useCallback(
    (text: string, tone: 'success' | 'info' | 'error' = 'success') => {
      setToast({ text, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  const hasUnsavedDraft = useMemo(() => {
    if (editingOriginalInvoiceNo !== null) {
      const saved = bills.find((b) => b.invoiceNumber === editingOriginalInvoiceNo);
      if (!saved) return false;
      const itemSig = (inv: Invoice) =>
        inv.items
          .map((i) => `${i.itemName}|${i.grossWeight}|${i.stoneWeight}|${i.metalRate}|${i.rowTotal}`)
          .join('||');
      return (
        saved.customerName !== draftInvoice.customerName ||
        saved.customerMobile !== draftInvoice.customerMobile ||
        saved.billMode !== draftInvoice.billMode ||
        Math.abs((Number(saved.discount) || 0) - (Number(draftInvoice.discount) || 0)) > 0.01 ||
        Math.abs((Number(saved.amountPaid) || 0) - (Number(draftInvoice.amountPaid) || 0)) > 0.01 ||
        Math.abs((Number(saved.grandTotal) || 0) - (Number(draftInvoice.grandTotal) || 0)) > 0.01 ||
        Math.abs(
          (Number(saved.oldExchange?.exchangeValue) || 0) -
            (Number(draftInvoice.oldExchange?.exchangeValue) || 0)
        ) > 0.01 ||
        itemSig(saved) !== itemSig(draftInvoice)
      );
    }

    return Boolean(
      draftInvoice.customerName.trim() ||
        draftInvoice.customerMobile.trim() ||
        (Number(draftInvoice.oldExchange?.grossWeight) || 0) > 0 ||
        (Number(draftInvoice.amountPaid) || 0) > 0 ||
        draftInvoice.items.some(
          (it) =>
            it.itemName.trim() !== '' ||
            (Number(it.grossWeight) || 0) > 0 ||
            (Number(it.rowTotal) || 0) > 0
        )
    );
  }, [bills, draftInvoice, editingOriginalInvoiceNo]);

  // Auto-save unsaved new bill draft so phone reload or accidental refresh never loses counter work
  useEffect(() => {
    if (editingOriginalInvoiceNo === null && hasUnsavedDraft) {
      saveDraftInvoice(draftInvoice);
    } else if (editingOriginalInvoiceNo === null && !hasUnsavedDraft) {
      saveDraftInvoice(null);
    }
  }, [draftInvoice, editingOriginalInvoiceNo, hasUnsavedDraft]);

  // Notify once if a draft bill was recovered from localStorage after a reload
  useEffect(() => {
    if (restoredDraftRef.current) {
      restoredDraftRef.current = false;
      showToast(
        'Recovered your unsaved counter bill draft automatically. Review or click Save Bill.',
        'info'
      );
    }
  }, [showToast]);

  // Warn before closing/reloading browser tab if an unsaved bill has data
  useEffect(() => {
    if (!hasUnsavedDraft) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedDraft]);

  // Alert immediately if browser localStorage hits quota (e.g., too many large stock photos)
  useEffect(() => {
    const handleQuota = () => {
      showToast(
        'Device storage is almost full! Download a JSON Backup in Settings or remove old stock photos so bills keep saving safely.',
        'error'
      );
    };
    window.addEventListener('swarnalekha:storage-quota', handleQuota);
    return () => window.removeEventListener('swarnalekha:storage-quota', handleQuota);
  }, [showToast]);

  // Close open header dropdown on outside click or Escape key
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (navContainerRef.current && !navContainerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const navigateAndClose = useCallback((fn: () => void) => {
    fn();
    setOpenDropdown(null);
    setMobileMenuOpen(false);
  }, []);

  const handleStartBillModeFromHome = useCallback(
    (mode: Extract<BillMode, 'CASH_MEMO' | 'ORDER' | 'TAX_INVOICE'>) => {
      if (editingOriginalInvoiceNo !== null || !hasUnsavedDraft) {
        saveDraftInvoice(null);
        setEditingOriginalInvoiceNo(null);
        setDraftInvoice(
          createFreshInvoice(bills, settings, currentUser?.fullName || 'Admin', mode)
        );
      } else {
        setDraftInvoice((prev) => {
          const isOrder = mode === 'ORDER';
          const nextInvNo = isOrder
            ? prev.invoiceNumber.startsWith('INV-')
              ? prev.invoiceNumber.replace(/^INV-/, 'ORD-')
              : prev.invoiceNumber
            : prev.invoiceNumber.startsWith('ORD-')
              ? prev.invoiceNumber.replace(/^ORD-/, 'INV-')
              : prev.invoiceNumber;
          const defaultDeliv = getTodayIST(10);
          const totals = calculateInvoiceTotals(
            prev.items,
            prev.oldExchange,
            Number(prev.discount) || 0,
            mode,
            Number(prev.amountPaid) || 0
          );
          const minLockPct = Number(settings.minAdvanceLockPct ?? 60);
          const advPct =
            totals.grandTotal > 0
              ? round2(((Number(prev.amountPaid) || 0) / totals.grandTotal) * 100)
              : 0;
          const autoLocked = totals.grandTotal > 0 && advPct >= minLockPct;
          const resolvedLocked = isOrder
            ? prev.rateLockManualOverride === 'LOCKED'
              ? true
              : prev.rateLockManualOverride === 'UNLOCKED'
                ? false
                : autoLocked
            : undefined;
          return {
            ...prev,
            invoiceNumber: nextInvNo,
            billMode: mode,
            billType: mode,
            expectedDeliveryDate: isOrder
              ? prev.expectedDeliveryDate || defaultDeliv
              : undefined,
            isRateLocked: resolvedLocked,
            rateLocked: resolvedLocked,
            advancePctAtBooking: isOrder ? advPct : undefined,
            rateLockedDate: isOrder && resolvedLocked ? prev.rateLockedDate || prev.date : undefined,
            ...totals,
          };
        });
      }
      setActiveTab('new-bill');
    },
    [bills, currentUser?.fullName, editingOriginalInvoiceNo, hasUnsavedDraft, settings]
  );

  const handleOpenViewOrders = useCallback(() => {
    setSavedBillsFilter('ORDER');
    setSavedBillsFilterTrigger((n) => n + 1);
    setActiveTab('saved-bills');
  }, []);

  const handleOpenSavedBills = useCallback(() => {
    setSavedBillsFilter('ALL');
    setSavedBillsFilterTrigger((n) => n + 1);
    setActiveTab('saved-bills');
  }, []);

  // 6 Clean Grouped Navigation Dropdown Menus (filtered by Granular Staff Permissions)
  const navGroups: NavGroup[] = useMemo(() => {
    const groups: NavGroup[] = [];

    const billingItems: NavMenuItem[] = [];
    if (canUseTab('new-bill')) {
      billingItems.push(
        {
          id: 'new-cash-memo',
          label: 'Cash Memo (Non-GST)',
          description: 'Fast non-GST bill with exchange & split payments',
          isActive: activeTab === 'new-bill' && draftInvoice.billMode === 'CASH_MEMO',
          onSelect: () => navigateAndClose(() => handleStartBillModeFromHome('CASH_MEMO')),
        },
        {
          id: 'new-advance-order',
          label: 'Advance Order',
          description: 'Custom ornament booking with delivery date & 60% rate lock',
          isActive: activeTab === 'new-bill' && draftInvoice.billMode === 'ORDER',
          onSelect: () => navigateAndClose(() => handleStartBillModeFromHome('ORDER')),
        },
        {
          id: 'new-tax-invoice',
          label: 'Tax Invoice (GST 3%)',
          description: 'CGST 1.5% + SGST 1.5% invoice with HUID & PAN checks',
          isActive: activeTab === 'new-bill' && draftInvoice.billMode === 'TAX_INVOICE',
          onSelect: () => navigateAndClose(() => handleStartBillModeFromHome('TAX_INVOICE')),
        }
      );
    }
    if (canUseTab('saved-bills')) {
      billingItems.push(
        {
          id: 'view-orders',
          label: 'View Orders',
          description: 'Track customer orders & convert to Cash Memo or Tax Invoice',
          isActive: activeTab === 'saved-bills' && savedBillsFilter === 'ORDER',
          onSelect: () => navigateAndClose(() => handleOpenViewOrders()),
        },
        {
          id: 'saved-bills',
          label: 'Saved Bills',
          description: 'Search, reprint, edit or cancel saved bills & orders',
          isActive: activeTab === 'saved-bills' && savedBillsFilter !== 'ORDER',
          onSelect: () => navigateAndClose(() => handleOpenSavedBills()),
        }
      );
    }
    if (canUseTab('new-bill') || canUseTab('saved-bills')) {
      billingItems.push({
        id: 'quick-estimator',
        label: 'Quick Price Estimator',
        description: 'Instant counter quote across all 6 metal purities',
        isActive: estimatorOpen,
        onSelect: () => navigateAndClose(() => setEstimatorOpen(true)),
      });
    }
    if (canLogCashOutflow) {
      billingItems.push({
        id: 'cash-outflow',
        label: '+ Cash Outflow / Khoroch / Refund',
        description: 'Log shop expense, owner drawing or order advance refund',
        isActive: cashOutflowModalOpen,
        onSelect: () => navigateAndClose(() => setCashOutflowModalOpen(true)),
      });
    }
    if (billingItems.length > 0) {
      groups.push({
        id: 'billing',
        label: 'Billing',
        isActive: activeTab === 'new-bill' || activeTab === 'saved-bills',
        items: billingItems,
      });
    }

    if (canUseTab('ready-stock')) {
      groups.push({
        id: 'stock-rates',
        label: 'Stock & Rates',
        isActive:
          activeTab === 'ready-stock' ||
          activeTab === 'rate-history' ||
          activeTab === 'karigor-ledger',
        items: [
          {
            id: 'ready-stock',
            label: 'Ready Stock (Tagged & Bulk)',
            description: 'Barcode/Tag inventory, AS-2 cost & bulk trays',
            isActive: activeTab === 'ready-stock',
            onSelect: () => navigateAndClose(() => setActiveTab('ready-stock')),
          },
          {
            id: 'karigor-ledger',
            label: 'Karigor Gold Ledger',
            description: 'Issue raw gold to artisans, receive ornaments & track loss',
            isActive: activeTab === 'karigor-ledger',
            onSelect: () => navigateAndClose(() => setActiveTab('karigor-ledger')),
          },
          {
            id: 'rate-history',
            label: 'Bullion Rate History',
            description: 'Historical 24K, 22K, 18K, 14K, 9K, Silver & 925 log',
            isActive: activeTab === 'rate-history',
            onSelect: () => navigateAndClose(() => setActiveTab('rate-history')),
          },
        ],
      });
    }

    if (settings.enableBondhoki && canUseTab('bondhoki')) {
      groups.push({
        id: 'bondhoki',
        label: 'Bondhoki',
        isActive: activeTab === 'bondhoki',
        items: [
          {
            id: 'bondhoki-new',
            label: '+ New Bondhoki Entry',
            description: 'Create a new Girvi / Gold Loan pledge ticket',
            onSelect: () =>
              navigateAndClose(() => {
                setActiveTab('bondhoki');
                setBondhokiNewTrigger((n) => n + 1);
              }),
          },
          {
            id: 'bondhoki-active',
            label: 'Active Pledges',
            description: 'Live interest tracking on active vault loans',
            isActive: activeTab === 'bondhoki' && bondhokiStatusFilter === 'ACTIVE',
            onSelect: () =>
              navigateAndClose(() => {
                setBondhokiStatusFilter('ACTIVE');
                setActiveTab('bondhoki');
              }),
          },
          {
            id: 'bondhoki-released',
            label: 'Released Gold',
            description: 'Settled & returned gold pledge history',
            isActive: activeTab === 'bondhoki' && bondhokiStatusFilter === 'RELEASED',
            onSelect: () =>
              navigateAndClose(() => {
                setBondhokiStatusFilter('RELEASED');
                setActiveTab('bondhoki');
              }),
          },
          {
            id: 'bondhoki-all',
            label: 'All Entries',
            description: 'Complete Bondhoki register & exports',
            isActive: activeTab === 'bondhoki' && bondhokiStatusFilter === 'ALL',
            onSelect: () =>
              navigateAndClose(() => {
                setBondhokiStatusFilter('ALL');
                setActiveTab('bondhoki');
              }),
          },
        ],
      });
    }

    if (settings.enableScheme && canUseTab('swarna-sanchay')) {
      groups.push({
        id: 'scheme',
        label: 'Swarna Sanchay',
        isActive: activeTab === 'swarna-sanchay',
        items: [
          {
            id: 'scheme-new',
            label: '+ New Scheme Enrollment',
            description: 'Enroll customer in 12 / 18 / 24 month gold scheme',
            onSelect: () =>
              navigateAndClose(() => {
                setActiveTab('swarna-sanchay');
                setSchemeEnrollTrigger((n) => n + 1);
              }),
          },
          {
            id: 'scheme-list',
            label: 'Active & Closed Schemes (Card Reprint)',
            description: 'Collect installments, premature closure & A5 cards',
            isActive: activeTab === 'swarna-sanchay',
            onSelect: () =>
              navigateAndClose(() => {
                setSchemeStatusFilter('ALL');
                setActiveTab('swarna-sanchay');
              }),
          },
        ],
      });
    }

    const crmItems: NavMenuItem[] = [];
    if (canUseTab('bakir-khata')) {
      crmItems.push(
        {
          id: 'bakir-khata',
          label: 'Bakir Khata (Dues)',
          description: 'Collect pending customer dues & send reminders',
          isActive: activeTab === 'bakir-khata',
          onSelect: () => navigateAndClose(() => setActiveTab('bakir-khata')),
        },
        {
          id: 'customers',
          label: 'Customer Directory',
          description: 'Purchase history, loyalty tiers & statements',
          isActive: activeTab === 'customers',
          onSelect: () => navigateAndClose(() => setActiveTab('customers')),
        }
      );
    }
    if (isAdmin) {
      crmItems.push({
        id: 'whatsapp-marketing',
        label: 'WhatsApp Growth Hub',
        description: 'Birthday, anniversary & festive WhatsApp campaigns',
        isActive: activeTab === 'whatsapp-marketing',
        onSelect: () => navigateAndClose(() => setActiveTab('whatsapp-marketing')),
      });
    }

    if (crmItems.length > 0) {
      groups.push({
        id: 'crm',
        label: 'CRM & Khata',
        isActive:
          activeTab === 'bakir-khata' ||
          activeTab === 'customers' ||
          activeTab === 'whatsapp-marketing',
        items: crmItems,
      });
    }

    const adminItems: NavMenuItem[] = [];
    if (canAccessDashboard) {
      adminItems.push({
        id: 'dashboard',
        label: 'Executive Dashboard',
        description: 'Daily Galla cashbox, AS-2 stock valuation & CA reports',
        isActive: activeTab === 'dashboard',
        onSelect: () => navigateAndClose(() => setActiveTab('dashboard')),
      });
    }
    if (isAdmin) {
      adminItems.push({
        id: 'settings',
        label: 'Showroom Settings',
        description: 'Branding, 24K markups, staff permissions & sync',
        isActive: activeTab === 'settings',
        onSelect: () => navigateAndClose(() => setActiveTab('settings')),
      });
    }
    if (adminItems.length > 0) {
      groups.push({
        id: 'admin',
        label: isAdmin ? 'Admin' : 'Dashboard',
        isActive: activeTab === 'dashboard' || activeTab === 'settings',
        items: adminItems,
      });
    }

    return groups;
  }, [
    activeTab,
    bondhokiStatusFilter,
    canAccessDashboard,
    canLogCashOutflow,
    canUseTab,
    cashOutflowModalOpen,
    draftInvoice.billMode,
    estimatorOpen,
    handleOpenSavedBills,
    handleOpenViewOrders,
    handleStartBillModeFromHome,
    isAdmin,
    navigateAndClose,
    savedBillsFilter,
    settings.enableBondhoki,
    settings.enableScheme,
  ]);

  const allowedAppTabs = useMemo(() => {
    const list: AppTab[] = ['home'];
    if (canUseTab('new-bill')) list.push('new-bill');
    if (canUseTab('saved-bills')) list.push('saved-bills');
    if (canUseTab('ready-stock')) {
      list.push('ready-stock', 'karigor-ledger', 'rate-history');
    }
    if (settings.enableBondhoki && canUseTab('bondhoki')) list.push('bondhoki');
    if (settings.enableScheme && canUseTab('swarna-sanchay')) list.push('swarna-sanchay');
    if (canUseTab('bakir-khata')) list.push('bakir-khata', 'customers');
    if (canAccessDashboard) list.push('dashboard');
    if (isAdmin) list.push('whatsapp-marketing', 'settings');
    return list;
  }, [
    canAccessDashboard,
    canUseTab,
    isAdmin,
    settings.enableBondhoki,
    settings.enableScheme,
  ]);

  // Guard activeTab if role, staff permissions, or module toggles change
  useEffect(() => {
    if (!currentUser) return;
    if (!allowedAppTabs.includes(activeTab)) {
      setActiveTab('home');
    }
  }, [activeTab, allowedAppTabs, currentUser]);

  const handleLoginSuccess = (session: SessionUser) => {
    saveSession(session);
    setCurrentUser(session);
    setActiveTab('home');
    if (!editingOriginalInvoiceNo) {
      setDraftInvoice((prev) => ({
        ...prev,
        createdBy: session.fullName,
      }));
    }
    showToast(`Welcome, ${session.fullName} (${session.role})`, 'success');
  };

  const handleLogout = () => {
    saveSession(null);
    autoSyncedOnSessionRef.current = null;
    setCurrentUser(null);
    setActiveTab('home');
    setOpenDropdown(null);
    setMobileMenuOpen(false);
  };

  // Direct bill mode routing is handled by handleStartBillModeFromHome above.

  const handleAddEstimatedItemToBill = (estimatedItem: BillItem) => {
    setDraftInvoice((prev) => {
      const isSingleBlankRow =
        prev.items.length === 1 &&
        !prev.items[0].itemName.trim() &&
        (Number(prev.items[0].grossWeight) || 0) === 0 &&
        !prev.items[0].stockId;
      const nextItems = isSingleBlankRow ? [estimatedItem] : [...prev.items, estimatedItem];
      const totals = calculateInvoiceTotals(
        nextItems,
        prev.oldExchange,
        Number(prev.discount) || 0,
        prev.billMode,
        Number(prev.amountPaid) || 0
      );
      return {
        ...prev,
        items: nextItems,
        ...totals,
      };
    });
    setActiveTab('new-bill');
    showToast(`Added "${estimatedItem.itemName}" from Quick Price Estimator to New Bill.`, 'success');
  };

  const handleSyncFromSheet = useCallback(
    async (urlOverride?: string, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      const targetUrl = (urlOverride ?? settings.gasWebAppUrl ?? getStoredGasUrl()).trim();
      if (!targetUrl) {
        if (!silent) {
          if (currentUser && isAdmin) {
            setActiveTab('settings');
          }
          showToast('Please paste your Google Apps Script /exec URL in Settings first!', 'error');
        }
        return;
      }

      setSyncingSheet(true);
      const res = await fetchAllFromGas(targetUrl);
      if (res.status === 'ok') {
        const remoteBills = Array.isArray(res.bills)
          ? res.bills
          : Array.isArray(res.invoices)
            ? res.invoices
            : [];
        const billsMerge = mergeByKeyNewest(
          bills,
          remoteBills,
          (b) => b.invoiceNumber,
          (b) => Math.max(parseIsoMs(b.updatedAt), parseIsoMs(b.createdAt), parseIsoMs(b.date)),
          (b) => isDemoSampleId(b.id)
        );
        const nextBills = billsMerge.merged.sort(
          (a, b) =>
            Math.max(parseIsoMs(b.updatedAt), parseIsoMs(b.createdAt), parseIsoMs(b.date)) -
            Math.max(parseIsoMs(a.updatedAt), parseIsoMs(a.createdAt), parseIsoMs(a.date))
        );

        const nextSettings = mergeRemoteSettingsSafely(settings, res.settings, targetUrl);

        const remoteCustomers = Array.isArray(res.customers) ? res.customers : [];
        const combinedCustomers =
          remoteCustomers.length > 0 ? [...remoteCustomers, ...customers] : customers;
        const nextCustomers = deriveCustomersFromBills(
          nextBills,
          combinedCustomers,
          nextSettings.shopPrefix
        );

        const remoteLoans = Array.isArray(res.loans) ? res.loans : [];
        const loansMerge = mergeByKeyNewest(
          bondhokiLoans,
          remoteLoans,
          (l) => l.ticketNo || l.id,
          (l) => Math.max(parseIsoMs(l.updatedAt), parseIsoMs(l.createdAt), parseIsoMs(l.loanDate)),
          (l) => isDemoSampleId(l.id)
        );
        const nextLoans = loansMerge.merged;

        const remoteSchemes = Array.isArray(res.schemes) ? res.schemes : [];
        const schemesMerge = mergeByKeyNewest(
          schemes,
          remoteSchemes,
          (s) => s.schemeNo || s.id,
          (s) => Math.max(parseIsoMs(s.updatedAt), parseIsoMs(s.createdAt), parseIsoMs(s.startDate)),
          (s) => isDemoSampleId(s.id)
        );
        const nextSchemes = schemesMerge.merged;

        const remoteStock = Array.isArray(res.stock) ? res.stock : [];
        const stockMerge = mergeByKeyNewest(
          stockItems,
          remoteStock,
          (s) => s.id || s.tagCode,
          (s) => Math.max(parseIsoMs(s.updatedAt), parseIsoMs(s.createdAt)),
          (s) => isDemoSampleId(s.id)
        );
        const nextStock = stockMerge.merged;

        const remoteRates = Array.isArray(res.rateHistory) ? res.rateHistory : [];
        const ratesMerge = mergeByKeyNewest(
          rateHistory,
          remoteRates,
          (r) => r.date,
          (r) => Math.max(parseIsoMs(r.updatedAt), parseIsoMs(r.date)),
          (r) => isDemoSampleId(r.id)
        );
        const nextRates = ratesMerge.merged;

        const remoteKarigor = Array.isArray(res.karigorLedger) ? res.karigorLedger : [];
        const karigorMerge = mergeByKeyNewest(
          karigorEntries,
          remoteKarigor,
          (k) => k.id,
          (k) => Math.max(parseIsoMs(k.updatedAt), parseIsoMs(k.createdAt), parseIsoMs(k.date)),
          (k) => isDemoSampleId(k.id)
        );
        const nextKarigor = karigorMerge.merged;

        const remoteExpenses = Array.isArray(res.expenses) ? res.expenses : [];
        const expensesMerge = mergeByKeyNewest(
          cashOutflows,
          remoteExpenses,
          (e) => e.id,
          (e) => Math.max(parseIsoMs(e.createdAt), parseIsoMs(e.date)),
          (e) => isDemoSampleId(e.id)
        );
        const nextExpenses = expensesMerge.merged;

        if (Array.isArray(res.users) && res.users.length > 0) {
          const validRemoteUsers = res.users.filter(
            (u) => u && typeof u.username === 'string' && typeof u.password === 'string'
          );
          if (validRemoteUsers.length > 0) {
            const hasAdmin = validRemoteUsers.some((u) => u.role === 'ADMIN');
            const mergedUsers = hasAdmin
              ? validRemoteUsers
              : [
                  users.find((u) => u.role === 'ADMIN') || createDefaultAdminUser(),
                  ...validRemoteUsers,
                ];
            setUsers(mergedUsers);
            saveUsers(mergedUsers);
          }
        }

        setBills(nextBills);
        saveBills(nextBills);
        setCustomers(nextCustomers);
        saveCustomers(nextCustomers);
        setBondhokiLoans(nextLoans);
        saveBondhokiLoans(nextLoans);
        setSchemes(nextSchemes);
        saveSchemes(nextSchemes);
        setStockItems(nextStock);
        saveStockItems(nextStock);
        setRateHistory(nextRates);
        saveRateHistory(nextRates);
        setKarigorEntries(nextKarigor);
        saveKarigorEntries(nextKarigor);
        setCashOutflows(nextExpenses);
        saveCashOutflows(nextExpenses);
        setSettings(nextSettings);
        saveSettings(nextSettings);

        // Automatically upload any offline-created or locally newer records back to Google Sheet
        const pushedCounts: string[] = [];
        for (const inv of billsMerge.localToPush) {
          await postToGas(targetUrl, {
            action: 'saveInvoice',
            invoiceNo: inv.invoiceNumber,
            originalInvoiceNo: inv.invoiceNumber,
            invoice: inv,
            customers: nextCustomers,
          });
        }
        if (billsMerge.localToPush.length > 0) {
          pushedCounts.push(`${billsMerge.localToPush.length} bill(s)`);
        }
        for (const stk of stockMerge.localToPush) {
          await postToGas(targetUrl, { action: 'saveStock', stockItem: stk });
        }
        if (stockMerge.localToPush.length > 0) {
          pushedCounts.push(`${stockMerge.localToPush.length} stock item(s)`);
        }
        for (const loan of loansMerge.localToPush) {
          await postToGas(targetUrl, { action: 'saveLoan', loan });
        }
        if (loansMerge.localToPush.length > 0) {
          pushedCounts.push(`${loansMerge.localToPush.length} Bondhoki entry(s)`);
        }
        for (const sch of schemesMerge.localToPush) {
          await postToGas(targetUrl, { action: 'saveScheme', scheme: sch });
        }
        if (schemesMerge.localToPush.length > 0) {
          pushedCounts.push(`${schemesMerge.localToPush.length} scheme(s)`);
        }
        for (const kar of karigorMerge.localToPush) {
          await postToGas(targetUrl, { action: 'saveKarigor', karigorEntry: kar });
        }
        if (karigorMerge.localToPush.length > 0) {
          pushedCounts.push(`${karigorMerge.localToPush.length} Karigor entry(s)`);
        }
        for (const exp of expensesMerge.localToPush) {
          await postToGas(targetUrl, { action: 'saveExpense', expense: exp });
        }
        if (expensesMerge.localToPush.length > 0) {
          pushedCounts.push(`${expensesMerge.localToPush.length} cash outflow(s)`);
        }

        if (!editingOriginalInvoiceNo) {
          setDraftInvoice((prev) => ({
            ...prev,
            invoiceNumber: isAdvanceOrderInvoice(prev)
              ? generateNextOrderNumber(nextBills)
              : generateNextInvoiceNumber(nextBills),
          }));
        }
        if (!silent) {
          showToast(
            pushedCounts.length > 0
              ? `Merged Google Sheet safely & uploaded ${pushedCounts.join(', ')} created offline!`
              : 'Safely merged bills, orders, stock, expenses, karigor ledger, rates, customers & settings from Google Sheet.',
            'success'
          );
        }
      } else if (!silent) {
        showToast(res.message || 'Could not sync with Google Sheet.', 'error');
      }
      setSyncingSheet(false);
    },
    [
      bills,
      bondhokiLoans,
      cashOutflows,
      currentUser,
      customers,
      editingOriginalInvoiceNo,
      isAdmin,
      karigorEntries,
      rateHistory,
      schemes,
      settings,
      showToast,
      stockItems,
      users,
    ]
  );

  // Automatically trigger silent Google Sheet sync right after login (and on reload with saved session)
  // so Shop Name, Rates, Address, and WhatsApp number stay synced and never reset to blanks.
  useEffect(() => {
    if (!currentUser) return;
    const sessionKey = `${currentUser.id}:${currentUser.username}`;
    if (autoSyncedOnSessionRef.current === sessionKey) return;
    const savedGasUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (!savedGasUrl) return;
    autoSyncedOnSessionRef.current = sessionKey;
    void handleSyncFromSheet(savedGasUrl, { silent: true });
  }, [currentUser, settings.gasWebAppUrl, handleSyncFromSheet]);

  const handleSaveBill = async (invoiceToSave: Invoice) => {
    setSavingBill(true);
    const nowIso = new Date().toISOString();
    const recomputedItems = invoiceToSave.items.map(recalculateItem);
    const normalizedExchangeRows = Array.isArray(invoiceToSave.oldExchangeItems)
      ? normalizeOldExchangeItems(invoiceToSave)
      : normalizeOldExchangeItems(invoiceToSave);
    const recomputedExchange =
      normalizedExchangeRows.length > 0
        ? aggregateOldExchangeItems(normalizedExchangeRows)
        : calculateOldExchange(invoiceToSave.oldExchange);

    const normalizedSplits = Array.isArray(invoiceToSave.splitPayments)
      ? invoiceToSave.splitPayments.map((row, idx) => ({
          id: row.id || `split-${idx + 1}`,
          mode: row.mode,
          amount: Math.max(0, round2(Number(row.amount) || 0)),
        }))
      : normalizeSplitPayments(invoiceToSave);
    const nonZeroSplits = normalizedSplits.filter((row) => (Number(row.amount) || 0) > 0);
    const splitSum = round2(nonZeroSplits.reduce((s, r) => s + (Number(r.amount) || 0), 0));

    // Preserve carried-forward advance payments from converted Advance Orders (pay-ord-adv-*)
    const existingHistory = Array.isArray(invoiceToSave.paymentHistory)
      ? invoiceToSave.paymentHistory
      : [];
    const priorOrderAdvances = existingHistory.filter((entry) =>
      entry.id.startsWith('pay-ord-adv-')
    );
    const priorOrderAdvanceSum = round2(
      priorOrderAdvances.reduce((s, entry) => s + (Number(entry.amount) || 0), 0)
    );
    const laterInstallments = existingHistory.filter(
      (entry) => !entry.id.startsWith('pay-init-') && !entry.id.startsWith('pay-ord-adv-')
    );
    const laterInstallmentSum = round2(
      laterInstallments.reduce((s, entry) => s + (Number(entry.amount) || 0), 0)
    );

    const finalAmountPaid = Array.isArray(invoiceToSave.splitPayments)
      ? round2(priorOrderAdvanceSum + splitSum + laterInstallmentSum)
      : round2(Number(invoiceToSave.amountPaid) || 0);
    const resolvedPaymentMode = summarizePaymentMode(normalizedSplits);

    const recomputedTotals = calculateInvoiceTotals(
      recomputedItems,
      recomputedExchange,
      Number(invoiceToSave.discount) || 0,
      invoiceToSave.billMode,
      finalAmountPaid
    );

    const cleanedMobile = sanitizeIndianMobile(invoiceToSave.customerMobile);
    const cleanedName = invoiceToSave.customerName.trim() || 'Walk-in Customer';
    const existingCustomer = cleanedMobile
      ? customers.find((c) => sanitizeIndianMobile(c.mobile) === cleanedMobile)
      : customers.find((c) => c.name.trim().toLowerCase() === cleanedName.toLowerCase());
    const resolvedCustomerId =
      invoiceToSave.customerId?.trim() ||
      existingCustomer?.customerId ||
      generateCustomerId(customers, settings.shopPrefix);

    const invNoTrimmed = invoiceToSave.invoiceNumber.trim();
    const isOrderBill = isAdvanceOrderInvoice(invoiceToSave);

    let resolvedHistory: PaymentHistoryEntry[];
    if (
      laterInstallments.length > 0 &&
      Math.abs(sumPaymentHistory(existingHistory) - finalAmountPaid) < 0.01
    ) {
      resolvedHistory = existingHistory;
    } else if (nonZeroSplits.length > 0) {
      const initEntries: PaymentHistoryEntry[] = nonZeroSplits.map((row, idx) => ({
        id: `pay-init-${invNoTrimmed}-${idx + 1}`,
        date: invoiceToSave.date,
        amount: round2(Number(row.amount) || 0),
        mode: row.mode,
        note: isOrderBill
          ? `Advance Booking (${row.mode})`
          : priorOrderAdvances.length > 0
            ? `Delivery Balance (${row.mode})`
            : nonZeroSplits.length > 1
              ? `Split Payment at Billing (${row.mode})`
              : 'Payment at Billing',
      }));
      resolvedHistory = [...priorOrderAdvances, ...initEntries, ...laterInstallments];
    } else if (priorOrderAdvances.length > 0) {
      resolvedHistory = [...priorOrderAdvances, ...laterInstallments];
    } else if (finalAmountPaid > 0) {
      resolvedHistory = [
        {
          id: `pay-init-${invNoTrimmed}-1`,
          date: invoiceToSave.date,
          amount: round2(finalAmountPaid),
          mode: resolvedPaymentMode,
          note: isOrderBill ? 'Advance Booking' : 'Payment at Billing',
        },
        ...laterInstallments,
      ];
    } else {
      resolvedHistory = laterInstallments;
    }

    const cleanInvoice: Invoice = {
      ...invoiceToSave,
      invoiceNumber: invNoTrimmed,
      billType:
        invoiceToSave.billType === 'OPENING_DUE' ? 'OPENING_DUE' : invoiceToSave.billMode,
      createdBy: invoiceToSave.createdBy || currentUser?.fullName || 'Admin',
      customerId: resolvedCustomerId,
      customerName: cleanedName,
      customerPan: invoiceToSave.customerPan?.trim().toUpperCase() || '',
      customerAadhaar: invoiceToSave.customerAadhaar?.trim() || '',
      customerDob: invoiceToSave.customerDob?.trim() || '',
      customerAnniversary: invoiceToSave.customerAnniversary?.trim() || '',
      expectedDeliveryDate: isOrderBill
        ? invoiceToSave.expectedDeliveryDate || ''
        : undefined,
      isRateLocked: isOrderBill
        ? invoiceToSave.isRateLocked !== false
        : invoiceToSave.isRateLocked,
      rateLocked: isOrderBill
        ? invoiceToSave.isRateLocked !== false
        : invoiceToSave.rateLocked,
      rateLockedDate: isOrderBill
        ? invoiceToSave.isRateLocked !== false
          ? invoiceToSave.rateLockedDate || invoiceToSave.date
          : undefined
        : invoiceToSave.rateLockedDate,
      rateLockOverride: isOrderBill ? Boolean(invoiceToSave.rateLockOverride) : invoiceToSave.rateLockOverride,
      rateLockedBy: isOrderBill ? invoiceToSave.rateLockedBy : invoiceToSave.rateLockedBy,
      advancePctAtBooking: isOrderBill ? invoiceToSave.advancePctAtBooking : invoiceToSave.advancePctAtBooking,
      items: recomputedItems,
      oldExchange: recomputedExchange,
      oldExchangeItems: normalizedExchangeRows,
      discount: Number(invoiceToSave.discount) || 0,
      paymentMode: resolvedPaymentMode,
      splitPayments: normalizedSplits,
      amountPaid: finalAmountPaid,
      paymentHistory: resolvedHistory,
      ...recomputedTotals,
      updatedAt: nowIso,
      createdAt: invoiceToSave.createdAt || nowIso,
    };

    const originalNo = editingOriginalInvoiceNo;
    const matchNo = originalNo || cleanInvoice.invoiceNumber;
    const existsIdx = bills.findIndex((b) => b.invoiceNumber === matchNo);
    const prevSavedInvoice =
      existsIdx >= 0
        ? bills[existsIdx]
        : bills.find((b) => b.invoiceNumber === cleanInvoice.invoiceNumber);

    let updatedBills: Invoice[];
    if (existsIdx >= 0) {
      updatedBills = bills
        .map((b, idx) => (idx === existsIdx ? cleanInvoice : b))
        .filter((b, idx) => idx === existsIdx || b.invoiceNumber !== cleanInvoice.invoiceNumber);
    } else {
      const dupIdx = bills.findIndex((b) => b.invoiceNumber === cleanInvoice.invoiceNumber);
      if (dupIdx >= 0) {
        updatedBills = bills.map((b, idx) => (idx === dupIdx ? cleanInvoice : b));
      } else {
        updatedBills = [cleanInvoice, ...bills];
      }
    }

    // Ensure customer Aadhaar is masked before persisting
    if (cleanInvoice.customerAadhaar) {
      cleanInvoice.customerAadhaar = maskAadhaar(cleanInvoice.customerAadhaar);
    }

    // If this final bill was converted from an Advance Order, mark original order CONVERTED
    // so it is excluded from FY Sales, GST Radar, CA Sales Register, Galla & Bakir Khata.
    let linkedConvertedOrder: Invoice | null = null;
    if (cleanInvoice.convertedFromOrderNo) {
      updatedBills = updatedBills.map((b) => {
        if (b.invoiceNumber === cleanInvoice.convertedFromOrderNo) {
          linkedConvertedOrder = {
            ...b,
            status: 'CONVERTED',
            convertedToInvoiceNo: cleanInvoice.invoiceNumber,
            updatedAt: nowIso,
          };
          return linkedConvertedOrder;
        }
        return b;
      });
    }

    // Apply Ready Stock deductions & edit restorations (Tagged -> SOLD/AVAILABLE, Bulk -> delta weight & pieces)
    const modifiedStockItems: StockItem[] = [];
    if (cleanInvoice.status !== 'CANCELLED') {
      const nextUsedByStockId = new Map<
        string,
        { netWeight: number; grossWeight: number; pieces: number }
      >();
      for (const item of cleanInvoice.items) {
        if (!item.stockId) continue;
        const cur = nextUsedByStockId.get(item.stockId) || {
          netWeight: 0,
          grossWeight: 0,
          pieces: 0,
        };
        cur.netWeight = round3(cur.netWeight + (Number(item.netWeight) || 0));
        cur.grossWeight = round3(
          cur.grossWeight + (Number(item.grossWeight) || Number(item.netWeight) || 0)
        );
        cur.pieces += Math.max(1, Math.round(Number(item.stockPiecesDeducted) || 1));
        nextUsedByStockId.set(item.stockId, cur);
      }

      const prevUsedByStockId = new Map<
        string,
        { netWeight: number; grossWeight: number; pieces: number }
      >();
      if (prevSavedInvoice && prevSavedInvoice.status !== 'CANCELLED') {
        for (const item of prevSavedInvoice.items) {
          if (!item.stockId) continue;
          const cur = prevUsedByStockId.get(item.stockId) || {
            netWeight: 0,
            grossWeight: 0,
            pieces: 0,
          };
          cur.netWeight = round3(cur.netWeight + (Number(item.netWeight) || 0));
          cur.grossWeight = round3(
            cur.grossWeight + (Number(item.grossWeight) || Number(item.netWeight) || 0)
          );
          cur.pieces += Math.max(1, Math.round(Number(item.stockPiecesDeducted) || 1));
          prevUsedByStockId.set(item.stockId, cur);
        }
      }

      if (nextUsedByStockId.size > 0 || prevUsedByStockId.size > 0) {
        const updatedStockList = stockItems.map((stock) => {
          const nextUsage = nextUsedByStockId.get(stock.id);
          const prevUsage = prevUsedByStockId.get(stock.id);
          if (!nextUsage && !prevUsage) return stock;

          if (stock.stockType === 'TAGGED') {
            if (nextUsage) {
              if (stock.status === 'SOLD' && stock.soldInvoiceNo === cleanInvoice.invoiceNumber) {
                return stock;
              }
              const soldStock: StockItem = {
                ...stock,
                status: 'SOLD',
                soldInvoiceNo: cleanInvoice.invoiceNumber,
                soldDate: cleanInvoice.date,
                updatedAt: nowIso,
              };
              modifiedStockItems.push(soldStock);
              return soldStock;
            }
            // Item was unlinked/removed while editing an existing bill -> restore TAGGED piece
            if (
              prevUsage &&
              stock.status === 'SOLD' &&
              (stock.soldInvoiceNo === cleanInvoice.invoiceNumber ||
                (originalNo && stock.soldInvoiceNo === originalNo))
            ) {
              const restoredTag: StockItem = {
                ...stock,
                status: 'AVAILABLE',
                soldInvoiceNo: undefined,
                soldDate: undefined,
                updatedAt: nowIso,
              };
              modifiedStockItems.push(restoredTag);
              return restoredTag;
            }
            return stock;
          }

          // BULK pool delta (positive = deduct more, negative = restore removed/reduced weight & qty)
          const deltaNet = round3((nextUsage?.netWeight || 0) - (prevUsage?.netWeight || 0));
          const deltaGross = round3((nextUsage?.grossWeight || 0) - (prevUsage?.grossWeight || 0));
          const deltaPieces = (nextUsage?.pieces || 0) - (prevUsage?.pieces || 0);
          if (Math.abs(deltaNet) < 0.0005 && Math.abs(deltaGross) < 0.0005 && deltaPieces === 0) {
            return stock;
          }
          const nextNet = round3(Math.max(0, (Number(stock.netWeight) || 0) - deltaNet));
          const nextGross = round3(
            Math.max(nextNet, (Number(stock.grossWeight) || Number(stock.netWeight) || 0) - deltaGross)
          );
          const nextPieces = Math.max(0, (Number(stock.pieceCount) || 0) - deltaPieces);
          const updatedBulk: StockItem = {
            ...stock,
            netWeight: nextNet,
            grossWeight: nextGross,
            pieceCount: nextPieces,
            updatedAt: nowIso,
          };
          modifiedStockItems.push(updatedBulk);
          return updatedBulk;
        });

        if (modifiedStockItems.length > 0) {
          setStockItems(updatedStockList);
          saveStockItems(updatedStockList);
        }
      }
    }

    const updatedCustomers = deriveCustomersFromBills(
      updatedBills,
      customers,
      settings.shopPrefix
    );

    setBills(updatedBills);
    saveBills(updatedBills);
    setCustomers(updatedCustomers);
    saveCustomers(updatedCustomers);

    // Keep the saved/updated invoice loaded on screen so the user can Preview/PDF/Print/WhatsApp immediately
    saveDraftInvoice(null);
    setDraftInvoice(cleanInvoice);
    setEditingOriginalInvoiceNo(cleanInvoice.invoiceNumber);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (!targetUrl) {
      showToast('Bill saved locally. Paste your Google Apps Script /exec URL in Settings to sync.', 'info');
      setSavingBill(false);
      return;
    }

    const syncResult = await postToGas(targetUrl, {
      action: 'saveInvoice',
      invoiceNo: cleanInvoice.invoiceNumber,
      originalInvoiceNo: originalNo || cleanInvoice.invoiceNumber,
      invoice: cleanInvoice,
      customers: updatedCustomers,
    });

    if (linkedConvertedOrder) {
      await postToGas(targetUrl, {
        action: 'saveInvoice',
        invoiceNo: (linkedConvertedOrder as Invoice).invoiceNumber,
        originalInvoiceNo: (linkedConvertedOrder as Invoice).invoiceNumber,
        invoice: linkedConvertedOrder,
        customers: updatedCustomers,
      });
    }

    for (const modStock of modifiedStockItems) {
      await postToGas(targetUrl, {
        action: 'saveStock',
        stockItem: modStock,
      });
    }

    if (syncResult.ok) {
      showToast(
        linkedConvertedOrder
          ? `Final Bill ${cleanInvoice.invoiceNumber} saved & linked to Order ${(linkedConvertedOrder as Invoice).invoiceNumber}!`
          : modifiedStockItems.length > 0
            ? 'Bill & Ready Stock deduction synced to Google Sheet!'
            : 'Sent to Google Sheet! Please check your Sheet tab.',
        'success'
      );
    } else {
      showToast(syncResult.message, 'error');
    }

    setSavingBill(false);
  };

  const handleConvertOrderToBill = (
    order: Invoice,
    targetMode: 'CASH_MEMO' | 'TAX_INVOICE' = 'CASH_MEMO'
  ) => {
    const today = getTodayIST();
    const nowIso = new Date().toISOString();

    // Respect Rate Lock: if order was NOT rate-locked, apply today's prevailing showroom rate
    const wasRateLocked = order.isRateLocked !== false && order.rateLocked !== false;
    const convertedItems: BillItem[] = order.items.map((item, idx) => {
      const effectiveRate = wasRateLocked
        ? item.lockedRatePerGm || item.metalRate
        : getDefaultRateForCategory(item.metalCategory, settings);
      return recalculateItem({
        ...item,
        id: `item-conv-${Date.now()}-${idx + 1}`,
        metalRate: effectiveRate,
        lockedRatePerGm: wasRateLocked ? effectiveRate : undefined,
        bookedWeightGm: item.bookedWeightGm || item.netWeight,
      });
    });

    // Carry forward all previous advance payments from the order with pay-ord-adv-* IDs
    const orderHistory = normalizePaymentHistory(order);
    const carriedAdvances: PaymentHistoryEntry[] =
      orderHistory.length > 0
        ? orderHistory.map((p, idx) => ({
            id: `pay-ord-adv-${order.invoiceNumber}-${idx + 1}`,
            date: p.date || order.date,
            amount: round2(Number(p.amount) || 0),
            mode: p.mode || 'Cash',
            note: `Advance from Order ${order.invoiceNumber}${p.note ? ` (${p.note})` : ''}`,
          }))
        : (Number(order.amountPaid) || 0) > 0
          ? [
              {
                id: `pay-ord-adv-${order.invoiceNumber}-1`,
                date: order.date,
                amount: round2(Number(order.amountPaid) || 0),
                mode: order.paymentMode || 'Cash',
                note: `Advance from Order ${order.invoiceNumber}`,
              },
            ]
          : [];

    const advanceTotal = round2(
      carriedAdvances.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0)
    );
    const exchangeRows = normalizeOldExchangeItems(order);
    const oldExchange =
      exchangeRows.length > 0
        ? aggregateOldExchangeItems(exchangeRows)
        : calculateOldExchange(order.oldExchange);
    const totals = calculateInvoiceTotals(
      convertedItems,
      oldExchange,
      Number(order.discount) || 0,
      targetMode,
      advanceTotal
    );

    const convertedDraft: Invoice = {
      id: `inv-${Date.now()}`,
      invoiceNumber: generateNextInvoiceNumber(bills),
      date: today,
      billMode: targetMode,
      billType: targetMode,
      isRateLocked: wasRateLocked,
      rateLocked: wasRateLocked,
      rateLockedDate: wasRateLocked ? order.rateLockedDate || order.date : undefined,
      rateLockOverride: wasRateLocked ? order.rateLockOverride : undefined,
      rateLockedBy: wasRateLocked ? order.rateLockedBy : undefined,
      convertedFromOrderNo: order.invoiceNumber,
      createdBy: currentUser?.fullName || 'Admin',
      customerId: order.customerId,
      customerMobile: order.customerMobile,
      customerName: order.customerName,
      customerAddress: order.customerAddress,
      customerPan: order.customerPan,
      customerAadhaar: order.customerAadhaar,
      customerDob: order.customerDob,
      customerAnniversary: order.customerAnniversary,
      items: convertedItems,
      oldExchange,
      oldExchangeItems: exchangeRows,
      discount: Number(order.discount) || 0,
      paymentMode: 'Cash',
      splitPayments: [],
      amountPaid: advanceTotal,
      paymentHistory: carriedAdvances,
      ...totals,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setEditingOriginalInvoiceNo(null);
    setDraftInvoice(convertedDraft);
    setActiveTab('new-bill');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const modeLabel = targetMode === 'TAX_INVOICE' ? 'Tax Invoice (GST 3%)' : 'Cash Memo (Non-GST)';
    showToast(
      `Loaded Order ${order.invoiceNumber} into ${modeLabel} with ₹${advanceTotal.toLocaleString('en-IN')} carried-forward advance.`,
      'success'
    );
  };

  const handleReopenOrder = async (order: Invoice) => {
    const nowIso = new Date().toISOString();
    const reopened: Invoice = {
      ...order,
      status: 'ACTIVE',
      convertedToInvoiceNo: undefined,
      updatedAt: nowIso,
    };
    const updatedBills = bills.map((b) =>
      b.invoiceNumber === order.invoiceNumber ? reopened : b
    );
    const updatedCustomers = deriveCustomersFromBills(
      updatedBills,
      customers,
      settings.shopPrefix
    );
    setBills(updatedBills);
    saveBills(updatedBills);
    setCustomers(updatedCustomers);
    saveCustomers(updatedCustomers);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      await postToGas(targetUrl, {
        action: 'saveInvoice',
        invoiceNo: reopened.invoiceNumber,
        originalInvoiceNo: reopened.invoiceNumber,
        invoice: reopened,
        customers: updatedCustomers,
      });
    }
    showToast(`Order ${order.invoiceNumber} re-opened and ready to convert again.`, 'info');
  };

  const handleEditBill = (invoice: Invoice) => {
    const cloned: Invoice = JSON.parse(JSON.stringify(invoice));
    cloned.splitPayments = normalizeSplitPayments(cloned).filter((r) => (Number(r.amount) || 0) > 0);
    cloned.oldExchangeItems = normalizeOldExchangeItems(cloned);
    setDraftInvoice(cloned);
    setEditingOriginalInvoiceNo(invoice.invoiceNumber);
    setActiveTab('new-bill');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelBill = async (
    invoiceNumber: string,
    reason: string,
    allowViaRefund = false
  ) => {
    if (!isAdmin && !allowViaRefund) {
      showToast('Only Admin can cancel invoices.', 'error');
      return;
    }
    const target = bills.find((b) => b.invoiceNumber === invoiceNumber);
    if (!target) return;

    const nowIso = new Date().toISOString();
    const cancelledInvoice: Invoice = {
      ...target,
      billType: 'CANCELLED',
      status: 'CANCELLED',
      cancelReason: reason.trim() || 'Cancelled by Admin',
      cancelledAt: nowIso,
      cancelledBy: currentUser?.fullName || 'Admin',
      updatedAt: nowIso,
    };

    const updatedBills = bills.map((b) =>
      b.invoiceNumber === invoiceNumber ? cancelledInvoice : b
    );
    const updatedCustomers = deriveCustomersFromBills(
      updatedBills,
      customers,
      settings.shopPrefix
    );
    setBills(updatedBills);
    saveBills(updatedBills);
    setCustomers(updatedCustomers);
    saveCustomers(updatedCustomers);

    // Restore BOTH TAGGED stock pieces (AVAILABLE) and BULK tray weights/quantities back to ReadyStock
    const bulkRestoreByStockId = new Map<
      string,
      { netWeight: number; grossWeight: number; pieces: number }
    >();
    for (const item of target.items || []) {
      if (!item.stockId) continue;
      const cur = bulkRestoreByStockId.get(item.stockId) || {
        netWeight: 0,
        grossWeight: 0,
        pieces: 0,
      };
      cur.netWeight = round3(cur.netWeight + (Number(item.netWeight) || 0));
      cur.grossWeight = round3(
        cur.grossWeight + (Number(item.grossWeight) || Number(item.netWeight) || 0)
      );
      cur.pieces += Math.max(1, Math.round(Number(item.stockPiecesDeducted) || 1));
      bulkRestoreByStockId.set(item.stockId, cur);
    }

    const restoredStockItems: StockItem[] = [];
    const nextStockList = stockItems.map((stock) => {
      if (stock.stockType === 'TAGGED' && stock.soldInvoiceNo === invoiceNumber) {
        const restored: StockItem = {
          ...stock,
          status: 'AVAILABLE',
          soldInvoiceNo: undefined,
          soldDate: undefined,
          updatedAt: nowIso,
        };
        restoredStockItems.push(restored);
        return restored;
      }
      if (stock.stockType === 'BULK') {
        const bulkBack = bulkRestoreByStockId.get(stock.id);
        if (bulkBack && (bulkBack.netWeight > 0 || bulkBack.grossWeight > 0 || bulkBack.pieces > 0)) {
          const restoredNet = round3((Number(stock.netWeight) || 0) + bulkBack.netWeight);
          const restoredGross = round3(
            Math.max(
              restoredNet,
              (Number(stock.grossWeight) || Number(stock.netWeight) || 0) + bulkBack.grossWeight
            )
          );
          const restoredPieces = Math.max(0, (Number(stock.pieceCount) || 0) + bulkBack.pieces);
          const restoredBulk: StockItem = {
            ...stock,
            netWeight: restoredNet,
            grossWeight: restoredGross,
            pieceCount: restoredPieces,
            updatedAt: nowIso,
          };
          restoredStockItems.push(restoredBulk);
          return restoredBulk;
        }
      }
      return stock;
    });
    if (restoredStockItems.length > 0) {
      setStockItems(nextStockList);
      saveStockItems(nextStockList);
    }

    if (draftInvoice.invoiceNumber === invoiceNumber) {
      setDraftInvoice(cancelledInvoice);
    }

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      await postToGas(targetUrl, {
        action: 'saveInvoice',
        invoiceNo: cancelledInvoice.invoiceNumber,
        originalInvoiceNo: cancelledInvoice.invoiceNumber,
        invoice: cancelledInvoice,
        customers: updatedCustomers,
      });
      for (const restored of restoredStockItems) {
        await postToGas(targetUrl, {
          action: 'saveStock',
          stockItem: restored,
        });
      }
    }
    showToast(
      restoredStockItems.length > 0
        ? `Marked ${invoiceNumber} as CANCELLED & restored ${restoredStockItems.length} stock item(s) (Tagged & Bulk) to Ready Stock.`
        : `Marked invoice ${invoiceNumber} as CANCELLED (audit trail saved).`,
      'info'
    );
  };

  const handleSaveCashOutflow = async (
    entry: CashOutflowEntry,
    cancelOrderInvoiceNo?: string
  ): Promise<void> => {
    const nextOutflows = [entry, ...cashOutflows];
    setCashOutflows(nextOutflows);
    saveCashOutflows(nextOutflows);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveExpense',
        expense: entry,
      });
      if (!syncRes.ok) {
        showToast(syncRes.message, 'error');
      }
    }

    if (cancelOrderInvoiceNo) {
      await handleCancelBill(
        cancelOrderInvoiceNo,
        `Order Cancelled & Refunded (${entry.description})`,
        true
      );
      showToast(
        `Refund ₹${entry.amount.toLocaleString('en-IN')} logged & Order ${cancelOrderInvoiceNo} marked CANCELLED!`,
        'success'
      );
    } else {
      showToast(
        `Cash outflow of ₹${entry.amount.toLocaleString('en-IN')} recorded${targetUrl ? ' & synced to Google Sheet!' : ' locally.'}`,
        'success'
      );
    }
  };

  const handleDeleteCashOutflow = async (id: string): Promise<void> => {
    if (!isAdmin) return;
    const nextOutflows = cashOutflows.filter((e) => e.id !== id);
    setCashOutflows(nextOutflows);
    saveCashOutflows(nextOutflows);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      await postToGas(targetUrl, {
        action: 'deleteExpense',
        expenseId: id,
      });
    }
    showToast('Cash outflow entry deleted.', 'info');
  };

  const handleRecordDuePayment = async (params: {
    invoiceNumber: string;
    amountPaid: number;
    paymentMode: PaymentMode;
    date: string;
    note?: string;
  }): Promise<Invoice | null> => {
    const target = bills.find((b) => b.invoiceNumber === params.invoiceNumber);
    if (!target) return null;

    const nowIso = new Date().toISOString();
    const newAmountPaid = round2(
      (Number(target.amountPaid) || 0) + (Number(params.amountPaid) || 0)
    );
    const recomputedTotals = calculateInvoiceTotals(
      target.items,
      target.oldExchange,
      Number(target.discount) || 0,
      target.billMode,
      newAmountPaid
    );

    const paymentEntry: DuePaymentRecord = {
      id: `pay-${Date.now()}`,
      date: params.date,
      amountPaid: round2(Number(params.amountPaid) || 0),
      paymentMode: params.paymentMode,
      remainingBalance: recomputedTotals.balanceDue,
      note: params.note,
      recordedAt: nowIso,
    };

    const existingHistory = normalizePaymentHistory(target);
    const nextHistory: PaymentHistoryEntry[] = [
      ...existingHistory,
      {
        id: paymentEntry.id,
        date: params.date,
        amount: paymentEntry.amountPaid,
        mode: params.paymentMode,
        note: params.note || 'Due Installment',
      },
    ];

    const updatedInvoice: Invoice = {
      ...target,
      amountPaid: newAmountPaid,
      paymentHistory: nextHistory,
      duePayments: [...(target.duePayments || []), paymentEntry],
      ...recomputedTotals,
      updatedAt: nowIso,
    };

    const updatedBills = bills.map((b) =>
      b.invoiceNumber === params.invoiceNumber ? updatedInvoice : b
    );
    const updatedCustomers = deriveCustomersFromBills(
      updatedBills,
      customers,
      settings.shopPrefix
    );

    setBills(updatedBills);
    saveBills(updatedBills);
    setCustomers(updatedCustomers);
    saveCustomers(updatedCustomers);

    if (draftInvoice.invoiceNumber === params.invoiceNumber) {
      setDraftInvoice(updatedInvoice);
    }

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'recordDuePayment',
        invoiceNo: params.invoiceNumber,
        amountPaid: paymentEntry.amountPaid,
        paymentMode: params.paymentMode,
        date: params.date,
        invoice: updatedInvoice,
        customers: updatedCustomers,
      });
      if (syncRes.ok) {
        showToast('Due payment recorded & synced to Google Sheet!', 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast('Due payment recorded locally.', 'info');
    }

    return updatedInvoice;
  };

  const handleUpdatePaymentHistory = async (
    invoiceNumber: string,
    nextHistory: PaymentHistoryEntry[]
  ): Promise<Invoice | null> => {
    const nowIso = new Date().toISOString();
    const paidTotal = sumPaymentHistory(nextHistory);
    const savedTarget = bills.find((b) => b.invoiceNumber === invoiceNumber);
    const target =
      savedTarget || (draftInvoice.invoiceNumber === invoiceNumber ? draftInvoice : null);
    if (!target) return null;

    const recomputedTotals = calculateInvoiceTotals(
      target.items,
      target.oldExchange,
      Number(target.discount) || 0,
      target.billMode,
      paidTotal
    );

    const updatedInvoice: Invoice = {
      ...target,
      amountPaid: paidTotal,
      paymentHistory: nextHistory,
      ...recomputedTotals,
      updatedAt: nowIso,
    };

    if (draftInvoice.invoiceNumber === invoiceNumber || paymentLedgerTarget?.mode === 'draft') {
      setDraftInvoice(updatedInvoice);
    }

    if (savedTarget) {
      const updatedBills = bills.map((b) =>
        b.invoiceNumber === invoiceNumber ? updatedInvoice : b
      );
      const updatedCustomers = deriveCustomersFromBills(
        updatedBills,
        customers,
        settings.shopPrefix
      );
      setBills(updatedBills);
      saveBills(updatedBills);
      setCustomers(updatedCustomers);
      saveCustomers(updatedCustomers);

      const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
      if (targetUrl) {
        const syncRes = await postToGas(targetUrl, {
          action: 'updatePaymentHistory',
          invoiceNo: invoiceNumber,
          paymentHistory: nextHistory,
          invoice: updatedInvoice,
          customers: updatedCustomers,
        });
        if (syncRes.ok) {
          showToast('Payment history updated & synced to Google Sheet!', 'success');
        } else {
          showToast(syncRes.message, 'error');
        }
      } else {
        showToast('Payment history updated locally.', 'info');
      }
    } else {
      showToast('Payment history updated on draft bill.', 'info');
    }

    return updatedInvoice;
  };

  const handleSaveLoan = async (loan: BondhokiLoan): Promise<void> => {
    const existsIdx = bondhokiLoans.findIndex(
      (l) => l.id === loan.id || l.ticketNo === loan.ticketNo
    );
    const nextLoans =
      existsIdx >= 0
        ? bondhokiLoans.map((l, idx) => (idx === existsIdx ? loan : l))
        : [loan, ...bondhokiLoans];

    setBondhokiLoans(nextLoans);
    saveBondhokiLoans(nextLoans);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveLoan',
        loan,
      });
      if (syncRes.ok) {
        showToast(`Bondhoki ${loan.ticketNo} saved & synced to Google Sheet!`, 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast(`Bondhoki ${loan.ticketNo} saved locally.`, 'success');
    }
  };

  const handleSaveScheme = async (scheme: SwarnaSanchayScheme): Promise<void> => {
    const existsIdx = schemes.findIndex(
      (s) => s.id === scheme.id || s.schemeNo === scheme.schemeNo
    );
    const nextSchemes =
      existsIdx >= 0
        ? schemes.map((s, idx) => (idx === existsIdx ? scheme : s))
        : [scheme, ...schemes];

    setSchemes(nextSchemes);
    saveSchemes(nextSchemes);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveScheme',
        scheme,
      });
      if (syncRes.ok) {
        showToast(`Scheme ${scheme.schemeNo} saved & synced to Google Sheet!`, 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast(`Scheme ${scheme.schemeNo} saved locally.`, 'success');
    }
  };

  const handleSaveUsers = async (nextUsers: AppUser[]): Promise<void> => {
    if (!isAdmin) return;
    setUsers(nextUsers);
    saveUsers(nextUsers);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveUsers',
        users: nextUsers,
      });
      if (syncRes.ok) {
        showToast('User accounts saved & synced to Google Sheet!', 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast('User accounts updated locally.', 'success');
    }
  };

  const handleGasUrlChange = (url: string) => {
    setStoredGasUrl(url);
    setSettings((prev) => {
      const updated = { ...prev, gasWebAppUrl: url };
      saveSettings(updated);
      return updated;
    });
  };

  const handleSaveSettings = async (nextSettings: ShopSettings) => {
    if (!isAdmin) return;
    setSettings(nextSettings);
    saveSettings(nextSettings);

    const targetUrl = (nextSettings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (!targetUrl) {
      showToast('Settings saved locally. Paste your Google Apps Script /exec URL to sync.', 'info');
      return;
    }

    const res = await postToGas(targetUrl, {
      action: 'saveSettings',
      settings: nextSettings,
    });
    if (res.ok) {
      showToast('Settings synced to Google Sheet!', 'success');
    } else {
      showToast(res.message, 'error');
    }
  };

  const handleOpenRateEditor = () => {
    const base24k =
      settings.defaultGold24kRate ||
      derive24kFrom22k(settings.defaultGold22kRate || 7250, settings.markup22kPct ?? 0);
    setRateDraft24k(String(base24k));
    setRateDraft22k(String(settings.defaultGold22kRate || 0));
    setRateDraft18k(String(settings.defaultGold18kRate || 0));
    setRateDraft14k(String(settings.defaultGold14kRate || 0));
    setRateDraft9k(String(settings.defaultGold9kRate || 0));
    setRateDraftSilver(String(settings.defaultSilverRate || 0));
    setRateDraftSilver925(String(settings.defaultSilver925Rate || 0));
    setLiveRateNotice(null);
    setRateEditorOpen((prev) => !prev);
  };

  const handleFetchLiveInrRates = async () => {
    setFetchingLiveRate(true);
    setLiveRateNotice(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch('https://data-asg.goldprice.org/dbXRates/INR', {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        items?: Array<{ xauPrice?: number; xagPrice?: number }>;
      };
      const quote = Array.isArray(data?.items) ? data.items[0] : null;
      const xauPerOz = Number(quote?.xauPrice) || 0;
      const xagPerOz = Number(quote?.xagPrice) || 0;
      if (xauPerOz <= 0) {
        throw new Error('Missing INR gold quote');
      }
      const TROY_OZ_TO_GRAMS = 31.1034768;
      const live24k = Math.round(xauPerOz / TROY_OZ_TO_GRAMS);
      const liveSilver = xagPerOz > 0 ? Math.round(xagPerOz / TROY_OZ_TO_GRAMS) : 0;
      const derived = calculateDerivedGoldRates(live24k, settings);

      setRateDraft24k(String(live24k));
      setRateDraft22k(String(derived.rate22k));
      setRateDraft18k(String(derived.rate18k));
      setRateDraft14k(String(derived.rate14k));
      setRateDraft9k(String(derived.rate9k));
      if (liveSilver > 0) {
        setRateDraftSilver(String(liveSilver));
        setRateDraftSilver925(String(Math.round(liveSilver * 1.22)));
      }
      setLiveRateNotice({
        tone: 'success',
        text: `Indicative INR spot fetched (24K ₹${live24k.toLocaleString('en-IN')}/gm${liveSilver > 0 ? ` · Silver ₹${liveSilver.toLocaleString('en-IN')}/gm` : ''}). Review & adjust for local Kolkata bullion rates before clicking Save.`,
      });
    } catch {
      setLiveRateNotice({
        tone: 'info',
        text: 'Live market feed could not be reached (offline or blocked by network). Enter today’s local Kolkata 24K Gold & Silver rates manually below.',
      });
    } finally {
      window.clearTimeout(timeoutId);
      setFetchingLiveRate(false);
    }
  };

  const handleRate24kChange = (raw: string) => {
    setRateDraft24k(raw);
    const val24k = parseFloat(raw);
    if (Number.isFinite(val24k) && val24k > 0) {
      const derived = calculateDerivedGoldRates(val24k, settings);
      setRateDraft22k(String(derived.rate22k));
      setRateDraft18k(String(derived.rate18k));
      setRateDraft14k(String(derived.rate14k));
      setRateDraft9k(String(derived.rate9k));
    }
  };

  const handleRecalcFrom24k = () => {
    const val24k = parseFloat(rateDraft24k);
    if (Number.isFinite(val24k) && val24k > 0) {
      const derived = calculateDerivedGoldRates(val24k, settings);
      setRateDraft22k(String(derived.rate22k));
      setRateDraft18k(String(derived.rate18k));
      setRateDraft14k(String(derived.rate14k));
      setRateDraft9k(String(derived.rate9k));
    }
  };

  const handleSaveDailyRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const rate24k = Math.max(0, Number(rateDraft24k) || 0);
    const rate22k = Math.max(0, Number(rateDraft22k) || 0);
    const rate18k = Math.max(0, Number(rateDraft18k) || 0);
    const rate14k = Math.max(0, Number(rateDraft14k) || 0);
    const rate9k = Math.max(0, Number(rateDraft9k) || 0);
    const rateSilver = Math.max(0, Number(rateDraftSilver) || 0);
    const rateSilver925 = Math.max(0, Number(rateDraftSilver925) || 0);

    if (rate22k <= 0 || rate18k <= 0 || rateSilver <= 0) {
      showToast('Please enter valid positive rates for 22K Gold, 18K Gold, and Silver.', 'error');
      return;
    }

    setSavingRate(true);
    const today = getTodayIST();
    const nowIso = new Date().toISOString();
    const computed24k =
      rate24k || derive24kFrom22k(rate22k, settings.markup22kPct ?? 0);
    const derivedFallback = calculateDerivedGoldRates(computed24k, settings);
    const nextSettings: ShopSettings = {
      ...settings,
      defaultGold24kRate: computed24k,
      defaultGold22kRate: rate22k,
      defaultGold18kRate: rate18k,
      defaultGold14kRate: rate14k || derivedFallback.rate14k,
      defaultGold9kRate: rate9k || derivedFallback.rate9k,
      defaultSilverRate: rateSilver,
      defaultSilver925Rate: rateSilver925 || Math.round(rateSilver * 1.22),
    };
    setSettings(nextSettings);
    saveSettings(nextSettings);

    // Immediately apply new daily rates to blank / unweighed draft items
    setDraftInvoice((prev) => {
      const updatedItems = prev.items.map((it) => {
        if (it.grossWeight === 0 && !it.stockId) {
          return recalculateItem({
            ...it,
            metalRate: getDefaultRateForCategory(it.metalCategory, nextSettings),
          });
        }
        return it;
      });
      const totals = calculateInvoiceTotals(
        updatedItems,
        prev.oldExchange,
        Number(prev.discount) || 0,
        prev.billMode,
        Number(prev.amountPaid) || 0
      );
      return { ...prev, items: updatedItems, ...totals };
    });

    const rateEntry: RateHistoryEntry = {
      id: `rate-${today}`,
      date: today,
      rate24k: nextSettings.defaultGold24kRate,
      rate22k: nextSettings.defaultGold22kRate,
      rate18k: nextSettings.defaultGold18kRate,
      rate14k: nextSettings.defaultGold14kRate,
      rate9k: nextSettings.defaultGold9kRate,
      rateSilver: nextSettings.defaultSilverRate,
      rateSilver925: nextSettings.defaultSilver925Rate,
      updatedBy: currentUser?.fullName || 'Admin',
      updatedAt: nowIso,
    };

    const existingIdx = rateHistory.findIndex((r) => r.date === today);
    const nextHistory =
      existingIdx >= 0
        ? rateHistory.map((r, idx) => (idx === existingIdx ? rateEntry : r))
        : [...rateHistory, rateEntry];

    setRateHistory(nextHistory);
    saveRateHistory(nextHistory);

    const targetUrl = (nextSettings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveDailyRate',
        rateEntry: {
          date: today,
          rate24k: rateEntry.rate24k,
          rate22k: rateEntry.rate22k,
          rate18k: rateEntry.rate18k,
          rate14k: rateEntry.rate14k,
          rate9k: rateEntry.rate9k,
          rateSilver: rateEntry.rateSilver,
          rateSilver925: rateEntry.rateSilver925,
          updatedBy: rateEntry.updatedBy,
          updatedAt: nowIso,
        },
        settings: nextSettings,
      });
      if (syncRes.ok) {
        showToast("24K Master & all 6 daily bullion rates updated & logged to Google Sheet (RateHistory)!", 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast("24K Master & all 6 daily bullion rates updated & logged locally.", 'success');
    }

    setSavingRate(false);
    setRateEditorOpen(false);
  };

  const handleSaveStockItem = async (stockItem: StockItem): Promise<void> => {
    const existsIdx = stockItems.findIndex((s) => s.id === stockItem.id);
    const nextStock =
      existsIdx >= 0
        ? stockItems.map((s, idx) => (idx === existsIdx ? stockItem : s))
        : [stockItem, ...stockItems];

    setStockItems(nextStock);
    saveStockItems(nextStock);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveStock',
        stockItem,
      });
      if (syncRes.ok) {
        showToast(`Stock ${stockItem.tagCode} saved & synced to Google Sheet!`, 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast(`Stock ${stockItem.tagCode} saved locally.`, 'success');
    }
  };

  const handleDeleteStockItem = async (stockId: string): Promise<void> => {
    if (!isAdmin) return;
    const nextStock = stockItems.filter((s) => s.id !== stockId);
    setStockItems(nextStock);
    saveStockItems(nextStock);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      await postToGas(targetUrl, {
        action: 'deleteStock',
        stockId,
      });
    }
    showToast('Stock item removed from Ready Stock.', 'info');
  };

  const handleSaveOpeningDue = async (openingInvoice: Invoice): Promise<void> => {
    const cleanedMobile = sanitizeIndianMobile(openingInvoice.customerMobile);
    const cleanedName = openingInvoice.customerName.trim() || 'Walk-in Customer';
    const existingCustomer = cleanedMobile
      ? customers.find((c) => sanitizeIndianMobile(c.mobile) === cleanedMobile)
      : customers.find((c) => c.name.trim().toLowerCase() === cleanedName.toLowerCase());
    const resolvedCustomerId =
      openingInvoice.customerId?.trim() ||
      existingCustomer?.customerId ||
      generateCustomerId(customers, settings.shopPrefix);

    const cleanOpening: Invoice = {
      ...openingInvoice,
      billMode: 'OPENING_DUE',
      billType: 'OPENING_DUE',
      createdBy: currentUser?.fullName || 'Admin',
      customerId: resolvedCustomerId,
      customerName: cleanedName,
      customerMobile: cleanedMobile || openingInvoice.customerMobile.trim(),
    };

    const updatedBills = [cleanOpening, ...bills];
    const updatedCustomers = deriveCustomersFromBills(
      updatedBills,
      customers,
      settings.shopPrefix
    );

    setBills(updatedBills);
    saveBills(updatedBills);
    setCustomers(updatedCustomers);
    saveCustomers(updatedCustomers);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveInvoice',
        invoiceNo: cleanOpening.invoiceNumber,
        originalInvoiceNo: cleanOpening.invoiceNumber,
        billType: 'OPENING_DUE',
        itemsSummary: cleanOpening.itemsSummary || '',
        grandTotal: cleanOpening.grandTotal,
        paidAmount: cleanOpening.amountPaid,
        dueAmount: cleanOpening.balanceDue,
        invoice: cleanOpening,
        customers: updatedCustomers,
      });
      if (syncRes.ok) {
        showToast(
          `Purono Khata (${cleanOpening.invoiceNumber}) saved & synced to Google Sheet!`,
          'success'
        );
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast(
        `Purono Khata (${cleanOpening.invoiceNumber}) saved locally to Bakir Khata.`,
        'success'
      );
    }
  };

  const handleBulkImportStock = async (importedItems: StockItem[]): Promise<void> => {
    if (importedItems.length === 0) return;

    const existingByTag = new Map<string, StockItem>();
    for (const item of stockItems) {
      existingByTag.set(item.tagCode.trim().toUpperCase(), item);
    }

    const updatedList = [...stockItems];
    let addedCount = 0;
    let updatedCount = 0;

    for (const incoming of importedItems) {
      const key = incoming.tagCode.trim().toUpperCase();
      const match = existingByTag.get(key);
      if (match) {
        const idx = updatedList.findIndex((s) => s.id === match.id);
        if (idx >= 0) {
          updatedList[idx] = { ...incoming, id: match.id, createdAt: match.createdAt };
          updatedCount += 1;
        }
      } else {
        updatedList.unshift(incoming);
        existingByTag.set(key, incoming);
        addedCount += 1;
      }
    }

    setStockItems(updatedList);
    saveStockItems(updatedList);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      // Sync in batches of 5 via existing saveStock endpoint so already-deployed Apps Scripts work immediately
      const batchSize = 5;
      let syncFailed = false;
      for (let i = 0; i < importedItems.length; i += batchSize) {
        const chunk = importedItems.slice(i, i + batchSize);
        const results = await Promise.all(
          chunk.map((stockItem) =>
            postToGas(targetUrl, {
              action: 'saveStock',
              stockItem,
            })
          )
        );
        if (results.some((r) => !r.ok)) {
          syncFailed = true;
        }
      }
      if (!syncFailed) {
        showToast(
          `Imported ${addedCount} new & updated ${updatedCount} stock items and synced to Google Sheet!`,
          'success'
        );
      } else {
        showToast(
          `Imported ${importedItems.length} stock items locally, but some Google Sheet sync calls failed.`,
          'error'
        );
      }
    } else {
      showToast(
        `Imported ${addedCount} new & updated ${updatedCount} stock items locally.`,
        'success'
      );
    }
  };

  const handleBulkImportCustomers = async (importedCustomers: Customer[]): Promise<void> => {
    if (importedCustomers.length === 0) return;

    const merged = [...customers];
    const indexByKey = new Map<string, number>();
    merged.forEach((c, idx) => {
      const key = sanitizeIndianMobile(c.mobile) || c.name.trim().toLowerCase();
      if (key) indexByKey.set(key, idx);
    });

    let addedCount = 0;
    let updatedCount = 0;

    for (const incoming of importedCustomers) {
      const mobileClean = sanitizeIndianMobile(incoming.mobile);
      const key = mobileClean || incoming.name.trim().toLowerCase();
      if (!key) continue;

      const existingIdx = indexByKey.get(key);
      if (existingIdx !== undefined) {
        const prev = merged[existingIdx];
        merged[existingIdx] = {
          ...prev,
          name: incoming.name.trim() || prev.name,
          mobile: mobileClean || prev.mobile,
          address: (incoming.address || '').trim() || prev.address,
          dob: (incoming.dob || '').trim() || prev.dob,
          anniversary: (incoming.anniversary || '').trim() || prev.anniversary,
        };
        updatedCount += 1;
      } else {
        const newCid = generateCustomerId(merged, settings.shopPrefix);
        merged.push({
          ...incoming,
          customerId: newCid,
          mobile: mobileClean || incoming.mobile,
        });
        indexByKey.set(key, merged.length - 1);
        addedCount += 1;
      }
    }

    const reconciled = deriveCustomersFromBills(bills, merged, settings.shopPrefix);
    setCustomers(reconciled);
    saveCustomers(reconciled);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveCustomers',
        customers: reconciled,
      });
      if (syncRes.ok) {
        showToast(
          `Imported ${addedCount} new & updated ${updatedCount} customers and synced to Google Sheet!`,
          'success'
        );
      } else {
        showToast(
          `Imported ${addedCount + updatedCount} customers locally (${syncRes.message})`,
          'info'
        );
      }
    } else {
      showToast(
        `Imported ${addedCount} new & updated ${updatedCount} customers into Customer Directory.`,
        'success'
      );
    }
  };

  const handleSaveKarigorEntry = async (entry: KarigorEntry): Promise<void> => {
    const existsIdx = karigorEntries.findIndex((k) => k.id === entry.id);
    const nextEntries =
      existsIdx >= 0
        ? karigorEntries.map((k, idx) => (idx === existsIdx ? entry : k))
        : [entry, ...karigorEntries];

    setKarigorEntries(nextEntries);
    saveKarigorEntries(nextEntries);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      const syncRes = await postToGas(targetUrl, {
        action: 'saveKarigor',
        karigorEntry: entry,
      });
      if (syncRes.ok) {
        showToast(`Karigor ledger entry for ${entry.karigorName} synced to Google Sheet!`, 'success');
      } else {
        showToast(syncRes.message, 'error');
      }
    } else {
      showToast(`Karigor ledger entry for ${entry.karigorName} saved locally.`, 'success');
    }
  };

  const handleDeleteKarigorEntry = async (id: string): Promise<void> => {
    if (!isAdmin) return;
    const nextEntries = karigorEntries.filter((k) => k.id !== id);
    setKarigorEntries(nextEntries);
    saveKarigorEntries(nextEntries);

    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    if (targetUrl) {
      await postToGas(targetUrl, {
        action: 'deleteKarigor',
        karigorId: id,
      });
    }
    showToast('Karigor ledger entry deleted.', 'info');
  };

  const handleBulkMigrateData = async (payload: {
    stockItems: StockItem[];
    customers: Customer[];
    openingDueBills: Invoice[];
    orderBills: Invoice[];
  }): Promise<void> => {
    const {
      stockItems: incomingStock,
      customers: incomingCustomers,
      openingDueBills,
      orderBills,
    } = payload;
    const targetUrl = (settings.gasWebAppUrl || getStoredGasUrl()).trim();
    const importedSummary: string[] = [];

    // 1. Merge Stock Items
    if (incomingStock.length > 0) {
      const existingByTag = new Map<string, StockItem>();
      for (const item of stockItems) {
        existingByTag.set(item.tagCode.trim().toUpperCase(), item);
      }
      const nextStock = [...stockItems];
      for (const incoming of incomingStock) {
        const key = incoming.tagCode.trim().toUpperCase();
        const match = existingByTag.get(key);
        if (match) {
          const idx = nextStock.findIndex((s) => s.id === match.id);
          if (idx >= 0) {
            nextStock[idx] = { ...incoming, id: match.id, createdAt: match.createdAt };
          }
        } else {
          nextStock.unshift(incoming);
          existingByTag.set(key, incoming);
        }
      }
      setStockItems(nextStock);
      saveStockItems(nextStock);
      importedSummary.push(`${incomingStock.length} stock`);

      if (targetUrl) {
        for (let i = 0; i < incomingStock.length; i += 5) {
          const chunk = incomingStock.slice(i, i + 5);
          await Promise.all(
            chunk.map((stockItem) =>
              postToGas(targetUrl, { action: 'saveStock', stockItem })
            )
          );
        }
      }
    }

    // 2. Merge Purono Bakir Khata + Purono Advance Orders into bills
    const incomingBills: Invoice[] = [...openingDueBills, ...orderBills];
    const nextBills = [...bills];
    if (incomingBills.length > 0) {
      for (const bill of incomingBills) {
        const existingIdx = nextBills.findIndex((b) => b.invoiceNumber === bill.invoiceNumber);
        if (existingIdx >= 0) {
          nextBills[existingIdx] = bill;
        } else {
          nextBills.unshift(bill);
        }
      }
      setBills(nextBills);
      saveBills(nextBills);
      if (openingDueBills.length > 0) {
        importedSummary.push(`${openingDueBills.length} Purono Khata`);
      }
      if (orderBills.length > 0) {
        importedSummary.push(`${orderBills.length} Advance Orders`);
      }
    }

    // 3. Merge Customers & reconcile with updated bills
    const mergedCustomers = [...customers];
    if (incomingCustomers.length > 0) {
      const indexByKey = new Map<string, number>();
      mergedCustomers.forEach((c, idx) => {
        const key = sanitizeIndianMobile(c.mobile) || c.name.trim().toLowerCase();
        if (key) indexByKey.set(key, idx);
      });
      for (const incoming of incomingCustomers) {
        const mobileClean = sanitizeIndianMobile(incoming.mobile);
        const key = mobileClean || incoming.name.trim().toLowerCase();
        if (!key) continue;
        const existingIdx = indexByKey.get(key);
        if (existingIdx !== undefined) {
          const prev = mergedCustomers[existingIdx];
          mergedCustomers[existingIdx] = {
            ...prev,
            name: incoming.name.trim() || prev.name,
            mobile: mobileClean || prev.mobile,
            address: (incoming.address || '').trim() || prev.address,
            pan: (incoming.pan || '').trim().toUpperCase() || prev.pan,
            aadhaar: maskAadhaar(incoming.aadhaar) || maskAadhaar(prev.aadhaar),
            dob: (incoming.dob || '').trim() || prev.dob,
            anniversary: (incoming.anniversary || '').trim() || prev.anniversary,
          };
        } else {
          const newCid = generateCustomerId(mergedCustomers, settings.shopPrefix);
          mergedCustomers.push({
            ...incoming,
            aadhaar: maskAadhaar(incoming.aadhaar),
            customerId: newCid,
            mobile: mobileClean || incoming.mobile,
          });
          indexByKey.set(key, mergedCustomers.length - 1);
        }
      }
      importedSummary.push(`${incomingCustomers.length} customers`);
    }

    const reconciledCustomers = deriveCustomersFromBills(
      nextBills,
      mergedCustomers,
      settings.shopPrefix
    );
    setCustomers(reconciledCustomers);
    saveCustomers(reconciledCustomers);

    // 4. Sync imported bills & customers to Google Sheet
    if (targetUrl) {
      if (incomingBills.length > 0) {
        for (let i = 0; i < incomingBills.length; i += 5) {
          const chunk = incomingBills.slice(i, i + 5);
          await Promise.all(
            chunk.map((inv) =>
              postToGas(targetUrl, {
                action: 'saveInvoice',
                invoiceNo: inv.invoiceNumber,
                originalInvoiceNo: inv.invoiceNumber,
                billType: inv.billType || inv.billMode,
                itemsSummary: inv.itemsSummary || '',
                grandTotal: inv.grandTotal,
                paidAmount: inv.amountPaid,
                dueAmount: inv.balanceDue,
                invoice: inv,
              })
            )
          );
        }
      }
      if (incomingCustomers.length > 0 || incomingBills.length > 0) {
        await postToGas(targetUrl, {
          action: 'saveCustomers',
          customers: reconciledCustomers,
        });
      }
    }

    showToast(
      importedSummary.length > 0
        ? `Migration complete! Imported ${importedSummary.join(', ')}${targetUrl ? ' & synced to Google Sheet!' : ' locally.'}`
        : 'No valid records found to migrate.',
      importedSummary.length > 0 ? 'success' : 'info'
    );
  };

  const handleResetDraft = () => {
    saveDraftInvoice(null);
    setEditingOriginalInvoiceNo(null);
    const keepMode: Extract<BillMode, 'CASH_MEMO' | 'ORDER' | 'TAX_INVOICE'> =
      draftInvoice.billMode === 'ORDER' ||
      draftInvoice.billMode === 'TAX_INVOICE' ||
      draftInvoice.billMode === 'CASH_MEMO'
        ? draftInvoice.billMode
        : 'CASH_MEMO';
    setDraftInvoice(
      createFreshInvoice(bills, settings, currentUser?.fullName || 'Admin', keepMode)
    );
  };

  const handleClearAllData = () => {
    if (!isAdmin) return;
    saveDraftInvoice(null);
    setBills([]);
    saveBills([]);
    setCustomers([]);
    saveCustomers([]);
    setEditingOriginalInvoiceNo(null);
    setDraftInvoice(createFreshInvoice([], settings, currentUser?.fullName || 'Admin'));
    showToast('All local bills and customer records cleared.', 'info');
  };

  const activeLedgerInvoice: Invoice | null = paymentLedgerTarget
    ? paymentLedgerTarget.mode === 'draft'
      ? draftInvoice
      : bills.find((b) => b.invoiceNumber === paymentLedgerTarget.invoiceNumber) || null
    : null;

  if (!currentUser) {
    return (
      <>
        <LoginScreen
          settings={settings}
          users={users}
          onLoginSuccess={handleLoginSuccess}
          onSyncUsersFromSheet={() => handleSyncFromSheet()}
          syncingUsers={syncingSheet}
        />
        {toast && (
          <div
            role="status"
            className={`no-print fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-semibold shadow-lg ${
              toast.tone === 'error'
                ? 'border-red-300 bg-red-50 text-red-900'
                : toast.tone === 'info'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-950'
            }`}
          >
            {toast.text}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#0B132B]">
      {/* Flagship Luxury Showroom Header */}
      <header
        ref={navContainerRef}
        className="no-print md:sticky md:top-0 z-30 border-b-2 border-[#D4AF37]/80 bg-[#0B132B] text-white shadow-[0_12px_32px_-12px_rgba(11,19,43,0.45)]"
      >
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Zone 1: ← Home Button + Shop Wordmark & Lokkhi Jhapi Brand Subtitle */}
          <div className="flex min-w-0 items-center gap-2.5 shrink-0">
            {activeTab !== 'home' && (
              <button
                type="button"
                onClick={() => navigateAndClose(() => setActiveTab('home'))}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#D4AF37]/60 bg-[#121D3D] px-2.5 py-1.5 text-xs font-bold text-[#F5E6C4] transition-colors hover:border-[#D4AF37] hover:bg-[#D4AF37] hover:text-[#0B132B]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Home</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateAndClose(() => setActiveTab('home'))}
              className="min-w-0 text-left transition-opacity hover:opacity-90"
            >
              <div className="font-display truncate whitespace-nowrap text-lg lg:text-2xl font-bold leading-tight tracking-wide text-[#F5E6C4] max-w-[170px] sm:max-w-[220px] xl:max-w-[250px]">
                {settings.shopName}
              </div>
              <div
                className="truncate whitespace-nowrap text-[10px] font-semibold tracking-wider text-[#D4AF37]/85"
                style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
              >
                লক্ষ্মী ঝাঁপি | Lokkhi Jhapi
              </div>
            </button>
          </div>

          {/* Zone 2: 6 Clean, Spacious Grouped Dropdown Menus (Zero Horizontal Scrollbar) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1 lg:gap-2"
          >
            {navGroups.map((group) => {
              const isOpen = openDropdown === group.id;
              return (
                <div key={group.id} className="relative">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenDropdown(isOpen ? null : group.id)}
                    className={`relative inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs lg:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      group.isActive || isOpen
                        ? 'bg-white/10 text-[#D4AF37]'
                        : 'text-slate-200/90 hover:bg-white/5 hover:text-[#F5E6C4]'
                    }`}
                  >
                    <span>{group.label}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        isOpen ? 'rotate-180 text-[#D4AF37]' : 'text-[#D4AF37]/75'
                      }`}
                    />
                    {group.isActive && (
                      <span className="absolute inset-x-3 -bottom-2.5 h-[2px] bg-[#D4AF37] shadow-[0_0_8px_rgba(212,175,55,0.65)]" />
                    )}
                  </button>

                  {isOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 top-full z-50 mt-2.5 w-72 overflow-hidden rounded-xl border border-[#D4AF37]/60 bg-white py-1.5 text-[#0B132B] shadow-2xl"
                    >
                      {group.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          onClick={item.onSelect}
                          className={`flex w-full flex-col px-4 py-2.5 text-left transition-colors ${
                            item.isActive
                              ? 'bg-[#FEF9EC] text-[#785106]'
                              : 'text-[#0B132B] hover:bg-[#FAF7F2]'
                          }`}
                        >
                          <span className="text-xs font-bold leading-snug">{item.label}</span>
                          {item.description && (
                            <span className="mt-0.5 text-[11px] leading-tight text-[#6E6354]">
                              {item.description}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Zone 3: Sync + Logout + Mobile Menu Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleSyncFromSheet()}
              disabled={syncingSheet}
              className="btn-gold inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingSheet ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {settings.gasWebAppUrl ? 'Sync Sheet' : 'Connect Sheet'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title={`Logout (${currentUser.fullName})`}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#D4AF37]/35 bg-[#121D3D] px-3 py-1.5 text-xs font-semibold text-[#F5E6C4] transition-colors hover:border-[#D4AF37] hover:bg-[#192852]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span className="hidden sm:inline">Logout</span>
            </button>

            <button
              type="button"
              aria-label="Open navigation drawer"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-[42px] w-[42px] items-center justify-center rounded-lg border border-[#D4AF37]/50 bg-[#121D3D] text-[#F5E6C4] transition-colors hover:border-[#D4AF37] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Expanded 6-Metal Today's Bullion Rate Bar & Active Staff Info */}
        <div className="relative border-t border-[#D4AF37]/20 bg-[#080E20]">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-4 py-1.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="hidden xl:inline mr-1 text-[11px] font-semibold tracking-wider text-[#D4AF37]/90 uppercase">
                Today&apos;s Rates
              </span>

              {[
                { label: '24K', value: settings.defaultGold24kRate || Math.round((settings.defaultGold22kRate || 7250) / 0.916), gold: true },
                { label: '22K', value: settings.defaultGold22kRate, gold: true },
                { label: '18K', value: settings.defaultGold18kRate, gold: true },
                { label: '14K', value: settings.defaultGold14kRate, gold: true },
                { label: '9K', value: settings.defaultGold9kRate, gold: true },
                { label: 'Silver', value: settings.defaultSilverRate, gold: false },
                { label: '925', value: settings.defaultSilver925Rate, gold: false },
              ].map((rate) => (
                <button
                  key={rate.label}
                  type="button"
                  onClick={handleOpenRateEditor}
                  title={`Click to update today's ${rate.label} bullion rate`}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-[11px] transition-colors hover:border-[#D4AF37] hover:bg-[#192852] ${
                    rate.gold
                      ? 'border-[#D4AF37]/40 bg-[#121D3D]'
                      : 'border-slate-400/35 bg-[#121D3D]'
                  }`}
                >
                  <span className={rate.gold ? 'font-semibold text-[#F5E6C4]/80' : 'font-semibold text-slate-300'}>
                    {rate.label}
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      rate.gold ? 'text-[#D4AF37]' : 'text-slate-100'
                    }`}
                  >
                    ₹{Number(rate.value || 0).toLocaleString('en-IN')}
                  </span>
                </button>
              ))}

              <button
                type="button"
                onClick={handleOpenRateEditor}
                className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/75 bg-[#D4AF37]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#F5E6C4] transition-colors hover:bg-[#D4AF37] hover:text-[#0B132B]"
              >
                <Edit3 className="h-3 w-3" />
                Update Today&apos;s Rate
              </button>
            </div>

            <div className="hidden lg:block text-[11px] font-medium text-slate-300 whitespace-nowrap">
              Signed in as <strong className="text-[#F5E6C4]">{currentUser.fullName}</strong> ·{' '}
              <span className="text-[#D4AF37] font-semibold">{currentUser.role}</span>
            </div>
          </div>

          {/* 24K Master Auto-Calculator + 6-Metal Daily Rate Editor (Centered scrollable modal on mobile, anchored popover on desktop) */}
          {rateEditorOpen && (
            <>
              <div
                aria-hidden="true"
                onClick={() => setRateEditorOpen(false)}
                className="fixed inset-0 z-40 bg-[#0B132B]/65 backdrop-blur-xs sm:hidden"
              />
              <div className="fixed inset-x-3 top-1/2 z-50 flex max-h-[90dvh] -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/80 bg-white text-[#0B132B] shadow-2xl sm:absolute sm:inset-x-auto sm:left-6 sm:top-full sm:mt-2 sm:max-h-[85vh] sm:w-[580px] sm:translate-y-0">
                <div className="flex shrink-0 items-center justify-between border-b border-[#E8DFD1] px-4 py-3 sm:px-5 sm:py-3.5">
                  <div className="flex items-center gap-2 pr-2">
                    <TrendingUp className="h-4 w-4 shrink-0 text-[#B8860B]" />
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-bold text-[#0B132B]">
                        Update Today&apos;s Bullion Rates (24K Master Auto-Calculator)
                      </h3>
                      <p className="text-[11px] text-[#6E6354]">
                        Date: {getTodayIST()} (IST) · Enter or fetch 24K rate to auto-compute 22K / 18K / 14K / 9K
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRateEditorOpen(false)}
                    aria-label="Close daily rate editor"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6E6354] hover:bg-[#FAF7F2]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <form
                  onSubmit={handleSaveDailyRate}
                  className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5"
                >
                  {/* 1-Click Live INR Market Rate Fetch Bar */}
                  <div className="flex flex-col gap-2 rounded-xl border border-[#E8DEC8] bg-[#FAF7F2] p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0B132B]">
                        Live Indicative INR Spot Feed
                      </div>
                      <p className="text-[11px] text-[#6E6354]">
                        Auto-fill 24K Gold &amp; Silver (₹/gm) and fine-tune for local Kolkata market
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleFetchLiveInrRates}
                      disabled={fetchingLiveRate}
                      className="btn-navy inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs font-bold disabled:opacity-60"
                    >
                      {fetchingLiveRate ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#D4AF37]" />
                      ) : (
                        <Globe className="h-3.5 w-3.5 text-[#D4AF37]" />
                      )}
                      {fetchingLiveRate ? 'Fetching INR Spot...' : 'Fetch Live INR Market Rate'}
                    </button>
                  </div>

                  {liveRateNotice && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                        liveRateNotice.tone === 'success'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-amber-200 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {liveRateNotice.text}
                    </div>
                  )}

                  {/* 24K Master Rate Input */}
                  <div className="rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                      <div className="flex-1">
                        <label className="mb-1 block text-xs font-bold text-[#785106]">
                          24K Pure Gold Master Rate (₹/gm) — Auto-Computes All Karats
                        </label>
                        <input
                          type="number"
                          min="1"
                          step="any"
                          value={rateDraft24k}
                          onChange={(e) => handleRate24kChange(e.target.value)}
                          placeholder="e.g. 9850"
                          className="h-10 w-full rounded-lg border border-[#D4AF37] bg-white px-3 font-mono text-base font-extrabold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleRecalcFrom24k}
                        className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center px-3 text-xs font-bold"
                      >
                        Recalculate from 24K
                      </button>
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#6E6354]">
                      Active Markups (editable in Settings): 22K = 91.6%+{settings.markup22kPct ?? 0}% · 18K = 75%+{settings.markup18kPct ?? 2}% · 14K = 58.5%+{settings.markup14kPct ?? 3}% · 9K = 37.5%+{settings.markup9kPct ?? 4}%. You can also manually override any rate below.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#4A433B]">
                        22K Gold (₹/gm)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={rateDraft22k}
                        onChange={(e) => setRateDraft22k(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#4A433B]">
                        18K Gold (₹/gm)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={rateDraft18k}
                        onChange={(e) => setRateDraft18k(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#4A433B]">
                        14K Gold (₹/gm)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={rateDraft14k}
                        onChange={(e) => setRateDraft14k(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#4A433B]">
                        9K Gold (₹/gm)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={rateDraft9k}
                        onChange={(e) => setRateDraft9k(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#4A433B]">
                        Silver Fine (₹/gm)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={rateDraftSilver}
                        onChange={(e) => setRateDraftSilver(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm font-bold text-teal-800 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#4A433B]">
                        Sterling 925 (₹/gm)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={rateDraftSilver925}
                        onChange={(e) => setRateDraftSilver925(e.target.value)}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm font-bold text-slate-700 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {canUseTab('ready-stock') ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRateEditorOpen(false);
                          setActiveTab('rate-history');
                        }}
                        className="text-xs font-bold text-[#B8860B] hover:underline"
                      >
                        View Rate History →
                      </button>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRateEditorOpen(false)}
                        className="inline-flex h-10 items-center rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#4A433B] hover:bg-[#FAF7F2]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingRate}
                        className="btn-gold inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold disabled:opacity-60"
                      >
                        {savingRate ? 'Saving...' : 'Save & Log All Rates'}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            </>
          )}
        </div>

        {/* End of Header */}
      </header>

      {/* Mobile Slide-Out Drawer Menu (< 768px) with 48px Touch-Friendly Targets */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex justify-end md:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-[#0B132B]/70 backdrop-blur-xs"
          />
          <aside
            aria-label="Mobile navigation drawer"
            className="relative z-10 flex h-full w-[320px] max-w-[88vw] flex-col border-l-2 border-[#D4AF37]/60 bg-[#0B132B] text-white shadow-2xl"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-[#D4AF37]/30 px-5 py-4">
              <div className="min-w-0">
                <div
                  className="text-[10px] font-semibold tracking-wider text-[#D4AF37]"
                  style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                >
                  লক্ষ্মী ঝাঁপি | Lokkhi Jhapi
                </div>
                <div className="font-display truncate text-xl font-bold text-[#F5E6C4]">
                  {settings.shopName}
                </div>
                <div className="mt-0.5 text-xs text-slate-300">
                  {currentUser.fullName} ·{' '}
                  <span className="font-semibold text-[#D4AF37]">{currentUser.role}</span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close navigation drawer"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#121D3D] text-[#F5E6C4] hover:bg-[#1A2A56]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Grouped Links (48px min height touch targets) */}
            <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5">
              <button
                type="button"
                onClick={() => navigateAndClose(() => setActiveTab('home'))}
                className={`flex min-h-[48px] w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-bold transition-colors ${
                  activeTab === 'home'
                    ? 'bg-gradient-to-r from-[#B8860B] to-[#D4AF37] text-white shadow-sm'
                    : 'border border-[#D4AF37]/35 bg-[#121D3D] text-[#F5E6C4] hover:bg-[#1A2A56]'
                }`}
              >
                <Home className="h-4 w-4 shrink-0" />
                <span>Counter Home Hub</span>
              </button>

              {navGroups.map((group) => (
                <div key={group.id}>
                  <div className="mb-2 px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[#D4AF37]">
                    {group.label}
                  </div>
                  <div className="space-y-1.5">
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.onSelect}
                        className={`flex min-h-[48px] w-full flex-col justify-center rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                          item.isActive
                            ? 'bg-gradient-to-r from-[#B8860B] to-[#D4AF37] text-white shadow-sm'
                            : 'bg-[#121D3D]/70 text-[#F5E6C4] hover:bg-[#1A2A56]'
                        }`}
                      >
                        <span className="text-sm font-bold leading-snug">{item.label}</span>
                        {item.description && (
                          <span
                            className={`mt-0.5 text-[11px] leading-tight ${
                              item.isActive ? 'text-white/90' : 'text-slate-300/80'
                            }`}
                          >
                            {item.description}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </nav>

            {/* Drawer Footer Quick Actions */}
            <div className="grid grid-cols-2 gap-2.5 border-t border-[#D4AF37]/30 bg-[#080E20] p-4">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleSyncFromSheet();
                }}
                disabled={syncingSheet}
                className="btn-gold inline-flex min-h-[48px] items-center justify-center gap-1.5 text-xs font-bold disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${syncingSheet ? 'animate-spin' : ''}`} />
                Sync Sheet
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-[10px] border border-[#D4AF37]/40 bg-[#121D3D] text-xs font-bold text-[#F5E6C4] hover:bg-[#1A2A56]"
              >
                <LogOut className="h-4 w-4 text-[#D4AF37]" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content (60-30-10 Generous Outer Whitespace + Mobile Sticky Counter Clearance) */}
      <main className="no-print mx-auto max-w-[1440px] px-5 py-6 pb-24 sm:px-8 sm:py-8 md:pb-10">
        {activeTab === 'home' && (
          <HomeHubTab
            settings={settings}
            userName={currentUser.fullName}
            userRole={currentUser.role}
            isAdmin={isAdmin}
            canUseTab={canUseTab}
            bills={bills}
            stockItems={stockItems}
            bondhokiLoans={bondhokiLoans}
            schemes={schemes}
            hasUnsavedDraft={hasUnsavedDraft && editingOriginalInvoiceNo === null}
            draftInvoice={draftInvoice}
            onStartBillMode={handleStartBillModeFromHome}
            onViewOrders={handleOpenViewOrders}
            onResumeDraft={() => setActiveTab('new-bill')}
            onClearDraft={() => {
              handleResetDraft();
              showToast('Unsaved draft cleared.', 'info');
            }}
            onNavigateTab={(tab) => {
              if (tab === 'saved-bills') {
                handleOpenSavedBills();
              } else {
                setActiveTab(tab);
              }
            }}
          />
        )}

        {activeTab === 'new-bill' && canUseTab('new-bill') && (
          <NewBillTab
            draftInvoice={draftInvoice}
            isEditing={editingOriginalInvoiceNo !== null}
            editingOriginalInvoiceNo={editingOriginalInvoiceNo || undefined}
            settings={settings}
            customers={customers}
            stockItems={stockItems}
            saving={savingBill}
            currentUserName={currentUser.fullName}
            canLogCashOutflow={canLogCashOutflow}
            onOpenCashOutflow={() => setCashOutflowModalOpen(true)}
            hasUnsavedDraft={hasUnsavedDraft}
            onChangeDraft={setDraftInvoice}
            onSaveBill={handleSaveBill}
            onResetDraft={handleResetDraft}
            onCancelEdit={handleResetDraft}
            onOpenPrintPreview={(invoice, size) => setPrintPreview({ invoice, size })}
            onOpenPaymentLedger={(invoice) => {
              const isSaved = bills.some((b) => b.invoiceNumber === invoice.invoiceNumber);
              setPaymentLedgerTarget(
                isSaved
                  ? { mode: 'saved', invoiceNumber: invoice.invoiceNumber }
                  : { mode: 'draft' }
              );
            }}
            onNotify={showToast}
          />
        )}

        {activeTab === 'saved-bills' && canUseTab('saved-bills') && (
          <SavedBillsTab
            bills={bills}
            settings={settings}
            isAdmin={isAdmin}
            initialFilter={savedBillsFilter}
            filterTrigger={savedBillsFilterTrigger}
            onEditBill={handleEditBill}
            onConvertOrderToBill={handleConvertOrderToBill}
            onReopenOrder={handleReopenOrder}
            onReprintBill={(invoice, size) => setPrintPreview({ invoice, size })}
            onCancelBill={handleCancelBill}
            onStartBillMode={handleStartBillModeFromHome}
            onOpenPaymentLedger={(invoice) =>
              setPaymentLedgerTarget({ mode: 'saved', invoiceNumber: invoice.invoiceNumber })
            }
          />
        )}

        {activeTab === 'bakir-khata' && canUseTab('bakir-khata') && (
          <BakirKhataTab
            bills={bills}
            customers={customers}
            settings={settings}
            isAdmin={isAdmin}
            onRecordDuePayment={handleRecordDuePayment}
            onSaveOpeningDue={handleSaveOpeningDue}
            onOpenBillPreview={(invoice, size) => setPrintPreview({ invoice, size })}
            onOpenPaymentLedger={(invoice) =>
              setPaymentLedgerTarget({ mode: 'saved', invoiceNumber: invoice.invoiceNumber })
            }
          />
        )}

        {activeTab === 'ready-stock' && canUseTab('ready-stock') && (
          <ReadyStockTab
            stockItems={stockItems}
            settings={settings}
            isAdmin={isAdmin}
            onSaveStockItem={handleSaveStockItem}
            onBulkImportStock={handleBulkImportStock}
            onDeleteStockItem={handleDeleteStockItem}
            onNotify={showToast}
          />
        )}

        {activeTab === 'karigor-ledger' && canUseTab('ready-stock') && (
          <KarigorLedgerTab
            entries={karigorEntries}
            isAdmin={isAdmin}
            onSaveEntry={handleSaveKarigorEntry}
            onDeleteEntry={handleDeleteKarigorEntry}
          />
        )}

        {activeTab === 'rate-history' && canUseTab('ready-stock') && (
          <RateHistoryTab
            rateHistory={rateHistory}
            settings={settings}
            onOpenRateEditor={handleOpenRateEditor}
          />
        )}

        {activeTab === 'bondhoki' && settings.enableBondhoki && canUseTab('bondhoki') && (
          <BondhokiTab
            loans={bondhokiLoans}
            customers={customers}
            settings={settings}
            isAdmin={isAdmin}
            initialStatusFilter={bondhokiStatusFilter}
            openNewTrigger={bondhokiNewTrigger}
            onSaveLoan={handleSaveLoan}
            onNotify={showToast}
          />
        )}

        {activeTab === 'swarna-sanchay' && settings.enableScheme && canUseTab('swarna-sanchay') && (
          <SwarnaSanchayTab
            schemes={schemes}
            customers={customers}
            settings={settings}
            isAdmin={isAdmin}
            initialStatusFilter={schemeStatusFilter}
            openEnrollTrigger={schemeEnrollTrigger}
            onSaveScheme={handleSaveScheme}
            onNotify={showToast}
          />
        )}

        {activeTab === 'customers' && canUseTab('bakir-khata') && (
          <CustomersTab
            customers={customers}
            bills={bills}
            settings={settings}
            isAdmin={isAdmin}
            onBulkImportCustomers={handleBulkImportCustomers}
            onNotify={showToast}
            onOpenCustomerStatement={(customerInvoices) => {
              if (customerInvoices.length > 0) {
                setStatementModalState({
                  invoice: customerInvoices[0],
                  allCustomerInvoices: customerInvoices,
                });
              }
            }}
          />
        )}

        {activeTab === 'whatsapp-marketing' && isAdmin && (
          <WhatsAppMarketingTab customers={customers} settings={settings} />
        )}

        {activeTab === 'dashboard' && canAccessDashboard && (
          <DashboardTab
            bills={bills}
            bondhokiLoans={bondhokiLoans}
            schemes={schemes}
            rateHistory={rateHistory}
            stockItems={stockItems}
            cashOutflows={cashOutflows}
            settings={settings}
            isAdmin={isAdmin}
            canLogCashOutflow={canLogCashOutflow}
            onOpenCashOutflow={() => setCashOutflowModalOpen(true)}
            onDeleteCashOutflow={handleDeleteCashOutflow}
            onOpenSettings={isAdmin ? () => setActiveTab('settings') : undefined}
          />
        )}

        {activeTab === 'settings' && isAdmin && (
          <SettingsTab
            bills={bills}
            customers={customers}
            bondhokiLoans={bondhokiLoans}
            schemes={schemes}
            stockItems={stockItems}
            rateHistory={rateHistory}
            karigorEntries={karigorEntries}
            cashOutflows={cashOutflows}
            users={users}
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onSaveUsers={handleSaveUsers}
            onGasUrlChange={handleGasUrlChange}
            onSyncFromSheet={handleSyncFromSheet}
            onBulkMigrateData={handleBulkMigrateData}
            onClearAllData={handleClearAllData}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Cash Outflow / Shop Expense / Owner Drawing / Order Refund Modal */}
      {canLogCashOutflow && (
        <CashOutflowModal
          open={cashOutflowModalOpen}
          onClose={() => setCashOutflowModalOpen(false)}
          bills={bills}
          cashOutflows={cashOutflows}
          recordedBy={currentUser.fullName}
          isAdmin={isAdmin}
          onSaveOutflow={handleSaveCashOutflow}
          onDeleteOutflow={handleDeleteCashOutflow}
        />
      )}

      {/* Quick Price Estimator Modal */}
      {estimatorOpen && (
        <QuickPriceEstimatorModal
          settings={settings}
          onClose={() => setEstimatorOpen(false)}
          onAddToNewBill={handleAddEstimatedItemToBill}
        />
      )}

      {/* Print / PDF Preview Modal */}
      {printPreview && (
        <PrintPreviewModal
          invoice={printPreview.invoice}
          settings={settings}
          initialSize={printPreview.size}
          onClose={() => setPrintPreview(null)}
          onNotify={showToast}
        />
      )}

      {/* Editable Payment Ledger & History Modal */}
      {activeLedgerInvoice && (
        <PaymentLedgerModal
          invoice={activeLedgerInvoice}
          settings={settings}
          onClose={() => setPaymentLedgerTarget(null)}
          onUpdatePaymentHistory={handleUpdatePaymentHistory}
          onOpenStatement={(inv) => setStatementModalState({ invoice: inv })}
        />
      )}

      {/* Customer Payment History Statement Print / PDF / WhatsApp Modal */}
      {statementModalState && (
        <PaymentStatementModal
          invoice={statementModalState.invoice}
          allCustomerInvoices={statementModalState.allCustomerInvoices}
          settings={settings}
          onClose={() => setStatementModalState(null)}
          onNotify={showToast}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed bottom-20 right-4 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-semibold shadow-lg sm:right-5 md:bottom-5 ${
            toast.tone === 'error'
              ? 'border-red-300 bg-red-50 text-red-900'
              : toast.tone === 'info'
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
