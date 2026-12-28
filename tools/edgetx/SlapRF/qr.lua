-- Standalone On-Demand ISO/IEC 18004 QR Encoder (Byte Mode, ECC Level L, Versions 1..4)
-- Zero resident RAM when closed; uses bit-packed rows & zero `table.*` globals for Monochrome Boxer compatibility.
local band, bor, bxor, bt, ls, rs = bit32.band, bit32.bor, bit32.bxor, bit32.btest, bit32.lshift, bit32.rshift
local sbyte, sgsub = string.byte, string.gsub

-- Version table (ECC Level L, single RS block for V1..V4): { N, dataCw, ecCw, alignCenter }
local VERS = {
  { 21, 19,  7,  0 },
  { 25, 34, 10, 18 },
  { 29, 55, 15, 22 },
  { 33, 80, 20, 26 },
}

-- Precomputed BCH(15,5) ^ 0x5412 Format Information words for ECC Level L (01) + Mask 0..7
local FMT_L = { 0x77C4, 0x72F3, 0x7DAA, 0x789D, 0x662F, 0x6318, 0x6C41, 0x6976 }

local function rsCompute(data, dLen, ecLen)
  local exp, log = {}, {}
  local x = 1
  for i = 0, 254 do
    exp[i] = x
    log[x] = i
    x = x * 2
    if x >= 256 then x = bxor(x, 0x11D) end
  end
  for i = 255, 510 do exp[i] = exp[i - 255] end

  local gen = { [0] = 1 }
  for i = 0, ecLen - 1 do
    gen[i + 1] = 0
    for j = i + 1, 1, -1 do
      local v = gen[j]
      local prev = gen[j - 1]
      gen[j] = bxor(v, prev > 0 and exp[log[prev] + i] or 0)
    end
  end

  local rem = {}
  for i = 1, ecLen do rem[i] = 0 end
  for i = 1, dLen do
    local factor = bxor(data[i], rem[1])
    for j = 1, ecLen - 1 do rem[j] = rem[j + 1] end
    rem[ecLen] = 0
    if factor > 0 then
      local lf = log[factor]
      for j = 1, ecLen do
        local g = gen[j]
        if g > 0 then rem[j] = bxor(rem[j], exp[lf + log[g]]) end
      end
    end
  end
  return rem
end

local function escapeWifi(s)
  if not s or s == "" then return "" end
  return (sgsub(s, "([\\;,:\"])", "\\%1"))
end

local function wifiPayload(ssid, pass)
  return "WIFI:S:" .. escapeWifi(ssid) .. ";T:WPA;P:" .. escapeWifi(pass or "") .. ";H:false;;"
end

local function encode(str)
  local s = str or ""
  local len = #s
  local ver
  for v = 1, #VERS do
    if len <= VERS[v][2] - 2 then ver = VERS[v]; break end
  end
  if not ver then
    s = string.sub(s, 1, 78)
    len = #s
    ver = VERS[4]
  end

  local N, dataCw, ecCw, alignC = ver[1], ver[2], ver[3], ver[4]

  -- 1) Build Byte-mode (0100) + 8-bit length + payload + 4-bit 0000 terminator + 0xEC/0x11 pad
  local cw = {}
  cw[1] = bor(0x40, rs(len, 4))
  local prevLo = band(len, 0x0F)
  for i = 1, len do
    local b = sbyte(s, i)
    cw[i + 1] = bor(ls(prevLo, 4), rs(b, 4))
    prevLo = band(b, 0x0F)
  end
  cw[len + 2] = ls(prevLo, 4)
  local padAlt = true
  for i = len + 3, dataCw do
    cw[i] = padAlt and 0xEC or 0x11
    padAlt = not padAlt
  end

  local ecc = rsCompute(cw, dataCw, ecCw)
  local totCw = dataCw + ecCw
  for i = 1, ecCw do cw[dataCw + i] = ecc[i] end

  -- 2) Bit-packed N x N value & reservation grids (lo = cols 0..30, hi = cols 31..32)
  local vLo, vHi, rLo, rHi = {}, {}, {}, {}
  for r = 1, N do vLo[r], vHi[r], rLo[r], rHi[r] = 0, 0, 0, 0 end

  local function setMod(r, c, dark, res)
    if r < 0 or r >= N or c < 0 or c >= N then return end
    local ri = r + 1
    if c < 31 then
      local m = ls(1, c)
      if res then rLo[ri] = bor(rLo[ri], m) end
      if dark then vLo[ri] = bor(vLo[ri], m) else vLo[ri] = band(vLo[ri], bxor(0x7FFFFFFF, m)) end
    else
      local m = ls(1, c - 31)
      if res then rHi[ri] = bor(rHi[ri], m) end
      if dark then vHi[ri] = bor(vHi[ri], m) else vHi[ri] = band(vHi[ri], bxor(0x7FFFFFFF, m)) end
    end
  end

  local function isRes(r, c)
    local ri = r + 1
    if c < 31 then return bt(rLo[ri], ls(1, c)) end
    return bt(rHi[ri], ls(1, c - 31))
  end

  -- Finder patterns + separators at (0,0), (0,N-7), (N-7,0)
  local fPos = { 0, 0, 0, N - 7, N - 7, 0 }
  for k = 1, 5, 2 do
    local fr, fc = fPos[k], fPos[k + 1]
    for dr = -1, 7 do
      for dc = -1, 7 do
        local dark = (dr >= 0 and dr <= 6 and dc >= 0 and dc <= 6)
          and (dr == 0 or dr == 6 or dc == 0 or dc == 6 or (dr >= 2 and dr <= 4 and dc >= 2 and dc <= 4))
        setMod(fr + dr, fc + dc, dark, true)
      end
    end
  end

  -- Alignment pattern for V2..V4
  if alignC > 0 then
    for dr = -2, 2 do
      for dc = -2, 2 do
        local ad = math.max(math.abs(dr), math.abs(dc))
        setMod(alignC + dr, alignC + dc, ad ~= 1, true)
      end
    end
  end

  -- Timing patterns on row 6 and col 6
  for i = 8, N - 9 do
    local dark = (i % 2 == 0)
    setMod(6, i, dark, true)
    setMod(i, 6, dark, true)
  end

  -- Dark module & reserve Format Information slots
  setMod(N - 8, 8, true, true)
  for i = 0, 8 do
    if i ~= 6 then
      if not isRes(8, i) then setMod(8, i, false, true) end
      if not isRes(i, 8) then setMod(i, 8, false, true) end
    end
  end
  for i = 0, 7 do
    setMod(8, N - 1 - i, false, true)
    if i < 7 then setMod(N - 1 - i, 8, false, true) end
  end

  -- 3) Zig-zag codeword placement + Mask 0 ((r + c) % 2 == 0)
  local bitIdx, maxBits = 0, totCw * 8
  local upward = true
  local col = N - 1
  while col >= 1 do
    if col == 6 then col = 5 end
    for step = 0, N - 1 do
      local r = upward and (N - 1 - step) or step
      for dx = 0, 1 do
        local c = col - dx
        if not isRes(r, c) then
          local dark = false
          if bitIdx < maxBits then
            local b = cw[math.floor(bitIdx / 8) + 1]
            dark = bt(b, ls(1, 7 - (bitIdx % 8)))
            bitIdx = bitIdx + 1
          end
          if (r + c) % 2 == 0 then dark = not dark end
          setMod(r, c, dark, false)
        end
      end
    end
    upward = not upward
    col = col - 2
  end

  -- 4) Stamp Format Information bits for ECC Level L + Mask 0 (FMT_L[1] = 0x77C4)
  local fmt = FMT_L[1]
  local tlR = { 0, 1, 2, 3, 4, 5, 7, 8, 8, 8, 8, 8, 8, 8, 8 }
  local tlC = { 8, 8, 8, 8, 8, 8, 8, 8, 7, 5, 4, 3, 2, 1, 0 }
  for b = 0, 14 do
    local d = bt(fmt, ls(1, b))
    setMod(tlR[b + 1], tlC[b + 1], d, true)
    if b < 8 then
      setMod(8, N - 1 - b, d, true)
    else
      setMod(N - 15 + b, 8, d, true)
    end
  end

  return {
    n = N,
    lo = vLo,
    hi = vHi,
    get = function(r, c)
      if r < 0 or r >= N or c < 0 or c >= N then return false end
      if c < 31 then return bt(vLo[r + 1], ls(1, c)) end
      return bt(vHi[r + 1], ls(1, c - 31))
    end,
  }
end

return { encode = encode, wifiPayload = wifiPayload }
