// Skill Shelf in the browser: reads the search box and the filters, asks the API for one page of
// courses and draws them. The address bar always holds the current search, so a refresh or a shared
// link shows the same list.
import { debounce, pageNumbers } from './helpers.mjs';

const DEBOUNCE_MS = 300;
const $ = (selector) => document.querySelector(selector);
const searchBox = $('#search');
const grid = $('#grid');
const results = $('#results');
const number = new Intl.NumberFormat('en-IN');

// What is on screen. readUrl() fills it from the address bar when the page opens.
const state = { search: '', categories: [], level: '', sort: 'relevance', page: 1 };
let controller;              // TODO 5: the AbortController of the request on its way, if there is one
let focusResults = false;    // after a page button, move the keyboard focus to the results

// ------------------------------------------------------------------ the address bar (done)
// ?search=sql&category=AI,Analytics&page=2 -> the state.
function readUrl() {
  const params = new URLSearchParams(location.search);
  state.search = (params.get('search') || '').trim().replace(/\s+/g, ' ');
  state.categories = (params.get('category') || '').split(',').filter(Boolean);
  state.level = params.get('level') || '';
  state.sort = params.get('sort') || 'relevance';
  state.page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
}

// The state -> 'search=sql&category=AI,Analytics&page=2'. Values that are the default are left out,
// so links stay short; with nothing chosen it is ''. Commas stay commas, so links stay readable.
function queryString() {
  const params = new URLSearchParams();
  if (state.search) params.set('search', state.search);
  if (state.categories.length) params.set('category', state.categories.join(','));
  if (state.level) params.set('level', state.level);
  if (state.sort !== 'relevance') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', state.page);
  return params.toString().replaceAll('%2C', ',');
}

// Put the state into the search box, the checkboxes, the level and the sort.
function showState() {
  searchBox.value = state.search;
  for (const box of document.querySelectorAll('#categories input')) {
    box.checked = state.categories.includes(box.value);
  }
  for (const radio of document.querySelectorAll('#levels input')) radio.checked = radio.value === state.level;
  const sort = $('#sort');
  sort.value = state.sort;
  if (sort.value !== state.sort) {          // a sort this page does not know, from an old or edited link
    state.sort = 'relevance';
    sort.value = 'relevance';
  }
}

// ------------------------------------------------------------------ drawing (done)
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The search words, split the same way the server splits them.
function searchWords() {
  return [...new Set(state.search.toLowerCase().split(/\s+/).filter(Boolean))];
}

// Text with every search word wrapped in <mark>. It builds text and <mark> elements, never HTML from
// a string, so nothing in a course's text can add HTML to the page.
function highlight(text, words) {
  const lower = text.toLowerCase();
  const hits = [];
  for (const word of words) {
    for (let i = lower.indexOf(word); i !== -1; i = lower.indexOf(word, i + word.length)) {
      hits.push([i, i + word.length]);
    }
  }
  hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const parts = [];
  let at = 0;
  for (const [start, end] of hits) {
    if (end <= at) continue;                          // inside a word that is already marked
    if (start > at) parts.push(text.slice(at, start));
    parts.push(el('mark', '', text.slice(Math.max(start, at), end)));
    at = end;
  }
  parts.push(text.slice(at));
  return parts;
}

// 175 -> '2 h 55 min', 40 -> '40 min', 120 -> '2 h'
function duration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function card(course, words) {
  const li = el('li', 'card');
  li.dataset.category = course.category;

  const top = el('div', 'card-top');
  const rating = el('span', 'rating');
  if (course.rating === null) {
    rating.classList.add('new');
    rating.textContent = 'New';
  } else {
    const star = el('span', 'star', '★');
    star.setAttribute('aria-hidden', 'true');
    const reviews = el('span', 'reviews', `(${number.format(course.reviews)}`);
    reviews.append(el('span', 'visually-hidden', ' reviews'), ')');
    rating.append(star, ` ${course.rating.toFixed(1)} `, reviews);
  }
  top.append(el('span', 'category', course.category), rating);

  const title = el('h3', 'card-title');
  title.append(...highlight(course.title, words));
  const author = el('p', 'author');
  author.append('by ', ...highlight(course.author, words));
  const blurb = el('p', 'blurb');
  blurb.append(...highlight(course.summary, words));

  const tags = el('ul', 'tags');
  tags.setAttribute('aria-label', 'Topics');
  for (const tag of course.tags) {
    const item = el('li');
    item.append(...highlight(tag, words));
    tags.append(item);
  }

  const foot = el('p', 'card-foot');
  const level = el('span', 'level');
  level.dataset.level = course.level;
  const meter = el('span', 'meter');
  meter.setAttribute('aria-hidden', 'true');
  meter.append(el('i'), el('i'), el('i'));
  level.append(meter, course.level);
  foot.append(level, el('span', 'facts', `${course.format} · ${duration(course.durationMinutes)}`));

  li.append(top, title, author, blurb, tags, foot);
  return li;
}

// A grey stand-in for a card, shown while the first results load.
function skeleton() {
  const li = el('li', 'card skeleton');
  li.setAttribute('aria-hidden', 'true');
  for (const width of [34, 92, 58, 100, 96, 70, 44]) {
    const bone = el('span', 'bone');
    bone.style.width = `${width}%`;
    li.append(bone);
  }
  return li;
}

// One checkbox for each category, from GET /api/categories.
function drawCategories(list) {
  $('#categories').replaceChildren(...list.map(({ name, total }) => {
    const label = el('label', 'check');
    label.dataset.category = name;
    const box = el('input');
    box.type = 'checkbox';
    box.value = name;
    const dot = el('span', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    label.append(box, dot, el('span', 'name', name), el('span', 'count', number.format(total)));
    return label;
  }));
}

// The number beside each checkbox: how many courses match the search and the level in that category.
function showCounts(counts) {
  for (const label of document.querySelectorAll('#categories .check')) {
    const n = counts?.[label.dataset.category] ?? 0;
    label.querySelector('.count').textContent = number.format(n);
    label.classList.toggle('none', n === 0);
  }
}

function renderPager(data) {
  const pager = $('#pager');
  pager.hidden = !(data.totalPages > 1);
  if (pager.hidden) return;
  const button = (text, page, label, disabled = false) => {
    const b = el('button', 'page', text);
    b.type = 'button';
    b.dataset.page = page;
    b.setAttribute('aria-label', label);
    b.disabled = disabled;
    return b;
  };
  const items = [button('‹ Previous', data.page - 1, 'Previous page', data.page <= 1)];
  for (const n of pageNumbers(data.page, data.totalPages)) {
    if (n === 'gap') {
      const gap = el('span', 'gap', '…');
      gap.setAttribute('aria-hidden', 'true');
      items.push(gap);
    } else {
      const b = button(String(n), n, `Page ${n}`);
      if (n === data.page) b.setAttribute('aria-current', 'page');
      items.push(b);
    }
  }
  // On a phone the numbers are hidden and this line shows instead: "Page 2 of 21".
  items.push(el('span', 'where', `Page ${data.page} of ${data.totalPages}`));
  items.push(button('Next ›', data.page + 1, 'Next page', data.page >= data.totalPages));
  items[0].classList.add('step');
  items.at(-1).classList.add('step');
  pager.replaceChildren(...items);
}

// Loading states. The first time: grey stand-in cards. After that, the old cards stay, dimmed, with a
// bar moving along the top, so the page does not jump while you type.
function showLoading() {
  results.setAttribute('aria-busy', 'true');
  $('#spinner').hidden = false;
  $('#error').hidden = true;
  if (grid.children.length) {
    results.classList.add('is-loading');
  } else {
    $('#empty').hidden = true;
    grid.replaceChildren(...Array.from({ length: 6 }, skeleton));
  }
}

function doneLoading() {
  results.setAttribute('aria-busy', 'false');
  results.classList.remove('is-loading');
  $('#spinner').hidden = true;
}

function showError(message) {
  doneLoading();
  grid.replaceChildren();
  $('#pager').hidden = true;
  $('#empty').hidden = true;
  $('#error-text').textContent = message;
  $('#error').hidden = false;
  $('#summary').textContent = 'The courses did not load.';
}

// Draw one answer from GET /api/courses.
function render(data) {
  // A page past the end (an old link, or fewer results than before): show the last page instead.
  if (data.items.length === 0 && data.totalPages >= 1 && state.page > data.totalPages) {
    state.page = data.totalPages;
    load();
    return;
  }
  doneLoading();
  const words = searchWords();
  grid.replaceChildren(...data.items.map((course) => card(course, words)));
  showCounts(data.counts);
  renderPager(data);
  $('#empty').hidden = data.total > 0;
  $('#error').hidden = true;

  const summary = $('#summary');
  const what = state.search ? ` for “${state.search}”` : '';
  if (data.total === 0) {
    summary.textContent = `0 courses${what}`;
  } else {
    const from = (data.page - 1) * data.limit + 1;
    const to = from + data.items.length - 1;
    const shown = from === to ? `${from}` : `${from}–${to}`;
    summary.textContent = `${shown} of ${number.format(data.total)} courses${what}`;
  }
  if (focusResults) {
    focusResults = false;
    summary.focus({ preventScroll: true });
  }
}

async function load() {
  controller?.abort();
  controller = new AbortController();

  const query = queryString();
  const address = query ? `?${query}` : location.pathname;

  history.replaceState(null, '', address);

  showLoading();

  try {
    const res = await fetch(`/api/courses?${query}`, {
      signal: controller.signal
    });

    const data = await res.json();

    if (!res.ok) {
      showError(data.error || 'Something went wrong.');
      return;
    }

    render(data);
  } catch (error) {
    if (error.name === 'AbortError') return;
    showError('Could not reach the server. Check your connection and try again.');
  }
}

// ------------------------------------------------------------------ events (done)
// Search with the words in the box now. Extra spaces are not a change, so 'sql ' does not ask again.
function searchNow() {
  const search = searchBox.value.trim().replace(/\s+/g, ' ');
  if (search === state.search) return;
  state.search = search;
  state.page = 1;
  load();
}

const searchSoon = debounce(searchNow, DEBOUNCE_MS);   // TODO 4 makes this wait for a pause in typing
searchBox.addEventListener('input', () => searchSoon());
$('#search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  searchNow();                                         // Enter searches at once
});

$('#categories').addEventListener('change', () => {
  state.categories = [...document.querySelectorAll('#categories input:checked')].map((box) => box.value);
  state.page = 1;
  load();
});

$('#levels').addEventListener('change', (event) => {
  state.level = event.target.value;
  state.page = 1;
  load();
});

$('#sort').addEventListener('change', (event) => {
  state.sort = event.target.value;
  state.page = 1;
  load();
});

$('#pager').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-page]');
  if (!button || button.disabled) return;
  state.page = Number(button.dataset.page);
  focusResults = true;
  load();
  if (results.getBoundingClientRect().top < 0) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    results.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  }
});

function clearFilters() {
  Object.assign(state, { search: '', categories: [], level: '', page: 1 });
  showState();
  load();
}
$('#clear').addEventListener('click', clearFilters);
$('#empty-clear').addEventListener('click', () => {
  clearFilters();
  searchBox.focus();
});
$('#retry').addEventListener('click', () => load());

// ------------------------------------------------------------------ start (done)
async function start() {
  readUrl();
  try {
    const res = await fetch('/api/categories');
    if (res.ok) drawCategories(await res.json());
  } catch {
    // The courses can still load; only the category list stays empty.
  }
  showState();
  load();
}

start();
