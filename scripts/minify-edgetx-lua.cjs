#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const vendorDir = path.resolve(__dirname, '..', 'cmd', 'edgetx-sim', 'assets', 'vendor', 'luamin');
global.luaparse = require(path.join(vendorDir, 'luaparse.js'));
const luamin = require(path.join(vendorDir, 'luamin.js'));

const TNS_HEADER_RE = /^(--[^\r\n]*TNS\|[^\r\n]*\|TNE[^\r\n]*)(?:\r?\n|$)/;

/**
 * Minifies an EdgeTX Lua 5.2 source string using official luamin + luaparse,
 * preserving any leading EdgeTX Tools menu header (`-- TNS|...|TNE`) on line 1.
 *
 * @param {string} src
 * @returns {string}
 */
function minifyEdgeTXLua(src) {
  const m = TNS_HEADER_RE.exec(src);
  const min = luamin.minify(src);
  if (m && m[1]) {
    return m[1] + '\n' + min;
  }
  return min;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--json-stdin') {
    const rawIn = fs.readFileSync(0, 'utf8');
    const inputMap = JSON.parse(rawIn);
    const outMap = {};
    for (const [key, src] of Object.entries(inputMap)) {
      try {
        outMap[key] = minifyEdgeTXLua(src);
      } catch (err) {
        console.error(`luamin failed on ${key}: ${err && err.message ? err.message : err}`);
        process.exit(1);
      }
    }
    process.stdout.write(JSON.stringify(outMap));
  } else if (args[0] === '--batch') {
    const pairs = args.slice(1);
    if (pairs.length === 0 || pairs.length % 2 !== 0) {
      console.error('Usage: minify-edgetx-lua.cjs --batch <src1> <dst1> [<src2> <dst2> ...]');
      process.exit(2);
    }
    let count = 0;
    let rawBytes = 0;
    let minBytes = 0;
    for (let i = 0; i < pairs.length; i += 2) {
      const srcPath = pairs[i];
      const dstPath = pairs[i + 1];
      const src = fs.readFileSync(srcPath, 'utf8');
      let min;
      try {
        min = minifyEdgeTXLua(src);
      } catch (err) {
        console.error(`luamin failed on ${srcPath}: ${err && err.message ? err.message : err}`);
        process.exit(1);
      }
      fs.mkdirSync(path.dirname(dstPath), { recursive: true });
      fs.writeFileSync(dstPath, min, 'utf8');
      count += 1;
      rawBytes += Buffer.byteLength(src, 'utf8');
      minBytes += Buffer.byteLength(min, 'utf8');
    }
    process.stdout.write(`${count} ${rawBytes} ${minBytes}\n`);
  } else if (args.length === 2) {
    const [srcPath, dstPath] = args;
    const src = fs.readFileSync(srcPath, 'utf8');
    const min = minifyEdgeTXLua(src);
    fs.mkdirSync(path.dirname(dstPath), { recursive: true });
    fs.writeFileSync(dstPath, min, 'utf8');
  } else {
    console.error('Usage: minify-edgetx-lua.cjs (--json-stdin | --batch <src> <dst>... | <src.lua> <dst.lua>)');
    process.exit(2);
  }
}

module.exports = { minifyEdgeTXLua };
