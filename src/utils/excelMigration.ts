import * as XLSX from 'xlsx';
import {
  BillItem,
  Customer,
  Invoice,
  MakingChargeUnit,
  MetalCategory,
  ShopSettings,
  StockItem,
  StockType,
  StoneWeightUnit,
} from '../types';
import {
  calculateInvoiceTotals,
  calculateOldExchange,
  convertStoneToGrams,
  formatDateIST,
  generateNextOpeningKhataNo,
  generateNextOrderNumber,
  getDefaultRateForCategory,
  getTodayIST,
  maskAadhaar,
  recalculateItem,
  round2,
  round3,
  sanitizeIndianMobile,
} from './calculations';

export type MigrationDatasetType = 'AUTO' | 'STOCK' | 'CUSTOMERS' | 'OPENING_DUE' | 'ORDERS';

export interface ParsedMigrationResult {
  stockItems: StockItem[];
  customers: Customer[];
  openingDueBills: Invoice[];
  orderBills: Invoice[];
  sheetsDetected: string[];
  warnings: string[];
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeDateCell(raw: unknown, fallbackIso: string): string {
  if (raw === null || raw === undefined || raw === '') return fallbackIso;

  // Excel serial date number (e.g. 45721)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const s = String(raw).trim();
  if (!s) return fallbackIso;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3].padStart(4, '0');
    return `${yr}-${month}-${day}`;
  }

  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return formatDateIST(dt);
  }
  return fallbackIso;
}

function normalizeMetal(raw: unknown): MetalCategory {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('22')) return 'Gold 22K';
  if (s.includes('18')) return 'Gold 18K';
  if (s.includes('14')) return 'Gold 14K';
  if (s.includes('9k') || s === '9' || s.includes('gold 9')) return 'Gold 9K';
  if (s.includes('925') || s.includes('sterling')) return 'Sterling Silver (925)';
  if (s.includes('silver') || s.includes('rupa')) return 'Silver';
  if (s.includes('diamond') || s.includes('stone') || s.includes('gem')) return 'Diamond/Stone';
  if (s.includes('gold') || s.includes('sona')) return 'Gold 22K';
  return 'Gold 22K';
}

function normalizeStoneUnit(raw: unknown): StoneWeightUnit {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('cent')) return 'cent';
  if (s.includes('carat') || s === 'ct') return 'carat';
  return 'gm';
}

function normalizeMakingType(raw: unknown): MakingChargeUnit {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('gm') || s.includes('gram') || s.includes('per') || s.includes('rs') || s.includes('₹')) {
    return 'per_gm';
  }
  return '%';
}

function normalizeStockType(raw: unknown): StockType {
  const s = String(raw ?? '').trim().toLowerCase();
  return s.includes('bulk') || s.includes('box') || s.includes('tray') ? 'BULK' : 'TAGGED';
}

function toNum(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  const cleaned = String(raw ?? '')
    .replace(/[₹,\s]/g, '')
    .trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function detectSheetKind(
  sheetName: string,
  headers: string[]
): Exclude<MigrationDatasetType, 'AUTO'> | null {
  const nameLower = sheetName.trim().toLowerCase();
  const headerSet = new Set(headers);

  // Header signature detection (most reliable for both Excel tabs and CSV files)
  if (
    headerSet.has('itemandkhatadescription') ||
    headerSet.has('puronokhatadate') ||
    headerSet.has('totalitemvaluers') ||
    headerSet.has('alreadypaidrs')
  ) {
    return 'OPENING_DUE';
  }
  if (
    headerSet.has('ordereditemdescription') ||
    headerSet.has('lockedratepergm') ||
    headerSet.has('estweightgm') ||
    (headerSet.has('orderno') && headerSet.has('deliverydate'))
  ) {
    return 'ORDERS';
  }
  if (
    headerSet.has('stockid') ||
    headerSet.has('grossweightgm') ||
    headerSet.has('netweightgm') ||
    headerSet.has('stocktype')
  ) {
    return 'STOCK';
  }
  if (headerSet.has('customername') && headerSet.has('mobile')) {
    return 'CUSTOMERS';
  }

  // Fallback by sheet tab name
  if (nameLower.includes('khata') || nameLower.includes('due') || nameLower.includes('baki')) {
    return 'OPENING_DUE';
  }
  if (nameLower.includes('order') || nameLower.includes('advance')) {
    return 'ORDERS';
  }
  if (nameLower.includes('stock') || nameLower.includes('inventory')) {
    return 'STOCK';
  }
  if (nameLower.includes('customer') || nameLower.includes('client') || nameLower.includes('phone')) {
    return 'CUSTOMERS';
  }
  return null;
}

function getField(rowObj: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    const val = rowObj[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return '';
}

export function downloadMasterMigrationExcelTemplate(): void {
  const wb = XLSX.utils.book_new();

  // Tab 1: Ready Stock
  const stockSheet = XLSX.utils.aoa_to_sheet([
    [
      'StockID',
      'StockType',
      'ItemName',
      'Metal',
      'HUID',
      'Qty',
      'GrossWeight_gm',
      'StoneWeight',
      'StoneUnit',
      'NetWeight_gm',
      'MakingCharge',
      'MakingType',
      'PurchaseCost_Rs',
      'DesignNote',
    ],
    [
      'NR-101',
      'TAGGED',
      'Gold Ladies Ring (Chur)',
      'Gold 22K',
      'AB12CD',
      1,
      4.25,
      0.15,
      'gm',
      4.1,
      12,
      '%',
      31200,
      'Size 14 Floral',
    ],
    [
      'BOX-18K-NP-01',
      'BULK',
      '18K Nosepin Tray',
      'Gold 18K',
      '',
      20,
      9.4,
      0,
      'gm',
      9.4,
      250,
      'per_gm',
      59500,
      'Mixed screw nosepins',
    ],
  ]);
  XLSX.utils.book_append_sheet(wb, stockSheet, 'Ready Stock');

  // Tab 2: Customers
  const custSheet = XLSX.utils.aoa_to_sheet([
    ['CustomerName', 'Mobile', 'Address', 'PAN', 'Aadhaar', 'DOB', 'Anniversary'],
    [
      'Ananya Banerjee',
      '9830123456',
      'Station Road, Baruipur',
      'ABCDE1234F',
      '4512 8901 2233',
      '1990-05-14',
      '2016-11-24',
    ],
  ]);
  XLSX.utils.book_append_sheet(wb, custSheet, 'Customers');

  // Tab 3: Purono Bakir Khata
  const khataSheet = XLSX.utils.aoa_to_sheet([
    [
      'PuronoKhataDate',
      'CustomerName',
      'Mobile',
      'Address',
      'Item_And_Khata_Description',
      'TotalItemValue_Rs',
      'AlreadyPaid_Rs',
    ],
    [
      '2025-10-18',
      'Ramesh Mondal',
      '9874011223',
      'Bazar Para, Sonarpur',
      'Kaner - 2 gram - 25,000 taka dam - 21,000 paid, due 4,000',
      25000,
      21000,
    ],
  ]);
  XLSX.utils.book_append_sheet(wb, khataSheet, 'Purono Bakir Khata');

  // Tab 4: Purono Advance Orders
  const ordersSheet = XLSX.utils.aoa_to_sheet([
    [
      'OrderNo',
      'OrderDate',
      'DeliveryDate',
      'CustomerName',
      'Mobile',
      'OrderedItemDescription',
      'Metal',
      'EstWeight_gm',
      'LockedRate_Per_Gm',
      'MakingPct',
      'AdvancePaid_Rs',
    ],
    [
      'ORD-2026-001',
      '2026-02-12',
      '2026-03-05',
      'Sujata Roy',
      '9831199887',
      'Bridal Bala Pair (Mayur Design, Size 2-4)',
      'Gold 22K',
      18.5,
      8650,
      11,
      50000,
    ],
  ]);
  XLSX.utils.book_append_sheet(wb, ordersSheet, 'Purono Advance Orders');

  XLSX.writeFile(wb, 'SwarnaLekha_Master_Migration_Template.xlsx');
}

export async function parseMigrationWorkbookFile(
  file: File,
  options: {
    targetDataset: MigrationDatasetType;
    existingBills: Invoice[];
    settings: ShopSettings;
  }
): Promise<ParsedMigrationResult> {
  const { targetDataset, existingBills, settings } = options;
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });

  const stockItems: StockItem[] = [];
  const customers: Customer[] = [];
  const openingDueBills: Invoice[] = [];
  const orderBills: Invoice[] = [];
  const sheetsDetected: string[] = [];
  const warnings: string[] = [];

  const todayIso = getTodayIST();
  const nowIso = new Date().toISOString();

  // Keep running bills pool so generated PK- / ORD- numbers stay strictly sequential
  const runningBills: Invoice[] = [...existingBills];

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;
    const rowsMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    if (rowsMatrix.length < 2) continue;

    const rawHeaders = (rowsMatrix[0] || []).map(normalizeHeader);
    const detected =
      targetDataset === 'AUTO' ? detectSheetKind(sheetName, rawHeaders) : targetDataset;

    if (!detected) {
      warnings.push(`Skipped sheet "${sheetName}" — could not match columns to Stock, Customers, Khata, or Orders.`);
      continue;
    }

    sheetsDetected.push(`${sheetName} → ${detected}`);

    for (let rIdx = 1; rIdx < rowsMatrix.length; rIdx++) {
      const rowArr = rowsMatrix[rIdx] || [];
      const rowObj: Record<string, unknown> = {};
      rawHeaders.forEach((h, cIdx) => {
        if (h) rowObj[h] = rowArr[cIdx] ?? '';
      });

      const isAllBlank = Object.values(rowObj).every((v) => String(v ?? '').trim() === '');
      if (isAllBlank) continue;

      if (detected === 'STOCK') {
        const itemName = String(getField(rowObj, 'itemname', 'name', 'item', 'ornament')).trim();
        if (!itemName) {
          warnings.push(`[${sheetName} Row ${rIdx + 1}] Skipped stock row with missing ItemName.`);
          continue;
        }
        const stockType = normalizeStockType(getField(rowObj, 'stocktype', 'type'));
        const tagCodeRaw = String(getField(rowObj, 'stockid', 'tagcode', 'tag', 'code')).trim().toUpperCase();
        const tagCode =
          tagCodeRaw ||
          `${stockType === 'BULK' ? 'BOX' : 'TAG'}-${String(stockItems.length + 1).padStart(3, '0')}`;
        const metalCategory = normalizeMetal(getField(rowObj, 'metal', 'metalcategory', 'purity'));
        const huidCode = String(getField(rowObj, 'huid', 'huidcode'))
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 6);
        const qtyRaw = Math.max(1, Math.round(toNum(getField(rowObj, 'qty', 'piececount', 'pieces'), 1)));
        const stoneUnit = normalizeStoneUnit(getField(rowObj, 'stoneunit', 'stoneweightunit'));
        const stoneWeight = round3(Math.max(0, toNum(getField(rowObj, 'stoneweight', 'stonewt'), 0)));
        const grossInput = round3(
          Math.max(0, toNum(getField(rowObj, 'grossweightgm', 'grossweight', 'grosswt', 'gross'), 0))
        );
        const netInput = round3(
          Math.max(0, toNum(getField(rowObj, 'netweightgm', 'netweight', 'netwt', 'net'), 0))
        );
        const stoneGrams = convertStoneToGrams(stoneWeight, stoneUnit);
        const grossWeight = grossInput > 0 ? grossInput : round3(netInput + stoneGrams);
        const netWeight = netInput > 0 ? netInput : round3(Math.max(0, grossWeight - stoneGrams));
        const makingChargeValue = Math.max(
          0,
          toNum(getField(rowObj, 'makingcharge', 'making', 'makingpct'), 10)
        );
        const makingChargeUnit = normalizeMakingType(
          getField(rowObj, 'makingtype', 'makingchargeunit', 'makingunit')
        );
        const purchaseCostRaw = toNum(
          getField(rowObj, 'purchasecostrs', 'purchasecost', 'bookvalue', 'costprice', 'cost'),
          0
        );
        const designNote = String(getField(rowObj, 'designnote', 'note', 'remarks')).trim();

        stockItems.push({
          id: `stk-mig-${Date.now()}-${rIdx}-${Math.random().toString(36).slice(2, 5)}`,
          stockType,
          tagCode,
          itemName,
          metalCategory,
          huidCode,
          grossWeight,
          stoneWeight,
          stoneWeightUnit: stoneUnit,
          netWeight,
          pieceCount: stockType === 'TAGGED' ? 1 : qtyRaw,
          makingChargeValue,
          makingChargeUnit,
          purchaseCost: purchaseCostRaw > 0 ? round2(purchaseCostRaw) : undefined,
          designNote,
          status: 'AVAILABLE',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else if (detected === 'CUSTOMERS') {
        const name = String(getField(rowObj, 'customername', 'name', 'fullname')).trim();
        const mobileRaw = String(getField(rowObj, 'mobile', 'mobilenumber', 'phone', 'contact')).trim();
        const mobile = sanitizeIndianMobile(mobileRaw);
        if (!name && !mobile) continue;
        customers.push({
          customerId: '',
          name: name || `Customer ${mobile}`,
          mobile: mobile || mobileRaw,
          address: String(getField(rowObj, 'address', 'city', 'location')).trim(),
          pan: String(getField(rowObj, 'pan', 'pannumber')).trim().toUpperCase(),
          aadhaar: maskAadhaar(String(getField(rowObj, 'aadhaar', 'aadhar', 'aadhaarnumber')).trim()),
          dob: normalizeDateCell(getField(rowObj, 'dob', 'dateofbirth', 'birthday'), ''),
          anniversary: normalizeDateCell(getField(rowObj, 'anniversary', 'anniversarydate'), ''),
          totalBills: 0,
          totalSpent: 0,
          totalDue: 0,
          lastVisitDate: todayIso,
        });
      } else if (detected === 'OPENING_DUE') {
        const customerName = String(getField(rowObj, 'customername', 'name')).trim();
        const mobileRaw = String(getField(rowObj, 'mobile', 'phone')).trim();
        const description = String(
          getField(
            rowObj,
            'itemandkhatadescription',
            'description',
            'itemdescription',
            'khatadescription',
            'details'
          )
        ).trim();
        const totalValue = Math.round(
          Math.max(0, toNum(getField(rowObj, 'totalitemvaluers', 'totalvalue', 'grandtotal', 'total'), 0))
        );
        const alreadyPaid = round2(
          Math.max(0, toNum(getField(rowObj, 'alreadypaidrs', 'alreadypaid', 'paid', 'paidamount'), 0))
        );
        if (!customerName && !description) continue;
        if (totalValue <= 0) {
          warnings.push(`[${sheetName} Row ${rIdx + 1}] Skipped Purono Khata row with 0 TotalItemValue.`);
          continue;
        }
        const khataDate = normalizeDateCell(
          getField(rowObj, 'puronokhatadate', 'date', 'khatadate'),
          todayIso
        );
        const invoiceNumber = generateNextOpeningKhataNo(runningBills);
        const descText = description || 'Purono Bakir Khata Balance';
        const openingItem: BillItem = {
          id: `opening-${Date.now()}-${rIdx}`,
          itemName: descText,
          name: descText,
          metalCategory: 'Custom Metal',
          metal: 'Opening Khata',
          customMetalName: 'Opening Khata',
          huidCode: '',
          grossWeight: 0,
          stoneWeight: 0,
          stoneWeightUnit: 'gm',
          netWeight: 0,
          metalRate: 0,
          makingChargeValue: 0,
          makingChargeUnit: '%',
          makingChargeAmount: 0,
          makingAmount: 0,
          metalValue: 0,
          stoneValue: 0,
          hallmarkCharge: 0,
          rowTotal: totalValue,
        };
        const oldExchange = calculateOldExchange({ grossWeight: 0, purityPercent: 91.6, ratePerGm: 0 });
        const totals = calculateInvoiceTotals(
          [openingItem],
          oldExchange,
          0,
          'OPENING_DUE',
          alreadyPaid
        );
        const openingInv: Invoice = {
          id: `inv-pk-${Date.now()}-${rIdx}`,
          invoiceNumber,
          date: khataDate,
          billMode: 'OPENING_DUE',
          billType: 'OPENING_DUE',
          itemsSummary: descText,
          customerName: customerName || 'Walk-in Customer',
          customerMobile: sanitizeIndianMobile(mobileRaw) || mobileRaw,
          customerAddress: String(getField(rowObj, 'address', 'city')).trim(),
          items: [openingItem],
          oldExchange,
          discount: 0,
          paymentMode: 'Cash',
          splitPayments: [{ id: 'split-1', mode: 'Cash', amount: alreadyPaid }],
          amountPaid: alreadyPaid,
          paymentHistory:
            alreadyPaid > 0
              ? [
                  {
                    id: `pay-init-${invoiceNumber}-1`,
                    date: khataDate,
                    amount: alreadyPaid,
                    mode: 'Cash',
                    note: 'Already Paid (Purono Khata Migration)',
                  },
                ]
              : [],
          ...totals,
          status: 'ACTIVE',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        openingDueBills.push(openingInv);
        runningBills.push(openingInv);
      } else if (detected === 'ORDERS') {
        const customerName = String(getField(rowObj, 'customername', 'name')).trim();
        const mobileRaw = String(getField(rowObj, 'mobile', 'phone')).trim();
        const itemDesc = String(
          getField(rowObj, 'ordereditemdescription', 'itemname', 'description', 'item')
        ).trim();
        if (!customerName && !itemDesc) continue;

        const orderNoRaw = String(getField(rowObj, 'orderno', 'invoiceno', 'ordernumber')).trim();
        const orderNo = orderNoRaw || generateNextOrderNumber(runningBills);
        const orderDate = normalizeDateCell(getField(rowObj, 'orderdate', 'date'), todayIso);
        const deliveryDate = normalizeDateCell(
          getField(rowObj, 'deliverydate', 'expecteddeliverydate'),
          ''
        );
        const metalCategory = normalizeMetal(getField(rowObj, 'metal', 'metalcategory'));
        const estWeight = round3(
          Math.max(0, toNum(getField(rowObj, 'estweightgm', 'estweight', 'weight', 'netweight'), 0))
        );
        const lockedRate = Math.max(
          0,
          toNum(
            getField(rowObj, 'lockedratepergm', 'lockedrate', 'rate', 'metalrate'),
            getDefaultRateForCategory(metalCategory, settings)
          )
        );
        const makingPct = Math.max(
          0,
          toNum(getField(rowObj, 'makingpct', 'makingcharge', 'making'), 10)
        );
        const advancePaid = round2(
          Math.max(0, toNum(getField(rowObj, 'advancepaidrs', 'advancepaid', 'advance', 'paid'), 0))
        );

        const orderItem = recalculateItem({
          id: `ord-item-${Date.now()}-${rIdx}`,
          itemName: itemDesc || 'Custom Order Ornament',
          metalCategory,
          huidCode: '',
          grossWeight: estWeight,
          stoneWeight: 0,
          stoneWeightUnit: 'gm',
          netWeight: estWeight,
          metalRate: lockedRate,
          lockedRatePerGm: lockedRate,
          bookedWeightGm: estWeight,
          makingChargeValue: makingPct,
          makingChargeUnit: '%',
          makingChargeAmount: 0,
          metalValue: 0,
          stoneValue: 0,
          hallmarkCharge: 0,
          rowTotal: 0,
        });
        const oldExchange = calculateOldExchange({ grossWeight: 0, purityPercent: 91.6, ratePerGm: 0 });
        const totals = calculateInvoiceTotals([orderItem], oldExchange, 0, 'ORDER', advancePaid);

        const orderInv: Invoice = {
          id: `inv-ord-${Date.now()}-${rIdx}`,
          invoiceNumber: orderNo,
          date: orderDate,
          expectedDeliveryDate: deliveryDate || undefined,
          billMode: 'ORDER',
          billType: 'ORDER',
          rateLocked: true,
          rateLockedDate: orderDate,
          itemsSummary: itemDesc,
          customerName: customerName || 'Walk-in Customer',
          customerMobile: sanitizeIndianMobile(mobileRaw) || mobileRaw,
          customerAddress: String(getField(rowObj, 'address', 'city')).trim(),
          items: [orderItem],
          oldExchange,
          discount: 0,
          paymentMode: 'Cash',
          splitPayments: [{ id: 'split-1', mode: 'Cash', amount: advancePaid }],
          amountPaid: advancePaid,
          paymentHistory:
            advancePaid > 0
              ? [
                  {
                    id: `pay-init-${orderNo}-1`,
                    date: orderDate,
                    amount: advancePaid,
                    mode: 'Cash',
                    note: `Advance Paid at Order Booking (${orderNo})`,
                  },
                ]
              : [],
          ...totals,
          status: 'ACTIVE',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        orderBills.push(orderInv);
        runningBills.push(orderInv);
      }
    }
  }

  return {
    stockItems,
    customers,
    openingDueBills,
    orderBills,
    sheetsDetected,
    warnings,
  };
}
