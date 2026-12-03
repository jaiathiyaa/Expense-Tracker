function getPlatform(): { OS: string } {
  try {
    const rnName = 'react-native';
    const mod = require(rnName);
    if (mod?.Platform) return mod.Platform;
  } catch {}
  return { OS: typeof window !== 'undefined' ? 'web' : 'android' };
}

function getFileExportModule(): any {
  try {
    const rnName = 'react-native';
    const mod = require(rnName);
    return mod?.NativeModules?.FileExportModule || null;
  } catch {}
  return null;
}

export interface ExportResult {
  success: boolean;
  destination: string;
  fileName: string;
  uri?: string;
  rowCount?: number;
}

export const nativeExportModule = {
  isSupported(): boolean {
    const Platform = getPlatform();
    const FileExportModule = getFileExportModule();
    if (Platform.OS === 'android') {
      return !!FileExportModule && typeof FileExportModule.saveCsvToDownloads === 'function';
    }
    if (Platform.OS === 'web') {
      return typeof document !== 'undefined';
    }
    return false;
  },

  /**
   * Generates a standardized export filename
   */
  getDefaultFileName(): string {
    const today = new Date().toISOString().split('T')[0];
    return `expense-tracker-transactions-${today}.csv`;
  },

  /**
   * Saves CSV text to the user's Downloads folder or browser downloads
   */
  async saveCsvToDownloads(csvContent: string, customFileName?: string): Promise<ExportResult> {
    const fileName = customFileName || this.getDefaultFileName();
    const Platform = getPlatform();
    const FileExportModule = getFileExportModule();

    if (!csvContent || csvContent.trim().length === 0) {
      throw new Error('No transaction data to export.');
    }

    // Android native layer
    if (Platform.OS === 'android') {
      if (!FileExportModule || typeof FileExportModule.saveCsvToDownloads !== 'function') {
        throw new Error('Native file export module is not available on this device.');
      }
      return await FileExportModule.saveCsvToDownloads(fileName, csvContent);
    }

    // Web browser fallback
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(downloadUrl);

      return {
        success: true,
        destination: `Downloads (${fileName})`,
        fileName,
      };
    }

    throw new Error(`Exporting to Downloads is not supported on platform: ${Platform.OS}`);
  },

  /**
   * Shares CSV file via the system share sheet
   */
  async shareCsv(csvContent: string, customFileName?: string): Promise<ExportResult> {
    const fileName = customFileName || this.getDefaultFileName();
    const Platform = getPlatform();
    const FileExportModule = getFileExportModule();

    if (Platform.OS === 'android' && FileExportModule?.shareCsv) {
      return await FileExportModule.shareCsv(fileName, csvContent, 'Export Transactions');
    }

    // Fall back to saveCsvToDownloads
    return await this.saveCsvToDownloads(csvContent, fileName);
  },
};

/**
 * Escapes CSV cell to prevent CSV formula injection (DDE attacks)
 * Prepends single quote if cell begins with =, +, -, @, \t, or \r
 */
export function sanitizeCsvCell(value: string): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Encloses cell in quotes and doubles internal quotes if necessary
 */
export function formatCsvCell(val: any): string {
  const str = sanitizeCsvCell(String(val ?? ''));
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates valid RFC-4180 CSV text with formula-injection protection
 */
export function generateCsvContent(transactions: Array<{
  date?: string;
  title?: string;
  type?: string;
  category?: string;
  amount?: number;
  syncStatus?: string;
  paymentMethod?: string;
  notes?: string;
}>): string {
  const headers = ['Date', 'Title', 'Type', 'Category', 'Amount', 'SyncStatus', 'PaymentMethod', 'Notes'];
  const rows = [headers.join(',')];

  for (const tx of transactions) {
    const dateFormatted = tx.date ? new Date(tx.date).toISOString().split('T')[0] : '';
    const amountFormatted = typeof tx.amount === 'number' ? tx.amount.toFixed(2) : '0.00';
    const row = [
      formatCsvCell(dateFormatted),
      formatCsvCell(tx.title || ''),
      formatCsvCell(tx.type || ''),
      formatCsvCell(tx.category || ''),
      amountFormatted,
      formatCsvCell(tx.syncStatus || 'SYNCED'),
      formatCsvCell(tx.paymentMethod || 'Manual'),
      formatCsvCell(tx.notes || ''),
    ];
    rows.push(row.join(','));
  }

  return rows.join('\r\n') + '\r\n';
}
