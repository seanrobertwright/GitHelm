// Pure-Blood WebAssembly (`githelm_core.wasm`) loader for Browser Preview (!isTauriRuntime).

interface BloodWasmExports {
  memory: WebAssembly.Memory;
  blood_alloc: (size: number, align: number) => number;
  blood_free: (ptr: number, size: number) => void;
  githelm_wasm_call: (
    cmdPtr: number,
    cmdLen: number,
    payloadPtr: number,
    payloadLen: number,
    outPtr: number,
    outLen: number,
    outSizePtr: number,
  ) => number;
  __wasm_call_ctors?: () => void;
}

let wasmPromise: Promise<BloodWasmExports | null> | null = null;

async function loadBloodWasm(): Promise<BloodWasmExports | null> {
  if (wasmPromise) return wasmPromise;
  wasmPromise = (async () => {
    if (typeof WebAssembly === 'undefined' || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch('/githelm_core.wasm');
      if (!res.ok) return null;
      const bytes = await res.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const exports = instance.exports as unknown as BloodWasmExports;
      if (typeof exports.__wasm_call_ctors === 'function') {
        exports.__wasm_call_ctors();
      }
      if (typeof exports.githelm_wasm_call !== 'function') return null;
      return exports;
    } catch {
      return null;
    }
  })();
  return wasmPromise;
}

export async function callBloodWasm<T>(cmd: string, payload: string): Promise<T | null> {
  const wasm = await loadBloodWasm();
  if (!wasm) return null;

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const cmdBytes = enc.encode(cmd);
  const payBytes = enc.encode(payload);

  const cmdPtr = wasm.blood_alloc(Math.max(1, cmdBytes.length), 16) >>> 0;
  const payPtr = wasm.blood_alloc(Math.max(1, payBytes.length), 16) >>> 0;
  const outLenPtr = wasm.blood_alloc(8, 8) >>> 0;
  if (!cmdPtr || !payPtr || !outLenPtr) return null;

  let outCap = Math.max(4096, payBytes.length * 2 + 4096);
  let outPtr = wasm.blood_alloc(outCap, 16) >>> 0;
  if (!outPtr) {
    wasm.blood_free(cmdPtr, Math.max(1, cmdBytes.length));
    wasm.blood_free(payPtr, Math.max(1, payBytes.length));
    wasm.blood_free(outLenPtr, 8);
    return null;
  }

  try {
    let mem = new Uint8Array(wasm.memory.buffer);
    mem.set(cmdBytes, cmdPtr);
    mem.set(payBytes, payPtr);

    let rc = wasm.githelm_wasm_call(
      cmdPtr,
      cmdBytes.length,
      payPtr,
      payBytes.length,
      outPtr,
      outCap,
      outLenPtr,
    );

    let dv = new DataView(wasm.memory.buffer);
    let needed = Number(dv.getBigUint64(outLenPtr, true));

    if (rc === 2 && needed > outCap && needed <= 16 * 1024 * 1024) {
      wasm.blood_free(outPtr, outCap);
      outCap = needed;
      outPtr = wasm.blood_alloc(outCap, 16) >>> 0;
      if (!outPtr) return null;
      rc = wasm.githelm_wasm_call(
        cmdPtr,
        cmdBytes.length,
        payPtr,
        payBytes.length,
        outPtr,
        outCap,
        outLenPtr,
      );
      dv = new DataView(wasm.memory.buffer);
      needed = Number(dv.getBigUint64(outLenPtr, true));
    }

    if (rc !== 0) return null;
    mem = new Uint8Array(wasm.memory.buffer);
    const jsonText = dec.decode(mem.subarray(outPtr, outPtr + Math.min(needed, outCap)));
    return JSON.parse(jsonText) as T;
  } catch {
    return null;
  } finally {
    wasm.blood_free(cmdPtr, Math.max(1, cmdBytes.length));
    wasm.blood_free(payPtr, Math.max(1, payBytes.length));
    wasm.blood_free(outLenPtr, 8);
    if (outPtr) wasm.blood_free(outPtr, outCap);
  }
}
