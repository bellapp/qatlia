import { NextResponse } from 'next/server';
import { fromCanonicalCm } from '@/lib/units';
import { DxfSchema } from '@/lib/exports/dxf-schema';

/**
 * Générateur DXF (AutoCAD R12 ASCII) pour machines CNC et découpeuses laser / scies numériques
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = DxfSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: 'INVALID_INPUT', details: parsed.error.format() }, { status: 400 });
    }

    const { projectName, sheet, sheets, placedPieces, displayUnit } = parsed.data;

    // Each sheet at its own size (a plan can mix panels), else the panel's.
    const sizeOf = (s: number) => sheets?.[s] ?? sheet;
    // The file lays the sheets side by side, 50 cm apart: a sheet starts after
    // the widths of the ones before it. Written as the shift from a uniform row
    // of `sheet`-wide sheets, so a plan of equal sheets gives the very same
    // numbers as it always did.
    const offsetOf = (s: number) => {
      let shift = 0;
      for (let k = 0; k < s; k++) shift += sizeOf(k).width - sheet.width;
      return s * (sheet.width + 50) + shift;
    };

    let dxf = '';

    // HEADER
    dxf += '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n0\nENDSEC\n';

    // TABLES (Layers)
    dxf += '0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n';
    // Layer Sheet (Cyan)
    dxf += '0\nLAYER\n2\nPANNEAU\n70\n0\n62\n4\n6\nCONTINUOUS\n';
    // Layer Cuts (Red/White)
    dxf += '0\nLAYER\n2\nDECOUPES\n70\n0\n62\n1\n6\nCONTINUOUS\n';
    // Layer Labels (Yellow)
    dxf += '0\nLAYER\n2\nTEXTE\n70\n0\n62\n2\n6\nCONTINUOUS\n';
    dxf += '0\nENDTAB\n0\nENDSEC\n';

    // ENTITIES
    dxf += '0\nSECTION\n2\nENTITIES\n';

    // Group pieces by sheet
    const maxSheetIndex = placedPieces.reduce((max, p) => Math.max(max, p.sheetIndex), 0);

    for (let s = 0; s <= maxSheetIndex; s++) {
      const offsetX = offsetOf(s); // décalage de 50cm entre panneaux dans le fichier DXF
      const { width: sheetWidth, height: sheetHeight } = sizeOf(s);

      // Draw Sheet Contour
      dxf += '0\nPOLYLINE\n8\nPANNEAU\n66\n1\n70\n1\n';
      const corners = [
        [offsetX, 0],
        [offsetX + sheetWidth, 0],
        [offsetX + sheetWidth, sheetHeight],
        [offsetX, sheetHeight],
      ];
      for (const [cx, cy] of corners) {
        dxf += `0\nVERTEX\n8\nPANNEAU\n10\n${cx}\n20\n${cy}\n30\n0.0\n`;
      }
      dxf += '0\nSEQEND\n';

      // Draw Placed Pieces
      const sheetPieces = placedPieces.filter((p) => p.sheetIndex === s);
      for (const p of sheetPieces) {
        const px = offsetX + p.x;
        const py = p.y;

        // Rectangle Polyline
        dxf += '0\nPOLYLINE\n8\nDECOUPES\n66\n1\n70\n1\n';
        const pCorners = [
          [px, py],
          [px + p.width, py],
          [px + p.width, py + p.height],
          [px, py + p.height],
        ];
        for (const [cx, cy] of pCorners) {
          dxf += `0\nVERTEX\n8\nDECOUPES\n10\n${cx}\n20\n${cy}\n30\n0.0\n`;
        }
        dxf += '0\nSEQEND\n';

        // Label Text: display-unit converted dimensions, geometry stays canonical cm above.
        const textX = px + p.width / 2;
        const textY = py + p.height / 2;
        const displayWidth = fromCanonicalCm(p.width, displayUnit).toFixed(1);
        const displayHeight = fromCanonicalCm(p.height, displayUnit).toFixed(1);
        dxf += `0\nTEXT\n8\nTEXTE\n10\n${textX}\n20\n${textY}\n30\n0.0\n40\n4.0\n1\n#${p.pieceNumber} (${displayWidth}x${displayHeight} ${displayUnit})\n`;
      }
    }

    dxf += '0\nENDSEC\n0\nEOF\n';

    return new Response(dxf, {
      status: 200,
      headers: {
        'Content-Type': 'application/dxf',
        'Content-Disposition': `attachment; filename="qatlia_${projectName.toLowerCase().replace(/\s+/g, '_')}.dxf"`,
      },
    });
  } catch (error: unknown) {
    // Matching /api/export-pdf's own fallback: the detail (which can carry a
    // stack trace or other internal information) is logged server-side only,
    // never returned to the caller -- only the stable, machine-readable
    // error code crosses the response boundary (see the equivalent comment
    // in src/app/api/export-pdf/route.ts).
    console.error('DXF_EXPORT_FAILED:', error);
    return NextResponse.json({ error: 'DXF_EXPORT_FAILED' }, { status: 500 });
  }
}
