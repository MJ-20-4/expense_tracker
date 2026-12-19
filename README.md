# Expenses

A mobile-friendly expense tracker built with React. It stores data in a Google
Spreadsheet that each signed-in user connects to, so users control access to
their financial information. The app is a static site with no backend.

## Live app

Try the deployed app at [expenses-tracker-mj20.netlify.app](https://expenses-tracker-mj20.netlify.app).
Google sign-in is in production but has not completed OAuth verification, so
Google may show an unverified-app warning and applies its unverified-user cap.

## Features

- Track expenses across multiple accounts and categories.
- Review recent expenses and current/previous month totals.
- Pick an existing spreadsheet or create a personal expense tracker.
- Install the app as a Progressive Web App on supported devices.

## Screenshots

These screenshots were captured from the local app using mock Google API
responses and sample-only data. They do not show or modify a real account or
spreadsheet.

| Sign in | Connect a spreadsheet |
| --- | --- |
| <img src="./doc/screenshots/sign-in.png" width="440" alt="Expense Tracker sign-in screen"> | <img src="./doc/screenshots/connect-spreadsheet.png" width="440" alt="Choose or create a Google spreadsheet"> |

| Expense dashboard (desktop) | Expense dashboard (mobile) |
| --- | --- |
| <img src="./doc/screenshots/expenses-dashboard.png" width="440" alt="Desktop monthly totals and recent expenses"> | <img src="./doc/screenshots/expenses-mobile.png" width="220" alt="Mobile expense dashboard"> |

| Add an expense | Edit an expense |
| --- | --- |
| <img src="./doc/screenshots/add-expense.png" width="440" alt="Form for adding an expense"> | <img src="./doc/screenshots/edit-expense.png" width="440" alt="Form for editing or deleting an expense"> |

| Privacy Policy | Terms of Service |
| --- | --- |
| <img src="./doc/screenshots/privacy-policy.png" width="440" alt="Public privacy policy page"> | <img src="./doc/screenshots/terms-of-service.png" width="440" alt="Public terms of service page"> |

## Google Cloud setup

1. Enable the Google Sheets API and Google Picker API in a Google Cloud project.
2. Configure an OAuth 2.0 Web application client. Add the local and deployed
   origins to its authorized JavaScript origins.
3. Configure the OAuth consent screen for an **External** audience. While
   developing, keep it in **Testing** and add the accounts that need access as
   test users.
4. Create an API key restricted to the Picker API and to the app's local and
   deployed web origins. The API key is public in a browser app; restrict it as
   described.
5. Use the Cloud project number as `VITE_GOOGLE_APP_ID`.

The deployed app is currently in production but has not completed Google OAuth
verification. Unknown Google accounts can attempt to use it, but Google may
show an unverified-app warning and currently applies a 100-user lifetime cap
for this app's unapproved Drive access. Publishing is not the same as
verification; follow Google's review process to remove applicable restrictions.

The app requests the `drive.file` scope. Google Picker lets each signed-in user
choose a spreadsheet the app can access, and the app can create a new one for
them. It does not use a build-time spreadsheet ID.

## Run locally

1. Install the locked dependencies:

   ```sh
   npm ci
   ```

2. Create the local environment file and set its values:

   ```sh
   cp .env.example .env
   ```

   Set `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY`, and
   `VITE_GOOGLE_APP_ID` in `.env`.
3. Start the development server:

   ```sh
   npm start
   ```

The app is available at `http://localhost:5173`. Add that origin to the OAuth
client's authorized JavaScript origins and to the API key's website
restrictions.

## Spreadsheet setup

Choose **Choose a spreadsheet** to select an existing spreadsheet using Google
Picker. It must contain tabs named `Data`, `Expenses`, `Current`, and
`Previous`. If any are missing, the app lists the missing tabs and can add them
with the expected headers and formulas.

Choose **Create a new sheet for me** to create and initialize a spreadsheet
named `Expenses tracker`, with sample accounts and categories. Each connected
spreadsheet ID is saved in local storage under the signed-in Google account's
identity. The access token is never saved. Signing out clears the in-memory
expense data but keeps the account's saved spreadsheet choice.

Expense dates are requested from Sheets as unformatted values with
`SERIAL_NUMBER` date rendering. The app converts Sheets serial dates (based on
1899-12-30) into `yyyy-mm-dd` for the date input and displays them as
`dd/mm/yyyy`. New spreadsheets format the Expenses date column as `yyyy-mm-dd`.
Invalid date values display as empty instead of throwing.

## Build, test, and deploy to Netlify

Install dependencies and run the test suite before building:

```sh
npm ci
npm test
npm run build
```

The Vite production build is written to `build/`. Its relative asset base,
manifest icon paths, and service-worker URL support deployment below a
subpath.

To deploy on Netlify:

1. Push the repository to GitHub and import it as a new Netlify site.
2. Use the build command `npm ci && npm run build` and publish directory `build`
   (also configured in `netlify.toml`).
3. Add `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY`, and `VITE_GOOGLE_APP_ID`
   as Netlify environment variables for the production build.
4. Add the deployed site origin to the OAuth client's authorized JavaScript
   origins and to the API key's website restrictions.
5. In Google Auth Platform, choose an External audience. For restricted
   testing, use Testing status and add test-user accounts. For public access,
   publish the app and check the Audience and Verification Center pages for any
   unverified-app warning or user-cap restrictions.

The app's public home page and privacy policy are hosted at the deployed site;
the privacy policy is available at `/privacy.html` and the terms at `/terms.html`.
Google requires domain ownership verification and may require OAuth app
verification before users outside the test-user list can authorize access.

The `VITE_*` values are embedded in the static build and visible to users. Only
use a public OAuth client ID and a restricted API key; never put passwords,
private keys, or other server-side secrets in these variables. Keep `.env` out
of Git.

## License

This project is distributed under the MIT License. See [LICENSE](LICENSE).
