const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const postcss = require('postcss');
const selectorParser = require('postcss-selector-parser');

function scopeSelectorList(selectorText) {
  return selectorParser((selectors) => {
    selectors.each((selector) => {
      const nodes = selector.nodes;
      const root = nodes[0];
      if (!root) return;

      if (root.type === 'class' && root.value === 'ltx_document') return;

      const isRoot = root.type === 'pseudo' && root.value === ':root';
      const isHtml = root.type === 'tag' && root.value === 'html';
      const isBody = root.type === 'tag' && root.value === 'body';

      if (isRoot || isHtml || isBody) {
        const rootEnd = nodes.findIndex(
          (node, index) => index > 0 && node.type === 'combinator'
        );
        const rootNodes = nodes.slice(0, rootEnd === -1 ? nodes.length : rootEnd);
        const remainder = nodes
          .slice(rootEnd === -1 ? nodes.length : rootEnd)
          .map((node) => node.toString())
          .join('');
        const modifiers = rootNodes
          .slice(1)
          .map((node) => node.toString())
          .join('');

        if (isRoot && modifiers) {
          selector.replaceWith(
            selectorParser().astSync(`html${modifiers} .ltx_document${remainder}`).first
          );
        } else if (isHtml && modifiers) {
          selector.replaceWith(
            selectorParser().astSync(`html${modifiers} .ltx_document${remainder}`).first
          );
        } else {
          selector.replaceWith(
            selectorParser().astSync(`.ltx_document${modifiers}${remainder}`).first
          );
        }
        return;
      }

      selector.prepend(
        ...selectorParser().astSync(`.ltx_document `).first.nodes.map((node) => node.clone())
      );
    });
  }).processSync(selectorText);
}

function scopeCss(css, from) {
  const root = postcss.parse(css, { from });
  root.walkRules((rule) => {
    let parent = rule.parent;
    while (parent && parent.type !== 'root') {
      if (parent.type === 'atrule' && /^(?:-\w+-)?keyframes$/i.test(parent.name)) {
        return;
      }
      parent = parent.parent;
    }

    rule.selector = scopeSelectorList(rule.selector);
  });
  return root.toString();
}

// 0. 自動產生樣式隔離的 scoped-ar5iv.css（適配 ar5iv 的 @layer 與 Docusaurus 深色模式）
function buildScopedCss() {
  const latexDir = path.resolve('src/LaTeXML');
  const scopedCssPath = path.join(latexDir, 'scoped-ar5iv.css');
  const filesToScope = ['ar5iv.css', 'custom.css'];

  if (!fs.existsSync(latexDir)) {
    console.error(`❌ 找不到資料夾: ${latexDir}`);
    process.exit(1);
  }

  const combined = filesToScope
    .map((file) => {
      const fullPath = path.join(latexDir, file);
      if (!fs.existsSync(fullPath)) return '';
      return scopeCss(fs.readFileSync(fullPath, 'utf8'), fullPath);
    })
    .join('\n\n');

  const scopedOutput = `/* 此檔案由 build-latex-doc.js 自動生成，請勿手動修改 */\n${combined}\n`;
  fs.writeFileSync(scopedCssPath, scopedOutput);
  console.log(`🎨 CSS 隔離編譯完成: ${scopedCssPath}`);
}

// 1. 解析命令列參數
const args = process.argv.slice(2);
const isCssOnly = args.includes('--css-only') || args.includes('-c');
const inputPath = args.find((arg) => !arg.startsWith('-'));

// 每次執行都會先更新 CSS；若帶有 --css-only 或 -c 則直接結束
buildScopedCss();

if (isCssOnly) {
  process.exit(0);
}

if (!inputPath) {
  console.error('❌ 請輸入 HTML 檔案路徑，或使用 --css-only 只重新生成 CSS！');
  console.error('用法範例:');
  console.error('  node build-latex-doc.js ./docs/my-notes/index.html');
  console.error('  node build-latex-doc.js --css-only');
  process.exit(1);
}

const resolvedInput = path.resolve(inputPath);
if (!fs.existsSync(resolvedInput)) {
  console.error(`❌ 找不到檔案: ${resolvedInput}`);
  process.exit(1);
}

// 2. 解析路徑與檔名
const dir = path.dirname(resolvedInput);
const baseName = path.basename(resolvedInput, path.extname(resolvedInput));
const cleanHtmlName = `${baseName}-clean.html`;
const cleanHtmlPath = path.join(dir, cleanHtmlName);
const mdxPath = path.join(dir, `${baseName}.mdx`);

const rawHtml = fs.readFileSync(resolvedInput, 'utf8');
const $ = cheerio.load(rawHtml);

// 3. 自動抓取文章標題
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

import '/src/LaTeXML/ar5iv-fonts.css';
import '/src/LaTeXML/scoped-ar5iv.css';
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
