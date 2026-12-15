import { Field } from '../../components/ui/Field.js';
import { CURRENCIES, type Currency } from '../../types.js';

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

/** "1,250.5" → 125050 (minor units). Returns null for anything that isn't a plain amount. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, '');
  if (!AMOUNT_PATTERN.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** Groups digits for display once the user leaves the field. Leaves invalid text alone. */
export function formatAmountInput(text: string): string {
  const minor = parseAmount(text);
  if (minor == null) return text;
  return (minor / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

interface FinancialFieldsProps {
  idPrefix: string;
  invoiceDate: string;
  amount: string;
  currency: Currency;
  amountError?: string | null;
  onInvoiceDate: (v: string) => void;
  onAmount: (v: string) => void;
  onCurrency: (v: Currency) => void;
}

export function FinancialFields({
  idPrefix,
  invoiceDate,
  amount,
  currency,
  amountError,
  onInvoiceDate,
  onAmount,
  onCurrency,
}: FinancialFieldsProps) {
  return (
    <fieldset className="dms-fieldset financial-fields">
      <legend>Financial details</legend>
      <div className="financial-fields__grid">
        <Field id={`${idPrefix}-invoice-date`} label="Invoice date">
          <input
            type="date"
            className="dms-input"
            value={invoiceDate}
            onChange={(e) => onInvoiceDate(e.target.value)}
            required
          />
        </Field>
        <Field id={`${idPrefix}-amount`} label="Amount" error={amountError}>
          <input
            className="dms-input dms-mono financial-fields__amount"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => onAmount(e.target.value)}
            onBlur={(e) => onAmount(formatAmountInput(e.target.value))}
            placeholder="0.00"
            required
          />
        </Field>
        <Field id={`${idPrefix}-currency`} label="Currency">
          <select
            className="dms-select"
            value={currency}
            onChange={(e) => onCurrency(e.target.value as Currency)}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </fieldset>
  );
}
