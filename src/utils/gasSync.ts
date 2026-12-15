import {
  AppUser,
  BondhokiLoan,
  CashOutflowEntry,
  Customer,
  Invoice,
  KarigorEntry,
  RateHistoryEntry,
  ShopSettings,
  StockItem,
  SwarnaSanchayScheme,
} from '../types';
import { DEFAULT_GAS_WEB_APP_URL, getStoredGasUrl, sanitizeGasUrl } from './storage';

export interface GasGetAllResponse {
  status: 'ok' | 'error';
  message?: string;
  bills?: Invoice[];
  invoices?: Invoice[];
  customers?: Customer[];
  loans?: BondhokiLoan[];
  schemes?: SwarnaSanchayScheme[];
  users?: AppUser[];
  stock?: StockItem[];
  rateHistory?: RateHistoryEntry[];
  karigorLedger?: KarigorEntry[];
  expenses?: CashOutflowEntry[];
  settings?: Partial<ShopSettings>;
}

export interface GasTestResult {
  ok: boolean;
  missingUrl?: boolean;
  statusCode?: number;
  urlTested: string;
  rawText?: string;
  message: string;
}

export async function testGasGetAllData(url: string): Promise<GasTestResult> {
  const cleanUrl = sanitizeGasUrl(url) || sanitizeGasUrl(getStoredGasUrl()) || DEFAULT_GAS_WEB_APP_URL;
  if (!cleanUrl) {
    return {
      ok: false,
      missingUrl: true,
      urlTested: '',
      message: 'Please paste your Google Apps Script /exec URL in Settings first!',
    };
  }

  const separator = cleanUrl.includes('?') ? '&' : '?';
  const testUrl = `${cleanUrl}${separator}action=getAllData`;

  try {
    const res = await fetch(testUrl, { method: 'GET' });
    const rawText = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        urlTested: testUrl,
        rawText,
        message: `HTTP ${res.status} returned from Google Apps Script.`,
      };
    }

    try {
      const parsed = JSON.parse(rawText);
      const formatted = JSON.stringify(parsed, null, 2);
      return {
        ok: parsed.status !== 'error',
        statusCode: res.status,
        urlTested: testUrl,
        rawText: formatted,
        message:
          parsed.status === 'error'
            ? parsed.message || 'Script returned an error payload.'
            : 'Connection verified! Exact response from ?action=getAllData received below.',
      };
    } catch {
      return {
        ok: true,
        statusCode: res.status,
        urlTested: testUrl,
        rawText,
        message: `Endpoint responded (HTTP ${res.status}).`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      urlTested: testUrl,
      message:
        err instanceof Error
          ? `Fetch error: ${err.message}. You can also open the URL directly below to verify.`
          : 'Could not reach Google Apps Script URL.',
    };
  }
}

export async function fetchAllFromGas(url: string): Promise<GasGetAllResponse> {
  const cleanUrl = sanitizeGasUrl(url) || sanitizeGasUrl(getStoredGasUrl()) || DEFAULT_GAS_WEB_APP_URL;
  if (!cleanUrl) {
    return {
      status: 'error',
      message: 'Please paste your Google Apps Script /exec URL in Settings first!',
    };
  }
  try {
    const separator = cleanUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${cleanUrl}${separator}action=getAllData`, {
      method: 'GET',
      cache: 'no-store',
    });
    const rawText = await res.text();
    if (!res.ok) {
      const detail = res.statusText ? ` ${res.statusText}` : '';
      return {
        status: 'error',
        message: `HTTP ${res.status}${detail} from Google Apps Script /exec URL`,
      };
    }

    try {
      const data = JSON.parse(rawText) as GasGetAllResponse;
      if (!data || typeof data !== 'object') {
        return {
          status: 'error',
          message: 'Unexpected empty JSON payload from Google Apps Script.',
        };
      }
      return data;
    } catch {
      const trimmed = rawText.trim();
      if (trimmed.startsWith('<')) {
        return {
          status: 'error',
          message: `HTTP ${res.status}: Apps Script returned HTML instead of JSON (check /exec URL and set Web App access to "Anyone").`,
        };
      }
      return {
        status: 'error',
        message: `Invalid JSON response from Apps Script (HTTP ${res.status}).`,
      };
    }
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error
          ? `Network error: ${err.message}`
          : 'Network error reaching Google Apps Script /exec URL.',
    };
  }
}

export async function postToGas(
  url: string,
  body: Record<string, unknown>
): Promise<{ ok: boolean; missingUrl?: boolean; message: string }> {
  const cleanUrl = sanitizeGasUrl(url) || sanitizeGasUrl(getStoredGasUrl()) || DEFAULT_GAS_WEB_APP_URL;
  if (!cleanUrl) {
    return {
      ok: false,
      missingUrl: true,
      message: 'Please paste your Google Apps Script /exec URL in Settings first!',
    };
  }

  try {
    await fetch(cleanUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(body),
    });
    return {
      ok: true,
      message: 'Sent to Google Sheet! Please check your Sheet tab.',
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Saved locally, but Google Sheet POST failed: ${err.message}`
          : 'Saved locally, but Google Sheet POST failed.',
    };
  }
}

export const GAS_TEMPLATE_CODE = `// Paste into Extensions -> Apps Script in your Google Sheet
// Deploy -> New deployment -> Web app (Execute as: Me, Access: Anyone)

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'getAllData';
  if (action === 'ping') {
    return jsonResponse({ status: 'ok', message: 'SwarnaLekha Sheet Connected!' });
  }
  if (action === 'getAllData' || action === 'getAll') {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var bills = readJsonSheet(ss, 'Bills');
    return jsonResponse({
      status: 'ok',
      bills: bills,
      invoices: bills,
      customers: readJsonSheet(ss, 'Customers'),
      loans: readJsonSheet(ss, 'BondhokiLoans'),
      schemes: readJsonSheet(ss, 'SwarnaSanchay'),
      users: readJsonSheet(ss, 'Users'),
      stock: readJsonSheet(ss, 'ReadyStock'),
      rateHistory: readJsonSheet(ss, 'RateHistory'),
      karigorLedger: readJsonSheet(ss, 'KarigorLedger'),
      expenses: readJsonSheet(ss, 'CashOutflows'),
      settings: readSettingsSheet(ss)
    });
  }
  return jsonResponse({ status: 'error', message: 'Unknown GET action: ' + action });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = body.action;

    if (action === 'saveInvoice' || action === 'saveBill' || action === 'updateBill') {
      var invoice = body.invoice || (body.payload && body.payload.bill);
      var customers = body.customers || (body.payload && body.payload.customers);
      var origNo = body.originalInvoiceNo || (invoice && invoice.invoiceNumber);
      if (invoice) upsertBill(ss, invoice, origNo);
      if (customers) syncCustomers(ss, customers);
      return jsonResponse({ status: 'ok', message: 'Invoice saved to Sheet.' });
    }
    if (action === 'recordDuePayment') {
      var dueSheet = getOrCreateSheet(ss, 'DuePayments', [
        'Date', 'InvoiceNo', 'AmountReceived', 'PaymentMode', 'RemainingBalance', 'RecordedAt'
      ]);
      var invNo = body.invoiceNo || (body.invoice && body.invoice.invoiceNumber);
      var amt = Number(body.amountPaid) || 0;
      var mode = body.paymentMode || 'Cash';
      var payDate = body.date || '';
      var remBal = body.invoice ? Number(body.invoice.balanceDue) || 0 : 0;
      dueSheet.appendRow([payDate, invNo, amt, mode, remBal, new Date().toISOString()]);
      if (body.invoice) upsertBill(ss, body.invoice, invNo);
      if (body.customers) syncCustomers(ss, body.customers);
      return jsonResponse({ status: 'ok', message: 'Due payment recorded in Sheet.' });
    }
    if (action === 'updatePaymentHistory') {
      var invNoHist = body.invoiceNo || (body.invoice && body.invoice.invoiceNumber);
      if (body.invoice) upsertBill(ss, body.invoice, invNoHist);
      if (body.customers) syncCustomers(ss, body.customers);
      return jsonResponse({ status: 'ok', message: 'Payment history updated in Sheet.' });
    }
    if (action === 'saveLoan') {
      var loan = body.loan;
      if (loan) upsertLoan(ss, loan);
      return jsonResponse({ status: 'ok', message: 'Bondhoki loan saved to Sheet.' });
    }
    if (action === 'saveScheme') {
      var scheme = body.scheme;
      if (scheme) upsertScheme(ss, scheme);
      return jsonResponse({ status: 'ok', message: 'Swarna Sanchay scheme saved to Sheet.' });
    }
    if (action === 'saveUsers') {
      var usersList = body.users || [];
      syncUsersSheet(ss, usersList);
      return jsonResponse({ status: 'ok', message: 'Users synced to Sheet.' });
    }
    if (action === 'deleteBill') {
      var invNoDel = body.invoiceNumber || (body.payload && body.payload.invoiceNumber);
      var custs = body.customers || (body.payload && body.payload.customers);
      if (invNoDel) deleteBillRow(ss, invNoDel);
      if (custs) syncCustomers(ss, custs);
      return jsonResponse({ status: 'ok', message: 'Bill removed from Sheet.' });
    }
    if (action === 'saveDailyRate') {
      var rateEntry = body.rateEntry;
      if (rateEntry) upsertRateHistory(ss, rateEntry);
      if (body.settings) saveSettingsSheet(ss, body.settings);
      return jsonResponse({ status: 'ok', message: 'Daily rate logged to RateHistory tab.' });
    }
    if (action === 'saveStock') {
      var stockItem = body.stockItem;
      if (stockItem) upsertStockItem(ss, stockItem);
      return jsonResponse({ status: 'ok', message: 'Ready stock item synced to Sheet.' });
    }
    if (action === 'bulkSaveStock') {
      var stockList = body.stockItems || [];
      for (var sIdx = 0; sIdx < stockList.length; sIdx++) {
        if (stockList[sIdx]) upsertStockItem(ss, stockList[sIdx]);
      }
      return jsonResponse({ status: 'ok', message: 'Bulk stock items synced to Sheet.' });
    }
    if (action === 'saveCustomers') {
      var custList = body.customers || [];
      syncCustomers(ss, custList);
      return jsonResponse({ status: 'ok', message: 'Customer directory synced to Sheet.' });
    }
    if (action === 'deleteStock') {
      var stockId = body.stockId;
      if (stockId) deleteStockRow(ss, stockId);
      return jsonResponse({ status: 'ok', message: 'Stock item deleted from Sheet.' });
    }
    if (action === 'saveKarigor') {
      var karigorEntry = body.karigorEntry;
      if (karigorEntry) upsertKarigorEntry(ss, karigorEntry);
      return jsonResponse({ status: 'ok', message: 'Karigor gold ledger entry synced to Sheet.' });
    }
    if (action === 'deleteKarigor') {
      var karigorId = body.karigorId;
      if (karigorId) deleteKarigorRow(ss, karigorId);
      return jsonResponse({ status: 'ok', message: 'Karigor entry deleted from Sheet.' });
    }
    if (action === 'saveExpense') {
      var expenseEntry = body.expense || body.entry;
      if (expenseEntry) upsertCashOutflow(ss, expenseEntry);
      return jsonResponse({ status: 'ok', message: 'Cash outflow saved to Sheet.' });
    }
    if (action === 'deleteExpense') {
      var expenseId = body.expenseId;
      if (expenseId) deleteCashOutflowRow(ss, expenseId);
      return jsonResponse({ status: 'ok', message: 'Cash outflow deleted from Sheet.' });
    }
    if (action === 'saveSettings') {
      var settingsObj = body.settings || body.payload || {};
      saveSettingsSheet(ss, settingsObj);
      return jsonResponse({ status: 'ok', message: 'Settings synced to Sheet.' });
    }
    if (action === 'resetAllData') {
      clearTransactionalTabs(ss);
      return jsonResponse({ status: 'ok', message: 'All transactional tabs wiped cleanly (Settings & Users preserved).' });
    }
    return jsonResponse({ status: 'error', message: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse({ status: 'error', message: err.toString() });
  }
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length) sheet.appendRow(headers);
  }
  return sheet;
}

function upsertBill(ss, bill, originalInvoiceNo) {
  var sheet = getOrCreateSheet(ss, 'Bills', [
    'InvoiceNo', 'Date', 'BillMode', 'CustomerID', 'CustomerName', 'Mobile', 'GrandTotal', 'BalanceDue', 'UpdatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    bill.invoiceNumber, bill.date, bill.billMode, bill.customerId || '', bill.customerName,
    bill.customerMobile, bill.grandTotal, bill.balanceDue, bill.updatedAt, JSON.stringify(bill)
  ];
  for (var i = 1; i < rows.length; i++) {
    var existingNo = String(rows[i][0]);
    if (existingNo === String(originalInvoiceNo || bill.invoiceNumber) || existingNo === String(bill.invoiceNumber)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function deleteBillRow(ss, invoiceNumber) {
  var sheet = ss.getSheetByName('Bills');
  if (!sheet) return;
  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(invoiceNumber)) {
      sheet.deleteRow(i + 1);
    }
  }
}

function upsertLoan(ss, loan) {
  var sheet = getOrCreateSheet(ss, 'BondhokiLoans', [
    'TicketNo', 'LoanDate', 'DueDate', 'CustomerName', 'Mobile', 'KYC_ID', 'Metal', 'NetWt', 'Principal', 'RatePct', 'InterestPaid', 'PrincipalRepaid', 'Status', 'UpdatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    loan.ticketNo, loan.loanDate, loan.dueDate, loan.customerName, loan.customerMobile,
    loan.kycId, loan.metal, loan.netWeight, loan.principalAmount, loan.monthlyInterestRate,
    loan.interestPaid, loan.principalRepaid, loan.status, loan.updatedAt, JSON.stringify(loan)
  ];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(loan.ticketNo)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function upsertScheme(ss, scheme) {
  var sheet = getOrCreateSheet(ss, 'SwarnaSanchay', [
    'SchemeNo', 'StartDate', 'CustomerName', 'Mobile', 'Duration', 'MonthlyAmt', 'BonusAmt', 'MaturityVal', 'Status', 'UpdatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    scheme.schemeNo, scheme.startDate, scheme.customerName, scheme.customerMobile,
    scheme.durationMonths, scheme.monthlyInstallment, scheme.shopBonusAmount,
    scheme.maturityValue, scheme.status, scheme.updatedAt, JSON.stringify(scheme)
  ];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(scheme.schemeNo)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function syncUsersSheet(ss, users) {
  var sheet = getOrCreateSheet(ss, 'Users', [
    'UserID', 'Username', 'Password', 'FullName', 'Role', 'CreatedAt', 'RawJSON'
  ]);
  sheet.clearContents();
  sheet.appendRow(['UserID', 'Username', 'Password', 'FullName', 'Role', 'CreatedAt', 'RawJSON']);
  users.forEach(function(u) {
    sheet.appendRow([
      u.id, u.username, u.password, u.fullName, u.role, u.createdAt || '', JSON.stringify(u)
    ]);
  });
}

function syncCustomers(ss, customers) {
  var sheet = getOrCreateSheet(ss, 'Customers', [
    'CustomerID', 'Name', 'Mobile', 'Address', 'PAN', 'Aadhaar', 'DOB', 'Anniversary', 'TotalBills', 'TotalSpent', 'TotalDue', 'LastVisitDate', 'RawJSON'
  ]);
  sheet.clearContents();
  sheet.appendRow(['CustomerID', 'Name', 'Mobile', 'Address', 'PAN', 'Aadhaar', 'DOB', 'Anniversary', 'TotalBills', 'TotalSpent', 'TotalDue', 'LastVisitDate', 'RawJSON']);
  customers.forEach(function(c) {
    sheet.appendRow([
      c.customerId, c.name, c.mobile, c.address, c.pan || '', c.aadhaar || '',
      c.dob || '', c.anniversary || '', c.totalBills, c.totalSpent, c.totalDue || 0, c.lastVisitDate, JSON.stringify(c)
    ]);
  });
}

function upsertRateHistory(ss, entry) {
  var sheet = getOrCreateSheet(ss, 'RateHistory', [
    'Date', 'Rate24K', 'Rate22K', 'Rate18K', 'Rate14K', 'Rate9K', 'RateSilver', 'RateSilver925', 'UpdatedBy', 'UpdatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    entry.date, entry.rate24k || 0, entry.rate22k || 0, entry.rate18k || 0, entry.rate14k || 0, entry.rate9k || 0,
    entry.rateSilver || 0, entry.rateSilver925 || 0,
    entry.updatedBy || 'Admin', entry.updatedAt || new Date().toISOString(), JSON.stringify(entry)
  ];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(entry.date)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function upsertStockItem(ss, item) {
  var sheet = getOrCreateSheet(ss, 'ReadyStock', [
    'StockID', 'StockType', 'TagCode', 'ItemName', 'Metal', 'HUID', 'NetWt', 'PieceCount', 'Status', 'UpdatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    item.id, item.stockType, item.tagCode, item.itemName, item.metalCategory,
    item.huidCode || '', item.netWeight, item.pieceCount, item.status, item.updatedAt || '', JSON.stringify(item)
  ];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(item.id)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function deleteStockRow(ss, stockId) {
  var sheet = ss.getSheetByName('ReadyStock');
  if (!sheet) return;
  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(stockId)) {
      sheet.deleteRow(i + 1);
    }
  }
}

function upsertKarigorEntry(ss, entry) {
  var sheet = getOrCreateSheet(ss, 'KarigorLedger', [
    'EntryID', 'Date', 'KarigorName', 'OrderRef', 'Metal', 'GoldIssuedGm', 'OrnamentReceivedGm', 'WastageLossGm', 'Status', 'UpdatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    entry.id, entry.date, entry.karigorName, entry.orderRef || '', entry.metal,
    entry.goldIssuedGm || 0, entry.ornamentReceivedGm || 0, entry.wastageLossGm || 0,
    entry.status || 'IN_PROGRESS', entry.updatedAt || '', JSON.stringify(entry)
  ];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(entry.id)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function deleteKarigorRow(ss, karigorId) {
  var sheet = ss.getSheetByName('KarigorLedger');
  if (!sheet) return;
  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(karigorId)) {
      sheet.deleteRow(i + 1);
    }
  }
}

function upsertCashOutflow(ss, entry) {
  var sheet = getOrCreateSheet(ss, 'CashOutflows', [
    'ExpenseID', 'Date', 'Category', 'Amount', 'PaymentMode', 'Description', 'ReferenceNo', 'RecordedBy', 'CreatedAt', 'RawJSON'
  ]);
  var rows = sheet.getDataRange().getValues();
  var rowData = [
    entry.id, entry.date, entry.category, entry.amount || 0, entry.paymentMode || 'Cash',
    entry.description || '', entry.referenceNo || '', entry.recordedBy || 'Admin',
    entry.createdAt || new Date().toISOString(), JSON.stringify(entry)
  ];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(entry.id)) {
      sheet.getRange(i + 1, 1, 1, rowData.length).setValues([rowData]);
      return;
    }
  }
  sheet.appendRow(rowData);
}

function deleteCashOutflowRow(ss, expenseId) {
  var sheet = ss.getSheetByName('CashOutflows');
  if (!sheet) return;
  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(expenseId)) {
      sheet.deleteRow(i + 1);
    }
  }
}

function readJsonSheet(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return [];
  var rows = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    var raw = rows[i][rows[i].length - 1];
    if (raw) { try { out.push(JSON.parse(raw)); } catch (err) {} }
  }
  return out;
}

function clearTransactionalTabs(ss) {
  var tabs = [
    'Bills',
    'Customers',
    'DuePayments',
    'ReadyStock',
    'BondhokiLoans',
    'SwarnaSanchay',
    'CashOutflows',
    'RateHistory',
    'KarigorLedger'
  ];
  tabs.forEach(function(tabName) {
    var sheet = ss.getSheetByName(tabName);
    if (sheet && sheet.getLastRow() > 1) {
      sheet.deleteRows(2, sheet.getLastRow() - 1);
    }
  });
}

function saveSettingsSheet(ss, settings) {
  var sheet = getOrCreateSheet(ss, 'Settings', ['Key', 'Value']);
  sheet.clearContents();
  sheet.appendRow(['Key', 'Value']);
  var serialized = JSON.stringify(settings);
  sheet.appendRow(['SHOP_SETTINGS_JSON', serialized]);
  sheet.appendRow(['shopSettings', serialized]);
}

function readSettingsSheet(ss) {
  var sheet = ss.getSheetByName('Settings');
  if (!sheet) return {};
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if ((rows[i][0] === 'SHOP_SETTINGS_JSON' || rows[i][0] === 'shopSettings') && rows[i][1]) {
      try { return JSON.parse(rows[i][1]); } catch (err) {}
    }
  }
  return {};
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}`;
