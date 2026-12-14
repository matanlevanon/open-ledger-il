/**
 * R80 task 7: spreadsheet formula injection. A text cell that starts with =, +, -, @, tab or
 * carriage return could run as a formula when the file opens in Excel or Sheets. It gets a leading
 * apostrophe. A plain number written as text, such as -120.50, is left alone: it can't be a
 * formula and stays a number. The Unified File has its own writer and never passes through here.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function safeCellText(value: string): string {
  return FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
}
