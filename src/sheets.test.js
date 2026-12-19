import { describe, expect, it } from "vitest";
import {
  extractSpreadsheetId,
  findMissingSheetNames,
  formatExpenseDate,
  normalizeExpenseDate,
  requiredSheetNames
} from "./sheets";

describe("spreadsheet helpers", () => {
  it("extracts a spreadsheet ID from a URL or accepts a bare ID", () => {
    expect(
      extractSpreadsheetId(
        "https://docs.google.com/spreadsheets/d/sheet_id-123/edit?gid=0"
      )
    ).toBe("sheet_id-123");
    expect(extractSpreadsheetId("  sheet_id-123  ")).toBe("sheet_id-123");
  });

  it("reports all missing required tabs", () => {
    expect(findMissingSheetNames([
      { properties: { title: "Data" } },
      { properties: { title: "Expenses" } }
    ])).toEqual(["Current", "Previous"]);
    expect(findMissingSheetNames(
      requiredSheetNames.map(title => ({ properties: { title } }))
    )).toEqual([]);
  });

  it("converts Sheets date serials and tolerates invalid dates", () => {
    expect(normalizeExpenseDate(45292)).toBe("2024-01-01");
    expect(formatExpenseDate("not a date")).toBe("");
  });
});
