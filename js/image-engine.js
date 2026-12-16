/* ==========================================================================
   DocMint Studio - Browser Image & Batch Rename Engine (Canvas + JSZip)
   Handles: image-converter, compress-image-kb, batch-rename
   ========================================================================== */

(function () {
  "use strict";

  const dm = window.DocMint;
  if (!dm) return;

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Unable to read image: ${file.name}`));
      };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
  }

  async function renderResizedImage(img, { width, height, mime, quality }) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext("2d");
    if (mime === "image/jpeg" || mime === "image/bmp") {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvasToBlob(canvas, mime, quality);
  }

  async function compressToTargetBytes(img, targetBytes, mime, maxWidthOpt) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (maxWidthOpt && maxWidthOpt > 0 && w > maxWidthOpt) {
      h = Math.round((h * maxWidthOpt) / w);
      w = maxWidthOpt;
    }

    // Binary search quality first at current dimensions
    let low = 0.12;
    let high = 0.94;
    let bestBlob = await renderResizedImage(img, { width: w, height: h, mime, quality: 0.75 });

    for (let step = 0; step < 6; step += 1) {
      const mid = (low + high) / 2;
      const candidate = await renderResizedImage(img, { width: w, height: h, mime, quality: mid });
      if (candidate.size <= targetBytes) {
        bestBlob = candidate;
        low = mid;
      } else {
        high = mid;
      }
    }

    // If even minimum quality exceeds targetBytes, gently scale dimensions down
    let scale = 0.85;
    while (bestBlob.size > targetBytes && scale >= 0.25) {
      bestBlob = await renderResizedImage(img, {
        width: w * scale,
        height: h * scale,
        mime,
        quality: 0.65
      });
      if (bestBlob.size <= targetBytes) break;
      bestBlob = await renderResizedImage(img, {
        width: w * scale,
        height: h * scale,
        mime,
        quality: 0.35
      });
      scale -= 0.15;
    }
    return bestBlob;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const ws = document.getElementById("tool-workspace");
    if (!ws || ws.dataset.engine !== "image") return;

    const toolId = ws.dataset.toolId;
    const dropzone = document.getElementById("dropzone");
    const fileInput = document.getElementById("file-input");
    const fileQueueEl = document.getElementById("file-queue");
    const actionBtn = document.getElementById("action-btn");
    const statusEl = document.getElementById("status-banner");
    const resultEl = document.getElementById("result-box");
    const renameInput = document.getElementById("output-filename");

    dm.attachRenameTracker(renameInput);
    let filesState = [];

    function escapeText(s) {
      return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function getBatchNewName(origName, index) {
      const prefix = dm.sanitizeFilename(document.getElementById("rename-prefix")?.value.trim() || "file", "file");
      const sep = document.getElementById("rename-sep")?.value ?? "-";
      const start = Number(document.getElementById("rename-start")?.value || 1);
      const pad = Number(document.getElementById("rename-pad")?.value || 2);
      const extMatch = origName.match(/(\.[^.]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : "";
      const numStr = String(start + index).padStart(pad, "0");
      return `${prefix}${sep}${numStr}${ext}`;
    }

    function renderQueue() {
      if (!fileQueueEl) return;
      if (!filesState.length) {
        fileQueueEl.innerHTML = "";
        if (actionBtn) actionBtn.disabled = true;
        return;
      }
      if (actionBtn) actionBtn.disabled = false;

      fileQueueEl.innerHTML = filesState
        .map((f, idx) => {
          const previewRename =
            toolId === "batch-rename" ? ` → <strong>${escapeText(getBatchNewName(f.name, idx))}</strong>` : "";
          return `<div class="file-item">
            <div class="file-item-info">
              <div class="file-item-name">${escapeText(f.name)}${previewRename}</div>
              <div class="file-item-meta">${dm.formatBytes(f.size)}</div>
            </div>
            <div class="file-item-actions">
              <button type="button" class="mini-btn mini-btn--danger" data-remove-file="${idx}" title="Remove">✕</button>
            </div>
          </div>`;
        })
        .join("");
    }

    if (fileQueueEl) {
      fileQueueEl.addEventListener("click", (e) => {
        const rem = e.target.closest("[data-remove-file]");
        if (!rem) return;
        filesState.splice(Number(rem.dataset.removeFile), 1);
        renderQueue();
      });
    }

    // Live rename preview updates for batch-rename
    ["rename-prefix", "rename-sep", "rename-start", "rename-pad"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", renderQueue);
    });

    // Target KB quick preset chips for compress-image-kb
    document.querySelectorAll("[data-kb-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetEl = document.getElementById("target-kb");
        if (targetEl) targetEl.value = btn.dataset.kbPreset;
      });
    });

    dm.setupDropzone(dropzone, fileInput, (incoming) => {
      dm.hideResult(resultEl);
      dm.setStatus(statusEl, "", "");
      filesState = [...filesState, ...incoming];
      if (filesState.length) {
        const suffix = toolId === "compress-image-kb" ? "-compressed" : toolId === "batch-rename" ? "-renamed" : "-converted";
        dm.suggestOutputName(renameInput, filesState[0].name, suffix);
      }
      renderQueue();
    });

    if (actionBtn) {
      actionBtn.addEventListener("click", async () => {
        if (!filesState.length) return;
        dm.hideResult(resultEl);
        actionBtn.disabled = true;

        try {
          if (toolId === "image-converter") {
            const mime = document.getElementById("target-format")?.value || "image/jpeg";
            const quality = Number(document.getElementById("img-quality")?.value || 0.9);
            const maxW = Number(document.getElementById("img-max-width")?.value || 0);
            const ext = mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : mime === "image/bmp" ? ".bmp" : ".jpg";

            dm.setStatus(statusEl, "info", `Converting ${filesState.length} image(s)...`);
            if (filesState.length === 1) {
              const img = await loadImageFile(filesState[0]);
              let w = img.naturalWidth || img.width;
              let h = img.naturalHeight || img.height;
              if (maxW > 0 && w > maxW) {
                h = Math.round((h * maxW) / w);
                w = maxW;
              }
              const blob = await renderResizedImage(img, { width: w, height: h, mime, quality });
              const outName = dm.getOutputFilename(renameInput, "converted-image", ext);
              dm.setStatus(statusEl, "success", `Converted to ${ext.toUpperCase()} (${dm.formatBytes(blob.size)}).`);
              dm.showResult(resultEl, {
                title: "Image Converted",
                summary: `${Math.round(w)}×${Math.round(h)}px • ${dm.formatBytes(blob.size)}`,
                blob,
                filename: outName
              });
            } else {
              const zip = new window.JSZip();
              const base = dm.sanitizeFilename(renameInput?.value.trim() || "converted", "converted");
              for (let i = 0; i < filesState.length; i += 1) {
                const img = await loadImageFile(filesState[i]);
                let w = img.naturalWidth || img.width;
                let h = img.naturalHeight || img.height;
                if (maxW > 0 && w > maxW) {
                  h = Math.round((h * maxW) / w);
                  w = maxW;
                }
                const blob = await renderResizedImage(img, { width: w, height: h, mime, quality });
                zip.file(`${base}-${String(i + 1).padStart(2, "0")}${ext}`, blob);
              }
              const zipBlob = await zip.generateAsync({ type: "blob" });
              const outName = dm.getOutputFilename(renameInput, "converted-images", ".zip");
              dm.setStatus(statusEl, "success", `Converted ${filesState.length} images into ${outName}.`);
              dm.showResult(resultEl, {
                title: "Batch Conversion Ready",
                summary: `${filesState.length} images • ${dm.formatBytes(zipBlob.size)}`,
                blob: zipBlob,
                filename: outName
              });
            }
          } else if (toolId === "compress-image-kb") {
            const targetKb = Math.max(5, Number(document.getElementById("target-kb")?.value || 50));
            const targetBytes = targetKb * 1024;
            const mime = document.getElementById("compress-format")?.value || "image/jpeg";
            const maxW = Number(document.getElementById("compress-max-w")?.value || 0);
            const ext = mime === "image/webp" ? ".webp" : ".jpg";

            dm.setStatus(statusEl, "info", `Compressing image(s) to ≤ ${targetKb} KB...`);
            if (filesState.length === 1) {
              const orig = filesState[0];
              const img = await loadImageFile(orig);
              const blob = await compressToTargetBytes(img, targetBytes, mime, maxW);
              const outName = dm.getOutputFilename(renameInput, "compressed-photo", ext);
              dm.setStatus(statusEl, "success", `Compressed ${dm.formatBytes(orig.size)} → ${dm.formatBytes(blob.size)}.`);
              dm.showResult(resultEl, {
                title: "Image Compressed",
                summary: `${dm.formatBytes(orig.size)} → ${dm.formatBytes(blob.size)} (target ≤ ${targetKb} KB)`,
                blob,
                filename: outName
              });
            } else {
              const zip = new window.JSZip();
              const base = dm.sanitizeFilename(renameInput?.value.trim() || "compressed", "compressed");
              for (let i = 0; i < filesState.length; i += 1) {
                const img = await loadImageFile(filesState[i]);
                const blob = await compressToTargetBytes(img, targetBytes, mime, maxW);
                zip.file(`${base}-${String(i + 1).padStart(2, "0")}${ext}`, blob);
              }
              const zipBlob = await zip.generateAsync({ type: "blob" });
              const outName = dm.getOutputFilename(renameInput, "compressed-images", ".zip");
              dm.setStatus(statusEl, "success", `Compressed ${filesState.length} images into ${outName}.`);
              dm.showResult(resultEl, {
                title: "Batch Compression Complete",
                summary: `${filesState.length} images • ${dm.formatBytes(zipBlob.size)}`,
                blob: zipBlob,
                filename: outName
              });
            }
          } else if (toolId === "batch-rename") {
            dm.setStatus(statusEl, "info", `Renaming and zipping ${filesState.length} file(s)...`);
            const zip = new window.JSZip();
            for (let i = 0; i < filesState.length; i += 1) {
              zip.file(getBatchNewName(filesState[i].name, i), await filesState[i].arrayBuffer());
            }
            const zipBlob = await zip.generateAsync({ type: "blob" });
            const outName = dm.getOutputFilename(renameInput, "renamed-files", ".zip");
            dm.setStatus(statusEl, "success", `Renamed ${filesState.length} files cleanly into ${outName}.`);
            dm.showResult(resultEl, {
              title: "Batch Rename ZIP Ready",
              summary: `${filesState.length} renamed files • ${dm.formatBytes(zipBlob.size)}`,
              blob: zipBlob,
              filename: outName
            });
          }
        } catch (err) {
          dm.setStatus(statusEl, "error", err.message || "Error processing image(s).");
        } finally {
          actionBtn.disabled = false;
        }
      });
    }
  });
})();
