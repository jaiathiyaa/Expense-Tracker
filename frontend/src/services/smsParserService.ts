import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../utils/categories';

export interface ParsedSmsTransaction {
  id: string; // generated client-side id for tracking
  rawText: string;
  title: string;
  amount: number;
  type: 'EXPENSE' | 'INCOME';
  category: string;
  date: string; // YYYY-MM-DD local calendar date (backwards compatible)
  dateTime?: string; // Full ISO-8601 instant preserving received SMS date & time
  receivedAt?: number; // Original SMS timestampMillis (Unix ms)
  accountHint?: string;
  referenceNumber?: string;
  sender?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  isValid: boolean;
  parseError?: string;
  isLikelyDuplicate?: boolean;
}

export function formatLocalDateYYYYMMDD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveSmsTimestampContext(
  text: string,
  receivedAtMs?: number
): { date: string; dateTime: string; receivedAt?: number } {
  const hasValidReceived =
    typeof receivedAtMs === 'number' && Number.isFinite(receivedAtMs) && receivedAtMs > 0;
  const safeReceivedMs = hasValidReceived ? Math.floor(receivedAtMs!) : undefined;
  const baseClock = new Date(safeReceivedMs ?? Date.now());
  const baseLocalDate = formatLocalDateYYYYMMDD(baseClock);

  let dateStr = baseLocalDate;
  let resolvedInstant = baseClock;

  const dateMatch = text.match(
    /\b(\d{1,2})[-/ ]([A-Za-z]{3}|\d{1,2})[-/ ](\d{2,4})\b/i
  );

  if (dateMatch) {
    const day = parseInt(dateMatch[1], 10);
    const monthRaw = dateMatch[2];
    let year = parseInt(dateMatch[3], 10);
    if (year < 100) year += 2000;

    let month = -1;
    if (/^\d+$/.test(monthRaw)) {
      month = parseInt(monthRaw, 10) - 1;
    } else {
      const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      month = months.indexOf(monthRaw.toLowerCase().slice(0, 3));
    }

    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      const parsedD = new Date(year, month, day);
      if (!isNaN(parsedD.getTime())) {
        dateStr = formatLocalDateYYYYMMDD(parsedD);
        if (dateStr !== baseLocalDate) {
          resolvedInstant = new Date(
            parsedD.getFullYear(),
            parsedD.getMonth(),
            parsedD.getDate(),
            baseClock.getHours(),
            baseClock.getMinutes(),
            baseClock.getSeconds(),
            baseClock.getMilliseconds()
          );
        }
      }
    }
  }

  return {
    date: dateStr,
    dateTime: resolvedInstant.toISOString(),
    ...(safeReceivedMs !== undefined ? { receivedAt: safeReceivedMs } : {}),
  };
}

// Category keyword dictionary for smart auto-categorization
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  // Food & Dining
  'Food & Dining': [
    'swiggy',
    'zomato',
    'mcdonald',
    'starbucks',
    'kfc',
    'burger king',
    'domino',
    'pizza',
    'subway',
    'cafe',
    'restaurant',
    'dining',
    'dine',
    'chai',
    'coffee',
    'tea',
    'eats',
    'bakery',
    'barbeque',
    'biryani',
    'haldiram',
    'food',
    'bistro',
  ],
  // Travel & Transport
  'Travel & Transport': [
    'uber',
    'ola',
    'rapido',
    'metro',
    'irctc',
    'redbus',
    'makemytrip',
    'goibibo',
    'fuel',
    'petrol',
    'diesel',
    'hpcl',
    'bpcl',
    'ioc',
    'shell',
    'toll',
    'fastag',
    'flight',
    'indigo',
    'air india',
    'spicejet',
    'train',
    'auto',
    'cab',
    'travel',
  ],
  // Shopping
  Shopping: [
    'amazon',
    'flipkart',
    'myntra',
    'ajio',
    'zara',
    'h&m',
    'croma',
    'reliance',
    'dmart',
    'blinkit',
    'zepto',
    'instamart',
    'bigbasket',
    'nykaa',
    'retail',
    'mall',
    'lifestyle',
    'pantaloons',
    'decathlon',
    'supermarket',
    'store',
    'mart',
  ],
  // Bills & Utilities
  'Bills & Utilities': [
    'electricity',
    'bescom',
    'water',
    'airtel',
    'jio',
    'vodafone',
    'vi',
    'broadband',
    'wifi',
    'gas',
    'cylinder',
    'bill',
    'tata sky',
    'dth',
    'recharge',
    'utility',
    'power',
    'act fibernet',
  ],
  // Entertainment
  Entertainment: [
    'netflix',
    'spotify',
    'hotstar',
    'prime video',
    'disney',
    'pvr',
    'inox',
    'bookmyshow',
    'cinema',
    'movie',
    'gaming',
    'playstation',
    'steam',
    'youtube',
    'apple music',
  ],
  // Health & Medical
  'Health & Medical': [
    'apollo',
    'pharmeasy',
    '1mg',
    'medplus',
    'hospital',
    'clinic',
    'pharmacy',
    'medical',
    'medicine',
    'doctor',
    'dental',
    'diagnostics',
    'pathology',
    'lab',
  ],
  // Housing & Rent
  'Housing & Rent': [
    'rent',
    'maintenance',
    'society',
    'nobroker',
    'housing',
    'landlord',
    'nestaway',
    'apartment',
    'pg',
  ],
  // Education
  Education: [
    'coursera',
    'udemy',
    'school',
    'college',
    'tuition',
    'fees',
    'university',
    'institute',
    'books',
    'coaching',
  ],
  // Personal Care
  'Personal Care': [
    'salon',
    'spa',
    'haircut',
    'cult.fit',
    'gym',
    'fitness',
    'enrich',
    'looks salon',
  ],
};

const INCOME_KEYWORDS: Record<string, string[]> = {
  Salary: ['salary', 'payroll', 'wages', 'stipend', 'employer'],
  Freelance: ['freelance', 'consulting', 'upwork', 'fiverr', 'contract'],
  Investments: ['dividend', 'interest', 'mutual fund', 'zerodha', 'groww', 'stock', 'shares'],
  'Gifts & Grants': ['gift', 'reward', 'cashback', 'bonus', 'grant', 'prize'],
  Other: ['refund', 'reversal', 'credited'],
};

/**
 * Predicts category given title, merchant, and raw SMS text
 */
export function guessCategory(text: string, type: 'EXPENSE' | 'INCOME'): string {
  const lower = text.toLowerCase();

  if (type === 'INCOME') {
    for (const [category, keywords] of Object.entries(INCOME_KEYWORDS)) {
      if (keywords.some((kw) => lower.includes(kw))) {
        return category;
      }
    }
    return INCOME_CATEGORIES[0]?.name || 'Salary';
  }

  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some((kw) => lower.includes(kw))) {
      return category;
    }
  }

  return EXPENSE_CATEGORIES[0]?.name || 'Food & Dining';
}

/**
 * Normalizes merchant title by stripping banking noise words
 */
function cleanMerchantName(raw: string): string {
  if (!raw) return 'Payment';

  let cleaned = raw
    .replace(/^UPI\//i, '')
    .replace(/\b(VPA|UPI|Ref|Ref No|Txn|IMPS|NEFT|RTGS|INFO|via|using)\b/gi, '')
    .replace(/@\w+/g, '') // remove upi handle like @icici, @oksbi
    .replace(/[*\-_#:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // If starts with "to " or "transfer to "
  cleaned = cleaned.replace(/^(to|transfer to|spent at|paid to|at)\s+/i, '').trim();

  // Strip trailing punctuation
  cleaned = cleaned.replace(/[.,;]+$/, '').trim();

  // Capitalize properly if all lowercase or all uppercase
  if (cleaned.length > 0) {
    if (cleaned === cleaned.toLowerCase() || cleaned === cleaned.toUpperCase()) {
      cleaned = cleaned
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
    }
  }

  return cleaned.slice(0, 50) || 'Payment';
}

/**
 * Parses an individual SMS message
 */
export function parseSingleSms(
  sms: string,
  sender?: string,
  receivedAtMs?: number
): ParsedSmsTransaction {
  const id = `sms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  // Normalize unicode non-breaking spaces and whitespace
  const text = (sms || '')
    .replace(/[\u00A0\u200B\uFEFF]/g, ' ')
    .trim();
  const timeCtx = resolveSmsTimestampContext(text, receivedAtMs);

  if (!text) {
    return {
      id,
      rawText: text,
      title: 'Invalid Message',
      amount: 0,
      type: 'EXPENSE',
      category: EXPENSE_CATEGORIES[0].name,
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: 'SMS message text is empty.',
    };
  }

  // 1. Guard against OTPs and Security alerts
  if (
    /\b(otp|one time password|verification code|secret code|login code|security code|auth code|password reset|do not share|valid for \d+\s*(?:min|mins|minute|minutes|sec|secs))\b/i.test(
      text
    )
  ) {
    return {
      id,
      rawText: text,
      title: 'Security Alert / OTP',
      amount: 0,
      type: 'EXPENSE',
      category: 'Bills & Utilities',
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: 'Ignored OTP or verification message.',
    };
  }

  // 2. Guard against Failed / Declined / Cancelled transactions
  if (
    /\b(failed|declined|unsuccessful|cancelled|canceled|rejected|txn declined|payment failed|request failed|has failed|could not be processed)\b/i.test(
      text
    )
  ) {
    return {
      id,
      rawText: text,
      title: 'Failed / Declined Transaction',
      amount: 0,
      type: 'EXPENSE',
      category: EXPENSE_CATEGORIES[0].name,
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: 'Ignored failed or declined transaction notification.',
    };
  }

  // 3. Guard against Promotional / Loan / Card offers
  if (
    /\b(pre-approved|apply now|click here to apply|congratulations.*eligible|avail loan|credit card offer|flat.*off|use coupon|get a loan of|interest free loan)\b/i.test(text) &&
    !/\b(debited|credited)\b/i.test(text)
  ) {
    return {
      id,
      rawText: text,
      title: 'Promotional Offer',
      amount: 0,
      type: 'EXPENSE',
      category: EXPENSE_CATEGORIES[0].name,
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: 'Ignored promotional offer or advertisement.',
    };
  }

  // 4. Guard against Balance-Only inquiries, Payment Requests & Ambiguous debit/credit collisions
  const textWithoutBalance = text.replace(
    /(?:avl|avail|available|total|net|clear|closing|current|updated|a\/c|acct|account)?\s*bal(?:ance)?\s*(?:is|as\s+on|of)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*[\d,]+(?:\.\d{1,2})?(?:\s*(?:cr|dr)\.?)?/gi,
    ' '
  );
  const textWithoutCardPhrases = textWithoutBalance.replace(
    /\b(?:credit|debit)\s+(?:card|limit|line|score)\b|\bcr\.?\s*card\b/gi,
    ' '
  );

  if (/\b(?:payment\s+request|collect\s+request)\b/i.test(textWithoutCardPhrases) && !/\b(debited|credited)\b/i.test(textWithoutCardPhrases)) {
    return {
      id,
      rawText: text,
      title: 'Payment Request',
      amount: 0,
      type: 'EXPENSE',
      category: EXPENSE_CATEGORIES[0].name,
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: 'Ignored collect/payment request without completed transaction.',
    };
  }

  const isCreditCardPayment = /\bcredit\s+card\s+(?:bill\s+)?payment\b/i.test(textWithoutBalance);
  const hasRefundSignal = /\b(refund|refunded|cashback|reversal|reversed)\b/i.test(textWithoutCardPhrases);
  const hasPrimaryCreditAcct =
    /\b(?:a\/c|acct|account)[^.\n]{0,40}\b(?:is\s+|has\s+been\s+)?(?:credited|deposited|cr)\b|\b(?:credited|deposited)\s+(?:to|in|into|with|by)\b/i.test(
      textWithoutCardPhrases
    );
  const hasPrimaryDebitAcct =
    /\b(?:a\/c|acct|account|card)[^.\n]{0,40}\b(?:is\s+|has\s+been\s+)?(?:debited|deducted|spent|charged)\b|\b(?:debited|deducted)\s+(?:from|by|with|for)\b/i.test(
      textWithoutCardPhrases
    );

  const hasDebit =
    /\b(debited|debit|spent|withdrawn|purchase|charged|deducted|txn of|payment successful)\b/i.test(textWithoutCardPhrases) ||
    /\b(paid|sent)\b(?!\s+(?:to\s+you|you)\b)/i.test(textWithoutCardPhrases) ||
    /\btransferred\b(?!\s+(?:to|in|into)\s+(?:your\s+)?(?:a\/c|acct|account|bank|you)\b)/i.test(textWithoutCardPhrases) ||
    (isCreditCardPayment && !hasRefundSignal && !hasPrimaryCreditAcct);

  const hasCredit =
    !(isCreditCardPayment && !hasRefundSignal && !hasPrimaryCreditAcct) &&
    (/\b(credited|deposited|refund|refunded|cashback|added to|added in|money received|amount received|payment received|refund received|credited to|credited in|credited into|transferred to your|transferred into your|remitted to your|deposited in|deposited into)\b/i.test(
      textWithoutCardPhrases
    ) ||
      /\bcredit\s+(?:of|to|in|into|for|alert|notice)\b/i.test(textWithoutCardPhrases) ||
      /\breceived\b(?!\s+(?:request|otp|complaint))/i.test(textWithoutCardPhrases) ||
      /\b(?:sent|paid)\s+(?:to\s+you|you)\b/i.test(textWithoutCardPhrases) ||
      /\bcr\b(?=(?:\s*(?:to|in|into|by|from|for|amt|amount|rs|inr|₹|$|\.|,|\/|\d)))/i.test(
        textWithoutCardPhrases
      ));

  if (!hasDebit && !hasCredit) {
    const isBalanceOnly = /\b(available balance|avail bal|avl bal|current balance|total balance|closing balance|updated balance|bal is|balance:)\b/i.test(text);
    return {
      id,
      rawText: text,
      title: isBalanceOnly ? 'Balance Enquiry' : 'Unknown Message',
      amount: 0,
      type: 'EXPENSE',
      category: EXPENSE_CATEGORIES[0].name,
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: isBalanceOnly
        ? 'Ignored balance inquiry without financial debit/credit activity.'
        : 'Could not determine debit or credit transaction type.',
    };
  }

  let type: 'EXPENSE' | 'INCOME';
  if (hasDebit && hasCredit) {
    if (hasRefundSignal && !hasPrimaryDebitAcct) {
      type = 'INCOME';
    } else if (hasPrimaryCreditAcct && !hasPrimaryDebitAcct) {
      type = 'INCOME';
    } else if (hasPrimaryDebitAcct && !hasPrimaryCreditAcct) {
      type = 'EXPENSE';
    } else {
      return {
        id,
        rawText: text,
        title: 'Ambiguous Transaction',
        amount: 0,
        type: 'EXPENSE',
        category: EXPENSE_CATEGORIES[0].name,
        date: timeCtx.date,
        dateTime: timeCtx.dateTime,
        receivedAt: timeCtx.receivedAt,
        sender,
        confidence: 'LOW',
        isValid: false,
        parseError: 'Ambiguous message contains both debit and credit indicators.',
      };
    }
  } else {
    type = hasCredit ? 'INCOME' : 'EXPENSE';
  }

  // 5. Amount Extraction:
  // Supports Rs.1,000 / Rs 1000 / INR 1,000.00 / ₹1,000 / 1,000.00 while excluding balance clauses & account digits
  let amount: number | null = null;
  const amountRegexes = [
    // Direct action amounts: "debited by Rs 450", "credited with Rs.1,000.00", "credited by 1,000.00"
    /(?:debited(?:\s+by|\s+for|\s+with)?|credited(?:\s+with|\s+by|\s+for)?|deposited(?:\s+with|\s+by)?|received|transferred|spent|paid|purchase of|txn of|withdrawn)\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    // "Rs. 450.00 debited/credited/spent"
    /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:debited|credited|received|deposited|transferred|spent|paid|cr|dr|towards|to|at)/i,
    // Currency-prefixed or currency-suffixed on balance-stripped text
    /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|₹)/i,
    // Formatted bare currency numbers without Rs/INR/₹ (e.g., "1,000.00" or "1,000" or "750.00")
    /\b(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2})\b/,
  ];

  for (const regex of amountRegexes) {
    const match = textWithoutBalance.match(regex);
    if (match && match[1]) {
      const sanitized = match[1].replace(/,/g, '');
      const val = parseFloat(sanitized);
      if (!isNaN(val) && val > 0) {
        amount = val;
        break;
      }
    }
  }

  if (amount === null || amount <= 0) {
    return {
      id,
      rawText: text,
      title: 'Unrecognized Amount',
      amount: 0,
      type,
      category: type === 'INCOME' ? INCOME_CATEGORIES[0].name : EXPENSE_CATEGORIES[0].name,
      date: timeCtx.date,
      dateTime: timeCtx.dateTime,
      receivedAt: timeCtx.receivedAt,
      sender,
      confidence: 'LOW',
      isValid: false,
      parseError: 'Could not find a valid transaction amount in the message.',
    };
  }

  // 6. Bank / Account Hint
  let accountHint: string | undefined = undefined;
  const bankMatch = text.match(/\b(HDFC|SBI|ICICI|AXIS|KOTAK|PNB|BOB|CITI|YES BANK|IDFC|PAYTM|INDUSIND)\b/i);
  const acctMatch = text.match(/(?:a\/c|acct|card|account|ending|no\.?)\s*(?:is\s*)?[:*\.X]*\s*([0-9X]{3,6})/i);

  if (bankMatch && acctMatch) {
    accountHint = `${bankMatch[1].toUpperCase()} **${acctMatch[1].slice(-4)}`;
  } else if (bankMatch) {
    accountHint = `${bankMatch[1].toUpperCase()} Bank`;
  } else if (acctMatch) {
    accountHint = `A/c **${acctMatch[1].slice(-4)}`;
  } else if (sender) {
    // Attempt to extract bank name from sender ID like "VM-HDFCBK" or "AX-SBICRD"
    const senderBank = sender.match(/(HDFC|SBI|ICICI|AXIS|KOTAK|PNB|BOB|CITI|YESB|IDFC|PAYTM|INDUS)/i);
    if (senderBank) {
      accountHint = `${senderBank[1].toUpperCase()} Alert`;
    }
  }

  // 7. Reference Number
  let referenceNumber: string | undefined = undefined;
  const refMatch = text.match(/(?:ref|rrn|txn|reference|upi\s+ref)\s*(?:no\.?|id|:)?\s*([0-9a-zA-Z]{6,16})/i);
  if (refMatch) {
    referenceNumber = refMatch[1];
  }

  // 5. Merchant / Counterparty Extraction
  let rawMerchant = '';

  if (type === 'INCOME') {
    // Patterns for income: "from ABC via UPI", "by Salary", "paid by XYZ", "refund from Amazon"
    const creditMatches = [
      /(?:from|paid by|sent by|by)\s+(?!(?:rs\.?|inr|₹|\d{4,}|a\/c|acct|your\s+a\/c)\b)([A-Za-z][A-Za-z0-9\s&'.-]+?)(?:\s+(?:via|through|on|using|ref|utr|avl|avail|bal|info|for)\b|[.,;\n]|$)/i,
      /refund\s+(?:of\s+[^\s]+\s+)?from\s+([A-Za-z][A-Za-z0-9\s&'.-]+?)(?:\s+(?:via|on|ref|avl|bal)\b|[.,;\n]|$)/i,
      /([A-Za-z][A-Za-z0-9\s&'.-]+?)\s+has\s+(?:sent|paid)\b/i,
      /(?:salary|payroll|dividend|interest|cashback)/i,
    ];

    for (const rx of creditMatches) {
      const match = text.match(rx);
      if (match) {
        const candidate = (match[1] || match[0] || '').trim();
        if (
          candidate &&
          !/^(?:rs\.?|inr|₹|neft|imps|rtgs|upi|your|a\/c|acct|account)/i.test(candidate) &&
          !/\d{4,}/.test(candidate)
        ) {
          rawMerchant = candidate;
          break;
        }
      }
    }

    if (!rawMerchant) {
      rawMerchant = 'Credited / Income';
    }
  } else {
    // Patterns for debit/expenses:
    // "to VPA xyz@bank"
    // "to SWIGGY"
    // "at STARBUCKS"
    // "transfer to Amazon"
    // "Info: UPI/Zomato"
    const debitMatches = [
      /(?:to|towards)\s+([A-Za-z0-9\s&'-]+?)(?:\.|\s+(?:on|via|ref|using|avl|bal|info|upi)|$)/i,
      /(?:at|in)\s+([A-Za-z0-9\s&'-]+?)(?:\.|\s+(?:on|via|ref|using|avl|bal|info)|$)/i,
      /info[:\s]+(?:upi\/)?([A-Za-z0-9\s&'-]+?)(?:\/|\.|\s|$)/i,
      /(?:transfer\s+to|spent\s+at|paid\s+to)\s+([A-Za-z0-9\s&'-]+?)(?:\.|\s+(?:on|ref)|$)/i,
      /vpa\s+([A-Za-z0-9\s&'.-]+?)(?:\s|$)/i,
    ];

    for (const rx of debitMatches) {
      const match = text.match(rx);
      if (match && match[1]) {
        rawMerchant = match[1];
        break;
      }
    }

    if (!rawMerchant || rawMerchant.trim().toLowerCase() === 'payment') {
      // Look for prominent brand names in the message text
      const knownBrands = [
        'Swiggy',
        'Zomato',
        'Amazon',
        'Flipkart',
        'Uber',
        'Ola',
        'Blinkit',
        'Zepto',
        'Netflix',
        'Spotify',
        'Starbucks',
        'McDonalds',
        'Domino',
        'KFC',
        'Myntra',
        'Airtel',
        'Jio',
        'BESCOM',
      ];
      for (const brand of knownBrands) {
        if (new RegExp(`\\b${brand}\\b`, 'i').test(text)) {
          rawMerchant = brand;
          break;
        }
      }
    }
  }

  const title = cleanMerchantName(rawMerchant || (type === 'INCOME' ? 'Received Funds' : 'Expense'));

  // 6. Date & Time Extraction (preserving actual received SMS timestamp when provided)
  const dateStr = timeCtx.date;

  // 7. Auto Category Guess
  const category = guessCategory(`${title} ${text}`, type);

  // 8. Confidence Score
  let confidence: 'HIGH' | 'MEDIUM' | 'LOW' = 'MEDIUM';
  if (amount > 0 && title !== 'Payment' && title !== 'Expense' && (accountHint || referenceNumber)) {
    confidence = 'HIGH';
  } else if (!title || title === 'Payment' || title === 'Expense') {
    confidence = 'LOW';
  }

  return {
    id,
    rawText: text,
    title,
    amount,
    type,
    category,
    date: dateStr,
    dateTime: timeCtx.dateTime,
    receivedAt: timeCtx.receivedAt,
    accountHint,
    referenceNumber,
    sender,
    confidence,
    isValid: true,
  };
}

/**
 * Parses batch SMS text (separated by blank lines, newlines, or SMS delimiters)
 */
export function parseBatchSms(rawText: string): ParsedSmsTransaction[] {
  if (!rawText || !rawText.trim()) return [];

  // Split on double newlines, dashes, or messages starting on newlines with common bank phrases
  let chunks = rawText
    .split(/\n\s*(?:\n+|---+|\*\*\*+)\s*|\r\n\s*(?:\r\n+|---+|\*\*\*+)\s*/g)
    .map((s) => s.trim())
    .filter((s) => s.length > 10);

  // If there is only 1 chunk but multiple messages on newlines with "Alert:" or "Dear "
  if (chunks.length === 1 && /\n(?=(?:Alert:|Dear\s+|Acct\s+|A\/c\s+|Paid\s+|Rs\.?\s*\d))/i.test(chunks[0])) {
    chunks = chunks[0]
      .split(/\n(?=(?:Alert:|Dear\s+|Acct\s+|A\/c\s+|Paid\s+|Rs\.?\s*\d))/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 10);
  }

  const parsedList: ParsedSmsTransaction[] = [];

  for (const chunk of chunks) {
    const result = parseSingleSms(chunk);
    parsedList.push(result);
  }

  return parsedList;
}

/**
 * Flags likely duplicates against existing transactions in the database
 */
export function flagDuplicates(
  parsed: ParsedSmsTransaction[],
  existingTransactions: Array<{
    amount: number;
    type: string;
    title: string;
    date: string | Date;
  }>
): ParsedSmsTransaction[] {
  return parsed.map((item) => {
    if (!item.isValid) return item;

    const isDuplicate = existingTransactions.some((existing) => {
      // Check type match
      if (existing.type !== item.type) return false;

      // Check amount match (within 0.01 tolerance)
      if (Math.abs(existing.amount - item.amount) > 0.01) return false;

      // Check date match (same date string YYYY-MM-DD)
      const existingDateStr =
        typeof existing.date === 'string'
          ? existing.date.split('T')[0]
          : new Date(existing.date).toISOString().split('T')[0];

      if (existingDateStr === item.date) {
        return true;
      }

      // Check title similarity if date is within 2 days
      const titleLower = existing.title.toLowerCase();
      const itemTitleLower = item.title.toLowerCase();
      if (titleLower.includes(itemTitleLower) || itemTitleLower.includes(titleLower)) {
        return true;
      }

      return false;
    });

    return {
      ...item,
      isLikelyDuplicate: isDuplicate,
    };
  });
}
