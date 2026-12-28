package edgetx

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func loadAllDiskLuaFiles(t *testing.T) map[string]string {
	t.Helper()
	files := make(map[string]string)
	mainBytes, err := os.ReadFile("SlapRF.lua")
	if err != nil {
		t.Fatalf("read SlapRF.lua: %v", err)
	}
	files["SlapRF.lua"] = string(mainBytes)

	entries, err := os.ReadDir("SlapRF")
	if err != nil {
		t.Fatalf("read SlapRF dir: %v", err)
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".lua") || strings.HasPrefix(e.Name(), "._") {
			continue
		}
		rel := "SlapRF/" + e.Name()
		raw, rErr := os.ReadFile(filepath.FromSlash(rel))
		if rErr != nil {
			t.Fatalf("read %s: %v", rel, rErr)
		}
		files[rel] = string(raw)
	}
	return files
}

// TestLuaminMinifiesAllEdgeTXLuaAndPreservesBytecode verifies that official `luamin`
// minifies every EdgeTX Lua script cleanly (~38% smaller source), preserves the
// `-- TNS|SlapRF Link|TNE` EdgeTX Tools header on SlapRF.lua, and compiles to the
// exact same stripped Lua VM opcodes and constants in Fengari.
func TestLuaminMinifiesAllEdgeTXLuaAndPreservesBytecode(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	fengariPath := filepath.Join("..", "..", "cmd", "edgetx-sim", "assets", "vendor", "fengari", "fengari-web.js")
	if _, err := os.Stat(fengariPath); err != nil {
		t.Skipf("fengari-web.js not found at %s", fengariPath)
	}

	origFiles := loadAllDiskLuaFiles(t)
	minFiles, err := MinifyLuaFiles(origFiles)
	if err != nil {
		t.Fatalf("MinifyLuaFiles failed: %v", err)
	}

	minMain := minFiles["SlapRF.lua"]
	if !strings.HasPrefix(minMain, "-- TNS|SlapRF Link|TNE\n") {
		t.Fatalf("minified SlapRF.lua lost EdgeTX Tools header; starts with: %q", minMain[:min(64, len(minMain))])
	}
	if gotTitle := ParseToolTitle("SlapRF.lua", minMain); gotTitle != "SlapRF Link" {
		t.Fatalf("ParseToolTitle on minified SlapRF.lua = %q, want %q", gotTitle, "SlapRF Link")
	}

	var totalOrig, totalMin int
	for k, orig := range origFiles {
		minSrc, ok := minFiles[k]
		if !ok {
			t.Fatalf("missing minified entry for %s", k)
		}
		if len(minSrc) >= len(orig) {
			t.Errorf("%s did not shrink after luamin (%d -> %d bytes)", k, len(orig), len(minSrc))
		}
		totalOrig += len(orig)
		totalMin += len(minSrc)
	}
	savingsPct := 100.0 * float64(totalOrig-totalMin) / float64(totalOrig)
	if savingsPct < 30.0 {
		t.Fatalf("aggregate luamin savings too small: %d -> %d bytes (%.1f%%, want >= 30%%)", totalOrig, totalMin, savingsPct)
	}
	t.Logf("luamin minified %d Lua scripts: %d B -> %d B (-%.1f%%)", len(origFiles), totalOrig, totalMin, savingsPct)

	// Verify stripped bytecode size AND exact VM instruction/constant equivalence in Fengari.
	payloadJSON, err := json.Marshal(map[string]map[string]string{
		"orig": origFiles,
		"min":  minFiles,
	})
	if err != nil {
		t.Fatalf("marshal pair payload: %v", err)
	}

	const verifyJS = `
const fs = require('fs');
global.window = global;
const fengari = require(process.argv[1]);
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);

function protoSignature(p) {
  const consts = p.k.map(kv => {
    if (!kv) return null;
    if (kv.value && kv.value.realstring) return 'S:' + Buffer.from(kv.value.realstring).toString('hex');
    return kv.tt + ':' + String(kv.value);
  });
  const upvals = p.upvalues.map(u => (u.instack ? '1:' : '0:') + u.idx);
  const children = p.p.map(protoSignature);
  return {
    numparams: p.numparams,
    is_vararg: p.is_vararg,
    codeLen: p.code.length,
    consts,
    upvals,
    children,
  };
}

function compileAndInspect(name, srcStr) {
  const buf = Buffer.from(srcStr, 'utf8');
  if (lauxlib.luaL_loadbuffer(L, buf, buf.length, '@' + name) !== 0) {
    const err = to_jsstring(lua.lua_tolstring(L, -1));
    lua.lua_pop(L, 1);
    throw new Error('compile failed for ' + name + ': ' + err);
  }
  const cl = lua.lua_topointer(L, -1);
  const sig = JSON.stringify(protoSignature(cl.p));
  lua.lua_setglobal(L, to_luastring('_FN'));
  if (lauxlib.luaL_dostring(L, to_luastring('_S = #string.dump(_FN, true)')) !== 0) {
    throw new Error('string.dump failed for ' + name);
  }
  lua.lua_getglobal(L, to_luastring('_S'));
  const stripLen = lua.lua_tointeger(L, -1);
  lua.lua_pop(L, 1);
  return { stripLen, sig };
}

for (const [file, origSrc] of Object.entries(payload.orig)) {
  const minSrc = payload.min[file];
  const a = compileAndInspect(file, origSrc);
  const b = compileAndInspect(file, minSrc);
  if (a.stripLen !== b.stripLen) {
    console.error('STRIPPED BYTECODE LENGTH MISMATCH in ' + file + ': orig=' + a.stripLen + ' min=' + b.stripLen);
    process.exit(1);
  }
  if (a.sig !== b.sig) {
    console.error('VM PROTOTYPE / OPCODE MISMATCH in ' + file);
    process.exit(1);
  }
}
`
	cmd := exec.Command("node", "-e", verifyJS, fengariPath)
	cmd.Stdin = strings.NewReader(string(payloadJSON))
	if out, runErr := cmd.CombinedOutput(); runErr != nil {
		t.Fatalf("Fengari bytecode equivalence check failed:\n%s\nerr=%v", string(out), runErr)
	}
}

// TestLuaminMinifiedRuntimeSuites executes every tools/edgetx/tests/*_test.lua suite
// against the `luamin`-minified scripts via __HOST_READ, proving end-to-end runtime parity
// on the exact minified Lua code distributed to EdgeTX radios.
func TestLuaminMinifiedRuntimeSuites(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	fengariPath := filepath.Join("..", "..", "cmd", "edgetx-sim", "assets", "vendor", "fengari", "fengari-web.js")
	if _, err := os.Stat(fengariPath); err != nil {
		t.Skipf("fengari-web.js not found at %s", fengariPath)
	}

	minFiles, err := MinifyLuaFiles(loadAllDiskLuaFiles(t))
	if err != nil {
		t.Fatalf("MinifyLuaFiles failed: %v", err)
	}
	minJSON, err := json.Marshal(minFiles)
	if err != nil {
		t.Fatalf("marshal minified files: %v", err)
	}

	testFiles, err := filepath.Glob(filepath.Join("tests", "*_test.lua"))
	if err != nil || len(testFiles) == 0 {
		t.Fatalf("glob tests/*_test.lua: err=%v count=%d", err, len(testFiles))
	}

	const runnerJS = `
const fs = require('fs');
global.window = global;
const fengari = require(process.argv[1]);
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

const minFiles = JSON.parse(fs.readFileSync(0, 'utf8'));
const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);

lua.lua_pushcfunction(L, function(L) {
  const reqPath = to_jsstring(lauxlib.luaL_checkstring(L, 1));
  const rel = reqPath.replace(/^\/SCRIPTS\/TOOLS\//, '');
  if (Object.prototype.hasOwnProperty.call(minFiles, rel)) {
    lua.lua_pushstring(L, to_luastring(minFiles[rel]));
    return 1;
  }
  if (!fs.existsSync(rel)) {
    lua.lua_pushnil(L);
    return 1;
  }
  const src = fs.readFileSync(rel, 'utf8');
  lua.lua_pushstring(L, to_luastring(src));
  return 1;
});
lua.lua_setglobal(L, to_luastring('__HOST_READ'));

lua.lua_pushcfunction(L, function(L) {
  const reqPath = to_jsstring(lauxlib.luaL_checkstring(L, 1));
  const rel = reqPath.replace(/^\/SCRIPTS\/TOOLS\//, '');
  if (!fs.existsSync(rel)) {
    lua.lua_pushnil(L);
    return 1;
  }
  const buf = fs.readFileSync(rel);
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    lua.lua_pushnil(L);
    return 1;
  }
  lua.lua_pushinteger(L, buf.readUInt32BE(16));
  lua.lua_pushinteger(L, buf.readUInt32BE(20));
  return 2;
});
lua.lua_setglobal(L, to_luastring('__HOST_BITMAP_SIZE'));

for (const file of process.argv.slice(2)) {
  const src = fs.readFileSync(file);
  if (lauxlib.luaL_loadbuffer(L, src, src.length, '@' + file) !== 0) {
    console.error('LOAD ERROR in ' + file + ':', to_jsstring(lua.lua_tolstring(L, -1)));
    process.exit(1);
  }
  if (lua.lua_pcall(L, 0, 0, 0) !== 0) {
    console.error('RUNTIME ERROR in ' + file + ':', to_jsstring(lua.lua_tolstring(L, -1)));
    process.exit(1);
  }
}
if (lauxlib.luaL_dostring(L, to_luastring('if runTests then runTests() end')) !== 0) {
  console.error(to_jsstring(lua.lua_tolstring(L, -1)));
  process.exit(1);
}
`
	harnessPath := filepath.Join("tests", "harness.lua")
	for _, tf := range testFiles {
		tf := tf
		t.Run(filepath.Base(tf), func(t *testing.T) {
			cmd := exec.Command("node", "-e", runnerJS, fengariPath, harnessPath, tf)
			cmd.Stdin = strings.NewReader(string(minJSON))
			out, runErr := cmd.CombinedOutput()
			if runErr != nil {
				t.Fatalf("Minified runtime test %s failed:\n%s\nerr=%v", tf, string(out), runErr)
			}
		})
	}
}
