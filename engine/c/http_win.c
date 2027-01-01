/*
 * Native Windows HTTPS/HTTP transport via WinHTTP (Schannel TLS 1.3 + Windows CA store).
 * Zero external dependencies — links only built-in winhttp.lib.
 */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

static __declspec(thread) uint8_t *g_pending_buf = NULL;
static __declspec(thread) size_t g_pending_len = 0;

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

static wchar_t *utf8_to_wide(const uint8_t *src, size_t len) {
    if (!src || len == 0) {
        wchar_t *empty = (wchar_t *)calloc(1, sizeof(wchar_t));
        return empty;
    }
    int needed = MultiByteToWideChar(CP_UTF8, 0, (const char *)src, (int)len, NULL, 0);
    if (needed <= 0) return NULL;
    wchar_t *w = (wchar_t *)calloc((size_t)needed + 1, sizeof(wchar_t));
    if (!w) return NULL;
    MultiByteToWideChar(CP_UTF8, 0, (const char *)src, (int)len, w, needed);
    w[needed] = L'\0';
    return w;
}

static char *wide_to_utf8(const wchar_t *src, int wlen, size_t *out_len) {
    if (!src || wlen == 0) {
        if (out_len) *out_len = 0;
        return (char *)calloc(1, 1);
    }
    int needed = WideCharToMultiByte(CP_UTF8, 0, src, wlen, NULL, 0, NULL, NULL);
    if (needed <= 0) {
        if (out_len) *out_len = 0;
        return (char *)calloc(1, 1);
    }
    char *s = (char *)calloc((size_t)needed + 1, 1);
    if (!s) {
        if (out_len) *out_len = 0;
        return NULL;
    }
    WideCharToMultiByte(CP_UTF8, 0, src, wlen, s, needed, NULL, NULL);
    s[needed] = '\0';
    if (out_len) *out_len = (size_t)needed;
    return s;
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
    if (g_pending_len > out_cap || !out_buf) {
        return 2;
    }
    memcpy(out_buf, g_pending_buf, g_pending_len);
    uint32_t status = (uint32_t)g_pending_buf[0]
        | ((uint32_t)g_pending_buf[1] << 8)
        | ((uint32_t)g_pending_buf[2] << 16)
        | ((uint32_t)g_pending_buf[3] << 24);
    clear_pending();
    return status == 0 ? 1 : 0;
}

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

    wchar_t *wmethod = utf8_to_wide(method_ptr, method_len);
    wchar_t *wurl = utf8_to_wide(url_ptr, url_len);
    wchar_t *whdrs = utf8_to_wide(headers_ptr, headers_len);
    if (!wmethod || !wurl || !whdrs) {
        free(wmethod); free(wurl); free(whdrs);
        const char *msg = "invalid utf8 in http request";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    URL_COMPONENTS uc;
    memset(&uc, 0, sizeof(uc));
    uc.dwStructSize = sizeof(uc);
    wchar_t host[512];
    wchar_t path[4096];
    uc.lpszHostName = host;
    uc.dwHostNameLength = 512;
    uc.lpszUrlPath = path;
    uc.dwUrlPathLength = 4096;

    if (!WinHttpCrackUrl(wurl, (DWORD)wcslen(wurl), 0, &uc)) {
        free(wmethod); free(wurl); free(whdrs);
        const char *msg = "WinHttpCrackUrl failed";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    HINTERNET hSession = WinHttpOpen(
        L"GitHelm/0.4.0",
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0
    );
    if (!hSession) {
        free(wmethod); free(wurl); free(whdrs);
        const char *msg = "WinHttpOpen failed";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    int tmo = (int)(timeout_ms > 0 ? timeout_ms : 30000);
    WinHttpSetTimeouts(hSession, tmo, tmo, tmo, tmo);

    HINTERNET hConnect = WinHttpConnect(hSession, uc.lpszHostName, uc.nPort, 0);
    if (!hConnect) {
        WinHttpCloseHandle(hSession);
        free(wmethod); free(wurl); free(whdrs);
        const char *msg = "WinHttpConnect failed";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    HINTERNET hRequest = WinHttpOpenRequest(
        hConnect,
        wmethod,
        uc.lpszUrlPath,
        NULL,
        WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,
        flags
    );
    if (!hRequest) {
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        free(wmethod); free(wurl); free(whdrs);
        const char *msg = "WinHttpOpenRequest failed";
        return pack_and_return(0, NULL, 0, (const uint8_t *)msg, strlen(msg), out_buf, out_cap, out_len);
    }

    if (wcslen(whdrs) > 0) {
        WinHttpAddRequestHeaders(hRequest, whdrs, (DWORD)-1L, WINHTTP_ADDREQ_FLAG_ADD | WINHTTP_ADDREQ_FLAG_REPLACE);
    }

    BOOL sent = WinHttpSendRequest(
        hRequest,
        WINHTTP_NO_ADDITIONAL_HEADERS,
        0,
        body_len > 0 ? (LPVOID)body_ptr : WINHTTP_NO_REQUEST_DATA,
        (DWORD)body_len,
        (DWORD)body_len,
        0
    );

    if (!sent || !WinHttpReceiveResponse(hRequest, NULL)) {
        DWORD err = GetLastError();
        char errbuf[128];
        snprintf(errbuf, sizeof(errbuf), "WinHTTP request failed (err=%lu)", (unsigned long)err);
        WinHttpCloseHandle(hRequest);
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        free(wmethod); free(wurl); free(whdrs);
        return pack_and_return(0, NULL, 0, (const uint8_t *)errbuf, strlen(errbuf), out_buf, out_cap, out_len);
    }

    DWORD status_code = 0;
    DWORD status_size = sizeof(status_code);
    WinHttpQueryHeaders(
        hRequest,
        WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_HEADER_NAME_BY_INDEX,
        &status_code,
        &status_size,
        WINHTTP_NO_HEADER_INDEX
    );

    DWORD raw_hdr_bytes = 0;
    WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_RAW_HEADERS_CRLF, WINHTTP_HEADER_NAME_BY_INDEX, NULL, &raw_hdr_bytes, WINHTTP_NO_HEADER_INDEX);
    char *hdr_utf8 = NULL;
    size_t hdr_utf8_len = 0;
    if (raw_hdr_bytes > 0) {
        wchar_t *whdr_out = (wchar_t *)calloc(raw_hdr_bytes + 2, 1);
        if (whdr_out && WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_RAW_HEADERS_CRLF, WINHTTP_HEADER_NAME_BY_INDEX, whdr_out, &raw_hdr_bytes, WINHTTP_NO_HEADER_INDEX)) {
            hdr_utf8 = wide_to_utf8(whdr_out, (int)(raw_hdr_bytes / sizeof(wchar_t)), &hdr_utf8_len);
        }
        free(whdr_out);
    }

    size_t resp_cap = 16384;
    size_t resp_len = 0;
    uint8_t *resp_body = (uint8_t *)malloc(resp_cap);
    if (resp_body) {
        for (;;) {
            DWORD avail = 0;
            if (!WinHttpQueryDataAvailable(hRequest, &avail) || avail == 0) break;
            if (resp_len + avail > resp_cap) {
                size_t next_cap = resp_cap * 2;
                while (next_cap < resp_len + avail) next_cap *= 2;
                if (next_cap > 64 * 1024 * 1024) break;
                uint8_t *nb = (uint8_t *)realloc(resp_body, next_cap);
                if (!nb) break;
                resp_body = nb;
                resp_cap = next_cap;
            }
            DWORD read_now = 0;
            if (!WinHttpReadData(hRequest, resp_body + resp_len, avail, &read_now) || read_now == 0) break;
            resp_len += read_now;
        }
    }

    WinHttpCloseHandle(hRequest);
    WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);
    free(wmethod); free(wurl); free(whdrs);

    int32_t rc = pack_and_return(
        (uint32_t)status_code,
        (const uint8_t *)hdr_utf8, hdr_utf8_len,
        resp_body, resp_len,
        out_buf, out_cap, out_len
    );
    free(hdr_utf8);
    free(resp_body);
    return rc;
}
