/*
 * libsodium-compatible crypto_box_seal (X25519 + XSalsa20-Poly1305 + BLAKE2b-192 nonce)
 * Built on TweetNaCl (public domain, Bernstein et al.) and RFC 7693 BLAKE2b.
 * Uses OS CSPRNG: BCryptGenRandom (Windows), getrandom (Linux), arc4random_buf (macOS/BSD).
 */
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

#if defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <bcrypt.h>
#elif defined(__APPLE__) || defined(__FreeBSD__) || defined(__OpenBSD__)
#include <stdlib.h>
#else
#include <sys/random.h>
#endif

static void secure_wipe(void *ptr, size_t len) {
    volatile uint8_t *p = (volatile uint8_t *)ptr;
    while (len--) {
        *p++ = 0;
    }
}

static int os_random_bytes(uint8_t *buf, size_t len) {
#if defined(_WIN32)
    NTSTATUS st = BCryptGenRandom(NULL, buf, (ULONG)len, BCRYPT_USE_SYSTEM_PREFERRED_RNG);
    return st == 0 ? 0 : -1;
#elif defined(__APPLE__) || defined(__FreeBSD__) || defined(__OpenBSD__)
    arc4random_buf(buf, len);
    return 0;
#else
    size_t done = 0;
    while (done < len) {
        ssize_t r = getrandom(buf + done, len - done, 0);
        if (r <= 0) {
            return -1;
        }
        done += (size_t)r;
    }
    return 0;
#endif
}

/* ==================== RFC 7693 BLAKE2b (unkeyed, 24-byte digest) ==================== */

static const uint64_t blake2b_iv[8] = {
    0x6a09e667f3bcc908ULL, 0xbb67ae8584caa73bULL,
    0x3c6ef372fe94f82bULL, 0xa54ff53a5f1d36f1ULL,
    0x510e527fade682d1ULL, 0x9b05688c2b3e6c1fULL,
    0x1f83d9abfb41bd6bULL, 0x5be0cd19137e2179ULL
};

static const uint8_t blake2b_sigma[12][16] = {
    { 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10,11,12,13,14,15},
    {14,10, 4, 8, 9,15,13, 6, 1,12, 0, 2,11, 7, 5, 3},
    {11, 8,12, 0, 5, 2,15,13,10,14, 3, 6, 7, 1, 9, 4},
    { 7, 9, 3, 1,13,12,11,14, 2, 6, 5,10, 4, 0,15, 8},
    { 9, 0, 5, 7, 2, 4,10,15,14, 1,11,12, 6, 8, 3,13},
    { 2,12, 6,10, 0,11, 8, 3, 4,13, 7, 5,15,14, 1, 9},
    {12, 5, 1,15,14,13, 4,10, 0, 7, 6, 3, 9, 2, 8,11},
    {13,11, 7,14,12, 1, 3, 9, 5, 0,15, 4, 8, 6, 2,10},
    { 6,15,14, 9,11, 3, 0, 8,12, 2,13, 7, 1, 4,10, 5},
    {10, 2, 8, 4, 7, 6, 1, 5,15,11, 9,14, 3,12,13, 0},
    { 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10,11,12,13,14,15},
    {14,10, 4, 8, 9,15,13, 6, 1,12, 0, 2,11, 7, 5, 3}
};

static uint64_t rotr64(uint64_t x, unsigned n) {
    return (x >> n) | (x << (64 - n));
}

static uint64_t load64_le(const uint8_t *p) {
    return ((uint64_t)p[0])
         | ((uint64_t)p[1] << 8)
         | ((uint64_t)p[2] << 16)
         | ((uint64_t)p[3] << 24)
         | ((uint64_t)p[4] << 32)
         | ((uint64_t)p[5] << 40)
         | ((uint64_t)p[6] << 48)
         | ((uint64_t)p[7] << 56);
}

static void store64_le(uint8_t *p, uint64_t v) {
    p[0] = (uint8_t)(v & 0xff);
    p[1] = (uint8_t)((v >> 8) & 0xff);
    p[2] = (uint8_t)((v >> 16) & 0xff);
    p[3] = (uint8_t)((v >> 24) & 0xff);
    p[4] = (uint8_t)((v >> 32) & 0xff);
    p[5] = (uint8_t)((v >> 40) & 0xff);
    p[6] = (uint8_t)((v >> 48) & 0xff);
    p[7] = (uint8_t)((v >> 56) & 0xff);
}

#define B2B_G(r, i, a, b, c, d) do { \
    a = a + b + m[blake2b_sigma[r][2 * i + 0]]; \
    d = rotr64(d ^ a, 32); \
    c = c + d; \
    b = rotr64(b ^ c, 24); \
    a = a + b + m[blake2b_sigma[r][2 * i + 1]]; \
    d = rotr64(d ^ a, 16); \
    c = c + d; \
    b = rotr64(b ^ c, 63); \
} while (0)

static void blake2b_hash_24(uint8_t out[24], const uint8_t *in, size_t inlen) {
    uint64_t h[8];
    uint8_t block[128];
    uint64_t m[16];
    uint64_t v[16];

    memcpy(h, blake2b_iv, sizeof(h));
    h[0] ^= 0x01010000ULL ^ 24ULL;

    memset(block, 0, sizeof(block));
    if (inlen > 0 && inlen <= sizeof(block)) {
        memcpy(block, in, inlen);
    }
    for (int i = 0; i < 16; ++i) {
        m[i] = load64_le(block + 8 * i);
    }

    for (int i = 0; i < 8; ++i) {
        v[i] = h[i];
        v[i + 8] = blake2b_iv[i];
    }
    v[12] ^= (uint64_t)inlen;
    v[14] ^= ~(uint64_t)0;

    for (int r = 0; r < 12; ++r) {
        B2B_G(r, 0, v[0], v[4], v[8],  v[12]);
        B2B_G(r, 1, v[1], v[5], v[9],  v[13]);
        B2B_G(r, 2, v[2], v[6], v[10], v[14]);
        B2B_G(r, 3, v[3], v[7], v[11], v[15]);
        B2B_G(r, 4, v[0], v[5], v[10], v[15]);
        B2B_G(r, 5, v[1], v[6], v[11], v[12]);
        B2B_G(r, 6, v[2], v[7], v[8],  v[13]);
        B2B_G(r, 7, v[3], v[4], v[9],  v[14]);
    }
    for (int i = 0; i < 8; ++i) {
        h[i] ^= v[i] ^ v[i + 8];
    }

    uint8_t digest[64];
    for (int i = 0; i < 8; ++i) {
        store64_le(digest + 8 * i, h[i]);
    }
    memcpy(out, digest, 24);
}

/* ==================== TweetNaCl X25519 + XSalsa20-Poly1305 ==================== */

typedef uint8_t u8;
typedef uint32_t u32;
typedef uint64_t u64;
typedef int64_t i64;
typedef i64 gf[16];

static const u8 sigma_const[16] = "expand 32-byte k";
static const u8 basepoint_9[32] = { 9 };

static u32 L32(u32 x, int c) { return (x << c) | ((x & 0xffffffffU) >> (32 - c)); }

static u32 ld32(const u8 *x) {
    u32 u = x[3];
    u = (u << 8) | x[2];
    u = (u << 8) | x[1];
    return (u << 8) | x[0];
}

static void st32(u8 *x, u32 u) {
    for (int i = 0; i < 4; ++i) {
        x[i] = (u8)u;
        u >>= 8;
    }
}

static void core_salsa(u8 *out, const u8 *in, const u8 *k, const u8 *c, int h) {
    u32 w[16], x[16], y[16], t[4];
    int i, j, m;
    for (i = 0; i < 4; ++i) {
        x[5 * i] = ld32(c + 4 * i);
        x[1 + i] = ld32(k + 4 * i);
        x[6 + i] = ld32(in + 4 * i);
        x[11 + i] = ld32(k + 16 + 4 * i);
    }
    for (i = 0; i < 16; ++i) y[i] = x[i];
    for (i = 0; i < 20; ++i) {
        for (j = 0; j < 4; ++j) {
            for (m = 0; m < 4; ++m) t[m] = x[(5 * j + 4 * m) % 16];
            t[1] ^= L32(t[0] + t[3], 7);
            t[2] ^= L32(t[1] + t[0], 9);
            t[3] ^= L32(t[2] + t[1], 13);
            t[0] ^= L32(t[3] + t[2], 18);
            for (m = 0; m < 4; ++m) w[4 * j + (j + m) % 4] = t[m];
        }
        for (m = 0; m < 16; ++m) x[m] = w[m];
    }
    if (h) {
        for (i = 0; i < 16; ++i) x[i] += y[i];
        for (i = 0; i < 4; ++i) {
            x[5 * i] -= ld32(c + 4 * i);
            x[6 + i] -= ld32(in + 4 * i);
        }
        for (i = 0; i < 4; ++i) {
            st32(out + 4 * i, x[5 * i]);
            st32(out + 16 + 4 * i, x[6 + i]);
        }
    } else {
        for (i = 0; i < 16; ++i) st32(out + 4 * i, x[i] + y[i]);
    }
}

static void stream_salsa20_xor(u8 *c, const u8 *m, u64 b, const u8 *n, const u8 *k) {
    u8 z[16], x[64];
    u32 u;
    if (!b) return;
    for (int i = 0; i < 16; ++i) z[i] = 0;
    for (int i = 0; i < 8; ++i) z[i] = n[i];
    while (b >= 64) {
        core_salsa(x, z, k, sigma_const, 0);
        for (int i = 0; i < 64; ++i) c[i] = (m ? m[i] : 0) ^ x[i];
        u = 1;
        for (int i = 8; i < 16; ++i) {
            u += (u32)z[i];
            z[i] = (u8)u;
            u >>= 8;
        }
        b -= 64;
        c += 64;
        if (m) m += 64;
    }
    if (b) {
        core_salsa(x, z, k, sigma_const, 0);
        for (u64 i = 0; i < b; ++i) c[i] = (m ? m[i] : 0) ^ x[i];
    }
}

static void stream_xsalsa20_xor(u8 *c, const u8 *m, u64 b, const u8 *n, const u8 *k) {
    u8 s[32];
    core_salsa(s, n, k, sigma_const, 1);
    stream_salsa20_xor(c, m, b, n + 16, s);
    secure_wipe(s, sizeof(s));
}

static void add1305(u32 *h, const u32 *c) {
    u32 u = 0;
    for (int j = 0; j < 17; ++j) {
        u += h[j] + c[j];
        h[j] = u & 255;
        u >>= 8;
    }
}

static const u32 minusp[17] = {
    5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 252
};

static void onetimeauth_poly1305(u8 *out, const u8 *m, u64 n, const u8 *k) {
    u32 s, i, j, u, x[17], r[17], h[17], c[17], g[17];
    for (j = 0; j < 17; ++j) r[j] = h[j] = 0;
    for (j = 0; j < 16; ++j) r[j] = k[j];
    r[3] &= 15; r[4] &= 252; r[7] &= 15; r[8] &= 252;
    r[11] &= 15; r[12] &= 252; r[15] &= 15;
    while (n > 0) {
        for (j = 0; j < 17; ++j) c[j] = 0;
        for (j = 0; (j < 16) && (j < n); ++j) c[j] = m[j];
        c[j] = 1;
        m += j;
        n -= j;
        add1305(h, c);
        for (i = 0; i < 17; ++i) {
            x[i] = 0;
            for (j = 0; j < 17; ++j) x[i] += h[j] * ((j <= i) ? r[i - j] : 320 * r[i + 17 - j]);
        }
        for (i = 0; i < 17; ++i) h[i] = x[i];
        u = 0;
        for (j = 0; j < 16; ++j) {
            u += h[j];
            h[j] = u & 255;
            u >>= 8;
        }
        u += h[16];
        h[16] = u & 3;
        u = 5 * (u >> 2);
        for (j = 0; j < 16; ++j) {
            u += h[j];
            h[j] = u & 255;
            u >>= 8;
        }
        u += h[16];
        h[16] = u;
    }
    for (j = 0; j < 17; ++j) g[j] = h[j];
    add1305(h, minusp);
    s = -(h[16] >> 7);
    for (j = 0; j < 17; ++j) h[j] ^= s & (g[j] ^ h[j]);
    for (j = 0; j < 16; ++j) c[j] = k[j + 16];
    c[16] = 0;
    add1305(h, c);
    for (j = 0; j < 16; ++j) out[j] = (u8)h[j];
}

static void car25519(gf o) {
    for (int i = 0; i < 16; ++i) {
        o[i] += (1LL << 16);
        i64 c = o[i] >> 16;
        o[(i + 1) * (i < 15)] += c - 1 + 37 * (c - 1) * (i == 15);
        o[i] -= c << 16;
    }
}

static void sel25519(gf p, gf q, int b) {
    i64 c = ~(b - 1);
    for (int i = 0; i < 16; ++i) {
        i64 t = c & (p[i] ^ q[i]);
        p[i] ^= t;
        q[i] ^= t;
    }
}

static void pack25519(u8 *o, const gf n) {
    gf m, t;
    for (int i = 0; i < 16; ++i) t[i] = n[i];
    car25519(t);
    car25519(t);
    car25519(t);
    for (int j = 0; j < 2; ++j) {
        m[0] = t[0] - 0xffed;
        for (int i = 1; i < 15; ++i) {
            m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
            m[i - 1] &= 0xffff;
        }
        m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
        int b = (int)((m[15] >> 16) & 1);
        m[14] &= 0xffff;
        sel25519(t, m, 1 - b);
    }
    for (int i = 0; i < 16; ++i) {
        o[2 * i] = (u8)(t[i] & 0xff);
        o[2 * i + 1] = (u8)(t[i] >> 8);
    }
}

static void unpack25519(gf o, const u8 *n) {
    for (int i = 0; i < 16; ++i) o[i] = (i64)n[2 * i] + ((i64)n[2 * i + 1] << 8);
    o[15] &= 0x7fff;
}

static void A_gf(gf o, const gf a, const gf b) { for (int i = 0; i < 16; ++i) o[i] = a[i] + b[i]; }
static void Z_gf(gf o, const gf a, const gf b) { for (int i = 0; i < 16; ++i) o[i] = a[i] - b[i]; }

static void M_gf(gf o, const gf a, const gf b) {
    i64 t[31];
    for (int i = 0; i < 31; ++i) t[i] = 0;
    for (int i = 0; i < 16; ++i)
        for (int j = 0; j < 16; ++j) t[i + j] += a[i] * b[j];
    for (int i = 0; i < 15; ++i) t[i] += 38 * t[i + 16];
    for (int i = 0; i < 16; ++i) o[i] = t[i];
    car25519(o);
    car25519(o);
}

static void S_gf(gf o, const gf a) { M_gf(o, a, a); }

static void inv25519(gf o, const gf i) {
    gf c;
    for (int a = 0; a < 16; ++a) c[a] = i[a];
    for (int a = 253; a >= 0; --a) {
        S_gf(c, c);
        if (a != 2 && a != 4) M_gf(c, c, i);
    }
    for (int a = 0; a < 16; ++a) o[a] = c[a];
}

static const gf _121665 = { 0xDB41, 1 };

static void scalarmult_curve25519(u8 *q, const u8 *n, const u8 *p) {
    u8 z[32];
    i64 x[80];
    gf a, b, c, d, e, f;
    for (int i = 0; i < 31; ++i) z[i] = n[i];
    z[31] = (n[31] & 127) | 64;
    z[0] &= 248;
    unpack25519(x, p);
    for (int i = 0; i < 16; ++i) {
        b[i] = x[i];
        d[i] = a[i] = c[i] = 0;
    }
    a[0] = d[0] = 1;
    for (int i = 254; i >= 0; --i) {
        int r = (z[i >> 3] >> (i & 7)) & 1;
        sel25519(a, b, r);
        sel25519(c, d, r);
        A_gf(e, a, c);
        Z_gf(a, a, c);
        A_gf(c, b, d);
        Z_gf(b, b, d);
        S_gf(d, e);
        S_gf(f, a);
        M_gf(a, c, a);
        M_gf(c, b, e);
        A_gf(e, a, c);
        Z_gf(a, a, c);
        S_gf(b, a);
        Z_gf(c, d, f);
        M_gf(a, c, _121665);
        A_gf(a, a, d);
        M_gf(c, c, a);
        M_gf(a, d, f);
        M_gf(d, b, x);
        S_gf(b, e);
        sel25519(a, b, r);
        sel25519(c, d, r);
    }
    for (int i = 0; i < 16; ++i) {
        x[i + 16] = a[i];
        x[i + 32] = c[i];
        x[i + 48] = b[i];
        x[i + 64] = d[i];
    }
    inv25519(x + 32, x + 32);
    M_gf(x + 16, x + 16, x + 32);
    pack25519(q, x + 16);
}

static void box_beforenm(u8 *k, const u8 *y, const u8 *x) {
    static const u8 zero16[16] = { 0 };
    u8 s[32];
    scalarmult_curve25519(s, x, y);
    core_salsa(k, zero16, s, sigma_const, 1);
    secure_wipe(s, sizeof(s));
}

/* ==================== Exported Sealed-Box Entry Point ==================== */

int32_t githelm_crypto_box_seal(
    const uint8_t *pk_ptr,
    size_t pk_len,
    const uint8_t *msg_ptr,
    size_t msg_len,
    uint8_t *out_ptr,
    size_t out_cap,
    uint64_t *out_len
) {
    if (!out_len || !pk_ptr || pk_len != 32) {
        if (out_len) *out_len = 0;
        return 1;
    }

    size_t total_len = 48 + msg_len;
    *out_len = (uint64_t)total_len;
    if (total_len > out_cap) {
        return 2;
    }
    if (!out_ptr) {
        return 1;
    }

    u8 esk[32];
    u8 epk[32];
    u8 nonce_in[64];
    u8 nonce[24];
    u8 shared_key[32];

    if (os_random_bytes(esk, 32) != 0) {
        return 1;
    }
    scalarmult_curve25519(epk, esk, basepoint_9);

    memcpy(nonce_in, epk, 32);
    memcpy(nonce_in + 32, pk_ptr, 32);
    blake2b_hash_24(nonce, nonce_in, 64);

    box_beforenm(shared_key, pk_ptr, esk);

    size_t padded_len = 32 + msg_len;
    u8 *padded_in = (u8 *)calloc(padded_len, 1);
    u8 *padded_out = (u8 *)calloc(padded_len, 1);
    if (!padded_in || !padded_out) {
        free(padded_in);
        free(padded_out);
        secure_wipe(esk, sizeof(esk));
        secure_wipe(shared_key, sizeof(shared_key));
        return 1;
    }

    if (msg_len > 0 && msg_ptr) {
        memcpy(padded_in + 32, msg_ptr, msg_len);
    }

    stream_xsalsa20_xor(padded_out, padded_in, (u64)padded_len, nonce, shared_key);
    onetimeauth_poly1305(padded_out + 16, padded_out + 32, (u64)msg_len, padded_out);

    memcpy(out_ptr, epk, 32);
    memcpy(out_ptr + 32, padded_out + 16, 16 + msg_len);

    secure_wipe(padded_in, padded_len);
    secure_wipe(padded_out, padded_len);
    secure_wipe(esk, sizeof(esk));
    secure_wipe(shared_key, sizeof(shared_key));
    free(padded_in);
    free(padded_out);
    return 0;
}
