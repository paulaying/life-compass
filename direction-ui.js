'use strict';

const CompassDirection = (() => {
  const modes = [
    ['life', '生活方式實驗 · 42 天'],
    ['direction', '職涯方向探索 · 30 天'],
    ['combined', '綜合探索 · 42 天'],
    ['free', '自由紀錄'],
  ];
  const directionWeeks = [
    ['恢復感受力', '安排一次沒有學習目的的戶外活動', '做一件單純為了開心而做的事', '記錄最有精神與最疲憊的時刻'],
    ['測試創作動力', '挑選一次旅行素材', '兩次各 30 分鐘整理與剪輯', '完成 30～60 秒影片，公開可選'],
    ['測試產品創造動力', '選擇查核機器人或小型網頁功能', '使用 AI 完成最小可運作版本', '自己試用或找一位朋友試用'],
    ['整理真實回饋', '比較創作與開發時的精神狀態', '找出最想主動繼續的事情', '選一個方向再投入兩週'],
  ];
  const combinedWeeks = [
    ['恢復生活節奏', '安排規律作息，記一次起床的感受', '選一次單純為了開心的戶外活動'],
    ['恢復感受力', '挑一段旅行素材剪輯 30 分鐘', '用 30 分鐘試畫一個小功能的流程'],
    ['調整工作環境', '在可行範圍內試一次異地工作或工作環境調整', '記錄環境、工作狀態與下班期待'],
    ['試做兩種作品', '完成一段短片，記下活動感受', '完成一個 AI 輔助的小原型，記下活動感受'],
    ['回到日常再試一次', '在日常環境中再剪一次片', '在日常環境中再開發一次小功能'],
    ['選擇下一個行動', '比較三個階段的工作興趣與生活期待', '根據活動紀錄選一個方向試做兩週'],
  ];
  const prompts = ['開始前的期待', '過程中的投入', '完成後的滿足', '遇到困難時想解決的程度', '隔天想繼續的程度'];
  let activityDirty = false;
  let editId = null;
  let settingsDirty = false;
  let filePending = false;
  let pendingImport = null;
  let importRevision = 0;

  const direction = () => state.direction ?? DirectionData.fresh(state.start);
  const mode = () => state.mode ?? 'life';
  const modeLabel = () => modes.find(([id]) => id === mode())[1];

  function button(text, action, className = 'outline') {
    const element = node('button', text, className);
    element.type = 'button';
    element.onclick = action;
    return element;
  }

  function option(value, label) {
    const element = node('option', label);
    element.value = value;
    return element;
  }

  function scoreOptions(select) {
    select.append(option('', '未評分'));
    for (let value = 0; value <= 10; value++) select.append(option(String(value), value));
  }

  const categoryIcons = [
    'M3 11l9-7 9 7M6 10v10h12V10M10 20v-5h4v5',
    'M4 8h4l2-3h4l2 3h4v11H4zM15 13.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    'M8 7l-5 5 5 5m8-10 5 5-5 5m-2-12-4 14',
    'M12 7c-3-2-6-3-9-2v13c3-1 6 0 9 2 3-2 6-3 9-2V5c-3-1-6 0-9 2v13',
    'M3 19l7-12 4 6 2-3 5 9zM8 11l2 2 2-2',
    'M6 12h12m-6-6v12M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  ];

  function categoryIcon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.7');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', path);
    icon.append(shape);
    return icon;
  }

  function radioChoice(group, value, label, icon, showLabel = false) {
    const choice = node('label', undefined, 'rating-option');
    const input = node('input');
    input.type = 'radio';
    input.name = group.id;
    input.value = value;
    input.setAttribute('aria-label', label);
    const face = node('span', undefined, 'rating-face');
    face.append(icon);
    if (showLabel) face.append(node('span', label));
    choice.append(input, face);
    return choice;
  }

  function activityValue(id) {
    const group = $(id);
    return group.disabled ? '' : group.querySelector('input:checked')?.value ?? '';
  }

  function updateScoreDisplay(group) {
    const value = activityValue(group.id);
    group.querySelector('.rating-value').textContent = value === '' ? '未評分' : value + ' 分';
    group.querySelector('button').disabled = value === '';
  }

  function restoreSelection(id, value) {
    const group = $(id);
    for (const input of group.querySelectorAll('input')) input.checked = input.value === String(value);
    if (id !== 'activityCategory') updateScoreDisplay(group);
  }

  function renderActivityScales() {
    // Pick the closest illustrated scale for each activity question.
    const artworkRows = [2, 1, 4, 0, 3];
    const categories = node('div', undefined, 'activity-category-grid');
    DirectionData.categories.forEach((category, index) => {
      categories.append(radioChoice($('activityCategory'), category, category, categoryIcon(categoryIcons[index]), true));
    });
    $('activityCategory').append(categories);
    prompts.forEach((prompt, index) => {
      const group = node('fieldset', undefined, 'rating activity-choice');
      group.id = 'activityScore' + index;
      group.append(node('legend', prompt));
      const head = node('div', undefined, 'rating-head');
      const output = node('output', '未評分', 'rating-value');
      const clear = button('清除', () => {
        const selected = group.querySelector('input:checked');
        selected.checked = false;
        activityDirty = true;
        $('activityStatus').textContent = '';
        updateScoreDisplay(group);
        selected.focus();
      }, 'outline rating-clear');
      clear.setAttribute('aria-label', '清除「' + prompt + '」評分');
      head.append(output, clear);
      const options = node('div', undefined, 'rating-options');
      for (let score = 0; score <= 10; score++) {
        const symbol = node('span', undefined, 'rating-symbol');
        symbol.setAttribute('aria-hidden', 'true');
        symbol.style.backgroundPosition = (score * 10) + '% ' + (artworkRows[index] * 25) + '%';
        options.append(radioChoice(group, String(score), score + ' 分', symbol));
      }
      group.append(head, options);
      group.onchange = () => updateScoreDisplay(group);
      if (index === 4) {
        const hint = node('small');
        hint.id = 'activityFollowupHelp';
        group.setAttribute('aria-describedby', hint.id);
        group.append(hint);
      }
      $('activityScores').append(group);
    });
  }

  function hasActivityDraft() {
    return activityDirty;
  }

  function hasPendingChanges() {
    const readingAdvice = $('insights').classList.contains('active') && Boolean($('weeklyResult').textContent);
    return weeklyPending || readingAdvice || activityDirty || settingsDirty || filePending || Boolean(pendingImport);
  }

  function updateSettingsDirty() {
    settingsDirty = $('modeSelect').value !== mode() || $('directionStart').value !== direction().start;
    applyUpdateWhenSafe();
  }

  function resetActivity(activity) {
    const form = $('activityForm');
    form.reset();
    editId = activity?.id ?? null;
    $('activityDate').value = activity?.date ?? dateKey();
    $('activityName').value = activity?.name ?? '';
    restoreSelection('activityCategory', activity?.cat ?? DirectionData.categories[0]);
    $('activityNote').value = activity?.note ?? '';
    prompts.forEach((_, index) => {
      restoreSelection('activityScore' + index, activity?.scores[index] ?? '');
    });
    $('saveActivity').textContent = editId ? '儲存更改' : '儲存活動';
    $('cancelActivity').textContent = editId ? '取消編輯' : '清空表單';
    $('activityStatus').textContent = '';
    activityDirty = false;
    updateActivityDate();
  }

  function leaveActivity() {
    if (activityDirty || editId) resetActivity();
  }

  function updateActivityDate() {
    const date = $('activityDate').value;
    const nextDay = $('activityScore4');
    const available = validDate(date) && date < dateKey();
    const oldEntry = direction().activities.find(entry => entry.id === editId);
    const hasLegacyScore = oldEntry?.date === date && oldEntry.scores[4] != null;
    nextDay.disabled = !available && !hasLegacyScore;
    updateScoreDisplay(nextDay);
    $('activityFollowupHelp').textContent = available ? '可補記隔天的感受。' :
      hasLegacyScore ? '此活動已有隔天感受評分。' : '隔天可從活動紀錄補評。';
  }

  function saveActivity(event) {
    event.preventDefault();
    const name = $('activityName').value.trim();
    const date = $('activityDate').value;
    const status = $('activityStatus');
    if (!name || !validDate(date) || date > dateKey()) {
      status.textContent = '請填寫活動名稱，並選擇今天或更早的日期。';
      return;
    }

    const previous = direction();
    const editing = previous.activities.find(activity => activity.id === editId);
    const entry = {
      ...editing,
      id: editId ?? (globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2)),
      name,
      date,
      cat: activityValue('activityCategory'),
      scores: prompts.map((_, index) => {
        const value = activityValue('activityScore' + index);
        return value === '' ? null : Number(value);
      }),
      note: $('activityNote').value,
    };
    const activities = editing
      ? previous.activities.map(activity => activity.id === entry.id ? entry : activity)
      : [...previous.activities, entry];
    let updated;
    try {
      updated = DirectionData.validate({...previous, activities});
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    if (!commitState({...state, direction: updated})) {
      activityDirty = true;
      status.textContent = '儲存失敗，請保留表單後再試。';
      return;
    }
    resetActivity();
    status.textContent = '已儲存活動。';
    renderActivities();
    applyUpdateWhenSafe();
  }

  function renderActivities() {
    if (!activityDirty && !editId) $('activityDate').value = dateKey();
    updateActivityDate();
    const list = rows($('directionHistory'));
    const entries = [...direction().activities].sort((a, b) => b.date.localeCompare(a.date));
    if (!entries.length) list.append(node('p', '還沒有活動紀錄。'));
    for (const entry of entries) {
      const card = node('article', undefined, 'compass-item');
      card.append(node('h3', entry.name), node('small', entry.date + ' · ' + entry.cat));
      card.append(node('p', prompts.map((prompt, index) => prompt + ' ' + (entry.scores[index] ?? '—')).join(' · ')));
      if (entry.note) card.append(node('p', entry.note));
      const label = entry.date < dateKey() && entry.scores[4] === null ? '補評隔天感受' : '編輯活動';
      card.append(button(label, () => {
        if (activityDirty && !confirm('活動尚未儲存，確定切換？')) return;
        resetActivity(entry);
        $('activityName').focus();
      }));
      card.append(button('刪除活動', () => {
        if (!confirm('確定刪除這筆活動？')) return;
        const current = direction();
        const activities = current.activities.filter(activity => activity.id !== entry.id);
        if (!commitState({...state, direction: {...current, activities}})) return;
        if (editId === entry.id) resetActivity();
        renderActivities();
        $('activityStatus').textContent = '已刪除活動。';
        applyUpdateWhenSafe();
      }));
      list.append(card);
    }
  }

  function renderHome() {
    const activeMode = mode();
    const extra = rows($('directionHome'));
    const pending = direction().activities.filter(entry => entry.date < dateKey() && entry.scores[4] === null);
    $('lifeHome').hidden = activeMode !== 'life' && activeMode !== 'combined';
    $('lifeHome').querySelector('.hero').hidden = activeMode === 'combined';
    $('lifeHome').lastElementChild.hidden = activeMode === 'combined';
    extra.hidden = activeMode === 'life' && !pending.length;
    if (activeMode === 'life') {
      if (pending.length) addFollowup(extra, pending.length);
      return;
    }

    const hero = node('article', undefined, 'card hero');
    const isDirection = activeMode === 'direction';
    const isFree = activeMode === 'free';
    const elapsed = Math.round(dayNum(dateKey()) - dayNum(isDirection ? direction().start : state.start));
    const length = isDirection ? 30 : 42;
    const weeks = isDirection ? directionWeeks : combinedWeeks;
    const week = elapsed >= 0 && elapsed < length ? weeks[Math.floor(elapsed / 7)] : null;
    const summary = isFree ? '依你現在的步調留下紀錄。' :
      elapsed < 0 ? '計畫尚未開始，今天也可以先留下紀錄。' :
      elapsed >= length ? '計畫已完成，可以回顧紀錄並選一個下一步。' :
      '第 ' + (elapsed + 1) + ' 天 / ' + length + (week ? '' : ' · 回顧與決定下一步');
    hero.append(node('small', modeLabel()), node('h2', week?.[0] ?? (isFree ? '今天想記下什麼？' : '探索進度')));
    hero.append(node('p', summary));
    if (week) {
      const tasks = isDirection ? direction().tasks : state.combinedTasks ?? {};
      const next = week.slice(1).find((_, index) => !tasks[Math.floor(elapsed / 7) + '-' + index]);
      hero.append(node('p', next ?? '本週任務已完成。', 'sp'));
    }
    const actions = node('div', undefined, 'compass-switch sp');
    actions.append(button('記錄今日狀態', () => openDate(dateKey()), 'primary'));
    actions.append(button('記錄活動', () => show('activity')));
    hero.append(actions);
    extra.append(hero);
    if (pending.length) addFollowup(extra, pending.length);
  }

  function addFollowup(container, count) {
    const card = node('article', undefined, 'card');
    card.append(node('h2', '待補評的活動'), node('p', count + ' 筆活動可補記隔天想繼續的程度。'));
    card.append(button('查看活動紀錄', () => show('activity')));
    container.append(card);
  }

  function renderPlan() {
    const activeMode = mode();
    const directionPlan = rows($('directionPlan'));
    const combinedPlan = rows($('combinedPlan'));
    directionPlan.hidden = !['direction', 'free'].includes(activeMode);
    combinedPlan.hidden = activeMode !== 'combined';
    $('lifePlan').hidden = activeMode !== 'life';
    $('reviewCard').hidden = activeMode === 'direction' || activeMode === 'free';
    if (activeMode === 'free') {
      const intro = node('article', undefined, 'card');
      intro.append(node('h2', '自由紀錄'), node('p', '可以隨時回到設定選擇一個計畫。'));
      intro.append(button('前往實驗設定', () => show('settings')));
      directionPlan.append(intro);
      return;
    }
    if (activeMode === 'life') return;

    const isDirection = activeMode === 'direction';
    const container = isDirection ? directionPlan : combinedPlan;
    const weeks = isDirection ? directionWeeks : combinedWeeks;
    const start = isDirection ? direction().start : state.start;
    let tasks = isDirection ? direction().tasks : state.combinedTasks ?? {};
    const elapsed = dayNum(dateKey()) - dayNum(start);
    const intro = node('article', undefined, 'card plan-intro');
    intro.append(node('h2', modeLabel()), node('p', '完成 ' + Object.values(tasks).filter(Boolean).length + ' / 12 個行動'));
    container.append(intro);

    weeks.forEach(([title, ...labels], week) => {
      const active = elapsed >= week * 7 && elapsed < (week + 1) * 7;
      const card = node('article', undefined, 'card plan-card' + (active ? ' selected' : ''));
      if (active) card.setAttribute('aria-current', 'step');
      card.append(node('small', '第 ' + (week + 1) + ' 週', 'week-label'));
      card.append(node('h3', title), node('small', shift(start, week * 7) + ' 至 ' + shift(start, week * 7 + 6), 'plan-dates'));
      labels.forEach((label, index) => {
        const id = week + '-' + index;
        const row = node('div', undefined, 'check compass-task');
        const checkbox = node('input');
        checkbox.id = 'task-' + id;
        checkbox.type = 'checkbox';
        checkbox.checked = Boolean(tasks[id]);
        const text = node('label', label);
        text.htmlFor = checkbox.id;
        checkbox.onchange = () => {
          const updated = {...tasks, [id]: checkbox.checked};
          const next = isDirection
            ? {...state, direction: {...direction(), tasks: updated}}
            : {...state, combinedTasks: updated};
          if (!commitState(next)) checkbox.checked = Boolean(tasks[id]);
          else {
            intro.lastChild.textContent = '完成 ' + Object.values(updated).filter(Boolean).length + ' / 12 個行動';
            tasks = updated;
          }
        };
        row.append(checkbox, text);
        card.append(row);
      });
      container.append(card);
    });
    if (isDirection) {
      const close = node('article', undefined, 'card');
      close.append(node('h3', '第 29～30 天'), node('p', '看活動比較，選一個接下來想再試兩週的方向。'));
      close.append(button('查看分析', () => show('insights')));
      container.append(close);
    }
  }

  function phaseText(date) {
    const elapsed = day(date);
    return elapsed >= 0 && elapsed < 42 ? PH[Math.floor(elapsed / 14)].name : '42 天計畫期間外';
  }

  function appendTable(container, headers, entries) {
    const table = node('table', undefined, 'compass-result');
    const head = node('thead');
    const row = node('tr');
    for (const text of headers) {
      const cell = node('th', text);
      cell.scope = 'col';
      row.append(cell);
    }
    head.append(row);
    const body = node('tbody');
    for (const values of entries) {
      const line = node('tr');
      for (const value of values) line.append(node('td', value));
      body.append(line);
    }
    table.append(head, body);
    container.append(table);
  }

  let weeklyPending = false;
  // Use one row per day. Legacy values fill gaps without changing the user's saved data.
  function mergedDaily() {
    const days = new Map(Object.entries(state.logs));
    for (const {date, energy, mood, interest} of direction().daily) {
      const record = days.get(date);
      const scores = record ? [...record.scores] : Array(MET.length).fill(null);
      scores[0] ??= energy;
      scores[2] ??= interest;
      days.set(date, {scores, mood: record?.mood ?? mood, checks: record?.checks ?? []});
    }
    return [...days];
  }

  function weeklySummary(end, days) {
    const start = shift(end,-6);
    const within = date => date >= start && date <= end;
    const logs = days.filter(([date]) => within(date)).map(([,log]) => log);
    const activities = direction().activities.filter(a => within(a.date));
    const lines = [];
    function metric(label, scores) {
      const valid = scores.filter(Number.isFinite);
      if (valid.length) lines.push(label + ' ' + fmt(avg(valid)) + '（' + valid.length + '筆）');
    }
    MET.forEach((name,i) => metric(name, logs.map(r => r.scores[i])));
    metric('心情', logs.map(r => r.mood));
    for (const [id,name] of HAB) {
      const count = logs.filter(r => r.checks.includes(id)).length;
      if (count) lines.push(name + ' 勾選' + count + '天');
    }
    for (const cat of DirectionData.categories) {
      const group = activities.filter(a => a.cat === cat);
      if (!group.length) continue;
      lines.push(cat + ' ' + group.length + '次');
      prompts.forEach((name,i) => metric(name,group.map(a => a.scores[i])));
    }
    return lines.join('\n');
  }

  const deviceKey = 'life-compass-weekly-access-v1';
  function rememberedToken() {
    try { return localStorage.getItem(deviceKey) || ''; } catch { return ''; }
  }
  function syncAccess() {
    const saved = Boolean(rememberedToken());
    $('weeklyLogin').hidden = saved;
    $('weeklyForget').hidden = !saved;
    for (const id of ['weeklyForget','weeklyRemember','weeklyToken']) $(id).disabled = weeklyPending;
    if (saved) $('weeklyToken').value = '';
  }
  function forgetAccess() {
    try { localStorage.removeItem(deviceKey); }
    catch { $('weeklyStatus').textContent = '無法移除通行碼，請檢查瀏覽器儲存權限。'; return; }
    $('weeklyRemember').checked = false;
    $('weeklyToken').value = '';
    $('weeklyStatus').textContent = '已忘記通行碼。';
    syncAccess();
  }
  function renderWeekly() {
    syncAccess();
    $('weeklyForget').onclick = forgetAccess;
    const today = dateKey();
    const days = mergedDaily();
    const current = weeklySummary(today, days);
    const prior = shift(today,-7);
    const prompt = $('weeklyPrompt');
    const text = current ? [modeLabel() + '｜各項均分 0–10，缺值略過',
      '近7天 ' + shift(today,-6) + ' 至 ' + today,current,
      '前7天 ' + shift(today,-13) + ' 至 ' + prior,weeklySummary(prior, days) || '無資料'].join('\n') : '';
    if (prompt.value !== text) {
      prompt.value = text;
      $('weeklyResult').textContent = '';
      $('weeklyStatus').textContent = '';
    }
    $('weeklyRange').textContent = current ? shift(today,-6) + ' 至 ' + today + ' · 與前 7 天比較' : '近 7 天沒有可分析的資料，請先記錄評分、習慣或活動。';
    $('weeklyGenerate').disabled = weeklyPending || !text;
    $('weeklyGenerate').onclick = generateWeekly;
  }

  async function generateWeekly() {
    if (weeklyPending) return;
    const summary = $('weeklyPrompt').value;
    renderWeekly();
    const status = $('weeklyStatus');
    if (!summary || summary !== $('weeklyPrompt').value) {
      status.textContent = '摘要已更新，請重新確認。';
      return;
    }
    const endpoint = $('weeklyEndpoint').value.trim().replace(/\/$/,'');
    const saved = rememberedToken();
    const token = saved || $('weeklyToken').value.trim();
    const remember = !saved && $('weeklyRemember').checked;
    if (endpoint !== 'https://life-compass-weekly.energy3pq.workers.dev' ||
        !/^[!-~]{32,256}$/.test(token) || /^sk-/i.test(token)) {
      status.textContent = '請確認私人 Worker 網址與通行碼。請勿輸入 OpenAI 金鑰。';
      return;
    }
    weeklyPending = true;
    syncAccess();
    $('weeklyGenerate').disabled = true;
    $('weeklyToken').value = '';
    status.textContent = 'GPT 正在比較兩週的紀錄…';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),50000);
    try {
      const response = await fetch(endpoint + '/weekly', {
        method:'POST', credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
        signal:controller.signal, headers:{'Content-Type':'application/json',Authorization:'Bearer ' + token},
        body:JSON.stringify({summary})
      });
      if (!response.ok) {
        if (response.status === 401 && saved && saved === rememberedToken()) forgetAccess();
        status.textContent = [401,403].includes(response.status) ? '請確認通行碼與網站權限。' :
          response.status === 429 ? '請稍後再試，並確認 API 額度。' : '服務暫時無法使用，請稍後再試。';
        return;
      }
      const {advice} = await response.json();
      if (typeof advice !== 'string' || !advice.trim()) throw Error();
      if ($('weeklyPrompt').value !== summary) {
        status.textContent = '紀錄已變更，已略過舊摘要的建議。';
        return;
      }
      $('weeklyResult').textContent = advice.trim();
      status.textContent = '建議僅供探索，重新載入後會清除。';
      if (remember) {
        try {
          localStorage.setItem(deviceKey,token);
          status.textContent += ' 已記住通行碼。';
        } catch { status.textContent += ' 此瀏覽器無法記住通行碼。'; }
      }
    } catch {
      status.textContent = '未取得完整建議，請確認連線和服務設定後再試。';
    } finally {
      clearTimeout(timer);
      weeklyPending = false;
      syncAccess();
      $('weeklyGenerate').disabled = !$('weeklyPrompt').value;
      applyUpdateWhenSafe();
    }
  }

  function renderInsights() {
    renderWeekly();
    const container = rows($('directionInsights'));
    // Daily state is shared across all modes.
    const lifeSections = $('lifeInsights').querySelectorAll(':scope > .card');
    const shortPlan = ['direction', 'free'].includes(mode());
    for (const section of lifeSections) section.hidden = shortPlan && !section.contains($('history'));
    if (shortPlan) renderDailySummary(container);
    const entries = direction().activities.filter(entry => entry.date <= dateKey());
    const eligible = mode() === 'direction' ? entries.filter(entry => entry.date >= direction().start) : entries;
    const complete = entry => entry.scores[3] !== null && entry.scores[4] !== null;
    const groups = DirectionData.categories.map(category => {
      const activities = eligible.filter(entry => entry.cat === category);
      const pairs = activities.filter(complete);
      return {
        category, activities, pairs,
        mean: avg(activities.map(entry => avg(entry.scores))),
        persistence: avg(pairs.map(entry => avg(entry.scores.slice(3)))),
      };
    }).filter(group => group.activities.length);

    const card = node('article', undefined, 'card');
    card.append(node('h2', '活動動力比較'), node('p', '持續動力取「想解決困難」與「隔天想繼續」的平均，兩項都填才納入。'));
    card.append(node('small', mode() === 'direction' ? '統計方向計畫起始日至今天' : '統計截至今天的所有活動'));
    if (groups.length) {
      appendTable(card, ['活動', '筆數', '整體', '持續動力（完整筆數）'], groups.map(group => [
        group.category, String(group.activities.length), fmt(group.mean), fmt(group.persistence) + '（' + group.pairs.length + '）',
      ]));
    } else card.append(node('p', '還沒有活動評分。', 'sp'));

    const comparable = groups.filter(group => group.pairs.length >= 2)
      .sort((a, b) => b.persistence - a.persistence);
    const advice = comparable.length < 2 ? '至少兩種類型各累積兩筆完整評分，再比較。' :
      comparable[0].persistence === comparable[1].persistence ? '目前分數接近，可在相同生活情境各再試一次。' :
      comparable[0].category + '的持續動力較高，可以考慮再做兩週的小實驗。';
    card.append(node('p', advice, 'notice sp'));
    card.append(button('匯出分析文字', exportReport));
    container.append(card);

    if (mode() === 'combined' && eligible.length) {
      const cross = node('article', undefined, 'card');
      cross.append(node('h2', '生活階段與活動體驗'), node('p', '依實際活動日期分組，搭配工作興趣與生活期待的階段結果閱讀。'));
      const phaseGroups = new Map();
      for (const entry of eligible) {
        const label = phaseText(entry.date) + ' · ' + entry.cat;
        const group = phaseGroups.get(label) ?? [];
        group.push(entry);
        phaseGroups.set(label, group);
      }
      appendTable(cross, ['階段及活動', '筆數', '持續動力'], [...phaseGroups].map(([label, group]) => {
        const samples = group.filter(complete);
        return [label, String(group.length), fmt(avg(samples.map(entry => avg(entry.scores.slice(3))))) + '（' + samples.length + '）'];
      }));
      container.append(cross);
    }

    const moodEntries = Object.values(state.logs).filter(record => record.mood != null);
    if (moodEntries.length && !shortPlan) {
      const mood = node('article', undefined, 'card');
      mood.append(node('h2', '每日心情'), node('p', '平均 ' + fmt(avg(moodEntries.map(r => r.mood))) + ' / 10 · ' + moodEntries.length + ' 筆'));
      container.append(mood);
    }

    renderLegacyHistory(container);
    if (shortPlan) $('lifeInsights').before(container);
    else $('lifeInsights').after(container);
  }

  function renderDailySummary(container) {
    const start = mode() === 'direction' ? direction().start : '0001-01-01';
    const entries = mergedDaily().filter(([date]) => date >= start && date <= dateKey())
      .map(([date, record]) => [date, [record.scores[0], record.mood, record.scores[2]]])
      .sort(([left], [right]) => left.localeCompare(right));
    const card = node('article', undefined, 'card');
    card.append(node('h2', '每日感受趨勢'));
    card.append(node('p', (mode() === 'direction' ? '從 ' + start + ' 至今天' : '截至今天') + ' · ' + entries.length + ' 日紀錄'));
    if (entries.length) {
      const means = [0, 1, 2].map(index => fmt(avg(entries.map(([, values]) => values[index]))));
      card.append(node('p', '平均精神 ' + means[0] + ' · 心情 ' + means[1] + ' · 期待 ' + means[2]));
      appendTable(card, ['最近七筆', '精神', '心情', '期待'], entries.slice(-7).map(([date, values]) =>
        [date.slice(5), ...values.map(value => value ?? '—')]));
      card.append(node('small', '同日以生活羅盤已填的項目優先，缺項參考方向練習的精神、心情與生活期待。'));
    }
    if (entries.length < 7) card.append(node('p', '先累積七天紀錄，再回顧狀態的變化。', 'sp'));
    container.append(card);
  }

  function renderLegacyHistory(container) {
    const data = direction();
    const lifeAlternates = state.logAlternates ?? [];
    const reviews = state.reviewAlternates ?? [];
    if (!data.daily.length && !data.dailyAlternates.length && !lifeAlternates.length && !reviews.length) return;
    const card = node('article', undefined, 'card');
    card.append(node('h2', '匯入紀錄與歷史版本'));
    const daily = data.daily.filter(entry => entry.date >= data.start && entry.date <= dateKey());
    if (daily.length) {
      card.append(node('p', '舊版方向紀錄 · 精神 ' + fmt(avg(daily.map(entry => entry.energy))) +
        ' · 心情 ' + fmt(avg(daily.map(entry => entry.mood))) + ' · 期待 ' + fmt(avg(daily.map(entry => entry.interest))) + ' · ' + daily.length + ' 日'));
    }
    const entries = [
      ...data.daily.map(entry => ({entry, title: '方向練習'})),
      ...data.dailyAlternates.map(entry => ({entry, title: '方向練習的另一筆同日紀錄'})),
    ];
    for (const {entry, title} of entries.sort((a, b) => b.entry.date.localeCompare(a.entry.date))) {
      const details = historyDetails(entry.date + ' · ' + title);
      details.append(node('p', '精神 ' + fmt(entry.energy) + ' · 心情 ' + fmt(entry.mood) + ' · 期待 ' + fmt(entry.interest)));
      addMoment(details, '最有精神的時刻', entry.high, entry.highPhoto);
      addMoment(details, '最疲憊的時刻', entry.low, entry.lowPhoto);
      if (entry.note) details.append(node('p', entry.note));
      card.append(details);
    }
    for (const {date, record} of lifeAlternates) {
      const details = historyDetails(date + ' · 生活羅盤的另一筆同日紀錄');
      details.append(node('p', MET.map((metric, index) => metric + ' ' + (record.scores[index] ?? '—')).join(' · ')));
      if (record.mood != null) details.append(node('p', '今日心情 ' + record.mood));
      const actions = HAB.filter(([id]) => record.checks.includes(id)).map(([, label]) => label);
      if (actions.length) details.append(node('p', '今日行動　' + actions.join('、')));
      addMoment(details, '今天的發現', record.note, record.photo);
      if (record.drain) details.append(node('p', record.drain));
      if (record.context) details.append(node('p', record.context));
      card.append(details);
    }
    for (const {week, text} of reviews) {
      const details = historyDetails('第 ' + week + ' 週 · 回顧的另一個版本');
      details.append(node('p', text));
      card.append(details);
    }
    container.append(card);
  }

  function historyDetails(title) {
    const details = node('details', undefined, 'compass-details compass-item');
    details.append(node('summary', title));
    return details;
  }

  function addMoment(parent, title, text, photo) {
    if (!text && !photo) return;
    parent.append(node('h3', title));
    if (text) parent.append(node('p', text));
    if (photo) {
      const image = node('img');
      image.alt = title + '的照片';
      image.loading = 'lazy';
      image.src = photo;
      parent.append(image);
    }
  }

  function exportReport() {
    const intro = '請分析這些生活與職涯探索紀錄，區分觀察與推測，並提出接下來可執行的兩週實驗。\n';
    const text = JSON.stringify(state, (key, value) => ['photo', 'highPhoto', 'lowPhoto'].includes(key) ? undefined : value, 2);
    download('life-compass-analysis-' + dateKey() + '.txt', intro + text, 'text/plain;charset=utf-8');
  }

  function renderSettings() {
    if (!settingsDirty) {
      $('modeSelect').value = mode();
      $('directionStart').value = direction().start;
    }
    try {
      $('importLocalDirection').hidden = localStorage.getItem('direction-practice-v1') === null;
      $('importLocalLife').hidden = localStorage.getItem(LEGACY_KEY) === null;
    } catch {
      // JSON import is available even if browser storage cannot be read.
    }
  }

  function mergeBackup(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('備份格式不符。');
    if (raw.version !== undefined && raw.version !== 2) throw Error('這份備份來自不支援的版本。');
    let next = {...state};
    const summary = [];
    if (Array.isArray(raw.daily) && Array.isArray(raw.activities)) {
      mergeDirection(raw);
    } else {
      const source = validate(raw);
      const fresh = !Object.keys(state.logs).length && !Object.keys(state.reviews).length &&
        state.defaultStart === true && !state.combinedTasks;
      let added = 0;
      let reviewsAdded = 0;
      const alternates = [...(state.logAlternates ?? [])];
      const reviewAlternates = [...(state.reviewAlternates ?? [])];
      const logs = {...state.logs};
      const reviews = {...state.reviews};
      for (const [date, record] of Object.entries(source.logs)) mergeLog(date, record);
      for (const {date, record} of source.logAlternates ?? []) mergeLog(date, record, true);
      for (const [week, text] of Object.entries(source.reviews)) mergeReview(week, text);
      for (const {week, text} of source.reviewAlternates ?? []) mergeReview(week, text, true);

      next = {...next, logs, reviews, logAlternates: alternates, reviewAlternates};
      if (fresh) {
        next.start = source.start;
        delete next.defaultStart;
        if (source.mode && !state.direction) next.mode = source.mode;
      }
      if (source.combinedTasks) {
        next.combinedTasks = {...state.combinedTasks};
        for (const [id, done] of Object.entries(source.combinedTasks)) {
          next.combinedTasks[id] = Boolean(next.combinedTasks[id] || done);
        }
      }
      summary.push('生活羅盤新增 ' + added + ' 筆日誌、' + reviewsAdded + ' 則週回顧，另保留 ' +
        (alternates.length - (state.logAlternates?.length ?? 0) + reviewAlternates.length - (state.reviewAlternates?.length ?? 0)) + ' 筆不同版本');
      if (source.direction) mergeDirection(source.direction);
      if (fresh) summary.push('採用備份起始日 ' + source.start);

      function mergeLog(date, record, alternate = false) {
        if (!alternate && !(date in logs)) {
          logs[date] = record;
          added++;
          return;
        }
        const normalized = JSON.stringify(record);
        const currentNormalized = JSON.stringify(logs[date]);
        if (normalized === currentNormalized ||
            alternates.some(item => item.date === date && JSON.stringify(item.record) === normalized)) return;
        alternates.push({date, record});
      }

      function mergeReview(week, text, alternate = false) {
        if (!alternate && !(week in reviews)) {
          reviews[week] = text;
          reviewsAdded++;
        } else if (reviews[week] !== text && !reviewAlternates.some(item => item.week === week && item.text === text)) {
          reviewAlternates.push({week, text});
        }
      }
    }

    function mergeDirection(source) {
      const imported = DirectionData.validate(source);
      const current = next.direction ?? DirectionData.fresh(imported.start);
      const result = DirectionData.merge(current, imported);
      next.direction = result.state;
      summary.push('方向練習新增 ' + result.added.daily + ' 筆日誌、' + result.added.activities + ' 筆活動、' +
        result.added.tasks + ' 個已完成任務' +
        (result.conflicts.daily ? '，另保留 ' + result.conflicts.daily + ' 筆同日紀錄' : '') +
        (result.conflicts.activities ? '，' + result.conflicts.activities + ' 筆活動識別碼已調整' : ''));
    }

    return {next, summary: summary.join('。') + '。'};
  }

  function stageImport(read) {
    pendingImport = null;
    $('importPreview').hidden = true;
    try {
      const source = JSON.parse(read);
      pendingImport = {...mergeBackup(source), source};
      $('importSummary').textContent = pendingImport.summary + (storageLoadFailed ? ' 確認後會用可讀取的備份恢復儲存。' : '');
      $('importPreview').hidden = false;
      $('importStatus').textContent = '';
    } catch (error) {
      $('importStatus').textContent = '無法匯入。' + (error.message || '請檢查備份格式。');
    }
  }

  async function restoreCloud(read, onConfirmed, onError) {
    const revision = ++importRevision;
    filePending = true;
    pendingImport = null;
    $('importPreview').hidden = true;
    try {
      const text = await read();
      if (revision !== importRevision) return;
      stageImport(text);
      if (pendingImport) pendingImport.onConfirmed = onConfirmed;
    } catch (error) {
      if (revision === importRevision) {
        $('importStatus').textContent = '無法從 Google Drive 讀取備份。';
        onError(error);
      }
    } finally {
      if (revision === importRevision) filePending = false;
    }
  }

  function cancelImport() {
    pendingImport = null;
    $('importPreview').hidden = true;
    applyUpdateWhenSafe();
  }

  function initialize() {
    scoreOptions($('mood'));
    for (const [id, name] of modes) $('modeSelect').append(option(id, name));
    renderActivityScales();
    resetActivity();
    renderSettings();

    $('openActivities').onclick = () => show('activity');
    $('backDaily').onclick = () => openDate(activeDate);
    $('activityForm').addEventListener('input', () => {
      activityDirty = true;
      $('activityStatus').textContent = '';
    });
    $('activityForm').addEventListener('change', () => { activityDirty = true; });
    $('activityDate').oninput = updateActivityDate;
    $('activityDate').onchange = updateActivityDate;
    let lastDay = dateKey();
    function refreshDay() {
      if (document.visibilityState === 'hidden' || dateKey() === lastDay) return;
      lastDay = dateKey();
      if (!activityDirty && !editId) resetActivity();
      else updateActivityDate();
      if ($('home').classList.contains('active')) show('home');
      if ($('activity').classList.contains('active')) renderActivities();
      if ($('plan').classList.contains('active')) show('plan');
      if ($('insights').classList.contains('active')) show('insights');
    }
    window.addEventListener('pageshow', refreshDay);
    window.addEventListener('focus', refreshDay);
    document.addEventListener('visibilitychange', refreshDay);
    $('activityForm').onsubmit = saveActivity;
    $('cancelActivity').onclick = () => {
      if (activityDirty && !confirm('確定放棄這次活動編輯？')) return;
      resetActivity();
      applyUpdateWhenSafe();
    };

    $('modeSelect').oninput = updateSettingsDirty;
    $('modeSelect').onchange = updateSettingsDirty;
    $('directionStart').onchange = updateSettingsDirty;
    $('directionStart').oninput = updateSettingsDirty;
    $('saveMode').onclick = () => {
      const selected = $('modeSelect').value;
      if (!modes.some(([key]) => key === selected)) return;
      if (reviewDirty && (selected === 'direction' || selected === 'free')) {
        $('directionSettingsStatus').textContent = '有尚未儲存的週回顧，請先到計畫頁儲存。';
        return;
      }
      const next = {...state, mode: selected};
      if (selected === 'direction' && !state.direction) next.direction = DirectionData.fresh(state.start);
      if (commitState(next)) $('directionSettingsStatus').textContent = '已套用計畫。';
      updateSettingsDirty();
    };
    $('saveDirectionStart').onclick = () => {
      const start = $('directionStart').value;
      if (!validDate(start)) {
        $('directionSettingsStatus').textContent = '請選擇有效的起始日。';
        return;
      }
      if (commitState({...state, direction: {...direction(), start}})) {
        $('directionSettingsStatus').textContent = '已更新方向練習起始日。';
      }
      updateSettingsDirty();
    };
    const fileInput = $('importFile');
    $('importBtn').onclick = () => {
      filePending = true;
      fileInput.click();
    };
    fileInput.addEventListener('cancel', () => {
      filePending = false;
      applyUpdateWhenSafe();
    });
    fileInput.onchange = async () => {
      const file = fileInput.files[0];
      const revision = ++importRevision;
      filePending = true;
      pendingImport = null;
      $('importPreview').hidden = true;
      try {
        if (!file) return;
        const text = await file.text();
        if (revision === importRevision) stageImport(text);
      } catch {
        if (revision === importRevision) $('importStatus').textContent = '無法讀取備份檔案。';
      } finally {
        if (revision === importRevision) {
          fileInput.value = '';
          filePending = false;
          applyUpdateWhenSafe();
        }
      }
    };
    function importFromBrowser(key) {
      importRevision++;
      filePending = false;
      pendingImport = null;
      $('importPreview').hidden = true;
      try {
        const value = localStorage.getItem(key);
        if (value) stageImport(value);
        else $('importStatus').textContent = '此瀏覽器沒有這個舊版的資料。';
      } catch {
        $('importStatus').textContent = '無法讀取舊版資料，請試試匯入 JSON。';
      }
      applyUpdateWhenSafe();
    }
    $('importLocalDirection').onclick = () => importFromBrowser('direction-practice-v1');
    $('importLocalLife').onclick = () => importFromBrowser(LEGACY_KEY);
    $('cancelImport').onclick = cancelImport;
    $('confirmImport').onclick = () => {
      if (!pendingImport) return;
      const latest = mergeBackup(pendingImport.source);
      if (latest.summary !== pendingImport.summary) {
        pendingImport = {...pendingImport, ...latest};
        $('importSummary').textContent = latest.summary + ' 目前資料已變更，請再次確認。';
        return;
      }
      if (!commitState(latest.next, storageLoadFailed)) {
        $('importStatus').textContent = '無法儲存合併結果。請確認儲存空間。';
        return;
      }
      pendingImport.onConfirmed?.();
      $('importStatus').textContent = '已合併備份。' + pendingImport.summary;
      if (!startDateDirty) $('startDate').value = state.start;
      renderSettings();
      if (!reviewDirty) loadReview();
      cancelImport();
    };
  }

  return {initialize, restoreCloud, hasPendingChanges, hasActivityDraft, leaveActivity, renderHome, renderPlan, renderSettings, renderActivities, renderInsights};
})();
