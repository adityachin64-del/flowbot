// ============================================================
// Minimal spreadsheet reader (no deps) — the mirror of zip.js.
// readSheet(buffer, fileName) -> string[][] of cell text.
//
// An .xlsx is a zip of XML, so reading one needs an unzipper and
// two small XML walks. A .csv needs a quote-aware splitter. Both
// are short enough to keep here rather than take on a dependency,
// which is how the export side (zip.js, lead-export.js) was built.
// ============================================================
"use strict";

const zlib = require("zlib");

/* ----------------------------- unzip ----------------------------- */

// The central directory is at the tail, behind a comment of unknown length.
function endOfCentralDirectory(buf) {
  const floor = Math.max(0, buf.length - 66000); // 64K comment + the record itself
  for (let i = buf.length - 22; i >= floor; i--) if (buf.readUInt32LE(i) === 0x06054b50) return i;
  return -1;
}

function unzip(buf) {
  const eocd = endOfCentralDirectory(buf);
  if (eocd < 0) throw new Error("This file is not a readable .xlsx workbook.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (p === 0xffffffff) throw new Error("This workbook uses ZIP64. Save it again as .xlsx or export it as CSV.");
  const files = new Map();
  for (let i = 0; i < count && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    // Only the four parts a sheet is read from; a workbook carries plenty more.
    if (!/^(xl\/sharedStrings\.xml|xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/worksheets\/.+\.xml)$/.test(name)) continue;
    if (localOffset + 30 > buf.length) continue;
    // The local header repeats the name and extra fields with its own lengths.
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const data = buf.subarray(start, start + compressedSize);
    if (method !== 0 && method !== 8) continue;
    try { files.set(name, method === 0 ? data : zlib.inflateRawSync(data)); } catch { /* skip an unreadable part */ }
  }
  return files;
}

/* ------------------------------ xml ------------------------------ */

// &amp; is unescaped last so "&amp;lt;" survives as the text "&lt;".
const decodeXml = (value) => String(value)
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&amp;/g, "&");

const textOf = (xml) => [...String(xml).matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join("");

// Excel may store a long number in exponent form. A phone number written that way
// would otherwise import as "9.19876543210E+11", which dials nothing.
function plainNumber(value) {
  const match = String(value).match(/^(-?)(\d+)(?:\.(\d+))?[eE]\+?(\d+)$/);
  if (!match) return String(value);
  const [, sign, whole, frac = "", exponent] = match;
  const digits = whole + frac;
  const point = whole.length + Number(exponent);
  if (point >= digits.length) return sign + digits + "0".repeat(point - digits.length);
  return sign + digits.slice(0, point) + "." + digits.slice(point);
}

// "BC12" -> 54. Letters only; the row number is dropped.
function columnIndex(ref) {
  let n = 0;
  for (const ch of String(ref).replace(/[^A-Za-z]/g, "")) n = n * 26 + (ch.toUpperCase().charCodeAt(0) - 64);
  return n - 1;
}

function sharedStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => textOf(m[1] || ""));
}

function sheetMatrix(xml, strings) {
  const rows = [];
  for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cell of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[1] || "", body = cell[2] || "";
      const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "n";
      const ref = (attrs.match(/\br="([^"]+)"/) || [])[1] || "";
      let value = "";
      if (type === "s") value = strings[Number(textBetween(body, "v"))] ?? "";
      else if (type === "inlineStr" || type === "str") value = type === "str" ? decodeXml(textBetween(body, "v")) : textOf(body);
      else if (type === "b") value = textBetween(body, "v") === "1" ? "TRUE" : "FALSE";
      else value = plainNumber(decodeXml(textBetween(body, "v")));
      const at = ref ? columnIndex(ref) : cells.length;
      if (at < 0 || at > 4096) continue;
      while (cells.length < at) cells.push("");
      cells[at] = value;
    }
    rows.push(cells);
  }
  return rows;
}

const textBetween = (xml, tag) =>
  (String(xml).match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`)) || [])[1] || "";

// The first sheet in the workbook's own order, not the first file in the zip.
function firstWorksheetName(files) {
  const workbook = files.get("xl/workbook.xml")?.toString("utf8") || "";
  const relationId = (workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/) || [])[1];
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") || "";
  if (relationId) {
    for (const rel of rels.matchAll(/<Relationship\b([^>]*)\/>/g)) {
      const attrs = rel[1];
      if ((attrs.match(/\bId="([^"]+)"/) || [])[1] !== relationId) continue;
      const target = decodeXml((attrs.match(/\bTarget="([^"]+)"/) || [])[1] || "").replace(/^\/?xl\//, "").replace(/^\//, "");
      if (files.has("xl/" + target)) return "xl/" + target;
    }
  }
  return [...files.keys()].filter((name) => name.startsWith("xl/worksheets/"))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))[0] || "";
}

/* ------------------------------ csv ------------------------------ */

function parseCsv(text) {
  const head = text.split(/\r?\n/, 1)[0] || "";
  // Locale exports use ; or a tab; whichever appears most in the header row wins.
  const delimiter = [",", ";", "\t"]
    .map((ch) => [ch, head.split(ch).length])
    .sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') { field += ch; continue; }
      if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      continue;
    }
    if (ch === '"' && field === "") { quoted = true; continue; }
    if (ch === delimiter) { row.push(field); field = ""; continue; }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
      continue;
    }
    field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* ----------------------------- public ----------------------------- */

/**
 * @param {Buffer} buffer raw upload bytes
 * @param {string} fileName used only to tell CSV from XLSX when the bytes are ambiguous
 * @returns {string[][]} trimmed cell text, blank rows removed
 */
function readSheet(buffer, fileName = "") {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error("The uploaded file was empty.");
  const looksZipped = buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;
  let matrix;
  if (looksZipped) {
    const files = unzip(buffer);
    const sheet = firstWorksheetName(files);
    if (!sheet) throw new Error("No worksheet was found in this workbook.");
    matrix = sheetMatrix(files.get(sheet).toString("utf8"), sharedStrings(files.get("xl/sharedStrings.xml")?.toString("utf8")));
  } else if (/\.xlsx?$/i.test(fileName)) {
    // .xls (the old binary format) and .xlsx both end in "xls"-ish, but only .xlsx is a zip.
    throw new Error("Only .xlsx and .csv files can be read. Open this file in Excel and save it as .xlsx.");
  } else {
    matrix = parseCsv(buffer.toString("utf8").replace(/^﻿/, ""));
  }
  return matrix
    .map((row) => row.map((cell) => String(cell ?? "").trim()))
    .filter((row) => row.some((cell) => cell !== ""));
}

module.exports = { readSheet, parseCsv, plainNumber };
