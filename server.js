// Skill Shelf: find a short course among 250 by searching, ticking categories and choosing a level,
// one page at a time. Start it with "npm run dev", then open http://localhost:3000

const path = require('node:path');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

const COURSES = require('./data/courses.seed.json');                    // 250 made-up courses, read once
const CATEGORIES = [...new Set(COURSES.map((c) => c.category))].sort();  // AI, Analytics, ... Security
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const SORTS = ['relevance', 'rating', 'newest', 'shortest'];
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 48;
const MAX_SEARCH = 100;

// npm run slow (done): every answer from /api/courses waits 0.2 to 1.5 seconds, like a busy server far
// away. Use it to see the loading state, and to test TODO 5: answers can then arrive out of order.
const SLOW = process.argv.includes('--slow');

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));

// ------------------------------------------------------------------ helpers (done)
// Each course's text in lowercase, worked out once when the server starts, so a search does not
// lowercase 250 titles and summaries again on every request.
const TEXT = new Map(COURSES.map((c) => [c.id, {
  title: c.title.toLowerCase(),
  all: [c.title, c.summary, c.author, c.category, ...c.tags].join(' ').toLowerCase(),
}]));

// An error that answers 400 with its message: throw badRequest('...') anywhere in a route.
function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// A missing value and an empty one (?level=) mean the same thing: not given.
function given(value) {
  return value !== undefined && value !== '';
}

// A whole number from the query string: '12' -> 12. Not given: the fallback. Anything else ('1.5',
// 'two', '-1'): null.
function wholeNumber(value, fallback) {
  if (!given(value)) return fallback;
  return /^\d{1,6}$/.test(String(value)) ? Number(value) : null;
}

// The words typed in the search box: lowercase, split at spaces, no repeats.
//   '  SQL joins sql ' -> ['sql', 'joins']
function searchWords(search) {
  return [...new Set(search.toLowerCase().split(/\s+/).filter(Boolean))];
}

// How well a course matches the words: 2 points for each word in its title, 1 for a word that is
// only somewhere else (the summary, the teacher, the category or a tag).
function score(course, words) {
  const text = TEXT.get(course.id);
  return words.reduce((sum, w) => sum + (text.title.includes(w) ? 2 : text.all.includes(w) ? 1 : 0), 0);
}

// How many courses of each category are in a list: { AI: 3, Analytics: 12, Cloud: 0, ... }.
function countByCategory(list) {
  const counts = Object.fromEntries(CATEGORIES.map((name) => [name, 0]));
  for (const course of list) counts[course.category] += 1;
  return counts;
}

function readQuery(q) {
  const search = q.search === undefined ? '' : q.search;

  if (typeof search !== 'string') {
    throw badRequest('Search must be text.');
  }

  const trimmedSearch = search.trim();

  if (trimmedSearch.length > MAX_SEARCH) {
    throw badRequest(`Search must be ${MAX_SEARCH} characters or fewer.`);
  }

  const categoryValue = q.category === undefined ? '' : q.category;
  if (typeof categoryValue !== 'string') {
    throw badRequest('Category must be text.');
  }

  const categories = categoryValue
    ? categoryValue.split(',')
    : [];

  if (categories.some((c) => !CATEGORIES.includes(c))) {
    throw badRequest(`Category must be one or more of: ${CATEGORIES.join(', ')}.`);
  }

  const level = q.level === undefined ? '' : q.level;
  if (typeof level !== 'string' || (level !== '' && !LEVELS.includes(level))) {
    throw badRequest(`Level must be one of: ${LEVELS.join(', ')}.`);
  }

  const sort = q.sort === undefined ? 'relevance' : q.sort;
  if (typeof sort !== 'string' || !SORTS.includes(sort)) {
    throw badRequest(`Sort must be one of: ${SORTS.join(', ')}.`);
  }

  const page = wholeNumber(q.page, 1);
  if (page === null || page < 1) {
    throw badRequest('Page must be a whole number from 1 up.');
  }

  const limit = wholeNumber(q.limit, DEFAULT_LIMIT);
  if (limit === null || limit < 1 || limit > MAX_LIMIT) {
    throw badRequest(`Limit must be from 1 to ${MAX_LIMIT}.`);
  }

  return {
    words: searchWords(trimmedSearch),
    categories,
    level,
    sort,
    page,
    limit,
  };
}

function filterCourses(list, query) {
  return list.filter((course) => {
    const text = TEXT.get(course.id);

    const matchesWords = query.words.every((word) =>
      text.all.includes(word)
    );

    const matchesCategory =
      query.categories.length === 0 ||
      query.categories.includes(course.category);

    const matchesLevel =
      query.level === '' || query.level === course.level;

    return matchesWords && matchesCategory && matchesLevel;
  });
}


function sortCourses(list, query) {
  const ratingOrder = (a, b) => {
    if (a.rating === null && b.rating !== null) return 1;
    if (a.rating !== null && b.rating === null) return -1;

    if (a.rating !== b.rating) {
      return (b.rating ?? 0) - (a.rating ?? 0);
    }

    return b.reviews - a.reviews || a.id - b.id;
  };

  const decorated = list.map((course) => ({
    course,
    points: score(course, query.words),
  }));

  return decorated.toSorted((a, b) => {
    if (query.sort === 'relevance') {
      return (
        b.points - a.points ||
        ratingOrder(a.course, b.course)
      );
    }

    if (query.sort === 'rating') {
      return ratingOrder(a.course, b.course);
    }

    if (query.sort === 'newest') {
      return (
        b.course.publishedAt.localeCompare(a.course.publishedAt) ||
        a.course.id - b.course.id
      );
    }

    if (query.sort === 'shortest') {
      return (
        a.course.durationMinutes - b.course.durationMinutes ||
        a.course.id - b.course.id
      );
    }

    return a.course.id - b.course.id;
  }).map((item) => item.course);
}


function onePage(sorted, query) {
  const total = sorted.length;
  const totalPages = Math.ceil(total / query.limit);
  const start = (query.page - 1) * query.limit;

  const items = sorted.slice(start, start + query.limit);

  return {
    items,
    page: query.page,
    limit: query.limit,
    total,
    totalPages,
  };
}

// ------------------------------------------------------------------ the API
// GET /api/courses?search=sql&category=AI,Analytics&level=Beginner&sort=rating&page=2&limit=12
app.get('/api/courses', async (req, res) => {
  if (SLOW) await new Promise((done) => setTimeout(done, 200 + Math.random() * 1300));
  const query = readQuery(req.query);
  const matches = filterCourses(COURSES, query);
  // The number beside each category's checkbox follows the search and the level, but not the ticked
  // categories: otherwise ticking AI would put 0 beside every other category.
  const counts = countByCategory(filterCourses(COURSES, { ...query, categories: [] }));
  res.json({ ...onePage(sortCourses(matches, query), query), counts });
});

// GET /api/categories: every category with its number of courses, A to Z.
app.get('/api/categories', (req, res) => {
  const counts = countByCategory(COURSES);
  res.json(CATEGORIES.map((name) => ({ name, total: counts[name] })));
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'There is no API route at this address.' });
});

app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
});

app.listen(PORT, () => {
  console.log(`Skill Shelf is running at http://localhost:${PORT}${SLOW ? ' (slow answers: on)' : ''}`);
});
