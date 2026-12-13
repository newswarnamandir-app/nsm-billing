import React, { useMemo, useRef, useState } from 'react';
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
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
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

/**
 * Computes a clean 0..100 visual level indicator for a bulk weight & tray pool.
 */
function computeBulkLevelPercent(item: StockItem): number {
  const pcs = Math.max(0, Number(item.pieceCount) || 0);
  const wt = Math.max(0, Number(item.netWeight) || 0);
  const pcsScore = Math.min(100, Math.round((pcs / 20) * 100));
  const wtTarget = isSilverCategory(item.metalCategory) ? 150 : 30;
  const wtScore = Math.min(100, Math.round((wt / wtTarget) * 100));
  return Math.max(6, Math.min(100, Math.round((pcsScore + wtScore) / 2)));
}

export const ReadyStockTab: React.FC<ReadyStockTabProps> = ({
  stockItems,
  settings,
  isAdmin,
  onSaveStockItem,
  onBulkImportStock,
  onDeleteStockItem,
  onNotify,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<StockType>('TAGGED');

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

  // Sub-Tab Filters
  const [search, setSearch] = useState('');
  const [metalFilter, setMetalFilter] = useState<'ALL' | MetalCategory>('ALL');
  const [taggedStatusFilter, setTaggedStatusFilter] = useState<'ALL' | 'AVAILABLE' | 'SOLD'>('AVAILABLE');
  const [bulkFilterMode, setBulkFilterMode] = useState<'ALL' | 'LOW_STOCK'>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  // Quick Restock modal for Bulk Trays
  const [restockTarget, setRestockTarget] = useState<StockItem | null>(null);
  const [restockAddPieces, setRestockAddPieces] = useState('10');
  const [restockAddGrams, setRestockAddGrams] = useState('5.000');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
    let gold22kGm = 0;
    let gold22kCount = 0;
    let otherGoldGm = 0;
    let otherGoldCount = 0;
    let silverGm = 0;
    let silverCount = 0;
    let lowStockCount = 0;
    let taggedAvailableCount = 0;
    let taggedTotalCount = 0;
    let bulkTraysCount = 0;

    for (const s of stockItems) {
      if (s.stockType === 'TAGGED') {
        taggedTotalCount += 1;
        if (s.status === 'AVAILABLE') taggedAvailableCount += 1;
      } else {
        bulkTraysCount += 1;
      }

      if (s.status !== 'AVAILABLE') continue;
      if (isBulkLowStock(s)) lowStockCount += 1;

      const wt = Math.max(0, Number(s.netWeight) || 0);
      const pcs = Math.max(0, Number(s.pieceCount) || 0);
      if (s.metalCategory === 'Gold 22K') {
        gold22kGm += wt;
        gold22kCount += pcs;
      } else if (
        s.metalCategory === 'Gold 18K' ||
        s.metalCategory === 'Gold 14K' ||
        s.metalCategory === 'Gold 9K'
      ) {
        otherGoldGm += wt;
        otherGoldCount += pcs;
      } else if (isSilverCategory(s.metalCategory)) {
        silverGm += wt;
        silverCount += pcs;
      }
    }

    return {
      gold22kGm: round3(gold22kGm),
      gold22kCount,
      otherGoldGm: round3(otherGoldGm),
      otherGoldCount,
      silverGm: round3(silverGm),
      silverCount,
      lowStockCount,
      taggedAvailableCount,
      taggedTotalCount,
      bulkTraysCount,
    };
  }, [stockItems]);

  const filteredTaggedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockItems
      .filter((item) => {
        if (item.stockType !== 'TAGGED') return false;
        if (metalFilter !== 'ALL' && item.metalCategory !== metalFilter) return false;
        if (taggedStatusFilter === 'AVAILABLE' && item.status !== 'AVAILABLE') return false;
        if (taggedStatusFilter === 'SOLD' && item.status !== 'SOLD') return false;

        if (!q) return true;
        const wtStr = round3(Number(item.netWeight) || 0).toFixed(3);
        const grossStr = round3(Number(item.grossWeight) || 0).toFixed(3);
        return (
          item.tagCode.toLowerCase().includes(q) ||
          item.itemName.toLowerCase().includes(q) ||
          (item.designNote || '').toLowerCase().includes(q) ||
          (item.huidCode || '').toLowerCase().includes(q) ||
          wtStr.includes(q) ||
          grossStr.includes(q)
        );
      })
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [stockItems, metalFilter, taggedStatusFilter, search]);

  const filteredBulkTrays = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockItems
      .filter((item) => {
        if (item.stockType !== 'BULK') return false;
        if (metalFilter !== 'ALL' && item.metalCategory !== metalFilter) return false;
        if (bulkFilterMode === 'LOW_STOCK' && !isBulkLowStock(item)) return false;

        if (!q) return true;
        const wtStr = round3(Number(item.netWeight) || 0).toFixed(3);
        return (
          item.tagCode.toLowerCase().includes(q) ||
          item.itemName.toLowerCase().includes(q) ||
          (item.designNote || '').toLowerCase().includes(q) ||
          getMetalDisplayLabel(item.metalCategory, item.customMetalName)
            .toLowerCase()
            .includes(q) ||
          wtStr.includes(q)
        );
      })
      .sort((a, b) => {
        const aLow = isBulkLowStock(a) ? 0 : 1;
        const bLow = isBulkLowStock(b) ? 0 : 1;
        if (aLow !== bLow) return aLow - bLow;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [stockItems, metalFilter, bulkFilterMode, search]);

  const activeExportList = activeSubTab === 'TAGGED' ? filteredTaggedItems : filteredBulkTrays;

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
    setActiveSubTab(mode);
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
      setActiveSubTab('TAGGED');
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
      setActiveSubTab('BULK');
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
      activeSubTab === 'TAGGED' ? 'Ready_Stock_Tagged_Pieces' : 'Ready_Stock_Bulk_Trays',
      [
        'Mode',
        'Tag / Box ID',
        'Item / Tray Name',
        'Metal',
        'HUID',
        'Available Pcs',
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
        filenamePrefix:
          activeSubTab === 'TAGGED' ? 'Ready_Stock_Tagged_Report' : 'Ready_Stock_Bulk_Trays_Report',
        title:
          activeSubTab === 'TAGGED'
            ? 'READY STOCK — TAGGED SINGLE PIECES'
            : 'READY STOCK — BULK WEIGHT & TRAY POOLS',
        subtitle: `${activeExportList.length} Stock Records`,
        settings,
        kpis: [
          { label: 'Total 22K Gold', value: `${summary.gold22kGm.toFixed(3)} gm` },
          { label: 'Total 18K/14K/9K Gold', value: `${summary.otherGoldGm.toFixed(3)} gm` },
          { label: 'Total Silver & 925', value: `${summary.silverGm.toFixed(3)} gm` },
          { label: 'Low-Stock Trays', value: String(summary.lowStockCount) },
        ],
        headers: [
          'Tag / Box',
          'Mode',
          'Item / Tray Name',
          'Metal',
          'Qty',
          'Net Wt (gm)',
          'Status',
        ],
        rows: activeExportList.map((s) => [
          s.tagCode,
          s.stockType,
          s.designNote ? `${s.itemName} (${s.designNote})` : s.itemName,
          getMetalDisplayLabel(s.metalCategory, s.customMetalName),
          String(s.pieceCount),
          round3(s.netWeight).toFixed(3),
          isBulkLowStock(s) ? 'LOW STOCK' : s.status,
        ]),
        rightAlignCols: [4, 5],
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Dual Quick-Add Actions */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 sm:p-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B132B]">
            Ready Stock &amp; Tray Inventory
          </h1>
          <p className="mt-0.5 text-xs text-[#6E6354]">
            Organized dual-mode vault: Tagged Single Pieces (LR-01, GR-01) and Bulk Weight &amp; Tray Pools (Nose Pins, Silver 925).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleOpenBulkImport}
            className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Upload className="h-4 w-4 text-[#B8860B]" />
            Bulk Import Stock (CSV/Excel)
          </button>
          <button
            type="button"
            onClick={() => openNewForm('TAGGED')}
            className={`${
              activeSubTab === 'TAGGED' ? 'btn-gold' : 'btn-secondary'
            } inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm`}
          >
            <Tag className={`h-4 w-4 ${activeSubTab === 'TAGGED' ? 'text-white' : 'text-[#B8860B]'}`} />
            + Add Tagged Piece
          </button>
          <button
            type="button"
            onClick={() => openNewForm('BULK')}
            className={`${
              activeSubTab === 'BULK' ? 'btn-gold' : 'btn-navy'
            } inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm`}
          >
            <Layers className={`h-4 w-4 ${activeSubTab === 'BULK' ? 'text-white' : 'text-[#D4AF37]'}`} />
            + Add Bulk Tray
          </button>
        </div>
      </section>

      {/* Summary KPI Strip (3 Core Purity Totals) */}
      <section className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total 22K Gold gm</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
            {summary.gold22kGm.toFixed(3)} gm
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">
            {summary.gold22kCount} piece{summary.gold22kCount === 1 ? '' : 's'} ready in vault
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total 18K / 14K / 9K Gold gm</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {summary.otherGoldGm.toFixed(3)} gm
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">
            {summary.otherGoldCount} piece{summary.otherGoldCount === 1 ? '' : 's'} across 18K, 14K &amp; 9K
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#6E6354]">Total Silver &amp; 925 gm</span>
            {summary.lowStockCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                {summary.lowStockCount} tray{summary.lowStockCount === 1 ? '' : 's'} low
              </span>
            )}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {summary.silverGm.toFixed(3)} gm
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">
            {summary.silverCount} piece{summary.silverCount === 1 ? '' : 's'} (Fine Silver &amp; Sterling 925)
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

      {/* 2 Clean Sub-Tabs Switcher + Search & Filter Toolbar */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {/* Dual-Mode Sub-Tab Header */}
        <div className="flex flex-col gap-3 border-b border-[#E8DFD1] bg-[#FAF7F2]/80 px-5 pt-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveSubTab('TAGGED')}
              className={`relative inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-t-xl px-4 py-2.5 text-xs font-bold transition-colors sm:px-5 sm:text-sm ${
                activeSubTab === 'TAGGED'
                  ? 'border border-b-0 border-[#E8DFD1] bg-white text-[#0B132B]'
                  : 'text-[#6E6354] hover:text-[#0B132B]'
              }`}
            >
              <Tag className={`h-4 w-4 ${activeSubTab === 'TAGGED' ? 'text-[#B8860B]' : ''}`} />
              <span>Tagged Single Pieces</span>
              <span className="font-mono text-xs font-bold text-[#8A7E6E]">
                ({summary.taggedAvailableCount})
              </span>
              {activeSubTab === 'TAGGED' && (
                <span className="absolute inset-x-0 top-0 h-[3px] rounded-t-xl bg-gradient-to-r from-[#B8860B] to-[#D4AF37]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('BULK')}
              className={`relative inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-t-xl px-4 py-2.5 text-xs font-bold transition-colors sm:px-5 sm:text-sm ${
                activeSubTab === 'BULK'
                  ? 'border border-b-0 border-[#E8DFD1] bg-white text-[#0B132B]'
                  : 'text-[#6E6354] hover:text-[#0B132B]'
              }`}
            >
              <Layers className={`h-4 w-4 ${activeSubTab === 'BULK' ? 'text-[#B8860B]' : ''}`} />
              <span>Bulk Weight &amp; Tray Pools</span>
              <span className="font-mono text-xs font-bold text-[#8A7E6E]">
                ({summary.bulkTraysCount})
              </span>
              {summary.lowStockCount > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-100 px-1.5 font-mono text-[11px] font-extrabold text-amber-800">
                  {summary.lowStockCount}
                </span>
              )}
              {activeSubTab === 'BULK' && (
                <span className="absolute inset-x-0 top-0 h-[3px] rounded-t-xl bg-gradient-to-r from-[#B8860B] to-[#D4AF37]" />
              )}
            </button>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2 pb-3">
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

        {/* Search & Sub-Tab Filter Controls */}
        <div className="flex flex-col gap-3 border-b border-[#E8DFD1] bg-white px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-lg">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
            <input
              type="text"
              placeholder={
                activeSubTab === 'TAGGED'
                  ? 'Search Tag ID (LR-01), Design Note, HUID, or Scale Weight (3.85)...'
                  : 'Search Box/Tray ID, Tray Name, Metal Purity, or Weight...'
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#B8860B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {activeSubTab === 'TAGGED' ? (
              <div className="inline-flex rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-1">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'AVAILABLE', label: 'Available' },
                    { id: 'SOLD', label: 'Sold' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTaggedStatusFilter(f.id)}
                    className={`min-h-[34px] rounded-md px-3 text-xs font-bold transition-colors ${
                      taggedStatusFilter === f.id
                        ? 'bg-[#0B132B] text-[#F5E6C4]'
                        : 'text-[#5C5346] hover:text-[#0B132B]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="inline-flex rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-1">
                <button
                  type="button"
                  onClick={() => setBulkFilterMode('ALL')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-bold transition-colors ${
                    bulkFilterMode === 'ALL'
                      ? 'bg-[#0B132B] text-[#F5E6C4]'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  All Trays
                </button>
                <button
                  type="button"
                  onClick={() => setBulkFilterMode('LOW_STOCK')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-bold transition-colors ${
                    bulkFilterMode === 'LOW_STOCK'
                      ? 'bg-amber-700 text-white'
                      : 'text-amber-800 hover:bg-amber-50'
                  }`}
                >
                  Low Stock Only ({summary.lowStockCount})
                </button>
              </div>
            )}

            <select
              value={metalFilter}
              onChange={(e) => setMetalFilter(e.target.value as 'ALL' | MetalCategory)}
              className="h-11 rounded-lg border border-[#D6C7B2] bg-white px-3 text-xs font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
            >
              <option value="ALL">All Metals</option>
              {ALL_METAL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* SUB-TAB 1: TAGGED SINGLE PIECES */}
        {activeSubTab === 'TAGGED' && (
          <div>
            {filteredTaggedItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <Tag className="mb-3 h-10 w-10 text-[#B8860B]/60" />
                <h3 className="font-display text-lg font-bold text-[#0B132B]">
                  No matching tagged pieces
                </h3>
                <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
                  Register a Tagged Single Piece (e.g. LR-01) or switch your Available / Sold filter.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Tagged Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[940px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                        <th className="py-3.5 pl-5 pr-3">Photo &amp; Tag ID</th>
                        <th className="px-3 py-3.5">Item &amp; Design Note</th>
                        <th className="px-3 py-3.5">Metal &amp; HUID</th>
                        <th className="px-3 py-3.5 text-right">Net Wt (gm)</th>
                        <th className="px-3 py-3.5 text-right">Making %</th>
                        <th className="px-3 py-3.5">Status</th>
                        <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8DFD1] text-sm">
                      {filteredTaggedItems.map((item) => (
                        <tr
                          key={item.id}
                          className="transition-colors hover:bg-[#FEF9EC]/60"
                        >
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="flex items-center gap-3">
                              {item.photoBase64 ? (
                                <img
                                  src={item.photoBase64}
                                  alt={item.itemName}
                                  referrerPolicy="no-referrer"
                                  className="h-12 w-12 shrink-0 rounded-lg border border-[#D4AF37]/50 object-cover"
                                />
                              ) : (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] text-[#B8860B]">
                                  <Tag className="h-4 w-4" />
                                </div>
                              )}
                              <div>
                                <div className="font-mono text-sm font-extrabold text-[#0B132B]">
                                  {item.tagCode}
                                </div>
                                <div className="text-[11px] text-[#8A7E6E]">Single Piece</div>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="font-semibold text-[#0B132B]">{item.itemName}</div>
                            {item.designNote && (
                              <div className="text-xs italic text-[#5C5346]">{item.designNote}</div>
                            )}
                            {typeof item.purchaseCost === 'number' && item.purchaseCost > 0 && (
                              <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#6E6354] tabular-nums">
                                AS-2 Cost: {formatINR(item.purchaseCost, false)}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="text-xs font-bold text-[#0B132B]">
                              {getMetalDisplayLabel(item.metalCategory, item.customMetalName)}
                            </div>
                            <div className="font-mono text-[11px] text-[#6E6354]">
                              {item.huidCode ? `HUID: ${item.huidCode}` : 'No HUID'}
                            </div>
                          </td>

                          <td className="px-3 py-3.5 text-right">
                            <div className="font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                              {round3(Number(item.netWeight) || 0).toFixed(3)} g
                            </div>
                            {item.stoneWeight > 0 && (
                              <div className="font-mono text-[11px] text-[#6E6354] tabular-nums">
                                Gr: {round3(item.grossWeight).toFixed(3)}g · St: {item.stoneWeight}{' '}
                                {item.stoneWeightUnit}
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0B132B] tabular-nums">
                            {item.makingChargeValue}
                            {item.makingChargeUnit === '%' ? '%' : ' ₹/g'}
                          </td>

                          <td className="px-3 py-3.5">
                            {item.status === 'SOLD' ? (
                              <div>
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  SOLD
                                </span>
                                {item.soldInvoiceNo && (
                                  <div className="font-mono text-[11px] text-[#6E6354]">
                                    {item.soldInvoiceNo}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Available
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 pl-3 pr-5">
                            <div className="flex items-center justify-end gap-1.5">
                              {item.status === 'SOLD' && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkAvailable(item)}
                                  className="btn-secondary inline-flex h-9 items-center gap-1 px-2.5 text-xs font-bold"
                                >
                                  <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                                  Restore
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
                                      className="inline-flex h-9 items-center rounded-[10px] bg-[#B91C1C] px-2.5 text-xs font-bold text-white"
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
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Tagged Cards */}
                <div className="divide-y divide-[#E8DFD1] md:hidden">
                  {filteredTaggedItems.map((item) => (
                    <div key={item.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          {item.photoBase64 ? (
                            <img
                              src={item.photoBase64}
                              alt={item.itemName}
                              referrerPolicy="no-referrer"
                              className="h-12 w-12 shrink-0 rounded-lg border border-[#D4AF37]/50 object-cover"
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] text-[#B8860B]">
                              <Tag className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-mono text-sm font-extrabold text-[#0B132B]">
                              {item.tagCode} · {item.itemName}
                            </div>
                            <div className="text-xs text-[#6E6354]">
                              {getMetalDisplayLabel(item.metalCategory, item.customMetalName)}
                              {item.huidCode ? ` · HUID: ${item.huidCode}` : ''}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-bold ${
                            item.status === 'SOLD' ? 'text-slate-500' : 'text-emerald-700'
                          }`}
                        >
                          {item.status === 'SOLD' ? 'SOLD' : 'Available'}
                        </span>
                      </div>

                      {item.designNote && (
                        <div className="text-xs italic text-[#5C5346]">{item.designNote}</div>
                      )}

                      <div className="flex items-center justify-between rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] px-3.5 py-2.5 text-xs">
                        <div>
                          <span className="text-[#6E6354]">Net Wt: </span>
                          <strong className="font-mono text-sm text-[#785106] tabular-nums">
                            {round3(item.netWeight).toFixed(3)} g
                          </strong>
                        </div>
                        <div>
                          <span className="text-[#6E6354]">Making: </span>
                          <strong className="font-mono text-[#0B132B]">
                            {item.makingChargeValue}
                            {item.makingChargeUnit === '%' ? '%' : ' ₹/g'}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        {item.status === 'SOLD' && (
                          <button
                            type="button"
                            onClick={() => handleMarkAvailable(item)}
                            className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs font-bold"
                          >
                            <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                            Restore
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs font-bold"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-[#B8860B]" />
                          Edit
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onDeleteStockItem(item.id)}
                            className="btn-danger-soft inline-flex min-h-[40px] items-center gap-1 px-3 text-xs font-bold"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* SUB-TAB 2: BULK WEIGHT & TRAY POOLS (Visual Stock Level Cards) */}
        {activeSubTab === 'BULK' && (
          <div className="p-5 sm:p-6">
            {filteredBulkTrays.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <Layers className="mb-3 h-10 w-10 text-[#B8860B]/60" />
                <h3 className="font-display text-lg font-bold text-[#0B132B]">
                  No bulk weight trays found
                </h3>
                <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
                  Create a Bulk Tray pool for 14K/9K/22K Nose Pins or Silver 925 pools so stock deducts automatically on billing.
                </p>
                <button
                  type="button"
                  onClick={() => openNewForm('BULK')}
                  className="btn-gold mt-4 inline-flex min-h-[42px] items-center gap-1.5 px-5 text-xs font-bold"
                >
                  <Plus className="h-4 w-4" />
                  + Add First Bulk Tray
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {filteredBulkTrays.map((tray) => {
                  const lowStock = isBulkLowStock(tray);
                  const levelPct = computeBulkLevelPercent(tray);
                  return (
                    <article
                      key={tray.id}
                      className={`flex flex-col justify-between rounded-2xl border p-5 transition-shadow hover:shadow-md ${
                        lowStock
                          ? 'border-amber-400 bg-amber-50/40'
                          : 'border-[#E8DFD1] bg-[#FDFBF7]'
                      }`}
                    >
                      <div>
                        {/* Card Top Row */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            {tray.photoBase64 ? (
                              <img
                                src={tray.photoBase64}
                                alt={tray.itemName}
                                referrerPolicy="no-referrer"
                                className="h-12 w-12 shrink-0 rounded-xl border border-[#D4AF37]/50 object-cover"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E8DFD1] bg-[#0B132B] text-[#D4AF37]">
                                <Layers className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-extrabold uppercase tracking-wide text-[#B8860B]">
                                {tray.tagCode}
                              </div>
                              <h3 className="truncate font-display text-lg font-bold text-[#0B132B]">
                                {tray.itemName}
                              </h3>
                              <div className="text-xs font-semibold text-[#6E6354]">
                                {getMetalDisplayLabel(tray.metalCategory, tray.customMetalName)}
                                {' · '}
                                Making: {tray.makingChargeValue}
                                {tray.makingChargeUnit === '%' ? '%' : ' ₹/g'}
                              </div>
                            </div>
                          </div>

                          {lowStock ? (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-amber-800">
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                              Low Stock
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Healthy
                            </span>
                          )}
                        </div>

                        {tray.designNote && (
                          <p className="mt-2.5 text-xs italic text-[#5C5346]">{tray.designNote}</p>
                        )}

                        {/* Remaining Pieces & Net Weight Metrics */}
                        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-[#E8DFD1] bg-white p-3.5">
                          <div>
                            <div className="text-[11px] font-semibold text-[#6E6354]">
                              Remaining Pieces
                            </div>
                            <div className="mt-0.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                              {tray.pieceCount} <span className="text-xs font-semibold">pcs</span>
                            </div>
                          </div>
                          <div className="border-l border-[#E8DFD1] pl-3">
                            <div className="text-[11px] font-semibold text-[#6E6354]">
                              Remaining Net Wt
                            </div>
                            <div className="mt-0.5 font-mono text-xl font-extrabold text-[#B8860B] tabular-nums">
                              {round3(Number(tray.netWeight) || 0).toFixed(3)}{' '}
                              <span className="text-xs font-semibold">gm</span>
                            </div>
                          </div>
                        </div>

                        {/* Visual Stock Level Bar */}
                        <div className="mt-3.5">
                          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#6E6354]">
                            <span>Tray Stock Level</span>
                            <span className="font-mono tabular-nums">
                              {lowStock ? 'Restock Recommended' : `${levelPct}%`}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8DFD1]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                lowStock
                                  ? 'bg-amber-600'
                                  : 'bg-gradient-to-r from-[#0B132B] to-[#B8860B]'
                              }`}
                              style={{ width: `${levelPct}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Card Footer Actions */}
                      <div className="mt-5 flex items-center gap-2 border-t border-[#E8DFD1] pt-3.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRestockTarget(tray);
                            setRestockAddPieces('10');
                            setRestockAddGrams('5.000');
                          }}
                          className="btn-gold inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 px-3 text-xs font-bold"
                        >
                          <PackagePlus className="h-4 w-4" />
                          + Restock / Add Weight
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditForm(tray)}
                          aria-label={`Edit ${tray.tagCode}`}
                          className="btn-secondary inline-flex h-10 w-10 shrink-0 items-center justify-center"
                        >
                          <Edit3 className="h-4 w-4 text-[#B8860B]" />
                        </button>

                        {isAdmin &&
                          (confirmDeleteId === tray.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteStockItem(tray.id);
                              }}
                              className="inline-flex h-10 items-center rounded-[10px] bg-[#B91C1C] px-2.5 text-xs font-bold text-white"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tray.id)}
                              aria-label={`Delete ${tray.tagCode}`}
                              className="btn-danger-soft inline-flex h-10 w-10 shrink-0 items-center justify-center"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Bulk Tray Restock Modal */}
      {restockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  Restock Bulk Tray · {restockTarget.tagCode}
                </h3>
                <p className="text-xs text-[#C7CDD8]">{restockTarget.itemName}</p>
              </div>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRestock} className="space-y-4 p-5">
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
    </div>
  );
};
