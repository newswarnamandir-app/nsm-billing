import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  Shield,
  Sliders,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AppUser,
  BillMode,
  BondhokiLoan,
  CashOutflowEntry,
  Customer,
  Invoice,
  KarigorEntry,
  PrintSize,
  RateHistoryEntry,
  SessionUser,
  ShopSettings,
  StaffPermissionKey,
  StockItem,
  SwarnaSanchayScheme,
} from '../types';
import {
  ALL_STAFF_PERMISSIONS,
  calculateDerivedGoldRates,
  DEFAULT_STAFF_PERMISSIONS,
  getEffectiveStaffPermissions,
} from '../utils/calculations';
import {
  downloadMasterMigrationExcelTemplate,
  MigrationDatasetType,
  ParsedMigrationResult,
  parseMigrationWorkbookFile,
} from '../utils/excelMigration';
import { GAS_TEMPLATE_CODE, GasTestResult, testGasGetAllData } from '../utils/gasSync';
import { compressImageFileToBase64, estimateBase64Kb } from '../utils/imageCompression';
import { hashPassword, verifyPassword } from '../utils/passwordHash';
import {
  DEFAULT_GAS_WEB_APP_URL,
  downloadFullJsonBackup,
  sanitizeGasUrl,
  setStoredGasUrl,
} from '../utils/storage';

interface SettingsTabProps {
  bills: Invoice[];
  customers: Customer[];
  bondhokiLoans: BondhokiLoan[];
  schemes: SwarnaSanchayScheme[];
  stockItems?: StockItem[];
  rateHistory?: RateHistoryEntry[];
  karigorEntries?: KarigorEntry[];
  cashOutflows?: CashOutflowEntry[];
  users: AppUser[];
  currentUser: SessionUser;
  settings: ShopSettings;
  onSaveSettings: (nextSettings: ShopSettings) => Promise<void>;
  onSaveUsers: (nextUsers: AppUser[]) => Promise<void>;
  onGasUrlChange: (url: string) => void;
  onSyncFromSheet: (urlOverride?: string) => Promise<void>;
  onBulkMigrateData: (payload: {
    stockItems: StockItem[];
    customers: Customer[];
    openingDueBills: Invoice[];
    orderBills: Invoice[];
  }) => Promise<void>;
  onClearAllData: () => Promise<void>;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

type SettingsSection = 'identity' | 'invoice' | 'rates' | 'staff';

const SETTINGS_MENU: {
  id: SettingsSection;
  step: string;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'identity',
    step: '1',
    label: 'Showroom Identity & Logo',
    subtitle: 'English & Bengali name, GSTIN, BIS, logo',
    icon: Building2,
  },
  {
    id: 'invoice',
    step: '2',
    label: 'Invoice, Print & Terms',
    subtitle: 'Paper size, tax mode, custom terms',
    icon: FileText,
  },
  {
    id: 'rates',
    step: '3',
    label: 'Bullion Rates & Modules',
    subtitle: '6 metal rates, interest %, toggles',
    icon: Sliders,
  },
  {
    id: 'staff',
    step: '4',
    label: 'Staff Users & Backup',
    subtitle: 'Google Sheet sync, passwords, backup',
    icon: Users,
  },
];

export const SettingsTab: React.FC<SettingsTabProps> = ({
  bills,
  customers,
  bondhokiLoans,
  schemes,
  stockItems = [],
  rateHistory = [],
  karigorEntries = [],
  cashOutflows = [],
  users,
  currentUser,
  settings,
  onSaveSettings,
  onSaveUsers,
  onGasUrlChange,
  onSyncFromSheet,
  onBulkMigrateData,
  onClearAllData,
  onNotify,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSection>('identity');
  const [formSettings, setFormSettings] = useState<ShopSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<GasTestResult | null>(null);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Admin-Password-Protected Go-Live Sample Data Wipe Modal state
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetAdminPassword, setResetAdminPassword] = useState('');
  const [resetConfirmedCheck, setResetConfirmedCheck] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resettingData, setResettingData] = useState(false);

  // 4-Dataset Excel / CSV Master Migration Importer state
  const [migrationDataset, setMigrationDataset] = useState<MigrationDatasetType>('AUTO');
  const [migrationParsed, setMigrationParsed] = useState<ParsedMigrationResult | null>(null);
  const [migrationFileName, setMigrationFileName] = useState('');
  const [importingMigration, setImportingMigration] = useState(false);

  // Admin Password Change Form
  const [currentAdminPwd, setCurrentAdminPwd] = useState('');
  const [newAdminPwd, setNewAdminPwd] = useState('');
  const [confirmAdminPwd, setConfirmAdminPwd] = useState('');
  const [adminPwdError, setAdminPwdError] = useState<string | null>(null);

  // Add Salesperson Form
  const [salesFullName, setSalesFullName] = useState('');
  const [salesUsername, setSalesUsername] = useState('');
  const [salesPassword, setSalesPassword] = useState('');
  const [salesAllowedTabs, setSalesAllowedTabs] = useState<StaffPermissionKey[]>([
    ...DEFAULT_STAFF_PERMISSIONS,
  ]);
  const [editingPermUserId, setEditingPermUserId] = useState<string | null>(null);
  const [editingPermTabs, setEditingPermTabs] = useState<StaffPermissionKey[]>([]);
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [savingUsers, setSavingUsers] = useState(false);

  const togglePermissionInList = (
    list: StaffPermissionKey[],
    key: StaffPermissionKey
  ): StaffPermissionKey[] =>
    list.includes(key) ? list.filter((k) => k !== key) : [...list, key];

  const handleApply24kFormulaToSettings = () => {
    const rate24k = Math.max(0, Number(formSettings.defaultGold24kRate) || 0);
    if (rate24k <= 0) {
      onNotify?.('Please enter a valid 24K Master Gold Rate first.', 'error');
      return;
    }
    const derived = calculateDerivedGoldRates(rate24k, formSettings);
    setFormSettings((prev) => ({
      ...prev,
      defaultGold22kRate: derived.rate22k,
      defaultGold18kRate: derived.rate18k,
      defaultGold14kRate: derived.rate14k,
      defaultGold9kRate: derived.rate9k,
    }));
    onNotify?.(
      `Computed 22K (₹${derived.rate22k}), 18K (₹${derived.rate18k}), 14K (₹${derived.rate14k}), 9K (₹${derived.rate9k}) from 24K rate.`,
      'info'
    );
  };

  const handleMigrationFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseMigrationWorkbookFile(file, {
        targetDataset: migrationDataset,
        existingBills: bills,
        settings,
      });
      setMigrationParsed(parsed);
      setMigrationFileName(file.name);
      const totalRows =
        parsed.stockItems.length +
        parsed.customers.length +
        parsed.openingDueBills.length +
        parsed.orderBills.length;
      if (totalRows === 0) {
        onNotify?.(
          'No matching rows found. Please check column names or download the Master Excel Template.',
          'error'
        );
      } else {
        onNotify?.(`Parsed ${totalRows} migration records from ${file.name}. Ready to import.`, 'info');
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Failed to parse Excel/CSV file.',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmMigrationImport = async () => {
    if (!migrationParsed) return;
    setImportingMigration(true);
    try {
      await onBulkMigrateData({
        stockItems: migrationParsed.stockItems,
        customers: migrationParsed.customers,
        openingDueBills: migrationParsed.openingDueBills,
        orderBills: migrationParsed.orderBills,
      });
      setMigrationParsed(null);
      setMigrationFileName('');
    } finally {
      setImportingMigration(false);
    }
  };

  React.useEffect(() => {
    setFormSettings(settings);
  }, [settings]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToBase64(file, {
        maxWidth: 400,
        quality: 0.6,
        maxBytes: 24500,
      });
      const updatedSettings: ShopSettings = {
        ...formSettings,
        shopLogoBase64: compressed,
      };
      setFormSettings(updatedSettings);
      const kb = estimateBase64Kb(compressed);
      onNotify?.(`Shop logo optimized (${kb} KB). Syncing to Google Sheet...`, 'info');
      await onSaveSettings(updatedSettings);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Failed to process logo image.',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    const updatedSettings: ShopSettings = { ...formSettings, shopLogoBase64: '' };
    setFormSettings(updatedSettings);
    await onSaveSettings(updatedSettings);
  };

  const handleGasUrlInput = (val: string) => {
    const cleaned = sanitizeGasUrl(val);
    setStoredGasUrl(cleaned);
    setFormSettings((prev) => ({ ...prev, gasWebAppUrl: cleaned }));
    onGasUrlChange(cleaned);
  };

  const handleTestConnection = async () => {
    const cleanUrl = sanitizeGasUrl(formSettings.gasWebAppUrl) || DEFAULT_GAS_WEB_APP_URL;
    if (!cleanUrl) {
      setTestResult({
        ok: false,
        missingUrl: true,
        urlTested: '',
        message: 'Please paste your Google Apps Script /exec URL in Settings first!',
      });
      return;
    }
    setFormSettings((prev) => ({ ...prev, gasWebAppUrl: cleanUrl }));
    setStoredGasUrl(cleanUrl);
    setTestingConn(true);
    setTestResult(null);
    const res = await testGasGetAllData(cleanUrl);
    setTestResult(res);
    if (res.ok) {
      await onSyncFromSheet(cleanUrl);
    }
    setTestingConn(false);
  };

  const handleSaveFormSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSavingSettings(true);
    const cleanUrl = sanitizeGasUrl(formSettings.gasWebAppUrl) || DEFAULT_GAS_WEB_APP_URL;
    const normalizedForm: ShopSettings = { ...formSettings, gasWebAppUrl: cleanUrl };
    setFormSettings(normalizedForm);
    setStoredGasUrl(cleanUrl);
    await onSaveSettings(normalizedForm);
    setSavingSettings(false);
  };

  const openResetModal = () => {
    setResetAdminPassword('');
    setResetConfirmedCheck(false);
    setResetError(null);
    setResetModalOpen(true);
  };

  const handleConfirmGoLiveWipe = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeAdminAccount =
      users.find(
        (u) =>
          u.role === 'ADMIN' &&
          (u.id === currentUser.id ||
            u.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase())
      ) || users.find((u) => u.role === 'ADMIN');

    if (!activeAdminAccount) {
      setResetError('Active Admin account not found. Please re-login as Admin.');
      return;
    }
    if (!resetAdminPassword.trim()) {
      setResetError('Please enter your current active Admin password.');
      return;
    }
    const { valid: adminPasswordValid } = await verifyPassword(
      resetAdminPassword,
      activeAdminAccount.password
    );
    if (!adminPasswordValid) {
      setResetError(
        `Incorrect Admin password for "${activeAdminAccount.username}". Please enter your current active Admin password.`
      );
      return;
    }
    if (!resetConfirmedCheck) {
      setResetError('Please check the confirmation box before wiping test data.');
      return;
    }

    setResetError(null);
    setResettingData(true);
    try {
      await onClearAllData();
      setResetModalOpen(false);
      setResetAdminPassword('');
      setResetConfirmedCheck(false);
    } finally {
      setResettingData(false);
    }
  };

  const handleToggleModule = async (field: 'enableBondhoki' | 'enableScheme') => {
    const updated: ShopSettings = {
      ...formSettings,
      [field]: !formSettings[field],
    };
    setFormSettings(updated);
    await onSaveSettings(updated);
  };

  const handleCopyScript = async () => {
    await navigator.clipboard.writeText(GAS_TEMPLATE_CODE);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2500);
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const adminUser =
      users.find(
        (u) =>
          u.role === 'ADMIN' &&
          (u.id === currentUser.id ||
            u.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase())
      ) || users.find((u) => u.role === 'ADMIN');
    if (!adminUser) return;

    const { valid: currentValid } = await verifyPassword(currentAdminPwd, adminUser.password);
    if (!currentValid) {
      setAdminPwdError('Current Admin password does not match.');
      return;
    }
    if (newAdminPwd.trim().length < 4) {
      setAdminPwdError('New password must be at least 4 characters.');
      return;
    }
    if (newAdminPwd !== confirmAdminPwd) {
      setAdminPwdError('New password and confirmation do not match.');
      return;
    }

    setAdminPwdError(null);
    setSavingUsers(true);
    const hashedNewPwd = await hashPassword(newAdminPwd);
    const nextUsers = users.map((u) =>
      u.id === adminUser.id ? { ...u, password: hashedNewPwd } : u
    );
    await onSaveUsers(nextUsers);
    setCurrentAdminPwd('');
    setNewAdminPwd('');
    setConfirmAdminPwd('');
    setSavingUsers(false);
    onNotify?.('Admin password updated securely!', 'success');
  };

  const handleAddSalesperson = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanFullName = salesFullName.trim();
    const cleanUsername = salesUsername.trim();
    const cleanPassword = salesPassword.trim();

    if (!cleanFullName || !cleanUsername || !cleanPassword) {
      setUserFormError('Full Name, Username, and Password are required.');
      return;
    }
    if (
      users.some((u) => u.username.trim().toLowerCase() === cleanUsername.toLowerCase())
    ) {
      setUserFormError(`Username "${cleanUsername}" already exists.`);
      return;
    }

    setUserFormError(null);
    setSavingUsers(true);
    const hashedPassword = await hashPassword(cleanPassword);
    const tabsToSave = salesAllowedTabs.length > 0 ? [...salesAllowedTabs] : ['new-bill' as StaffPermissionKey];
    const newSalesperson: AppUser = {
      id: `user-${Date.now()}`,
      fullName: cleanFullName,
      username: cleanUsername,
      password: hashedPassword,
      role: 'SALESPERSON',
      allowedTabs: tabsToSave,
      AllowedTabs: tabsToSave,
      createdAt: new Date().toISOString(),
    };
    await onSaveUsers([...users, newSalesperson]);
    setSalesFullName('');
    setSalesUsername('');
    setSalesPassword('');
    setSalesAllowedTabs([...DEFAULT_STAFF_PERMISSIONS]);
    setSavingUsers(false);
    onNotify?.(`Salesperson "${cleanFullName}" created with ${tabsToSave.length} module(s)!`, 'success');
  };

  const handleOpenEditPermissions = (user: AppUser) => {
    const currentSet = getEffectiveStaffPermissions(user);
    setEditingPermUserId(user.id);
    setEditingPermTabs(Array.from(currentSet));
  };

  const handleSaveEditedPermissions = async (userId: string) => {
    const tabsToSave =
      editingPermTabs.length > 0 ? [...editingPermTabs] : (['new-bill'] as StaffPermissionKey[]);
    setSavingUsers(true);
    const nextUsers = users.map((u) =>
      u.id === userId
        ? { ...u, allowedTabs: tabsToSave, AllowedTabs: tabsToSave }
        : u
    );
    await onSaveUsers(nextUsers);
    setEditingPermUserId(null);
    setEditingPermTabs([]);
    setSavingUsers(false);
    onNotify?.('Staff module permissions updated & synced!', 'success');
  };

  const handleDeleteUser = async (userId: string) => {
    const target = users.find((u) => u.id === userId);
    if (!target || target.role === 'ADMIN') return;
    setSavingUsers(true);
    await onSaveUsers(users.filter((u) => u.id !== userId));
    setSavingUsers(false);
    onNotify?.(`Removed user ${target.fullName}.`, 'info');
  };

  return (
    <div className="space-y-5">
      {/* Page Title Bar */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B132B]">Showroom Settings</h1>
          <p className="text-xs text-[#6E6354]">
            Manage showroom identity, Bengali print branding, custom terms, 6-metal bullion defaults, staff access &amp; Google Sheet sync
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleSaveFormSettings()}
          disabled={savingSettings}
          className="btn-gold inline-flex min-h-[42px] items-center gap-2 whitespace-nowrap rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {savingSettings ? 'Saving Settings...' : 'Save All Settings'}
        </button>
      </section>

      {/* Two-Column Organized Settings Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Vertical Sub-Menu */}
        <aside className="lg:col-span-3">
          <nav
            aria-label="Showroom settings sections"
            className="luxury-card sticky top-28 overflow-hidden rounded-2xl p-2"
          >
            <div className="mb-1.5 hidden px-3 pt-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#785106] lg:block">
              Configuration Sections
            </div>
            <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
              {SETTINGS_MENU.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`flex items-start gap-3 rounded-xl px-3 py-3 text-left transition-all ${
                      active
                        ? 'bg-[#0B132B] text-white shadow-sm ring-1 ring-[#D4AF37]/60'
                        : 'text-[#0B132B] hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                        active
                          ? 'bg-[#D4AF37] text-[#0B132B]'
                          : 'border border-[#E8DFD1] bg-[#FAF7F2] text-[#785106]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div
                        className={`text-xs font-bold leading-snug ${
                          active ? 'text-[#F5E6C4]' : 'text-[#0B132B]'
                        }`}
                      >
                        {item.step}. {item.label}
                      </div>
                      <div
                        className={`mt-0.5 hidden text-[11px] leading-tight sm:block ${
                          active ? 'text-slate-300' : 'text-[#6E6354]'
                        }`}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </nav>
        </aside>

        {/* Right Content Area */}
        <div className="lg:col-span-9">
          {/* SECTION 1: SHOWROOM IDENTITY & LOGO */}
          {activeSection === 'identity' && (
            <form
              onSubmit={handleSaveFormSettings}
              className="luxury-card space-y-6 rounded-2xl p-5 sm:p-6"
            >
              <div className="border-b border-[#E8DFD1] pb-4">
                <h2 className="font-display text-xl font-bold text-[#0B132B]">
                  1. Showroom Identity &amp; Logo
                </h2>
                <p className="text-xs text-[#6E6354]">
                  Appears on all A5/A4 Tax Invoices, Cash Memos, Bondhoki Parchi, and Swarna Sanchay Passbook Cards
                </p>
              </div>

              {/* Logo Upload Row */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
                {formSettings.shopLogoBase64 ? (
                  <img
                    src={formSettings.shopLogoBase64}
                    alt="Shop Logo Preview"
                    referrerPolicy="no-referrer"
                    className="h-20 w-20 rounded-xl border border-[#E8DFD1] bg-white object-contain p-1.5"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-dashed border-[#D4AF37] bg-[#FEF9EC] font-display text-2xl font-bold text-[#B8860B]">
                    {(formSettings.shopName || 'S').charAt(0).toUpperCase()}
                  </div>
                )}

                <div className="flex-1 min-w-[200px]">
                  <div className="text-sm font-bold text-[#0B132B]">Showroom Emblem / Logo</div>
                  <p className="mt-0.5 text-xs text-[#6E6354]">
                    Automatically compressed for instant A5/A4 PDF export and Google Sheet sync
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2 text-xs font-bold text-[#0B132B] hover:bg-[#FEF9EC]">
                      <Upload className="h-3.5 w-3.5 text-[#B8860B]" />
                      Upload Logo
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                    </label>
                    {formSettings.shopLogoBase64 && (
                      <button
                        type="button"
                        onClick={handleRemoveLogo}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        Remove logo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Shop Names (English & Bengali) + Prefix */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Shop Name (English)
                  </label>
                  <input
                    type="text"
                    required
                    value={formSettings.shopName}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, shopName: e.target.value })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-5">
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Shop Name (Bengali / বাংলা)
                  </label>
                  <input
                    type="text"
                    placeholder="নিউ স্বর্ণ মন্দির"
                    value={formSettings.shopNameBn || ''}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, shopNameBn: e.target.value })
                    }
                    style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Shop Prefix
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="NSM"
                    value={formSettings.shopPrefix}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        shopPrefix: e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
                      })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold uppercase text-[#B8860B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-12">
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Showroom Tagline
                  </label>
                  <input
                    type="text"
                    value={formSettings.tagline}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, tagline: e.target.value })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-12">
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Full Showroom Address
                  </label>
                  <input
                    type="text"
                    value={formSettings.address}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, address: e.target.value })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              {/* Phone, GSTIN, BIS HUID */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Phone / WhatsApp Number
                  </label>
                  <input
                    type="text"
                    value={formSettings.phone}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, phone: e.target.value })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    GSTIN
                  </label>
                  <input
                    type="text"
                    value={formSettings.gstin}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, gstin: e.target.value.toUpperCase() })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm uppercase text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    BIS HUID Reg No.
                  </label>
                  <input
                    type="text"
                    value={formSettings.bisHuidRegNo}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, bisHuidRegNo: e.target.value })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-[#E8DFD1] pt-4">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="btn-gold inline-flex min-h-[42px] items-center gap-2 rounded-lg px-6 text-xs font-bold disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {savingSettings ? 'Saving...' : 'Save Showroom Identity'}
                </button>
              </div>
            </form>
          )}

          {/* SECTION 2: INVOICE, PRINT & TERMS */}
          {activeSection === 'invoice' && (
            <form
              onSubmit={handleSaveFormSettings}
              className="luxury-card space-y-6 rounded-2xl p-5 sm:p-6"
            >
              <div className="border-b border-[#E8DFD1] pb-4">
                <h2 className="font-display text-xl font-bold text-[#0B132B]">
                  2. Invoice, Print &amp; Terms
                </h2>
                <p className="text-xs text-[#6E6354]">
                  Set default paper size, tax billing mode, WhatsApp reminder language, and custom printed terms &amp; conditions
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Default Paper Size
                  </label>
                  <select
                    value={formSettings.defaultPrintSize}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        defaultPrintSize: e.target.value as PrintSize,
                      })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  >
                    <option value="A5">A4 Half Page (Top Half of A4)</option>
                    <option value="A4">A4 Full Page</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Default Tax / Bill Mode
                  </label>
                  <select
                    value={formSettings.defaultBillMode}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        defaultBillMode: e.target.value as BillMode,
                      })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  >
                    <option value="TAX_INVOICE">Tax Invoice (GST 3%)</option>
                    <option value="CASH_MEMO">Cash Memo (Non-GST)</option>
                    <option value="ESTIMATE">Estimate / Advance Order</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    WhatsApp Due Reminder Language
                  </label>
                  <select
                    value={formSettings.reminderLanguage || 'en'}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        reminderLanguage: e.target.value as 'en' | 'bn',
                      })
                    }
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  >
                    <option value="en">English (Formal Reminder)</option>
                    <option value="bn">Bengali / Banglish</option>
                  </select>
                </div>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-[#0B132B]">
                      Invoice Terms &amp; Conditions — English (Printed in Footer)
                    </label>
                    <textarea
                      rows={4}
                      placeholder="1. Purity & weight verified at counter at the time of delivery.&#10;2. Goods once sold can be exchanged as per showroom buyback policy."
                      value={formSettings.invoiceTerms || ''}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, invoiceTerms: e.target.value })
                      }
                      className="w-full rounded-xl border border-[#E8DFD1] bg-[#FAF7F2]/60 p-3 text-xs leading-relaxed text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#6E6354]">
                      Printed automatically when English preview/print is selected.
                    </p>
                  </div>

                  <div>
                    <label
                      className="mb-1.5 block text-xs font-bold text-[#0B132B]"
                      style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                    >
                      ইনভয়েস শর্তাবলী — বাংলা (Bengali Invoice Terms on Print)
                    </label>
                    <textarea
                      rows={4}
                      placeholder="ডেলিভারির সময় কাউন্টারে গহনার বিশুদ্ধতা ও ওজন যাচাই করে নেবেন।&#10;বিক্রিত গহনা শোরুমের বিনিময় নীতিমালা অনুযায়ী পরিবর্তনযোগ্য।"
                      value={formSettings.invoiceTermsBn || ''}
                      onChange={(e) =>
                        setFormSettings({ ...formSettings, invoiceTermsBn: e.target.value })
                      }
                      style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                      className="w-full rounded-xl border border-[#E8DFD1] bg-[#FAF7F2]/60 p-3 text-xs leading-relaxed text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#6E6354]">
                      Printed automatically when বাংলা (Bengali) language is selected in Invoice Print Preview.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold text-[#0B132B]">
                    Custom Swarna Sanchay Scheme Terms &amp; Conditions (Printed on A5 Scheme Card)
                  </label>
                  <textarea
                    rows={4}
                    placeholder="1. Monthly installments must be paid regularly before the due date.&#10;2. Premature closure before 6 months carries Rs. 0 bonus; customer may redeem jewellery equal to total principal paid."
                    value={formSettings.schemeTerms || ''}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, schemeTerms: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#E8DFD1] bg-[#FAF7F2]/60 p-3 text-xs leading-relaxed text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#6E6354]">
                    Displayed on every printed A5 Swarna Sanchay Passbook Card and Scheme Settlement Voucher.
                  </p>
                </div>
              </div>

              <div className="flex justify-end border-t border-[#E8DFD1] pt-4">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="btn-gold inline-flex min-h-[42px] items-center gap-2 rounded-lg px-6 text-xs font-bold disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {savingSettings ? 'Saving...' : 'Save Print & Terms Settings'}
                </button>
              </div>
            </form>
          )}

          {/* SECTION 3: BULLION RATES & MODULE TOGGLES */}
          {activeSection === 'rates' && (
            <form
              onSubmit={handleSaveFormSettings}
              className="luxury-card space-y-6 rounded-2xl p-5 sm:p-6"
            >
              <div className="border-b border-[#E8DFD1] pb-4">
                <h2 className="font-display text-xl font-bold text-[#0B132B]">
                  3. Bullion Rates &amp; Module Toggles
                </h2>
                <p className="text-xs text-[#6E6354]">
                  Configure default showroom rates across all 6 purities, default Bondhoki monthly interest %, and optional showroom modules
                </p>
              </div>

              {/* 24K Master Gold Rate Auto-Calculator & Custom Alloy/Loss Markup % */}
              <div className="rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#785106]">
                      <Calculator className="h-4 w-4 text-[#B8860B]" />
                      24K Master Gold Rate &amp; Extra Purity / Loss Markup %
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#6E6354]">
                      Set custom alloy/melting loss markup % per karat (editable down to 0%). Frontpage rate updates will auto-calculate all gold purities from 24K.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleApply24kFormulaToSettings}
                    className="btn-navy inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold"
                  >
                    <Calculator className="h-3.5 w-3.5 text-[#D4AF37]" />
                    Auto-Fill 22K / 18K / 14K / 9K from 24K
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#0B132B]">
                      24K Master Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultGold24kRate ?? 7915}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        const derived = calculateDerivedGoldRates(val, formSettings);
                        setFormSettings({
                          ...formSettings,
                          defaultGold24kRate: val,
                          defaultGold22kRate: derived.rate22k,
                          defaultGold18kRate: derived.rate18k,
                          defaultGold14kRate: derived.rate14k,
                          defaultGold9kRate: derived.rate9k,
                        });
                      }}
                      className="h-10 w-full rounded-lg border border-[#D4AF37] bg-white px-3 font-mono text-sm font-extrabold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      22K Markup % (91.6% +)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="15"
                      step="0.1"
                      value={formSettings.markup22kPct ?? 0}
                      onChange={(e) => {
                        const nextPct = Math.min(15, Math.max(0, parseFloat(e.target.value) || 0));
                        const nextSettings = { ...formSettings, markup22kPct: nextPct };
                        const derived = calculateDerivedGoldRates(
                          nextSettings.defaultGold24kRate ?? 0,
                          nextSettings
                        );
                        setFormSettings({
                          ...nextSettings,
                          defaultGold22kRate: derived.rate22k,
                        });
                      }}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                    <div className="mt-1 text-[10px] font-mono text-[#6E6354] tabular-nums">
                      Factor: {(91.6 + (formSettings.markup22kPct ?? 0)).toFixed(1)}%
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      18K Markup % (75.0% +)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="15"
                      step="0.1"
                      value={formSettings.markup18kPct ?? 2}
                      onChange={(e) => {
                        const nextPct = Math.min(15, Math.max(0, parseFloat(e.target.value) || 0));
                        const nextSettings = { ...formSettings, markup18kPct: nextPct };
                        const derived = calculateDerivedGoldRates(
                          nextSettings.defaultGold24kRate ?? 0,
                          nextSettings
                        );
                        setFormSettings({
                          ...nextSettings,
                          defaultGold18kRate: derived.rate18k,
                        });
                      }}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                    <div className="mt-1 text-[10px] font-mono text-[#6E6354] tabular-nums">
                      Factor: {(75.0 + (formSettings.markup18kPct ?? 2)).toFixed(1)}%
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      14K Markup % (58.5% +)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="15"
                      step="0.1"
                      value={formSettings.markup14kPct ?? 3}
                      onChange={(e) => {
                        const nextPct = Math.min(15, Math.max(0, parseFloat(e.target.value) || 0));
                        const nextSettings = { ...formSettings, markup14kPct: nextPct };
                        const derived = calculateDerivedGoldRates(
                          nextSettings.defaultGold24kRate ?? 0,
                          nextSettings
                        );
                        setFormSettings({
                          ...nextSettings,
                          defaultGold14kRate: derived.rate14k,
                        });
                      }}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                    <div className="mt-1 text-[10px] font-mono text-[#6E6354] tabular-nums">
                      Factor: {(58.5 + (formSettings.markup14kPct ?? 3)).toFixed(1)}%
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      9K Markup % (37.5% +)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="15"
                      step="0.1"
                      value={formSettings.markup9kPct ?? 4}
                      onChange={(e) => {
                        const nextPct = Math.min(15, Math.max(0, parseFloat(e.target.value) || 0));
                        const nextSettings = { ...formSettings, markup9kPct: nextPct };
                        const derived = calculateDerivedGoldRates(
                          nextSettings.defaultGold24kRate ?? 0,
                          nextSettings
                        );
                        setFormSettings({
                          ...nextSettings,
                          defaultGold9kRate: derived.rate9k,
                        });
                      }}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                    <div className="mt-1 text-[10px] font-mono text-[#6E6354] tabular-nums">
                      Factor: {(37.5 + (formSettings.markup9kPct ?? 4)).toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>

              {/* 6 Metal Rates Grid */}
              <div>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#785106]">
                  Default Daily Bullion Rates (₹ / gram — Manual Override Allowed)
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      22K Gold (916) Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultGold22kRate}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultGold22kRate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      18K Gold (750) Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultGold18kRate}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultGold18kRate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      14K Gold (585) Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultGold14kRate}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultGold14kRate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      9K Gold (375) Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultGold9kRate}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultGold9kRate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Silver (Fine) Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultSilverRate}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultSilverRate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-teal-800 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Sterling Silver (925) Rate (₹/gm)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.defaultSilver925Rate}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultSilver925Rate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-slate-700 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Showroom Policy & Cash Galla Defaults */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-[#0B132B]">
                    Min Advance % for Rate Lock
                  </label>
                  <div className="flex items-center">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={formSettings.minAdvanceLockPct ?? 60}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          minAdvanceLockPct: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                        })
                      }
                      className="h-10 w-full rounded-l-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                    <span className="inline-flex h-10 items-center rounded-r-lg border border-l-0 border-[#E8DFD1] bg-[#FEF9EC] px-3 text-xs font-bold text-[#785106] whitespace-nowrap">
                      % min
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#6E6354]">
                    Orders auto-lock gold rate once advance reaches this % (default 60%; checkbox can be ticked/unticked anytime).
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-[#0B132B]">
                    Opening Cash Balance (Galla ₹)
                  </label>
                  <div className="flex items-center">
                    <span className="inline-flex h-10 items-center rounded-l-lg border border-r-0 border-[#E8DFD1] bg-[#FEF9EC] px-3 text-xs font-bold text-[#785106]">
                      ₹
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formSettings.openingCashBalance ?? 0}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          openingCashBalance: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="h-10 w-full rounded-r-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-emerald-800 tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[#6E6354]">
                    Morning counter cash float used in Dashboard Daily Galla reconciliation.
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-[#0B132B]">
                    Default Bondhoki Interest (%)
                  </label>
                  <div className="flex items-center">
                    <input
                      type="number"
                      min="0"
                      max="20"
                      step="0.1"
                      value={formSettings.defaultBondhokiInterestRate ?? 2}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          defaultBondhokiInterestRate: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="h-10 w-full rounded-l-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                    <span className="inline-flex h-10 items-center rounded-r-lg border border-l-0 border-[#E8DFD1] bg-[#FEF9EC] px-3 text-xs font-bold text-[#785106] whitespace-nowrap">
                      % / mo
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#6E6354]">
                    Pre-filled on new Gold Loan / Bondhoki tickets (editable per ticket).
                  </p>
                </div>
              </div>

              {/* Optional Module Toggles */}
              <div>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#785106]">
                  Optional Showroom Modules
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
                    <div>
                      <div className="font-display text-base font-bold text-[#0B132B]">
                        Bondhoki (Girvi / Gold Loan)
                      </div>
                      <p className="mt-0.5 text-xs text-[#6E6354]">
                        Pledge tracking, live interest calculator &amp; Girvi Parchi printing
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={formSettings.enableBondhoki}
                      onClick={() => handleToggleModule('enableBondhoki')}
                      className={`inline-flex h-9 min-w-[92px] items-center justify-center rounded-lg px-3 text-xs font-bold transition-colors ${
                        formSettings.enableBondhoki
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                          : 'border border-[#E8DFD1] bg-white text-[#5C5346] hover:bg-[#FAF7F2]'
                      }`}
                    >
                      {formSettings.enableBondhoki ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
                    <div>
                      <div className="font-display text-base font-bold text-[#0B132B]">
                        Swarna Sanchay Scheme
                      </div>
                      <p className="mt-0.5 text-xs text-[#6E6354]">
                        12/18/24 month gold scheme tracker, early closure &amp; A5 passbooks
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={formSettings.enableScheme}
                      onClick={() => handleToggleModule('enableScheme')}
                      className={`inline-flex h-9 min-w-[92px] items-center justify-center rounded-lg px-3 text-xs font-bold transition-colors ${
                        formSettings.enableScheme
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                          : 'border border-[#E8DFD1] bg-white text-[#5C5346] hover:bg-[#FAF7F2]'
                      }`}
                    >
                      {formSettings.enableScheme ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end border-t border-[#E8DFD1] pt-4">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="btn-gold inline-flex min-h-[42px] items-center gap-2 rounded-lg px-6 text-xs font-bold disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {savingSettings ? 'Saving...' : 'Save Rates & Module Settings'}
                </button>
              </div>
            </form>
          )}

          {/* SECTION 4: STAFF USERS & BACKUP */}
          {activeSection === 'staff' && (
            <div className="space-y-6">
              {/* Google Apps Script Sync Card */}
              <section className="luxury-card rounded-2xl p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] pb-4">
                  <div>
                    <h2 className="font-display flex items-center gap-2 text-xl font-bold text-[#0B132B]">
                      <Database className="h-5 w-5 text-[#B8860B]" />
                      4. Google Sheet Sync &amp; Data Backup
                    </h2>
                    <p className="text-xs text-[#6E6354]">
                      Connect your Google Apps Script Web App URL to automatically sync bills, stock, rates, loans &amp; staff accounts
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFullJsonBackup(
                        bills,
                        customers,
                        formSettings,
                        bondhokiLoans,
                        schemes,
                        stockItems,
                        rateHistory,
                        karigorEntries,
                        cashOutflows
                      )
                    }
                    className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-4 py-2 text-xs font-bold text-[#0B132B] transition-colors hover:bg-[#FAF7F2]"
                  >
                    <Download className="h-4 w-4 text-[#B8860B]" />
                    Download JSON Backup
                  </button>
                </div>

                <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="text-sm font-bold text-[#0B132B]">
                        Google Apps Script Web App URL
                      </label>
                      {formSettings.gasWebAppUrl.trim() ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Connected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2 py-0.5 text-xs font-bold text-[#785106]">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Not Configured
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowScriptCode((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B8860B] hover:text-[#785106]"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      {showScriptCode ? 'Hide Apps Script Code' : 'View Apps Script Code'}
                    </button>
                  </div>

                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="url"
                      placeholder="https://script.google.com/macros/s/.../exec"
                      value={formSettings.gasWebAppUrl}
                      onChange={(e) => handleGasUrlInput(e.target.value)}
                      className="h-11 flex-1 rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={testingConn}
                      className="btn-navy inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-xs font-bold disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-4 w-4 text-[#D4AF37] ${testingConn ? 'animate-spin' : ''}`}
                      />
                      {testingConn ? 'Testing...' : 'Test Connection'}
                    </button>
                  </div>

                  {!formSettings.gasWebAppUrl.trim() && (
                    <p className="mt-2 text-xs font-medium text-[#6E6354]">
                      Paste your deployed Apps Script{' '}
                      <code className="font-mono text-[#0B132B]">/exec</code> URL above (saved automatically).
                    </p>
                  )}

                  {testResult && (
                    <div
                      className={`mt-3 rounded-lg border p-3 text-xs ${
                        testResult.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                          : 'border-red-200 bg-red-50 text-red-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                        <span>{testResult.message}</span>
                        {testResult.urlTested && (
                          <a
                            href={testResult.urlTested}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline hover:opacity-80"
                          >
                            Open ?action=getAllData
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      {testResult.rawText && (
                        <pre className="mt-2 max-h-40 overflow-auto rounded border border-[#E8DFD1] bg-white p-2 font-mono text-[11px] text-[#0B132B]">
                          {testResult.rawText}
                        </pre>
                      )}
                    </div>
                  )}

                  {showScriptCode && (
                    <div className="mt-3 rounded-lg border border-[#D4AF37]/40 bg-[#0B132B] p-3 text-[#F5E6C4]">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#C7CDD8]">
                          Paste into Google Sheet → Extensions → Apps Script → Deploy as Web App
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyScript}
                          className="inline-flex items-center gap-1 rounded bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
                        >
                          {copiedScript ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedScript ? 'Copied' : 'Copy Code'}
                        </button>
                      </div>
                      <pre className="max-h-56 overflow-auto font-mono text-[11px] leading-relaxed text-[#E5E9F0]">
                        {GAS_TEMPLATE_CODE}
                      </pre>
                    </div>
                  )}
                </div>

                {/* Save Sync URL + Danger Zone Go-Live Wipe */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8DFD1] pt-4">
                  <button
                    type="button"
                    onClick={() => handleSaveFormSettings()}
                    disabled={savingSettings}
                    className="btn-gold inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Sync URL
                  </button>

                  <span className="text-[11px] font-medium text-[#6E6354]">
                    Multi-account paths like <code className="rounded bg-[#FAF7F2] px-1">/u/0/</code> are stripped automatically.
                  </span>
                </div>

                {/* Danger Zone: Admin-Password-Protected Go-Live Sample Data Reset */}
                <div className="mt-5 rounded-xl border border-red-200 bg-red-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-red-900">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                        Danger Zone · Go-Live Clean Wipe
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-red-800/90">
                        Ready to start live counter billing? Permanently clear all sample &amp; test Bills, Orders, Customers, Stock, Bondhoki, Schemes, and Cash Outflows across this device and Google Sheets. Your Showroom Settings, Shop Logo, Google Sheet URL, and Admin/Staff accounts remain completely untouched.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openResetModal}
                      className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-lg border border-red-300 bg-red-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Reset All Sample / Test Data (Go-Live Wipe)
                    </button>
                  </div>
                </div>
              </section>

              {/* Master Excel / CSV Migration Importer (4 Datasets) */}
              <section className="luxury-card rounded-2xl p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] pb-4">
                  <div>
                    <h2 className="font-display flex items-center gap-2 text-xl font-bold text-[#0B132B]">
                      <FileSpreadsheet className="h-5 w-5 text-[#B8860B]" />
                      Migrate Purono Khata / Excel Data (.xlsx &amp; .csv)
                    </h2>
                    <p className="text-xs text-[#6E6354]">
                      Upload your multi-tab Master Excel workbook or individual CSV files for Ready Stock, Customers, Purono Bakir Khata &amp; Purono Advance Orders
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={downloadMasterMigrationExcelTemplate}
                    className="btn-secondary inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold"
                  >
                    <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                    Download Master Excel Template (.xlsx)
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                        Dataset / Sheet Mode
                      </label>
                      <select
                        value={migrationDataset}
                        onChange={(e) => {
                          setMigrationDataset(e.target.value as MigrationDatasetType);
                          setMigrationParsed(null);
                        }}
                        className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                      >
                        <option value="AUTO">Auto-Detect Multi-Tab Excel / CSV (Recommended)</option>
                        <option value="STOCK">Ready Stock Only</option>
                        <option value="CUSTOMERS">Customers Directory Only</option>
                        <option value="OPENING_DUE">Purono Bakir Khata Only (OPENING_DUE)</option>
                        <option value="ORDERS">Purono Advance Orders Only (ORDER)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-7 flex items-end">
                      <label className="btn-navy inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-bold">
                        <Upload className="h-4 w-4 text-[#D4AF37]" />
                        {migrationFileName
                          ? `Selected: ${migrationFileName} (Choose Another File)`
                          : 'Upload .xlsx / .xls / .csv File to Preview'}
                        <input
                          type="file"
                          accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          onChange={handleMigrationFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Expected Columns Cheat Sheet */}
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3.5 text-[11px] text-[#5C5346] md:grid-cols-2">
                    <div>
                      <strong className="text-[#0B132B]">Ready Stock:</strong> StockID, StockType,
                      ItemName, Metal, HUID, Qty, GrossWeight_gm, StoneWeight, StoneUnit,
                      NetWeight_gm, MakingCharge, MakingType, DesignNote
                    </div>
                    <div>
                      <strong className="text-[#0B132B]">Customers:</strong> CustomerName, Mobile,
                      Address, PAN, Aadhaar, DOB, Anniversary
                    </div>
                    <div>
                      <strong className="text-[#0B132B]">Purono Bakir Khata:</strong>{' '}
                      PuronoKhataDate, CustomerName, Mobile, Address, Item_And_Khata_Description,
                      TotalItemValue_Rs, AlreadyPaid_Rs
                    </div>
                    <div>
                      <strong className="text-[#0B132B]">Purono Advance Orders:</strong> OrderNo,
                      OrderDate, DeliveryDate, CustomerName, Mobile, OrderedItemDescription, Metal,
                      EstWeight_gm, LockedRate_Per_Gm, MakingPct, AdvancePaid_Rs
                    </div>
                  </div>

                  {/* Parsed Migration Summary & Confirm Import */}
                  {migrationParsed && (
                    <div className="space-y-3 rounded-xl border-2 border-[#D4AF37]/70 bg-[#FEF9EC] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-[#0B132B]">
                          Preview Ready from <span className="font-mono text-[#B8860B]">{migrationFileName}</span>
                        </div>
                        <div className="text-[11px] text-[#6E6354]">
                          Sheets matched: {migrationParsed.sheetsDetected.join(' · ') || 'None'}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded-lg border border-[#E5D3B3] bg-white p-3">
                          <div className="text-[11px] font-semibold text-[#6E6354]">Ready Stock</div>
                          <div className="mt-0.5 font-mono text-lg font-extrabold text-[#0B132B] tabular-nums">
                            {migrationParsed.stockItems.length}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#E5D3B3] bg-white p-3">
                          <div className="text-[11px] font-semibold text-[#6E6354]">Customers</div>
                          <div className="mt-0.5 font-mono text-lg font-extrabold text-[#0B132B] tabular-nums">
                            {migrationParsed.customers.length}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#E5D3B3] bg-white p-3">
                          <div className="text-[11px] font-semibold text-[#6E6354]">Purono Khata</div>
                          <div className="mt-0.5 font-mono text-lg font-extrabold text-amber-800 tabular-nums">
                            {migrationParsed.openingDueBills.length}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#E5D3B3] bg-white p-3">
                          <div className="text-[11px] font-semibold text-[#6E6354]">Advance Orders</div>
                          <div className="mt-0.5 font-mono text-lg font-extrabold text-emerald-800 tabular-nums">
                            {migrationParsed.orderBills.length}
                          </div>
                        </div>
                      </div>

                      {migrationParsed.warnings.length > 0 && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                          <strong>Warnings ({migrationParsed.warnings.length}):</strong>{' '}
                          {migrationParsed.warnings.slice(0, 3).join(' | ')}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setMigrationParsed(null);
                            setMigrationFileName('');
                          }}
                          className="btn-secondary h-9 px-3.5 text-xs font-bold"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmMigrationImport}
                          disabled={
                            importingMigration ||
                            migrationParsed.stockItems.length +
                              migrationParsed.customers.length +
                              migrationParsed.openingDueBills.length +
                              migrationParsed.orderBills.length ===
                              0
                          }
                          className="btn-gold inline-flex h-9 items-center gap-1.5 px-4 text-xs font-bold disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {importingMigration
                            ? 'Importing & Syncing...'
                            : 'Import & Sync All Parsed Records'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Staff User Management */}
              <section className="luxury-card rounded-2xl p-5 sm:p-6">
                <div className="mb-5 border-b border-[#E8DFD1] pb-4">
                  <h2 className="font-display flex items-center gap-2 text-xl font-bold text-[#0B132B]">
                    <Users className="h-5 w-5 text-[#B8860B]" />
                    Staff Users &amp; Admin Password
                  </h2>
                  <p className="text-xs text-[#6E6354]">
                    Update Admin password and create or remove counter salesperson logins
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="space-y-5 lg:col-span-5">
                    <form
                      onSubmit={handleChangeAdminPassword}
                      className="space-y-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4"
                    >
                      <div className="flex items-center gap-2 text-sm font-bold text-[#0B132B]">
                        <KeyRound className="h-4 w-4 text-[#B8860B]" />
                        Change Admin Password
                      </div>
                      <div className="grid grid-cols-1 gap-2.5">
                        <input
                          type="password"
                          required
                          placeholder="Current Admin Password"
                          value={currentAdminPwd}
                          onChange={(e) => setCurrentAdminPwd(e.target.value)}
                          className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                        />
                        <input
                          type="password"
                          required
                          placeholder="New Admin Password (min 4 chars)"
                          value={newAdminPwd}
                          onChange={(e) => setNewAdminPwd(e.target.value)}
                          className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                        />
                        <input
                          type="password"
                          required
                          placeholder="Confirm New Admin Password"
                          value={confirmAdminPwd}
                          onChange={(e) => setConfirmAdminPwd(e.target.value)}
                          className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                        />
                      </div>
                      {adminPwdError && (
                        <div className="text-xs font-semibold text-red-700">{adminPwdError}</div>
                      )}
                      <button
                        type="submit"
                        disabled={savingUsers}
                        className="btn-navy inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold"
                      >
                        <Shield className="h-3.5 w-3.5 text-[#D4AF37]" />
                        Update Admin Password
                      </button>
                    </form>

                    <form
                      onSubmit={handleAddSalesperson}
                      className="space-y-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4"
                    >
                      <div className="flex items-center gap-2 text-sm font-bold text-[#0B132B]">
                        <UserPlus className="h-4 w-4 text-[#B8860B]" />
                        Create Salesperson Account
                      </div>
                      <div className="grid grid-cols-1 gap-2.5">
                        <input
                          type="text"
                          required
                          placeholder="Staff Full Name (e.g. Subham Das)"
                          value={salesFullName}
                          onChange={(e) => setSalesFullName(e.target.value)}
                          className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                        />
                        <div className="grid grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            required
                            placeholder="Username (e.g. subham)"
                            value={salesUsername}
                            onChange={(e) => setSalesUsername(e.target.value)}
                            className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                          />
                          <input
                            type="text"
                            required
                            placeholder="Password"
                            value={salesPassword}
                            onChange={(e) => setSalesPassword(e.target.value)}
                            className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                          />
                        </div>

                        {/* Granular Tab-Level Staff Permissions */}
                        <div className="rounded-lg border border-[#E8DFD1] bg-white p-3">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[#785106]">
                              Allowed Modules ({salesAllowedTabs.length}/{ALL_STAFF_PERMISSIONS.length})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSalesAllowedTabs(
                                  salesAllowedTabs.length === ALL_STAFF_PERMISSIONS.length
                                    ? ['new-bill']
                                    : ALL_STAFF_PERMISSIONS.map((p) => p.key)
                                )
                              }
                              className="text-[11px] font-bold text-[#B8860B] hover:underline"
                            >
                              {salesAllowedTabs.length === ALL_STAFF_PERMISSIONS.length
                                ? 'Reset Minimal'
                                : 'Select All'}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {ALL_STAFF_PERMISSIONS.map((perm) => {
                              const checked = salesAllowedTabs.includes(perm.key);
                              return (
                                <label
                                  key={perm.key}
                                  className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                                    checked
                                      ? 'border-[#D4AF37]/70 bg-[#FEF9EC] font-semibold text-[#0B132B]'
                                      : 'border-[#E8DFD1] bg-white text-[#6E6354] hover:bg-[#FAF7F2]'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setSalesAllowedTabs((prev) =>
                                        togglePermissionInList(prev, perm.key)
                                      )
                                    }
                                    className="h-3.5 w-3.5 accent-[#B8860B]"
                                  />
                                  <span className="truncate">{perm.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      {userFormError && (
                        <div className="text-xs font-semibold text-red-700">{userFormError}</div>
                      )}
                      <button
                        type="submit"
                        disabled={savingUsers}
                        className="btn-gold inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Add Salesperson
                      </button>
                    </form>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-[#E8DFD1] lg:col-span-7">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                          <th className="py-3 pl-4 pr-2">Staff &amp; Allowed Modules</th>
                          <th className="px-2 py-3">Username</th>
                          <th className="px-2 py-3">Role</th>
                          <th className="py-3 pl-2 pr-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8DFD1]">
                        {users.map((u) => {
                          const effectiveSet = getEffectiveStaffPermissions(u);
                          const isEditingThis = editingPermUserId === u.id;
                          return (
                            <React.Fragment key={u.id}>
                              <tr className="hover:bg-[#FEF9EC]/60">
                                <td className="py-3 pl-4 pr-2">
                                  <div className="font-semibold text-[#0B132B]">{u.fullName}</div>
                                  <div className="mt-0.5 text-[11px] text-[#6E6354]">
                                    {u.role === 'ADMIN'
                                      ? 'Full Showroom & Admin Access'
                                      : `${effectiveSet.size} modules: ${ALL_STAFF_PERMISSIONS.filter((p) =>
                                          effectiveSet.has(p.key)
                                        )
                                          .map((p) => p.label.split(' ')[0])
                                          .join(', ')}`}
                                  </div>
                                </td>
                                <td className="px-2 py-3 font-mono text-xs text-[#4A433B]">
                                  {u.username}
                                </td>
                                <td className="px-2 py-3">
                                  <span
                                    className={`text-xs font-bold ${
                                      u.role === 'ADMIN' ? 'text-[#B8860B]' : 'text-[#5C5346]'
                                    }`}
                                  >
                                    {u.role}
                                  </span>
                                </td>
                                <td className="py-3 pl-2 pr-4 text-right">
                                  {u.role === 'ADMIN' ? (
                                    <span className="text-xs text-[#8A7E6E]">Primary Admin</span>
                                  ) : (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          isEditingThis
                                            ? setEditingPermUserId(null)
                                            : handleOpenEditPermissions(u)
                                        }
                                        disabled={savingUsers}
                                        className="btn-secondary inline-flex h-8 items-center gap-1 px-2.5 text-xs font-semibold"
                                      >
                                        <Pencil className="h-3 w-3 text-[#B8860B]" />
                                        {isEditingThis ? 'Close' : 'Access'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteUser(u.id)}
                                        disabled={savingUsers}
                                        className="inline-flex h-8 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Delete
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                              {isEditingThis && (
                                <tr className="bg-[#FEF9EC]/80">
                                  <td colSpan={4} className="px-4 py-3">
                                    <div className="mb-2 flex items-center justify-between">
                                      <span className="text-xs font-bold text-[#0B132B]">
                                        Edit Allowed Tabs for {u.fullName}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEditedPermissions(u.id)}
                                        disabled={savingUsers}
                                        className="btn-gold inline-flex h-8 items-center gap-1 px-3 text-xs font-bold"
                                      >
                                        <Save className="h-3.5 w-3.5" />
                                        Save Access
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                      {ALL_STAFF_PERMISSIONS.map((perm) => {
                                        const checked = editingPermTabs.includes(perm.key);
                                        return (
                                          <label
                                            key={perm.key}
                                            className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] ${
                                              checked
                                                ? 'border-[#D4AF37] bg-white font-semibold text-[#0B132B]'
                                                : 'border-[#E8DFD1] bg-[#FAF7F2] text-[#6E6354]'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() =>
                                                setEditingPermTabs((prev) =>
                                                  togglePermissionInList(prev, perm.key)
                                                )
                                              }
                                              className="h-3.5 w-3.5 accent-[#B8860B]"
                                            />
                                            <span className="truncate">{perm.label}</span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Admin-Password-Protected Go-Live Sample Data Reset Modal */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="go-live-reset-title"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-red-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-red-100 bg-red-50 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-600 text-white">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="go-live-reset-title"
                    className="font-display text-lg font-bold text-red-950"
                  >
                    Reset All Sample / Test Data
                  </h3>
                  <p className="text-[11px] font-semibold text-red-700">
                    Go-Live Wipe · Admin Password Required
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !resettingData && setResetModalOpen(false)}
                className="rounded-lg p-1.5 text-red-700 hover:bg-red-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmGoLiveWipe} className="space-y-4 p-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs leading-relaxed text-amber-950">
                <p className="font-bold">What will be wiped (PC/Mobile + Google Sheet):</p>
                <p className="mt-1">
                  All Bills, Advance Orders, Customers, Ready Stock, Bondhoki Loans, Swarna Sanchay Schemes, Rate History, Karigor Entries, Cash Outflows, and Unsaved Drafts.
                </p>
                <p className="mt-2 font-bold text-emerald-900">
                  Preserved safely: Showroom Profile, Shop Logo, Google Sheet Sync URL, and all Admin/Staff login accounts.
                </p>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#0B132B]">
                  <Lock className="h-3.5 w-3.5 text-red-600" />
                  Enter Current Active Admin Password ({currentUser.username})
                </label>
                <input
                  type="password"
                  value={resetAdminPassword}
                  onChange={(e) => {
                    setResetAdminPassword(e.target.value);
                    if (resetError) setResetError(null);
                  }}
                  placeholder="Type your current Admin password..."
                  autoComplete="current-password"
                  autoFocus
                  className="input-luxury h-11 w-full rounded-xl px-3.5 text-sm font-medium"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3 text-xs leading-relaxed text-[#0B132B]">
                <input
                  type="checkbox"
                  checked={resetConfirmedCheck}
                  onChange={(e) => {
                    setResetConfirmedCheck(e.target.checked);
                    if (resetError) setResetError(null);
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-red-600"
                />
                <span className="font-medium">
                  I understand this will permanently delete all test Bills, Orders, Customers, Stock, Bondhoki, Schemes, and Cash Outflows from this device AND Google Sheets (Settings &amp; Admin login will be kept).
                </span>
              </label>

              {resetError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{resetError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-3">
                <button
                  type="button"
                  disabled={resettingData}
                  onClick={() => setResetModalOpen(false)}
                  className="btn-secondary inline-flex h-10 items-center px-4 text-xs font-bold disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingData || !resetAdminPassword.trim() || !resetConfirmedCheck}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-bold text-white shadow-sm transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {resettingData ? 'Wiping Test Data...' : 'Permanently Wipe Test Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
