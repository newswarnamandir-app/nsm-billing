import {
  Customer,
  MakingChargeUnit,
  MetalCategory,
  StockItem,
  StockType,
} from '../types';
import { round2, round3, sanitizeIndianMobile } from './calculations';
import { generateCustomerId } from './storage';

/**
 * RFC-4180 compliant CSV / TSV parser supporting quoted fields, embedded commas,
 * escaped double quotes, UTF-8 BOM stripping, and CRLF/LF newlines.
 */
export function parseCsvText(rawText: string): string[][] {
  const text = (rawText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];

  // Detect delimiter from first non-empty line (comma vs tab vs semicolon)
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter =
    tabCount > commaCount && tabCount >= semiCount
      ? '\t'
      : semiCount > commaCount && commaCount === 0
        ? ';'
        : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (next === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function normalizeHeaderKey(h: string): string {
  return (h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function triggerCsvDownload(filename: string, csvBody: string): void {
  const blob = new Blob(['\uFEFF' + csvBody], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadStockSampleCsv(): void {
  const headers = [
    'StockID',
    'StockType',
    'ItemName',
    'Metal',
    'HUID',
    'Qty',
    'GrossWeight',
    'StoneWeight',
    'NetWeight',
    'MakingCharge',
    'MakingType',
    'PurchaseCost_Rs',
    'DesignNote',
  ];
  const sampleRows = [
    [
      'LR-101',
      'TAGGED',
      'Ladies Finger Ring (Angti)',
      'Gold 22K',
      'A7K9P2',
      '1',
      '4.250',
      '0.150',
      '4.100',
      '12',
      '%',
      '31200',
      'Peacock Filigree · Size 14',
    ],
    [
      'PN-102',
      'TAGGED',
      'Diamond Solitaire Pendant',
      'Gold 18K',
      'M4X8Q1',
      '1',
      '3.400',
      '0.200',
      '3.200',
      '14',
      '%',
      '22800',
      'Teardrop Halo Design',
    ],
    [
      'BOX-14K-NP-01',
      'BULK',
      'Gold Nose Pin Box (14K)',
      'Gold 14K',
      '',
      '25',
      '12.500',
      '0',
      '12.500',
      '12',
      '%',
      '61000',
      'Assorted Screw & Wire Nose Pins',
    ],
    [
      'BOX-925-RING-01',
      'BULK',
      'Sterling Silver 925 Rings Tray',
      'Sterling Silver (925)',
      '',
      '30',
      '145.000',
      '0',
      '145.000',
      '25',
      'per_gm',
      '14500',
      'Italian Rhodium Polish',
    ],
  ];

  const escapeCell = (val: string) =>
    val.includes(',') || val.includes('"') || val.includes('\n')
      ? `"${val.replace(/"/g, '""')}"`
      : val;

  const lines = [
    headers.join(','),
    ...sampleRows.map((r) => r.map(escapeCell).join(',')),
  ];
  triggerCsvDownload('Ready_Stock_Bulk_Import_Template.csv', lines.join('\r\n'));
}

function normalizeMetalCategory(raw: string): {
  category: MetalCategory;
  customName?: string;
} {
  const clean = (raw || '').trim();
  const lower = clean.toLowerCase();
  if (!lower) return { category: 'Gold 22K' };
  if (lower.includes('22k') || lower.includes('916') || lower === 'gold') {
    return { category: 'Gold 22K' };
  }
  if (lower.includes('18k') || lower.includes('750')) {
    return { category: 'Gold 18K' };
  }
  if (lower.includes('14k') || lower.includes('585')) {
    return { category: 'Gold 14K' };
  }
  if (lower.includes('9k') || lower.includes('375')) {
    return { category: 'Gold 9K' };
  }
  if (lower.includes('925') || lower.includes('sterling')) {
    return { category: 'Sterling Silver (925)' };
  }
  if (lower.includes('silver') || lower.includes('rupa')) {
    return { category: 'Silver' };
  }
  if (lower.includes('diamond') || lower.includes('stone') || lower.includes('solitaire')) {
    return { category: 'Diamond/Stone' };
  }
  return { category: 'Custom Metal', customName: clean };
}

function normalizeMakingType(raw: string): MakingChargeUnit {
  const lower = (raw || '').trim().toLowerCase();
  if (
    lower.includes('gm') ||
    lower.includes('gram') ||
    lower.includes('per') ||
    lower.includes('rs') ||
    lower.includes('flat')
  ) {
    return 'per_gm';
  }
  return '%';
}

export interface ParsedStockImportResult {
  items: StockItem[];
  errors: string[];
  newCount: number;
  updateCount: number;
}

export function parseStockCsv(
  csvText: string,
  existingStock: StockItem[]
): ParsedStockImportResult {
  const rows = parseCsvText(csvText);
  if (rows.length < 2) {
    return {
      items: [],
      errors: ['CSV file must have a header row and at least one data row.'],
      newCount: 0,
      updateCount: 0,
    };
  }

  const headerMap = new Map<string, number>();
  rows[0].forEach((h, idx) => {
    headerMap.set(normalizeHeaderKey(h), idx);
  });

  const col = (row: string[], keys: string[]): string => {
    for (const k of keys) {
      const idx = headerMap.get(k);
      if (idx !== undefined && row[idx] !== undefined) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const existingByTag = new Map<string, StockItem>();
  for (const s of existingStock) {
    if (s.tagCode) existingByTag.set(s.tagCode.trim().toUpperCase(), s);
  }

  const items: StockItem[] = [];
  const errors: string[] = [];
  const seenTags = new Set<string>();
  let newCount = 0;
  let updateCount = 0;
  const nowIso = new Date().toISOString();

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNum = i + 1;

    const rawTag = col(r, ['stockid', 'tagcode', 'tagid', 'boxid', 'id', 'sku']).toUpperCase();
    const rawType = col(r, ['stocktype', 'type', 'mode']).toUpperCase();
    const itemName = col(r, ['itemname', 'name', 'item', 'product', 'trayname']);
    const rawMetal = col(r, ['metal', 'metalcategory', 'purity', 'category']);
    const rawHuid = col(r, ['huid', 'huidcode', 'bis']);
    const rawQty = col(r, ['qty', 'quantity', 'piececount', 'pieces', 'pcs']);
    const rawGross = col(r, ['grossweight', 'grosswt', 'gross']);
    const rawStone = col(r, ['stoneweight', 'stonewt', 'stone']);
    const rawNet = col(r, ['netweight', 'netwt', 'net']);
    const rawMaking = col(r, ['makingcharge', 'making', 'makingvalue', 'mc']);
    const rawMakingType = col(r, ['makingtype', 'makingunit', 'mcunit']);
    const rawPurchaseCost = col(r, ['purchasecostrs', 'purchasecost', 'bookvalue', 'costprice', 'cost']);
    const designNote = col(r, ['designnote', 'note', 'description', 'remarks', 'size']);

    if (!itemName && !rawTag) continue;
    if (!itemName) {
      errors.push(`Row ${rowNum}: Missing ItemName (skipped).`);
      continue;
    }

    const stockType: StockType =
      rawType.includes('BULK') || rawType.includes('TRAY') || rawType.includes('BOX')
        ? 'BULK'
        : 'TAGGED';

    const tagCode =
      rawTag ||
      (stockType === 'BULK'
        ? `BOX-IMP-${String(i).padStart(3, '0')}`
        : `TAG-IMP-${String(i).padStart(3, '0')}`);

    if (seenTags.has(tagCode)) {
      errors.push(`Row ${rowNum}: Duplicate StockID "${tagCode}" in CSV (skipped).`);
      continue;
    }
    seenTags.add(tagCode);

    const { category, customName } = normalizeMetalCategory(rawMetal);
    const grossNum = round3(Math.max(0, parseFloat(rawGross) || 0));
    const stoneNum = round3(Math.max(0, parseFloat(rawStone) || 0));
    let netNum = round3(Math.max(0, parseFloat(rawNet) || 0));
    if (netNum <= 0 && grossNum > 0) {
      netNum = round3(Math.max(0, grossNum - stoneNum));
    }
    const finalGross = grossNum > 0 ? grossNum : netNum;

    const qtyNum = Math.max(
      0,
      Math.round(parseFloat(rawQty) || (stockType === 'TAGGED' ? 1 : 0))
    );

    if (finalGross <= 0 && netNum <= 0 && qtyNum <= 0) {
      errors.push(`Row ${rowNum} (${tagCode}): Weight and Qty are both 0 (skipped).`);
      continue;
    }

    const makingVal = Math.max(0, parseFloat(rawMaking) || 0);
    const makingUnit = normalizeMakingType(rawMakingType);
    const parsedCost = parseFloat(rawPurchaseCost.replace(/[₹,\s]/g, ''));
    const purchaseCostVal =
      Number.isFinite(parsedCost) && parsedCost > 0 ? round2(parsedCost) : undefined;
    const cleanHuid =
      stockType === 'TAGGED'
        ? rawHuid.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
        : '';

    const existing = existingByTag.get(tagCode);
    if (existing) {
      updateCount += 1;
    } else {
      newCount += 1;
    }

    items.push({
      id: existing?.id || `stk-imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      stockType,
      tagCode,
      itemName,
      metalCategory: category,
      customMetalName: customName,
      huidCode: cleanHuid,
      grossWeight: finalGross,
      stoneWeight: stockType === 'TAGGED' ? stoneNum : 0,
      stoneWeightUnit: 'gm',
      netWeight: netNum,
      pieceCount: stockType === 'TAGGED' ? 1 : qtyNum,
      makingChargeValue: makingVal,
      makingChargeUnit: makingUnit,
      purchaseCost: purchaseCostVal ?? existing?.purchaseCost,
      designNote,
      photoBase64: existing?.photoBase64,
      status: existing?.status || 'AVAILABLE',
      soldInvoiceNo: existing?.soldInvoiceNo,
      soldDate: existing?.soldDate,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    });
  }

  return { items, errors, newCount, updateCount };
}

export function downloadCustomersSampleCsv(): void {
  const headers = ['CustomerName', 'Mobile', 'Address', 'DOB', 'Anniversary'];
  const sampleRows = [
    ['Smt. Madhuri Banerjee', '9830123456', '24B Gariahat Road, Kolkata', '1986-05-14', '2012-11-26'],
    ['Sri Arindam Roy', '9433098765', 'Salt Lake Sector III, Kolkata', '1979-08-22', '2007-02-18'],
  ];
  const escapeCell = (val: string) =>
    val.includes(',') || val.includes('"') || val.includes('\n')
      ? `"${val.replace(/"/g, '""')}"`
      : val;

  const lines = [
    headers.join(','),
    ...sampleRows.map((r) => r.map(escapeCell).join(',')),
  ];
  triggerCsvDownload('Customer_Directory_Import_Template.csv', lines.join('\r\n'));
}

export interface ParsedCustomersImportResult {
  customers: Customer[];
  errors: string[];
  newCount: number;
  updateCount: number;
}

export function parseCustomersCsv(
  csvText: string,
  existingCustomers: Customer[],
  shopPrefix = 'NSM'
): ParsedCustomersImportResult {
  const rows = parseCsvText(csvText);
  if (rows.length < 2) {
    return {
      customers: [],
      errors: ['CSV file must have a header row and at least one customer row.'],
      newCount: 0,
      updateCount: 0,
    };
  }

  const headerMap = new Map<string, number>();
  rows[0].forEach((h, idx) => {
    headerMap.set(normalizeHeaderKey(h), idx);
  });

  const col = (row: string[], keys: string[]): string => {
    for (const k of keys) {
      const idx = headerMap.get(k);
      if (idx !== undefined && row[idx] !== undefined) {
        return row[idx].trim();
      }
    }
    return '';
  };

  const existingByKey = new Map<string, Customer>();
  const usedIds = new Set<string>();
  for (const c of existingCustomers) {
    const key = sanitizeIndianMobile(c.mobile) || c.name.trim().toLowerCase();
    if (key) existingByKey.set(key, c);
    if (c.customerId) usedIds.add(c.customerId);
  }

  const imported: Customer[] = [];
  const errors: string[] = [];
  const seenKeys = new Set<string>();
  let newCount = 0;
  let updateCount = 0;
  const todayIso = new Date().toISOString().slice(0, 10);

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNum = i + 1;

    const name = col(r, ['customername', 'name', 'fullname', 'customer', 'partyname']);
    const rawMobile = col(r, ['mobile', 'phone', 'mobileno', 'phonenumber', 'contact', 'whatsapp']);
    const address = col(r, ['address', 'addr', 'city', 'locality']);
    const dob = col(r, ['dob', 'dateofbirth', 'birthday', 'birthdate']);
    const anniversary = col(r, ['anniversary', 'weddinganniversary', 'anniv']);
    const pan = col(r, ['pan', 'panno', 'pancard']).toUpperCase();

    if (!name && !rawMobile) continue;
    if (!name) {
      errors.push(`Row ${rowNum}: Missing CustomerName (skipped).`);
      continue;
    }

    const cleanMobile = sanitizeIndianMobile(rawMobile) || rawMobile.trim();
    const key = cleanMobile || name.toLowerCase();
    if (seenKeys.has(key)) {
      errors.push(`Row ${rowNum}: Duplicate contact "${name}" in CSV (skipped).`);
      continue;
    }
    seenKeys.add(key);

    const existing = existingByKey.get(key);
    if (existing) {
      updateCount += 1;
      imported.push({
        ...existing,
        name: name || existing.name,
        mobile: cleanMobile || existing.mobile,
        address: address || existing.address,
        dob: dob || existing.dob,
        anniversary: anniversary || existing.anniversary,
        pan: pan || existing.pan,
      });
    } else {
      newCount += 1;
      const newId = generateCustomerId(existingCustomers, shopPrefix, usedIds);
      usedIds.add(newId);
      imported.push({
        customerId: newId,
        name,
        mobile: cleanMobile,
        address,
        pan: pan || '',
        aadhaar: '',
        dob: dob || '',
        anniversary: anniversary || '',
        totalBills: 0,
        totalSpent: 0,
        totalDue: 0,
        lastVisitDate: todayIso,
      });
    }
  }

  return { customers: imported, errors, newCount, updateCount };
}
