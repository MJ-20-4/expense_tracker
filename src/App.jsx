import React, { Component } from "react";
import { ExpenseList, ExpenseForm, LoadingBar } from "./components/index";
import {
  extractSpreadsheetId,
  findMissingSheetNames,
  normalizeExpenseDate,
  requiredSheetNames
} from "./sheets";
import { MDCSnackbar } from "@material/snackbar/dist/mdc.snackbar.js";

import "@material/fab/dist/mdc.fab.css";
import "@material/button/dist/mdc.button.css";
import "@material/toolbar/dist/mdc.toolbar.css";
import "@material/snackbar/dist/mdc.snackbar.css";
import "@material/card/dist/mdc.card.css";

import "./App.css";

class App extends Component {
  constructor() {
    super();

    this.clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    this.apiKey = import.meta.env.VITE_GOOGLE_API_KEY;
    this.appId = import.meta.env.VITE_GOOGLE_APP_ID;
    this.expensesSheetId = null;
    this.accountIdentity = null;
    this.pendingTokenRequest = null;
    this.tokenExpiryTimer = null;

    this.state = {
      signedIn: undefined,
      configurationError: null,
      sessionExpired: false,
      accountEmail: "",
      spreadsheetId: null,
      spreadsheetName: "",
      connectError: "",
      missingTabs: [],
      pendingSpreadsheetId: null,
      pendingSpreadsheetName: "",
      accounts: [],
      categories: [],
      expenses: [],
      processing: true,
      expense: {},
      currentMonth: undefined,
      previousMonth: undefined,
      showExpenseForm: false
    };

  }

  componentDidMount() {
    if (!this.clientId || !this.apiKey || !this.appId) {
      this.setState({
        signedIn: false,
        processing: false,
        configurationError:
          "Set VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_API_KEY, and VITE_GOOGLE_APP_ID before starting the app."
      });
      return;
    }

    this.loadScript("https://accounts.google.com/gsi/client")
      .then(() => this.loadScript("https://apis.google.com/js/api.js"))
      .then(this.loadGoogleApis)
      .then(() => {
        this.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: this.clientId,
          scope: "openid email https://www.googleapis.com/auth/drive.file",
          callback: this.handleTokenResponse
        });
        this.setState({ signedIn: false, processing: false });
      })
      .catch(error => {
        console.error("Error loading Google APIs", error);
        this.setState({
          signedIn: false,
          processing: false,
          configurationError: "Unable to load Google APIs. Check your connection and refresh."
        });
      });

    document.addEventListener("keyup", this.onKeyPressed);
  }

  componentWillUnmount() {
    document.removeEventListener("keyup", this.onKeyPressed);
    window.clearTimeout(this.tokenExpiryTimer);
  }

  loadScript = (src) => {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) {
        resolve();
        return;
      }

      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    });
  };

  loadGoogleApis = () => new Promise((resolve, reject) => {
    window.gapi.load("client", {
      callback: async () => {
        try {
          await window.gapi.client.init({
            discoveryDocs: [
              "https://sheets.googleapis.com/$discovery/rest?version=v4"
            ]
          });
          window.gapi.load("picker", {
            callback: resolve,
            onerror: reject,
            timeout: 10000,
            ontimeout: () => reject(new Error("Timed out loading Google Picker"))
          });
        } catch (error) {
          reject(error);
        }
      },
      onerror: reject,
      timeout: 10000,
      ontimeout: () => reject(new Error("Timed out loading Google APIs"))
    });
  });

  handleTokenResponse = (response) => {
    const pendingRequest = this.pendingTokenRequest;
    this.pendingTokenRequest = null;
    if (response.error) {
      pendingRequest?.reject(
        new Error(response.error_description || response.error)
      );
      return;
    }

    this.accessToken = response.access_token;
    window.gapi.client.setToken({ access_token: this.accessToken });
    this.scheduleTokenRenewal(response.expires_in);
    pendingRequest?.resolve(response);
  };

  requestAccessToken = (prompt) => {
    if (!this.tokenClient) {
      return Promise.reject(new Error("Google sign-in is not ready."));
    }
    if (this.pendingTokenRequest) {
      return this.pendingTokenRequest.promise;
    }

    let resolveRequest;
    let rejectRequest;
    const tokenRequest = new Promise((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    });
    this.pendingTokenRequest = {
      resolve: resolveRequest,
      reject: rejectRequest,
      promise: tokenRequest
    };
    try {
      this.tokenClient.requestAccessToken({ prompt: prompt });
    } catch (error) {
      this.pendingTokenRequest = null;
      rejectRequest(error);
    }
    return tokenRequest;
  };

  scheduleTokenRenewal(expiresIn) {
    window.clearTimeout(this.tokenExpiryTimer);
    const expiryMilliseconds = Number(expiresIn) * 1000;
    if (!Number.isFinite(expiryMilliseconds) || expiryMilliseconds <= 0) {
      return;
    }
    this.tokenExpiryTimer = window.setTimeout(
      this.renewAccessToken,
      Math.max(1000, expiryMilliseconds - 60000)
    );
  }

  renewAccessToken = async () => {
    // GIS may require user interaction for renewal, so a timer-triggered request can be blocked.
    try {
      await this.requestAccessToken("");
      this.setState({ sessionExpired: false });
    } catch (error) {
      console.error("Unable to renew access token", error);
      this.expireSession();
    }
  };

  expireSession() {
    window.clearTimeout(this.tokenExpiryTimer);
    this.accessToken = null;
    if (window.gapi && window.gapi.client) {
      window.gapi.client.setToken({ access_token: null });
    }
    this.setState({
      signedIn: false,
      processing: false,
      sessionExpired: true
    });
  }

  async withTokenRefresh(operation) {
    try {
      return await operation();
    } catch (error) {
      if (this.getErrorStatus(error) !== 401) {
        throw error;
      }

      try {
        await this.requestAccessToken("");
      } catch (renewalError) {
        console.error("Unable to renew access token after API response", renewalError);
        this.expireSession();
        throw new Error("Session expired, tap to sign in.");
      }

      try {
        return await operation();
      } catch (retryError) {
        if (this.getErrorStatus(retryError) === 401) {
          this.expireSession();
        }
        throw retryError;
      }
    }
  }

  getErrorStatus(error) {
    return error?.status || error?.result?.error?.code;
  }

  readLocalStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      console.warn("Unable to read local storage", error);
      return null;
    }
  }

  writeLocalStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      console.warn("Unable to write local storage", error);
    }
  }

  removeLocalStorage(key) {
    try {
      window.localStorage.removeItem(key);
    } catch (error) {
      console.warn("Unable to clear local storage", error);
    }
  }

  getSheetStorageKey() {
    return `expenses.sheet.${encodeURIComponent(this.accountIdentity)}`;
  }

  async getGoogleUserInfo() {
    const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${this.accessToken}` }
    });
    if (!response.ok) {
      throw new Error("Unable to identify the signed-in Google account.");
    }
    return response.json();
  }

  handleSignIn = async () => {
    this.setState({ processing: true, connectError: "" });
    const prompt = this.readLocalStorage("expenses.has-signed-in") === "true"
      ? ""
      : "consent";
    try {
      await this.requestAccessToken(prompt);
      const user = await this.getGoogleUserInfo();
      this.accountIdentity = user.sub || user.email;
      if (!this.accountIdentity) {
        throw new Error("Google did not provide an account identity.");
      }

      this.writeLocalStorage("expenses.has-signed-in", "true");
      const savedSpreadsheetId = this.readLocalStorage(this.getSheetStorageKey());
      this.setState({
        signedIn: true,
        sessionExpired: false,
        accountEmail: user.email || "",
        spreadsheetId: null,
        spreadsheetName: "",
        processing: Boolean(savedSpreadsheetId)
      });
      if (savedSpreadsheetId) {
        await this.connectSpreadsheet(savedSpreadsheetId);
      } else {
        this.setState({ processing: false });
      }
    } catch (error) {
      console.error("Google sign-in failed", error);
      this.setState({
        signedIn: false,
        processing: false,
        connectError: error.message || "Unable to sign in."
      });
    }
  };

  handleSignOut = () => {
    const accessToken = this.accessToken;
    window.clearTimeout(this.tokenExpiryTimer);
    this.removeLocalStorage("expenses.has-signed-in");
    this.accessToken = null;
    this.accountIdentity = null;
    this.expensesSheetId = null;
    if (window.gapi && window.gapi.client) {
      window.gapi.client.setToken({ access_token: null });
    }
    if (accessToken) {
      window.google.accounts.oauth2.revoke(accessToken, () => {});
    }
    this.setState({
      signedIn: false,
      sessionExpired: false,
      accountEmail: "",
      spreadsheetId: null,
      spreadsheetName: "",
      connectError: "",
      missingTabs: [],
      pendingSpreadsheetId: null,
      pendingSpreadsheetName: "",
      accounts: [],
      categories: [],
      expenses: [],
      currentMonth: undefined,
      previousMonth: undefined,
      processing: false,
      showExpenseForm: false,
      expense: {}
    });
  };

  openSpreadsheetPicker = () => {
    const pickerApi = window.google.picker;
    if (!pickerApi) {
      this.setState({ connectError: "Google Picker is not available." });
      return;
    }

    const view = new pickerApi.DocsView(pickerApi.ViewId.SPREADSHEETS)
      .setMimeTypes("application/vnd.google-apps.spreadsheet");
    const picker = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(this.accessToken)
      .setDeveloperKey(this.apiKey)
      .setAppId(this.appId)
      .setCallback(this.handlePickerSelection)
      .build();
    picker.setVisible(true);
  };

  handlePickerSelection = (response) => {
    const pickerApi = window.google.picker;
    if (response[pickerApi.Response.ACTION] !== pickerApi.Action.PICKED) {
      return;
    }
    const document = response[pickerApi.Response.DOCUMENTS]?.[0];
    if (!document) {
      return;
    }
    const spreadsheetId = extractSpreadsheetId(document.id || document.url);
    if (!spreadsheetId) {
      this.setState({ connectError: "Select a valid spreadsheet." });
      return;
    }
    this.connectSpreadsheet(
      spreadsheetId,
      document.name || document.title
    );
  };

  async connectSpreadsheet(spreadsheetId, name) {
    this.setState({ processing: true, connectError: "", missingTabs: [] });
    try {
      const response = await this.withTokenRefresh(() =>
        window.gapi.client.sheets.spreadsheets.get({
          spreadsheetId: spreadsheetId,
          fields: "properties.title,sheets.properties(sheetId,title)"
        })
      );
      const missingTabs = findMissingSheetNames(response.result.sheets || []);
      if (missingTabs.length) {
        this.setState({
          processing: false,
          pendingSpreadsheetId: spreadsheetId,
          pendingSpreadsheetName: name || response.result.properties?.title || "",
          missingTabs: missingTabs,
          connectError: `Missing required tabs: ${missingTabs.join(", ")}.`
        });
        return false;
      }

      const spreadsheetName = name || response.result.properties?.title || "";
      this.expensesSheetId = null;
      this.writeLocalStorage(this.getSheetStorageKey(), spreadsheetId);
      this.setState({
        spreadsheetId: spreadsheetId,
        spreadsheetName: spreadsheetName,
        pendingSpreadsheetId: null,
        pendingSpreadsheetName: "",
        missingTabs: [],
        connectError: "",
        processing: true,
        accounts: [],
        categories: [],
        expenses: [],
        currentMonth: undefined,
        previousMonth: undefined
      }, () => this.load());
      return true;
    } catch (error) {
      const status = this.getErrorStatus(error);
      const message = status === 403 || status === 404
        ? `This account can't access that sheet (HTTP ${status}).`
        : error.result?.error?.message || error.message || "Unable to open that sheet.";
      this.setState({
        processing: false,
        spreadsheetId: null,
        spreadsheetName: "",
        connectError: message
      });
      return false;
    }
  }

  addMissingTabs = async () => {
    const spreadsheetId = this.state.pendingSpreadsheetId;
    const missingTabs = this.state.missingTabs;
    if (!spreadsheetId || !missingTabs.length) {
      return;
    }

    this.setState({ processing: true, connectError: "" });
    try {
      const response = await this.withTokenRefresh(() =>
        window.gapi.client.sheets.spreadsheets.batchUpdate({
          spreadsheetId: spreadsheetId,
          resource: {
            requests: missingTabs.map(title => ({
              addSheet: { properties: { title: title } }
            }))
          }
        })
      );
      const updates = [];
      if (missingTabs.includes("Data")) {
        updates.push(
          { range: "Data!A1", values: [["Accounts"]] },
          { range: "Data!E1", values: [["Categories"]] }
        );
      }
      if (missingTabs.includes("Expenses")) {
        updates.push({
          range: "Expenses!A1:E1",
          values: [["Date", "Description", "Account", "Category", "Amount"]]
        });
      }
      if (missingTabs.includes("Current")) {
        updates.push({
          range: "Current!H1",
          values: [[
            '=SUMIFS(Expenses!E2:E, Expenses!A2:A, ">="&DATE(YEAR(TODAY()),MONTH(TODAY()),1), Expenses!A2:A, "<"&EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),1))'
          ]]
        });
      }
      if (missingTabs.includes("Previous")) {
        updates.push({
          range: "Previous!H1",
          values: [[
            '=SUMIFS(Expenses!E2:E, Expenses!A2:A, ">="&EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),-1), Expenses!A2:A, "<"&DATE(YEAR(TODAY()),MONTH(TODAY()),1))'
          ]]
        });
      }
      if (updates.length) {
        await this.withTokenRefresh(() =>
          window.gapi.client.sheets.spreadsheets.values.batchUpdate({
            spreadsheetId: spreadsheetId,
            valueInputOption: "USER_ENTERED",
            data: updates
          })
        );
      }

      const expensesIndex = missingTabs.indexOf("Expenses");
      if (expensesIndex !== -1) {
        const sheetId = response.result.replies[expensesIndex]
          .addSheet.properties.sheetId;
        await this.withTokenRefresh(() =>
          window.gapi.client.sheets.spreadsheets.batchUpdate({
            spreadsheetId: spreadsheetId,
            resource: {
              requests: [{
                repeatCell: {
                  range: {
                    sheetId: sheetId,
                    startColumnIndex: 0,
                    endColumnIndex: 1
                  },
                  cell: {
                    userEnteredFormat: {
                      numberFormat: { type: "DATE", pattern: "yyyy-mm-dd" }
                    }
                  },
                  fields: "userEnteredFormat.numberFormat"
                }
              }]
            }
          })
        );
      }
      await this.connectSpreadsheet(
        spreadsheetId,
        this.state.pendingSpreadsheetName
      );
    } catch (error) {
      console.error("Unable to add missing spreadsheet tabs", error);
      this.setState({
        processing: false,
        connectError: error.result?.error?.message ||
          error.message ||
          "Unable to add the missing tabs."
      });
    }
  };

  createSpreadsheet = async () => {
    this.setState({ processing: true, connectError: "" });
    try {
      const response = await this.withTokenRefresh(() =>
        window.gapi.client.sheets.spreadsheets.create({
          resource: {
            properties: { title: "Expenses tracker" },
            sheets: requiredSheetNames.map(title => ({
              properties: { title: title }
            }))
          }
        })
      );
      const spreadsheet = response.result;
      const expensesSheet = spreadsheet.sheets.find(
        sheet => sheet.properties.title === "Expenses"
      );
      const categories = [
        "Groceries",
        "Restaurants",
        "Car",
        "Hobbies",
        "Household",
        "Shopping",
        "Health",
        "Entertainment",
        "Transport",
        "Bambino",
        "Travel"
      ];
      await this.withTokenRefresh(() =>
        window.gapi.client.sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: spreadsheet.spreadsheetId,
          valueInputOption: "USER_ENTERED",
          data: [
            {
              range: "Data!A1:A4",
              values: [["Accounts"], ["Cash"], ["Card"], ["Bank"]]
            },
            {
              range: "Data!E1:E12",
              values: [["Categories"], ...categories.map(category => [category])]
            },
            {
              range: "Expenses!A1:E1",
              values: [["Date", "Description", "Account", "Category", "Amount"]]
            },
            {
              range: "Current!H1",
              values: [[
                '=SUMIFS(Expenses!E2:E, Expenses!A2:A, ">="&DATE(YEAR(TODAY()),MONTH(TODAY()),1), Expenses!A2:A, "<"&EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),1))'
              ]]
            },
            {
              range: "Previous!H1",
              values: [[
                '=SUMIFS(Expenses!E2:E, Expenses!A2:A, ">="&EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),-1), Expenses!A2:A, "<"&DATE(YEAR(TODAY()),MONTH(TODAY()),1))'
              ]]
            }
          ]
        })
      );
      await this.withTokenRefresh(() =>
        window.gapi.client.sheets.spreadsheets.batchUpdate({
          spreadsheetId: spreadsheet.spreadsheetId,
          resource: {
            requests: [{
              repeatCell: {
                range: {
                  sheetId: expensesSheet.properties.sheetId,
                  startColumnIndex: 0,
                  endColumnIndex: 1
                },
                cell: {
                  userEnteredFormat: {
                    numberFormat: { type: "DATE", pattern: "yyyy-mm-dd" }
                  }
                },
                fields: "userEnteredFormat.numberFormat"
              }
            }]
          }
        })
      );
      await this.connectSpreadsheet(
        spreadsheet.spreadsheetId,
        spreadsheet.properties.title
      );
    } catch (error) {
      console.error("Unable to create spreadsheet", error);
      this.setState({
        processing: false,
        connectError: error.result?.error?.message ||
          error.message ||
          "Unable to create a spreadsheet."
      });
    }
  };

  handleChangeSheet = () => {
    this.expensesSheetId = null;
    this.setState({
      spreadsheetId: null,
      spreadsheetName: "",
      connectError: "",
      missingTabs: [],
      pendingSpreadsheetId: null,
      pendingSpreadsheetName: "",
      accounts: [],
      categories: [],
      expenses: [],
      currentMonth: undefined,
      previousMonth: undefined,
      showExpenseForm: false,
      expense: {}
    });
  };

  onKeyPressed = (e) => {
    if (this.state.signedIn === true && this.state.spreadsheetId) {
      if (this.state.showExpenseForm === false) {
        if (e.keyCode === 65) { // a
          this.onExpenseNew()
        }
      } else {
        if (e.keyCode === 27) { // escape
          this.handleExpenseCancel()
        }
      }
    }
  }

  handleExpenseSubmit = () => {
    this.setState({ processing: true, showExpenseForm: false });
    const submitAction = (this.state.expense.id
      ? this.update
      : this.append).bind(this);
    submitAction(this.state.expense).then(
      () => {
        this.snackbar?.show({
          message: `Expense ${this.state.expense.id ? "updated" : "added"}!`
        });
        this.load();
      },
      error => {
        console.error("Error saving expense", error);
        this.setState({ processing: false });
        this.snackbar?.show({
          message:
            error.result?.error?.message ||
            error.message ||
            "Unable to save expense."
        });
      }
    );
  }

  handleExpenseChange = (attribute, value) => {
    this.setState({
      expense: Object.assign({}, this.state.expense, { [attribute]: value })
    });
  }

  handleExpenseDelete = async (expense) => {
    this.setState({ processing: true, showExpenseForm: false });
    try {
      const rowMatch = /^Expenses!A(\d+)$/.exec(expense.id);
      if (!rowMatch) {
        throw new Error("Unable to determine the expense row.");
      }

      const expenseRow = Number(rowMatch[1]);
      const sheetId = await this.getExpensesSheetId();
      await this.withTokenRefresh(() =>
        window.gapi.client.sheets.spreadsheets.batchUpdate({
          spreadsheetId: this.state.spreadsheetId,
          resource: {
            requests: [
              {
                deleteDimension: {
                  range: {
                    sheetId: sheetId,
                    dimension: "ROWS",
                    startIndex: expenseRow - 1,
                    endIndex: expenseRow
                  }
                }
              }
            ]
          }
        })
      );
      this.snackbar?.show({ message: "Expense deleted!" });
      this.load();
    } catch (error) {
      console.error("Error deleting expense", error);
      this.setState({ processing: false });
      this.snackbar.show({
        message:
          error.result?.error?.message ||
          error.message ||
          "Unable to delete expense."
      });
    }
  }

  async getExpensesSheetId() {
    if (this.expensesSheetId !== null) {
      return this.expensesSheetId;
    }

    const response = await this.withTokenRefresh(() =>
      window.gapi.client.sheets.spreadsheets.get({
        spreadsheetId: this.state.spreadsheetId,
        fields: "sheets.properties(sheetId,title)"
      })
    );
    const sheet = (response.result.sheets || []).find(
      item => item.properties.title === "Expenses"
    );
    if (!sheet) {
      throw new Error('The spreadsheet is missing the "Expenses" tab.');
    }

    this.expensesSheetId = sheet.properties.sheetId;
    return this.expensesSheetId;
  }

  handleExpenseSelect = (expense) => {
    this.setState({ expense: expense, showExpenseForm: true });
  }

  handleExpenseCancel = () => {
    this.setState({ showExpenseForm: false });
  }

  onExpenseNew() {
    const now = new Date();
    this.setState({
      showExpenseForm: true,
      expense: {
        amount: "",
        description: "",
        date: `${now.getFullYear()}-${now.getMonth() < 9
          ? "0" + (now.getMonth() + 1)
          : now.getMonth() + 1}-${now.getDate() < 10
          ? "0" + now.getDate()
          : now.getDate()}`,
        category: this.state.categories[0],
        account: this.state.accounts[0]
      }
    });
  }

  parseExpense(value = [], index) {
    return {
      id: `Expenses!A${index + 2}`,
      date: normalizeExpenseDate(value[0]),
      description: value[1] || "",
      category: value[3] || "",
      amount: String(value[4] || "").replace(",", ""),
      account: value[2] || ""
    };
  }

  formatExpense(expense) {
    return [
      `=DATE(${expense.date.substr(0, 4)}, ${expense.date.substr(
        5,
        2
      )}, ${expense.date.substr(-2)})`,
      expense.description,
      expense.account,
      expense.category,
      expense.amount
    ];
  }

  append(expense) {
    return this.withTokenRefresh(() =>
      window.gapi.client.sheets.spreadsheets.values.append({
        spreadsheetId: this.state.spreadsheetId,
        range: "Expenses!A1",
        valueInputOption: "USER_ENTERED",
        insertDataOption: "INSERT_ROWS",
        values: [this.formatExpense(expense)]
      })
    );
  }

  update(expense) {
    return this.withTokenRefresh(() =>
      window.gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: this.state.spreadsheetId,
        range: expense.id,
        valueInputOption: "USER_ENTERED",
        values: [this.formatExpense(expense)]
      })
    );
  }

  load() {
    if (!this.state.spreadsheetId) {
      return Promise.resolve();
    }

    return this.withTokenRefresh(() =>
      window.gapi.client.sheets.spreadsheets.values.batchGet({
        spreadsheetId: this.state.spreadsheetId,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "SERIAL_NUMBER",
        ranges: [
          "Data!A2:A50",
          "Data!E2:E50",
          "Expenses!A2:F",
          "Current!H1",
          "Previous!H1"
        ]
      })
    )
      .then(response => {
        const valueRanges = response.result.valueRanges;
        const accounts = (valueRanges[0].values || []).map(
          items => items[0]
        );
        const categories = (valueRanges[1].values || []).map(
          items => items[0]
        );
        this.setState({
          accounts: accounts,
          categories: categories,
          expenses: (valueRanges[2].values || [])
            .map(this.parseExpense)
            .reverse()
            .slice(0, 30),
          processing: false,
          currentMonth: valueRanges[3].values?.[0]?.[0] || "0",
          previousMonth: valueRanges[4].values?.[0]?.[0] || "0"
        });
      })
      .catch(error => {
        console.error("Error loading expenses", error);
        const status = error.status || error.result?.error?.code;
        const message = status === 401 || status === 403
          ? "Unable to load expenses. Please sign in again."
          : error.result?.error?.message ||
            error.message ||
            "Unable to load expenses.";
        this.setState({ processing: false });
        this.snackbar?.show({ message: message });
      });
  }

  render() {
    return (
      <div>
        <header className="mdc-toolbar mdc-toolbar--fixed">
          <div className="mdc-toolbar__row">
            <section className="mdc-toolbar__section mdc-toolbar__section--align-start">
              <span className="mdc-toolbar__title">Expenses</span>
            </section>
            <section
              className="mdc-toolbar__section mdc-toolbar__section--align-end"
              role="toolbar"
            >
              {!this.state.configurationError && this.state.signedIn === false &&
                <button
                  type="button"
                  className="material-icons mdc-toolbar__icon"
                  aria-label="Sign in"
                  onClick={this.handleSignIn}
                >
                  perm_identity
                </button>}
              {this.state.signedIn &&
                <button
                  type="button"
                  className="material-icons mdc-toolbar__icon"
                  aria-label="Sign out"
                  onClick={this.handleSignOut}
                >
                  exit_to_app
                </button>}
            </section>
          </div>
        </header>
        <div className="toolbar-adjusted-content">
          {this.state.signedIn === undefined && <LoadingBar />}
          {this.state.configurationError &&
            <div className="center" role="alert">
              {this.state.configurationError}
            </div>}
          {!this.state.configurationError && this.state.signedIn === false &&
            <main className="welcome" aria-labelledby="welcome-title">
              <section className="welcome-card">
                <div className="welcome-icon material-icons" aria-hidden="true">
                  account_balance_wallet
                </div>
                <p className="welcome-eyebrow">Private, simple expense tracking</p>
                <h1 id="welcome-title">Know where your money goes</h1>
                <p className="app-description">
                  Add expenses, review monthly totals, and keep your records in a
                  Google spreadsheet that you own.
                </p>
                <div className="welcome-features">
                  <span><b>01</b> Sign in securely</span>
                  <span><b>02</b> Choose or create a sheet</span>
                  <span><b>03</b> Track every expense</span>
                </div>
                {this.state.sessionExpired &&
                  <p role="alert">Session expired, tap to sign in.</p>}
                {this.state.connectError &&
                  <p role="alert">{this.state.connectError}</p>}
                <button
                  className="mdc-button mdc-button--raised sign-in"
                  aria-label="Sign in"
                  onClick={this.handleSignIn}
                >
                  <span className="material-icons" aria-hidden="true">login</span>
                  Sign in with Google
                </button>
              </section>
            </main>}
          {this.state.signedIn && this.renderBody()}
        </div>
        <footer className="site-footer">
          <span>Expense Tracker</span>
          <nav aria-label="Legal">
            <a href="./privacy.html">Privacy Policy</a>
            <a href="./terms.html">Terms</a>
          </nav>
        </footer>
        <div
          ref={el => {
            if (el) {
              this.snackbar = new MDCSnackbar(el);
            }
          }}
          className="mdc-snackbar"
          aria-live="assertive"
          aria-atomic="true"
          aria-hidden="true"
        >
          <div className="mdc-snackbar__text" />
          <div className="mdc-snackbar__action-wrapper">
            <button
              type="button"
              className="mdc-button mdc-snackbar__action-button"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
    );
  }

  renderBody() {
    if (this.state.processing) return <LoadingBar />;
    if (!this.state.spreadsheetId) return this.renderConnectScreen();
    else
      return (
        <div className="content">
          {this.renderExpenses()}
        </div>
      );
  }

  renderConnectScreen() {
    return (
      <div className="center sheet-connect">
        <h2>Connect your spreadsheet</h2>
        {this.state.accountEmail && <p>{this.state.accountEmail}</p>}
        {this.state.connectError &&
          <p role="alert">{this.state.connectError}</p>}
        {this.state.missingTabs.length > 0 &&
          <button
            className="mdc-button"
            onClick={this.addMissingTabs}
          >
            Add missing tabs
          </button>}
        <button
          className="mdc-button"
          onClick={this.openSpreadsheetPicker}
        >
          Choose a spreadsheet
        </button>
        <button
          className="mdc-button"
          onClick={this.createSpreadsheet}
        >
          Create a new sheet for me
        </button>
      </div>
    );
  }

  renderExpenses() {
    if (this.state.showExpenseForm)
      return (
        <ExpenseForm
          categories={this.state.categories}
          accounts={this.state.accounts}
          expense={this.state.expense}
          onSubmit={this.handleExpenseSubmit}
          onCancel={this.handleExpenseCancel}
          onDelete={this.handleExpenseDelete}
          onChange={this.handleExpenseChange}
        />
      );
    else
      return (
        <div>
          <div className="mdc-card">
            <section className="mdc-card__primary">
              <h2 className="mdc-card__subtitle">This month you've spent:</h2>
              <h1 className="mdc-card__title mdc-card__title--large center">
                {this.state.currentMonth}
              </h1>
            </section>
            <section className="mdc-card__supporting-text">
              Previous month: {this.state.previousMonth}
            </section>
          </div>
          <div className="connected-spreadsheet">
            <a
              href={`https://docs.google.com/spreadsheets/d/${this.state.spreadsheetId}/edit`}
              target="_blank"
              rel="noreferrer"
            >
              {this.state.spreadsheetName || "Open spreadsheet"}
            </a>
            <button className="mdc-button" onClick={this.handleChangeSheet}>
              Change sheet
            </button>
          </div>
          <ExpenseList
            expenses={this.state.expenses}
            onSelect={this.handleExpenseSelect}
          />
          <button
            onClick={() => this.onExpenseNew()}
            className="mdc-fab app-fab--absolute material-icons"
            aria-label="Add expense"
          >
            <span className="mdc-fab__icon">add</span>
          </button>
        </div>
      );
  }
}

export default App;
