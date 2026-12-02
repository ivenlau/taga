import { icon } from '../icons.js';
import { $, PAGER, api, confirmAction, emptyState, esc, fmtTime, kv, listenPage, pageEl, pagerBar, pagerClick, previewModal, toast } from '../core.js';
import { TYPE_OPTIONS } from './memories.js';

const SOURCE_KINDS = ['file', 'line', 'symbol', 'url', 'commit', 'test', 'tool_call'];

export async function renderPacks() {
  const [data, packData] = await Promise.all([api('/api/jobs'), api('/api/packs').catch(() => ({ items: [] }))]);
  const jobs = data.items.filter((job) => String(job.kind).includes('knowledge'));
  const plimit = 8;
  let poffset = PAGER.packs || 0;
  if (poffset >= jobs.length) { poffset = 0; PAGER.packs = 0; }
  const jobsPage = jobs.slice(poffset, poffset + plimit);
  pageEl.innerHTML = `
    <div class="banner info">${icon('info', 15, 'var(--info)')}知识包是领域模块：内置 writing / research / office，也可自定义添加；支持启用 / 停用、定义预览与自定义增删，采集证据经 pack 记录并生成建议。</div>
    <div class="card">
      <div class="card-head"><h2>知识包</h2><div class="spacer"></div>
        <button class="btn small primary" id="pack-new">新建知识包</button>
        <span class="mono small faint">DomainPackService</span></div>
      ${packData.items.length === 0 ? emptyState('暂无知识包', 'package') : `
      <table>
        <thead><tr><th class="mono">pack</th><th class="mono">名称</th><th class="mono">范围</th><th class="mono">状态</th><th></th></tr></thead>
        <tbody>
          ${packData.items.map((pack) => `<tr>
            <td class="mono">${esc(pack.id)}${pack.custom ? ' <span class="badge info"><span class="dot"></span>custom</span>' : ''}</td>
            <td>${esc(pack.name || pack.title || pack.id)}</td>
            <td class="mono faint">${esc(pack.contextSection || pack.domain || '—')}</td>
            <td><span class="badge ${pack.enabled ? 'ok' : 'neutral'}"><span class="dot"></span>${pack.enabled ? 'enabled' : 'disabled'}</span></td>
            <td><div class="row" style="gap:8px;justify-content:flex-end">
              <button class="btn small" data-pack-preview="${esc(pack.id)}">预览</button>
              <button class="btn small" data-pack="${esc(pack.id)}" data-enabled="${pack.enabled ? 'false' : 'true'}">${pack.enabled ? '停用' : '启用'}</button>
              ${pack.custom ? `<button class="btn small danger" data-pack-remove="${esc(pack.id)}">删除</button>` : ''}
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table>`}
    </div>
    <div class="card">
      <div class="card-head"><h2>摄取知识</h2><div class="spacer"></div>
        <span class="mono small faint">多个条目用 --- 分隔 · 首行作为标题</span>
        <button class="btn small" id="ingest-expand" title="放大编辑">${icon('maximize', 14)}</button></div>
      <textarea id="ingest-text" style="min-height:240px;resize:vertical" placeholder="粘贴 Markdown 知识条目，或拖放 .md / .txt 文件填充。例如：&#10;&#10;## 发布流程&#10;发布前必须执行 release:smoke…&#10;&#10;---&#10;&#10;## 路径比较&#10;Windows 路径比较前需归一化…"></textarea>
      <div class="row">
        <select id="ingest-pack" style="max-width:220px">
          <option value="">不关联知识包</option>
          ${packData.items.map((pack) => `<option value="${esc(pack.id)}">${esc(pack.id)}</option>`).join('')}
        </select>
        <select id="ingest-type" style="max-width:160px">
          ${TYPE_OPTIONS.map((t) => `<option ${t === 'lessons' ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <div class="spacer"></div>
        <button class="btn primary" id="ingest-run">摄取为 draft</button>
      </div>
      <div class="banner warn">生成 draft 记忆（不直接进入召回，需到审核队列确认）；命中敏感值规则的内容会被整体拒绝且不落盘。</div>
    </div>
    <div class="card">
      <div class="card-head"><h2>摄取任务队列</h2><div class="spacer"></div><span class="mono small faint">jobs · knowledge.*</span></div>
      ${jobs.length === 0 ? emptyState('暂无摄取任务', 'inbox') : `
      <table>
        <thead><tr><th class="mono">任务</th><th class="mono">来源</th><th class="mono">状态</th><th class="mono">生成</th><th class="mono">时间</th></tr></thead>
        <tbody>
          ${jobsPage.map((job) => `<tr>
            <td class="mono">${esc(job.id)}</td><td class="mono">${esc(job.kind)}</td>
            <td><span class="badge ${job.status === 'dead' || job.status === 'failed' ? 'danger' : 'info'}">${esc(job.status)}</span></td>
            <td class="mono faint">draft 候选</td>
            <td class="mono faint">${fmtTime(job.updatedAt || job.createdAt).slice(0, 16)}</td></tr>`).join('')}
        </tbody>
      </table>`}
      ${jobs.length > plimit ? pagerBar('packs', jobs.length, poffset, plimit) : ''}
    </div>`;
  listenPage( async (event) => {
    if (pagerClick(event, 'packs', plimit, renderPacks)) return;
    const preview = event.target.closest('[data-pack-preview]');
    if (preview) {
      const pack = packData.items.find((item) => item.id === preview.dataset.packPreview);
      if (pack) previewModal({
        title: pack.title || pack.name || pack.id,
        sub: `${pack.id} · ${pack.enabled ? 'enabled' : 'disabled'}`,
        html: kv([
          ['默认记忆类型', pack.defaultMemoryType || '—'],
          ['上下文段', pack.contextSection || '—'],
          ['支持来源', (pack.sourceKinds || []).join(' · ') || '—'],
          ['隐私默认', pack.privacyDefault || 'private'],
          ['定义来源', pack.custom ? '自定义（Brain 数据库）' : '内置（随发行）'],
        ]),
      });
      return;
    }
    const removeBtn = event.target.closest('[data-pack-remove]');
    if (removeBtn) {
      const pack = packData.items.find((item) => item.id === removeBtn.dataset.packRemove);
      if (!pack) return;
      const confirmed = await confirmAction({
        title: '删除自定义知识包',
        sub: pack.id,
        body: `将移除知识包定义「${pack.title || pack.id}」。已生成的证据、候选与审计记录不受影响。`,
        impact: ['定义从 Brain 数据库移除', '该 pack 不再参与采集与上下文建议'],
        confirmLabel: '删除',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api(`/api/packs/${pack.id}/remove`, { method: 'POST', body: '{}' });
        toast('ok', '已删除', `知识包 ${pack.id} 已移除`, '查看审计');
        renderPacks();
      } catch (error) { toast('danger', '删除失败', error.message); }
      return;
    }
    const btn = event.target.closest('[data-pack]');
    if (!btn) return;
    try {
      await api(`/api/packs/${btn.dataset.pack}/toggle`, { method: 'POST', body: JSON.stringify({ enabled: btn.dataset.enabled === 'true' }) });
      toast('ok', '已写入审计', `actor=web · pack.toggle · ${btn.dataset.pack}`, '查看审计');
      renderPacks();
    } catch (error) { toast('danger', '操作失败', error.message); }
  });
  $('#pack-new').addEventListener('click', () => openNewPackModal());
  $('#ingest-expand').addEventListener('click', () => openIngestEditor());
  wireFileDrop($('#ingest-text'));
  $('#ingest-run').addEventListener('click', async () => {
    const text = $('#ingest-text').value.trim();
    if (!text) { toast('warn', '内容为空', '先粘贴要摄取的 Markdown 内容'); return; }
    try {
      const result = await api('/api/knowledge/ingest', {
        method: 'POST',
        body: JSON.stringify({
          text,
          type: $('#ingest-type').value,
          ...($('#ingest-pack').value ? { packId: $('#ingest-pack').value } : {}),
        }),
      });
      toast('ok', '已写入审计', `actor=web · knowledge.ingest · 生成 ${result.count} 条 draft`, '去审核队列');
      renderPacks();
    } catch (error) {
      toast('danger', '摄取被拒绝', error.message);
    }
  });
}

/* ---------- 放大编辑 / 拖放填充 / 新建知识包 ---------- */

function openIngestEditor() {
  const main = $('#ingest-text');
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop">
      <div class="modal" style="width:80vw;max-width:80vw;height:82vh;max-height:82vh">
        <div class="modal-head">
          <div class="icon-circle">${icon('book', 18)}</div>
          <div style="flex:1"><h3>摄取知识</h3><div class="mono small faint">多个条目用 --- 分隔 · 可拖放 .md / .txt 文件填充</div></div>
        </div>
        <textarea id="ingest-editor" style="flex:1 1 auto;min-height:0;resize:none;font-family:'JetBrains Mono',Consolas,monospace;font-size:13px" placeholder="粘贴 Markdown 知识条目…"></textarea>
        <div class="actions">
          <button class="btn" id="modal-cancel">取消</button>
          <button class="btn primary" id="modal-ok">应用</button>
        </div>
      </div>
    </div>`;
  const editor = $('#ingest-editor');
  editor.value = main.value;
  wireFileDrop(editor);
  $('#modal-cancel').addEventListener('click', () => { $('#modal-root').innerHTML = ''; });
  $('#modal-ok').addEventListener('click', () => {
    main.value = editor.value;
    $('#modal-root').innerHTML = '';
    toast('ok', '已应用', '编辑内容已同步到摄取文本框');
  });
}

function wireFileDrop(el) {
  el.addEventListener('dragover', (event) => { event.preventDefault(); el.style.borderColor = 'var(--accent)'; });
  el.addEventListener('dragleave', () => { el.style.borderColor = ''; });
  el.addEventListener('drop', async (event) => {
    event.preventDefault();
    el.style.borderColor = '';
    const files = [...(event.dataTransfer?.files ?? [])].filter((file) => /\.(md|txt|markdown)$/i.test(file.name));
    if (files.length === 0) { toast('warn', '未读取文件', '仅支持拖放 .md / .txt 文件'); return; }
    try {
      const chunks = await Promise.all(files.map((file) => file.text()));
      const filled = chunks.join('\n\n---\n\n');
      el.value = el.value.trim().length === 0 ? filled : `${el.value.replace(/\s+$/, '')}\n\n---\n\n${filled}`;
      toast('ok', '已填充', `读取 ${files.length} 个文件（${files.map((file) => file.name).join('、')}）`);
    } catch (error) { toast('danger', '读取失败', error.message); }
  });
}

function openNewPackModal() {
  $('#modal-root').innerHTML = `
    <div class="modal-backdrop">
      <div class="modal">
        <div class="modal-head">
          <div class="icon-circle">${icon('package', 18)}</div>
          <div style="flex:1"><h3>新建知识包</h3><div class="mono small faint">自定义领域模块 · 定义存于 Brain 数据库</div></div>
        </div>
        <label class="field">pack id（小写字母开头，可含数字与 -）
          <input id="np-id" placeholder="teaching" autocomplete="off"></label>
        <label class="field">名称
          <input id="np-title" placeholder="Teaching" autocomplete="off"></label>
        <label class="field">默认记忆类型
          <select id="np-type">${TYPE_OPTIONS.map((t) => `<option ${t === 'lessons' ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="field">上下文段
          <input id="np-section" placeholder="Teaching procedures and lesson plans" autocomplete="off"></label>
        <div class="field">
          <span>支持来源（点选）</span>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            ${SOURCE_KINDS.map((kind) => `<span class="chip${['file', 'line', 'url'].includes(kind) ? ' on' : ''}" data-np-kind="${kind}">${kind}</span>`).join('')}
          </div>
        </div>
        <div class="actions">
          <button class="btn" id="modal-cancel">取消</button>
          <button class="btn primary" id="modal-ok">创建</button>
        </div>
      </div>
    </div>`;
  $('#modal-root').querySelectorAll('[data-np-kind]').forEach((chip) => chip.addEventListener('click', () => chip.classList.toggle('on')));
  $('#modal-cancel').addEventListener('click', () => { $('#modal-root').innerHTML = ''; });
  $('#modal-ok').addEventListener('click', async () => {
    const id = $('#np-id').value.trim();
    const sourceKinds = [...$('#modal-root').querySelectorAll('[data-np-kind].on')].map((chip) => chip.dataset.npKind);
    try {
      await api('/api/packs', {
        method: 'POST',
        body: JSON.stringify({
          id,
          title: $('#np-title').value.trim(),
          defaultMemoryType: $('#np-type').value,
          sourceKinds,
          contextSection: $('#np-section').value.trim(),
        }),
      });
      $('#modal-root').innerHTML = '';
      toast('ok', '已创建', `自定义知识包 ${id} 已写入`, '查看审计');
      renderPacks();
    } catch (error) { toast('danger', '创建失败', error.message); }
  });
}

/* ---------- S12 系统与设置 ---------- */
