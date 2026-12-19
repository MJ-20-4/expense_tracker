export const requiredSheetNames = ["Data", "Expenses", "Current", "Previous"];

export const monthlyTotalFormulas = {
  current:
    '=SUMIFS(Expenses!E2:E, Expenses!A2:A, ">="&DATE(YEAR(TODAY()),MONTH(TODAY()),1), Expenses!A2:A, "<"&EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),1))',
  previous:
    '=SUMIFS(Expenses!E2:E, Expenses!A2:A, ">="&EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),-1), Expenses!A2:A, "<"&DATE(YEAR(TODAY()),MONTH(TODAY()),1))'
};

export function formatDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function extractSpreadsheetId(input = "") {
  const value = String(input).trim();
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(value);
  return match ? match[1] : value;
}

export function findMissingSheetNames(sheets = []) {
  const existingNames = new Set(
    sheets
      .map(sheet => sheet.properties?.title)
      .filter(Boolean)
  );
  return requiredSheetNames.filter(name => !existingNames.has(name));
}

export function normalizeExpenseDate(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
      ? value
      : "";
  }
  return "";
}

export function formatExpenseDate(value) {
  const date = normalizeExpenseDate(value);
  if (!date) {
    return "";
  }
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}
