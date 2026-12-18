#ifndef ACTO_PUBLIC_LEDGERQUICKSTART_H
#define ACTO_PUBLIC_LEDGERQUICKSTART_H

/* Auto-generated public IP-safe C11 header for ACTOWIRE v1 client payloads. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#ifdef __cplusplus
extern "C" {
#endif

#define ACTOWIRE_MAGIC_LE   0x31574341U /* "ACW1" */
#define ACTOWIRE_VERSION_1  1U
#define ACTOWIRE_FLAG_ROW   0x01U
#define ACTOWIRE_FLAG_NAMES 0x04U

typedef enum {
    ACTO_DTYPE_I32 = 0,
    ACTO_DTYPE_I64 = 1,
    ACTO_DTYPE_U32 = 2,
    ACTO_DTYPE_U64 = 3,
    ACTO_DTYPE_F64 = 4,
    ACTO_DTYPE_BOOL = 5,
    ACTO_DTYPE_DATE32 = 6,
    ACTO_DTYPE_DICT_STR = 7,
    ACTO_DTYPE_REL = 8,
    ACTO_DTYPE_BITCOL = 9
} ActoWireDtype;

typedef struct {
    uint32_t magic;
    uint8_t  version;
    uint8_t  flags;
    uint16_t reserved;
    uint64_t schema_hash;
    uint64_t n_rows;
    uint32_t n_cols;
    uint32_t meta_len;
} ActoWireHeader;

typedef struct {
    uint8_t  dtype;
    uint8_t  col_flags;
    uint16_t name_len;
    uint32_t dict_len;
    uint64_t byte_len;
} ActoWireColMeta;

static inline int actowire_parse_header(const void *buf, size_t len, ActoWireHeader *out) {
    if (!buf || !out || len < sizeof(ActoWireHeader)) return -1;
    memcpy(out, buf, sizeof(ActoWireHeader));
    if (out->magic != ACTOWIRE_MAGIC_LE || out->version != ACTOWIRE_VERSION_1) return -2;
    if (len < sizeof(ActoWireHeader) + (size_t)out->n_cols * sizeof(ActoWireColMeta)) return -3;
    return 0;
}

static inline const ActoWireColMeta *actowire_col_metas(const void *buf) {
    return (const ActoWireColMeta *)((const uint8_t *)buf + sizeof(ActoWireHeader));
}

typedef struct {
    uint64_t id;
    uint32_t tier;
    uint32_t region;
    int64_t amount;
    double score;
} Ledger_Row;

#ifdef __cplusplus
}
#endif

#endif /* ACTO_PUBLIC_LEDGERQUICKSTART_H */
