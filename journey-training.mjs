const courseTitles = { seated: '一椅松风', standing: '站姿易筋经' };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function action(text, className, click) {
  const node = element('button', className, text);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

function illustration(src, lesson) {
  if (src) {
    const image = new Image(720, 1080);
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.src = src;
    return image;
  }
  const canvas = document.createElement('canvas');
  canvas.dataset.posePreview = lesson.id;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${lesson.name}动作示意`);
  return canvas;
}

export function mountJourneyTraining(host, { lessonsByMode, cardArt, onPractice, onDetails, onMaster }) {
  host.classList.add('journey-training');

  function lessonTile({ lesson, record, index }, course) {
    const article = element('article', 'journey-training-card');
    article.dataset.journeyLesson = lesson.id;
    const cover = element('div', 'journey-training-art');
    cover.append(illustration(index < 3 ? cardArt[index] : null, lesson));

    const body = element('div', 'journey-training-caption');
    const controls = element('div', 'journey-training-actions');
    const detail = action('看要领', 'text-button', () => onDetails(lesson, course));
    detail.dataset.journeyDetail = lesson.id;
    detail.setAttribute('aria-label', `查看${lesson.name}要领`);
    const replay = action('再练这式', 'button', () => onPractice(lesson, course));
    replay.dataset.journeyReplay = lesson.id;
    replay.setAttribute('aria-label', `再练${lesson.name}`);
    controls.append(replay, detail);
    body.append(element('h4', '', lesson.name), element('p', '', `已练 ${record.count} 次`), controls);
    article.append(cover, body);
    return article;
  }

  function masterTile(course) {
    const article = element('article', 'journey-training-card journey-training-master');
    article.dataset.journeyMaster = course;
    const cover = element('div', 'journey-training-art');
    cover.append(illustration(cardArt[3]));

    const body = element('div', 'journey-training-caption');
    const controls = element('div', 'journey-training-actions');
    const detail = action('查看合集', 'button', () => onMaster(course));
    detail.setAttribute('aria-label', `查看${courseTitles[course]}三式合集卡`);
    controls.append(detail);
    body.append(element('h4', '', '三式合集卡'), element('p', '', '前三式已合成'), controls);
    article.append(cover, body);
    return article;
  }

  function render(cards = {}) {
    const content = document.createDocumentFragment();
    for (const [course, lessons] of Object.entries(lessonsByMode)) {
      const owned = lessons.flatMap((lesson, index) => {
        const record = Object.hasOwn(cards, lesson.id) ? cards[lesson.id] : null;
        return record?.count > 0 ? [{ lesson, record, index }] : [];
      });
      if (!owned.length) continue;

      const section = element('section', 'journey-training-group');
      const heading = element('h3', '', courseTitles[course]);
      heading.id = `journey-training-${course}`;
      section.setAttribute('aria-labelledby', heading.id);
      const grid = element('div', 'journey-training-grid');
      const tiles = owned.map(entry => lessonTile(entry, course));
      if (owned.filter(entry => entry.index < 3).length === 3) tiles.splice(3, 0, masterTile(course));
      grid.append(...tiles);
      section.append(heading, grid);
      content.append(section);
    }

    if (!content.childElementCount) {
      const empty = element('div', 'journey-training-empty');
      const link = element('a', 'button primary', '去今日练习');
      link.href = './#modeChooser';
      link.dataset.page = 'home';
      empty.append(element('p', '', '完成第一式后，你的招式卡会出现在这里。'), link);
      content.append(empty);
    }

    host.replaceChildren(content);
  }

  return { render };
}
