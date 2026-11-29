'use strict';
let personalRecords = [];

function bindPersonal() {
  const area = $('content');
  area.insertAdjacentHTML(
    'beforeend',
    `<details class="workspace-details"><summary>匯入本地資料</summary>
    <label>ICS、CSV 或 RSS／Atom<input id="personalFile" type="file" accept=".ics,.csv,.xml,.rss"></label>
    <label>RSS／Atom（HTTPS）<input id="personalFeedUrl" type="url" placeholder="https://"></label>
    <button id="personalFetchFeed">擷取標題</button><select id="personalDestination" aria-label="內容位置"><option value="agenda">日程</option><option value="tasks">待辦</option><option value="noteBody">備箋</option></select>
    <button id="personalApply">填入目前內容</button><pre id="personalPreview"></pre>
    <p id="personalStatus" role="status" class="note"></p></details>`,
  );
  const stored = StudioCore.readJson(localStorage, 'epaper-personal-v1');
  if (Array.isArray(stored))
    personalRecords = stored.filter((r) => r && typeof r.title === 'string').slice(0, 1000);
  const summary = () => StudioCore.summarizePersonal(personalRecords, dateStr());
  function display() {
    const values = summary();
    changeText(
      'personalPreview',
      [...values.agenda, ...values.tasks, ...values.feed].slice(0, 15).join('\n') || '今日無匯入內容',
    );
  }
  function saveItems(items) {
    personalRecords = items.slice(0, 1000);
    try {
      localStorage.setItem('epaper-personal-v1', JSON.stringify(personalRecords));
    } catch {}
    display();
    changeText('personalStatus', '已儲存在此瀏覽器');
  }
  $('personalFile').onchange = async () => {
    try {
      const file = $('personalFile').files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) throw Error('檔案上限為 2 MiB');
      const content = await file.text();
      if (/\.ics$/i.test(file.name)) saveItems(StudioCore.parseIcs(content));
      else if (/\.csv$/i.test(file.name)) saveItems(StudioCore.parseCsv(content));
      else
        saveItems(StudioCore.readFeedDocument(new DOMParser().parseFromString(content, 'application/xml')));
    } catch (error) {
      changeText('personalStatus', error.message);
    }
  };
  $('personalFetchFeed').onclick = async () => {
    try {
      const url = $('personalFeedUrl').value.trim();
      const result = await getText(url, { directOnly: true });
      saveItems(StudioCore.readFeedDocument(new DOMParser().parseFromString(result, 'application/xml')));
    } catch (error) {
      changeText('personalStatus', StudioCore.normalizeError(error, 'RSS').message);
    }
  };
  $('personalApply').onclick = () => {
    const { agenda, tasks, feed } = summary(),
      id = $('personalDestination').value;
    const data = (id === 'agenda' ? agenda : id === 'tasks' ? tasks : feed).join('\n');
    if (!data) {
      changeText('personalStatus', '所選類型暫無可用內容');
      return;
    }
    if ($(id).value && !confirm('以匯入內容取代現有文字？')) return;
    $(id).value = data;
    changeField(id);
    setTemplate(id === 'noteBody' ? 'note' : 'daily');
    changeText('personalStatus', '已填入目前模板');
  };
  display();
}
