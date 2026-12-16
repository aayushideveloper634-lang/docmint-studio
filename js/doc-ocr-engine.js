/* ==========================================================================
   DocMint Studio - Browser HTML/Markdown, PDF-to-Markdown & OCR Engine
   Handles: html-to-pdf, pdf-to-markdown, ocr-pdf-image
   ========================================================================== */

(function () {
  "use strict";

  const dm = window.DocMint;
  if (!dm) return;

  async function extractPdfText(arrayBuffer) {
    dm.ensurePdfJsWorker();
    const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i += 1) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const strings = tc.items.map((item) => item.str + (item.hasEOL ? "\n" : " "));
      const text = strings.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
      pages.push({ pageNumber: i, text });
    }
    return pages;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const ws = document.getElementById("tool-workspace");
    if (!ws || ws.dataset.engine !== "doc") return;

    const toolId = ws.dataset.toolId;
    const dropzone = document.getElementById("dropzone");
    const fileInput = document.getElementById("file-input");
    const actionBtn = document.getElementById("action-btn");
    const statusEl = document.getElementById("status-banner");
    const resultEl = document.getElementById("result-box");
    const renameInput = document.getElementById("output-filename");

    dm.attachRenameTracker(renameInput);
    let activeFile = null;

    // ----------------------------------------------------------------------
    // 1. HTML & Markdown to PDF
    // ----------------------------------------------------------------------
    if (toolId === "html-to-pdf") {
      const sourceArea = document.getElementById("html-source-input");
      const modeSelect = document.getElementById("html-mode");
      const previewFrame = document.getElementById("html-live-preview");

      const updatePreview = () => {
        if (!sourceArea || !previewFrame) return;
        const raw = sourceArea.value;
        const mode = modeSelect?.value || "html";
        if (mode === "markdown" && window.marked) {
          previewFrame.innerHTML = window.marked.parse(raw);
        } else {
          previewFrame.innerHTML = raw;
        }
      };

      if (sourceArea) sourceArea.addEventListener("input", updatePreview);
      if (modeSelect) modeSelect.addEventListener("change", updatePreview);
      updatePreview();

      dm.setupDropzone(dropzone, fileInput, async (files) => {
        const file = files[0];
        if (!file) return;
        const text = await file.text();
        if (sourceArea) sourceArea.value = text;
        if (modeSelect) {
          modeSelect.value = file.name.toLowerCase().endsWith(".md") ? "markdown" : "html";
        }
        dm.suggestOutputName(renameInput, file.name, "");
        updatePreview();
        dm.setStatus(statusEl, "info", `Loaded "${file.name}". Ready to export PDF.`);
      });

      if (actionBtn) {
        actionBtn.disabled = false;
        actionBtn.addEventListener("click", async () => {
          dm.hideResult(resultEl);
          if (!previewFrame || !sourceArea.value.trim()) {
            dm.setStatus(statusEl, "error", "Please paste HTML/Markdown or upload a file first.");
            return;
          }
          actionBtn.disabled = true;
          dm.setStatus(statusEl, "info", "Rendering HTML to PDF locally...");
          try {
            const canvas = await window.html2canvas(previewFrame, {
              scale: 2,
              backgroundColor: "#FFFFFF",
              useCORS: true
            });
            const pageFormat = document.getElementById("html-page-size")?.value || "a4";
            const orientation = document.getElementById("html-orientation")?.value || "portrait";
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF({ orientation, unit: "pt", format: pageFormat });
            const pageW = doc.internal.pageSize.getWidth();
            const pageH = doc.internal.pageSize.getHeight();
            const margin = 24;
            const imgW = pageW - margin * 2;
            const imgH = (canvas.height * imgW) / canvas.width;
            const imgData = canvas.toDataURL("image/jpeg", 0.92);

            let heightLeft = imgH;
            let yPos = margin;
            doc.addImage(imgData, "JPEG", margin, yPos, imgW, imgH);
            heightLeft -= pageH - margin * 2;

            while (heightLeft > 0) {
              doc.addPage();
              yPos = margin - (imgH - heightLeft);
              doc.addImage(imgData, "JPEG", margin, yPos, imgW, imgH);
              heightLeft -= pageH - margin * 2;
            }

            const blob = doc.output("blob");
            const outName = dm.getOutputFilename(renameInput, "html-document", ".pdf");
            dm.setStatus(statusEl, "success", `Generated PDF (${dm.formatBytes(blob.size)}).`);
            dm.showResult(resultEl, {
              title: "PDF Exported",
              summary: `${dm.formatBytes(blob.size)} • Ready to save`,
              blob,
              filename: outName
            });
          } catch (err) {
            dm.setStatus(statusEl, "error", err.message || "Could not export HTML to PDF.");
          } finally {
            actionBtn.disabled = false;
          }
        });
      }
      return;
    }

    // ----------------------------------------------------------------------
    // 2. PDF to Markdown / Text & 3. Free OCR
    // ----------------------------------------------------------------------
    const outputArea = document.getElementById("text-output-area");
    const copyBtn = document.getElementById("copy-text-btn");

    if (copyBtn && outputArea) {
      copyBtn.addEventListener("click", async () => {
        if (!outputArea.value) return;
        await navigator.clipboard.writeText(outputArea.value);
        dm.setStatus(statusEl, "success", "Copied extracted text to clipboard!");
      });
    }

    dm.setupDropzone(dropzone, fileInput, (files) => {
      activeFile = files[0];
      if (!activeFile) return;
      dm.hideResult(resultEl);
      dm.suggestOutputName(renameInput, activeFile.name, toolId === "pdf-to-markdown" ? "" : "-ocr");
      if (actionBtn) actionBtn.disabled = false;
      dm.setStatus(statusEl, "info", `Selected "${activeFile.name}" (${dm.formatBytes(activeFile.size)}).`);
    });

    if (actionBtn) {
      actionBtn.addEventListener("click", async () => {
        if (!activeFile) return;
        dm.hideResult(resultEl);
        actionBtn.disabled = true;

        try {
          if (toolId === "pdf-to-markdown") {
            dm.setStatus(statusEl, "info", "Extracting text from PDF locally...");
            const format = document.getElementById("extract-format")?.value || "md";
            const pages = await extractPdfText(await activeFile.arrayBuffer());
            const combined = pages
              .map((p) =>
                format === "md"
                  ? `## Page ${p.pageNumber}\n\n${p.text || "_No selectable text found on this page (try Free OCR for scans)._"}`
                  : `--- Page ${p.pageNumber} ---\n${p.text}`
              )
              .join("\n\n");

            if (outputArea) outputArea.value = combined;
            const ext = format === "md" ? ".md" : ".txt";
            const blob = new Blob([combined], { type: "text/plain;charset=utf-8" });
            const outName = dm.getOutputFilename(renameInput, "extracted-text", ext);
            dm.setStatus(statusEl, "success", `Extracted text from ${pages.length} page(s).`);
            dm.showResult(resultEl, {
              title: "Text Extracted",
              summary: `${pages.length} page(s) • ${combined.length} characters`,
              blob,
              filename: outName
            });
          } else if (toolId === "ocr-pdf-image") {
            const lang = document.getElementById("ocr-lang")?.value || "eng";
            const isPdf = activeFile.type === "application/pdf" || activeFile.name.toLowerCase().endsWith(".pdf");
            const sources = [];

            if (isPdf) {
              dm.setStatus(statusEl, "info", "Rendering PDF pages for OCR...");
              dm.ensurePdfJsWorker();
              const pdf = await window.pdfjsLib.getDocument({ data: await activeFile.arrayBuffer() }).promise;
              const maxPages = Math.min(pdf.numPages, Number(document.getElementById("ocr-max-pages")?.value || 5));
              for (let i = 1; i <= maxPages; i += 1) {
                const page = await pdf.getPage(i);
                const vp = page.getViewport({ scale: 2 });
                const canvas = document.createElement("canvas");
                canvas.width = Math.floor(vp.width);
                canvas.height = Math.floor(vp.height);
                const ctx = canvas.getContext("2d");
                ctx.fillStyle = "#FFFFFF";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({ canvasContext: ctx, viewport: vp }).promise;
                sources.push({ label: `Page ${i}`, image: canvas });
              }
            } else {
              sources.push({ label: activeFile.name, image: activeFile });
            }

            let fullText = "";
            for (let idx = 0; idx < sources.length; idx += 1) {
              const item = sources[idx];
              const res = await window.Tesseract.recognize(item.image, lang, {
                logger: (m) => {
                  if (m.status === "recognizing text") {
                    const pct = Math.round((m.progress || 0) * 100);
                    dm.setStatus(statusEl, "info", `Running OCR (${item.label}, ${idx + 1}/${sources.length}): ${pct}%`);
                  }
                }
              });
              fullText += (sources.length > 1 ? `=== ${item.label} ===\n` : "") + res.data.text.trim() + "\n\n";
            }

            fullText = fullText.trim();
            if (outputArea) outputArea.value = fullText;
            const blob = new Blob([fullText], { type: "text/plain;charset=utf-8" });
            const outName = dm.getOutputFilename(renameInput, "ocr-text", ".txt");
            dm.setStatus(statusEl, "success", `OCR finished! Extracted ${fullText.length} characters.`);
            dm.showResult(resultEl, {
              title: "OCR Complete",
              summary: `${sources.length} page/image(s) • ${fullText.length} characters`,
              blob,
              filename: outName
            });
          }
        } catch (err) {
          dm.setStatus(statusEl, "error", err.message || "Error extracting text.");
        } finally {
          actionBtn.disabled = false;
        }
      });
    }
  });
})();
