// Shared Blood WebAssembly (`githelm_core.wasm`) bridge for GitHelm Chrome Clipper (MV3).

let wasmPromise = null;

async function loadClipperWasm() {
  if (wasmPromise) return wasmPromise;
  wasmPromise = (async () => {
    if (typeof WebAssembly === 'undefined' || typeof chrome === 'undefined' || !chrome.runtime?.getURL) {
      return null;
    }
    try {
      const url = chrome.runtime.getURL('lib/githelm_core.wasm');
      const res = await fetch(url);
      if (!res.ok) return null;
      const bytes = await res.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const exp = instance.exports;
      if (typeof exp.__wasm_call_ctors === 'function') exp.__wasm_call_ctors();
      return typeof exp.githelm_wasm_call === 'function' ? exp : null;
    } catch {
      return null;
    }
  })();
  return wasmPromise;
}

export async function callClipperWasm(cmd, payload) {
  const wasm = await loadClipperWasm();
  if (!wasm) return null;

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const cmdBytes = enc.encode(cmd);
  const payBytes = enc.encode(payload);

  const cmdPtr = wasm.blood_alloc(Math.max(1, cmdBytes.length), 16) >>> 0;
  const payPtr = wasm.blood_alloc(Math.max(1, payBytes.length), 16) >>> 0;
  const outLenPtr = wasm.blood_alloc(8, 8) >>> 0;
  let outCap = Math.max(4096, payBytes.length * 2 + 4096);
  let outPtr = wasm.blood_alloc(outCap, 16) >>> 0;
  if (!cmdPtr || !payPtr || !outLenPtr || !outPtr) return null;

  try {
    let mem = new Uint8Array(wasm.memory.buffer);
    mem.set(cmdBytes, cmdPtr);
    mem.set(payBytes, payPtr);

    let rc = wasm.githelm_wasm_call(cmdPtr, cmdBytes.length, payPtr, payBytes.length, outPtr, outCap, outLenPtr);
    let dv = new DataView(wasm.memory.buffer);
    let needed = Number(dv.getBigUint64(outLenPtr, true));

    if (rc === 2 && needed > outCap && needed <= 8 * 1024 * 1024) {
      wasm.blood_free(outPtr, outCap);
      outCap = needed;
      outPtr = wasm.blood_alloc(outCap, 16) >>> 0;
      if (!outPtr) return null;
      rc = wasm.githelm_wasm_call(cmdPtr, cmdBytes.length, payPtr, payBytes.length, outPtr, outCap, outLenPtr);
      dv = new DataView(wasm.memory.buffer);
      needed = Number(dv.getBigUint64(outLenPtr, true));
    }
    if (rc !== 0) return null;
    mem = new Uint8Array(wasm.memory.buffer);
    return JSON.parse(dec.decode(mem.subarray(outPtr, outPtr + Math.min(needed, outCap))));
  } catch {
    return null;
  } finally {
    wasm.blood_free(cmdPtr, Math.max(1, cmdBytes.length));
    wasm.blood_free(payPtr, Math.max(1, payBytes.length));
    wasm.blood_free(outLenPtr, 8);
    if (outPtr) wasm.blood_free(outPtr, outCap);
  }
}
