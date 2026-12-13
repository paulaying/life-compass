// Executed by WKWebView.callAsyncJavaScript to exercise the real page.
const results = [];
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const step = async (title, test) => {
  await test();
  results.push('PASS ' + title);
};
const byId = id => document.getElementById(id);
const tab = id => document.querySelector('[data-tab="' + id + '"]').click();
const setField = (id, value, event = 'input') => {
  byId(id).value = value;
  byId(id).dispatchEvent(new Event(event, {bubbles: true}));
};
const storageKey = byId('activityForm') ? 'life-compass-v2' : 'life-compass-42-v1';
const readLife = () => JSON.parse(localStorage.getItem(storageKey));
const selectScore = (metric, score) =>
  document.querySelector('#ratings input[name="rating-' + metric + '"][value="' + score + '"]').click();
const setFiles = (input, ...files) => {
  if (typeof DataTransfer === 'undefined') {
    Object.defineProperty(input, 'files', {configurable: true, value: files});
    return;
  }
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  input.files = transfer.files;
};
const alerts = [];
let accept = true;
window.confirm = () => accept;
window.alert = text => alerts.push(text);

const openToday = () => {
  const entry = byId('activityForm')
    ? document.querySelector('#directionHome .hero button.primary')
    : byId('logToday');
  assert(entry && !entry.closest('[hidden]') && byId('home').classList.contains('active'),
    'No visible daily action on the home page');
  entry.click();
  assert(byId('log').classList.contains('active'), 'Daily action did not open the log');
};

if (byId('activityForm')) {
  await step('First launch shows combined mode with working daily and activity actions', () => {
    assert(readLife().mode === 'combined' && !byId('directionHome').hidden,
      'First launch should show combined exploration');
    const activity = document.querySelector('#directionHome .hero button.outline');
    assert(activity && !activity.closest('[hidden]'), 'No visible combined home activity button');
    activity.click();
    assert(byId('activity').classList.contains('active'), 'Home activity button leads to wrong section');
    tab('home');
    openToday();
  });
} else {
  openToday();
}
const date = byId('logDate').value;

await step('PNG scores and all eleven values per metric', () => {
  const region = byId('ratings').getBoundingClientRect();
  const options = [...document.querySelectorAll('#ratings .rating-option')];
  assert(options.length === 55, 'Expected five groups of eleven values');
  for (const option of options) {
    const target = option.getBoundingClientRect();
    if (region.width) {
      assert(target.width >= 44 && target.left >= region.left - 0.5 &&
        target.right <= region.right + 0.5, 'Rating target does not fit a 320 px screen');
    }
    assert(!option.textContent.match(/\d/), 'Rating has a visible numeric label');
  }
  const symbol = options[0].querySelector('.rating-symbol');
  assert(getComputedStyle(symbol).backgroundImage.includes('.png'), 'Rating is missing the PNG sprite');
});

await step('Scores preserve explicit zero and unscored values', () => {
  selectScore(0, 0);
  selectScore(1, 10);
  selectScore(2, 9);
  document.querySelectorAll('#ratings .rating-clear')[2].click();
  setField('note', '照相和休息');
  byId('h-walk').click();
  byId('saveLog').click();
  const record = readLife().logs[date];
  assert(JSON.stringify(record.scores) === '[0,10,null,null,null]', 'Scores were not saved as entered');
  assert(record.checks.includes('walk'), 'Habit checkbox was not persisted');
  assert(byId('saved').textContent.includes('5.0'), 'Average should exclude unscored ratings');
});

await step('PNG uploads and the note survive reopening', async () => {
  const bytes = Uint8Array.from(atob(photoData), char => char.charCodeAt(0));
  const picker = byId('imagePhoto');
  assert(byId('cameraPhoto').getAttribute('capture') === 'environment', 'Camera is not associated');
  setFiles(picker, new File([bytes], 'photo.png', {type:'image/png'}));
  await picker.onchange();
  byId('saveLog').click();
  assert(readLife().logs[date].photo.startsWith('data:image/jpeg'), 'Photo not compressed and saved');
  tab('home');
  openToday();
  assert(byId('note').value === '照相和休息', 'Note was unexpectedly changed');
  assert(byId('photoPreview').src === readLife().logs[date].photo, 'Saved image was not restored');
});

await step('Invalid photo leaves the previously saved photo intact', async () => {
  const photo = readLife().logs[date].photo;
  const picker = byId('imagePhoto');
  setFiles(picker, new File(['unreadable'], 'invalid.png', {type:'image/png'}));
  await picker.onchange();
  assert(byId('photoStatus').textContent.includes('無法讀取'), 'Invalid photo has no error message');
  byId('saveLog').click();
  assert(readLife().logs[date].photo === photo, 'Invalid photo cleared an existing attachment');
});

await step('Failed storage write preserves saved record and editable draft', () => {
  const setItem = Storage.prototype.setItem;
  try {
    Storage.prototype.setItem = () => { throw new Error('quota'); };
    setField('note', '保存失敗的草稿');
    byId('saveLog').click();
    assert(readLife().logs[date].note === '照相和休息', 'A failed update modified persisted data');
    assert(byId('note').value === '保存失敗的草稿', 'A failed update lost the draft');
  } finally {
    Storage.prototype.setItem = setItem;
  }
});

await step('Canceling navigation preserves daily and weekly drafts', () => {
  accept = false;
  tab('home');
  assert(byId('log').classList.contains('active'), 'Unsaved note lost on canceled navigation');
  byId('saveLog').click();
  tab('plan');
  setField('review', '下週繼續拍照');
  const selectedWeek = byId('reviewWeek').value;
  const alternateWeek = [...byId('reviewWeek').options].find(option => option.value !== selectedWeek).value;
  setField('reviewWeek', alternateWeek, 'change');
  assert(byId('reviewWeek').value === selectedWeek && byId('review').value === '下週繼續拍照',
    'Canceling review week switch did not preserve draft');
  byId('saveReview').click();
  assert(readLife().reviews[selectedWeek] === '下週繼續拍照', 'Weekly review was not saved to the correct week');
  accept = true;
});

if (byId('activityForm')) {
  const shifted = (value, days) => {
    const time = new Date(value + 'T00:00:00Z');
    time.setUTCDate(time.getUTCDate() + days);
    return time.toISOString().slice(0, 10);
  };
  const yesterday = shifted(date, -1);
  const tomorrow = shifted(date, 1);
  const activityForm = () => {
    tab('log');
    byId('openActivities').click();
  };
  const selectActivityChoice = (id, value) => {
    const input = [...byId(id).querySelectorAll('input[type="radio"]')].find(item => item.value === value);
    assert(input, 'Missing activity option ' + id + ' ' + value);
    input.click();
  };
  const submitActivity = () => byId('activityForm').dispatchEvent(new Event('submit', {cancelable: true}));
  const readActivities = () => readLife().direction?.activities ?? [];
  const activityCard = name => [...byId('directionHistory').querySelectorAll('article')]
    .find(card => card.querySelector('h3').textContent === name);
  const settings = () => byId('settingsBtn').click();
  const applyMode = value => {
    settings();
    setField('modeSelect', value);
    byId('saveMode').click();
  };
  const setBackup = async contents => {
    const picker = byId('importFile');
    const raw = typeof contents === 'string' ? contents : JSON.stringify(contents);
    setFiles(picker, new File([raw], 'backup.json', {type: 'application/json'}));
    await picker.onchange();
  };

  await step('Mood zero and PNG photo persist with daily notes', () => {
    tab('log');
    setField('mood', '0');
    byId('saveLog').click();
    const record = readLife().logs[date];
    assert(record.mood === 0 && record.photo && record.note === '保存失敗的草稿',
      'Mood choice modified another part of daily log');
  });

  await step('Blank name and future date cannot create an activity', () => {
    activityForm();
    submitActivity();
    assert(readActivities().length === 0 && byId('activityStatus').textContent.includes('請填寫'),
      'Blank activity accepted');
    setField('activityName', '未來活動');
    setField('activityDate', tomorrow, 'change');
    submitActivity();
    assert(readActivities().length === 0, 'Future activity accepted');
    byId('cancelActivity').click();
  });

  await step('Activity date uses the same horizontal inset as other fields', () => {
    activityForm();
    const dateField = byId('activityDate');
    const nameField = byId('activityName');
    assert(dateField.type === 'date' && dateField.required, 'Native date input and validation must remain');
    const dateBounds = dateField.getBoundingClientRect();
    const nameBounds = nameField.getBoundingClientRect();
    // jsdom does not calculate layout. Compare edges when running in WebKit.
    if (nameBounds.width > 0) {
      const noteBounds = byId('activityNote').getBoundingClientRect();
      const formBounds = byId('activityForm').getBoundingClientRect();
      for (const bounds of [nameBounds, noteBounds, formBounds]) {
        assert(Math.abs(dateBounds.left - bounds.left) < 1 && Math.abs(dateBounds.right - bounds.right) < 1,
          'The date input is not aligned with the outer form and adjacent fields');
      }
    }
    tab('home');
  });

  await step('Activity icon choices expose labels, selected states, and clear zero', () => {
    assert(!byId('activityForm').querySelector('select'), 'Activity form still has a dropdown');
    assert(byId('activityCategory').querySelectorAll('svg').length === 6, 'Missing category icons');
    const scale = byId('activityScore0');
    assert(scale.querySelectorAll('.rating-symbol').length === 11, 'Missing score icons');
    selectActivityChoice('activityScore0', '0');
    assert(scale.querySelector('output').textContent === '0 分', 'Zero selection was not announced');
    scale.querySelector('button').click();
    assert(!scale.querySelector('input:checked') && scale.querySelector('output').textContent === '未評分',
      'Clear did not restore an unanswered score');
    byId('cancelActivity').click();
  });

  await step('Same-day activities stay separate and next-day score stays unfilled', () => {
    assert(byId('activityScore4').disabled, 'Today permitted next-day scoring');
    for (const activity of ['試剪旅行影片', '寫一個小工具']) {
      setField('activityName', activity);
      selectActivityChoice('activityCategory', '攝影與影片');
      selectActivityChoice('activityScore0', '0');
      selectActivityChoice('activityScore4', '8');
      submitActivity();
    }
    const entries = readActivities();
    assert(entries.length === 2 && entries[0].id !== entries[1].id, 'Same-day activities collided');
    assert(entries.every(entry => entry.date === date && entry.scores[0] === 0 && entry.scores[4] === null),
      'Activity did not preserve zero and pending values');
  });

  await step('Past activity accepts follow-up and updates the same record', () => {
    setField('activityName', '昨天的散步');
    setField('activityDate', yesterday, 'change');
    selectActivityChoice('activityScore3', '4');
    submitActivity();
    const id = readActivities().find(item => item.name === '昨天的散步').id;
    tab('home');
    assert(byId('directionHome').textContent.includes('待補評'), 'Home omits a past activity pending follow-up');
    activityForm();
    const followup = [...activityCard('昨天的散步').querySelectorAll('button')].find(button =>
      button.textContent.includes('補評'));
    assert(followup, 'Past activity is missing the follow-up action');
    followup.click();
    assert(!byId('activityScore4').disabled, 'Yesterday is still blocking follow-up');
    selectActivityChoice('activityScore4', '8');
    submitActivity();
    const matches = readActivities().filter(item => item.id === id);
    assert(matches.length === 1 && matches[0].scores[4] === 8, 'Follow-up must update the original activity');
    tab('insights');
    const text = byId('directionInsights').textContent;
    assert(text.includes('6.0（1）') && text.includes('—（0）'), 'Incomplete activity follow-up influenced persistence');
  });

  await step('Canceling a form switch keeps an unfinished activity', () => {
    activityForm();
    accept = false;
    setField('activityName', '未寫完的活動');
    tab('home');
    assert(byId('activity').classList.contains('active') && byId('activityName').value === '未寫完的活動',
      'Canceling activity navigation lost the draft');
    accept = true;
    byId('cancelActivity').click();
  });

  await step('All four modes can switch while sharing saved records', () => {
    for (const mode of ['direction','combined','free','life']) {
      applyMode(mode);
      assert(readLife().mode === mode, 'Mode did not persist');
      tab('plan');
      const id = mode === 'life' ? 'lifePlan' : mode === 'combined' ? 'combinedPlan' : 'directionPlan';
      assert(!byId(id).hidden, 'Mode plan is not visible');
      if (mode === 'direction') {
        const checkbox = byId(id).querySelector('input[type="checkbox"]');
        checkbox.click();
        assert(readLife().direction.tasks['0-0'], 'Direction task choice was not saved');
      }
      assert(readLife().logs[date] && readActivities().length === 3, 'Changing mode lost records');
    }
    applyMode('direction');
    tab('plan');
    assert(byId('directionPlan').querySelector('input[type="checkbox"]').checked,
      'Direction task resets after switching modes');
  });

  const legacyDirection = {
    start: yesterday,
    tasks: {'0-1': true},
    daily: [{
      date: yesterday, energy: 0, mood: 7, interest: 10, high: '拍照', low: '下班', note: '原方向日誌',
      highPhoto: 'data:image/jpeg;base64,/9j/2Q==',
    }],
    activities: [{
      id: 'legacy-activity-1', date, name: '舊版活動', cat: '休息與生活', scores: [3, 4, 5, 6, 7], note: '',
    }],
  };
  const legacyLife = {
    start: yesterday,
    reviews: {'1': '原生活回顧'},
    logs: {[date]: {...readLife().logs[date], note: '另一個生活羅盤的同日紀錄'}},
  };

  await step('Invalid JSON and unsupported backup version leave storage untouched', async () => {
    settings();
    const before = localStorage.getItem(storageKey);
    for (const raw of ['{', {...legacyLife, version: 999}]) {
      await setBackup(raw);
      assert(byId('importPreview').hidden && byId('importStatus').textContent.includes('無法匯入'),
        'Invalid backup did not report an error');
    }
    assert(localStorage.getItem(storageKey) === before, 'Invalid backup changed storage');
  });

  await step('Direction file preview can cancel, then import and safely repeat', async () => {
    const before = localStorage.getItem(storageKey);
    await setBackup(legacyDirection);
    assert(!byId('importPreview').hidden && byId('importSummary').textContent.includes('方向練習'),
      'Direction preview missing');
    assert(localStorage.getItem(storageKey) === before, 'Preview modified storage before confirmation');
    byId('cancelImport').click();
    assert(byId('importPreview').hidden && localStorage.getItem(storageKey) === before, 'Cancel changed storage');
    await setBackup(legacyDirection);
    byId('confirmImport').click();
    const first = readLife();
    assert(first.direction.daily.length === 1 && first.direction.tasks['0-1'] && readActivities().length === 4,
      'Direction import failed to save all sections');
    assert(first.direction.daily[0].highPhoto === legacyDirection.daily[0].highPhoto,
      'Direction import lost the old photo');
    await setBackup(legacyDirection);
    byId('confirmImport').click();
    assert(readActivities().length === 4 && readLife().direction.daily.length === 1,
      'Repeated direction import duplicated records');
  });

  await step('Editing an old same-day record preserves its original next-day score', () => {
    activityForm();
    activityCard('舊版活動').querySelector('button').click();
    setField('activityName', '舊版活動更新');
    submitActivity();
    const edited = readActivities().find(item => item.id === 'legacy-activity-1');
    assert(edited.name === '舊版活動更新' && edited.scores[4] === 7, 'Editing removed previously saved score');
  });

  await step('Life backup with date collision preserves both records and existing start', async () => {
    settings();
    const before = readLife();
    await setBackup(legacyLife);
    byId('confirmImport').click();
    const after = readLife();
    assert(after.logs[date].note === before.logs[date].note && after.start === before.start,
      'Life import overwrote the current log or start date');
    assert(after.logAlternates.filter(item => item.date === date).length === 1 &&
      after.logAlternates[0].record.note === legacyLife.logs[date].note, 'Conflicting life log was not preserved');
    await setBackup(legacyLife);
    byId('confirmImport').click();
    assert(readLife().logAlternates.filter(item => item.date === date).length === 1,
      'Repeated life import duplicated historical record');
  });

  await step('Confirming a pending import cannot overwrite a newly saved daily edit', async () => {
    settings();
    const next = {...legacyDirection, tasks: {'1-0': true}, daily: [], activities: []};
    await setBackup(next);
    tab('log');
    setField('note', '預覽以後新寫的日誌');
    byId('saveLog').click();
    settings();
    byId('confirmImport').click();
    if (!byId('importPreview').hidden) byId('confirmImport').click();
    assert(readLife().logs[date].note === '預覽以後新寫的日誌',
      'Confirming an old preview overwrote newly saved data');
    assert(readLife().direction.tasks['1-0'], 'Confirm did not add the expected task');
  });

  await step('Quota failure keeps the activity draft and a retry saves it only once', () => {
    activityForm();
    const before = localStorage.getItem(storageKey);
    const original = Storage.prototype.setItem;
    setField('activityName', '活動草稿重試');
    selectActivityChoice('activityScore2', '0');
    try {
      Storage.prototype.setItem = () => { throw new Error('quota'); };
      submitActivity();
      assert(localStorage.getItem(storageKey) === before, 'Failed activity write changed storage');
      assert(byId('activityName').value === '活動草稿重試' && byId('activityScore2').querySelector('input:checked')?.value === '0',
        'Failed activity write cleared draft fields');
      assert(byId('activityStatus').textContent.includes('儲存失敗'), 'Missing activity write error');
    } finally {
      Storage.prototype.setItem = original;
    }
    submitActivity();
    const matches = readActivities().filter(entry => entry.name === '活動草稿重試');
    assert(matches.length === 1 && matches[0].scores[2] === 0, 'Retry did not save exactly one activity');
  });

  await step('A new activity survives a pending backup preview and failed import retry', async () => {
    settings();
    const imported = {...legacyDirection, daily: [], tasks: {}, activities: [
      {...legacyDirection.activities[0], id: 'retry-activity', name: '預覽的活動'},
    ]};
    await setBackup(imported);
    activityForm();
    setField('activityName', '預覽之後的新活動');
    submitActivity();
    settings();
    const before = localStorage.getItem(storageKey);
    const original = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = () => { throw new Error('quota'); };
      byId('confirmImport').click();
      if (!byId('importStatus').textContent.includes('無法儲存')) byId('confirmImport').click();
      assert(byId('importStatus').textContent.includes('無法儲存') && !byId('importPreview').hidden,
        'Failed import must report an error and retain a retryable preview');
      assert(localStorage.getItem(storageKey) === before, 'Failed import changed storage');
    } finally {
      Storage.prototype.setItem = original;
    }
    byId('confirmImport').click();
    for (const name of ['預覽的活動', '預覽之後的新活動']) {
      assert(readActivities().filter(entry => entry.name === name).length === 1,
        'Pending import lost or duplicated an activity');
    }
    assert(byId('importPreview').hidden, 'Retry left a stale preview active');
  });

  await step('A rejected file clears the previous valid preview and prevents stale confirmation', async () => {
    settings();
    const before = localStorage.getItem(storageKey);
    await setBackup({...legacyDirection, daily: [], activities: [], tasks: {'2-2': true}});
    assert(!byId('importPreview').hidden, 'The initial valid file was not staged');
    await setBackup({...legacyDirection, daily: [{...legacyDirection.daily[0], energy: 11}]});
    assert(byId('importPreview').hidden && byId('importStatus').textContent.includes('無法匯入'),
      'Out-of-range direction score was accepted');
    byId('confirmImport').click();
    assert(localStorage.getItem(storageKey) === before, 'An outdated import was still confirmable');
  });

  await step('I/O failure reading a new file invalidates the previous import preview', async () => {
    settings();
    const before = localStorage.getItem(storageKey);
    await setBackup({...legacyDirection, daily: [], activities: [], tasks: {'2-2': true}});
    assert(!byId('importPreview').hidden, 'The initial file was not staged');
    const picker = byId('importFile');
    setFiles(picker, new File(['unreadable'], 'corrupt.json', {type: 'application/json'}));
    Object.defineProperty(picker.files[0], 'text', {
      configurable: true,
      value: async () => { throw new Error('File could not be read'); },
    });
    await picker.onchange();
    assert(byId('importPreview').hidden && byId('importStatus').textContent.includes('無法讀取'),
      'Unreadable file left the previous preview visible');
    byId('confirmImport').click();
    assert(localStorage.getItem(storageKey) === before, 'Unreadable file left stale data confirmable');
  });

  await step('Declining delete preserves an activity, accepting deletes just that entry', () => {
    activityForm();
    const name = '預覽的活動';
    const before = readActivities();
    const remove = [...activityCard(name).querySelectorAll('button')].find(button =>
      button.textContent.includes('刪除'));
    assert(remove, 'Activity delete command not found');
    accept = false;
    remove.click();
    assert(JSON.stringify(readActivities()) === JSON.stringify(before), 'Canceled delete changed activities');
    accept = true;
    remove.click();
    assert(JSON.stringify(readActivities()) === JSON.stringify(before.filter(entry => entry.name !== name)),
      'Confirmed delete removed the wrong activity');
    tab('home');
  });

  await step('Cross-tab mutation is rejected and local input remains recoverable', () => {
    tab('log');
    const external = readLife();
    external.logs[date].note = '模擬另一分頁的修改';
    localStorage.setItem(storageKey, JSON.stringify(external));
    setField('note', '這裡還未儲存的草稿');
    byId('saveLog').click();
    assert(readLife().logs[date].note === '模擬另一分頁的修改', 'A stale tab overwrote another tab');
    assert(byId('note').value === '這裡還未儲存的草稿' && !byId('storageWarning').classList.contains('hidden'),
      'Conflict did not retain draft or inform the user');
  });
}

return results.join('\n') + '\n' + results.length + ' UI cases passed';
