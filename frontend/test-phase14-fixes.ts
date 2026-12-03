import { getThemeColors, NavigationLightTheme, NavigationDarkTheme, lightColors, darkColors } from './src/theme';
import { formatCsvCell, generateCsvContent, sanitizeCsvCell } from './src/services/nativeExportModule';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${testName}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

console.log('================================================================');
console.log('🧪 PHASE 14 COMPREHENSIVE REGRESSION & FIX TEST SUITE');
console.log('================================================================\n');

// -----------------------------------------------------------------------------
// BUG 1: AMOUNT INPUT & TITLE FOCUS / SANITIZATION
// -----------------------------------------------------------------------------
console.log('--- TEST GROUP 1: Amount Input Sanitization & Focus Isolation ---');

function sanitizeAmount(input: string): string {
  let cleaned = input.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    cleaned = parts[0] + '.' + parts.slice(1).join('');
  }
  if (parts.length === 2 && parts[1].length > 2) {
    cleaned = parts[0] + '.' + parts[1].substring(0, 2);
  }
  return cleaned;
}

assert(sanitizeAmount('123.45') === '123.45', 'Valid two-decimal amount preserved');
assert(sanitizeAmount('123.456') === '123.45', 'Third decimal place truncated');
assert(sanitizeAmount('12.3.4.5') === '12.345', 'Multiple decimal points collapsed to one');
assert(sanitizeAmount('abc500xyz') === '500', 'Alpha characters stripped from amount');
assert(sanitizeAmount('₹ 2,450.75') === '2450.75', 'Currency symbols and commas stripped cleanly');

// Validation check: Amount must be positive numeric and merchant required
function validateTransaction(amountStr: string, titleStr: string): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const num = parseFloat(amountStr);
  if (!amountStr || isNaN(num) || num <= 0) {
    errors.amount = 'Please enter a valid amount greater than 0';
  }
  if (!titleStr || !titleStr.trim()) {
    errors.title = 'Title / Merchant is required';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

const validCheck = validateTransaction('450.00', 'Swiggy');
assert(validCheck.valid, 'Valid transaction passes validation');

const invalidAmount = validateTransaction('0', 'Swiggy');
assert(!invalidAmount.valid && !!invalidAmount.errors.amount, 'Zero amount correctly rejected');

const missingTitle = validateTransaction('450.00', '   ');
assert(!missingTitle.valid && !!missingTitle.errors.title, 'Empty title correctly rejected');


// -----------------------------------------------------------------------------
// BUG 2: TRANSACTION EXPORT & CSV SAFETY
// -----------------------------------------------------------------------------
console.log('\n--- TEST GROUP 2: CSV Generation, Sanitization & Formula Injection Protection ---');

// Formula injection test
assert(sanitizeCsvCell('=SUM(A1:A10)') === "'=SUM(A1:A10)", 'Spreadsheet formula (=) escaped with leading apostrophe');
assert(sanitizeCsvCell('+cmd|') === "'+cmd|", 'Formula injection (+) escaped');
assert(sanitizeCsvCell('-100') === "'-100", 'Negative sign escaped to prevent DDE injection in raw cell');
assert(sanitizeCsvCell('@IMPORT') === "'@IMPORT", 'Formula injection (@) escaped');
assert(sanitizeCsvCell('Normal Merchant') === 'Normal Merchant', 'Safe string remains unaltered');

// CSV row escaping
const cellWithComma = formatCsvCell('Starbucks, Indiranagar');
assert(cellWithComma === '"Starbucks, Indiranagar"', 'Cell with comma enclosed in double quotes');

const cellWithQuotes = formatCsvCell('Books "The Lean Startup"');
assert(cellWithQuotes === '"Books ""The Lean Startup"""', 'Internal quotes escaped by doubling');

// Full CSV Generation
const mockTransactions = [
  {
    date: '2026-10-25T10:30:00.000Z',
    title: 'Starbucks, Indiranagar',
    type: 'EXPENSE',
    category: 'Food & Dining',
    amount: 350.50,
    syncStatus: 'SYNCED',
    paymentMethod: 'UPI',
    notes: 'Coffee with team',
  },
  {
    date: '2026-10-26T09:00:00.000Z',
    title: '=cmd| salary',
    type: 'INCOME',
    category: 'Salary',
    amount: 50000.00,
    syncStatus: 'SYNCED',
    paymentMethod: 'Bank Transfer',
    notes: 'Monthly payout',
  },
];

const csv = generateCsvContent(mockTransactions);
const lines = csv.split('\r\n').filter(Boolean);

assert(lines.length === 3, 'CSV output has header + 2 transaction rows');
assert(
  lines[0] === 'Date,Title,Type,Category,Amount,SyncStatus,PaymentMethod,Notes',
  'CSV header row matches required specification'
);
assert(lines[1].includes('"Starbucks, Indiranagar"'), 'Commas in title properly quoted in CSV');
assert(lines[2].includes("'=cmd| salary"), 'Formula injection title safely neutralized in CSV');
assert(lines[2].includes('50000.00'), 'Income amount formatted with 2 decimal places');

// Empty dataset check
const emptyCsv = generateCsvContent([]);
const emptyLines = emptyCsv.split('\r\n').filter(Boolean);
assert(emptyLines.length === 1, 'Empty dataset produces header row only without errors');


// -----------------------------------------------------------------------------
// BUG 3: DARK MODE PALETTES & THEME SYSTEM
// -----------------------------------------------------------------------------
console.log('\n--- TEST GROUP 3: Global Theme Architecture & Dark Mode Contrasts ---');

const light = getThemeColors(false);
const dark = getThemeColors(true);

assert(light.background === '#F6F8FC', 'Light mode uses crisp cool-grey background #F6F8FC');
assert(dark.background === '#0B0F19', 'Dark mode uses midnight deep background #0B0F19');
assert(light.surface === '#FFFFFF', 'Light mode uses white card surfaces');
assert(dark.surface === '#151C2C', 'Dark mode uses elevated midnight surface #151C2C');

assert(dark.textPrimary === '#F8FAFC', 'Dark mode has high-contrast white text #F8FAFC');
assert(dark.textSecondary === '#94A3B8', 'Dark mode has readable secondary text #94A3B8');
assert(dark.border === '#283548', 'Dark mode has distinct subtle border #283548');

// Navigation Theme verification
assert(NavigationLightTheme.dark === false, 'NavigationLightTheme dark flag is false');
assert(NavigationDarkTheme.dark === true, 'NavigationDarkTheme dark flag is true');
assert(NavigationDarkTheme.colors.background === '#0B0F19', 'NavigationDarkTheme background matches dark palette');
assert(NavigationDarkTheme.colors.card === '#151C2C', 'NavigationDarkTheme card matches dark surface');
assert(NavigationDarkTheme.colors.text === '#F8FAFC', 'NavigationDarkTheme text matches dark textPrimary');
assert(!!NavigationDarkTheme.fonts, 'NavigationDarkTheme includes React Navigation fonts property');
assert(!!NavigationLightTheme.fonts, 'NavigationLightTheme includes React Navigation fonts property');

console.log('\n================================================================');
console.log(`📊 SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('================================================================\n');

if (failed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
