---
title: "Cut list: how to write it so it is read without mistakes"
description: Measurements, quantities, edge banding: how to write a cut list by hand so QatliA reads it without mistakes and computes the cutting plan.
date: 2026-12-06
updated: 2026-12-06
image: /landing/fiche-887.png
image_alt: Handwritten cut list: one line per piece, measurements, arrow and quantity, with lines under some measurements
article: fiche-de-debit
---

A well-written cut list is read from a single photo. Here are the rules QatliA follows to read it.

## One line per piece

Write each piece on its own line: the height, then the width, then the quantity. For example `45 × 37 → 4`: four pieces of 45 by 37 cm.

- Measurements can be in centimetres or millimetres: `2300 × 1200` is read as 230 × 120 cm.
- The quantity is the number on the right. It can follow an arrow, or be circled.
- If the sheet has a quantity column (Qty, Qté, العدد), the number in that column is the one that counts.
- A name written on the line (“Left side”) is copied as written. A line without a name stays without one.

## Edge banding: one way per sheet

QatliA reads edge banding three ways. Pick one and keep it for the whole sheet.

1. **An edge banding column**, headed “Chants” or “حواف”.
2. **Strokes at the end of the line**, after the quantity. For example `262 × 70 ① ||`: one piece, two edges along the height.
3. **Lines under the measurements.** One line under the height = one edge along the height; two lines = two edges. The same under the width.

A line without a mark has no edge banding: QatliA never adds one on its own.

## Before the calculation, you check

QatliA shows the list it read. Every line can be corrected (height, width, quantity, edges) before you run the cutting plan.
