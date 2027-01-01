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
    (void)entropy_ptr;
    (void)entropy_len;
    if (!out_len) {
        return 1;
    }
    *out_len = (uint64_t)plain_len;
    if (plain_len > out_cap) {
        return 2;
    }
    if (plain_len > 0 && plain_ptr && out_ptr) {
        memcpy(out_ptr, plain_ptr, plain_len);
    }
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
    (void)entropy_ptr;
    (void)entropy_len;
    if (!out_len || !blob_ptr || blob_len == 0) {
        return 1;
    }
    /* Windows-only Git-It LocalMachine flag is not supported on non-Windows hosts */
    if (extra_flags != 0) {
        *out_len = 0;
        return 1;
    }
    *out_len = (uint64_t)blob_len;
    if (blob_len > out_cap) {
        return 2;
    }
    if (out_ptr) {
        memcpy(out_ptr, blob_ptr, blob_len);
    }
    return 0;
}
