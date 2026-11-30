import test from 'node:test';
import assert from 'node:assert/strict';
import postcss from 'postcss';
import { scopeCss, minifyCss } from '../src/css-processor.mjs';

test('scopes Tailwind Preflight rules without leaking global selectors', async () => {
  const input = `
*,::backdrop,:after,:before{--tw-border-spacing-x:0;box-sizing:border-box}
:host,html{line-height:1.5;font-family:sans-serif}
body{margin:0}
h1,h2,h3{font-size:inherit;font-weight:inherit}
a{color:inherit;text-decoration:inherit}
ul,ol{list-style:none;margin:0;padding:0}
button,input{padding:0;margin:0}
img,video{max-width:100%;height:auto}
#lp-root .lp-flex{display:flex}
.lp-container{width:100%}
`;

  const scoped = await scopeCss(input, { sourceScopeId: 'lp-root', targetScopeId: 'lp-root' });
  const ast = postcss.parse(scoped);

  ast.walkRules((rule) => {
    const selectors = rule.selector.split(',').map((s) => s.trim());
    for (const sel of selectors) {
      assert.ok(
        sel.startsWith('#lp-root'),
        `Expected every selector to start with #lp-root, but got: "${sel}"`
      );
      assert.ok(
        !sel.includes('#lp-root #lp-root'),
        `Selector should not double-prefix #lp-root: "${sel}"`
      );
    }
  });

  // Verify * applies to both #lp-root and #lp-root *
  assert.match(scoped, /#lp-root\s*\*/);
  assert.match(scoped, /#lp-root\s*,\s*#lp-root\s*:after|#lp-root\s*\{|#lp-root,/);
  assert.match(scoped, /#lp-root\s+\.lp-container/);
});

test('strips Vue [data-v-*] selectors and scopes custom component styles', async () => {
  const input = `
summary[data-v-e5bd7280]::-webkit-details-marker { display: none; }
.animate-marquee[data-v-39e8a0be]:hover { animation-play-state: paused; }
@keyframes marquee-39e8a0be { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
@media (min-width: 768px) {
  .hero-title { font-size: 3rem; }
  #lp-root .md\\:lp-flex { display: flex; }
}
`;

  const scoped = await scopeCss(input, { sourceScopeId: 'lp-root', targetScopeId: 'custom-event' });

  assert.doesNotMatch(scoped, /data-v-/);
  assert.match(scoped, /#custom-event summary::-webkit-details-marker/);
  assert.match(scoped, /#custom-event \.animate-marquee:hover/);
  // Keyframes must remain verbatim (0% and 100% NOT prefixed)
  assert.match(scoped, /@keyframes marquee-39e8a0be\s*\{\s*0%\s*\{/);
  assert.doesNotMatch(scoped, /#custom-event 0%/);
  // Media queries recurse and re-target #lp-root → #custom-event
  assert.match(scoped, /#custom-event \.hero-title/);
  assert.match(scoped, /#custom-event \.md\\:lp-flex/);
});

test('hoists @import rules to the top and minifies CSS safely without breaking calc() or media queries', async () => {
  const input = `
.card { width: calc(100% - 2rem); }
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap');
@media (min-width: 640px) { .card { padding: 1rem; } }
`;

  const scoped = await scopeCss(input, { sourceScopeId: 'lp-root', targetScopeId: 'lp-root' });
  assert.ok(scoped.trimStart().startsWith('@import'));

  const minified = await minifyCss(scoped);
  assert.match(minified, /calc\(100%\s*-\s*2rem\)/);
  assert.match(minified, /@media\s*\(min-width:\s*640px\)/);
});
