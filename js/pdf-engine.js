/* ==========================================================================
   DocMint Studio - Browser PDF Engine (pdf-lib + PDF.js + JSZip)
   Handles 12 PDF tools 100% locally in browser memory.
   ========================================================================== */

(function () {
  "use strict";

  const dm = window.DocMint;
  if (!dm) return;

  function parsePageRanges(rangeStr, totalPages) {
    const clean = String(rangeStr || "").trim();
    if (!clean) {
      return Array.from({ length: totalPages }, (_, i) => i);
    }
    const indices = new Set();
    const parts = clean.split(",");
    for (const part of parts) {
      const token = part.trim();
      if (!token) continue;
      if (token.includes("-")) {
        const [aStr, bStr] = token.split("-").map((x) => x.trim());
        const a = parseInt(aStr, 10);
        const b = parseInt(bStr, 10);
        if (Number.isNaN(a) || Number.isNaN(b)) {
          throw new Error(`Invalid range "${token}". Use format like 1-3, 5.`);
        }
        const start = Math.max(1, Math.min(a, b));
        const end = Math.min(totalPages, Math.max(a, b));
        for (let p = start; p <= end; p += 1) indices.add(p - 1);
      } else {
        const p = parseInt(token, 10);
        if (Number.isNaN(p) || p < 1 || p > totalPages) {
          throw new Error(`Page "${token}" is outside 1–${totalPages}.`);
        }
        indices.add(p - 1);
      }
    }
    const arr = Array.from(indices);
    if (!arr.length) throw new Error("No valid pages selected.");
    return arr;
  }

  async function fileToImageBytesForPdf(file) {
    const type = (file.type || "").toLowerCase();
    if (type === "image/jpeg" || type === "image/jpg") {
      return { kind: "jpg", bytes: await file.arrayBuffer() };
    }
    if (type === "image/png") {
      return { kind: "png", bytes: await file.arrayBuffer() };
    }
    // Convert WebP / BMP / SVG to PNG via offscreen canvas
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not decode image: ${file.name}`));
        el.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
      return { kind: "png", bytes: await blob.arrayBuffer() };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function renderPdfPagesToImages(arrayBuffer, { scale = 1.5, mime = "image/jpeg", quality = 0.85, maxPages = null, onProgress = null } = {}) {
    dm.ensurePdfJsWorker();
    const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const count = maxPages ? Math.min(pdf.numPages, maxPages) : pdf.numPages;
    const pages = [];

    for (let i = 1; i <= count; i += 1) {
      if (onProgress) onProgress(i, count);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise((res) => canvas.toBlob(res, mime, quality));
      pages.push({ pageNumber: i, blob, width: canvas.width, height: canvas.height });
    }
    return pages;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const ws = document.getElementById("tool-workspace");
    if (!ws) return;
    const toolId = ws.dataset.toolId;
    const engine = ws.dataset.engine;
    if (engine !== "pdf") return;

    const dropzone = document.getElementById("dropzone");
    const fileInput = document.getElementById("file-input");
    const fileQueueEl = document.getElementById("file-queue");
    const thumbGridEl = document.getElementById("thumb-grid");
    const actionBtn = document.getElementById("action-btn");
    const statusEl = document.getElementById("status-banner");
    const resultEl = document.getElementById("result-box");
    const renameInput = document.getElementById("output-filename");

    dm.attachRenameTracker(renameInput);

    let filesState = [];
    let organizePagesState = []; // For organize-pdf: { pageIndex, rotation, dataUrl }

    function renderFileQueue() {
      if (!fileQueueEl) return;
      if (!filesState.length) {
        fileQueueEl.innerHTML = "";
        if (actionBtn) actionBtn.disabled = true;
        return;
      }
      if (actionBtn) actionBtn.disabled = false;
      const allowReorder = toolId === "merge-pdf" || toolId === "jpg-to-pdf";

      fileQueueEl.innerHTML = filesState
        .map((f, idx) => {
          const moveBtns = allowReorder
            ? `<button type="button" class="mini-btn" data-move-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Move up">↑</button>
               <button type="button" class="mini-btn" data-move-down="${idx}" ${idx === filesState.length - 1 ? "disabled" : ""} title="Move down">↓</button>`
            : "";
          return `<div class="file-item">
            <div class="file-item-info">
              <div class="file-item-name">${escapeText(f.name)}</div>
              <div class="file-item-meta">${dm.formatBytes(f.size)}</div>
            </div>
            <div class="file-item-actions">
              ${moveBtns}
              <button type="button" class="mini-btn mini-btn--danger" data-remove-file="${idx}" title="Remove">✕</button>
            </div>
          </div>`;
        })
        .join("");
    }

    function escapeText(s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    if (fileQueueEl) {
      fileQueueEl.addEventListener("click", (e) => {
        const up = e.target.closest("[data-move-up]");
        const down = e.target.closest("[data-move-down]");
        const rem = e.target.closest("[data-remove-file]");
        if (up) {
          const i = Number(up.dataset.moveUp);
          [filesState[i - 1], filesState[i]] = [filesState[i], filesState[i - 1]];
          renderFileQueue();
        } else if (down) {
          const i = Number(down.dataset.moveDown);
          [filesState[i + 1], filesState[i]] = [filesState[i], filesState[i + 1]];
          renderFileQueue();
        } else if (rem) {
          const i = Number(rem.dataset.removeFile);
          filesState.splice(i, 1);
          if (thumbGridEl) thumbGridEl.innerHTML = "";
          organizePagesState = [];
          renderFileQueue();
        }
      });
    }

    async function loadOrganizeThumbnails(file) {
      if (!thumbGridEl || !window.pdfjsLib) return;
      dm.setStatus(statusEl, "info", "Rendering page previews locally...");
      dm.ensurePdfJsWorker();
      const buf = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
      organizePagesState = [];
      for (let i = 1; i <= pdf.numPages; i += 1) {
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: 0.45 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        organizePagesState.push({
          origIndex: i - 1,
          rotation: 0,
          dataUrl: canvas.toDataURL("image/jpeg", 0.78)
        });
      }
      renderOrganizeGrid();
      dm.setStatus(statusEl, "success", `Loaded ${pdf.numPages} pages. Reorder, rotate, or delete pages below.`);
    }

    function renderOrganizeGrid() {
      if (!thumbGridEl) return;
      thumbGridEl.innerHTML = organizePagesState
        .map(
          (p, idx) => `<div class="thumb-card">
          <div class="thumb-canvas-wrap">
            <img src="${p.dataUrl}" alt="Page ${p.origIndex + 1}" style="transform:rotate(${p.rotation}deg)">
          </div>
          <div class="thumb-label">Page ${p.origIndex + 1}</div>
          <div class="thumb-controls">
            <button type="button" class="mini-btn" data-org-left="${idx}" ${idx === 0 ? "disabled" : ""} title="Move Left">←</button>
            <button type="button" class="mini-btn" data-org-rot="${idx}" title="Rotate 90°">↻</button>
            <button type="button" class="mini-btn" data-org-right="${idx}" ${idx === organizePagesState.length - 1 ? "disabled" : ""} title="Move Right">→</button>
            <button type="button" class="mini-btn mini-btn--danger" data-org-del="${idx}" title="Delete Page">✕</button>
          </div>
        </div>`
        )
        .join("");
      if (actionBtn) actionBtn.disabled = organizePagesState.length === 0;
    }

    if (thumbGridEl && toolId === "organize-pdf") {
      thumbGridEl.addEventListener("click", (e) => {
        const left = e.target.closest("[data-org-left]");
        const right = e.target.closest("[data-org-right]");
        const rot = e.target.closest("[data-org-rot]");
        const del = e.target.closest("[data-org-del]");
        if (left) {
          const i = Number(left.dataset.orgLeft);
          [organizePagesState[i - 1], organizePagesState[i]] = [organizePagesState[i], organizePagesState[i - 1]];
          renderOrganizeGrid();
        } else if (right) {
          const i = Number(right.dataset.orgRight);
          [organizePagesState[i + 1], organizePagesState[i]] = [organizePagesState[i], organizePagesState[i + 1]];
          renderOrganizeGrid();
        } else if (rot) {
          const i = Number(rot.dataset.orgRot);
          organizePagesState[i].rotation = (organizePagesState[i].rotation + 90) % 360;
          renderOrganizeGrid();
        } else if (del) {
          const i = Number(del.dataset.orgDel);
          organizePagesState.splice(i, 1);
          renderOrganizeGrid();
        }
      });
    }

    // Sign PDF drawing canvas initialization
    let sigHasStroke = false;
    const sigCanvas = document.getElementById("sig-pad");
    const sigClearBtn = document.getElementById("sig-clear-btn");
    if (toolId === "sign-pdf" && sigCanvas) {
      const ctx = sigCanvas.getContext("2d");
      let drawing = false;
      const getPos = (e) => {
        const rect = sigCanvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
          x: ((clientX - rect.left) / rect.width) * sigCanvas.width,
          y: ((clientY - rect.top) / rect.height) * sigCanvas.height
        };
      };
      const start = (e) => {
        drawing = true;
        sigHasStroke = true;
        const p = getPos(e);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
      };
      const move = (e) => {
        if (!drawing) return;
        e.preventDefault();
        const p = getPos(e);
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.strokeStyle = document.getElementById("sig-color")?.value || "#0F172A";
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      };
      const stop = () => { drawing = false; };
      sigCanvas.addEventListener("mousedown", start);
      sigCanvas.addEventListener("mousemove", move);
      window.addEventListener("mouseup", stop);
      sigCanvas.addEventListener("touchstart", start, { passive: true });
      sigCanvas.addEventListener("touchmove", move, { passive: false });
      window.addEventListener("touchend", stop);

      if (sigClearBtn) {
        sigClearBtn.addEventListener("click", () => {
          ctx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
          sigHasStroke = false;
        });
      }
    }

    // Crop preview note update
    async function inspectSinglePdfMeta(file) {
      try {
        const doc = await window.PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
        const count = doc.getPageCount();
        dm.setStatus(statusEl, "info", `Loaded "${file.name}" (${count} page${count === 1 ? "" : "s"}, ${dm.formatBytes(file.size)}).`);
      } catch (_err) {
        // Fallback silently
      }
    }

    dm.setupDropzone(dropzone, fileInput, async (incoming) => {
      dm.hideResult(resultEl);
      dm.setStatus(statusEl, "", "");
      const multiTools = ["merge-pdf", "jpg-to-pdf"];
      if (multiTools.includes(toolId)) {
        filesState = [...filesState, ...incoming];
      } else {
        filesState = [incoming[0]];
      }

      if (filesState.length) {
        const suffixMap = {
          "merge-pdf": "-merged",
          "split-pdf": "-split",
          "organize-pdf": "-organized",
          "compress-pdf": "-compressed",
          "pdf-to-jpg": "-pages",
          "jpg-to-pdf": "-converted",
          "rotate-pdf": "-rotated",
          "crop-pdf": "-cropped",
          "add-watermark": "-watermarked",
          "add-page-numbers": "-numbered",
          "sign-pdf": "-signed",
          "protect-unlock-pdf": "-clean"
        };
        dm.suggestOutputName(renameInput, filesState[0].name, suffixMap[toolId] || "-output");
      }

      renderFileQueue();

      if (toolId === "organize-pdf" && filesState[0]) {
        try {
          await loadOrganizeThumbnails(filesState[0]);
        } catch (err) {
          dm.setStatus(statusEl, "error", err.message || "Unable to preview PDF pages.");
        }
      } else if (!multiTools.includes(toolId) && filesState[0] && window.PDFLib) {
        await inspectSinglePdfMeta(filesState[0]);
      }
    });

    if (actionBtn) {
      actionBtn.addEventListener("click", async () => {
        if (!filesState.length) return;
        dm.hideResult(resultEl);
        actionBtn.disabled = true;

        try {
          await runPdfTool();
        } catch (err) {
          dm.setStatus(statusEl, "error", err.message || "Something went wrong while processing your file.");
        } finally {
          actionBtn.disabled = false;
        }
      });
    }

    async function runPdfTool() {
      const { PDFDocument, rgb, degrees, StandardFonts } = window.PDFLib;

      if (toolId === "merge-pdf") {
        if (filesState.length < 2) throw new Error("Please select at least 2 PDF files to merge.");
        dm.setStatus(statusEl, "info", "Merging PDFs locally...");
        const merged = await PDFDocument.create();
        for (const f of filesState) {
          const src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
          const pages = await merged.copyPages(src, src.getPageIndices());
          pages.forEach((p) => merged.addPage(p));
        }
        const bytes = await merged.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "merged-document", ".pdf");
        dm.setStatus(statusEl, "success", `Merged ${filesState.length} PDFs (${merged.getPageCount()} pages total).`);
        dm.showResult(resultEl, {
          title: "PDFs Merged Successfully",
          summary: `${merged.getPageCount()} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "split-pdf") {
        const src = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const total = src.getPageCount();
        const mode = document.getElementById("split-mode")?.value || "range";

        if (mode === "all") {
          dm.setStatus(statusEl, "info", `Splitting ${total} pages into separate PDFs...`);
          const zip = new window.JSZip();
          const base = dm.sanitizeFilename(renameInput?.value.trim() || dm.stripExtension(filesState[0].name), "page");
          for (let i = 0; i < total; i += 1) {
            const doc = await PDFDocument.create();
            const [copied] = await doc.copyPages(src, [i]);
            doc.addPage(copied);
            const bytes = await doc.save();
            zip.file(`${base}-page-${String(i + 1).padStart(2, "0")}.pdf`, bytes);
          }
          const zipBlob = await zip.generateAsync({ type: "blob" });
          const outName = dm.getOutputFilename(renameInput, "split-pages", ".zip");
          dm.setStatus(statusEl, "success", `Split into ${total} individual PDFs inside ${outName}.`);
          dm.showResult(resultEl, {
            title: "Split Complete",
            summary: `${total} PDFs archived • ${dm.formatBytes(zipBlob.size)}`,
            blob: zipBlob,
            filename: outName
          });
        } else {
          const rangeText = document.getElementById("split-range")?.value || "1";
          const indices = parsePageRanges(rangeText, total);
          const outDoc = await PDFDocument.create();
          const pages = await outDoc.copyPages(src, indices);
          pages.forEach((p) => outDoc.addPage(p));
          const bytes = await outDoc.save();
          const blob = new Blob([bytes], { type: "application/pdf" });
          const outName = dm.getOutputFilename(renameInput, "extracted-pages", ".pdf");
          dm.setStatus(statusEl, "success", `Extracted ${indices.length} of ${total} pages.`);
          dm.showResult(resultEl, {
            title: "Pages Extracted",
            summary: `${indices.length} pages • ${dm.formatBytes(blob.size)}`,
            blob,
            filename: outName
          });
        }
        return;
      }

      if (toolId === "organize-pdf") {
        if (!organizePagesState.length) throw new Error("No pages remaining to save.");
        dm.setStatus(statusEl, "info", "Building organized PDF...");
        const src = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const outDoc = await PDFDocument.create();
        for (const item of organizePagesState) {
          const [copied] = await outDoc.copyPages(src, [item.origIndex]);
          if (item.rotation) {
            const currentRot = copied.getRotation().angle || 0;
            copied.setRotation(degrees((currentRot + item.rotation) % 360));
          }
          outDoc.addPage(copied);
        }
        const bytes = await outDoc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "organized-document", ".pdf");
        dm.setStatus(statusEl, "success", `Saved ${organizePagesState.length} organized pages.`);
        dm.showResult(resultEl, {
          title: "PDF Organized",
          summary: `${organizePagesState.length} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "compress-pdf") {
        const origFile = filesState[0];
        const origBuf = await origFile.arrayBuffer();
        const mode = document.getElementById("compress-mode")?.value || "balanced";
        const targetKb = Number(document.getElementById("target-kb-input")?.value || 200);

        dm.setStatus(statusEl, "info", "Compressing PDF pages locally...");
        let scale = mode === "extreme" ? 1.0 : mode === "low" ? 1.75 : 1.35;
        let quality = mode === "extreme" ? 0.45 : mode === "low" ? 0.82 : 0.65;

        const buildRasterPdf = async (s, q) => {
          const imgs = await renderPdfPagesToImages(origBuf.slice(0), { scale: s, mime: "image/jpeg", quality: q });
          const doc = await PDFDocument.create();
          for (const im of imgs) {
            const embedded = await doc.embedJpg(await im.blob.arrayBuffer());
            const page = doc.addPage([im.width, im.height]);
            page.drawImage(embedded, { x: 0, y: 0, width: im.width, height: im.height });
          }
          const bytes = await doc.save();
          return new Blob([bytes], { type: "application/pdf" });
        };

        let finalBlob = await buildRasterPdf(scale, quality);
        if (mode === "target" && targetKb > 10) {
          const targetBytes = targetKb * 1024;
          const attempts = [
            [1.3, 0.72],
            [1.1, 0.55],
            [0.95, 0.42],
            [0.8, 0.32],
            [0.65, 0.24]
          ];
          for (const [s, q] of attempts) {
            finalBlob = await buildRasterPdf(s, q);
            if (finalBlob.size <= targetBytes) break;
          }
        }

        const outName = dm.getOutputFilename(renameInput, "compressed-document", ".pdf");
        const savedPct = Math.round(((origFile.size - finalBlob.size) / origFile.size) * 100);
        const diffLabel = savedPct >= 0 ? `${savedPct}% smaller` : "Optimized";
        dm.setStatus(statusEl, "success", `Done! ${dm.formatBytes(origFile.size)} → ${dm.formatBytes(finalBlob.size)} (${diffLabel}).`);
        dm.showResult(resultEl, {
          title: "Compression Finished",
          summary: `${dm.formatBytes(origFile.size)} → ${dm.formatBytes(finalBlob.size)} (${diffLabel})`,
          blob: finalBlob,
          filename: outName
        });
        return;
      }

      if (toolId === "pdf-to-jpg") {
        const mime = document.getElementById("img-format")?.value || "image/jpeg";
        const scale = Number(document.getElementById("img-scale")?.value || 2);
        const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg";
        const buf = await filesState[0].arrayBuffer();

        const imgs = await renderPdfPagesToImages(buf, {
          scale,
          mime,
          quality: 0.9,
          onProgress: (i, n) => dm.setStatus(statusEl, "info", `Rendering page ${i} of ${n}...`)
        });

        const base = dm.sanitizeFilename(renameInput?.value.trim() || dm.stripExtension(filesState[0].name), "page");
        if (imgs.length === 1) {
          const outName = `${base}${ext}`;
          dm.setStatus(statusEl, "success", `Converted 1 page to ${ext.toUpperCase()}.`);
          dm.showResult(resultEl, {
            title: "Image Ready",
            summary: `${imgs[0].width}×${imgs[0].height}px • ${dm.formatBytes(imgs[0].blob.size)}`,
            blob: imgs[0].blob,
            filename: outName
          });
        } else {
          const zip = new window.JSZip();
          imgs.forEach((im) => {
            zip.file(`${base}-page-${String(im.pageNumber).padStart(2, "0")}${ext}`, im.blob);
          });
          const zipBlob = await zip.generateAsync({ type: "blob" });
          const outName = dm.getOutputFilename(renameInput, `${base}-images`, ".zip");
          dm.setStatus(statusEl, "success", `Converted all ${imgs.length} pages into ${outName}.`);
          dm.showResult(resultEl, {
            title: "All Pages Converted",
            summary: `${imgs.length} images • ${dm.formatBytes(zipBlob.size)}`,
            blob: zipBlob,
            filename: outName
          });
        }
        return;
      }

      if (toolId === "jpg-to-pdf") {
        dm.setStatus(statusEl, "info", `Converting ${filesState.length} image(s) into PDF...`);
        const pageSize = document.getElementById("pdf-page-size")?.value || "a4";
        const margin = Number(document.getElementById("pdf-margin")?.value || 24);
        const doc = await PDFDocument.create();

        for (const f of filesState) {
          const { kind, bytes } = await fileToImageBytesForPdf(f);
          const embedded = kind === "jpg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
          let pw = embedded.width;
          let ph = embedded.height;

          if (pageSize === "a4") {
            const landscape = pw > ph;
            pw = landscape ? 841.89 : 595.28;
            ph = landscape ? 595.28 : 841.89;
          } else if (pageSize === "letter") {
            const landscape = pw > ph;
            pw = landscape ? 792 : 612;
            ph = landscape ? 612 : 792;
          }

          const page = doc.addPage([pw, ph]);
          const maxW = Math.max(10, pw - margin * 2);
          const maxH = Math.max(10, ph - margin * 2);
          const ratio = Math.min(maxW / embedded.width, maxH / embedded.height);
          const dw = embedded.width * ratio;
          const dh = embedded.height * ratio;
          page.drawImage(embedded, {
            x: (pw - dw) / 2,
            y: (ph - dh) / 2,
            width: dw,
            height: dh
          });
        }

        const bytes = await doc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "images-to-pdf", ".pdf");
        dm.setStatus(statusEl, "success", `Created ${doc.getPageCount()}-page PDF successfully.`);
        dm.showResult(resultEl, {
          title: "PDF Created",
          summary: `${doc.getPageCount()} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "rotate-pdf") {
        const doc = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const angle = Number(document.getElementById("rotate-angle")?.value || 90);
        const rangeStr = document.getElementById("rotate-pages")?.value || "";
        const indices = parsePageRanges(rangeStr, doc.getPageCount());
        indices.forEach((idx) => {
          const page = doc.getPage(idx);
          const curr = page.getRotation().angle || 0;
          page.setRotation(degrees((curr + angle) % 360));
        });
        const bytes = await doc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "rotated-document", ".pdf");
        dm.setStatus(statusEl, "success", `Rotated ${indices.length} page(s) by ${angle}°.`);
        dm.showResult(resultEl, {
          title: "PDF Rotated",
          summary: `${indices.length} page(s) updated • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "crop-pdf") {
        const doc = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const topPct = Math.min(40, Math.max(0, Number(document.getElementById("crop-top")?.value || 5))) / 100;
        const bottomPct = Math.min(40, Math.max(0, Number(document.getElementById("crop-bottom")?.value || 5))) / 100;
        const leftPct = Math.min(40, Math.max(0, Number(document.getElementById("crop-left")?.value || 5))) / 100;
        const rightPct = Math.min(40, Math.max(0, Number(document.getElementById("crop-right")?.value || 5))) / 100;

        doc.getPages().forEach((page) => {
          const { width, height } = page.getSize();
          const newX = width * leftPct;
          const newY = height * bottomPct;
          const newW = Math.max(20, width * (1 - leftPct - rightPct));
          const newH = Math.max(20, height * (1 - topPct - bottomPct));
          page.setCropBox(newX, newY, newW, newH);
        });
        const bytes = await doc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "cropped-document", ".pdf");
        dm.setStatus(statusEl, "success", `Cropped margins on all ${doc.getPageCount()} pages.`);
        dm.showResult(resultEl, {
          title: "PDF Cropped",
          summary: `${doc.getPageCount()} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "add-watermark") {
        const doc = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const font = await doc.embedFont(StandardFonts.HelveticaBold);
        const text = (document.getElementById("wm-text")?.value || "CONFIDENTIAL").trim();
        const size = Number(document.getElementById("wm-size")?.value || 42);
        const opacity = Number(document.getElementById("wm-opacity")?.value || 0.25);
        const colorName = document.getElementById("wm-color")?.value || "gray";
        const color =
          colorName === "red"
            ? rgb(0.82, 0.14, 0.14)
            : colorName === "teal"
              ? rgb(0.05, 0.46, 0.43)
              : rgb(0.4, 0.45, 0.5);

        doc.getPages().forEach((page) => {
          const { width, height } = page.getSize();
          const textWidth = font.widthOfTextAtSize(text, size);
          page.drawText(text, {
            x: Math.max(20, (width - textWidth * 0.72) / 2),
            y: height / 2 - size / 2,
            size,
            font,
            color,
            opacity,
            rotate: degrees(35)
          });
        });

        const bytes = await doc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "watermarked-document", ".pdf");
        dm.setStatus(statusEl, "success", `Added watermark to ${doc.getPageCount()} pages.`);
        dm.showResult(resultEl, {
          title: "Watermark Added",
          summary: `${doc.getPageCount()} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "add-page-numbers") {
        const doc = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const pos = document.getElementById("pn-position")?.value || "bottom-center";
        const startNum = Number(document.getElementById("pn-start")?.value || 1);
        const style = document.getElementById("pn-format")?.value || "page-of";
        const pages = doc.getPages();
        const total = pages.length;

        pages.forEach((page, idx) => {
          const { width, height } = page.getSize();
          const n = startNum + idx;
          const label = style === "num" ? `${n}` : `Page ${n} of ${startNum + total - 1}`;
          const fontSize = 11;
          const tw = font.widthOfTextAtSize(label, fontSize);
          let x = (width - tw) / 2;
          let y = 24;
          if (pos === "bottom-right") x = width - tw - 32;
          if (pos === "top-right") {
            x = width - tw - 32;
            y = height - 30;
          }
          page.drawText(label, { x, y, size: fontSize, font, color: rgb(0.2, 0.25, 0.3) });
        });

        const bytes = await doc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "numbered-document", ".pdf");
        dm.setStatus(statusEl, "success", `Added page numbers to ${total} pages.`);
        dm.showResult(resultEl, {
          title: "Page Numbers Added",
          summary: `${total} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "sign-pdf") {
        const typedText = (document.getElementById("sig-typed-text")?.value || "").trim();
        let pngBytes;

        if (sigHasStroke && sigCanvas) {
          const blob = await new Promise((res) => sigCanvas.toBlob(res, "image/png"));
          pngBytes = await blob.arrayBuffer();
        } else if (typedText) {
          const tmp = document.createElement("canvas");
          tmp.width = 480;
          tmp.height = 140;
          const tctx = tmp.getContext("2d");
          tctx.font = "italic 52px Georgia, serif";
          tctx.fillStyle = document.getElementById("sig-color")?.value || "#0F172A";
          tctx.fillText(typedText, 24, 92);
          const blob = await new Promise((res) => tmp.toBlob(res, "image/png"));
          pngBytes = await blob.arrayBuffer();
        } else {
          throw new Error("Please draw a signature on the pad or type your signature name first.");
        }

        const doc = await PDFDocument.load(await filesState[0].arrayBuffer(), { ignoreEncryption: true });
        const sigImg = await doc.embedPng(pngBytes);
        const target = document.getElementById("sig-page")?.value || "last";
        const placement = document.getElementById("sig-pos")?.value || "bottom-right";
        const pages = doc.getPages();
        const targets = target === "all" ? pages : target === "first" ? [pages[0]] : [pages[pages.length - 1]];

        targets.forEach((page) => {
          const { width } = page.getSize();
          const sigW = 150;
          const sigH = (sigImg.height / sigImg.width) * sigW;
          let x = width - sigW - 42;
          if (placement === "bottom-left") x = 42;
          if (placement === "bottom-center") x = (width - sigW) / 2;
          page.drawImage(sigImg, { x, y: 38, width: sigW, height: sigH });
        });

        const bytes = await doc.save();
        const blob = new Blob([bytes], { type: "application/pdf" });
        const outName = dm.getOutputFilename(renameInput, "signed-document", ".pdf");
        dm.setStatus(statusEl, "success", `Signature placed on ${targets.length} page(s).`);
        dm.showResult(resultEl, {
          title: "PDF Signed",
          summary: `${doc.getPageCount()} pages • ${dm.formatBytes(blob.size)}`,
          blob,
          filename: outName
        });
        return;
      }

      if (toolId === "protect-unlock-pdf") {
        const mode = document.getElementById("privacy-mode")?.value || "metadata";
        const origBuf = await filesState[0].arrayBuffer();

        if (mode === "flatten") {
          dm.setStatus(statusEl, "info", "Flattening pages & stripping all metadata...");
          const imgs = await renderPdfPagesToImages(origBuf, { scale: 1.8, mime: "image/jpeg", quality: 0.9 });
          const cleanDoc = await PDFDocument.create();
          for (const im of imgs) {
            const jpg = await cleanDoc.embedJpg(await im.blob.arrayBuffer());
            const page = cleanDoc.addPage([im.width, im.height]);
            page.drawImage(jpg, { x: 0, y: 0, width: im.width, height: im.height });
          }
          cleanDoc.setTitle("");
          cleanDoc.setAuthor("");
          cleanDoc.setSubject("");
          cleanDoc.setKeywords([]);
          cleanDoc.setProducer("");
          cleanDoc.setCreator("");
          const bytes = await cleanDoc.save();
          const blob = new Blob([bytes], { type: "application/pdf" });
          const outName = dm.getOutputFilename(renameInput, "flattened-private", ".pdf");
          dm.setStatus(statusEl, "success", `Flattened ${imgs.length} pages and removed all hidden metadata.`);
          dm.showResult(resultEl, {
            title: "PDF Flattened & Scrubbed",
            summary: `${imgs.length} pages • ${dm.formatBytes(blob.size)}`,
            blob,
            filename: outName
          });
        } else {
          const doc = await PDFDocument.load(origBuf, { ignoreEncryption: true });
          doc.setTitle("");
          doc.setAuthor("");
          doc.setSubject("");
          doc.setKeywords([]);
          doc.setProducer("");
          doc.setCreator("");
          const bytes = await doc.save();
          const blob = new Blob([bytes], { type: "application/pdf" });
          const outName = dm.getOutputFilename(renameInput, "clean-metadata", ".pdf");
          dm.setStatus(statusEl, "success", "Removed hidden Author, Title, Creator, and Producer metadata.");
          dm.showResult(resultEl, {
            title: "Metadata Cleaned",
            summary: `${doc.getPageCount()} pages • ${dm.formatBytes(blob.size)}`,
            blob,
            filename: outName
          });
        }
      }
    }
  });
})();
