// Shared in-page probe. Collects enough structure to write real selectors
// against, without dumping the whole DOM. Kept in one place so the one-shot
// mapper and the live session snapshotter cannot drift apart.
module.exports.PROBE = `(() => {
  const sel = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const parts = [];
    let node = el;
    for (let depth = 0; node && node.nodeType === 1 && depth < 6; depth++) {
      let part = node.tagName.toLowerCase();
      if (node.id) { parts.unshift(part + '#' + node.id); break; }
      const testid = node.getAttribute('data-testid');
      if (testid) { parts.unshift(part + '[data-testid="' + testid + '"]'); break; }
      const cls = (node.getAttribute('class') || '')
        .split(/\\s+/).filter(c => c && !/^(css-|sc-)/.test(c)).slice(0, 3);
      if (cls.length) part += '.' + cls.join('.');
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };

  const describe = (el) => ({
    selector: sel(el),
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    testid: el.getAttribute('data-testid') || null,
    role: el.getAttribute('role') || null,
    ariaLabel: el.getAttribute('aria-label') || null,
    textLength: (el.innerText || '').length,
    textHead: (el.innerText || '').trim().slice(0, 150),
    rect: (() => { const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y),
               w: Math.round(r.width), h: Math.round(r.height) }; })(),
  });

  const all = Array.from(document.querySelectorAll('*'));
  const mid = window.innerWidth / 2;

  // Anything that reads as an A/B marker, however the app labels it.
  const labelled = all
    .filter(el => {
      const t = (el.innerText || '').trim();
      return t.length < 24 && /^(Model\\s*[AB]|Assistant\\s*[AB]|Option\\s*[AB]|Opsi\\s*[AB]|[AB])$/i.test(t);
    })
    .map(describe);

  // Two large text blocks sitting left and right of centre: the A/B panes.
  const panels = all
    .map(el => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ el, r }) =>
      r.width > 150 && r.height > 120 &&
      (el.innerText || '').length > 60 &&
      el.children.length < 60)
    .map(({ el, r }) => ({ ...describe(el), side: r.x + r.width / 2 < mid ? 'LEFT' : 'RIGHT' }))
    .sort((a, b) => b.textLength - a.textLength)
    .slice(0, 25);

  return {
    url: location.href,
    title: document.title,
    loggedIn: !/Sign up for free/i.test(document.body.innerText || ''),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    bodyTextHead: (document.body.innerText || '').trim().slice(0, 800),
    links: Array.from(new Set(Array.from(document.querySelectorAll('a[href]'))
      .map(a => a.getAttribute('href'))
      .filter(h => h && !/^(https?:\\/\\/(?!arena\\.ai)|mailto:|#)/.test(h)))).slice(0, 60),
    buttons: Array.from(document.querySelectorAll('button'))
      .map(b => (b.innerText || b.getAttribute('aria-label') || '').trim())
      .filter(Boolean).slice(0, 40),
    editables: Array.from(document.querySelectorAll('textarea,input[type=text],[contenteditable=""],[contenteditable=true]'))
      .map(el => ({ tag: el.tagName.toLowerCase(), selector: sel(el),
                    id: el.id || null,
                    editable: el.getAttribute('contenteditable') !== null,
                    placeholder: el.getAttribute('placeholder')
                              || el.getAttribute('data-placeholder') || null })),
    testids: Array.from(new Set(all.map(e => e.getAttribute('data-testid')).filter(Boolean))).slice(0, 60),
    headings: Array.from(document.querySelectorAll('h1,h2,h3'))
      .map(h => h.tagName + ': ' + h.innerText.trim().slice(0, 80)).slice(0, 25),
    labelled,
    panels,
  };
})()`;
