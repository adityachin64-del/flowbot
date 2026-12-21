# Nirmal Medical Store — sample pharmacy bot

A worked example of an AI Employee that keeps a stock register in Google Sheets.
Staff message it in plain words, it writes the rows; it warns about expiry every
morning and tells the owner who changed what.

Everything here is sample data. Replace it with the real shop's.

## What is in this folder

| File | What it is |
|---|---|
| `Stock.csv` | The **Stock** tab — live inventory, one row per batch, 12 sample rows |
| `Expiry.csv` | The **Expiry** tab — the watch list, sorted soonest-first |
| `nirmal-medical-sop.pdf` | The business knowledge document the employee answers from |

## Setting it up

**1. Build the sheet.** In the Google Sheet, make two tabs named exactly `Stock`
and `Expiry`, then `File → Import → Upload` each CSV into its tab with
*Replace current sheet*. The tab names and the column headers both matter —
the employee matches on them.

**2. Connect Google.** FlowBot → Integrations → Google Sheets. The Google
account you connect must be able to open the spreadsheet.

**3. Create the bot.** Builder → Templates → **Nirmal Medical Store**. Open the
AI Employee Pro block and replace the spreadsheet URL in its business
instructions with your own sheet's URL.

**4. Set the owner's number.** Open the block's **Learning Center** and add the
WhatsApp number that should receive:

- the morning expiry list,
- the weekly low-stock list,
- one line for every change anyone makes to the register.

Without a number here the bot still works, but nobody is told anything.

**5. Upload the PDF.** In the same block, upload `nirmal-medical-sop.pdf` as the
business knowledge document. The sheet holds the stock; the PDF holds the rules
about it — batch handling, the expiry windows, what the bot must refuse.

**6. Pick a provider and activate.**

## What runs on its own

Two standing instructions on the block, both read by the daily cron:

| Check | Every | What it does |
|---|---|---|
| `expiry` | 24h | Reads the Expiry tab, reports what expired and what expires within 30 days, soonest first |
| `lowstock` | 168h | Reads Stock, lists batches down to 10 units or fewer |

They are written in plain language in the block's config, so you can change what
they watch without anyone touching the code. A batch already reported is not
reported again the next morning; a restock changes the expiry date, which makes
it a new warning.

## Trying it

Message the bot:

```
250 Amoxicillin 500mg capsules, batch B-1142, expiry March 2027, from Medline
```

It writes the row itself. Then ask `what is expiring` and it reads the register
rather than answering from memory.
