// One setting for the overall size of the storefront (approved: 20 % smaller).
// Applied to every storefront stylesheet at build time, so the sources keep their
// original sizes and SCALE = 1 brings them back.
//   • texts of 12 px or more never go below 12 px, smaller ones keep their size;
//   • buttons and fields of 40–56 px never go below 40 px, 32–39 px ones not below 32 px;
//   • hairlines, page-wide widths, codes to scan and admin/receipt pages are left alone.
export const SCALE = 0.8;
const MIN_TEXT = 12;
const SKIP_FILE = /admin\.css|receipt\.css|node_modules/;
const SKIP_RULE = /qr|barcode/i;
const SKIP_PROP = /^(border(-(top|right|bottom|left))?(-width)?|outline.*|box-shadow|text-shadow|letter-spacing|filter|backdrop-filter|transition.*|animation.*|text-(decoration|underline).*|--.*shadow.*)$/;
const TEXT_PROP = /^(font|font-size|--.*(font|text|fs).*)$/;
const BOX_PROP = /^(width|height|min-width|min-height|flex|flex-basis|--ds-field-h)$/;
const round = (n) => Math.round(n * 100) / 100;

function scaleNumber(n, prop) {
  const size = Math.abs(n);
  if (TEXT_PROP.test(prop)) return size < MIN_TEXT ? n : Math.max(MIN_TEXT, round(n * SCALE));
  if (size <= 2 || size >= 1000) return n;
  const scaled = round(n * SCALE);
  if (BOX_PROP.test(prop)) {
    if (n >= 40 && n <= 56) return Math.max(40, scaled);
    if (n >= 32 && n < 40) return Math.max(32, scaled);
  }
  return scaled;
}

export function scaleValue(value, prop) {
  // Line height after « / » in « font: » follows the text size.
  return value.replace(/url\([^)]*\)|(["']).*?\1|(-?(?:\d+\.?\d*|\.\d+))(px|rem|vw)\b/g, (match, quote, number, unit) => {
    if (number === undefined) return match;
    const n = Number(number);
    if (unit === 'vw') return TEXT_PROP.test(prop) ? round(n * SCALE) + 'vw' : match;
    if (unit === 'rem') return scaleNumber(n * 16, prop) / 16 + 'rem';
    return scaleNumber(n, prop) + 'px';
  });
}

export function storefrontScale() {
  return {
    postcssPlugin: 'storefront-scale',
    OnceExit(root) {
      const file = root.source?.input?.file || '';
      if (SCALE === 1 || SKIP_FILE.test(file)) return;
      root.walkDecls((decl) => {
        if (SKIP_PROP.test(decl.prop) || SKIP_RULE.test(decl.parent.selector || '') || decl.parent.name === 'font-face') return;
        decl.value = scaleValue(decl.value, decl.prop);
      });
    },
  };
}
storefrontScale.postcss = true;
