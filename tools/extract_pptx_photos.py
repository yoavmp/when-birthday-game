#!/usr/bin/env python3
"""
Extract the embedded photo from each slide of a PowerPoint (.pptx) file,
at its original embedded resolution (no screenshots, no re-encoding).

Usage:
    python extract_pptx_photos.py "birthday photos.pptx" extracted_photos

What it does:
  - Reads the .pptx as a zip archive (pptx files are just zip archives).
  - Walks the slides in their real presentation order (not filename order,
    which can differ from the order slides appear in the deck).
  - For each slide, finds the picture(s) actually placed on that slide
    (<p:pic> elements referencing an image via r:embed) and picks the
    largest one by file size (skips small decorative/logo images that
    may also live on a slide).
  - Copies the original image bytes out untouched -- same bytes, same
    resolution, same orientation/EXIF data as embedded in the deck.
  - Shuffles the output order (random, no fixed seed) and names files
    round_01.<ext>, round_02.<ext>, ... in that shuffled order, so that
    selecting all files in a normal alphabetically-sorted file picker
    reproduces the randomized order. A manifest.json is also written
    recording the mapping back to the original slide number, in case
    you need to trace a photo back to its slide.
  - The original .pptx file is never modified.

After running this, open editor.html (the game organizer) and use
"Add Photos" to bulk-select every file in the output folder. The
organizer will add them as new rounds in the (already randomized)
filename order. You then fill in each round's correct location, year,
and caption manually -- this script never reads or copies any text,
speaker notes, or captions from the slides.
"""
import sys
import os
import random
import json
import zipfile
import xml.etree.ElementTree as ET

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}

IMAGE_EXTS = {"jpg", "jpeg", "png", "gif", "bmp", "tif", "tiff", "webp"}


def load_rels(z, rels_path):
    """Return {rId: target_path} for a given .rels file, or {} if missing."""
    try:
        data = z.read(rels_path)
    except KeyError:
        return {}
    root = ET.fromstring(data)
    out = {}
    for rel in root.findall("rel:Relationship", NS):
        out[rel.get("Id")] = rel.get("Target")
    return out


def resolve_target(base_dir, target):
    """Resolve a relationship Target (often relative, e.g. '../media/x.jpg')
    against the directory containing the part that owns the .rels file."""
    if target.startswith("/"):
        return target.lstrip("/")
    joined = os.path.normpath(os.path.join(base_dir, target))
    return joined.replace("\\", "/")


def main():
    if len(sys.argv) < 2:
        print("Usage: python extract_pptx_photos.py <input.pptx> [output_dir]")
        sys.exit(1)

    pptx_path = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "extracted_photos"

    if not os.path.isfile(pptx_path):
        print(f"ERROR: file not found: {pptx_path}")
        sys.exit(1)

    os.makedirs(out_dir, exist_ok=True)

    with zipfile.ZipFile(pptx_path) as z:
        names = set(z.namelist())

        # 1. Presentation-level rels: map rId -> slide part path
        pres_rels = load_rels(z, "ppt/_rels/presentation.xml.rels")

        # 2. Slide order from presentation.xml's <p:sldIdLst>
        pres_xml = ET.fromstring(z.read("ppt/presentation.xml"))
        sld_id_lst = pres_xml.find("p:sldIdLst", NS)
        ordered_slide_parts = []
        if sld_id_lst is not None:
            for sld_id in sld_id_lst.findall("p:sldId", NS):
                rid = sld_id.get(f"{{{NS['r']}}}id")
                target = pres_rels.get(rid)
                if target:
                    ordered_slide_parts.append(resolve_target("ppt", target))

        if not ordered_slide_parts:
            # Fallback: natural sort of ppt/slides/slideN.xml
            import re
            slide_files = [n for n in names
                           if n.startswith("ppt/slides/slide") and n.endswith(".xml")]
            slide_files.sort(key=lambda n: int(re.search(r"(\d+)", n).group(1)))
            ordered_slide_parts = slide_files

        print(f"Found {len(ordered_slide_parts)} slides in presentation order.")

        extracted = []  # list of (slide_number, original_media_path, size)

        for idx, slide_part in enumerate(ordered_slide_parts, start=1):
            slide_dir = os.path.dirname(slide_part)
            slide_base = os.path.basename(slide_part)
            rels_path = f"{slide_dir}/_rels/{slide_base}.rels"
            slide_rels = load_rels(z, rels_path)

            # Find r:embed ids actually used by <p:pic> elements on this slide
            try:
                slide_xml = ET.fromstring(z.read(slide_part))
            except KeyError:
                print(f"  slide {idx}: WARNING slide part missing, skipped")
                continue

            embed_ids = []
            for pic in slide_xml.iter(f"{{{NS['p']}}}pic"):
                for blip in pic.iter(f"{{{NS['a']}}}blip"):
                    rid = blip.get(f"{{{NS['r']}}}embed")
                    if rid:
                        embed_ids.append(rid)

            candidates = []
            for rid in embed_ids:
                target = slide_rels.get(rid)
                if not target:
                    continue
                media_path = resolve_target(slide_dir, target)
                ext = media_path.rsplit(".", 1)[-1].lower()
                if ext not in IMAGE_EXTS:
                    continue
                if media_path not in names:
                    continue
                size = z.getinfo(media_path).file_size
                candidates.append((size, media_path))

            if not candidates:
                print(f"  slide {idx}: no embedded photo found, skipped")
                continue

            # Largest embedded image on the slide = the actual photo
            # (skips small decorative/logo images also present on a slide)
            candidates.sort(reverse=True)
            best_size, best_path = candidates[0]
            extracted.append((idx, best_path, best_size))
            print(f"  slide {idx}: {best_path} ({best_size} bytes)")

        if not extracted:
            print("No photos extracted. Nothing to do.")
            sys.exit(1)

        # Randomize initial round order (per spec: don't follow slide order)
        random.shuffle(extracted)

        manifest = []
        for new_idx, (slide_no, media_path, size) in enumerate(extracted, start=1):
            ext = media_path.rsplit(".", 1)[-1].lower()
            out_name = f"round_{new_idx:02d}.{ext}"
            out_path = os.path.join(out_dir, out_name)
            with z.open(media_path) as src, open(out_path, "wb") as dst:
                dst.write(src.read())
            manifest.append({
                "file": out_name,
                "originalSlideNumber": slide_no,
                "originalMediaPath": media_path,
                "bytes": size,
            })

        with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2)

    print(f"\nDone. Extracted {len(manifest)} photos to '{out_dir}/' in randomized order.")
    print("Open editor.html -> 'Add Photos' and select all round_*.* files")
    print("(select-all in the file picker keeps this randomized order).")


if __name__ == "__main__":
    main()
