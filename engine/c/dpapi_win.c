#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wincrypt.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

int32_t githelm_dpapi_protect(
    const uint8_t *plain_ptr,
    size_t plain_len,
    const uint8_t *entropy_ptr,
    size_t entropy_len,
    uint8_t *out_ptr,
    size_t out_cap,
    uint64_t *out_len
) {
    if (!out_len) {
        return 1;
    }
    *out_len = 0;

    DATA_BLOB in_blob;
    in_blob.cbData = (DWORD)plain_len;
    in_blob.pbData = (BYTE *)(plain_len > 0 ? plain_ptr : (const uint8_t *)"");

    DATA_BLOB ent_blob;
    ent_blob.cbData = (DWORD)entropy_len;
    ent_blob.pbData = (BYTE *)(entropy_len > 0 ? entropy_ptr : (const uint8_t *)"");

    DATA_BLOB out_blob;
    out_blob.cbData = 0;
    out_blob.pbData = NULL;

    BOOL ok = CryptProtectData(
        &in_blob,
        NULL,
        entropy_len > 0 ? &ent_blob : NULL,
        NULL,
        NULL,
        CRYPTPROTECT_UI_FORBIDDEN,
        &out_blob
    );
    if (!ok || !out_blob.pbData) {
        return 1;
    }

    *out_len = (uint64_t)out_blob.cbData;
    if ((size_t)out_blob.cbData > out_cap) {
        LocalFree(out_blob.pbData);
        return 2;
    }
    if (out_blob.cbData > 0 && out_ptr) {
        memcpy(out_ptr, out_blob.pbData, out_blob.cbData);
    }
    LocalFree(out_blob.pbData);
    return 0;
}

int32_t githelm_dpapi_unprotect(
    const uint8_t *blob_ptr,
    size_t blob_len,
    const uint8_t *entropy_ptr,
    size_t entropy_len,
    uint32_t extra_flags,
    uint8_t *out_ptr,
    size_t out_cap,
    uint64_t *out_len
) {
    if (!out_len || !blob_ptr || blob_len == 0) {
        return 1;
    }
    *out_len = 0;

    DATA_BLOB in_blob;
    in_blob.cbData = (DWORD)blob_len;
    in_blob.pbData = (BYTE *)blob_ptr;

    DATA_BLOB ent_blob;
    ent_blob.cbData = (DWORD)entropy_len;
    ent_blob.pbData = (BYTE *)(entropy_len > 0 ? entropy_ptr : (const uint8_t *)"");

    DATA_BLOB out_blob;
    out_blob.cbData = 0;
    out_blob.pbData = NULL;

    BOOL ok = CryptUnprotectData(
        &in_blob,
        NULL,
        entropy_len > 0 ? &ent_blob : NULL,
        NULL,
        NULL,
        CRYPTPROTECT_UI_FORBIDDEN | extra_flags,
        &out_blob
    );
    if (!ok || !out_blob.pbData) {
        return 1;
    }

    *out_len = (uint64_t)out_blob.cbData;
    if ((size_t)out_blob.cbData > out_cap) {
        SecureZeroMemory(out_blob.pbData, out_blob.cbData);
        LocalFree(out_blob.pbData);
        return 2;
    }
    if (out_blob.cbData > 0 && out_ptr) {
        memcpy(out_ptr, out_blob.pbData, out_blob.cbData);
    }
    SecureZeroMemory(out_blob.pbData, out_blob.cbData);
    LocalFree(out_blob.pbData);
    return 0;
}
