package com.onetutor.live.service;

import com.onetutor.live.dto.SessionAttendanceSheetResponse;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;

/** Excel (Apache POI) and PDF (Apache PDFBox) exports of a session's Zoom-measured attendance report. */
@Service
public class AttendanceExportService {

    public byte[] exportExcel(SessionAttendanceSheetResponse sheet) {
        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet ws = workbook.createSheet("Attendance");

            CellStyle boldStyle = workbook.createCellStyle();
            Font boldFont = workbook.createFont();
            boldFont.setBold(true);
            boldStyle.setFont(boldFont);

            int rowIdx = 0;
            Row title = ws.createRow(rowIdx++);
            setBold(title.createCell(0), sheet.sessionTitle() + " — Attendance Report", boldStyle);

            Row summary1 = ws.createRow(rowIdx++);
            summary1.createCell(0).setCellValue("Course: " + sheet.courseName());
            summary1.createCell(2).setCellValue("Batch: " + (sheet.batchName() != null ? sheet.batchName() : "All Batches"));

            Row summary2 = ws.createRow(rowIdx++);
            summary2.createCell(0).setCellValue("Total Enrolled: " + sheet.totalEnrolled());
            summary2.createCell(2).setCellValue("Present (≥90%): " + sheet.presentCount());
            summary2.createCell(4).setCellValue("Absent: " + sheet.absentCount());

            Row summary3 = ws.createRow(rowIdx++);
            summary3.createCell(0).setCellValue("Average Attendance %: " + String.format("%.1f%%", sheet.averageAttendancePercentage()));
            summary3.createCell(2).setCellValue("Meeting Duration: " + formatDuration(sheet.totalMeetingDurationSeconds()));

            rowIdx++;

            Row header = ws.createRow(rowIdx++);
            String[] cols = {"Student Name", "Email", "Class Duration", "Attended Duration", "Attendance %", "Status"};
            for (int i = 0; i < cols.length; i++) {
                setBold(header.createCell(i), cols[i], boldStyle);
            }

            for (var s : sheet.students()) {
                Row r = ws.createRow(rowIdx++);
                r.createCell(0).setCellValue(s.studentName() != null ? s.studentName() : "");
                r.createCell(1).setCellValue(s.studentEmail() != null ? s.studentEmail() : "");
                r.createCell(2).setCellValue(formatDuration(sheet.totalMeetingDurationSeconds()));
                r.createCell(3).setCellValue(formatDuration((long) s.attendedDurationSeconds()));
                r.createCell(4).setCellValue(String.format("%.1f%%", s.attendancePercentage()));
                r.createCell(5).setCellValue(s.status());
            }

            for (int i = 0; i < cols.length; i++) {
                ws.autoSizeColumn(i);
            }

            workbook.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new RuntimeException("Failed to generate Excel attendance report: " + e.getMessage(), e);
        }
    }

    public byte[] exportPdf(SessionAttendanceSheetResponse sheet) {
        try (PDDocument document = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PDType1Font regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
            PDType1Font bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

            float margin = 40f;
            float pageHeight = PDRectangle.A4.getHeight();
            float[] colX = {margin, margin + 160, margin + 330, margin + 410, margin + 470};
            String[] headers = {"Student Name", "Email", "Attended", "Att %", "Status"};

            PDPage page = new PDPage(PDRectangle.A4);
            document.addPage(page);
            PDPageContentStream cs = new PDPageContentStream(document, page);

            float y = pageHeight - margin;
            y = writeText(cs, bold, 14, margin, y, sheet.sessionTitle() + " - Attendance Report");
            y -= 18;
            y = writeText(cs, regular, 10, margin, y,
                    "Course: " + sheet.courseName() + "   Batch: " + (sheet.batchName() != null ? sheet.batchName() : "All Batches"));
            y -= 14;
            y = writeText(cs, regular, 10, margin, y,
                    "Enrolled: " + sheet.totalEnrolled() + "   Present (>=90%): " + sheet.presentCount()
                            + "   Absent: " + sheet.absentCount() + "   Avg Attendance: " + String.format("%.1f%%", sheet.averageAttendancePercentage())
                            + "   Meeting Duration: " + formatDuration(sheet.totalMeetingDurationSeconds()));
            y -= 24;
            y = writeHeaderRow(cs, bold, headers, colX, y);
            y -= 16;

            for (var s : sheet.students()) {
                if (y < margin + 30) {
                    cs.close();
                    page = new PDPage(PDRectangle.A4);
                    document.addPage(page);
                    cs = new PDPageContentStream(document, page);
                    y = pageHeight - margin;
                    y = writeHeaderRow(cs, bold, headers, colX, y);
                    y -= 16;
                }
                writeText(cs, regular, 9, colX[0], y, truncate(s.studentName(), 26));
                writeText(cs, regular, 9, colX[1], y, truncate(s.studentEmail(), 28));
                writeText(cs, regular, 9, colX[2], y, formatDuration((long) s.attendedDurationSeconds()));
                writeText(cs, regular, 9, colX[3], y, String.format("%.1f%%", s.attendancePercentage()));
                writeText(cs, regular, 9, colX[4], y, s.status());
                y -= 16;
            }
            cs.close();

            document.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new RuntimeException("Failed to generate PDF attendance report: " + e.getMessage(), e);
        }
    }

    private float writeHeaderRow(PDPageContentStream cs, PDType1Font bold, String[] headers, float[] colX, float y) throws IOException {
        for (int i = 0; i < headers.length; i++) {
            writeText(cs, bold, 9, colX[i], y, headers[i]);
        }
        return y;
    }

    private float writeText(PDPageContentStream cs, PDType1Font font, int size, float x, float y, String text) throws IOException {
        cs.beginText();
        cs.setFont(font, size);
        cs.newLineAtOffset(x, y);
        cs.showText(text != null ? text : "");
        cs.endText();
        return y;
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max - 1) + "…" : s;
    }

    private void setBold(Cell cell, String value, CellStyle style) {
        cell.setCellValue(value);
        cell.setCellStyle(style);
    }

    private String formatDuration(Long totalSeconds) {
        if (totalSeconds == null) return "—";
        long s = Math.max(0, totalSeconds);
        long hours = s / 3600;
        long minutes = (s % 3600) / 60;
        return hours > 0 ? (hours + " hr " + minutes + " min") : (minutes + " min");
    }
}
