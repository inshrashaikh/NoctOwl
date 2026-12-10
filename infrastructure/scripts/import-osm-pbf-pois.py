#!/usr/bin/env python3
"""
Extract real OpenStreetMap POIs and infrastructure from an .osm.pbf extract
into PostgreSQL CachedMapFeature (with ODbL-1.0 attribution and exact coordinates).

Zero third-party dependencies — uses Python standard library only.
Usage:
  python3 infrastructure/scripts/import-osm-pbf-pois.py [path/to/extract.osm.pbf] [--sql-out path.sql]
"""

import argparse
import datetime
import json
import os
import struct
import sys
import uuid
import zlib
from typing import Dict, Iterator, List, Optional, Tuple


SUPPORTED_BOUNDS = {
    "min_lat": 19.45,
    "max_lat": 20.45,
    "min_lon": 74.60,
    "max_lon": 75.95,
}


def read_varint(buf: bytes, pos: int) -> Tuple[int, int]:
    val = 0
    shift = 0
    while pos < len(buf):
        b = buf[pos]
        pos += 1
        val |= (b & 0x7F) << shift
        if not (b & 0x80):
            return val, pos
        shift += 7
    raise EOFError("Truncated varint in PBF stream")


def zigzag_decode(n: int) -> int:
    return (n >> 1) ^ -(n & 1)


def unpack_uints(buf: bytes) -> List[int]:
    out: List[int] = []
    pos = 0
    while pos < len(buf):
        v, pos = read_varint(buf, pos)
        out.append(v)
    return out


def unpack_deltas_zigzag(buf: bytes) -> List[int]:
    out: List[int] = []
    pos = 0
    acc = 0
    while pos < len(buf):
        v, pos = read_varint(buf, pos)
        acc += zigzag_decode(v)
        out.append(acc)
    return out


def parse_fields(buf: bytes) -> Iterator[Tuple[int, int, object]]:
    pos = 0
    while pos < len(buf):
        tag, pos = read_varint(buf, pos)
        fn = tag >> 3
        wt = tag & 7
        if wt == 0:
            v, pos = read_varint(buf, pos)
            yield fn, wt, v
        elif wt == 2:
            ln, pos = read_varint(buf, pos)
            yield fn, wt, buf[pos : pos + ln]
            pos += ln
        elif wt == 1:
            yield fn, wt, buf[pos : pos + 8]
            pos += 8
        elif wt == 5:
            yield fn, wt, buf[pos : pos + 4]
            pos += 4
        else:
            raise ValueError(f"Unsupported protobuf wire type: {wt}")


def classify_tags(tags: Dict[str, str]) -> Optional[str]:
    amenity = tags.get("amenity")
    if amenity in ("hospital", "blood_bank"):
        return "HOSPITAL"
    if amenity in ("clinic", "doctors"):
        return "CLINIC"
    if amenity == "police":
        return "POLICE_STATION"
    if amenity == "pharmacy" or tags.get("shop") == "medical_supply":
        return "PHARMACY"
    if amenity == "fuel":
        return "PETROL_PUMP"
    if amenity == "toilets":
        return "PUBLIC_TOILET"
    if tags.get("railway") == "station":
        return "RAILWAY_STATION"
    if amenity == "bus_station":
        return "BUS_STOP"

    highway = tags.get("highway")
    if highway == "street_lamp" or tags.get("lit") == "yes":
        return "STREETLIGHT"
    if highway == "bus_stop" or tags.get("public_transport") in (
        "platform",
        "station",
    ):
        return "BUS_STOP"
    if highway == "construction" or tags.get("lit") == "no":
        return "ROAD_HAZARD"
    if tags.get("opening_hours") == "24/7":
        return "BUSINESS_24_7"
    return None


FALLBACK_NAMES = {
    "HOSPITAL": "Hospital",
    "CLINIC": "Clinic",
    "POLICE_STATION": "Police Station",
    "PHARMACY": "Pharmacy",
    "PETROL_PUMP": "Petrol Pump",
    "BUSINESS_24_7": "24/7 Establishment",
    "BUS_STOP": "Bus Stop",
    "RAILWAY_STATION": "Railway Station",
    "PUBLIC_TOILET": "Public Toilet",
    "STREETLIGHT": "OSM Streetlight",
    "ROAD_HAZARD": "Road Construction / Hazard",
}


def in_bounds(lat: float, lon: float) -> bool:
    return (
        SUPPORTED_BOUNDS["min_lat"] <= lat <= SUPPORTED_BOUNDS["max_lat"]
        and SUPPORTED_BOUNDS["min_lon"] <= lon <= SUPPORTED_BOUNDS["max_lon"]
    )


def extract_pois_from_pbf(pbf_path: str) -> List[Dict[str, object]]:
    node_coords: Dict[int, Tuple[float, float]] = {}
    records: Dict[str, Dict[str, object]] = {}

    with open(pbf_path, "rb") as f:
        while True:
            hdr_len_raw = f.read(4)
            if not hdr_len_raw:
                break
            hdr_len = struct.unpack(">I", hdr_len_raw)[0]
            hdr = f.read(hdr_len)
            blob_type = None
            datasize = 0
            for fn, _wt, val in parse_fields(hdr):
                if fn == 1 and isinstance(val, bytes):
                    blob_type = val.decode("utf-8", "replace")
                elif fn == 3 and isinstance(val, int):
                    datasize = val
            blob = f.read(datasize)
            if blob_type != "OSMData":
                continue

            raw_data: Optional[bytes] = None
            for fn, _wt, val in parse_fields(blob):
                if fn == 1 and isinstance(val, bytes):
                    raw_data = val
                elif fn == 3 and isinstance(val, bytes):
                    raw_data = zlib.decompress(val)
            if raw_data is None:
                continue

            strings: List[str] = []
            primitive_groups: List[bytes] = []
            granularity = 100
            lat_offset = 0
            lon_offset = 0

            for fn, _wt, val in parse_fields(raw_data):
                if fn == 1 and isinstance(val, bytes):
                    for sfn, _swt, sval in parse_fields(val):
                        if sfn == 1 and isinstance(sval, bytes):
                            strings.append(sval.decode("utf-8", "replace"))
                elif fn == 2 and isinstance(val, bytes):
                    primitive_groups.append(val)
                elif fn == 17 and isinstance(val, int):
                    granularity = val
                elif fn == 19 and isinstance(val, int):
                    lat_offset = val
                elif fn == 20 and isinstance(val, int):
                    lon_offset = val

            for pg in primitive_groups:
                for pfn, _pwt, pval in parse_fields(pg):
                    if not isinstance(pval, bytes):
                        continue
                    if pfn == 1:
                        # Regular Node
                        nid = 0
                        raw_lat = 0
                        raw_lon = 0
                        keys: List[int] = []
                        vals: List[int] = []
                        for nfn, nwt, nval in parse_fields(pval):
                            if nfn == 1 and isinstance(nval, int):
                                nid = zigzag_decode(nval)
                            elif nfn == 8 and isinstance(nval, int):
                                raw_lat = zigzag_decode(nval)
                            elif nfn == 9 and isinstance(nval, int):
                                raw_lon = zigzag_decode(nval)
                            elif nfn == 2:
                                if nwt == 2 and isinstance(nval, bytes):
                                    keys.extend(unpack_uints(nval))
                                elif isinstance(nval, int):
                                    keys.append(nval)
                            elif nfn == 3:
                                if nwt == 2 and isinstance(nval, bytes):
                                    vals.extend(unpack_uints(nval))
                                elif isinstance(nval, int):
                                    vals.append(nval)
                        lat = (lat_offset + granularity * raw_lat) * 1e-9
                        lon = (lon_offset + granularity * raw_lon) * 1e-9
                        node_coords[nid] = (lat, lon)
                        tags = {
                            strings[k]: strings[v]
                            for k, v in zip(keys, vals)
                            if k < len(strings) and v < len(strings)
                        }
                        cat = classify_tags(tags)
                        if cat and in_bounds(lat, lon):
                            ext_id = f"osm:node:{nid}"
                            records[ext_id] = build_record(
                                ext_id, cat, lat, lon, tags, "EXACT_GPS"
                            )
                    elif pfn == 2:
                        # DenseNodes
                        ids: List[int] = []
                        lats: List[int] = []
                        lons: List[int] = []
                        kv: List[int] = []
                        for dfn, _dwt, dval in parse_fields(pval):
                            if not isinstance(dval, bytes):
                                continue
                            if dfn == 1:
                                ids = unpack_deltas_zigzag(dval)
                            elif dfn == 8:
                                lats = unpack_deltas_zigzag(dval)
                            elif dfn == 9:
                                lons = unpack_deltas_zigzag(dval)
                            elif dfn == 10:
                                kv = unpack_uints(dval)

                        kv_idx = 0
                        for idx, nid in enumerate(ids):
                            lat = (lat_offset + granularity * lats[idx]) * 1e-9
                            lon = (lon_offset + granularity * lons[idx]) * 1e-9
                            node_coords[nid] = (lat, lon)
                            tags: Dict[str, str] = {}
                            while kv_idx < len(kv) and kv[kv_idx] != 0:
                                if kv_idx + 1 < len(kv):
                                    k_idx = kv[kv_idx]
                                    v_idx = kv[kv_idx + 1]
                                    if k_idx < len(strings) and v_idx < len(strings):
                                        tags[strings[k_idx]] = strings[v_idx]
                                kv_idx += 2
                            kv_idx += 1

                            if tags:
                                cat = classify_tags(tags)
                                if cat and in_bounds(lat, lon):
                                    ext_id = f"osm:node:{nid}"
                                    records[ext_id] = build_record(
                                        ext_id, cat, lat, lon, tags, "EXACT_GPS"
                                    )
                    elif pfn == 3:
                        # Way
                        wid = 0
                        keys = []
                        vals = []
                        refs: List[int] = []
                        for wfn, wwt, wval in parse_fields(pval):
                            if wfn == 1 and isinstance(wval, int):
                                wid = wval
                            elif wfn == 2:
                                if wwt == 2 and isinstance(wval, bytes):
                                    keys.extend(unpack_uints(wval))
                                elif isinstance(wval, int):
                                    keys.append(wval)
                            elif wfn == 3:
                                if wwt == 2 and isinstance(wval, bytes):
                                    vals.extend(unpack_uints(wval))
                                elif isinstance(wval, int):
                                    vals.append(wval)
                            elif wfn == 8 and isinstance(wval, bytes):
                                refs = unpack_deltas_zigzag(wval)
                        tags = {
                            strings[k]: strings[v]
                            for k, v in zip(keys, vals)
                            if k < len(strings) and v < len(strings)
                        }
                        cat = classify_tags(tags)
                        if not cat or not refs:
                            continue
                        coords = [node_coords[r] for r in refs if r in node_coords]
                        if not coords:
                            continue
                        lat = sum(c[0] for c in coords) / len(coords)
                        lon = sum(c[1] for c in coords) / len(coords)
                        if in_bounds(lat, lon):
                            ext_id = f"osm:way:{wid}"
                            records[ext_id] = build_record(
                                ext_id,
                                cat,
                                lat,
                                lon,
                                tags,
                                "APPROXIMATE_JUNCTION",
                            )

    return list(records.values())


def build_record(
    ext_id: str,
    cat: str,
    lat: float,
    lon: float,
    tags: Dict[str, str],
    precision: str,
) -> Dict[str, object]:
    name = (tags.get("name") or tags.get("name:en") or "").strip()
    if not name:
        if cat == "ROAD_HAZARD" and tags.get("lit") == "no":
            name = "Unlit Road Segment (OSM)"
        elif cat == "STREETLIGHT" and tags.get("lit") == "yes":
            name = "Lit Corridor (OSM)"
        else:
            name = FALLBACK_NAMES.get(cat, "OpenStreetMap Facility")
    opening_hours = (tags.get("opening_hours") or "").strip() or None
    is_open_24x7 = (opening_hours == "24/7") if opening_hours is not None else None
    if cat == "ROAD_HAZARD" and tags.get("lit") == "no":
        limitations = "OpenStreetMap road tag lit=no; corridor-level indicator."
    elif cat == "STREETLIGHT" and tags.get("lit") == "yes":
        limitations = "OpenStreetMap tag lit=yes; streetlight spacing and current uptime unverified."
    else:
        limitations = (
            "Opening hours unverified in OpenStreetMap. Commercial POIs are not emergency assistance partners unless explicitly contracted."
            if opening_hours is None
            else "Extracted from local OpenStreetMap Chhatrapati Sambhajinagar PBF dataset; verify opening hours on site."
        )
    return {
        "externalId": ext_id,
        "category": cat,
        "name": name,
        "lat": round(lat, 6),
        "lon": round(lon, 6),
        "coordinatePrecision": precision,
        "source": "OpenStreetMap Contributors (Sambhajinagar Extract)",
        "license": "ODbL-1.0",
        "verificationStatus": "VERIFIED",
        "dataState": "HISTORICAL",
        "openingHours": opening_hours,
        "isOpen24x7": is_open_24x7,
        "confidence": 0.78,
        "limitations": limitations,
        "rawTags": tags,
    }


def sql_str(val: Optional[str]) -> str:
    if val is None:
        return "NULL"
    return "'" + val.replace("'", "''") + "'"


def generate_sql(records: List[Dict[str, object]]) -> str:
    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    expires_iso = (
        datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=365)
    ).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]

    lines: List[str] = [
        "BEGIN;",
        'DELETE FROM "OverpassBboxCache" WHERE "featureCount" = 0;',
    ]

    for rec in records:
        row_id = str(uuid.uuid5(uuid.NAMESPACE_URL, str(rec["externalId"])))
        raw_tags_json = json.dumps(rec["rawTags"], ensure_ascii=False)
        is_24 = (
            "NULL"
            if rec["isOpen24x7"] is None
            else ("TRUE" if rec["isOpen24x7"] else "FALSE")
        )
        lines.append(
            'INSERT INTO "CachedMapFeature" '
            '("id","externalId","category","name","lat","lon","coordinatePrecision",'
            '"source","license","verificationStatus","dataState","openingHours",'
            '"isOpen24x7","isAssistancePartner","confidence","limitations","rawTags",'
            '"collectedAt","expiresAt","updatedAt") VALUES ('
            f"{sql_str(row_id)},"
            f"{sql_str(str(rec['externalId']))},"
            f"{sql_str(str(rec['category']))}::\"FacilityCategory\","
            f"{sql_str(str(rec['name']))},"
            f"{rec['lat']},{rec['lon']},"
            f"{sql_str(str(rec['coordinatePrecision']))}::\"CoordinatePrecision\","
            f"{sql_str(str(rec['source']))},"
            f"{sql_str(str(rec['license']))},"
            f"'VERIFIED'::\"VerificationStatus\","
            f"'HISTORICAL'::\"IntelligenceDataState\","
            f"{sql_str(rec['openingHours'] if isinstance(rec['openingHours'], str) else None)},"
            f"{is_24},"
            f"FALSE,"
            f"{rec['confidence']},"
            f"{sql_str(str(rec['limitations']))},"
            f"{sql_str(raw_tags_json)}::jsonb,"
            f"'{now_iso}'::timestamp,"
            f"'{expires_iso}'::timestamp,"
            f"'{now_iso}'::timestamp"
            ") "
            'ON CONFLICT ("externalId") DO UPDATE SET '
            '"category"=EXCLUDED."category",'
            '"name"=EXCLUDED."name",'
            '"lat"=EXCLUDED."lat",'
            '"lon"=EXCLUDED."lon",'
            '"coordinatePrecision"=EXCLUDED."coordinatePrecision",'
            '"source"=EXCLUDED."source",'
            '"openingHours"=COALESCE("CachedMapFeature"."openingHours", EXCLUDED."openingHours"),'
            '"isOpen24x7"=COALESCE("CachedMapFeature"."isOpen24x7", EXCLUDED."isOpen24x7"),'
            '"limitations"=EXCLUDED."limitations",'
            '"rawTags"=EXCLUDED."rawTags",'
            '"collectedAt"=EXCLUDED."collectedAt",'
            '"expiresAt"=GREATEST("CachedMapFeature"."expiresAt", EXCLUDED."expiresAt"),'
            '"updatedAt"=EXCLUDED."updatedAt";'
        )

    lines.append("COMMIT;")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "pbf",
        nargs="?",
        default=os.path.join("infrastructure", "routing", "sambhajinagar.osm.pbf"),
    )
    parser.add_argument("--sql-out", default=None)
    args = parser.parse_args()

    if not os.path.exists(args.pbf):
        print(f"PBF not found: {args.pbf}", file=sys.stderr)
        return 1

    records = extract_pois_from_pbf(args.pbf)
    counts: Dict[str, int] = {}
    for r in records:
        c = str(r["category"])
        counts[c] = counts.get(c, 0) + 1

    sql = generate_sql(records)
    if args.sql_out:
        with open(args.sql_out, "w", encoding="utf-8") as out:
            out.write(sql)
        print(f"Extracted {len(records)} POIs -> {args.sql_out}: {counts}")
    else:
        sys.stdout.write(sql)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
