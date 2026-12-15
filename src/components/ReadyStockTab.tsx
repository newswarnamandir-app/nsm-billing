import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Gem,
  Layers,
  PackagePlus,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { QrTagSheetModal } from './QrTagSheetModal';
import {
  MakingChargeUnit,
  MetalCategory,
  ShopSettings,
  StockItem,
  StockType,
  StoneWeightUnit,
} from '../types';
import {
  ALL_METAL_CATEGORIES,
  convertStoneToGrams,
  formatINR,
  getMetalDisplayLabel,
  isSilverCategory,
  round2,
  round3,
} from '../utils/calculations';
import {
  downloadStockSampleCsv,
  ParsedStockImportResult,
  parseStockCsv,
} from '../utils/csvImport';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';
import { compressImageFileToBase64, estimateBase64Kb } from '../utils/imageCompression';
import { getAllFlatItemsForCategory } from '../utils/itemMaster';

interface ReadyStockTabProps {
  stockItems: StockItem[];
  settings: ShopSettings;
  isAdmin: boolean;
  initialSearch?: string;
  searchTrigger?: number;
  onSaveStockItem: (item: StockItem) => Promise<void>;
  onBulkImportStock: (items: StockItem[]) => Promise<void>;
  onDeleteStockItem: (stockId: string) => Promise<void>;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

const TAG_PREFIXES = [
  { prefix: 'LR-', label: 'Ladies Ring', defaultMetal: 'Gold 22K' as MetalCategory },
  { prefix: 'GR-', label: 'Gents Ring', defaultMetal: 'Gold 22K' as MetalCategory },
  { prefix: 'PN-', label: 'Pendant', defaultMetal: 'Gold 18K' as MetalCategory },
  { prefix: 'ER-', label: 'Earring / Jhumka', defaultMetal: 'Gold 22K' as MetalCategory },
  { prefix: 'CH-', label: 'Chain', defaultMetal: 'Gold 22K' as MetalCategory },
  { prefix: 'BL-', label: 'Bala / Bangle', defaultMetal: 'Gold 22K' as MetalCategory },
  { prefix: 'NK-', label: 'Necklace', defaultMetal: 'Gold 22K' as MetalCategory },
];

const BULK_TRAY_PRESETS = [
  { name: 'Gold Nose Pin Box (14K)', metal: 'Gold 14K' as MetalCategory },
  { name: 'Gold Nose Pin Box (9K)', metal: 'Gold 9K' as MetalCategory },
  { name: 'Gold Nose Pin Box (22K)', metal: 'Gold 22K' as MetalCategory },
  { name: 'Sterling Silver 925 Jewellery Pool', metal: 'Sterling Silver (925)' as MetalCategory },
  { name: 'Silver Payel & Anklets Tray', metal: 'Silver' as MetalCategory },
];

export function isBulkLowStock(item: StockItem): boolean {
  if (item.stockType !== 'BULK' || item.status === 'SOLD') return false;
  return (Number(item.pieceCount) || 0) < 3 || (Number(item.netWeight) || 0) < 10;
}

function suggestNextTagCode(prefix: string, stockItems: StockItem[]): string {
  const cleanPrefix = prefix.toUpperCase();
  let maxNum = 0;
  for (const s of stockItems) {
    if (!s.tagCode) continue;
    const upper = s.tagCode.toUpperCase();
    if (upper.startsWith(cleanPrefix)) {
      const rest = upper.slice(cleanPrefix.length);
      const parsed = parseInt(rest, 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `${cleanPrefix}${String(maxNum + 1).padStart(2, '0')}`;
}

function getMetalToken(metal: MetalCategory): string {
  switch (metal) {
    case 'Gold 22K':
      return '22K';
    case 'Gold 18K':
      return '18K';
    case 'Gold 14K':
      return '14K';
    case 'Gold 9K':
      return '9K';
    case 'Silver':
      return 'SLV';
    case 'Sterling Silver (925)':
      return '925';
    case 'Diamond/Stone':
      return 'DM';
    case 'Custom Metal':
    default:
      return 'CST';
  }
}

function getItemCategoryToken(itemName: string, metal: MetalCategory): string {
  const lower = (itemName || '').toLowerCase();
  if (/nose\s*pin|nath|phul|nakchhabi/.test(lower)) return 'NP';
  if (/payel|anklet|nupur|toe/.test(lower)) return 'PYL';
  if (/baby|kid/.test(lower)) return 'BBY';
  if (/ring|angti/.test(lower)) return 'RG';
  if (/bangle|bala|churi|chur|sankha|pola|noa|mantasha|kankon|bracelet/.test(lower)) return 'BGL';
  if (/ear|top|jhumka|kan|bali|pasha|stud/.test(lower)) return 'ER';
  if (/pendant|locket/.test(lower)) return 'PN';
  if (/chain|har|necklace|choker|sitahar|mangalsutra/.test(lower)) return 'CH';
  if (/puja|coin|idol|thali|kalash|diya|gift/.test(lower)) return 'PUJA';
  if (metal === 'Sterling Silver (925)' || metal === 'Silver') return 'SLV';
  const letters = (itemName || '').replace(/[^a-zA-Z]/g, '').toUpperCase();
  if (letters.length >= 2) return letters.slice(0, 3);
  return 'TRY';
}

function generateSmartBulkBoxId(
  metal: MetalCategory,
  itemName: string,
  stockItems: StockItem[]
): string {
  const metalToken = getMetalToken(metal);
  const catToken = getItemCategoryToken(itemName, metal);
  const prefix =
    metalToken === catToken ? `BOX-${metalToken}-` : `BOX-${metalToken}-${catToken}-`;
  return suggestNextTagCode(prefix, stockItems);
}

type StockPurityFilter =
  | 'ALL'
  | 'Gold 22K'
  | 'Gold 18K'
  | 'Gold 14K'
  | 'Gold 9K'
  | 'SILVER_925'
  | 'OTHER';

const PURITY_FILTER_OPTIONS: { id: StockPurityFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'Gold 22K', label: 'Gold 22K' },
  { id: 'Gold 18K', label: 'Gold 18K' },
  { id: 'Gold 14K', label: 'Gold 14K' },
  { id: 'Gold 9K', label: 'Gold 9K' },
  { id: 'SILVER_925', label: 'Silver / 925' },
];

function getPurityGroupKey(metal: MetalCategory): Exclude<StockPurityFilter, 'ALL'> {
  if (metal === 'Gold 22K') return 'Gold 22K';
  if (metal === 'Gold 18K') return 'Gold 18K';
  if (metal === 'Gold 14K') return 'Gold 14K';
  if (metal === 'Gold 9K') return 'Gold 9K';
  if (isSilverCategory(metal)) return 'SILVER_925';
  return 'OTHER';
}

function getPurityGroupLabel(key: Exclude<StockPurityFilter, 'ALL'>): string {
  switch (key) {
    case 'Gold 22K':
      return 'Gold 22K (916)';
    case 'Gold 18K':
      return 'Gold 18K (750)';
    case 'Gold 14K':
      return 'Gold 14K (585)';
    case 'Gold 9K':
      return 'Gold 9K (375)';
    case 'SILVER_925':
      return 'Silver & Sterling 925';
    case 'OTHER':
    default:
      return 'Diamond / Custom Metal';
  }
}

const PURITY_GROUP_ORDER: Exclude<StockPurityFilter, 'ALL'>[] = [
  'Gold 22K',
  'Gold 18K',
  'Gold 14K',
  'Gold 9K',
  'SILVER_925',
  'OTHER',
];

function getPurityMetallicStyle(
  metal: MetalCategory,
  customName?: string
): { shortLabel: string; className: string } {
  switch (metal) {
    case 'Gold 22K':
      return {
        shortLabel: '22K Gold',
        className:
          'border-[#B8860B]/60 bg-gradient-to-r from-[#FEF3C7] via-[#FDE68A] to-[#F5D376] text-[#6B4605]',
      };
    case 'Gold 18K':
      return {
        shortLabel: '18K Gold',
        className:
          'border-[#C59B27]/55 bg-gradient-to-r from-[#FFFBEB] to-[#F5E6C4] text-[#785106]',
      };
    case 'Gold 14K':
      return {
        shortLabel: '14K Gold',
        className:
          'border-[#C07A63]/55 bg-gradient-to-r from-[#FDF2EE] to-[#F7DDD2] text-[#7C3A26]',
      };
    case 'Gold 9K':
      return {
        shortLabel: '9K Gold',
        className:
          'border-[#A3895E]/55 bg-gradient-to-r from-[#FAF5EB] to-[#ECE0C8] text-[#5C492A]',
      };
    case 'Silver':
      return {
        shortLabel: 'Silver',
        className:
          'border-[#94A3B8]/65 bg-gradient-to-r from-[#F8FAFC] to-[#E2E8F0] text-[#334155]',
      };
    case 'Sterling Silver (925)':
      return {
        shortLabel: '925 Sterling',
        className:
          'border-[#64748B]/65 bg-gradient-to-r from-[#EFF3F8] to-[#D6DFEA] text-[#1E293B]',
      };
    case 'Diamond/Stone':
      return {
        shortLabel: 'Diamond',
        className:
          'border-[#4338CA]/40 bg-gradient-to-r from-[#EEF2FF] to-[#E0E7FF] text-[#1E1B4B]',
      };
    case 'Custom Metal':
    default:
      return {
        shortLabel: customName?.trim() || 'Custom',
        className:
          'border-[#B8860B]/40 bg-[#FAF7F2] text-[#0B132B]',
      };
  }
}

const PurityMetallicBadge: React.FC<{ metal: MetalCategory; customName?: string }> = ({
  metal,
  customName,
}) => {
  const { shortLabel, className } = getPurityMetallicStyle(metal, customName);
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[11px] font-extrabold tracking-tight shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] ${className}`}
    >
      {shortLabel}
    </span>
  );
};

export const ReadyStockTab: React.FC<ReadyStockTabProps> = ({
  stockItems,
  settings,
  isAdmin,
  initialSearch,
  searchTrigger,
  onSaveStockItem,
  onBulkImportStock,
  onDeleteStockItem,
  onNotify,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [stockType, setStockType] = useState<StockType>('TAGGED');
  const [tagCode, setTagCode] = useState(() => suggestNextTagCode('LR-', stockItems));
  const [tagManuallyEdited, setTagManuallyEdited] = useState(false);
  const [itemName, setItemName] = useState('');
  const [metalCategory, setMetalCategory] = useState<MetalCategory>('Gold 22K');
  const [customMetalName, setCustomMetalName] = useState('');
  const [huidCode, setHuidCode] = useState('');
  const [grossWeight, setGrossWeight] = useState('');
  const [stoneWeight, setStoneWeight] = useState('');
  const [stoneWeightUnit, setStoneWeightUnit] = useState<StoneWeightUnit>('gm');
  const [pieceCount, setPieceCount] = useState('1');
  const [bulkNetWeight, setBulkNetWeight] = useState('');
  const [makingChargeValue, setMakingChargeValue] = useState('12');
  const [makingChargeUnit, setMakingChargeUnit] = useState<MakingChargeUnit>('%');
  const [purchaseCost, setPurchaseCost] = useState('');
  const [designNote, setDesignNote] = useState('');
  const [photoBase64, setPhotoBase64] = useState('');
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Bulk CSV Import Modal State
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [csvFileName, setCsvFileName] = useState('');
  const [parsedImport, setParsedImport] = useState<ParsedStockImportResult | null>(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  // Organized List Filters
  const [search, setSearch] = useState(initialSearch || '');
  const [purityFilter, setPurityFilter] = useState<StockPurityFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AVAILABLE' | 'SOLD'>(
    initialSearch ? 'ALL' : 'AVAILABLE'
  );
  const [typeFilter, setTypeFilter] = useState<'ALL' | StockType>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (searchTrigger && searchTrigger > 0 && initialSearch !== undefined) {
      setSearch(initialSearch);
      setPurityFilter('ALL');
      setStatusFilter('ALL');
      setTypeFilter('ALL');
    }
  }, [initialSearch, searchTrigger]);

  // Quick Restock modal for Bulk Trays
  const [restockTarget, setRestockTarget] = useState<StockItem | null>(null);
  const [restockAddPieces, setRestockAddPieces] = useState('10');
  const [restockAddGrams, setRestockAddGrams] = useState('5.000');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [qrPrintItems, setQrPrintItems] = useState<StockItem[] | null>(null);

  const toggleTagSelection = (id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const handleOpenQrTagSheet = (explicitItems?: StockItem[]) => {
    if (explicitItems && explicitItems.length > 0) {
      setQrPrintItems(explicitItems);
      return;
    }
    if (selectedTagIds.length > 0) {
      const selectedSet = new Set(selectedTagIds);
      const chosen = stockItems.filter((s) => selectedSet.has(s.id) && s.stockType === 'TAGGED');
      if (chosen.length > 0) {
        setQrPrintItems(chosen);
        return;
      }
    }
    const availableTagged = stockItems.filter(
      (s) => s.stockType === 'TAGGED' && s.status === 'AVAILABLE'
    );
    if (availableTagged.length === 0) {
      onNotify?.('Add at least one AVAILABLE Tagged Piece to print QR labels.', 'info');
      return;
    }
    setQrPrintItems(availableTagged);
  };

  const handleOpenBulkImport = () => {
    setCsvFileName('');
    setParsedImport(null);
    setBulkImportOpen(true);
  };

  const handleStockCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    try {
      const text = await file.text();
      const result = parseStockCsv(text, stockItems);
      setParsedImport(result);
    } catch {
      onNotify?.('Could not read the selected CSV file.', 'error');
    } finally {
      if (csvFileInputRef.current) csvFileInputRef.current.value = '';
    }
  };

  const handleConfirmStockBulkImport = async () => {
    if (!parsedImport || parsedImport.items.length === 0) return;
    setImportingCsv(true);
    await onBulkImportStock(parsedImport.items);
    setImportingCsv(false);
    setBulkImportOpen(false);
    setParsedImport(null);
    setCsvFileName('');
  };

  const computedTaggedNetWeight = useMemo(() => {
    const gross = Math.max(0, Number(grossWeight) || 0);
    const stone = Math.max(0, Number(stoneWeight) || 0);
    const stoneGm = convertStoneToGrams(stone, stoneWeightUnit);
    return round3(Math.max(0, gross - stoneGm));
  }, [grossWeight, stoneWeight, stoneWeightUnit]);

  const itemSuggestions = useMemo(
    () => getAllFlatItemsForCategory(metalCategory),
    [metalCategory]
  );

  const summary = useMemo(() => {
    let totalPieces = 0;
    let totalGoldNetGm = 0;
    let goldPieces = 0;
    let totalSilverNetGm = 0;
    let silverPieces = 0;
    let lowStockCount = 0;
    let availableRecordCount = 0;
    let soldRecordCount = 0;
    let hasOtherMetal = false;

    for (const s of stockItems) {
      if (getPurityGroupKey(s.metalCategory) === 'OTHER') {
        hasOtherMetal = true;
      }
      if (s.status === 'SOLD') {
        soldRecordCount += 1;
        continue;
      }
      availableRecordCount += 1;
      if (isBulkLowStock(s)) lowStockCount += 1;

      const wt = Math.max(0, Number(s.netWeight) || 0);
      const pcs = Math.max(0, Number(s.pieceCount) || (s.stockType === 'TAGGED' ? 1 : 0));
      totalPieces += pcs;

      if (
        s.metalCategory === 'Gold 22K' ||
        s.metalCategory === 'Gold 18K' ||
        s.metalCategory === 'Gold 14K' ||
        s.metalCategory === 'Gold 9K'
      ) {
        totalGoldNetGm += wt;
        goldPieces += pcs;
      } else if (isSilverCategory(s.metalCategory)) {
        totalSilverNetGm += wt;
        silverPieces += pcs;
      }
    }

    return {
      totalPieces,
      totalGoldNetGm: round3(totalGoldNetGm),
      goldPieces,
      totalSilverNetGm: round3(totalSilverNetGm),
      silverPieces,
      lowStockCount,
      availableRecordCount,
      soldRecordCount,
      hasOtherMetal,
    };
  }, [stockItems]);

  const filteredStockItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockItems
      .filter((item) => {
        if (typeFilter !== 'ALL' && item.stockType !== typeFilter) return false;
        if (statusFilter === 'AVAILABLE' && item.status !== 'AVAILABLE') return false;
        if (statusFilter === 'SOLD' && item.status !== 'SOLD') return false;
        if (purityFilter !== 'ALL' && getPurityGroupKey(item.metalCategory) !== purityFilter) {
          return false;
        }

        if (!q) return true;
        const wtStr = round3(Number(item.netWeight) || 0).toFixed(3);
        const grossStr = round3(Number(item.grossWeight) || 0).toFixed(3);
        return (
          item.tagCode.toLowerCase().includes(q) ||
          item.itemName.toLowerCase().includes(q) ||
          (item.designNote || '').toLowerCase().includes(q) ||
          (item.huidCode || '').toLowerCase().includes(q) ||
          getMetalDisplayLabel(item.metalCategory, item.customMetalName)
            .toLowerCase()
            .includes(q) ||
          wtStr.includes(q) ||
          grossStr.includes(q)
        );
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'AVAILABLE' ? -1 : 1;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [stockItems, typeFilter, statusFilter, purityFilter, search]);

  const groupedStockSections = useMemo(() => {
    const map = new Map<Exclude<StockPurityFilter, 'ALL'>, StockItem[]>();
    for (const item of filteredStockItems) {
      const key = getPurityGroupKey(item.metalCategory);
      const list = map.get(key) || [];
      list.push(item);
      map.set(key, list);
    }

    return PURITY_GROUP_ORDER.filter((key) => (map.get(key)?.length || 0) > 0).map((key) => {
      const items = map.get(key) || [];
      const availItems = items.filter((i) => i.status === 'AVAILABLE');
      const totalPcs = availItems.reduce(
        (sum, i) => sum + Math.max(0, Number(i.pieceCount) || (i.stockType === 'TAGGED' ? 1 : 0)),
        0
      );
      const totalNetWt = round3(
        availItems.reduce((sum, i) => sum + Math.max(0, Number(i.netWeight) || 0), 0)
      );
      return {
        key,
        label: getPurityGroupLabel(key),
        items,
        totalPcs,
        totalNetWt,
      };
    });
  }, [filteredStockItems]);

  const activeExportList = filteredStockItems;

  const resetForm = (mode: StockType = stockType) => {
    setEditingId(null);
    setStockType(mode);
    setTagManuallyEdited(false);
    if (mode === 'TAGGED') {
      setTagCode(suggestNextTagCode('LR-', stockItems));
      setMetalCategory('Gold 22K');
      setMakingChargeValue('12');
      setMakingChargeUnit('%');
      setPieceCount('1');
    } else {
      setMetalCategory('Gold 14K');
      setTagCode(generateSmartBulkBoxId('Gold 14K', 'Nose Pin', stockItems));
      setMakingChargeValue('12');
      setMakingChargeUnit('%');
      setPieceCount('20');
    }
    setItemName('');
    setCustomMetalName('');
    setHuidCode('');
    setGrossWeight('');
    setStoneWeight('');
    setStoneWeightUnit('gm');
    setBulkNetWeight('');
    setPurchaseCost('');
    setDesignNote('');
    setPhotoBase64('');
  };

  const openNewForm = (mode: StockType) => {
    resetForm(mode);
    setFormOpen(true);
  };

  const openEditForm = (item: StockItem) => {
    setEditingId(item.id);
    setStockType(item.stockType);
    setTagCode(item.tagCode);
    setTagManuallyEdited(true);
    setItemName(item.itemName);
    setMetalCategory(item.metalCategory);
    setCustomMetalName(item.customMetalName || '');
    setHuidCode(item.huidCode || '');
    setGrossWeight(item.stockType === 'TAGGED' ? String(item.grossWeight || '') : '');
    setStoneWeight(item.stockType === 'TAGGED' && item.stoneWeight ? String(item.stoneWeight) : '');
    setStoneWeightUnit(item.stoneWeightUnit || 'gm');
    setPieceCount(String(item.pieceCount ?? (item.stockType === 'TAGGED' ? 1 : 0)));
    setBulkNetWeight(item.stockType === 'BULK' ? String(item.netWeight ?? '') : '');
    setMakingChargeValue(String(item.makingChargeValue ?? 0));
    setMakingChargeUnit(item.makingChargeUnit || '%');
    setPurchaseCost(
      typeof item.purchaseCost === 'number' && item.purchaseCost > 0
        ? String(item.purchaseCost)
        : ''
    );
    setDesignNote(item.designNote || '');
    setPhotoBase64(item.photoBase64 || '');
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingPhoto(true);
    try {
      const compressed = await compressImageFileToBase64(file, {
        maxWidth: 300,
        quality: 0.55,
        maxBytes: 14800,
      });
      setPhotoBase64(compressed);
      onNotify?.(
        `Photo compressed to ${estimateBase64Kb(compressed)} KB for fast sheet sync.`,
        'success'
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Could not compress photo.',
        'error'
      );
    } finally {
      setCompressingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTag = tagCode.trim().toUpperCase();
    const cleanName = itemName.trim();
    if (!cleanTag) {
      onNotify?.('Please enter a Tag ID or Box/Tray ID.', 'error');
      return;
    }
    if (!cleanName) {
      onNotify?.('Please enter the Item Name or Tray Name.', 'error');
      return;
    }

    const existingSameTag = stockItems.find(
      (s) => s.tagCode.toUpperCase() === cleanTag && s.id !== editingId
    );
    if (existingSameTag) {
      onNotify?.(`Tag/Box ID "${cleanTag}" already exists in Ready Stock.`, 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const existingItem = editingId ? stockItems.find((s) => s.id === editingId) : undefined;

    if (stockType === 'TAGGED') {
      const gross = round3(Math.max(0, Number(grossWeight) || 0));
      if (gross <= 0) {
        onNotify?.('Please enter Gross Weight (gm) greater than 0 for tagged piece.', 'error');
        return;
      }
      const stone = round3(Math.max(0, Number(stoneWeight) || 0));
      const net = computedTaggedNetWeight;
      const item: StockItem = {
        id: existingItem?.id || `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        stockType: 'TAGGED',
        tagCode: cleanTag,
        itemName: cleanName,
        metalCategory,
        customMetalName: metalCategory === 'Custom Metal' ? customMetalName.trim() : undefined,
        huidCode: huidCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6),
        grossWeight: gross,
        stoneWeight: stone,
        stoneWeightUnit,
        netWeight: net,
        pieceCount: 1,
        makingChargeValue: Math.max(0, Number(makingChargeValue) || 0),
        makingChargeUnit,
        purchaseCost:
          Number(purchaseCost) > 0 ? round2(Number(purchaseCost)) : undefined,
        designNote: designNote.trim(),
        photoBase64: photoBase64 || undefined,
        status: existingItem?.status || 'AVAILABLE',
        soldInvoiceNo: existingItem?.soldInvoiceNo,
        soldDate: existingItem?.soldDate,
        createdAt: existingItem?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      setSaving(true);
      await onSaveStockItem(item);
      setSaving(false);
      setFormOpen(false);
      resetForm('TAGGED');
    } else {
      const qty = Math.max(0, Math.round(Number(pieceCount) || 0));
      const net = round3(Math.max(0, Number(bulkNetWeight) || 0));
      if (qty <= 0 && net <= 0) {
        onNotify?.('Enter Total Available Pieces or Net Weight for this bulk tray.', 'error');
        return;
      }
      const item: StockItem = {
        id: existingItem?.id || `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        stockType: 'BULK',
        tagCode: cleanTag,
        itemName: cleanName,
        metalCategory,
        customMetalName: metalCategory === 'Custom Metal' ? customMetalName.trim() : undefined,
        huidCode: '',
        grossWeight: net,
        stoneWeight: 0,
        stoneWeightUnit: 'gm',
        netWeight: net,
        pieceCount: qty,
        makingChargeValue: Math.max(0, Number(makingChargeValue) || 0),
        makingChargeUnit,
        purchaseCost:
          Number(purchaseCost) > 0 ? round2(Number(purchaseCost)) : undefined,
        designNote: designNote.trim(),
        photoBase64: photoBase64 || undefined,
        status: 'AVAILABLE',
        createdAt: existingItem?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      setSaving(true);
      await onSaveStockItem(item);
      setSaving(false);
      setFormOpen(false);
      resetForm('BULK');
    }
  };

  const handleConfirmRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    const addPcs = Math.max(0, Math.round(Number(restockAddPieces) || 0));
    const addGm = round3(Math.max(0, Number(restockAddGrams) || 0));
    if (addPcs <= 0 && addGm <= 0) {
      onNotify?.('Enter pieces or weight to add to this tray.', 'error');
      return;
    }
    const nextNet = round3((Number(restockTarget.netWeight) || 0) + addGm);
    const updated: StockItem = {
      ...restockTarget,
      pieceCount: (Number(restockTarget.pieceCount) || 0) + addPcs,
      netWeight: nextNet,
      grossWeight: nextNet,
      status: 'AVAILABLE',
      updatedAt: new Date().toISOString(),
    };
    await onSaveStockItem(updated);
    setRestockTarget(null);
  };

  const handleMarkAvailable = async (item: StockItem) => {
    const updated: StockItem = {
      ...item,
      status: 'AVAILABLE',
      soldInvoiceNo: undefined,
      soldDate: undefined,
      updatedAt: new Date().toISOString(),
    };
    await onSaveStockItem(updated);
  };

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'Ready_Stock_Register',
      [
        'Mode',
        'Tag / Tray ID',
        'Item Name',
        'Metal',
        'HUID',
        'Qty',
        'Gross Wt (gm)',
        'Stone Wt',
        'Net Wt (gm)',
        'Making Charge',
        'Purchase Cost (Rs)',
        'Design Note',
        'Status',
        'Sold Invoice',
      ],
      activeExportList.map((s) => [
        s.stockType,
        s.tagCode,
        s.itemName,
        getMetalDisplayLabel(s.metalCategory, s.customMetalName),
        s.huidCode || '',
        s.pieceCount,
        round3(s.grossWeight).toFixed(3),
        s.stoneWeight ? `${s.stoneWeight} ${s.stoneWeightUnit}` : '0',
        round3(s.netWeight).toFixed(3),
        `${s.makingChargeValue} ${s.makingChargeUnit === '%' ? '%' : 'Rs/gm'}`,
        typeof s.purchaseCost === 'number' && s.purchaseCost > 0
          ? round2(s.purchaseCost).toFixed(2)
          : '',
        s.designNote || '',
        isBulkLowStock(s) ? 'LOW STOCK' : s.status,
        s.soldInvoiceNo || '',
      ])
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'Ready_Stock_Register_Report',
        title: 'READY STOCK — SHOWROOM INVENTORY REGISTER',
        subtitle: `${activeExportList.length} Stock Record${activeExportList.length === 1 ? '' : 's'}`,
        settings,
        kpis: [
          { label: 'Total Available Pieces', value: `${summary.totalPieces} pcs` },
          { label: 'Total Gold Net Wt', value: `${summary.totalGoldNetGm.toFixed(3)} gm` },
          { label: 'Total Silver Net Wt', value: `${summary.totalSilverNetGm.toFixed(3)} gm` },
          { label: 'Low-Stock Trays', value: String(summary.lowStockCount) },
        ],
        headers: [
          'Tag / Tray ID',
          'Item & Design',
          'Metal',
          'HUID',
          'Qty',
          'Gross (gm)',
          'Net (gm)',
          'Status',
        ],
        rows: activeExportList.map((s) => [
          s.tagCode,
          s.designNote ? `${s.itemName} (${s.designNote})` : s.itemName,
          getMetalDisplayLabel(s.metalCategory, s.customMetalName),
          s.huidCode || '—',
          String(s.pieceCount),
          round3(s.grossWeight).toFixed(3),
          round3(s.netWeight).toFixed(3),
          isBulkLowStock(s) ? 'LOW STOCK' : s.status,
        ]),
        rightAlignCols: [4, 5, 6],
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Quick-Add Actions */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 sm:p-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B132B]">
            Ready Stock Register
          </h1>
          <p className="mt-0.5 text-xs text-[#6E6354]">
            Organized by metal purity across Tagged Single Pieces and Bulk Weight Trays.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleOpenQrTagSheet()}
            className="btn-secondary inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap border-[#D4AF37]/70 bg-[#FEF9EC] px-3.5 py-2 text-xs font-bold text-[#785106] hover:bg-[#F5E6C4]/70 sm:text-sm"
          >
            <QrCode className="h-4 w-4 text-[#B8860B]" />
            {selectedTagIds.length > 0
              ? `Print QR Tags (${selectedTagIds.length})`
              : 'Print QR Tags'}
          </button>
          {selectedTagIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedTagIds([])}
              className="text-xs font-bold text-[#6E6354] underline hover:text-[#0B132B]"
            >
              Clear ({selectedTagIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenBulkImport}
            className="btn-secondary inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold sm:text-sm"
          >
            <Upload className="h-4 w-4 text-[#B8860B]" />
            Bulk Import CSV
          </button>
          <button
            type="button"
            onClick={() => openNewForm('TAGGED')}
            className="btn-gold inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Tag className="h-4 w-4 text-white" />
            + Add Tagged Piece
          </button>
          <button
            type="button"
            onClick={() => openNewForm('BULK')}
            className="btn-navy inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Layers className="h-4 w-4 text-[#D4AF37]" />
            + Add Bulk Tray
          </button>
        </div>
      </section>

      {/* Clean 3-Column Showroom Stock Summary Strip */}
      <section className="overflow-hidden rounded-2xl border border-[#D4AF37]/55 bg-[#0B132B] text-white shadow-[0_16px_38px_-16px_rgba(11,19,43,0.45)]">
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, #8C6209 0%, #D4AF37 35%, #F5E6C4 50%, #D4AF37 65%, #8C6209 100%)',
          }}
        />
        <div className="grid grid-cols-1 divide-y divide-[#D4AF37]/20 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F5E6C4]/80">Total Pieces</span>
              {summary.lowStockCount > 0 ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {summary.lowStockCount} low tray{summary.lowStockCount === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Available
                </span>
              )}
            </div>
            <div className="mt-1.5 font-mono text-2xl font-extrabold text-white tabular-nums">
              {summary.totalPieces.toLocaleString('en-IN')}{' '}
              <span className="text-sm font-semibold text-[#F5E6C4]/80">pcs</span>
            </div>
            <div className="mt-1 text-xs text-slate-300">
              {summary.availableRecordCount} active item{summary.availableRecordCount === 1 ? '' : 's'}
              {summary.soldRecordCount > 0 ? ` · ${summary.soldRecordCount} sold` : ''}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F5E6C4]/80">Total Gold Net Wt</span>
              <span className="font-mono text-[10px] font-bold text-[#D4AF37]">22K · 18K · 14K · 9K</span>
            </div>
            <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#D4AF37] tabular-nums">
              {summary.totalGoldNetGm.toFixed(3)} <span className="text-sm font-semibold">gm</span>
            </div>
            <div className="mt-1 text-xs text-slate-300">
              {summary.goldPieces} available gold piece{summary.goldPieces === 1 ? '' : 's'}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#F5E6C4]/80">Total Silver Net Wt</span>
              <span className="font-mono text-[10px] font-bold text-slate-300">Silver · 925</span>
            </div>
            <div className="mt-1.5 font-mono text-2xl font-extrabold text-slate-100 tabular-nums">
              {summary.totalSilverNetGm.toFixed(3)} <span className="text-sm font-semibold">gm</span>
            </div>
            <div className="mt-1 text-xs text-slate-300">
              {summary.silverPieces} available silver piece{summary.silverPieces === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </section>

      {/* Add / Edit Dual-Mode Stock Form */}
      {formOpen && (
        <section className="luxury-card rounded-2xl border border-[#D4AF37]/70 p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] pb-3.5">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0B132B]">
                {editingId
                  ? `Edit Stock Item (${tagCode})`
                  : stockType === 'TAGGED'
                    ? 'Register Tagged Single Piece'
                    : 'Register Bulk Weight & Tray Pool'}
              </h2>
              <p className="text-xs text-[#6E6354]">
                {stockType === 'TAGGED'
                  ? 'Unique piece with exact scale weight, design note, and optional compressed photo (<15KB).'
                  : 'Shared weight & piece pool for high-volume items (deducts automatically when billed).'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {!editingId && (
                <div className="inline-flex rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-1">
                  <button
                    type="button"
                    onClick={() => resetForm('TAGGED')}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                      stockType === 'TAGGED'
                        ? 'bg-[#0B132B] text-[#F5E6C4]'
                        : 'text-[#5C5346] hover:text-[#0B132B]'
                    }`}
                  >
                    Tagged Piece
                  </button>
                  <button
                    type="button"
                    onClick={() => resetForm('BULK')}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                      stockType === 'BULK'
                        ? 'bg-[#0B132B] text-[#F5E6C4]'
                        : 'text-[#5C5346] hover:text-[#0B132B]'
                    }`}
                  >
                    Bulk Tray
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="btn-secondary inline-flex h-9 w-9 items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmitForm} className="space-y-4">
            {/* Quick Prefix / Tray Presets */}
            {stockType === 'TAGGED' ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-[#6E6354]">Quick Tag Prefix:</span>
                {TAG_PREFIXES.map((tp) => (
                  <button
                    key={tp.prefix}
                    type="button"
                    onClick={() => {
                      setTagCode(suggestNextTagCode(tp.prefix, stockItems));
                      setMetalCategory(tp.defaultMetal);
                    }}
                    className="rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] px-2.5 py-1 text-xs font-bold text-[#0B132B] transition-colors hover:border-[#D4AF37] hover:bg-[#FEF9EC]"
                  >
                    {tp.prefix} ({tp.label})
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-[#6E6354]">Quick Tray Presets:</span>
                {BULK_TRAY_PRESETS.map((bp) => {
                  const previewId = generateSmartBulkBoxId(bp.metal, bp.name, stockItems);
                  return (
                    <button
                      key={`${bp.metal}-${bp.name}`}
                      type="button"
                      onClick={() => {
                        setMetalCategory(bp.metal);
                        setItemName(bp.name);
                        setTagCode(previewId);
                        setTagManuallyEdited(false);
                        if (isSilverCategory(bp.metal)) {
                          setMakingChargeUnit('per_gm');
                          setMakingChargeValue('20');
                        } else {
                          setMakingChargeUnit('%');
                          setMakingChargeValue('12');
                        }
                      }}
                      className="rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] px-2.5 py-1 text-xs font-bold text-[#0B132B] transition-colors hover:border-[#D4AF37] hover:bg-[#FEF9EC]"
                    >
                      {previewId} · {bp.name}
                    </button>
                  );
                })}
              </div>
            )}

            <datalist id="stock-item-name-suggestions">
              {itemSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#4A433B]">
                    {stockType === 'TAGGED' ? 'Tag ID * (e.g. LR-02)' : 'Box / Tray ID * (Auto)'}
                  </label>
                  {stockType === 'BULK' && (
                    <button
                      type="button"
                      onClick={() => {
                        setTagManuallyEdited(false);
                        setTagCode(generateSmartBulkBoxId(metalCategory, itemName, stockItems));
                      }}
                      className="text-[11px] font-bold text-[#B8860B] hover:text-[#785106]"
                    >
                      Auto-Generate
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={tagCode}
                  onChange={(e) => {
                    setTagManuallyEdited(true);
                    setTagCode(e.target.value.toUpperCase());
                  }}
                  placeholder={stockType === 'TAGGED' ? 'LR-01' : 'BOX-14K-NP-01'}
                  className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold uppercase text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  {stockType === 'TAGGED' ? 'Jewellery Item Name *' : 'Tray Name / Category *'}
                </label>
                <input
                  type="text"
                  required
                  list="stock-item-name-suggestions"
                  value={itemName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setItemName(nextName);
                    if (stockType === 'BULK' && !editingId && !tagManuallyEdited) {
                      setTagCode(generateSmartBulkBoxId(metalCategory, nextName, stockItems));
                    }
                  }}
                  placeholder={
                    stockType === 'TAGGED'
                      ? 'e.g. Ladies Finger Ring'
                      : 'e.g. 14K Nose Pin Box / 925 Silver Tray'
                  }
                  className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 text-sm font-medium text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Metal Purity / Category
                </label>
                <select
                  value={metalCategory}
                  onChange={(e) => {
                    const cat = e.target.value as MetalCategory;
                    setMetalCategory(cat);
                    if (isSilverCategory(cat)) {
                      setMakingChargeUnit('per_gm');
                      setMakingChargeValue('20');
                    } else {
                      setMakingChargeUnit('%');
                      setMakingChargeValue('12');
                    }
                    if (stockType === 'BULK' && !editingId && !tagManuallyEdited) {
                      setTagCode(generateSmartBulkBoxId(cat, itemName, stockItems));
                    }
                  }}
                  className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                >
                  {ALL_METAL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                {metalCategory === 'Custom Metal' && (
                  <input
                    type="text"
                    value={customMetalName}
                    onChange={(e) => setCustomMetalName(e.target.value)}
                    placeholder="e.g. Platinum 950 / Rose Gold"
                    className="mt-1.5 h-9 w-full rounded-md border border-[#D4AF37]/60 bg-white px-2.5 text-xs font-medium text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                )}
              </div>

              {stockType === 'TAGGED' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    BIS HUID (6-char)
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={huidCode}
                    onChange={(e) =>
                      setHuidCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
                    }
                    placeholder="Optional 6-char"
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold uppercase text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Default Making Charge
                  </label>
                  <div className="flex items-center">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={makingChargeValue}
                      onChange={(e) => setMakingChargeValue(e.target.value)}
                      className="h-11 w-full rounded-l-lg border border-[#D6C7B2] px-3 font-mono text-sm font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setMakingChargeUnit((u) => (u === '%' ? 'per_gm' : '%'))
                      }
                      className="h-11 min-w-[54px] rounded-r-lg border border-l-0 border-[#D6C7B2] bg-[#FAF7F2] px-2.5 text-xs font-bold text-[#0B132B] hover:bg-[#FEF9EC]"
                    >
                      {makingChargeUnit === '%' ? '%' : '₹/gm'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {stockType === 'TAGGED' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Gross Weight (gm) *
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    required
                    value={grossWeight}
                    onChange={(e) => setGrossWeight(e.target.value)}
                    placeholder="0.000"
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Stone Weight &amp; Unit
                  </label>
                  <div className="flex items-center">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={stoneWeight}
                      onChange={(e) => setStoneWeight(e.target.value)}
                      placeholder="0"
                      className="h-11 w-full rounded-l-lg border border-[#D6C7B2] px-3 font-mono text-sm text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                    />
                    <select
                      value={stoneWeightUnit}
                      onChange={(e) => setStoneWeightUnit(e.target.value as StoneWeightUnit)}
                      className="h-11 rounded-r-lg border border-l-0 border-[#D6C7B2] bg-[#FAF7F2] px-2 text-xs font-bold text-[#0B132B] focus:outline-none"
                    >
                      <option value="gm">gm</option>
                      <option value="cent">cent</option>
                      <option value="carat">carat</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Net Weight (Auto, gm)
                  </label>
                  <div className="flex h-11 items-center justify-between rounded-lg border border-[#D4AF37]/60 bg-[#FEF9EC] px-3 font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                    <span>{computedTaggedNetWeight.toFixed(3)} gm</span>
                    <Gem className="h-4 w-4 text-[#B8860B]" />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Making Charge
                  </label>
                  <div className="flex items-center">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={makingChargeValue}
                      onChange={(e) => setMakingChargeValue(e.target.value)}
                      className="h-11 w-full rounded-l-lg border border-[#D6C7B2] px-3 font-mono text-sm font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setMakingChargeUnit((u) => (u === '%' ? 'per_gm' : '%'))
                      }
                      className="h-11 min-w-[54px] rounded-r-lg border border-l-0 border-[#D6C7B2] bg-[#FAF7F2] px-2.5 text-xs font-bold text-[#0B132B] hover:bg-[#FEF9EC]"
                    >
                      {makingChargeUnit === '%' ? '%' : '₹/gm'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Total Available Pieces (Qty) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={pieceCount}
                    onChange={(e) => setPieceCount(e.target.value)}
                    placeholder="e.g. 20"
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Total Available Net Weight (gm) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    required
                    value={bulkNetWeight}
                    onChange={(e) => setBulkNetWeight(e.target.value)}
                    placeholder="e.g. 14.400"
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Design Description Note (e.g., &quot;Peacock Design · Size 14&quot;)
                </label>
                <input
                  type="text"
                  value={designNote}
                  onChange={(e) => setDesignNote(e.target.value)}
                  placeholder="Helps counter staff identify pieces"
                  className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 text-sm text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                />
              </div>

              <div className="lg:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Purchase Cost (₹) · AS-2 Book Value
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={purchaseCost}
                  onChange={(e) => setPurchaseCost(e.target.value)}
                  placeholder="Optional actual cost"
                  className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-semibold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                />
              </div>

              <div className="lg:col-span-5">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Optional Photo Thumbnail (Max 300px, &lt;15KB)
                </label>
                <div className="flex items-center gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={compressingPhoto}
                    className="btn-secondary inline-flex h-11 items-center gap-1.5 px-3.5 text-xs font-bold"
                  >
                    <Camera className="h-4 w-4 text-[#B8860B]" />
                    {compressingPhoto
                      ? 'Compressing...'
                      : photoBase64
                        ? 'Replace Photo'
                        : 'Upload Photo'}
                  </button>
                  {photoBase64 && (
                    <div className="flex items-center gap-2">
                      <img
                        src={photoBase64}
                        alt="Stock thumbnail"
                        referrerPolicy="no-referrer"
                        className="h-11 w-11 rounded-lg border border-[#D4AF37]/50 object-cover"
                      />
                      <span className="font-mono text-[11px] font-semibold text-emerald-700">
                        {estimateBase64Kb(photoBase64)} KB
                      </span>
                      <button
                        type="button"
                        onClick={() => setPhotoBase64('')}
                        className="text-xs font-bold text-[#B91C1C] hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="btn-secondary inline-flex min-h-[42px] items-center px-4 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-gold inline-flex min-h-[42px] items-center gap-1.5 px-5 text-xs font-bold disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {saving
                  ? 'Saving...'
                  : editingId
                    ? 'Update Stock Item'
                    : 'Save to Ready Stock'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Clean Organized Showroom Stock List */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {/* Top Purity Filter Bar + Export Controls */}
        <div className="flex flex-col gap-3 border-b border-[#E8DEC8] bg-[#FAF7F2]/80 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {PURITY_FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPurityFilter(opt.id)}
                className={`min-h-[38px] whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  purityFilter === opt.id
                    ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                    : 'border border-[#E8DEC8] bg-white text-[#5C5346] hover:border-[#D4AF37] hover:text-[#0B132B]'
                }`}
              >
                {opt.label}
              </button>
            ))}
            {summary.hasOtherMetal && (
              <button
                type="button"
                onClick={() => setPurityFilter('OTHER')}
                className={`min-h-[38px] whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  purityFilter === 'OTHER'
                    ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                    : 'border border-[#E8DEC8] bg-white text-[#5C5346] hover:border-[#D4AF37] hover:text-[#0B132B]'
                }`}
              >
                Other
              </button>
            )}
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={activeExportList.length === 0}
                className="btn-secondary inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={activeExportList.length === 0 || exportingPdf}
                className="btn-navy inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                {exportingPdf ? 'Exporting...' : 'PDF Report'}
              </button>
            </div>
          )}
        </div>

        {/* Search + Status + Stock Mode Filters */}
        <div className="flex flex-col gap-3 border-b border-[#E8DFD1] bg-white px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-lg">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
            <input
              type="text"
              placeholder="Search Tag/Tray ID, Item Name, Design, HUID, or Weight..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-lg border border-[#D6C7B2] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#B8860B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-0.5">
              {(
                [
                  { id: 'AVAILABLE', label: 'Available' },
                  { id: 'SOLD', label: 'Sold' },
                  { id: 'ALL', label: 'All' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`min-h-[34px] whitespace-nowrap rounded-md px-3 text-xs font-bold transition-colors ${
                    statusFilter === f.id
                      ? 'bg-[#0B132B] text-[#F5E6C4]'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | StockType)}
              aria-label="Filter stock mode"
              className="h-10 rounded-lg border border-[#D6C7B2] bg-white px-3 text-xs font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
            >
              <option value="ALL">Tagged &amp; Trays</option>
              <option value="TAGGED">Tagged Pieces Only</option>
              <option value="BULK">Bulk Trays Only</option>
            </select>
          </div>
        </div>

        {/* Organized List Output (Grouped by Metal Purity when All is selected) */}
        {filteredStockItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Tag className="mb-3 h-10 w-10 text-[#B8860B]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              No matching stock items
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              Try switching your Metal Purity or Status filter, or add a new Tagged Piece / Bulk Tray above.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E8DEC8]">
            {groupedStockSections.map((section) => (
              <div key={section.key}>
                {/* Purity Group Header Strip (shown when viewing All or multiple groups) */}
                {purityFilter === 'ALL' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DEC8] bg-[#FAF7F2] px-4 py-2.5 sm:px-5">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#B8860B]" />
                      <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0B132B]">
                        {section.label}
                      </h2>
                      <span className="font-mono text-[11px] font-semibold text-[#6E6354]">
                        ({section.items.length} row{section.items.length === 1 ? '' : 's'})
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-xs font-bold text-[#5C5346] tabular-nums">
                      <span>{section.totalPcs} pcs</span>
                      <span className="text-[#B8860B]">{section.totalNetWt.toFixed(3)} gm</span>
                    </div>
                  </div>
                )}

                {/* Crisp Desktop Table View (md+) */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[920px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#E8DEC8] bg-[#0B132B] text-[11px] font-bold uppercase tracking-wider text-[#F5E6C4]">
                        <th className="py-3 pl-5 pr-3">Tag / Tray ID</th>
                        <th className="px-3 py-3">Item Name &amp; Design</th>
                        <th className="px-3 py-3">HUID</th>
                        <th className="px-3 py-3 text-right">Qty</th>
                        <th className="px-3 py-3 text-right">Gross Wt</th>
                        <th className="px-3 py-3 text-right">Net Wt</th>
                        <th className="px-3 py-3 text-right">Making</th>
                        <th className="px-3 py-3">Status</th>
                        <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7DA] text-sm">
                      {section.items.map((item) => {
                        const lowStock = isBulkLowStock(item);
                        const isSold = item.status === 'SOLD';
                        return (
                          <tr
                            key={item.id}
                            className={`transition-colors ${
                              isSold
                                ? 'bg-[#FAF7F2]/55 text-[#6E6354]'
                                : lowStock
                                  ? 'bg-amber-50/45 hover:bg-amber-50/80'
                                  : 'bg-white hover:bg-[#FEF9EC]/60'
                            }`}
                          >
                            <td className="py-3 pl-5 pr-3 align-middle">
                              <div className="flex items-center gap-2.5">
                                {item.stockType === 'TAGGED' && (
                                  <input
                                    type="checkbox"
                                    checked={selectedTagIds.includes(item.id)}
                                    onChange={() => toggleTagSelection(item.id)}
                                    title={`Select ${item.tagCode} for QR Tag Print`}
                                    className="h-4 w-4 shrink-0 cursor-pointer rounded accent-[#B8860B]"
                                  />
                                )}
                                {item.photoBase64 ? (
                                  <img
                                    src={item.photoBase64}
                                    alt={item.itemName}
                                    referrerPolicy="no-referrer"
                                    className="h-9 w-9 shrink-0 rounded-lg border border-[#D4AF37]/50 object-cover"
                                  />
                                ) : (
                                  <div
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                                      item.stockType === 'BULK'
                                        ? 'border-[#D4AF37]/40 bg-[#0B132B] text-[#D4AF37]'
                                        : 'border-[#E8DFD1] bg-[#FAF7F2] text-[#B8860B]'
                                    }`}
                                  >
                                    {item.stockType === 'BULK' ? (
                                      <Layers className="h-4 w-4" />
                                    ) : (
                                      <Tag className="h-4 w-4" />
                                    )}
                                  </div>
                                )}
                                <div>
                                  <div className="font-mono text-xs font-extrabold text-[#0B132B]">
                                    {item.tagCode}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5">
                                    <PurityMetallicBadge
                                      metal={item.metalCategory}
                                      customName={item.customMetalName}
                                    />
                                    {item.stockType === 'BULK' && (
                                      <span className="text-[10px] font-bold uppercase text-[#8A7E6E]">
                                        Tray
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-3 py-3 align-middle">
                              <div className="font-semibold text-[#0B132B]">{item.itemName}</div>
                              {item.designNote && (
                                <div className="text-xs italic text-[#5C5346]">{item.designNote}</div>
                              )}
                              {typeof item.purchaseCost === 'number' && item.purchaseCost > 0 && (
                                <div className="font-mono text-[11px] text-[#8A7E6E] tabular-nums">
                                  Cost: {formatINR(item.purchaseCost, false)}
                                </div>
                              )}
                            </td>

                            <td className="px-3 py-3 align-middle font-mono text-xs font-semibold text-[#4A433B]">
                              {item.huidCode ? item.huidCode : '—'}
                            </td>

                            <td className="px-3 py-3 text-right align-middle font-mono text-xs font-bold text-[#0B132B] tabular-nums">
                              {item.pieceCount}
                              {lowStock && (
                                <div className="text-[10px] font-bold text-amber-700">Low</div>
                              )}
                            </td>

                            <td className="px-3 py-3 text-right align-middle font-mono text-xs font-semibold text-[#4A433B] tabular-nums">
                              {round3(Number(item.grossWeight) || 0).toFixed(3)} g
                            </td>

                            <td className="px-3 py-3 text-right align-middle font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                              {round3(Number(item.netWeight) || 0).toFixed(3)} g
                            </td>

                            <td className="px-3 py-3 text-right align-middle font-mono text-xs font-semibold text-[#0B132B] tabular-nums">
                              {item.makingChargeValue}
                              {item.makingChargeUnit === '%' ? '%' : ' ₹/g'}
                            </td>

                            <td className="px-3 py-3 align-middle">
                              {isSold ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                                    Sold
                                  </span>
                                  {item.soldInvoiceNo && (
                                    <div className="mt-0.5 font-mono text-[10px] text-[#6E6354]">
                                      {item.soldInvoiceNo}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                                    lowStock
                                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  }`}
                                >
                                  {lowStock ? 'Low Stock' : 'Available'}
                                </span>
                              )}
                            </td>

                            <td className="py-3 pl-3 pr-5 align-middle">
                              <div className="flex items-center justify-end gap-1.5">
                                {item.stockType === 'BULK' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRestockTarget(item);
                                      setRestockAddPieces('10');
                                      setRestockAddGrams('5.000');
                                    }}
                                    className="btn-gold inline-flex h-8 items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-bold"
                                  >
                                    <PackagePlus className="h-3.5 w-3.5" />
                                    Restock
                                  </button>
                                )}
                                {isSold && item.stockType === 'TAGGED' && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkAvailable(item)}
                                    className="btn-secondary inline-flex h-8 items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-bold"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                                    Restore
                                  </button>
                                )}
                                {item.stockType === 'TAGGED' && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenQrTagSheet([item])}
                                    title={`Print QR Tag for ${item.tagCode}`}
                                    className="btn-secondary inline-flex h-8 w-8 items-center justify-center"
                                  >
                                    <QrCode className="h-3.5 w-3.5 text-[#0B132B]" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditForm(item)}
                                  className="btn-secondary inline-flex h-8 items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-bold"
                                >
                                  <Edit3 className="h-3.5 w-3.5 text-[#B8860B]" />
                                  Edit
                                </button>
                                {isAdmin &&
                                  (confirmDeleteId === item.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteId(null);
                                          onDeleteStockItem(item.id);
                                        }}
                                        className="inline-flex h-8 items-center rounded-lg bg-[#B91C1C] px-2 text-[11px] font-bold text-white"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="btn-secondary inline-flex h-8 items-center px-2 text-[11px] font-semibold"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(item.id)}
                                      aria-label={`Delete ${item.tagCode}`}
                                      className="btn-danger-soft inline-flex h-8 w-8 items-center justify-center"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Crisp Mobile List Rows (< 768px) */}
                <div className="divide-y divide-[#EFE7DA] md:hidden">
                  {section.items.map((item) => {
                    const lowStock = isBulkLowStock(item);
                    const isSold = item.status === 'SOLD';
                    return (
                      <article
                        key={item.id}
                        className={`p-4 ${
                          isSold
                            ? 'bg-[#FAF7F2]/60'
                            : lowStock
                              ? 'bg-amber-50/40'
                              : 'bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-extrabold text-[#0B132B]">
                                {item.tagCode}
                              </span>
                              <PurityMetallicBadge
                                metal={item.metalCategory}
                                customName={item.customMetalName}
                              />
                              {item.stockType === 'BULK' && (
                                <span className="rounded bg-[#0B132B]/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#0B132B]">
                                  Tray
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1 font-display text-base font-bold text-[#0B132B]">
                              {item.itemName}
                            </h3>
                            {(item.designNote || item.huidCode) && (
                              <div className="mt-0.5 text-xs text-[#6E6354]">
                                {item.huidCode && (
                                  <span className="font-mono font-semibold text-[#0B132B]">
                                    HUID: {item.huidCode}
                                  </span>
                                )}
                                {item.huidCode && item.designNote ? ' · ' : ''}
                                {item.designNote && <span className="italic">{item.designNote}</span>}
                              </div>
                            )}
                          </div>

                          <span
                            className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                              isSold
                                ? 'border-slate-200 bg-slate-100 text-slate-600'
                                : lowStock
                                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            {isSold ? 'Sold' : lowStock ? 'Low Stock' : 'Available'}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-4 gap-2 rounded-xl border border-[#E8DEC8] bg-[#FAF7F2]/80 px-3 py-2 text-center">
                          <div>
                            <div className="text-[10px] font-medium text-[#6E6354]">Qty</div>
                            <div className="font-mono text-xs font-bold text-[#0B132B] tabular-nums">
                              {item.pieceCount}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-medium text-[#6E6354]">Gross</div>
                            <div className="font-mono text-xs font-semibold text-[#4A433B] tabular-nums">
                              {round3(Number(item.grossWeight) || 0).toFixed(3)}g
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-medium text-[#6E6354]">Net Wt</div>
                            <div className="font-mono text-xs font-extrabold text-[#785106] tabular-nums">
                              {round3(Number(item.netWeight) || 0).toFixed(3)}g
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-medium text-[#6E6354]">Making</div>
                            <div className="font-mono text-xs font-semibold text-[#0B132B] tabular-nums">
                              {item.makingChargeValue}
                              {item.makingChargeUnit === '%' ? '%' : '/g'}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-[#8A7E6E]">
                            {item.soldInvoiceNo ? `Bill: ${item.soldInvoiceNo}` : ''}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {item.stockType === 'BULK' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRestockTarget(item);
                                  setRestockAddPieces('10');
                                  setRestockAddGrams('5.000');
                                }}
                                className="btn-gold inline-flex h-9 items-center gap-1 px-3 text-xs font-bold"
                              >
                                <PackagePlus className="h-3.5 w-3.5" />
                                Restock
                              </button>
                            )}
                            {isSold && item.stockType === 'TAGGED' && (
                              <button
                                type="button"
                                onClick={() => handleMarkAvailable(item)}
                                className="btn-secondary inline-flex h-9 items-center gap-1 px-2.5 text-xs font-bold"
                              >
                                <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                                Restore
                              </button>
                            )}
                            {item.stockType === 'TAGGED' && (
                              <button
                                type="button"
                                onClick={() => handleOpenQrTagSheet([item])}
                                title={`Print QR Tag for ${item.tagCode}`}
                                className="btn-secondary inline-flex h-9 items-center gap-1 px-2.5 text-xs font-bold"
                              >
                                <QrCode className="h-3.5 w-3.5 text-[#0B132B]" />
                                QR
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              className="btn-secondary inline-flex h-9 items-center gap-1 px-2.5 text-xs font-bold"
                            >
                              <Edit3 className="h-3.5 w-3.5 text-[#B8860B]" />
                              Edit
                            </button>
                            {isAdmin &&
                              (confirmDeleteId === item.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      onDeleteStockItem(item.id);
                                    }}
                                    className="inline-flex h-9 items-center rounded-lg bg-[#B91C1C] px-2.5 text-xs font-bold text-white"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="btn-secondary inline-flex h-9 items-center px-2 text-xs font-semibold"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  aria-label={`Delete ${item.tagCode}`}
                                  className="btn-danger-soft inline-flex h-9 w-9 items-center justify-center"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ))}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bulk Tray Restock Modal */}
      {restockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  Restock Bulk Tray · {restockTarget.tagCode}
                </h3>
                <p className="text-xs text-[#C7CDD8]">{restockTarget.itemName}</p>
              </div>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRestock} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] px-4 py-3 text-xs text-[#4A433B]">
                Current Pool:{' '}
                <strong className="font-mono text-[#0B132B]">
                  {restockTarget.pieceCount} pcs
                </strong>{' '}
                ·{' '}
                <strong className="font-mono text-[#785106]">
                  {round3(restockTarget.netWeight).toFixed(3)} gm
                </strong>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Add Pieces (+)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={restockAddPieces}
                    onChange={(e) => setRestockAddPieces(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Add Net Wt (gm +)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={restockAddGrams}
                    onChange={(e) => setRestockAddGrams(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockTarget(null)}
                  className="btn-secondary inline-flex h-10 items-center px-4 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-gold inline-flex h-10 items-center gap-1.5 px-4 text-xs font-bold"
                >
                  <PackagePlus className="h-4 w-4" />
                  Add to Pool
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Stock (CSV/Excel) Modal */}
      {bulkImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  Bulk Import Stock (CSV / Excel Export)
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Migrate 100+ tagged pieces or bulk trays at once and sync straight to Google Sheets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkImportOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {/* Step 1: Template Download */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5D3B3] bg-[#FAF7F2] p-4">
                <div className="max-w-lg">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#B8860B]">
                    Step 1 · Prepare Spreadsheet
                  </div>
                  <p className="mt-1 text-xs text-[#4A433B]">
                    Use columns:{' '}
                    <span className="font-mono text-[11px] font-semibold text-[#0B132B]">
                      StockID, StockType, ItemName, Metal, HUID, Qty, GrossWeight, StoneWeight, NetWeight, MakingCharge, MakingType, DesignNote
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-[#6E6354]">
                    In Excel or Google Sheets, fill rows and choose <strong>Save As → CSV (UTF-8)</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadStockSampleCsv}
                  className="btn-secondary inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold"
                >
                  <Download className="h-4 w-4 text-[#B8860B]" />
                  Download Sample CSV Template
                </button>
              </div>

              {/* Step 2: Upload CSV */}
              <div className="rounded-xl border-2 border-dashed border-[#D6C7B2] bg-[#FAF7F2]/50 p-5 text-center">
                <input
                  ref={csvFileInputRef}
                  type="file"
                  accept=".csv,.txt,.tsv,text/csv"
                  onChange={handleStockCsvFileChange}
                  className="hidden"
                />
                <Upload className="mx-auto mb-2 h-8 w-8 text-[#B8860B]" />
                <div className="text-sm font-bold text-[#0B132B]">
                  {csvFileName ? `Selected: ${csvFileName}` : 'Choose your Stock CSV file'}
                </div>
                <p className="mt-0.5 text-xs text-[#6E6354]">
                  Existing StockIDs will be updated cleanly; new StockIDs will be added to Ready Stock.
                </p>
                <button
                  type="button"
                  onClick={() => csvFileInputRef.current?.click()}
                  className="btn-navy mt-3 inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-bold"
                >
                  <Upload className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {csvFileName ? 'Choose Different CSV File' : 'Select CSV File'}
                </button>
              </div>

              {/* Step 3: Parse Preview */}
              {parsedImport && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      Ready to import {parsedImport.items.length} item{parsedImport.items.length === 1 ? '' : 's'} ({parsedImport.newCount} new, {parsedImport.updateCount} updated)
                    </span>
                    {parsedImport.errors.length > 0 && (
                      <span className="text-amber-800">
                        {parsedImport.errors.length} row warning{parsedImport.errors.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  {parsedImport.errors.length > 0 && (
                    <div className="max-h-28 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      {parsedImport.errors.slice(0, 10).map((err, idx) => (
                        <div key={idx}>• {err}</div>
                      ))}
                      {parsedImport.errors.length > 10 && (
                        <div className="mt-1 font-bold">
                          ...and {parsedImport.errors.length - 10} more warnings
                        </div>
                      )}
                    </div>
                  )}

                  {parsedImport.items.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-[#E8DFD1]">
                      <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-[#0B132B] text-[#F5E6C4]">
                            <th className="px-3 py-2">StockID</th>
                            <th className="px-3 py-2">Mode</th>
                            <th className="px-3 py-2">Item Name</th>
                            <th className="px-3 py-2">Metal</th>
                            <th className="px-3 py-2 text-right">Qty</th>
                            <th className="px-3 py-2 text-right">Net Wt (gm)</th>
                            <th className="px-3 py-2">Making</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8DFD1]">
                          {parsedImport.items.slice(0, 8).map((it) => (
                            <tr key={it.tagCode} className="bg-white">
                              <td className="px-3 py-2 font-mono font-bold text-[#0B132B]">
                                {it.tagCode}
                              </td>
                              <td className="px-3 py-2 font-semibold text-[#785106]">
                                {it.stockType}
                              </td>
                              <td className="px-3 py-2 font-medium text-[#0B132B]">
                                {it.itemName}
                              </td>
                              <td className="px-3 py-2 text-[#4A433B]">
                                {getMetalDisplayLabel(it.metalCategory, it.customMetalName)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono">{it.pieceCount}</td>
                              <td className="px-3 py-2 text-right font-mono font-bold">
                                {round3(it.netWeight).toFixed(3)}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {it.makingChargeValue}
                                {it.makingChargeUnit === '%' ? '%' : '/g'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {parsedImport.items.length > 8 && (
                        <div className="border-t border-[#E8DFD1] bg-[#FAF7F2] px-3 py-2 text-center text-[11px] font-semibold text-[#6E6354]">
                          Showing first 8 of {parsedImport.items.length} parsed stock rows
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                <button
                  type="button"
                  onClick={() => setBulkImportOpen(false)}
                  className="btn-secondary inline-flex h-11 items-center px-4 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importingCsv || !parsedImport || parsedImport.items.length === 0}
                  onClick={handleConfirmStockBulkImport}
                  className="btn-gold inline-flex h-11 items-center gap-1.5 px-5 text-xs font-bold disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  {importingCsv
                    ? 'Importing & Syncing...'
                    : `Import & Sync ${parsedImport?.items.length || 0} Stock Items`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {qrPrintItems && qrPrintItems.length > 0 && (
        <QrTagSheetModal
          items={qrPrintItems}
          settings={settings}
          onClose={() => setQrPrintItems(null)}
        />
      )}
    </div>
  );
};
