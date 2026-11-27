#!/usr/bin/env node
/**
 * Cross-platform Chrome Web Store packager for TabGroup Expander.
 *
 * Validates manifest.json, icons, and runtime assets, then builds a clean
 * POSIX-compatible ZIP archive at dist/tab-group-expander-v<version>.zip
 * containing ONLY runtime extension files with manifest.json at archive root.
 *
 * Zero external dependencies — works on Windows, macOS, and Linux.
 */

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");

const RUNTIME_FILES = [
  "manifest.json",
  "background.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "sidepanel.html",
  "sidepanel.css",
  "sidepanel.js",
];

const EXPECTED_PERMISSIONS = new Set(["tabs", "tabGroups", "sidePanel"]);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Standard IEEE 802.3 CRC32 lookup table for ZIP entries
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let bit = 0; bit < 8; bit += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Creates a standard ZIP archive buffer using DEFLATE (or STORE when smaller)
 * and POSIX forward-slash paths.
 *
 * @param {Array<{ name: string, data: Buffer, mtime: Date }>} entries
 * @returns {Buffer}
 */
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = entry.data;
    const checksum = crc32(raw);
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime);

    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : raw;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8); // compression method
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // version made by: UNIX / 2.0
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs (-rw-r--r--)
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);

  // End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

function fail(message) {
  console.error(`[package] ERROR: ${message}`);
  process.exit(1);
}

function validatePngIcon(relPath, expectedSize) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`Missing icon file: ${relPath}`);
  }
  const buf = fs.readFileSync(fullPath);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail(`Icon is not a valid PNG file: ${relPath}`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== expectedSize || height !== expectedSize) {
    fail(
      `Icon ${relPath} is ${width}x${height}, expected ${expectedSize}x${expectedSize}`
    );
  }
}

function validateExtension() {
  const manifestPath = path.join(ROOT_DIR, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    fail("manifest.json not found at repository root.");
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  if (manifest.manifest_version !== 3) {
    fail(`Expected manifest_version 3, got ${manifest.manifest_version}`);
  }
  if (!manifest.name || typeof manifest.name !== "string") {
    fail("manifest.name is missing.");
  }
  if (!manifest.version || !/^\d+(\.\d+){0,3}$/.test(manifest.version)) {
    fail(`Invalid manifest.version: "${manifest.version}"`);
  }
  if (!manifest.description || manifest.description.length > 132) {
    fail(
      `manifest.description must be 1–132 characters (got ${manifest.description?.length ?? 0}).`
    );
  }

  const perms = manifest.permissions ?? [];
  for (const perm of perms) {
    if (!EXPECTED_PERMISSIONS.has(perm)) {
      fail(`Unexpected permission in manifest.json: "${perm}"`);
    }
  }

  for (const size of [16, 48, 128]) {
    const iconPath = manifest.icons?.[String(size)];
    const actionIconPath = manifest.action?.default_icon?.[String(size)];
    if (!iconPath) fail(`manifest.icons["${size}"] is missing.`);
    if (!actionIconPath) fail(`manifest.action.default_icon["${size}"] is missing.`);
    validatePngIcon(iconPath, size);
    validatePngIcon(actionIconPath, size);
  }

  for (const relPath of RUNTIME_FILES) {
    const fullPath = path.join(ROOT_DIR, relPath);
    if (!fs.existsSync(fullPath)) {
      fail(`Required runtime file missing: ${relPath}`);
    }
  }

  // Guard against leftover debug console.log statements
  for (const jsFile of ["background.js", "popup.js", "sidepanel.js"]) {
    const source = fs.readFileSync(path.join(ROOT_DIR, jsFile), "utf8");
    if (/\bconsole\.log\s*\(/.test(source)) {
      fail(`Found leftover console.log() in ${jsFile}`);
    }
  }

  return manifest;
}

function collectArchiveEntries() {
  const relPaths = [...RUNTIME_FILES];

  const iconsDir = path.join(ROOT_DIR, "icons");
  if (!fs.existsSync(iconsDir)) {
    fail("icons/ directory is missing.");
  }
  const iconFiles = fs
    .readdirSync(iconsDir)
    .filter((file) => file.toLowerCase().endsWith(".png"))
    .sort();

  for (const file of iconFiles) {
    relPaths.push(`icons/${file}`);
  }

  return relPaths.map((posixName) => {
    const fullPath = path.join(ROOT_DIR, ...posixName.split("/"));
    const stat = fs.statSync(fullPath);
    return {
      name: posixName,
      data: fs.readFileSync(fullPath),
      mtime: stat.mtime,
    };
  });
}

function main() {
  const manifest = validateExtension();
  const entries = collectArchiveEntries();
  const zipBuffer = buildZip(entries);

  fs.mkdirSync(DIST_DIR, { recursive: true });
  const zipFileName = `tab-group-expander-v${manifest.version}.zip`;
  const zipOutPath = path.join(DIST_DIR, zipFileName);
  fs.writeFileSync(zipOutPath, zipBuffer);

  console.log(`Packaged ${manifest.name} v${manifest.version}`);
  console.log(`Output: ${path.relative(ROOT_DIR, zipOutPath)} (${zipBuffer.length} bytes)`);
  console.log("Entries:");
  for (const entry of entries) {
    console.log(`  - ${entry.name} (${entry.data.length} bytes)`);
  }
}

main();
