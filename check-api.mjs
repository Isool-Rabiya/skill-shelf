// check-api.mjs: tests your API from the outside, the way a browser or a reviewer would.
//
//   node check-api.mjs                                   checks http://localhost:3000
//   node check-api.mjs https://your-app.onrender.com      checks your live app
//
// It needs Node.js 20 or newer and no packages. Each line says PASS or FAIL, and a FAIL says what
// came back instead. It sends real requests, so it adds test data (and removes it where your API
// lets it). You do not need to change this file.

const BASE = (process.argv[2] || 'http://localhost:3000').replace(/\/+$/, '');
const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`  PASS  ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function needs(value, what) {
  if (value === undefined || value === null) throw new Error(`skipped: ${what} did not work, so this cannot be tested yet`);
  return value;
}

// Send one request. body: an object (sent as JSON), a string (sent as it is) or undefined.
async function call(method, path, body, headers = {}) {
  const options = { method, headers: { ...headers }, redirect: 'manual', signal: AbortSignal.timeout(20000) };
  if (body !== undefined) {
    options.headers['Content-Type'] = options.headers['Content-Type'] || 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(BASE + path, options);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, json, text, headers: res.headers };
}

function said(r) {
  const body = r.text.length > 160 ? `${r.text.slice(0, 160)}...` : r.text;
  return `answered ${r.status}${body ? `: ${body}` : ''}`;
}

async function reachable() {
  try {
    await fetch(`${BASE}/`, { signal: AbortSignal.timeout(90000) });
    return true;
  } catch {
    console.log(`Could not reach ${BASE}`);
    console.log('Start your server first (npm run dev in the starter folder), then run this again.');
    console.log('For a live app, check the address. A sleeping free server can take a minute to wake up.');
    return false;
  }
}

// ---------------------------------------------------------------- the checks for this task
// The checks for Task 7: Skill Shelf. First they read the whole catalogue through your own API, page
// by page, then they compare each answer with what that catalogue says it should be.

const wordsOf = (search) => [...new Set(search.toLowerCase().split(/\s+/).filter(Boolean))];
const textOf = (c) => [c.title, c.summary, c.author, c.category, ...c.tags].join(' ').toLowerCase();
const matches = (c, search) => wordsOf(search).every((w) => textOf(c).includes(w));
const score = (c, search) => wordsOf(search).reduce((sum, w) => sum + (c.title.toLowerCase().includes(w) ? 2
  : textOf(c).includes(w) ? 1 : 0), 0);
const byRating = (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.reviews - a.reviews;
const ORDERS = {
  rating: byRating,
  newest: (a, b) => b.publishedAt.localeCompare(a.publishedAt),
  shortest: (a, b) => a.durationMinutes - b.durationMinutes,
};
const sorted = (list, compare) => list.toSorted((a, b) => compare(a, b) || a.id - b.id);
const ids = (list) => list.map((c) => c.id).join(',');

let categories;   // [{ name, total }] from GET /api/categories
let catalogue;    // every course, read page by page

// One page of courses. params is an object such as { search: 'sql', page: 2 }.
async function page(params = {}) {
  const query = new URLSearchParams(params).toString();
  const r = await call('GET', `/api/courses${query ? `?${query}` : ''}`);
  expect(r.status === 200, `GET /api/courses?${query} ${said(r)}`);
  expect(Array.isArray(r.json?.items), `GET /api/courses?${query} did not answer { "items": [...] }`);
  return r.json;
}

// Every course that matches params, in your API's order: pages 1, 2, 3 ... with 48 on a page.
async function everything(params = {}) {
  const all = [];
  for (let n = 1; n <= 30; n += 1) {
    const data = await page({ ...params, limit: 48, page: n });
    all.push(...data.items);
    if (!(n < data.totalPages)) break;
  }
  return all;
}

function sameOrder(got, want, what) {
  expect(got.length === want.length, `${what}: got ${got.length} courses, expected ${want.length}`);
  const at = want.findIndex((c, i) => got[i].id !== c.id);
  expect(at === -1, `${what}: place ${at + 1} should be course ${want[at]?.id}, got course ${got[at]?.id}`);
}

const totalOf = () => needs(categories, 'GET /api/categories').reduce((sum, c) => sum + c.total, 0);
const courses = () => needs(catalogue, 'paging through every page');

async function run() {
  await check('GET / answers with the page', async () => {
    const r = await call('GET', '/');
    expect(r.status === 200, `GET / ${said(r)}`);
    expect(/<html/i.test(r.text), 'GET / did not answer with an HTML page');
  });

  await check('GET /api/categories lists every category with its number of courses', async () => {
    const r = await call('GET', '/api/categories');
    expect(r.status === 200 && Array.isArray(r.json), `GET /api/categories ${said(r)}`);
    expect(r.json.length >= 2 && r.json.every((c) => typeof c.name === 'string' && Number.isInteger(c.total)),
      'expected a list of { "name", "total" }');
    categories = r.json;
  });

  await check('GET /api/courses answers page 1: 12 courses, total and totalPages', async () => {
    const total = totalOf();
    const data = await page();
    expect(data.items.length === 12, `expected 12 courses, got ${data.items.length}`);
    expect(data.page === 1 && data.limit === 12, `expected page 1 and limit 12, got ${data.page} and ${data.limit}`);
    expect(data.total === total, `expected total ${total} (every course), got ${data.total}`);
    expect(data.totalPages === Math.ceil(total / 12),
      `expected totalPages ${Math.ceil(total / 12)} (${total} courses, 12 a page), got ${data.totalPages}`);
  });

  await check('page and limit cut out the right part of the list', async () => {
    const ten = await page({ limit: 10 });
    const first = await page({ limit: 5, page: 1 });
    const second = await page({ limit: 5, page: 2 });
    expect(first.items.length === 5 && second.items.length === 5,
      `limit=5 gave ${first.items.length} and ${second.items.length} courses`);
    expect(second.page === 2 && second.limit === 5, `page=2&limit=5 answered page ${second.page}, limit ${second.limit}`);
    expect(ids([...first.items, ...second.items]) === ids(ten.items),
      'pages 1 and 2 of 5 should be the first 10 courses, in the same order');
  });

  await check('Paging through every page gives each course exactly once', async () => {
    const total = totalOf();
    const list = await everything();
    const unique = new Set(list.map((c) => c.id));
    expect(unique.size === list.length, `${list.length - unique.size} course(s) came back on two pages`);
    expect(list.length === total, `all the pages together gave ${list.length} courses, expected ${total}`);
    catalogue = list;
  });

  await check('search finds words in the title, summary, teacher and tags, in any case', async () => {
    const list = courses();
    const teacher = list[0].author.split(' ').at(-1);
    for (const search of ['SQL', ' figma ', teacher, 'python']) {
      const found = await everything({ search });
      const want = list.filter((c) => matches(c, search));
      expect(found.every((c) => matches(c, search)), `search=${search.trim()} gave a course without that word`);
      expect(found.length === want.length, `search=${search.trim()} found ${found.length}, expected ${want.length}`);
    }
  });

  await check('Every search word must match, in any order', async () => {
    const list = courses();
    for (const search of ['sql joins', 'JOINS sql', 'cloud security']) {
      const found = await everything({ search });
      const want = list.filter((c) => matches(c, search));
      expect(found.length === want.length && found.every((c) => matches(c, search)),
        `search=${search} found ${found.length}, expected ${want.length} (courses with every word)`);
    }
  });

  await check('Search words are text, not patterns: .* and c++ work', async () => {
    const list = courses();
    for (const search of ['.*', 'c++', '(', '[a-z]']) {
      const data = await page({ search });
      const want = list.filter((c) => matches(c, search)).length;
      expect(data.total === want, `search=${search} found ${data.total}, expected ${want}`);
    }
  });

  await check('category filters, and two categories show the courses of both', async () => {
    const [a, b] = needs(categories, 'GET /api/categories');
    const one = await everything({ category: a.name });
    expect(one.length === a.total && one.every((c) => c.category === a.name),
      `category=${a.name} gave ${one.length} courses, expected its ${a.total}`);
    const two = await page({ category: `${a.name},${b.name}` });
    expect(two.total === a.total + b.total,
      `category=${a.name},${b.name} gave ${two.total}, expected ${a.total + b.total} (both)`);
  });

  await check('level works together with search and category', async () => {
    const list = courses();
    const [a, b] = categories;
    const found = await everything({ search: 'data', category: `${a.name},${b.name}`, level: 'Beginner' });
    const want = list.filter((c) => matches(c, 'data') && [a.name, b.name].includes(c.category)
      && c.level === 'Beginner');
    expect(found.length === want.length && found.every((c) => c.level === 'Beginner'),
      `search=data, two categories and level=Beginner found ${found.length}, expected ${want.length}`);
  });

  await check('sort=rating, newest and shortest: the documented order, ties by id', async () => {
    const list = courses();
    for (const [sort, compare] of Object.entries(ORDERS)) {
      sameOrder(await everything({ sort }), sorted(list, compare), `sort=${sort}`);
    }
  });

  await check('Best match: title words count double, then the rating order', async () => {
    const list = courses();
    const want = sorted(list.filter((c) => matches(c, 'data')),
      (a, b) => score(b, 'data') - score(a, 'data') || byRating(a, b));
    sameOrder(await everything({ search: 'data' }), want, 'search=data');
    sameOrder(await everything({ search: 'data', sort: 'relevance' }), want, 'search=data&sort=relevance');
  });

  await check('counts follow the search and level, not the ticked categories', async () => {
    const list = courses();
    const [a] = categories;
    const data = await page({ search: 'data', category: a.name, level: 'Beginner' });
    for (const { name } of categories) {
      const want = list.filter((c) => c.category === name && c.level === 'Beginner' && matches(c, 'data')).length;
      expect(data.counts?.[name] === want, `counts.${name} is ${data.counts?.[name]}, expected ${want}`);
    }
  });

  await check('A page past the end answers 200 with no courses', async () => {
    const total = totalOf();
    const data = await page({ page: 999 });
    expect(data.items.length === 0, `page=999 gave ${data.items.length} courses, expected none`);
    expect(data.page === 999 && data.total === total,
      `expected page 999 and total ${total}, got ${data.page} and ${data.total}`);
  });

  await check('page and limit that are not allowed answer 400', async () => {
    for (const query of ['page=0', 'page=-1', 'page=1.5', 'page=two', 'limit=0', 'limit=49', 'limit=all']) {
      const r = await call('GET', `/api/courses?${query}`);
      expect(r.status === 400 && typeof r.json?.error === 'string', `${query} answered ${r.status}, expected 400`);
    }
  });

  await check('Unknown category, level or sort, or a too-long search: 400', async () => {
    for (const query of ['category=Cooking', 'category=AI,Cooking', 'level=Expert', 'sort=price',
      `search=${'a'.repeat(101)}`]) {
      const r = await call('GET', `/api/courses?${query}`);
      expect(r.status === 400 && typeof r.json?.error === 'string',
        `${query.slice(0, 30)} answered ${r.status}, expected 400 and an error`);
    }
  });

  await check('An unknown API address answers 404 with JSON', async () => {
    const r = await call('GET', '/api/nothing-here');
    expect(r.status === 404 && typeof r.json?.error === 'string', `GET /api/nothing-here ${said(r)}`);
  });
}

// ---------------------------------------------------------------- run them
if (await reachable()) {
  console.log(`Checking ${BASE}\n`);
  await run();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed} of ${results.length} checks passed.`);
  if (passed === results.length) {
    console.log('Your API does everything the checker tests. Now work through the test plan in the guide.');
  }
  process.exitCode = passed === results.length ? 0 : 1;
} else {
  process.exitCode = 2;
}
