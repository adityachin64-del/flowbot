# Google Sheets integration setup

## One-time FlowBot owner setup

Normal FlowBot customers do **not** need a Google Cloud project, API key, OAuth client, or developer setup. FlowBot owns the OAuth application; each customer connects their own Google account from the Integrations section.

1. In Google Cloud Console, create/select FlowBot's Google Cloud project.
2. Enable the **Google Sheets API** and **Google Drive API** (Drive is used only to list spreadsheet names and IDs).
3. Configure the OAuth consent screen with the FlowBot product name, support email, and privacy-policy / terms URLs. Add the Sheets scope `https://www.googleapis.com/auth/spreadsheets`, the Drive metadata scope `https://www.googleapis.com/auth/drive.metadata.readonly`, and email identity scope. Existing users must reconnect once to grant the additional metadata scope.
4. Create an OAuth 2.0 **Web application** client. Add this exact authorized redirect URI: `https://flochatbot.com/api/integrations/google-sheets/callback`.
5. Add these Vercel environment variables to the backend deployment:
   - `GOOGLE_SHEETS_CLIENT_ID`
   - `GOOGLE_SHEETS_CLIENT_SECRET`
   - `GOOGLE_SHEETS_REDIRECT_URI=https://flochatbot.com/api/integrations/google-sheets/callback`
   - `GOOGLE_SHEETS_TOKEN_ENCRYPTION_KEY` — generate a 32-byte key with `openssl rand -hex 32`.
6. Redeploy the backend after setting the variables. Google may require OAuth app verification before unrestricted public use because Sheets access is a sensitive scope. Until verification, add customer accounts as test users in the consent screen.

## Customer connection steps

1. Open the FlowBot flow builder and select **Integrations**.
2. Under **Google Sheets**, click **Connect Google Account**.
3. Choose the Google account and approve access.
4. Create or open a Google spreadsheet. Put column names in the first row (for example: Name, Phone, Email, Status).
5. Add a Google Sheets block to the flow, paste the spreadsheet URL, and enter the worksheet tab name (usually `Sheet1`).
6. Configure the action and map fields to FlowBot variables. Example for Add Row:
   `{"Name":"{name}","Phone":"{phone}","Email":"{email}"}`

## Available blocks

- **Add Row** — append a row using the first-row column headers.
- **Find Row** — find the first row matching a column and value; its two branches are Found / Not found.
- **Update Row** — find a row, then update mapped columns.
- **Get Rows** — read the worksheet rows into the configured output variable.

## AI Employee Google Sheets access

After connecting Google, the AI Employee can list the user's spreadsheets, inspect worksheets, read ranges, write or append values, find matching rows, update or delete matching rows, clear ranges, and create/delete/rename worksheets. It also discovers Google Sheets links placed in the Flow canvas/configuration and uploaded PDF source text, treating those linked sheets as the owner's preferred data sources. The AI Employee uses the Flow/PDF business instructions and recent customer conversation to decide which customer, lead, order, booking or other business facts should be recorded, maps those facts to actual sheet headers, checks for an existing record before appending, and updates matching records where identity is clear. Ordinary chat and information-only questions do not cause writes. Destructive actions require explicit intent and a uniquely identifiable target; ambiguous records are clarified. Customers do not need to provide column names, A1 ranges, IDs or JSON. The connected Google account's permissions remain the access boundary.

Google refresh tokens are encrypted at rest in PostgreSQL and are never sent to the browser. Disconnecting in FlowBot removes the stored connection; customers can also revoke FlowBot access from their Google Account security settings.
