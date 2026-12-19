// Two helpers for the page that do not touch the page itself, so "npm test" can check them without a
// browser (see test/helpers.test.mjs). app.js imports them. The .mjs ending tells Node.js that this
// file is a module, as the browser already knows from <script type="module">.

export function debounce(fn, ms) {
  let timer;

  return (...args) => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      fn(...args);
    }, ms);
  };
}


export function pageNumbers(current, total) {
  if (total === 0) return [];

  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  if (current <= 4) {
    return [1, 2, 3, 4, 5, 'gap', total];
  }

  if (current >= total - 3) {
    return [
      1,
      'gap',
      total - 4,
      total - 3,
      total - 2,
      total - 1,
      total,
    ];
  }

  return [
    1,
    'gap',
    current - 1,
    current,
    current + 1,
    'gap',
    total,
  ];
}

