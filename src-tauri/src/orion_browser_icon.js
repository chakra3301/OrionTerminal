// Run in the tab's isolated world. Only return pixels, never a remote URL to Studio.
const candidates = [...document.querySelectorAll('head link[rel~="icon" i], head link[rel~="apple-touch-icon" i], head link[rel~="apple-touch-icon-precomposed" i]')]
  .slice(-8).reverse();
candidates.sort((a, b) => Number(!a.relList.value.toLowerCase().split(/\s+/).includes('icon')) -
  Number(!b.relList.value.toLowerCase().split(/\s+/).includes('icon')));

function readIcon(src) {
  return new Promise(resolve => {
    let url;
    try { url = new URL(src, location.href); } catch { resolve(''); return; }
    if (!(url.protocol === 'data:' && /^data:image\//i.test(src) && src.length <= 65536) &&
        !(url.href.length <= 2048 && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password)) {
      resolve(''); return;
    }
    const image = new Image();
    const finish = value => {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      image.removeAttribute('src');
      resolve(value);
    };
    const timeout = setTimeout(() => finish(''), 1100);
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => finish('');
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 32;
        const width = image.naturalWidth, height = image.naturalHeight;
        if (!width || !height) { finish(''); return; }
        const scale = 32 / Math.max(width, height);
        canvas.getContext('2d').drawImage(image, (32 - width * scale) / 2, (32 - height * scale) / 2, width * scale, height * scale);
        finish(canvas.toDataURL('image/png'));
      } catch { finish(''); }
    };
    image.src = url.href;
  });
}

// Try declared icons in parallel, keeping the document's preference order.
const declared = [...new Set(candidates.map(link => link.getAttribute('href') ? link.href : '').filter(Boolean))].slice(0, 4);
return (await Promise.all(declared.map(readIcon))).find(Boolean) || await readIcon(new URL('/favicon.ico', location.origin).href);
