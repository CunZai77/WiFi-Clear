#!/usr/bin/env python3
"""Check the packaged icon group and extract transparent PNGs for visual QA."""

import argparse
from pathlib import Path
import struct
import subprocess

import pefile


def read_group(exe):
    pe = pefile.PE(str(exe))
    resources = {entry.id: entry for entry in pe.DIRECTORY_ENTRY_RESOURCE.entries}

    def read(entry):
        data = entry.directory.entries[0].data.struct
        return pe.get_data(data.OffsetToData, data.Size)

    group = resources[14].directory.entries[0]
    if group.id != 101:
        raise ValueError("The first icon group must be the Win32 app icon (101)")
    entries = {entry.id: read(entry) for entry in resources[3].directory.entries}
    data = read(group)
    if struct.unpack_from("<HHH", data) != (0, 1, (len(data) - 6) // 14):
        raise ValueError("Invalid PE icon group")
    return [(entry[:6], entries[entry[7]]) for entry in struct.iter_unpack("<BBBBHHIH", data[6:])]


def read_source(path):
    data = path.read_bytes()
    count = struct.unpack_from("<H", data, 4)[0]
    return [(entry[:6], data[entry[7]:entry[7] + entry[6]])
            for entry in struct.iter_unpack("<BBBBHHII", data[6:6 + count * 16])]


def verify(exe, source, output):
    group = read_group(exe)
    if source and group != read_source(source):
        raise ValueError("Packaged icon frames differ from the source ICO")
    output.mkdir(parents=True, exist_ok=True)
    for entry, image in group:
        width, height = entry[0] or 256, entry[1] or 256
        if width != height or entry[5] != 32:
            raise ValueError("Expected a square 32-bit frame")
        wire = struct.pack("<HHHBBBBHHII", 0, 1, 1, *entry, len(image), 22) + image
        ico = output / f"{width}.ico"
        ico.write_bytes(wire)
        png = output / f"{width}.png"
        subprocess.run(["magick", str(ico), "-strip", f"PNG32:{png}"], check=True)
        opaque = subprocess.check_output(["magick", "identify", "-format", "%[opaque]", str(png)], text=True)
        if opaque.lower() != "false":
            raise ValueError(f"{width}-pixel frame has no transparent pixels")
        print(f"Group 101: {width}x{height}, 32 bit, transparent PNG extracted")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    verify(args.exe, args.source, args.output)
