const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio'); // 需先執行 npm install cheerio

// 1. 取得命令列輸入的檔案路徑
const inputPath = process.argv[2];

if (!inputPath) {
  console.error('❌ 請輸入 HTML 檔案路徑！');
  console.error('用法範例: node build-latex-doc.js ./docs/my-notes/index.html');
  process.exit(1);
}

const resolvedInput = path.resolve(inputPath);
if (!fs.existsSync(resolvedInput)) {
  console.error(`❌ 找不到檔案: ${resolvedInput}`);
  process.exit(1);
}

// 2. 解析路徑與檔名（產出檔案會放在同一層資料夾）
const dir = path.dirname(resolvedInput);
const baseName = path.basename(resolvedInput, path.extname(resolvedInput)); // 例如 'index'
const cleanHtmlName = `${baseName}-clean.html`;
const cleanHtmlPath = path.join(dir, cleanHtmlName);
const mdxPath = path.join(dir, `${baseName}.mdx`);

const rawHtml = fs.readFileSync(resolvedInput, 'utf8');
const $ = cheerio.load(rawHtml);

// 3. 自動抓取文章標題（優先抓取 h1 大標題，沒有則抓 <title>）
const docTitle =
  $('h1.ltx_title_document').text().replace(/\s+/g, ' ').trim() ||
  $('title').text().replace(/\s+/g, ' ').trim() ||
  baseName;

// 4. 移除 LaTeXML 內建目錄與重複的 h1 大標題
$('nav.ltx_TOC').remove();
$('h1.ltx_title_document').remove();

// 5. 提取右側目錄 (TOC)
const toc = [];
$('section[id]').each((_, sectionEl) => {
  const $section = $(sectionEl);
  const id = $section.attr('id');
  const $title = $section.children('h2.ltx_title, h3.ltx_title').first();

  if ($title.length > 0 && id) {
    const level = parseInt($title.prop('tagName').replace('H', ''), 10);
    const value = $title.text().replace(/\s+/g, ' ').trim();
    toc.push({ value, id, level });
  }
});

// 6. 擷取 <article> 內容並寫入檔案
const cleanHtml = $('article.ltx_document').html() || $('body').html() || '';
fs.writeFileSync(cleanHtmlPath, cleanHtml);

const mdxOutput = `---
title: ${JSON.stringify(docTitle)}
toc_min_heading_level: 2
toc_max_heading_level: 3
---

import '/src/LaTeXML/ar5iv.css';
import '/src/LaTeXML/ar5iv-fonts.css';
import '/src/LaTeXML/custom.css';
import htmlContent from '!!raw-loader!./${cleanHtmlName}';

export const toc = ${JSON.stringify(toc, null, 2)};

<article 
  className="ltx_document" 
  dangerouslySetInnerHTML={{ __html: htmlContent }} 
/>
`;

fs.writeFileSync(mdxPath, mdxOutput);
console.log(`✅ 轉換完成！`);
console.log(`   - 標題: ${docTitle}`);
console.log(`   - 生成 MDX: ${mdxPath}`);
console.log(`   - 生成 HTML: ${cleanHtmlPath}`);
