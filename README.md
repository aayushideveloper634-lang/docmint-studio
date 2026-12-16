# DocMint Studio — 18 Free Private Browser PDF, Image & HTML Tools

A lightweight, **$0-server-cost**, 100% browser-based alternative to online PDF converters—featuring zero file uploads, free OCR, exact target-KB compression, any-to-any image conversion, HTML/Markdown to PDF, and built-in custom file renaming.

## Included 18 Working Tools
- **Organize PDF**: Merge PDF, Split & Extract PDF, Organize & Delete Pages (visual thumbnails), Rotate PDF, Crop PDF Margins
- **Convert Files**: PDF to JPG/PNG/WebP, Images to PDF, Any Image Converter (JPG/PNG/WebP/BMP), HTML & Markdown to PDF
- **Optimize & Privacy**: Compress PDF (Target KB), Compress Image to Exact KB (20KB/50KB/100KB/200KB), Clean Metadata & Flatten PDF
- **Edit & Sign**: Add Watermark, Add Page Numbers, Sign PDF (Draw or Type)
- **OCR, Text & Rename**: Free OCR (Scan/Image to Text via Tesseract.js), PDF to Markdown & Text, Batch Rename & ZIP

## 1. Local Preview
```powershell
cd C:\Users\Dell\.gemini\antigravity\scratch\docmint-studio
python -m http.server 8090
```
Open `http://localhost:8090` in your browser.

## 2. Deploy Today to GitHub + Cloudflare (Using Your `aayushideveloper634-lang` Account)
1. Create an empty repository named `docmint-studio` under `aayushideveloper634-lang` on GitHub.
2. Push from PowerShell without touching your office `NG-Aayushi` setup:
   ```powershell
   cd C:\Users\Dell\.gemini\antigravity\scratch\docmint-studio
   git init
   git config user.name "aayushideveloper634-lang"
   git config user.email "<your-personal-github-email>"
   git add .
   git commit -m "Launch DocMint Studio"
   git branch -M main
   git remote add origin https://aayushideveloper634-lang@github.com/aayushideveloper634-lang/docmint-studio.git
   git push -u origin main
   ```
3. In **Cloudflare Dashboard → Workers & Pages → Create**, connect `aayushideveloper634-lang/docmint-studio` (no build command needed, deploy root `.`).

## 3. Connect Your Custom Domain & Update SEO URLs
1. Buy your domain on **Cloudflare Registrar** (or Porkbun/BigRock/GoDaddy).
2. Add it under **Cloudflare → Your Project → Domains → Add → Custom domain**.
3. Replace `https://docmint-studio.workers.dev` across all files with `https://yourdomain.com` via VS Code (`Ctrl + Shift + H`), then `git push`.

## 4. Google Search Console & AdSense
1. Verify your domain in [Google Search Console](https://search.google.com/search-console/) and submit `sitemap.xml` (24 URLs).
2. Connect `contact.html` to a free static form handler (Web3Forms / Formspree).
3. After gaining steady organic visitors, apply for **Google AdSense** and paste approved `<ins class="adsbygoogle">` units into the designated `.ad-container` slots (adding class `is-enabled`).
