"use strict";

const MAX_PDF_BYTES = 12 * 1024 * 1024;
const MAX_PAGES = 8;
const MAX_TEXT_CHARS = 18000;
const INVOICE_TASK = `Read this invoice/document page accurately. Extract all visible invoice information, including supplier and customer names/addresses, GSTIN/VAT/tax IDs, invoice number, invoice date, due date, currency, line-item descriptions, quantities, unit prices, discounts, subtotal, tax rates and amounts, shipping/other charges, and grand total. Preserve table rows and exact numeric values. Mark any unclear value as [unclear] and never guess. Return concise structured plain text.`;

function cleanText(value) {
  return String(value || "").replace(/\\u0000/g, "").replace(/\\r/g, "").replace(/[ \\t]+/g, " ").trim();
}

async function readIncomingPdf(buffer, contentType, vision) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error("The PDF attachment was empty.");
  if (buffer.length > MAX_PDF_BYTES) throw new Error("This PDF is too large. Please send a PDF under 12 MB.");
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (mime && mime !== "application/pdf" && mime !== "application/octet-stream")
    throw new Error("Please send the invoice as a PDF document.");
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("This attachment is not a valid PDF.");

  const pdfParse = require("pdf-parse");
  const extractedPages = [];
  const parsed = await pdfParse(buffer, {
    pagerender: (page) => page.getTextContent({ normalizeWhitespace: false }).then((content) => {
      const rows = [];
      for (const item of content.items || []) {
        const value = String(item.str || "");
        if (!value.trim()) continue;
        const x = Number(item.transform?.[4]) || 0;
        const y = Number(item.transform?.[5]) || 0;
        const width = Number(item.width) || 0;
        let row = rows.find((entry) => Math.abs(entry.y - y) < 2.5);
        if (!row) { row = { y, items: [] }; rows.push(row); }
        row.items.push({ x, width, value });
      }
      const text = rows.sort((a, b) => b.y - a.y).map((row) => {
        row.items.sort((a, b) => a.x - b.x);
        let line = "", previous = null;
        for (const item of row.items) {
          if (previous) {
            const gap = item.x - (previous.x + previous.width);
            line += gap >= 22 ? "\\t" : gap >= 4 ? "  " : " ";
          }
          line += item.value;
          previous = item;
        }
        return line;
      }).join("\\n");
      extractedPages.push(text);
      return text;
    }),
  });
  const pageCount = Number(parsed.numpages) || extractedPages.length;
  if (!pageCount || pageCount > MAX_PAGES) throw new Error(`This PDF has ${pageCount || "an unknown number of"} pages. Please send an invoice with no more than ${MAX_PAGES} pages.`);

  const pages = extractedPages.length ? extractedPages : [String(parsed.text || "")];
  const readable = pages.filter((page) => cleanText(page).length >= 35);
  let result = "";
  if (readable.length) {
    result = pages.map((page, index) => page.trim() ? `[PDF page ${index + 1}]\\n${page.trim()}` : "").filter(Boolean).join("\\n\\n");
  }

  // OCR only pages with no useful text. Render them locally; neither the PDF nor
  // its pages are uploaded to a third-party file host.
  const unreadable = pages.map((page, index) => ({ page, index })).filter(({ page }) => cleanText(page).length < 35);
  if (unreadable.length) {
    let pdfjs, canvas;
    try {
      pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
      canvas = require("@napi-rs/canvas");
    } catch {
      throw new Error("Scanned PDF reading is not configured on this server. Please send a text-based PDF or contact support.");
    }
    const document = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
    const scanned = [];
    try {
      for (const { index } of unreadable) {
        const page = await document.getPage(index + 1);
        const viewport = page.getViewport({ scale: 1.45 });
        const width = Math.min(1800, Math.ceil(viewport.width));
        const scale = width / viewport.width;
        const sized = page.getViewport({ scale: 1.45 * scale });
        const surface = canvas.createCanvas(Math.ceil(sized.width), Math.ceil(sized.height));
        await page.render({ canvasContext: surface.getContext("2d"), viewport: sized }).promise;
        const png = await surface.encode("png");
        const text = await vision.readImage(Buffer.from(png), "image/png", INVOICE_TASK, { maxChars: 4200 });
        scanned.push(`[PDF page ${index + 1} — vision OCR]\\n${text}`);
      }
    } finally {
      await document.destroy().catch(() => {});
    }
    result = [result, ...scanned].filter(Boolean).join("\\n\\n");
  }
  result = result.slice(0, MAX_TEXT_CHARS);
  if (!result.trim()) throw new Error("No readable invoice content was found in this PDF.");
  return { text: result, pageCount, usedVision: unreadable.length > 0 };
}

module.exports = { readIncomingPdf, MAX_PDF_BYTES, MAX_PAGES, INVOICE_TASK };
