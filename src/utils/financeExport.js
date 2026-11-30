import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "./firebase.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Exports tabular financial report as an Excel-compatible SpreadsheetML (.xls) file.
 */
export function exportReportToExcel({
  title = "Financial Report",
  storeName = "Kadai Pro",
  subtitle = "",
  columns = [], // [{ key, label, type: "string"|"number"|"currency" }]
  rows = [],
  summaryRows = [],
  filename = "financial_report",
}) {
  const safeSheetName = String(title || "Report")
    .replace(/[\\/?*[\]:]/g, "")
    .slice(0, 31) || "Report";

  const headerXml = columns
    .map(
      (col) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col.label)}</Data></Cell>`
    )
    .join("");

  const dataRowsXml = rows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const raw = row[col.key];
          if (col.type === "number" || col.type === "currency") {
            const num = Number(raw || 0);
            const safeNum = Number.isFinite(num) ? num : 0;
            const style = col.type === "currency" ? ' ss:StyleID="Currency"' : "";
            return `<Cell${style}><Data ss:Type="Number">${safeNum}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXml(raw ?? "")}</Data></Cell>`;
        })
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("");

  const summaryXml =
    summaryRows.length > 0
      ? `<Row></Row>` +
        summaryRows
          .map(
            (s) =>
              `<Row><Cell ss:StyleID="Bold"><Data ss:Type="String">${escapeXml(s.label)}</Data></Cell><Cell ss:StyleID="CurrencyBold"><Data ss:Type="${typeof s.value === "number" ? "Number" : "String"}">${escapeXml(s.value)}</Data></Cell></Row>`
          )
          .join("")
      : "";

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Title"><Font ss:Bold="1" ss:Size="14"/></Style>
  <Style ss:ID="Sub"><Font ss:Italic="1" ss:Size="10" ss:Color="#475569"/></Style>
  <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F172A" ss:Pattern="Solid"/></Style>
  <Style ss:ID="Bold"><Font ss:Bold="1"/></Style>
  <Style ss:ID="Currency"><NumberFormat ss:Format="₹#,##0.00"/></Style>
  <Style ss:ID="CurrencyBold"><Font ss:Bold="1"/><NumberFormat ss:Format="₹#,##0.00"/></Style>
 </Styles>
 <Worksheet ss:Name="${escapeXml(safeSheetName)}">
  <Table>
   <Row><Cell ss:StyleID="Title"><Data ss:Type="String">${escapeXml(storeName)} — ${escapeXml(title)}</Data></Cell></Row>
   <Row><Cell ss:StyleID="Sub"><Data ss:Type="String">${escapeXml(subtitle || `Generated on ${new Date().toLocaleString("en-IN")}`)}</Data></Cell></Row>
   <Row></Row>
   <Row>${headerXml}</Row>
   ${dataRowsXml}
   ${summaryXml}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports tabular financial report to CSV.
 */
export function exportReportToCSV({ columns = [], rows = [], filename = "financial_report" }) {
  const headers = columns.map((c) => `"${String(c.label).replace(/"/g, '""')}"`).join(",");
  const body = rows
    .map((r) =>
      columns
        .map((c) => {
          const val = r[c.key] ?? "";
          return `"${String(val).replace(/"/g, '""')}"`;
        })
        .join(",")
    )
    .join("\n");
  const blob = new Blob([`${headers}\n${body}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Opens a formatted Print / Save-as-PDF financial report window.
 */
export function printOrExportPdfReport({
  title = "Financial Report",
  storeName = "Kadai Pro Store",
  subtitle = "",
  columns = [],
  rows = [],
  summaryCards = [],
}) {
  const ths = columns
    .map(
      (c) =>
        `<th style="text-align:${c.type === "currency" || c.type === "number" ? "right" : "left"}">${escapeHtml(c.label)}</th>`
    )
    .join("");

  const trs = rows
    .map((r) => {
      const tds = columns
        .map((c) => {
          let val = r[c.key] ?? "—";
          if (c.type === "currency") {
            const num = Number(r[c.key] || 0);
            val = `${num < 0 ? "-" : ""}₹${Math.abs(num).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          }
          return `<td style="text-align:${c.type === "currency" || c.type === "number" ? "right" : "left"}">${escapeHtml(val)}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");

  const kpisHtml =
    summaryCards.length > 0
      ? `<div class="kpis">${summaryCards
          .map(
            (k) =>
              `<div class="kpi"><div class="kpi-l">${escapeHtml(k.label)}</div><div class="kpi-v">${escapeHtml(k.value)}</div></div>`
          )
          .join("")}</div>`
      : "";

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)} - ${escapeHtml(storeName)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 28px; margin: 0; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
  h1 { margin: 0; font-size: 20px; font-weight: 800; }
  .sub { margin: 4px 0 0; font-size: 12px; color: #475569; }
  .meta { text-align: right; font-size: 11px; color: #64748b; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 18px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
  .kpi-l { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; }
  .kpi-v { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #0f172a; color: #ffffff; padding: 8px 10px; font-size: 11px; text-transform: uppercase; }
  td { border-bottom: 1px solid #e2e8f0; padding: 7px 10px; }
  tr:nth-child(even) td { background: #f8fafc; }
  .footer { margin-top: 22px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
  @media print { body { padding: 10px; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${escapeHtml(storeName)} — ${escapeHtml(title)}</h1>
      <p class="sub">${escapeHtml(subtitle)}</p>
    </div>
    <div class="meta">
      <div>Printed: ${escapeHtml(new Date().toLocaleString("en-IN"))}</div>
      <div>Rows: ${rows.length}</div>
    </div>
  </div>
  ${kpisHtml}
  <table>
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs || `<tr><td colspan="${columns.length}" style="text-align:center;color:#64748b;padding:20px;">No records found</td></tr>`}</tbody>
  </table>
  <div class="footer">Generated by Kadai Pro Finance &amp; Accounting Module</div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
</body>
</html>`;

  const win = window.open("", "_blank", "width=980,height=720");
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  } else {
    alert("Popup blocked! Please allow popups for this site to export/print PDF.");
  }
}

/**
 * Uploads an invoice/receipt attachment to Firebase Storage, with safe compressed Data URL fallback
 * for small receipts if Firebase Storage rules/CORS block unauthenticated staff upload.
 */
export async function uploadFinanceReceipt(shopId, folder, file) {
  if (!file) return { url: "", name: "" };
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error("Receipt file size must be under 5 MB.");
  }
  const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;

  try {
    const sRef = storageRef(storage, `users/${shopId}/finance/${folder}/${safeName}`);
    await uploadBytes(sRef, file);
    const url = await getDownloadURL(sRef);
    return { url, name: file.name };
  } catch (storageErr) {
    // Fallback for small files (< 350 KB) as base64 Data URL so attachment still persists cleanly
    if (file.size <= 350 * 1024) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read receipt file."));
        reader.readAsDataURL(file);
      });
      return { url: dataUrl, name: file.name };
    }
    throw new Error(
      `Could not upload file to cloud storage (${storageErr.message}). Please use a smaller image (<350KB) or ensure owner auth.`,
      { cause: storageErr }
    );
  }
}
