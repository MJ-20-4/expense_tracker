import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { monthlyTotalFormulas } from "./sheets";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "");
  vi.stubEnv("VITE_GOOGLE_API_KEY", "");
  vi.stubEnv("VITE_GOOGLE_APP_ID", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("renders without crashing", () => {
  const div = document.createElement("div");
  const root = createRoot(div);
  act(() => root.render(<App />));
  act(() => root.unmount());
});

it("shows setup instructions when Google configuration is missing", () => {
  const div = document.createElement("div");
  const root = createRoot(div);
  let mounted = false;
  try {
    act(() => root.render(<App />));
    mounted = true;
    expect(div.textContent).toContain("Set VITE_GOOGLE_CLIENT_ID");
    expect(div.querySelector('[aria-label="Sign in"]')).toBeNull();
  } finally {
    if (mounted) {
      act(() => root.unmount());
    }
  }
});

it("loads empty sheet ranges without crashing", async () => {
  const originalGapi = window.gapi;
  const appRef = React.createRef();
  const div = document.createElement("div");
  const root = createRoot(div);
  let mounted = false;
  window.gapi = {
    client: {
      sheets: {
        spreadsheets: {
          values: {
            batchUpdate: vi.fn().mockResolvedValue({}),
            batchGet: vi.fn().mockResolvedValue({
              result: { valueRanges: [{}, {}, {}, {}, {}] }
            })
          }
        }
      }
    }
  };

  try {
    await act(async () => root.render(<App ref={appRef} />));
    mounted = true;
    await act(async () =>
      appRef.current.setState({ spreadsheetId: "test-spreadsheet" })
    );
    await act(async () => appRef.current.load());

    expect(appRef.current.state.accounts).toEqual([]);
    expect(appRef.current.state.categories).toEqual([]);
    expect(appRef.current.state.expenses).toEqual([]);
    expect(appRef.current.state.currentMonth).toBe("0");
    expect(appRef.current.state.previousMonth).toBe("0");
    expect(appRef.current.state.processing).toBe(false);
  } finally {
    if (mounted) {
      act(() => root.unmount());
    }
    window.gapi = originalGapi;
  }
});

it("sets current and previous month totals formulas when connecting a sheet", async () => {
  const originalGapi = window.gapi;
  const appRef = React.createRef();
  const div = document.createElement("div");
  const root = createRoot(div);
  const batchUpdate = vi.fn().mockResolvedValue({});
  window.gapi = {
    client: {
      sheets: {
        spreadsheets: {
          get: vi.fn().mockResolvedValue({
            result: {
              properties: { title: "Test expenses" },
              sheets: ["Data", "Expenses", "Current", "Previous"].map(title => ({
                properties: { title }
              }))
            }
          }),
          values: {
            batchUpdate,
            batchGet: vi.fn().mockResolvedValue({
              result: { valueRanges: [{}, {}, {}, { values: [[0]] }, { values: [[0]] }] }
            })
          }
        }
      }
    }
  };

  try {
    await act(async () => root.render(<App ref={appRef} />));
    await act(async () => {
      await appRef.current.connectSpreadsheet("test-spreadsheet", "Test expenses");
    });

    expect(batchUpdate).toHaveBeenCalledWith({
      spreadsheetId: "test-spreadsheet",
      valueInputOption: "USER_ENTERED",
      data: [
        { range: "Current!H1", values: [[monthlyTotalFormulas.current]] },
        { range: "Previous!H1", values: [[monthlyTotalFormulas.previous]] }
      ]
    });
  } finally {
    act(() => root.unmount());
    window.gapi = originalGapi;
  }
});

it.each([
  [null, "consent"],
  ["true", ""]
])("uses the expected consent prompt after prior sign-in %s", async (
  signedInBefore,
  expectedPrompt
) => {
  const app = new App();
  app.setState = vi.fn();
  app.readLocalStorage = vi.fn(key =>
    key === "expenses.has-signed-in" ? signedInBefore : null
  );
  app.writeLocalStorage = vi.fn();
  app.requestAccessToken = vi.fn().mockResolvedValue({});
  app.getGoogleUserInfo = vi.fn().mockResolvedValue({
    sub: "google-account",
    email: "user@example.com"
  });

  await app.handleSignIn();

  expect(app.requestAccessToken).toHaveBeenCalledWith(expectedPrompt);
  expect(app.readLocalStorage).toHaveBeenCalledWith(
    "expenses.sheet.google-account"
  );
});

it("retries a Sheets request once after a 401", async () => {
  const app = new App();
  app.requestAccessToken = vi.fn().mockResolvedValue({});
  const operation = vi.fn()
    .mockRejectedValueOnce({ status: 401 })
    .mockResolvedValue("retried");

  await expect(app.withTokenRefresh(operation)).resolves.toBe("retried");
  expect(app.requestAccessToken).toHaveBeenCalledWith("");
  expect(operation).toHaveBeenCalledTimes(2);
});

it("fills missing expense cells with safe values", async () => {
  const originalGapi = window.gapi;
  const appRef = React.createRef();
  const div = document.createElement("div");
  const root = createRoot(div);
  let mounted = false;
  window.gapi = {
    client: {
      sheets: {
        spreadsheets: {
          values: {
            batchUpdate: vi.fn().mockResolvedValue({}),
            batchGet: vi.fn().mockResolvedValue({
              result: {
                valueRanges: [
                  {},
                  {},
                  { values: [[45292, "Incomplete row"]] },
                  {},
                  {}
                ]
              }
            })
          }
        }
      }
    }
  };

  try {
    await act(async () => root.render(<App ref={appRef} />));
    mounted = true;
    await act(async () =>
      appRef.current.setState({ spreadsheetId: "test-spreadsheet" })
    );
    await act(async () => appRef.current.load());

    expect(appRef.current.state.expenses[0]).toMatchObject({
      date: "2024-01-01",
      description: "Incomplete row",
      category: "",
      amount: "",
      account: ""
    });
  } finally {
    if (mounted) {
      act(() => root.unmount());
    }
    window.gapi = originalGapi;
  }
});
