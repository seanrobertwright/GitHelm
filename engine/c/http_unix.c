/*
 * Native Linux/macOS HTTPS/HTTP transport via dynamically loaded libcurl (zero link-time dep).
 */
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <dlfcn.h>

static __thread uint8_t *g_pending_buf = NULL;
static __thread size_t g_pending_len = 0;

static void clear_pending(void) {
    if (g_pending_buf) {
        free(g_pending_buf);
        g_pending_buf = NULL;
    }
    g_pending_len = 0;
}

static void write_u32_le(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v & 0xff);
    p[1] = (uint8_t)((v >> 8) & 0xff);
    p[2] = (uint8_t)((v >> 16) & 0xff);
    p[3] = (uint8_t)((v >> 24) & 0xff);
}

typedef struct {
    uint8_t *data;
    size_t len;
    size_t cap;
} DynBuf;

static size_t write_cb(void *ptr, size_t size, size_t nmemb, void *userdata) {
    size_t n = size * nmemb;
    DynBuf *b = (DynBuf *)userdata;
    if (b->len + n > b->cap) {
        size_t next = b->cap ? b->cap * 2 : 16384;
        while (next < b->len + n) next *= 2;
        if (next > 64 * 1024 * 1024) return 0;
        uint8_t *nb = (uint8_t *)realloc(b->data, next);
        if (!nb) return 0;
        b->data = nb;
        b->cap = next;
    }
    memcpy(b->data + b->len, ptr, n);
    b->len += n;
    return n;
}

static int32_t pack_and_return(
    uint32_t status,
    const uint8_t *hdrs, size_t hdr_len,
    const uint8_t *body, size_t body_len,
    uint8_t *out_buf, size_t out_cap,
    uint64_t *out_len
) {
    size_t total = 12 + hdr_len + body_len;
    *out_len = (uint64_t)total;
    if (total <= out_cap && out_buf) {
        write_u32_le(out_buf + 0, status);
        write_u32_le(out_buf + 4, (uint32_t)hdr_len);
        write_u32_le(out_buf + 8, (uint32_t)body_len);
        if (hdr_len > 0 && hdrs) memcpy(out_buf + 12, hdrs, hdr_len);
        if (body_len > 0 && body) memcpy(out_buf + 12 + hdr_len, body, body_len);
        return status == 0 ? 1 : 0;
    }
    clear_pending();
    g_pending_buf = (uint8_t *)malloc(total);
    if (!g_pending_buf) return 1;
    write_u32_le(g_pending_buf + 0, status);
    write_u32_le(g_pending_buf + 4, (uint32_t)hdr_len);
    write_u32_le(g_pending_buf + 8, (uint32_t)body_len);
    if (hdr_len > 0 && hdrs) memcpy(g_pending_buf + 12, hdrs, hdr_len);
    if (body_len > 0 && body) memcpy(g_pending_buf + 12 + hdr_len, body, body_len);
    g_pending_len = total;
    return 2;
}

int32_t githelm_http_take_pending(uint8_t *out_buf, size_t out_cap, uint64_t *out_len) {
    if (!out_len || !g_pending_buf || g_pending_len == 0) {
        if (out_len) *out_len = 0;
        return 1;
    }
    *out_len = (uint64_t)g_pending_len;
    if (g_pending_len > out_cap || !out_buf) return 2;
    memcpy(out_buf, g_pending_buf, g_pending_len);
    uint32_t status = (uint32_t)g_pending_buf[0]
        | ((uint32_t)g_pending_buf[1] << 8)
        | ((uint32_t)g_pending_buf[2] << 16)
        | ((uint32_t)g_pending_buf[3] << 24);
    clear_pending();
    return status == 0 ? 1 : 0;
}

/* libcurl ABI constants */
#define CURLOPT_URL            10002
#define CURLOPT_CUSTOMREQUEST  10036
#define CURLOPT_HTTPHEADER     10023
#define CURLOPT_POSTFIELDS     10015
#define CURLOPT_POSTFIELDSIZE  60
#define CURLOPT_WRITEFUNCTION  20011
#define CURLOPT_WRITEDATA      10001
#define CURLOPT_HEADERFUNCTION 20079
#define CURLOPT_HEADERDATA     10029
#define CURLOPT_FOLLOWLOCATION 52
#define CURLOPT_TIMEOUT_MS     155
#define CURLOPT_USERAGENT      10018
#define CURLINFO_RESPONSE_CODE 0x200002

int32_t githelm_http_request(
    const uint8_t *method_ptr, size_t method_len,
    const uint8_t *url_ptr, size_t url_len,
    const uint8_t *headers_ptr, size_t headers_len,
    const uint8_t *body_ptr, size_t body_len,
    uint32_t timeout_ms,
    uint8_t *out_buf, size_t out_cap,
    uint64_t *out_len
) {
    if (!out_len) return 1;
    clear_pending();
    *out_len = 0;

    static void *curl_lib = NULL;
    if (!curl_lib) {
#if defined(__APPLE__)
        curl_lib = dlopen("libcurl.4.dylib", RTLD_LAZY);
        if (!curl_lib) curl_lib = dlopen("libcurl.dylib", RTLD_LAZY);
#else
        curl_lib = dlopen("libcurl.so.4", RTLD_LAZY);
        if (!curl_lib) curl_lib = dlopen("libcurl.so", RTLD_LAZY);
#endif
    }
    if (!curl_lib) {
        const char *msg = "libcurl not found on system";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    typedef void *(*easy_init_fn)(void);
    typedef int (*easy_setopt_fn)(void *, int, ...);
    typedef int (*easy_perform_fn)(void *);
    typedef int (*easy_getinfo_fn)(void *, int, ...);
    typedef void (*easy_cleanup_fn)(void *);
    typedef void *(*slist_append_fn)(void *, const char *);
    typedef void (*slist_free_fn)(void *);

    easy_init_fn easy_init = (easy_init_fn)dlsym(curl_lib, "curl_easy_init");
    easy_setopt_fn easy_setopt = (easy_setopt_fn)dlsym(curl_lib, "curl_easy_setopt");
    easy_perform_fn easy_perform = (easy_perform_fn)dlsym(curl_lib, "curl_easy_perform");
    easy_getinfo_fn easy_getinfo = (easy_getinfo_fn)dlsym(curl_lib, "curl_easy_getinfo");
    easy_cleanup_fn easy_cleanup = (easy_cleanup_fn)dlsym(curl_lib, "curl_easy_cleanup");
    slist_append_fn slist_append = (slist_append_fn)dlsym(curl_lib, "curl_slist_append");
    slist_free_fn slist_free = (slist_free_fn)dlsym(curl_lib, "curl_slist_free_all");

    if (!easy_init || !easy_setopt || !easy_perform || !easy_getinfo || !easy_cleanup) {
        const char *msg = "libcurl symbols missing";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    void *curl = easy_init();
    if (!curl) {
        const char *msg = "curl_easy_init failed";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    char *url_c = (char *)malloc(url_len + 1);
    char *method_c = (char *)malloc(method_len + 1);
    memcpy(url_c, url_ptr, url_len); url_c[url_len] = '\0';
    memcpy(method_c, method_ptr, method_len); method_c[method_len] = '\0';

    void *hdr_list = NULL;
    if (headers_ptr && headers_len > 0 && slist_append) {
        size_t i = 0;
        while (i < headers_len) {
            size_t start = i;
            while (i < headers_len && headers_ptr[i] != '\n' && headers_ptr[i] != '\r') i++;
            if (i > start) {
                char *line = (char *)malloc(i - start + 1);
                memcpy(line, headers_ptr + start, i - start);
                line[i - start] = '\0';
                hdr_list = slist_append(hdr_list, line);
                free(line);
            }
            while (i < headers_len && (headers_ptr[i] == '\n' || headers_ptr[i] == '\r')) i++;
        }
    }

    DynBuf body_buf = { NULL, 0, 0 };
    DynBuf hdr_buf = { NULL, 0, 0 };

    easy_setopt(curl, CURLOPT_URL, url_c);
    easy_setopt(curl, CURLOPT_CUSTOMREQUEST, method_c);
    easy_setopt(curl, CURLOPT_USERAGENT, "GitHelm/0.4.0");
    easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
    easy_setopt(curl, CURLOPT_TIMEOUT_MS, (long)(timeout_ms > 0 ? timeout_ms : 30000));
    easy_setopt(curl, CURLOPT_WRITEFUNCTION, write_cb);
    easy_setopt(curl, CURLOPT_WRITEDATA, &body_buf);
    easy_setopt(curl, CURLOPT_HEADERFUNCTION, write_cb);
    easy_setopt(curl, CURLOPT_HEADERDATA, &hdr_buf);
    if (hdr_list) easy_setopt(curl, CURLOPT_HTTPHEADER, hdr_list);
    if (body_len > 0 && body_ptr) {
        easy_setopt(curl, CURLOPT_POSTFIELDS, (const char *)body_ptr);
        easy_setopt(curl, CURLOPT_POSTFIELDSIZE, (long)body_len);
    }

    int res = easy_perform(curl);
    long status = 0;
    if (res == 0) {
        easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
    }

    if (hdr_list && slist_free) slist_free(hdr_list);
    easy_cleanup(curl);
    free(url_c);
    free(method_c);

    if (res != 0) {
        free(body_buf.data);
        free(hdr_buf.data);
        const char *msg = "libcurl request failed";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    int32_t rc = pack_and_return(
        (uint32_t)status,
        hdr_buf.data, hdr_buf.len,
        body_buf.data, body_buf.len,
        out_buf, out_cap, out_len
    );
    free(body_buf.data);
    free(hdr_buf.data);
    return rc;
}
