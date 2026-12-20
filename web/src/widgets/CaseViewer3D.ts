// Interactive zero-dependency WebGL2 3MF enclosure viewer for SlapRF documentation.
// Loads multi-object Bambu Studio `.3mf` archives directly in the browser via native
// DecompressionStream("deflate-raw"), computes crease-weighted smooth normals, and lets
// readers inspect Closed, Slide-Open, and Print-Plate poses at 60 FPS with zero idle GPU load.

export interface CaseVariantOption {
  label: string;
  src: string;
}

export interface CaseViewerConfig {
  title: string;
  modelUrl: string;
  gerberUrl?: string;
  makerworldUrl?: string;
  variants?: CaseVariantOption[];
}

type PoseMode = "closed" | "open" | "plate";
type PartKey = "base" | "lid" | "board";
type PartVis = "solid" | "xray" | "hidden";

interface RawMeshObject {
  name: string;
  positions: Float32Array; // [x0,y0,z0, ...] in 3MF local mm (bbox min at 0,0,0)
  normals: Float32Array;
  triCount: number;
  size: [number, number, number]; // [W, L, H] in mm
}

interface ParsedCase3MF {
  base: RawMeshObject;
  lid: RawMeshObject | null;
  plateItems: RawMeshObject[];
  plateSpan: [number, number];
  totalTris: number;
}

interface GPUMesh {
  vao: WebGLVertexArrayObject;
  posBuf: WebGLBuffer;
  nrmBuf: WebGLBuffer;
  vertCount: number;
  size: [number, number, number];
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;

uniform mat4 uViewProj;
uniform mat4 uCadToGL;
uniform vec3 uPartCenter;
uniform vec3 uTranslate;
uniform float uRotY;

out vec3 vWorldPos;
out vec3 vNormal;

void main() {
  vec3 local = aPos - uPartCenter;
  float c = cos(uRotY);
  float s = sin(uRotY);
  vec3 rotPos = vec3(local.x * c + local.z * s, local.y, -local.x * s + local.z * c) + uTranslate;
  vec3 rotNrm = vec3(aNormal.x * c + aNormal.z * s, aNormal.y, -aNormal.x * s + aNormal.z * c);

  vec4 wp = uCadToGL * vec4(rotPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize((uCadToGL * vec4(rotNrm, 0.0)).xyz);
  gl_Position = uViewProj * wp;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;

uniform vec3 uCamPos;
uniform vec3 uBaseColor;
uniform vec3 uSkyColor;
uniform vec3 uGroundColor;
uniform float uRoughness;
uniform float uAlpha;

out vec4 outColor;

void main() {
  vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  float NdotV = max(dot(N, V), 0.0);

  // Studio 3-point rig (Y-up WebGL world)
  vec3 Lkey = normalize(vec3(0.56, 0.74, 0.37));
  vec3 Lfill = normalize(vec3(-0.68, 0.42, 0.60));
  vec3 Lrim = normalize(vec3(-0.22, 0.64, -0.74));

  float diffKey = max(dot(N, Lkey), 0.0);
  float diffFill = max(dot(N, Lfill), 0.0);
  float diffRim = max(dot(N, Lrim), 0.0);

  // Hemisphere ambient bounce
  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundColor, uSkyColor, hemi);

  // Subtle screen-space crease highlight so bevels, slots, and thumb ridges stay crisp
  float crease = clamp(length(fwidth(N)) * 0.55, 0.0, 0.14);

  // Blinn-Phong specular from key + rim
  vec3 Hkey = normalize(Lkey + V);
  vec3 Hrim = normalize(Lrim + V);
  float shininess = mix(96.0, 22.0, uRoughness);
  float specStrength = mix(0.38, 0.14, uRoughness);
  float spec = pow(max(dot(N, Hkey), 0.0), shininess) * specStrength
             + pow(max(dot(N, Hrim), 0.0), shininess * 0.65) * (specStrength * 0.55);

  // Subtle fresnel sheen at grazing angles
  float fresnel = pow(1.0 - NdotV, 4.0) * 0.10;

  // Soft contact darkening right near the Z=0 build plane
  float groundOcc = mix(0.84, 1.0, smoothstep(0.0, 2.2, vWorldPos.y));

  vec3 lit = uBaseColor * (ambient * 0.52 + diffKey * 0.66 + diffFill * 0.26 + diffRim * 0.18) * groundOcc;
  lit += vec3(spec + fresnel + crease * 0.16);

  if (uAlpha >= 0.999) {
    outColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
  } else {
    float rim = pow(1.0 - NdotV, 2.35);
    float edgeHighlight = rim * 0.28 + crease * 0.95 + spec * 0.55;
    float alpha = clamp(uAlpha + edgeHighlight, 0.0, 0.74);
    vec3 xrayCol = clamp(lit + vec3(rim * 0.14 + crease * 0.26), 0.0, 1.0);
    outColor = vec4(xrayCol, alpha);
  }
}
`;

const GRID_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aQuad;

uniform mat4 uViewProj;
uniform float uGridRadius;
uniform vec2 uGridCenterXZ;

out vec3 vWorldPos;

void main() {
  vec3 wp = vec3(uGridCenterXZ.x + aQuad.x * uGridRadius, -0.02, uGridCenterXZ.y + aQuad.y * uGridRadius);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

const GRID_FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vWorldPos;

uniform vec2 uGridCenterXZ;
uniform float uGridRadius;
uniform vec3 uMinorColor;
uniform vec3 uMajorColor;
uniform float uGridAlpha;
uniform vec4 uShadowBoxA; // (cx, cz, halfW, halfL)
uniform vec4 uShadowBoxB; // (cx, cz, halfW, halfL)
uniform float uShadowStrength;

out vec4 outColor;

float gridLine(vec2 coord, float stepMm) {
  vec2 scaled = coord / stepMm;
  vec2 grid = abs(fract(scaled - 0.5) - 0.5) / fwidth(scaled);
  float d = min(grid.x, grid.y);
  return 1.0 - min(d, 1.0);
}

float boxShadow(vec2 p, vec4 box) {
  if (box.z <= 0.0) return 0.0;
  vec2 d = abs(p - box.xy) - box.zw;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return 1.0 - smoothstep(-1.5, 5.5, dist);
}

void main() {
  float dist = length(vWorldPos.xz - uGridCenterXZ);
  float fade = 1.0 - smoothstep(uGridRadius * 0.38, uGridRadius * 0.96, dist);
  if (fade <= 0.001) discard;

  float minor = gridLine(vWorldPos.xz, 5.0);
  float major = gridLine(vWorldPos.xz, 10.0);
  float lineMask = max(minor * 0.48, major * 0.92);
  vec3 gridCol = mix(uMinorColor, uMajorColor, major);
  float gAlpha = lineMask * fade * uGridAlpha;

  float sh = max(boxShadow(vWorldPos.xz, uShadowBoxA), boxShadow(vWorldPos.xz, uShadowBoxB)) * uShadowStrength * fade;

  float totalAlpha = clamp(gAlpha + sh * (1.0 - gAlpha), 0.0, 1.0);
  if (totalAlpha <= 0.002) discard;
  vec3 finalCol = (gridCol * gAlpha) / max(totalAlpha, 0.0001);
  outColor = vec4(finalCol, totalAlpha);
}
`;

// Cached parsed 3MF promises per URL so toggling variants or boards never re-downloads
const modelCache = new Map<string, Promise<ParsedCase3MF>>();
const boardCache = new Map<string, Promise<RawMeshObject[]>>();

function toBoardModelUrl(caseUrl: string): string {
  return caseUrl.replace(/\.3mf(\?.*)?$/i, "-board.3mf$1");
}

async function load3MF(url: string): Promise<ParsedCase3MF> {
  const hit = modelCache.get(url);
  if (hit) return hit;
  const p = (async () => {
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} loading ${url}`);
    }
    const buf = await resp.arrayBuffer();
    const xml = await extractModelXMLFromZip(buf);
    return parse3MFModelXML(xml);
  })();
  modelCache.set(url, p);
  p.catch(() => modelCache.delete(url));
  return p;
}

async function loadBoard3MF(caseUrl: string): Promise<RawMeshObject[]> {
  const boardUrl = toBoardModelUrl(caseUrl);
  if (boardUrl === caseUrl) return [];
  const hit = boardCache.get(boardUrl);
  if (hit) return hit;
  const p = (async () => {
    try {
      const resp = await fetch(boardUrl);
      if (!resp.ok) return [];
      const buf = await resp.arrayBuffer();
      const xml = await extractModelXMLFromZip(buf);
      return parse3MFObjects(xml, true);
    } catch {
      return [];
    }
  })();
  boardCache.set(boardUrl, p);
  return p;
}

async function extractModelXMLFromZip(buf: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  // Locate End of Central Directory (0x06054b50) scanning backward from EOF
  let eocd = -1;
  const minOff = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error("Invalid 3MF archive (missing EOCD)");
  }

  const cdEntries = view.getUint16(eocd + 10, true);
  let cdPos = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();

  for (let e = 0; e < cdEntries; e++) {
    if (cdPos + 46 > bytes.length || view.getUint32(cdPos, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdPos + 10, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOff = view.getUint32(cdPos + 42, true);
    const name = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    if (!name.toLowerCase().endsWith(".model")) continue;
    if (localOff + 30 > bytes.length || view.getUint32(localOff, true) !== 0x04034b50) {
      throw new Error("Corrupt 3MF local file header");
    }
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      return decoder.decode(slice);
    }
    if (method === 8) {
      if (typeof DecompressionStream === "undefined") {
        throw new Error("Browser does not support DecompressionStream");
      }
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([slice]).stream().pipeThrough(ds);
      return await new Response(stream).text();
    }
    throw new Error(`Unsupported 3MF compression method ${method}`);
  }
  throw new Error("No .model entry found inside 3MF archive");
}

function parse3MFObjects(xml: string, keepCoords: boolean): RawMeshObject[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const objNodes = Array.from(doc.getElementsByTagName("object"));
  const meshes: RawMeshObject[] = [];

  for (const obj of objNodes) {
    const vNodes = obj.getElementsByTagName("vertex");
    const tNodes = obj.getElementsByTagName("triangle");
    if (vNodes.length === 0 || tNodes.length === 0) continue;

    const vCount = vNodes.length;
    const verts = new Float32Array(vCount * 3);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < vCount; i++) {
      const vn = vNodes[i];
      const x = parseFloat(vn.getAttribute("x") || "0");
      const y = parseFloat(vn.getAttribute("y") || "0");
      const z = parseFloat(vn.getAttribute("z") || "0");
      verts[i * 3] = x;
      verts[i * 3 + 1] = y;
      verts[i * 3 + 2] = z;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    // Shift standalone printable objects so local bbox min sits at (0, 0, 0);
    // keep exact OpenSCAD coordinates for multi-part board/SMA pigtail assemblies.
    if (!keepCoords && (minX !== 0 || minY !== 0 || minZ !== 0)) {
      for (let i = 0; i < vCount; i++) {
        verts[i * 3] -= minX;
        verts[i * 3 + 1] -= minY;
        verts[i * 3 + 2] -= minZ;
      }
    }

    const tCount = tNodes.length;
    const indices = new Uint32Array(tCount * 3);
    for (let i = 0; i < tCount; i++) {
      const tn = tNodes[i];
      indices[i * 3] = parseInt(tn.getAttribute("v1") || "0", 10);
      indices[i * 3 + 1] = parseInt(tn.getAttribute("v2") || "0", 10);
      indices[i * 3 + 2] = parseInt(tn.getAttribute("v3") || "0", 10);
    }

    const { positions, normals } = buildCreaseWeightedGeometry(verts, vCount, indices, tCount);
    meshes.push({
      name: (obj.getAttribute("name") || "").toLowerCase(),
      positions,
      normals,
      triCount: tCount,
      size: [maxX - minX, maxY - minY, maxZ - minZ],
    });
  }
  return meshes;
}

function parse3MFBuildPlate(xml: string): { items: RawMeshObject[]; span: [number, number] } {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const objById = new Map<string, Element>();
  for (const obj of Array.from(doc.getElementsByTagName("object"))) {
    const id = obj.getAttribute("id");
    if (id) objById.set(id, obj);
  }
  const itemNodes = Array.from(doc.getElementsByTagName("item"));
  if (itemNodes.length === 0) return { items: [], span: [0, 0] };

  const rawItems: Array<{ name: string; verts: Float32Array; indices: Uint32Array }> = [];
  let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;

  for (const item of itemNodes) {
    const oid = item.getAttribute("objectid") || "";
    const obj = objById.get(oid);
    if (!obj) continue;
    const vNodes = obj.getElementsByTagName("vertex");
    const tNodes = obj.getElementsByTagName("triangle");
    if (vNodes.length === 0 || tNodes.length === 0) continue;

    let tx = 0, ty = 0, tz = 0;
    const tf = (item.getAttribute("transform") || "").trim().split(/\s+/).map(Number);
    if (tf.length === 12 && tf.every((n) => Number.isFinite(n))) {
      tx = tf[9];
      ty = tf[10];
      tz = tf[11];
    }

    const vCount = vNodes.length;
    const verts = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      const vn = vNodes[i];
      const x = parseFloat(vn.getAttribute("x") || "0") + tx;
      const y = parseFloat(vn.getAttribute("y") || "0") + ty;
      const z = parseFloat(vn.getAttribute("z") || "0") + tz;
      verts[i * 3] = x;
      verts[i * 3 + 1] = y;
      verts[i * 3 + 2] = z;
      if (x < gMinX) gMinX = x;
      if (y < gMinY) gMinY = y;
      if (x > gMaxX) gMaxX = x;
      if (y > gMaxY) gMaxY = y;
    }
    const tCount = tNodes.length;
    const indices = new Uint32Array(tCount * 3);
    for (let i = 0; i < tCount; i++) {
      const tn = tNodes[i];
      indices[i * 3] = parseInt(tn.getAttribute("v1") || "0", 10);
      indices[i * 3 + 1] = parseInt(tn.getAttribute("v2") || "0", 10);
      indices[i * 3 + 2] = parseInt(tn.getAttribute("v3") || "0", 10);
    }
    rawItems.push({ name: (obj.getAttribute("name") || "").toLowerCase(), verts, indices });
  }
  if (rawItems.length === 0) return { items: [], span: [0, 0] };

  const cx = (gMinX + gMaxX) * 0.5;
  const cy = (gMinY + gMaxY) * 0.5;
  const out: RawMeshObject[] = [];
  for (const r of rawItems) {
    const vCount = r.verts.length / 3;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < vCount; i++) {
      r.verts[i * 3] -= cx;
      r.verts[i * 3 + 1] -= cy;
      const x = r.verts[i * 3], y = r.verts[i * 3 + 1], z = r.verts[i * 3 + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    const tCount = r.indices.length / 3;
    const { positions, normals } = buildCreaseWeightedGeometry(r.verts, vCount, r.indices, tCount);
    out.push({
      name: r.name,
      positions,
      normals,
      triCount: tCount,
      size: [maxX - minX, maxY - minY, maxZ - minZ],
    });
  }
  return { items: out, span: [gMaxX - gMinX, gMaxY - gMinY] };
}

function parse3MFModelXML(xml: string): ParsedCase3MF {
  const meshes = parse3MFObjects(xml, false);
  if (meshes.length === 0) {
    throw new Error("3MF contains no triangle meshes");
  }

  let baseIdx = meshes.findIndex((m) => m.name.includes("base"));
  if (baseIdx < 0) baseIdx = 0;
  const base = meshes[baseIdx];
  const lid = meshes.find((_, idx) => idx !== baseIdx) || null;
  const plate = parse3MFBuildPlate(xml);
  const totalTris = meshes.reduce((acc, m) => acc + m.triCount, 0);

  return { base, lid, plateItems: plate.items, plateSpan: plate.span, totalTris };
}

function buildCreaseWeightedGeometry(
  verts: Float32Array,
  vCount: number,
  indices: Uint32Array,
  tCount: number,
): { positions: Float32Array; normals: Float32Array } {
  // Area-weighted face normals + unit face normals
  const faceAreaN = new Float32Array(tCount * 3);
  const faceUnitN = new Float32Array(tCount * 3);
  const vertCounts = new Uint32Array(vCount);

  for (let f = 0; f < tCount; f++) {
    const i0 = indices[f * 3];
    const i1 = indices[f * 3 + 1];
    const i2 = indices[f * 3 + 2];
    vertCounts[i0]++;
    vertCounts[i1]++;
    vertCounts[i2]++;

    const ax = verts[i0 * 3], ay = verts[i0 * 3 + 1], az = verts[i0 * 3 + 2];
    const e1x = verts[i1 * 3] - ax, e1y = verts[i1 * 3 + 1] - ay, e1z = verts[i1 * 3 + 2] - az;
    const e2x = verts[i2 * 3] - ax, e2y = verts[i2 * 3 + 1] - ay, e2z = verts[i2 * 3 + 2] - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    faceAreaN[f * 3] = nx;
    faceAreaN[f * 3 + 1] = ny;
    faceAreaN[f * 3 + 2] = nz;

    const len = Math.hypot(nx, ny, nz) || 1;
    faceUnitN[f * 3] = nx / len;
    faceUnitN[f * 3 + 1] = ny / len;
    faceUnitN[f * 3 + 2] = nz / len;
  }

  // CSR vertex -> face adjacency table
  const offsets = new Uint32Array(vCount + 1);
  for (let v = 0; v < vCount; v++) {
    offsets[v + 1] = offsets[v] + vertCounts[v];
  }
  const cursor = new Uint32Array(offsets);
  const adjFaces = new Uint32Array(tCount * 3);
  for (let f = 0; f < tCount; f++) {
    for (let k = 0; k < 3; k++) {
      const v = indices[f * 3 + k];
      adjFaces[cursor[v]++] = f;
    }
  }

  const positions = new Float32Array(tCount * 9);
  const normals = new Float32Array(tCount * 9);
  const cosCrease = 0.848; // ~32 deg crease threshold: smooth fillets, sharp walls/chamfers

  for (let f = 0; f < tCount; f++) {
    const ux = faceUnitN[f * 3];
    const uy = faceUnitN[f * 3 + 1];
    const uz = faceUnitN[f * 3 + 2];

    for (let k = 0; k < 3; k++) {
      const v = indices[f * 3 + k];
      const outOff = f * 9 + k * 3;
      positions[outOff] = verts[v * 3];
      positions[outOff + 1] = verts[v * 3 + 1];
      positions[outOff + 2] = verts[v * 3 + 2];

      let sx = 0, sy = 0, sz = 0;
      const start = offsets[v];
      const end = offsets[v + 1];
      for (let a = start; a < end; a++) {
        const af = adjFaces[a];
        const dot = ux * faceUnitN[af * 3] + uy * faceUnitN[af * 3 + 1] + uz * faceUnitN[af * 3 + 2];
        if (dot >= cosCrease) {
          sx += faceAreaN[af * 3];
          sy += faceAreaN[af * 3 + 1];
          sz += faceAreaN[af * 3 + 2];
        }
      }
      const slen = Math.hypot(sx, sy, sz);
      if (slen > 1e-8) {
        normals[outOff] = sx / slen;
        normals[outOff + 1] = sy / slen;
        normals[outOff + 2] = sz / slen;
      } else {
        normals[outOff] = ux;
        normals[outOff + 1] = uy;
        normals[outOff + 2] = uz;
      }
    }
  }

  return { positions, normals };
}

// Column-major 4x4 matrix helpers
function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function mat4LookAt(eye: [number, number, number], target: [number, number, number]): Float32Array {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let zlen = Math.hypot(zx, zy, zz) || 1;
  zx /= zlen; zy /= zlen; zz /= zlen;

  // up = (0, 1, 0)
  let xx = zz, xy = 0, xz = -zx;
  let xlen = Math.hypot(xx, xy, xz);
  if (xlen < 1e-5) {
    xx = 1; xy = 0; xz = 0;
  } else {
    xx /= xlen; xz /= xlen;
  }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx; m[4] = xy; m[8] = xz;  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[1] = yx; m[5] = yy; m[9] = yz;  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[2] = zx; m[6] = zy; m[10] = zz; m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[3] = 0;  m[7] = 0;  m[11] = 0;  m[15] = 1;
  return m;
}

function mat4Mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4], b1 = b[col * 4 + 1], b2 = b[col * 4 + 2], b3 = b[col * 4 + 3];
    out[col * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

// CAD (x = right, y = depth front->rear, z = up) -> WebGL (x = right, y = up, z = front toward viewer)
// det = +1, so CCW winding is preserved.
const CAD_TO_GL = new Float32Array([
  1, 0,  0, 0,
  0, 0, -1, 0,
  0, 1,  0, 0,
  0, 0,  0, 1,
]);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function compileProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const compile = (type: number, src: string): WebGLShader => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || "Shader compile error";
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || "Program link error";
    gl.deleteProgram(prog);
    throw new Error(log);
  }
  return prog;
}

export class CaseViewer3D {
  private host: HTMLElement;
  private cfg: CaseViewerConfig;
  private activeModelUrl: string;
  private poseMode: PoseMode = "open";

  // Smooth pose interpolation state (0..1)
  private openCurr = 1.0;
  private openTarget = 1.0;
  private plateCurr = 0.0;
  private plateTarget = 0.0;

  // Orbit camera state (WebGL Y-up space, mm)
  private yaw = -0.58; // ~-33 deg: shows front USB-C bezel + side profile + top lid
  private pitch = 0.50; // ~29 deg down
  private distance = 92;
  private defaultDistance = 92;
  private pan: [number, number, number] = [0, 5, 0];
  private defaultPan: [number, number, number] = [0, 5, 0];

  // Camera smooth reset animation
  private camAnimStart = 0;
  private camAnimActive = false;
  private camFrom = { yaw: 0, pitch: 0, distance: 92, pan: [0, 5, 0] as [number, number, number] };
  private camTo = { yaw: -0.58, pitch: 0.50, distance: 92, pan: [0, 5, 0] as [number, number, number] };

  private wheelArmed = false;
  private expanded = false;
  private partVis: Record<PartKey, PartVis> = {
    base: "solid",
    lid: "solid",
    board: "solid",
  };
  private rafId = 0;
  private lastFrameTs = 0;
  private visibleInViewport = false;
  private loadedUrl = "";
  private loading = false;

  // DOM elements
  private cardEl!: HTMLElement;
  private backdropEl: HTMLElement | null = null;
  private stageEl!: HTMLElement;
  private canvasEl!: HTMLCanvasElement;
  private statusEl!: HTMLElement;
  private dimsBadgeEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private dlLinkEl!: HTMLAnchorElement;
  private stageExpandBtn!: HTMLButtonElement;
  private legendButtons = new Map<PartKey, { btn: HTMLButtonElement; iconWrap: HTMLElement; label: string }>();
  private poseButtons = new Map<PoseMode, HTMLButtonElement>();
  private variantButtons: HTMLButtonElement[] = [];
  private boundEscHandler = (e: KeyboardEvent) => this.onExpandedKeydown(e);

  // WebGL resources
  private gl: WebGL2RenderingContext | null = null;
  private meshProg: WebGLProgram | null = null;
  private gridProg: WebGLProgram | null = null;
  private gridVao: WebGLVertexArrayObject | null = null;
  private baseGPU: GPUMesh | null = null;
  private lidGPU: GPUMesh | null = null;
  private plateGPUs: Array<{ kind: string; mesh: GPUMesh }> = [];
  private boardGPUs: Array<{ kind: string; mesh: GPUMesh }> = [];
  private parsedData: ParsedCase3MF | null = null;

  private isFssPcbKit(): boolean {
    return this.activeModelUrl.toLowerCase().includes("fss-pcb");
  }

  private maxZoomDistance(): number {
    return this.isFssPcbKit() ? 420 : 260;
  }

  constructor(host: HTMLElement, cfg: CaseViewerConfig) {
    this.host = host;
    this.cfg = cfg;
    this.activeModelUrl = cfg.variants && cfg.variants.length > 0 ? cfg.variants[0].src : cfg.modelUrl;
    if (this.isFssPcbKit()) {
      this.poseMode = "closed";
      this.openCurr = 0.0;
      this.openTarget = 0.0;
    }
    this.buildDOM();
    this.bindObservers();
  }

  private static readonly EYE_SOLID_SVG = `<svg class="doc-case-vis-icon" viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.3" fill="currentColor"/></svg>`;
  private static readonly EYE_XRAY_SVG = `<svg class="doc-case-vis-icon" viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="6.5" stroke-dasharray="2.3 2.3"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" fill-opacity="0.45" stroke="none"/></svg>`;
  private static readonly EYE_HIDDEN_SVG = `<svg class="doc-case-vis-icon" viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l14 14"/><path d="M8.4 4.7A8.2 8.2 0 0 1 10 4.5c5 0 8 5.5 8 5.5a14.4 14.4 0 0 1-2.4 3.2"/><path d="M5.2 6.8C3.3 8.3 2 10 2 10s3 5.5 8 5.5a8.4 8.4 0 0 0 3.8-.9"/></svg>`;
  private static readonly EXPAND_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 4 20 4 20 9"/><line x1="20" y1="4" x2="14" y2="10"/><polyline points="9 20 4 20 4 15"/><line x1="4" y1="20" x2="10" y2="14"/></svg>`;
  private static readonly COLLAPSE_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="19 9 15 9 15 5"/><line x1="15" y1="9" x2="20" y2="4"/><polyline points="5 15 9 15 9 19"/><line x1="9" y1="15" x2="4" y2="20"/></svg>`;

  private buildDOM(): void {
    this.host.classList.add("doc-case-viewer", "not-prose");

    this.cardEl = document.createElement("div");
    this.cardEl.className = "doc-case-viewer-card";

    const header = document.createElement("div");
    header.className = "doc-case-viewer-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "doc-case-viewer-title-wrap";
    const cubeIcon = document.createElement("span");
    cubeIcon.className = "doc-case-viewer-icon";
    cubeIcon.setAttribute("aria-hidden", "true");
    cubeIcon.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`;

    const titleText = document.createElement("span");
    titleText.className = "doc-case-viewer-title";
    titleText.textContent = this.cfg.title;
    titleWrap.append(cubeIcon, titleText);

    const controlsWrap = document.createElement("div");
    controlsWrap.className = "doc-case-viewer-controls";

    // Optional variant switcher (e.g., SMA Whip vs Slim, or Pico-U vs PCB Ant)
    if (this.cfg.variants && this.cfg.variants.length > 1) {
      const varSeg = document.createElement("div");
      varSeg.className = "doc-case-viewer-seg";
      varSeg.setAttribute("role", "group");
      varSeg.setAttribute("aria-label", "Case variant");
      this.cfg.variants.forEach((v, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "doc-case-viewer-seg-btn" + (idx === 0 ? " is-active" : "");
        btn.textContent = v.label;
        btn.addEventListener("click", () => this.selectVariant(idx));
        this.variantButtons.push(btn);
        varSeg.appendChild(btn);
      });
      controlsWrap.appendChild(varSeg);
    }

    // Pose switcher: Closed/Assembled | Open/Exploded | Print Plate
    const poseSeg = document.createElement("div");
    poseSeg.className = "doc-case-viewer-seg";
    poseSeg.setAttribute("role", "group");
    poseSeg.setAttribute("aria-label", "Enclosure view mode");
    const fssMode = this.isFssPcbKit();
    const poses: Array<{ id: PoseMode; label: string }> = fssMode
      ? [
          { id: "closed", label: "Assembled" },
          { id: "open", label: "Exploded" },
          { id: "plate", label: "Print Plate" },
        ]
      : [
          { id: "closed", label: "Closed" },
          { id: "open", label: "Open" },
          { id: "plate", label: "Print Plate" },
        ];
    for (const p of poses) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-case-viewer-seg-btn" + (p.id === this.poseMode ? " is-active" : "");
      btn.textContent = p.label;
      btn.addEventListener("click", () => this.setPose(p.id));
      this.poseButtons.set(p.id, btn);
      poseSeg.appendChild(btn);
    }
    controlsWrap.appendChild(poseSeg);

    header.append(titleWrap, controlsWrap);

    // 3D Stage
    this.stageEl = document.createElement("div");
    this.stageEl.className = "doc-case-viewer-stage";
    this.stageEl.tabIndex = 0;
    this.stageEl.setAttribute("role", "application");
    this.stageEl.setAttribute("aria-label", `Interactive 3D preview of ${this.cfg.title}`);

    this.canvasEl = document.createElement("canvas");
    this.canvasEl.className = "doc-case-viewer-canvas";

    this.statusEl = document.createElement("div");
    this.statusEl.className = "doc-case-viewer-status";
    this.statusEl.textContent = "Loading 3D model...";

    // Floating camera buttons (+ / - / Reset)
    const camTools = document.createElement("div");
    camTools.className = "doc-case-viewer-cam-tools";
    const zoomInBtn = this.makeIconBtn(
      "Zoom in",
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
      () => {
        this.camAnimActive = false;
        this.distance = Math.max(28, this.distance * 0.82);
        this.requestRender();
      },
    );
    const zoomOutBtn = this.makeIconBtn(
      "Zoom out",
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
      () => {
        this.camAnimActive = false;
        this.distance = Math.min(this.maxZoomDistance(), this.distance * 1.22);
        this.requestRender();
      },
    );
    const resetBtn = this.makeIconBtn(
      "Reset camera view (R)",
      `<svg class="is-reset-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.35-5.88L3.5 8.5"/><polyline points="3.5 3.2 3.5 8.5 8.8 8.5"/></svg>`,
      () => {
        this.animateResetCamera();
      },
    );
    this.stageExpandBtn = this.makeIconBtn("Expand 3D viewer", CaseViewer3D.EXPAND_SVG, () => {
      this.setExpanded(!this.expanded);
    });
    camTools.append(zoomInBtn, zoomOutBtn, resetBtn, this.stageExpandBtn);

    // Interactive component visibility toolbar (Solid -> Transparent X-ray -> Hidden)
    const legendEl = document.createElement("div");
    legendEl.className = "doc-case-viewer-legend";
    legendEl.setAttribute("role", "group");
    legendEl.setAttribute("aria-label", "Component visibility (click for transparent X-ray or hide)");
    const legendItems: Array<{ key: PartKey; label: string; swatchClass: string }> = fssMode
      ? [
          { key: "base", label: "3D Frame", swatchClass: "is-base" },
          { key: "lid", label: "5 FSS PCBs", swatchClass: "is-lid" },
          { key: "board", label: "Timer", swatchClass: "is-board" },
        ]
      : [
          { key: "base", label: "Base", swatchClass: "is-base" },
          { key: "lid", label: "Snap Lid", swatchClass: "is-lid" },
          { key: "board", label: "Board", swatchClass: "is-board" },
        ];
    for (const item of legendItems) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "doc-case-legend-chip";
      const swatch = document.createElement("i");
      swatch.className = `doc-case-swatch ${item.swatchClass}`;
      swatch.setAttribute("aria-hidden", "true");
      const lbl = document.createElement("span");
      lbl.className = "doc-case-legend-label";
      lbl.textContent = item.label;
      const iconWrap = document.createElement("span");
      iconWrap.style.display = "inline-flex";
      btn.append(swatch, lbl, iconWrap);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cyclePartVis(item.key);
      });
      this.legendButtons.set(item.key, { btn, iconWrap, label: item.label });
      legendEl.appendChild(btn);
    }

    this.hintEl = document.createElement("div");
    this.hintEl.className = "doc-case-viewer-hint";
    this.syncLegendButtons();
    this.syncExpandButtons();
    this.updateHintText();

    this.stageEl.append(this.canvasEl, this.statusEl, legendEl, camTools, this.hintEl);
    this.bindPointerControls();

    // Footer bar
    const footer = document.createElement("div");
    footer.className = "doc-case-viewer-footer";

    this.dimsBadgeEl = document.createElement("span");
    this.dimsBadgeEl.className = "doc-case-viewer-meta";
    this.dimsBadgeEl.textContent = "Supportless PETG / PLA";

    const linksWrap = document.createElement("div");
    linksWrap.className = "doc-case-viewer-links";

    this.dlLinkEl = document.createElement("a");
    this.dlLinkEl.className = "doc-case-viewer-btn";
    this.dlLinkEl.href = this.activeModelUrl;
    this.dlLinkEl.setAttribute("download", "");
    this.dlLinkEl.innerHTML = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3v10"/><polyline points="6 9.5 10 13.5 14 9.5"/><line x1="4" y1="16.5" x2="16" y2="16.5"/></svg><span>Download .3mf</span>`;
    linksWrap.appendChild(this.dlLinkEl);

    if (this.cfg.gerberUrl) {
      const gerberLink = document.createElement("a");
      gerberLink.className = "doc-case-viewer-btn is-primary";
      gerberLink.href = this.cfg.gerberUrl;
      gerberLink.setAttribute("download", "");
      gerberLink.innerHTML = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3v10"/><polyline points="6 9.5 10 13.5 14 9.5"/><line x1="4" y1="16.5" x2="16" y2="16.5"/></svg><span>Download Gerber .zip</span>`;
      linksWrap.appendChild(gerberLink);
    }

    if (this.cfg.makerworldUrl) {
      const mwLink = document.createElement("a");
      mwLink.className = "doc-case-viewer-btn is-primary";
      mwLink.href = this.cfg.makerworldUrl;
      mwLink.target = "_blank";
      mwLink.rel = "noopener noreferrer";
      mwLink.innerHTML = `<span>MakerWorld</span><svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 14L14 6"/><polyline points="7.5 6 14 6 14 12.5"/></svg>`;
      linksWrap.appendChild(mwLink);
    }

    footer.append(this.dimsBadgeEl, linksWrap);
    this.cardEl.append(header, this.stageEl, footer);
    this.host.replaceChildren(this.cardEl);
  }

  private makeIconBtn(label: string, svg: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "doc-case-viewer-icon-btn";
    btn.title = label;
    btn.setAttribute("aria-label", label);
    btn.innerHTML = svg;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private setWheelArmed(armed: boolean): void {
    if (this.wheelArmed === armed) return;
    this.wheelArmed = armed;
    this.stageEl.classList.toggle("is-wheel-armed", armed);
    this.updateHintText();
  }

  private syncExpandButtons(): void {
    const title = this.expanded ? "Collapse 3D viewer (Esc)" : "Expand 3D viewer";
    const svg = this.expanded ? CaseViewer3D.COLLAPSE_SVG : CaseViewer3D.EXPAND_SVG;
    if (this.stageExpandBtn) {
      this.stageExpandBtn.innerHTML = svg;
      this.stageExpandBtn.title = title;
      this.stageExpandBtn.setAttribute("aria-label", title);
      this.stageExpandBtn.setAttribute("aria-expanded", this.expanded ? "true" : "false");
      this.stageExpandBtn.classList.toggle("is-expanded", this.expanded);
    }
  }

  private setExpanded(next: boolean): void {
    if (this.expanded === next) return;
    this.expanded = next;

    if (next) {
      // Preserve exact inline height on host so background doc page scroll position never shifts
      const inlineH = this.host.offsetHeight;
      if (inlineH > 0) {
        this.host.style.minHeight = `${inlineH}px`;
      }
      this.host.classList.add("is-placeholder");

      const backdrop = document.createElement("div");
      backdrop.className = "doc-case-viewer-backdrop not-prose";
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          this.setExpanded(false);
        }
      });
      this.cardEl.classList.add("is-expanded");
      backdrop.appendChild(this.cardEl);
      document.body.appendChild(backdrop);
      this.backdropEl = backdrop;
      document.documentElement.classList.add("doc-case-viewer-modal-open");
      document.addEventListener("keydown", this.boundEscHandler);
      this.syncExpandButtons();
      this.updateHintText();
      this.stageEl.focus({ preventScroll: true });
      this.maybeEnsureLoadedAndRender();
    } else {
      document.removeEventListener("keydown", this.boundEscHandler);
      document.documentElement.classList.remove("doc-case-viewer-modal-open");
      this.cardEl.classList.remove("is-expanded");
      this.host.replaceChildren(this.cardEl);
      this.host.classList.remove("is-placeholder");
      this.host.style.minHeight = "";
      if (this.backdropEl) {
        this.backdropEl.remove();
        this.backdropEl = null;
      }
      this.syncExpandButtons();
      this.updateHintText();
      this.requestRender();
    }
  }

  private onExpandedKeydown(e: KeyboardEvent): void {
    if (!this.expanded) return;
    if (e.key === "Escape") {
      e.preventDefault();
      this.setExpanded(false);
    } else if ((e.key === "r" || e.key === "R") && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
      this.animateResetCamera();
    }
  }

  private updateHintText(): void {
    const partsLabel = this.isFssPcbKit() ? "3D Frame / 5 FSS PCBs / Timer" : "Base / Snap Lid / Board";
    if (this.expanded) {
      this.hintEl.textContent = `Drag to rotate · Scroll to zoom · Right-drag to pan · Click ${partsLabel} for X-ray · Esc to close`;
      return;
    }
    this.hintEl.textContent = this.wheelArmed
      ? "Drag to rotate · Scroll to zoom · Right-drag to pan · Click buttons above for X-ray / hide"
      : `Drag to rotate · Click viewer to zoom · Click ${partsLabel} for X-ray`;
  }

  private bindPointerControls(): void {
    const pointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist = 0;
    let dragMode: "orbit" | "pan" = "orbit";

    this.stageEl.addEventListener("contextmenu", (e) => e.preventDefault());

    this.stageEl.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button, a")) return;
      this.setWheelArmed(true);
      this.camAnimActive = false;
      this.stageEl.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        dragMode = e.button === 2 || e.button === 1 || e.shiftKey ? "pan" : "orbit";
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    this.stageEl.addEventListener("pointermove", (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (pointers.size === 1) {
        if (dragMode === "orbit") {
          this.yaw -= dx * 0.0095;
          this.pitch = Math.max(-1.35, Math.min(1.48, this.pitch + dy * 0.0085));
        } else {
          this.panByScreenDelta(dx, dy);
        }
        this.requestRender();
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist > 8 && dist > 8) {
          const ratio = lastPinchDist / dist;
          this.distance = Math.max(28, Math.min(this.maxZoomDistance(), this.distance * ratio));
        }
        lastPinchDist = dist;
        this.panByScreenDelta(dx * 0.5, dy * 0.5);
        this.requestRender();
      }
    });

    const endPointer = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinchDist = 0;
    };
    this.stageEl.addEventListener("pointerup", endPointer);
    this.stageEl.addEventListener("pointercancel", endPointer);

    this.stageEl.addEventListener(
      "wheel",
      (e) => {
        if (!this.expanded && !this.wheelArmed && !e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        this.camAnimActive = false;
        const factor = Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0016);
        this.distance = Math.max(28, Math.min(this.maxZoomDistance(), this.distance * factor));
        this.requestRender();
      },
      { passive: false },
    );

    document.addEventListener("pointerdown", (e) => {
      const target = e.target as Node;
      if (!this.host.contains(target) && (!this.cardEl || !this.cardEl.contains(target))) {
        this.setWheelArmed(false);
      }
    });

    this.stageEl.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (this.expanded) {
          e.preventDefault();
          this.setExpanded(false);
        } else {
          this.setWheelArmed(false);
        }
      } else if (e.key === "r" || e.key === "R") {
        this.animateResetCamera();
      }
    });
  }

  private panByScreenDelta(dx: number, dy: number): void {
    const scale = this.distance * 0.0015;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    // Camera right = (cos(yaw), 0, -sin(yaw)), camera up = (-sin(yaw)*sin(pitch), cos(pitch), -cos(yaw)*sin(pitch))
    this.pan[0] -= (cy * dx + sy * sp * dy) * scale;
    this.pan[1] += cp * dy * scale;
    this.pan[2] -= (-sy * dx + cy * sp * dy) * scale;
  }

  private bindObservers(): void {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          this.visibleInViewport = entry.isIntersecting;
          if (entry.isIntersecting) {
            this.maybeEnsureLoadedAndRender();
          }
        }
      },
      { rootMargin: "120px" },
    );
    io.observe(this.host);

    const ro = new ResizeObserver(() => {
      if (this.isDisplayed()) {
        this.maybeEnsureLoadedAndRender();
      }
    });
    ro.observe(this.stageEl);

    // Watch <html class="dark|light" data-doc-board="..."> for live theme & board tab switches
    const mo = new MutationObserver(() => {
      if (this.isDisplayed()) {
        this.maybeEnsureLoadedAndRender();
      }
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-doc-board", "data-doc-theme-mode"],
    });
  }

  private isDisplayed(): boolean {
    if (this.expanded) {
      return this.stageEl.clientWidth > 0;
    }
    return this.host.offsetParent !== null && this.stageEl.clientWidth > 0;
  }

  private selectVariant(idx: number): void {
    if (!this.cfg.variants || !this.cfg.variants[idx]) return;
    const chosen = this.cfg.variants[idx];
    if (chosen.src === this.activeModelUrl) return;
    this.activeModelUrl = chosen.src;
    this.dlLinkEl.href = chosen.src;
    this.variantButtons.forEach((b, i) => b.classList.toggle("is-active", i === idx));
    this.loadedUrl = "";
    this.maybeEnsureLoadedAndRender();
  }

  private cyclePartVis(key: PartKey): void {
    const curr = this.partVis[key];
    this.partVis[key] = curr === "solid" ? "xray" : curr === "xray" ? "hidden" : "solid";
    this.syncLegendButtons();
    this.requestRender();
  }

  private syncLegendButtons(): void {
    const hasLid = this.lidGPU !== null || this.isFssPcbKit() || this.loadedUrl === "";
    const hasBoard = this.boardGPUs.length > 0 || this.loadedUrl === "";
    for (const [key, entry] of this.legendButtons.entries()) {
      const vis = this.partVis[key];
      entry.btn.dataset.vis = vis;
      if (key === "lid") {
        entry.btn.hidden = !hasLid;
      } else if (key === "board") {
        entry.btn.hidden = !hasBoard;
      }
      entry.iconWrap.innerHTML =
        vis === "solid"
          ? CaseViewer3D.EYE_SOLID_SVG
          : vis === "xray"
            ? CaseViewer3D.EYE_XRAY_SVG
            : CaseViewer3D.EYE_HIDDEN_SVG;
      const desc =
        vis === "solid"
          ? `${entry.label}: Solid — click for transparent X-ray`
          : vis === "xray"
            ? `${entry.label}: Transparent X-ray — click to hide`
            : `${entry.label}: Hidden — click to show solid`;
      entry.btn.title = desc;
      entry.btn.setAttribute("aria-label", desc);
    }
  }

  private setPose(mode: PoseMode): void {
    this.poseMode = mode;
    this.poseButtons.forEach((btn, key) => btn.classList.toggle("is-active", key === mode));
    if (mode === "closed") {
      this.openTarget = 0;
      this.plateTarget = 0;
    } else if (mode === "open") {
      this.openTarget = 1;
      this.plateTarget = 0;
    } else {
      this.openTarget = 0;
      this.plateTarget = 1;
    }
    this.lastFrameTs = 0;
    this.requestRender();
  }

  private animateResetCamera(): void {
    this.camFrom = {
      yaw: this.yaw,
      pitch: this.pitch,
      distance: this.distance,
      pan: [this.pan[0], this.pan[1], this.pan[2]],
    };
    this.camTo = {
      yaw: -0.58,
      pitch: 0.50,
      distance: this.defaultDistance,
      pan: [this.defaultPan[0], this.defaultPan[1], this.defaultPan[2]],
    };
    this.camAnimStart = performance.now();
    this.camAnimActive = true;
    this.requestRender();
  }

  private ensureWebGL(): WebGL2RenderingContext | null {
    if (this.gl) return this.gl;
    const gl = this.canvasEl.getContext("webgl2", {
      antialias: true,
      alpha: false,
      depth: true,
      powerPreference: "low-power",
    });
    if (!gl) {
      this.statusEl.hidden = false;
      this.statusEl.textContent = "WebGL2 is disabled in this browser.";
      return null;
    }
    this.gl = gl;
    this.meshProg = compileProgram(gl, VERT_SRC, FRAG_SRC);
    this.gridProg = compileProgram(gl, GRID_VERT_SRC, GRID_FRAG_SRC);

    // Build ground quad VAO for the millimeter reference grid
    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    const vao = gl.createVertexArray()!;
    const vbo = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.gridVao = vao;

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    return gl;
  }

  private uploadMesh(gl: WebGL2RenderingContext, raw: RawMeshObject): GPUMesh {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, raw.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const nrmBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
    gl.bufferData(gl.ARRAY_BUFFER, raw.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    return {
      vao,
      posBuf,
      nrmBuf,
      vertCount: raw.triCount * 3,
      size: raw.size,
    };
  }

  private disposeGPUMeshes(): void {
    if (!this.gl) return;
    for (const m of [
      this.baseGPU,
      this.lidGPU,
      ...this.plateGPUs.map((p) => p.mesh),
      ...this.boardGPUs.map((b) => b.mesh),
    ]) {
      if (!m) continue;
      this.gl.deleteBuffer(m.posBuf);
      this.gl.deleteBuffer(m.nrmBuf);
      this.gl.deleteVertexArray(m.vao);
    }
    this.baseGPU = null;
    this.lidGPU = null;
    this.plateGPUs = [];
    this.boardGPUs = [];
  }

  private async maybeEnsureLoadedAndRender(): Promise<void> {
    if ((!this.visibleInViewport && !this.expanded) || !this.isDisplayed()) return;
    if (this.loadedUrl === this.activeModelUrl && this.baseGPU) {
      this.requestRender();
      return;
    }
    if (this.loading) return;
    this.loading = true;
    const targetUrl = this.activeModelUrl;
    this.statusEl.hidden = false;
    this.statusEl.textContent = "Loading 3D model...";

    try {
      const [parsed, boardParts] = await Promise.all([load3MF(targetUrl), loadBoard3MF(targetUrl)]);
      if (targetUrl !== this.activeModelUrl) {
        this.loading = false;
        return;
      }
      const gl = this.ensureWebGL();
      if (!gl) {
        this.loading = false;
        return;
      }
      this.disposeGPUMeshes();
      this.parsedData = parsed;
      this.baseGPU = this.uploadMesh(gl, parsed.base);
      this.lidGPU = parsed.lid ? this.uploadMesh(gl, parsed.lid) : null;
      this.plateGPUs = parsed.plateItems.map((raw) => ({
        kind: raw.name,
        mesh: this.uploadMesh(gl, raw),
      }));
      this.boardGPUs = boardParts.map((raw) => ({
        kind: raw.name,
        mesh: this.uploadMesh(gl, raw),
      }));
      this.loadedUrl = targetUrl;
      this.syncLegendButtons();

      const fssKit = this.isFssPcbKit() && boardParts.some((m) => m.name.startsWith("fss_"));
      const [wb, lb, hb] = fssKit ? [69.28, 69.28, 70.67] : parsed.base.size;
      const firstLoad = this.dimsBadgeEl.dataset.ready !== "1";
      const prevDefault = this.defaultDistance;
      const prevPanY = this.defaultPan[1];
      this.defaultDistance = fssKit
        ? 228
        : Math.max(86, Math.hypot(wb, lb, hb) * 1.72);
      this.defaultPan = [0, fssKit ? 34.0 : hb * 0.85, 0];
      if (firstLoad) {
        this.distance = this.defaultDistance;
        this.pan = [...this.defaultPan];
        this.dimsBadgeEl.dataset.ready = "1";
      } else if (prevDefault > 0) {
        this.distance = Math.max(28, Math.min(this.maxZoomDistance(), this.distance * (this.defaultDistance / prevDefault)));
        this.pan[1] += this.defaultPan[1] - prevPanY;
      }

      const fmtMm = (n: number): string => {
        const s = n.toFixed(2);
        return s.endsWith("0") ? s.slice(0, -1) : s;
      };
      this.dimsBadgeEl.textContent = fssKit
        ? `69.3 × 69.3 × 70.7 mm · 5 × 62 mm FR-4 PCBs + 9 Supportless PLA / PETG Parts`
        : `${fmtMm(wb)} × ${fmtMm(lb)} × ${fmtMm(hb)} mm · Supportless PETG / PLA`;
      this.statusEl.hidden = true;
      this.requestRender();
    } catch (err) {
      this.statusEl.hidden = false;
      this.statusEl.textContent = `Could not load 3D model (${err instanceof Error ? err.message : "error"})`;
    } finally {
      this.loading = false;
    }
  }

  private requestRender(): void {
    if (this.rafId !== 0) return;
    this.rafId = requestAnimationFrame((ts) => this.tick(ts));
  }

  private tick(ts: number): void {
    this.rafId = 0;
    if (!this.gl || !this.baseGPU || !this.meshProg || !this.gridProg || !this.isDisplayed()) return;

    const dt = this.lastFrameTs > 0 ? Math.min(0.05, (ts - this.lastFrameTs) / 1000) : 0.016;
    let keepAnimating = false;

    const stepToward = (curr: number, target: number, speed: number): number => {
      if (Math.abs(target - curr) < 0.002) return target;
      keepAnimating = true;
      return curr + (target - curr) * Math.min(1, dt * speed);
    };

    this.openCurr = stepToward(this.openCurr, this.openTarget, 11.0);
    this.plateCurr = stepToward(this.plateCurr, this.plateTarget, 9.5);

    if (this.camAnimActive) {
      const u = Math.min(1, (ts - this.camAnimStart) / 320);
      const e = 1 - Math.pow(1 - u, 3);
      this.yaw = this.camFrom.yaw + (this.camTo.yaw - this.camFrom.yaw) * e;
      this.pitch = this.camFrom.pitch + (this.camTo.pitch - this.camFrom.pitch) * e;
      this.distance = this.camFrom.distance + (this.camTo.distance - this.camFrom.distance) * e;
      this.pan[0] = this.camFrom.pan[0] + (this.camTo.pan[0] - this.camFrom.pan[0]) * e;
      this.pan[1] = this.camFrom.pan[1] + (this.camTo.pan[1] - this.camFrom.pan[1]) * e;
      this.pan[2] = this.camFrom.pan[2] + (this.camTo.pan[2] - this.camFrom.pan[2]) * e;
      if (u >= 1) {
        this.camAnimActive = false;
      } else {
        keepAnimating = true;
      }
    }

    this.renderScene();

    if (keepAnimating) {
      this.lastFrameTs = ts;
      this.requestRender();
    } else {
      this.lastFrameTs = 0;
    }
  }

  private renderScene(): void {
    const gl = this.gl!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, this.stageEl.clientWidth);
    const cssH = Math.max(1, this.stageEl.clientHeight);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (this.canvasEl.width !== w || this.canvasEl.height !== h) {
      this.canvasEl.width = w;
      this.canvasEl.height = h;
    }
    gl.viewport(0, 0, w, h);

    const isDark = document.documentElement.classList.contains("dark");
    if (isDark) {
      gl.clearColor(0.055, 0.067, 0.090, 1.0); // #0e1117 deep studio slate
    } else {
      gl.clearColor(0.957, 0.969, 0.984, 1.0); // #f4f7fb clean drafting studio
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const eye: [number, number, number] = [
      this.pan[0] + this.distance * cp * sy,
      this.pan[1] + this.distance * sp,
      this.pan[2] + this.distance * cp * cy,
    ];

    const proj = mat4Perspective((36 * Math.PI) / 180, w / h, 1.5, 1100.0);
    const view = mat4LookAt(eye, this.pan);
    const viewProj = mat4Mul(proj, view);

    const fssKit = this.isFssPcbKit() && this.boardGPUs.some((b) => b.kind.startsWith("fss_"));
    const [wb, lb, hb] = fssKit ? [69.28, 69.28, 70.67] : this.baseGPU!.size;
    const [wl, ll, hl] = this.lidGPU ? this.lidGPU.size : [0, 0, 0];
    const plateGap = 6.0;
    const totalPlateW = fssKit && this.parsedData
      ? Math.max(this.parsedData.plateSpan[0], this.parsedData.plateSpan[1], wb)
      : this.lidGPU ? wb + plateGap + wl : wb;

    // Base center in CAD coordinates:
    // Assembled: centered at (0, 0, hb/2)
    // Print Plate: shifted left to (wb/2 - totalPlateW/2, 0, hb/2)
    const p = smoothstep(0, 1, this.plateCurr);
    const oExp = smoothstep(0, 1, this.openCurr);
    const baseTx = fssKit ? 0 : p * (wb * 0.5 - totalPlateW * 0.5);
    const baseTy = 0;
    const baseTz = fssKit ? 0 : hb * 0.5;

    // Lid pose in CAD coordinates:
    // Closed (o=0, p=0): rotY = pi, center = (0, (lb - ll)/2, hb - hl/2)
    // Open (o=1, p=0): slides +2.4 mm back to unlatch, then lifts up +(hb + 4.5) mm and slides +5.0 mm back
    const oSlide = smoothstep(0.0, 0.35, this.openCurr) * 2.4 + smoothstep(0.28, 1.0, this.openCurr) * 4.8;
    const oLift = smoothstep(0.24, 1.0, this.openCurr) * (hb + 4.2);

    const asmLidX = 0;
    const asmLidY = (lb - ll) * 0.5 + oSlide;
    const asmLidZ = hb - hl * 0.5 + oLift;

    const plateLidX = wb + plateGap + wl * 0.5 - totalPlateW * 0.5;
    const plateLidY = 0;
    const plateLidZ = hl * 0.5;

    // Arc lift during plate <-> assembled flip so the lid clears the base cleanly
    const flipArcZ = Math.sin(p * Math.PI) * (hb + 10.0);
    const lidTx = asmLidX + (plateLidX - asmLidX) * p;
    const lidTy = asmLidY + (plateLidY - asmLidY) * p;
    const lidTz = asmLidZ + (plateLidZ - asmLidZ) * p + flipArcZ;
    const lidRotY = Math.PI * (1.0 - p);

    const mp = this.meshProg!;
    const locBaseColor = gl.getUniformLocation(mp, "uBaseColor");
    const locRoughness = gl.getUniformLocation(mp, "uRoughness");
    const locPartCenter = gl.getUniformLocation(mp, "uPartCenter");
    const locTranslate = gl.getUniformLocation(mp, "uTranslate");
    const locRotY = gl.getUniformLocation(mp, "uRotY");
    const locAlpha = gl.getUniformLocation(mp, "uAlpha");

    const bindMeshProgramGlobals = () => {
      gl.useProgram(mp);
      gl.uniformMatrix4fv(gl.getUniformLocation(mp, "uViewProj"), false, viewProj);
      gl.uniformMatrix4fv(gl.getUniformLocation(mp, "uCadToGL"), false, CAD_TO_GL);
      gl.uniform3f(gl.getUniformLocation(mp, "uCamPos"), eye[0], eye[1], eye[2]);
      if (isDark) {
        gl.uniform3f(gl.getUniformLocation(mp, "uSkyColor"), 0.72, 0.80, 0.94);
        gl.uniform3f(gl.getUniformLocation(mp, "uGroundColor"), 0.22, 0.25, 0.32);
      } else {
        gl.uniform3f(gl.getUniformLocation(mp, "uSkyColor"), 0.92, 0.95, 1.0);
        gl.uniform3f(gl.getUniformLocation(mp, "uGroundColor"), 0.44, 0.49, 0.58);
      }
    };

    const fssWallOffset = (kind: string): [number, number, number] => {
      const rOut = oExp * 13.5;
      const zUp = oExp * 11.0;
      if (kind.endsWith("_s")) return [0, -rOut, zUp];
      if (kind.endsWith("_e")) return [rOut, 0, zUp];
      if (kind.endsWith("_n")) return [0, rOut, zUp];
      if (kind.endsWith("_w")) return [-rOut, 0, zUp];
      return [0, 0, 0];
    };

    const drawBaseMesh = (alpha: number) => {
      if (fssKit) {
        if (isDark) gl.uniform3f(locBaseColor, 0.30, 0.35, 0.43);
        else gl.uniform3f(locBaseColor, 0.31, 0.37, 0.46);
        gl.uniform1f(locRoughness, 0.54);
        gl.uniform1f(locAlpha, alpha);
        gl.uniform3f(locPartCenter, 0, 0, 0);
        gl.uniform1f(locRotY, 0.0);
        if (p > 0.5) {
          gl.uniform3f(locTranslate, 0, 0, 0);
          for (const item of this.plateGPUs) {
            gl.bindVertexArray(item.mesh.vao);
            gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
          }
          return;
        }
        for (const item of this.boardGPUs) {
          if (item.kind === "fss_frame_base") {
            gl.uniform3f(locTranslate, 0, 0, 0);
            gl.bindVertexArray(item.mesh.vao);
            gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
          } else if (item.kind === "fss_frame_top") {
            gl.uniform3f(locTranslate, 0, 0, oExp * 26.0);
            gl.bindVertexArray(item.mesh.vao);
            gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
          }
        }
        return;
      }
      if (isDark) {
        gl.uniform3f(locBaseColor, 0.30, 0.35, 0.43);
      } else {
        gl.uniform3f(locBaseColor, 0.31, 0.37, 0.46);
      }
      gl.uniform1f(locRoughness, 0.56);
      gl.uniform1f(locAlpha, alpha);
      gl.uniform3f(locPartCenter, wb * 0.5, lb * 0.5, hb * 0.5);
      gl.uniform3f(locTranslate, baseTx, baseTy, baseTz);
      gl.uniform1f(locRotY, 0.0);
      gl.bindVertexArray(this.baseGPU!.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.baseGPU!.vertCount);
    };

    const drawBoardMeshes = (alpha: number) => {
      if (this.boardGPUs.length === 0) return;
      if (fssKit) {
        if (p > 0.5) return;
        gl.uniform1f(locAlpha, alpha);
        gl.uniform3f(locPartCenter, 0, 0, 0);
        gl.uniform3f(locTranslate, 0, 0, oExp * 3.0);
        gl.uniform1f(locRotY, 0.0);
        for (const item of this.boardGPUs) {
          if (item.kind !== "fss_timer") continue;
          gl.uniform3f(locBaseColor, 0.18, 0.44, 0.84);
          gl.uniform1f(locRoughness, 0.48);
          gl.bindVertexArray(item.mesh.vao);
          gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
        }
        return;
      }
      const isBluePCB = this.activeModelUrl.toLowerCase().includes("zero");
      gl.uniform1f(locAlpha, alpha);
      gl.uniform3f(locPartCenter, wb * 0.5, lb * 0.5, hb * 0.5);
      gl.uniform3f(locTranslate, baseTx, baseTy, baseTz);
      gl.uniform1f(locRotY, 0.0);
      for (const item of this.boardGPUs) {
        if (item.kind.includes("brass")) {
          gl.uniform3f(locBaseColor, 0.92, 0.72, 0.22);
          gl.uniform1f(locRoughness, 0.20);
        } else if (item.kind.includes("metal")) {
          gl.uniform3f(locBaseColor, 0.76, 0.81, 0.88);
          gl.uniform1f(locRoughness, 0.22);
        } else if (item.kind.includes("fpc")) {
          gl.uniform3f(locBaseColor, 0.12, 0.13, 0.15);
          gl.uniform1f(locRoughness, 0.72);
        } else if (item.kind.includes("heatshrink")) {
          gl.uniform3f(locBaseColor, 0.08, 0.09, 0.12);
          gl.uniform1f(locRoughness, 0.54);
        } else if (item.kind.includes("coax")) {
          gl.uniform3f(locBaseColor, 0.17, 0.19, 0.24);
          gl.uniform1f(locRoughness, 0.68);
        } else if (item.kind.includes("led")) {
          gl.uniform3f(locBaseColor, 0.95, 0.24, 0.22);
          gl.uniform1f(locRoughness, 0.30);
        } else if (isBluePCB) {
          gl.uniform3f(locBaseColor, 0.11, 0.32, 0.58);
          gl.uniform1f(locRoughness, 0.56);
        } else {
          gl.uniform3f(locBaseColor, 0.10, 0.29, 0.22);
          gl.uniform1f(locRoughness, 0.56);
        }
        gl.bindVertexArray(item.mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
      }
    };

    const drawLidMesh = (alpha: number) => {
      if (fssKit) {
        if (p > 0.5) return;
        gl.uniform1f(locAlpha, alpha);
        gl.uniform3f(locPartCenter, 0, 0, 0);
        gl.uniform1f(locRotY, 0.0);
        for (const item of this.boardGPUs) {
          if (item.kind.startsWith("fss_pcb_")) {
            const [dx, dy, dz] = fssWallOffset(item.kind);
            gl.uniform3f(locBaseColor, 0.09, 0.38, 0.22);
            gl.uniform1f(locRoughness, 0.50);
            gl.uniform3f(locTranslate, dx, dy, dz);
            gl.bindVertexArray(item.mesh.vao);
            gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
          } else if (item.kind.startsWith("fss_copper_")) {
            const [dx, dy, dz] = fssWallOffset(item.kind);
            gl.uniform3f(locBaseColor, 0.92, 0.68, 0.18);
            gl.uniform1f(locRoughness, 0.20);
            gl.uniform3f(locTranslate, dx, dy, dz);
            gl.bindVertexArray(item.mesh.vao);
            gl.drawArrays(gl.TRIANGLES, 0, item.mesh.vertCount);
          }
        }
        return;
      }
      if (!this.lidGPU) return;
      if (isDark) {
        gl.uniform3f(locBaseColor, 0.26, 0.58, 0.96);
      } else {
        gl.uniform3f(locBaseColor, 0.19, 0.47, 0.88);
      }
      gl.uniform1f(locRoughness, 0.46);
      gl.uniform1f(locAlpha, alpha);
      gl.uniform3f(locPartCenter, wl * 0.5, ll * 0.5, hl * 0.5);
      gl.uniform3f(locTranslate, lidTx, lidTy, lidTz);
      gl.uniform1f(locRotY, lidRotY);
      gl.bindVertexArray(this.lidGPU.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.lidGPU.vertCount);
    };

    const baseVis = this.partVis.base;
    const boardVis = this.boardGPUs.length > 0 ? this.partVis.board : "hidden";
    const lidVis = this.lidGPU || fssKit ? this.partVis.lid : "hidden";

    // 1. Pass 1: Solid opaque components (full depth buffer write)
    bindMeshProgramGlobals();
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);

    if (baseVis === "solid") drawBaseMesh(1.0);
    if (boardVis === "solid") drawBoardMeshes(1.0);
    if (lidVis === "solid") drawLidMesh(1.0);

    // 2. Pass 2: Reference millimeter build-plate grid + soft contact shadow on Y=0
    // Drawn before translucent X-ray shells so the grid remains visible through X-ray parts.
    const gp = this.gridProg!;
    gl.useProgram(gp);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    const gridRadius = Math.max(75, Math.max(totalPlateW, lb) * 1.35);
    gl.uniformMatrix4fv(gl.getUniformLocation(gp, "uViewProj"), false, viewProj);
    gl.uniform2f(gl.getUniformLocation(gp, "uGridCenterXZ"), 0.0, 0.0);
    gl.uniform1f(gl.getUniformLocation(gp, "uGridRadius"), gridRadius);

    const baseVisible = baseVis !== "hidden" || boardVis !== "hidden";
    const lidOnPlateVisible = lidVis !== "hidden" && p > 0.5;
    const shadowFade = baseVis === "solid" || (lidOnPlateVisible && lidVis === "solid") ? 1.0 : 0.45;

    if (isDark) {
      gl.uniform3f(gl.getUniformLocation(gp, "uMinorColor"), 0.16, 0.20, 0.27);
      gl.uniform3f(gl.getUniformLocation(gp, "uMajorColor"), 0.24, 0.30, 0.40);
      gl.uniform1f(gl.getUniformLocation(gp, "uGridAlpha"), 0.85);
      gl.uniform1f(gl.getUniformLocation(gp, "uShadowStrength"), 0.45 * shadowFade);
    } else {
      gl.uniform3f(gl.getUniformLocation(gp, "uMinorColor"), 0.82, 0.86, 0.92);
      gl.uniform3f(gl.getUniformLocation(gp, "uMajorColor"), 0.68, 0.75, 0.84);
      gl.uniform1f(gl.getUniformLocation(gp, "uGridAlpha"), 0.90);
      gl.uniform1f(gl.getUniformLocation(gp, "uShadowStrength"), 0.16 * shadowFade);
    }

    // Shadow footprints on WebGL (X = cadX, Z = -cadY)
    if (baseVisible) {
      gl.uniform4f(gl.getUniformLocation(gp, "uShadowBoxA"), baseTx, -baseTy, wb * 0.5, lb * 0.5);
    } else {
      gl.uniform4f(gl.getUniformLocation(gp, "uShadowBoxA"), 0, 0, 0, 0);
    }
    if (lidOnPlateVisible) {
      gl.uniform4f(gl.getUniformLocation(gp, "uShadowBoxB"), lidTx, -lidTy, wl * 0.5, ll * 0.5);
    } else {
      gl.uniform4f(gl.getUniformLocation(gp, "uShadowBoxB"), 0, 0, 0, 0);
    }

    gl.bindVertexArray(this.gridVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // 3. Pass 3: Two-pass back-face -> front-face X-ray shells sorted back-to-front
    if (baseVis === "xray" || boardVis === "xray" || lidVis === "xray") {
      bindMeshProgramGlobals();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);

      const dist2 = (wx: number, wy: number, wz: number): number => {
        const dx = eye[0] - wx, dy = eye[1] - wy, dz = eye[2] - wz;
        return dx * dx + dy * dy + dz * dz;
      };
      // CAD (x, y, z) maps to WebGL (x, z, -y); bias inner board slightly farther than outer base shell
      const xrayDrawList: Array<{ d2: number; draw: (alpha: number) => void }> = [];
      if (boardVis === "xray") {
        xrayDrawList.push({ d2: dist2(baseTx, baseTz, -baseTy) + 0.5, draw: drawBoardMeshes });
      }
      if (baseVis === "xray") {
        xrayDrawList.push({ d2: dist2(baseTx, baseTz, -baseTy), draw: drawBaseMesh });
      }
      if (lidVis === "xray") {
        xrayDrawList.push({ d2: dist2(lidTx, lidTz, -lidTy), draw: drawLidMesh });
      }
      xrayDrawList.sort((a, b) => b.d2 - a.d2);

      for (const item of xrayDrawList) {
        gl.cullFace(gl.FRONT);
        item.draw(0.09);
        gl.cullFace(gl.BACK);
        item.draw(0.19);
      }
      gl.disable(gl.CULL_FACE);
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}
