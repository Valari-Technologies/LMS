import * as XLSX from 'xlsx';

/**
 * Exports tabular data (array of arrays) as a native Excel (.xlsx) file
 * with auto-sized columns for clean readability.
 */
export function exportToExcel({ rows, sheetName = 'Sheet1', fileName = 'export.xlsx' }) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const worksheet = XLSX.utils.aoa_to_sheet(safeRows);

  // Auto-fit column widths based on cell text lengths
  if (safeRows.length > 0) {
    const colCount = safeRows.reduce((max, row) => Math.max(max, row.length), 0);
    const colWidths = [];
    for (let colIdx = 0; colIdx < colCount; colIdx++) {
      let maxLen = 10;
      for (let rowIdx = 0; rowIdx < safeRows.length; rowIdx++) {
        const cellVal = safeRows[rowIdx]?.[colIdx];
        if (cellVal !== null && cellVal !== undefined) {
          const len = String(cellVal).length;
          if (len > maxLen) maxLen = len;
        }
      }
      colWidths.push({ wch: Math.min(maxLen + 3, 45) });
    }
    worksheet['!cols'] = colWidths;
  }

  const sanitizedSheetName = String(sheetName || 'Sheet1')
    .replace(/[\\/*?:[\]]/g, '')
    .slice(0, 31) || 'Sheet1';

  const normalizedFileName = String(fileName || 'export.xlsx').endsWith('.xlsx')
    ? String(fileName)
    : `${String(fileName).replace(/\.csv$/i, '')}.xlsx`;

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sanitizedSheetName);
  XLSX.writeFile(workbook, normalizedFileName);
}
