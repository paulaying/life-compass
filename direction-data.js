(function exposeDirectionData(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.DirectionData = api;
  }
})(typeof window === 'object' ? window : globalThis, function createDirectionData() {
  'use strict';

  const categories = Object.freeze([
    '休息與生活', '攝影與影片', '產品與AI開發', '工程工作與學習', '旅行與戶外', '其他',
  ]);
  const photoLimit = 32000;
  const jpegPrefix = 'data:image/jpeg;base64,';

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        value.startsWith('0000-')) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function isScore(value) {
    return value === null || (Number.isInteger(value) && value >= 0 && value <= 10);
  }

  function isPhoto(value) {
    if (typeof value !== 'string' || value.length > photoLimit || !value.startsWith(jpegPrefix)) {
      return false;
    }
    const encoded = value.slice(jpegPrefix.length);
    return encoded.length % 4 === 0 && /^\/9j[A-Za-z0-9+/]*={0,2}$/.test(encoded);
  }

  function isId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  }

  function fresh(start) {
    if (!isDate(start)) throw new Error('方向練習起始日期無效。');
    return {start, tasks: {}, daily: [], activities: [], dailyAlternates: []};
  }

  function copyTasks(value) {
    if (!isRecord(value)) throw new Error('方向練習任務格式不符。');
    const tasks = {};
    for (const [key, done] of Object.entries(value)) {
      if (!/^[0-3]-[0-2]$/.test(key) || typeof done !== 'boolean') {
        throw new Error('方向練習任務格式不符。');
      }
      tasks[key] = done;
    }
    return tasks;
  }

  function copyDay(entry) {
    if (!isRecord(entry) || !isDate(entry.date)) throw new Error('方向練習紀錄日期無效。');
    const day = {date: entry.date};
    for (const key of ['energy', 'mood', 'interest']) {
      if (!isScore(entry[key])) throw new Error('方向練習每日評分須為 0～10 或留空。');
      day[key] = entry[key];
    }
    for (const key of ['high', 'low', 'note']) {
      if (typeof entry[key] !== 'string') throw new Error('方向練習每日文字紀錄格式不符。');
      day[key] = entry[key];
    }
    for (const key of ['highPhoto', 'lowPhoto']) {
      if (entry[key] === undefined) continue;
      if (!isPhoto(entry[key])) throw new Error('方向練習照片格式不符。');
      day[key] = entry[key];
    }
    return day;
  }

  function copyActivity(entry) {
    if (!isRecord(entry) || !isId(entry.id) || !isDate(entry.date) ||
        typeof entry.name !== 'string' || !entry.name.trim() || !categories.includes(entry.cat) ||
        typeof entry.note !== 'string' || !Array.isArray(entry.scores) || entry.scores.length !== 5 ||
        !Array.from(entry.scores).every(isScore)) {
      throw new Error('方向練習活動格式不符。');
    }
    const {id, name, date, cat, scores, note} = entry;
    const activity = {id, name, date, cat, scores: scores.slice(), note};
    if (entry.sourceId !== undefined) {
      if (!isId(entry.sourceId)) throw new Error('方向練習活動識別碼無效。');
      activity.sourceId = entry.sourceId;
    }
    return activity;
  }

  function dayIndex(state) {
    return {
      dates: new Set(state.daily.map(day => day.date)),
      values: new Set(state.daily.concat(state.dailyAlternates).map(day => JSON.stringify(day))),
    };
  }

  function addDay(state, index, day, alternate = false) {
    const identity = JSON.stringify(day);
    if (index.values.has(identity)) return 'duplicate';
    index.values.add(identity);
    if (alternate || index.dates.has(day.date)) {
      state.dailyAlternates.push(day);
      return 'alternate';
    }
    state.daily.push(day);
    index.dates.add(day.date);
    return 'added';
  }

  function activityIdentity({id, sourceId, name, date, cat, scores, note}) {
    return JSON.stringify([sourceId ?? id, name, date, cat, scores, note]);
  }

  function activityIndex(activities) {
    return {
      ids: new Set(activities.map(activity => activity.id)),
      values: new Set(activities.map(activityIdentity)),
    };
  }

  function addActivity(state, index, activity) {
    const identity = activityIdentity(activity);
    if (index.values.has(identity)) return 'duplicate';
    index.values.add(identity);
    const collision = index.ids.has(activity.id);
    if (collision) {
      activity.sourceId ??= activity.id;
      const stem = activity.id.slice(0, 112);
      let suffix = 2;
      while (index.ids.has(stem + '-' + suffix)) suffix++;
      activity.id = stem + '-' + suffix;
    }
    index.ids.add(activity.id);
    state.activities.push(activity);
    return collision ? 'renamed' : 'added';
  }

  function validate(raw) {
    if (!isRecord(raw) || !Array.isArray(raw.daily) || !Array.isArray(raw.activities) ||
        (raw.dailyAlternates !== undefined && !Array.isArray(raw.dailyAlternates))) {
      throw new Error('方向練習備份格式不符。');
    }
    const state = fresh(raw.start);
    state.tasks = copyTasks(raw.tasks);
    const days = dayIndex(state);
    for (const day of raw.daily) addDay(state, days, copyDay(day));
    for (const day of raw.dailyAlternates ?? []) addDay(state, days, copyDay(day), true);
    const activities = activityIndex(state.activities);
    for (const entry of raw.activities) addActivity(state, activities, copyActivity(entry));
    return state;
  }

  function merge(current, incoming) {
    const state = validate(current);
    const source = validate(incoming);
    const added = {daily: 0, activities: 0, tasks: 0};
    const conflicts = {daily: 0, activities: 0};

    for (const [id, done] of Object.entries(source.tasks)) {
      if (done && !state.tasks[id]) added.tasks++;
      state.tasks[id] = Boolean(state.tasks[id] || done);
    }

    const days = dayIndex(state);
    for (const day of source.daily) {
      const result = addDay(state, days, day);
      if (result === 'added') added.daily++;
      if (result === 'alternate') conflicts.daily++;
    }
    for (const day of source.dailyAlternates) {
      if (addDay(state, days, day, true) === 'alternate') conflicts.daily++;
    }

    const activities = activityIndex(state.activities);
    for (const activity of source.activities) {
      const result = addActivity(state, activities, activity);
      if (result !== 'duplicate') added.activities++;
      if (result === 'renamed') conflicts.activities++;
    }
    return {state, added, conflicts, incomingStart: source.start};
  }

  return Object.freeze({fresh, validate, merge, categories, isDate, isPhoto});
});
