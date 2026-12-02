import { dailyScore, summarize } from './vitality-model.mjs';
import { todayInChina } from './season-calendar.mjs';
import { focusCreditsKey } from '../focus-timer.mjs';
import { readVitalityInputs, readVitalityRecords, vitalityRecordPrefix } from './vitality-store.mjs';

const panel = document.getElementById('vitalityPanel');
const organNames = {
  heart: ['心', 'Heart'], liver: ['肝', 'Liver'], spleen: ['脾', 'Spleen'],
  lung: ['肺', 'Lung'], kidney: ['肾', 'Kidney'],
};
const labels = {
  bedtime: ['入睡时间', 'Bedtime'], sleep: ['睡眠时长', 'Sleep'],
  water: ['饮水量', 'Water'], walk: ['步行', 'Walking'], exercise: ['锻炼', 'Exercise'],
};
const startingGoals = { targetBedtime: '23:00', targetSleepHours: 8, targetWaterMl: 1500 };
const isEnglish = () => document.documentElement.lang.startsWith('en');
const t = (zh, en) => isEnglish() ? en : zh;
const $ = selector => panel.querySelector(selector);
const signed = value => value > 0 ? '+' + value : String(value);
const format = value => value.toLocaleString(isEnglish() ? 'en' : 'zh-CN', {maximumFractionDigits: 2});

let records = {};
let practiceDays = new Set();
let focusDays = new Map();
let state;
let refreshId = 0;
let loadedVersion;
let notice = null;

function activitySelect(name) {
  return `<select name="${name}"><option value="">${t('未记录', 'Unrecorded')}</option><option value="yes">${t('已完成', 'Done')}</option><option value="no">${t('未完成', 'Not done')}</option></select>`;
}

function mount() {
  const expanded = $('#vProjection')?.open ?? false;
  const draft = $('#vQuestion')?.dataset.edited
    ? {title: $('#vQuestion').value, body: $('#vQuestionBody').value} : null;
  panel.innerHTML = `
    <section class="v-card" aria-labelledby="vTitle">
      <div class="v-overview">
        <figure class="v-portrait"><img src="assets/gif/idle.gif" alt="${t('刘看山', 'Liu Kanshan')}"></figure>
        <div class="v-status">
          <h3 id="vTitle">${t('看山的气血值', 'Kanshan’s vitality')}</h3>
          <div class="v-reading"><strong id="vValue">50</strong><span>/ 100</span></div>
          <progress id="vMeter" max="100" value="50" aria-labelledby="vTitle"></progress>
          <p id="vToday"></p>
        </div>
        <div class="v-organs">
          <h4>${t('五脏养成', 'Organ collection')}</h4>
          <ul>${Object.entries(organNames).map(([key, name]) => `<li><span>${t(...name)}</span><progress max="100" value="50" aria-label="${t(...name)}"></progress><output data-organ="${key}">50</output></li>`).join('')}</ul>
        </div>
      </div>
      <div class="v-actions"><div><button type="button" class="ink-button" id="vRecord">${t('记一笔', 'Log a day')}</button></div>
      <small>${t('角色养成积分，仅保存在本机浏览器。', 'Game points saved in this browser.')}</small></div>
      <p id="vNotice" class="v-notice" role="status"></p>
    </section>
    <details id="vProjection" class="v-projection">
      <summary>${t('习惯手记 · 去知乎聊聊二十年后的变化', 'Habit journal · A question for Zhihu')}</summary>
      <div class="v-projection-body">
        <p class="v-help">${t('对照最近两段各 14 天的睡眠与活动。统计只采用有记录的项目，草稿只引用汇总。', 'Compare sleep and activity across two 14-day periods. Only logged entries count, and the draft uses summaries.')}</p>
        <div id="vHabitTrend" class="v-habit-trend"></div>
        <section class="v-question" aria-labelledby="vQuestionHeading">
          <h3 id="vQuestionHeading">${t('知乎提问草稿', 'Zhihu question draft')}</h3>
          <label>${t('问题标题', 'Question title')}<input id="vQuestion" maxlength="100"></label>
          <label>${t('补充说明', 'Details')}<textarea id="vQuestionBody" rows="5"></textarea></label>
          <div class="v-form-actions">
            <button type="button" class="ink-button" id="vCopyQuestion">${t('复制提问草稿', 'Copy question draft')}</button>
            <a href="https://www.zhihu.com/" target="_blank" rel="noopener noreferrer">${t('打开知乎', 'Open Zhihu')}</a>
          </div>
          <p id="vQuestionNotice" class="v-help" role="status"></p>
        </section>
      </div>
    </details>
    <dialog id="vDialog" aria-labelledby="vFormTitle">
      <form id="vForm"><header class="v-form-head"><h3 id="vFormTitle">${t('每日记录', 'Daily record')}</h3><button type="button" class="v-close" aria-label="${t('关闭记录', 'Close record')}">×</button></header>
        <label class="v-date">${t('记录日期', 'Record date')}<input name="date" type="date" required></label>
        <p class="v-help">${t('按起床日记下昨夜睡眠，饮水、步行和锻炼按当天填写。可以只填一项。', 'Log last night’s sleep on the day you wake up. Log water and activities for that day. Any field may be left blank.')}</p>
        <div class="v-fields">
          <label>${t('昨晚入睡时间', 'Bedtime last night')}<input name="bedtime" type="time"></label>
          <label>${t('睡眠时长（小时）', 'Sleep (hours)')}<input name="sleepHours" type="number" min="0" max="24" step="any" inputmode="decimal"></label>
          <label>${t('饮水量（毫升）', 'Water (mL)')}<input name="waterMl" type="number" min="0" step="1" inputmode="numeric"></label>
          <label>${t('步行', 'Walk')}${activitySelect('walk')}</label>
          <label>${t('锻炼', 'Exercise')}${activitySelect('exercise')}</label>
          <label>${t('活动积分记入', 'Assign activity points to')}<select name="organ">${Object.entries(organNames).map(([key, name]) => `<option value="${key}">${t(...name)}</option>`).join('')}</select></label>
        </div>
        <p id="vAuto" class="v-help" hidden></p>
        <details class="v-goals"><summary>${t('我的游戏目标与计分规则', 'My game targets and scoring')}</summary>
          <div class="v-fields"><label>${t('目标入睡时间', 'Target bedtime')}<input name="targetBedtime" type="time" required></label>
          <label>${t('目标睡眠（小时）', 'Target sleep (hours)')}<input name="targetSleepHours" type="number" min="0.01" max="24" step="any" required></label>
          <label>${t('目标饮水（毫升）', 'Target water (mL)')}<input name="targetWaterMl" type="number" min="1" step="1" required></label></div>
          <p class="v-help">${t('入睡在目标前后半小时内、睡眠或饮水达到自定目标，各 +1；填了但未达到，各 −1。步行和轻松锻炼各自完成记 +1，未完成记 −1。当天有番茄跟练时，锻炼积分按每次完成 +2 计。步行和锻炼也计入所选的五脏栏。空白记 0。气血值每天最多加减 5 分，血条从 50 起，上下限为 100 和 0。', 'Bedtime within 30 minutes of target, and sleep or water at or above your targets, each earn +1. A logged miss scores −1. Walking and relaxed exercise each score +1 if done or −1 if marked not done. On days with Pomodoro practice, exercise earns +2 per completed break. Walking and exercise also count toward your chosen organ meter. Blanks score 0. Vitality changes by up to 5 points per day. Meters start at 50 and range from 0 to 100.')}</p>
        </details>
        <p id="vPreview" class="v-preview" aria-live="polite"></p>
        <p id="vError" role="alert"></p>
        <div class="v-form-actions"><button type="submit" class="ink-button">${t('保存记录', 'Save record')}</button><button type="button" class="v-text-button v-cancel">${t('取消', 'Cancel')}</button></div>
      </form>
    </dialog>`;
  $('#vProjection').open = expanded;
  if (draft) {
    $('#vQuestion').value = draft.title;
    $('#vQuestionBody').value = draft.body;
    $('#vQuestion').dataset.edited = 'yes';
  }
  for (const field of [$('#vQuestion'), $('#vQuestionBody')]) {
    field.addEventListener('input', () => { $('#vQuestion').dataset.edited = 'yes'; });
  }
  $('#vCopyQuestion').addEventListener('click', async () => {
    const title = $('#vQuestion');
    const body = $('#vQuestionBody');
    try {
      await navigator.clipboard.writeText([title.value, body.value].filter(Boolean).join('\n\n'));
      $('#vQuestionNotice').textContent = t('已复制。你可以到知乎新建提问，粘贴并核对后发布。', 'Copied. Paste into a new question on Zhihu, review it, and publish when ready.');
    } catch {
      body.focus();
      body.select();
      $('#vQuestionNotice').textContent = t('请手动复制标题和补充说明。','Please copy the title and details manually.');
    }
  });
  $('#vRecord').addEventListener('click', () => {
    loadDate(todayInChina());
    $('#vDialog').showModal();
  });
  $('.v-close').onclick = $('.v-cancel').onclick = () => $('#vDialog').close();
  const form = $('#vForm');
  form.elements.date.addEventListener('change', () => {
    if (form.elements.date.validity.valid) loadDate(form.elements.date.value);
  });
  form.addEventListener('input', preview);
  form.addEventListener('submit', save);
  draw();
}

function loadDate(date) {
  const form = $('#vForm');
  const fields = form.elements;
  const existing = records[date] || {};
  const previous = Object.keys(records).filter(key => key < date).sort().pop();
  loadedVersion = JSON.stringify(records[date] ?? null);
  fields.date.max = todayInChina();
  fields.date.value = date;
  for (const [name, initial] of Object.entries(startingGoals)) {
    fields[name].value = existing[name] ?? records[previous]?.[name] ?? initial;
  }
  for (const name of ['bedtime','sleepHours','waterMl']) fields[name].value = existing[name] ?? '';
  for (const name of ['walk','exercise']) {
    fields[name].value = existing[name] === true ? 'yes' : existing[name] === false ? 'no' : '';
  }
  fields.organ.value = Object.hasOwn(organNames, existing.organ) ? existing.organ : 'heart';
  $('.v-goals').open = false;
  $('#vError').textContent = '';
  syncPractice();
}

function syncPractice() {
  const fields = $('#vForm').elements;
  const date = fields.date.value;
  const focusBreaks = focusDays.get(date) ?? 0;
  const done = focusBreaks > 0 || practiceDays.has(date);
  const wasDisabled = fields.exercise.disabled;
  fields.exercise.disabled = done;
  if (done) fields.exercise.value = 'yes';
  if (!done && wasDisabled) {
    const saved = records[date]?.exercise;
    fields.exercise.value = saved === true ? 'yes' : saved === false ? 'no' : '';
  }
  const auto = $('#vAuto');
  auto.hidden = !done;
  auto.textContent = focusBreaks
    ? t(`当天完成 ${focusBreaks} 次番茄跟练，锻炼自动记 +${focusBreaks * 2}。`,
      `Pomodoro exercise: +${focusBreaks * 2} for ${focusBreaks} completed ${focusBreaks === 1 ? 'break' : 'breaks'}.`)
    : t('当天已完成站内跟练，锻炼自动记 +1。', 'A completed practice in the app already counts as +1 for exercise.');
  preview();
}

function readForm() {
  const f = $('#vForm').elements;
  const activity = field => field.value === '' ? null : field.value === 'yes';
  const number = field => Number.isFinite(field.valueAsNumber) ? field.valueAsNumber : null;
  return {
    bedtime: f.bedtime.value || null, targetBedtime: f.targetBedtime.value,
    sleepHours: number(f.sleepHours), targetSleepHours: number(f.targetSleepHours),
    waterMl: number(f.waterMl), targetWaterMl: number(f.targetWaterMl),
    walk: activity(f.walk),
    exercise: f.exercise.disabled ? (records[f.date.value]?.exercise ?? null) : activity(f.exercise),
    organ: f.organ.value,
  };
}

function preview() {
  const date = $('#vForm').elements.date.value;
  const score = dailyScore(readForm(), practiceDays.has(date), focusDays.get(date));
  const parts = Object.entries(score.parts).filter(([, n]) => n)
    .map(([key, n]) => t(...labels[key]) + ' ' + signed(n)).join(' · ');
  $('#vPreview').textContent = t('当日合计 ', 'Day total ') + signed(score.total) + (parts ? '　' + parts : '');
}

function save(event) {
  event.preventDefault();
  const date = $('#vForm').elements.date.value;
  if (!date || date > todayInChina()) return;
  try {
    const current = readVitalityRecords();
    if (JSON.stringify(current[date] ?? null) !== loadedVersion) {
      records = current;
      loadDate(date);
      $('#vError').textContent = t('这天的记录刚有更新，已载入最新内容。请核对后再保存。', 'This day changed in another tab. Review the reloaded record before saving.');
      return;
    }
    const entry = readForm();
    window.localStorage.setItem(vitalityRecordPrefix + date, JSON.stringify(entry));
    records = {...current, [date]: entry};
  } catch {
    $('#vError').textContent = t('浏览器未能保存，请检查本地存储后重试。', 'Could not save. Check browser storage and try again.');
    return;
  }
  notice = [date + ' 的记录已保存。', 'Saved the record for ' + date + '.'];
  $('#vDialog').close();
  draw();
}

function drawHabitTrend(today) {
  const periods = [[], []];
  const todayMs = Date.parse(today);
  for (let offset = 0; offset < 28; offset++) {
    const date = new Date(todayMs - offset * 86400000).toISOString().slice(0, 10);
    const entry = records[date] || {};
    const inApp = practiceDays.has(date) || (focusDays.get(date) ?? 0) > 0;
    periods[offset < 14 ? 0 : 1].push({
      sleep: entry.sleepHours, walk: entry.walk, exercise: inApp ? true : entry.exercise,
    });
  }
  const items = [
    { key: 'sleep', label: t('平均睡眠', 'Average sleep'), duration: true },
    { key: 'walk', label: t('步行完成率', 'Walk completion') },
    { key: 'exercise', label: t('锻炼完成率', 'Exercise completion') },
  ];
  const result = items.map(item => {
    const values = periods.map(days => days.map(day => day[item.key]).filter(value =>
      item.duration ? Number.isFinite(value) : typeof value === 'boolean'));
    const averages = values.map(list => list.length ? list.reduce((sum, value) => sum + Number(value), 0) / list.length : null);
    const [recent, previous] = averages;
    const delta = averages.includes(null) ? null : (recent - previous) * (item.duration ? 1 : 100);
    const unit = item.duration ? t(' 小时',' h') : t(' 个百分点',' pp');
    const current = recent === null ? t('暂无记录', 'No entries')
      : (item.duration ? format(recent) + t(' 小时',' h') : format(recent * 100) + '%') + t(' · 记录 '+values[0].length+' 天',' · '+values[0].length+' days');
    const change = delta === null ? t('两段都有记录后显示变化', 'Comparison needs entries in both periods')
      : t('较前 14 天 ', 'vs previous 14 days: ') + (delta > 0 ? '+' : delta < 0 ? '−' : '') + format(Math.abs(delta)) + unit;
    return {label: item.label, current, change, recent};
  });
  $('#vHabitTrend').innerHTML = result.map(row =>
    `<article><h4>${row.label}</h4><strong>${row.current}</strong><small>${row.change}</small></article>`).join('');
  if ($('#vQuestion').dataset.edited) return;
  const logged = result.filter(row => row.recent !== null);
  $('#vQuestion').value = t('久坐上班族，把这些睡眠和运动习惯坚持二十年，可能带来哪些变化？',
    'What might change over 20 years if a desk worker keeps these sleep and activity habits?');
  $('#vQuestionBody').value = [
    t('我平时久坐办公，想看看长期坚持日常活动和规律作息，可能有哪些益处。', 'I work at a desk and would like to understand the long-term benefits of regular sleep and activity.'),
    logged.length ? t('最近 14 天的记录：','My last 14 days: ') + logged.map(row => row.label + ' ' + row.current).join('；')
      : t('我刚开始记录睡眠、步行和锻炼，想知道哪些变化值得跟踪。', 'I have just started logging sleep, walking and exercise. What changes are worth tracking?'),
    t('如果把这些习惯长期维持下去，哪些变化有研究支持？我也想听听上班族如何坚持，以及你们实际观察到了什么。', 'Which long-term changes are supported by research? I would also like to hear what other desk workers have noticed and how they kept going.'),
  ].join('\n\n');
}

function draw() {
  const today = todayInChina();
  const focusBreaks = focusDays.get(today) ?? 0;
  state = summarize(records, practiceDays, today, focusDays);
  $('#vValue').textContent = state.value;
  $('#vMeter').value = state.value;
  let todayLabel = state.today.count ? t('今日 ', 'Today ') + signed(state.today.total) : t('今日尚无记录', 'No entry today');
  if (focusBreaks) todayLabel += t(` · 番茄跟练 +${focusBreaks * 2}`, ` · Pomodoro exercise +${focusBreaks * 2}`);
  $('#vToday').textContent = todayLabel;
  for (const output of panel.querySelectorAll('[data-organ]')) {
    const n = state.organs[output.dataset.organ];
    output.value = n;
    output.previousElementSibling.value = n;
  }
  $('#vNotice').textContent = notice ? t(...notice) : '';
  drawHabitTrend(today);
}

async function refresh() {
  const request = ++refreshId;
  const inputs = await readVitalityInputs();
  if (request !== refreshId) return;
  if (inputs.storageUnavailable) notice = ['浏览器的本地存储暂不可用。', 'Browser storage is unavailable.'];
  else records = inputs.records;
  focusDays = inputs.focusDays;
  practiceDays = inputs.practiceDays;
  draw();
  if ($('#vDialog').open) syncPractice();
}

mount();
refresh();
window.addEventListener('qimai-atlas-day-change', () => {
  $('#vForm').elements.date.max = todayInChina();
  refresh();
});
window.addEventListener('pageshow', refresh);
window.addEventListener('qimai-diary-change', refresh);
window.addEventListener('qimai-focus-break-change', refresh);
window.addEventListener('storage', e => {
  if (e.key === null || e.key === focusCreditsKey || e.key.startsWith(vitalityRecordPrefix)) refresh();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
new MutationObserver(() => { if (!$('#vDialog').open) mount(); }).observe(document.documentElement, {
  attributes: true, attributeFilter: ['lang'],
});
