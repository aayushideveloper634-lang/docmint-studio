/* ==========================================================================
   DocMint Studio - Shared UI, Dropzone, Custom File Renamer & Download Helpers
   ========================================================================== */

(function () {
  "use strict";

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, i);
    return `${val.toFixed(i === 0 ? 0 : val < 10 ? 2 : 1)} ${units[i]}`;
  }

  function sanitizeFilename(name, fallback = "docpdfstudio-output") {
    const cleaned = String(name || "")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    return cleaned || fallback;
  }

  function stripExtension(filename) {
    return String(filename || "").replace(/\.[^/.]+$/, "");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function setStatus(bannerEl, type, message) {
    if (!bannerEl) return;
    if (!message) {
      bannerEl.className = "status-banner";
      bannerEl.textContent = "";
      return;
    }
    bannerEl.className = `status-banner is-${type}`;
    bannerEl.textContent = message;
  }

  let activeModalBlob = null;
  let activeModalFilename = "";

  function ensureResultModal() {
    let backdrop = document.getElementById("docmint-result-modal");
    if (backdrop) return backdrop;

    backdrop = document.createElement("div");
    backdrop.id = "docmint-result-modal";
    backdrop.className = "result-modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-labelledby", "dm-modal-title");
    backdrop.innerHTML = `
      <div class="result-modal">
        <button type="button" class="result-modal-close" aria-label="Close popup">✕</button>
        <div class="result-modal-badge" aria-hidden="true">✓</div>
        <h2 id="dm-modal-title">Ready to Download!</h2>
        <p id="dm-modal-summary" class="result-modal-meta"></p>
        <div id="dm-modal-filename" class="result-modal-filepill"></div>
        <div class="result-modal-actions">
          <button type="button" id="dm-modal-download" class="btn-coral" style="width:100%;">Download File</button>
          <button type="button" id="dm-modal-done" class="btn-outline" style="width:100%;">Continue / Edit More</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const close = () => backdrop.classList.remove("is-open");
    backdrop.querySelector(".result-modal-close").addEventListener("click", close);
    backdrop.querySelector("#dm-modal-done").addEventListener("click", close);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdrop.classList.contains("is-open")) close();
    });
    backdrop.querySelector("#dm-modal-download").addEventListener("click", () => {
      if (activeModalBlob && activeModalFilename) {
        downloadBlob(activeModalBlob, activeModalFilename);
      }
    });

    return backdrop;
  }

  function showResult(resultBoxEl, { title, summary, blob, filename, extraUrl, extraLabel }) {
    activeModalBlob = blob;
    activeModalFilename = filename;

    if (resultBoxEl) {
      resultBoxEl.classList.add("is-visible");
      const titleEl = resultBoxEl.querySelector("[data-result-title]");
      const summaryEl = resultBoxEl.querySelector("[data-result-summary]");
      const dlBtn = resultBoxEl.querySelector("[data-result-download]");
      const extraBtn = resultBoxEl.querySelector("[data-result-extra]");

      if (titleEl) titleEl.textContent = title || "Ready to Download!";
      if (summaryEl) summaryEl.textContent = summary || "";

      if (dlBtn) {
        dlBtn.onclick = () => downloadBlob(blob, filename);
        dlBtn.textContent = `Download ${filename}`;
      }

      if (extraBtn) {
        if (extraUrl && extraLabel) {
          extraBtn.style.display = "inline-flex";
          extraBtn.href = extraUrl;
          extraBtn.textContent = extraLabel;
        } else {
          extraBtn.style.display = "none";
        }
      }
    }

    // Pop centered blurred spotlight modal so the user sees the completed file immediately
    const backdrop = ensureResultModal();
    backdrop.querySelector("#dm-modal-title").textContent = title || "Ready to Download!";
    backdrop.querySelector("#dm-modal-summary").textContent = summary || "";
    backdrop.querySelector("#dm-modal-filename").textContent = filename;
    backdrop.querySelector("#dm-modal-download").textContent = `Download ${filename}`;
    backdrop.classList.add("is-open");
    backdrop.querySelector("#dm-modal-download").focus();
  }

  function hideResult(resultBoxEl) {
    if (resultBoxEl) resultBoxEl.classList.remove("is-visible");
    const backdrop = document.getElementById("docmint-result-modal");
    if (backdrop) backdrop.classList.remove("is-open");
  }

  function setupDropzone(dropzoneEl, inputEl, onFiles) {
    if (!dropzoneEl || !inputEl) return;

    dropzoneEl.addEventListener("click", (e) => {
      if (e.target.closest("button") && e.target !== dropzoneEl) {
        inputEl.click();
        return;
      }
      inputEl.click();
    });

    dropzoneEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        inputEl.click();
      }
    });

    ["dragenter", "dragover"].forEach((evt) => {
      dropzoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzoneEl.classList.add("is-dragover");
      });
    });

    ["dragleave", "drop"].forEach((evt) => {
      dropzoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzoneEl.classList.remove("is-dragover");
      });
    });

    dropzoneEl.addEventListener("drop", (e) => {
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) onFiles(files);
    });

    inputEl.addEventListener("change", () => {
      const files = Array.from(inputEl.files || []);
      if (files.length) onFiles(files);
      inputEl.value = "";
    });
  }

  function getOutputFilename(inputEl, defaultBase, extWithDot) {
    const raw = inputEl ? inputEl.value.trim() : "";
    const base = sanitizeFilename(raw || defaultBase, defaultBase);
    const ext = extWithDot.startsWith(".") ? extWithDot : `.${extWithDot}`;
    return base.toLowerCase().endsWith(ext.toLowerCase()) ? base : `${base}${ext}`;
  }

  function suggestOutputName(inputEl, sourceFilename, suffix) {
    if (!inputEl || inputEl.dataset.userEdited === "1") return;
    const base = sanitizeFilename(stripExtension(sourceFilename) + suffix);
    inputEl.value = base;
  }

  function attachRenameTracker(inputEl) {
    if (!inputEl) return;
    inputEl.addEventListener("input", () => {
      inputEl.dataset.userEdited = inputEl.value.trim() ? "1" : "";
    });
  }

  function ensurePdfJsWorker() {
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
    }
  }

  function initSharedUI() {
    const menuBtn = document.querySelector(".menu-toggle");
    const nav = document.querySelector(".main-nav");
    if (menuBtn && nav) {
      menuBtn.addEventListener("click", () => {
        const expanded = menuBtn.getAttribute("aria-expanded") === "true";
        menuBtn.setAttribute("aria-expanded", expanded ? "false" : "true");
        nav.classList.toggle("is-open", !expanded);
      });
    }

    // Mega-menu dropdown toggle for click/touch + Esc key support
    document.querySelectorAll(".nav-dropdown").forEach((dd) => {
      const trigger = dd.querySelector(".nav-dropdown-trigger");
      if (!trigger) return;
      trigger.addEventListener("click", (e) => {
        e.preventDefault();
        const isOpen = dd.classList.toggle("is-open");
        trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
      });
      document.addEventListener("click", (e) => {
        if (!dd.contains(e.target)) {
          dd.classList.remove("is-open");
          trigger.setAttribute("aria-expanded", "false");
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          dd.classList.remove("is-open");
          trigger.setAttribute("aria-expanded", "false");
        }
      });
    });

    const backTop = document.getElementById("back-to-top");
    if (backTop) {
      const toggleTop = () => backTop.classList.toggle("is-visible", window.scrollY > 300);
      window.addEventListener("scroll", toggleTop, { passive: true });
      toggleTop();
      backTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
    }

    const contactForm = document.getElementById("contact-form");
    if (contactForm) {
      const statusEl = document.getElementById("contact-form-status");
      contactForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const name = contactForm.querySelector("#contact-name").value.trim();
        const email = contactForm.querySelector("#contact-email").value.trim();
        const msg = contactForm.querySelector("#contact-message").value.trim();
        const keyInput = contactForm.querySelector('input[name="access_key"]');
        const accessKey = keyInput ? keyInput.value.trim() : "";

        statusEl.className = "form-status";
        if (!name || !email || !msg) {
          statusEl.classList.add("is-error");
          statusEl.textContent = "Please fill in your name, email address, and message.";
          return;
        }

        if (!accessKey || accessKey === "PASTE_YOUR_WEB3FORMS_ACCESS_KEY_HERE") {
          statusEl.classList.add("is-success");
          statusEl.textContent =
            "Form validated locally! Paste your Web3Forms Access Key into contact.html (see the access_key line) to deliver real emails.";
          contactForm.reset();
          return;
        }

        const submitBtn = contactForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const resp = await fetch("https://api.web3forms.com/submit", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
              access_key: accessKey,
              subject: "New message from DocPdfStudio Contact",
              name,
              email,
              message: msg
            })
          });
          const data = await resp.json();
          if (resp.ok && data.success) {
            statusEl.classList.add("is-success");
            statusEl.textContent = "Thank you! Your message has been sent successfully.";
            contactForm.reset();
          } else {
            throw new Error(data.message || "Submission failed.");
          }
        } catch (err) {
          statusEl.classList.add("is-error");
          statusEl.textContent = err.message || "Could not send message. Please try again.";
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
    // Automatically compact dropzone once files are added so file queue & action controls stay above the fold
    const dropzone = document.getElementById("dropzone");
    const fileQueue = document.getElementById("file-queue");
    if (dropzone && fileQueue && window.MutationObserver) {
      const syncCompact = () => {
        dropzone.classList.toggle("is-compact", fileQueue.children.length > 0);
      };
      new MutationObserver(syncCompact).observe(fileQueue, { childList: true });
      syncCompact();
    }
  }

  window.DocMint = {
    formatBytes,
    sanitizeFilename,
    stripExtension,
    downloadBlob,
    setStatus,
    showResult,
    hideResult,
    setupDropzone,
    getOutputFilename,
    suggestOutputName,
    attachRenameTracker,
    ensurePdfJsWorker
  };

  document.addEventListener("DOMContentLoaded", initSharedUI);
})();
