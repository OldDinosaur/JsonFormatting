import * as vscode from 'vscode';

let currentPanel: JsonFormatterPanel | undefined;

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('jsonFormatter.open', () => {
      // 如果已有面板，则聚焦
      if (currentPanel) {
        currentPanel.panel.reveal(vscode.ViewColumn.Beside);
        return;
      }

      // 读取当前编辑器内容作为初始输入
      const editor = vscode.window.activeTextEditor;
      const initialText = editor?.document.getText() ?? '';

      currentPanel = new JsonFormatterPanel(initialText, context);
      currentPanel.panel.onDidDispose(() => {
        currentPanel = undefined;
      });
    })
  );
}

export function deactivate() {
  currentPanel?.dispose();
}

// ============================================================
// Webview Panel
// ============================================================

class JsonFormatterPanel {
  readonly panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];

  constructor(initialText: string, context: vscode.ExtensionContext) {
    this.panel = vscode.window.createWebviewPanel(
      'jsonFormatter',
      'JSON Formatter',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    this.panel.webview.html = this.getHtml(initialText);
    this.panel.iconPath = new vscode.ThemeIcon('json');

    // 接收 webview 消息
    this.panel.webview.onDidReceiveMessage(
      (msg: { command: string; text: string }) => {
        switch (msg.command) {
          case 'copyToEditor': {
            const editor = vscode.window.activeTextEditor;
            if (editor) {
              editor.edit((edit) => {
                const fullRange = new vscode.Range(
                  editor.document.positionAt(0),
                  editor.document.positionAt(editor.document.getText().length)
                );
                edit.replace(fullRange, msg.text);
              });
              vscode.window.showInformationMessage('已将格式化结果写入编辑器');
            }
            break;
          }
          case 'showTypeInNewFile': {
            vscode.workspace.openTextDocument({
              content: msg.text,
              language: 'typescript',
            }).then((doc) => {
              vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
            });
            break;
          }
        }
      },
      null,
      this.disposables
    );
  }

  dispose() {
    this.panel.dispose();
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }

  // ============================================================
  // 生成完整 HTML（含 CSS + JS，所有逻辑在浏览器端完成）
  // ============================================================
  private getHtml(initialText: string): string {
    // 转义初始文本，安全嵌入 HTML
    const escaped = initialText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    return /*html*/ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>JSON Formatter Pro</title>
<style>
  :root {
    --bg: var(--vscode-editor-background);
    --fg: var(--vscode-editor-foreground);
    --border: var(--vscode-panel-border, #3c3c3c);
    --accent: var(--vscode-button-background, #0e639c);
    --accent-hover: var(--vscode-button-hoverBackground, #1177bb);
    --accent-fg: var(--vscode-button-foreground, #fff);
    --input-bg: var(--vscode-input-background, #3c3c3c);
    --input-fg: var(--vscode-input-foreground, #ccc);
    --error: #f44747;
    --success: #6a9955;
    --warning: #cca700;
    --card-bg: var(--vscode-sideBar-background, #252526);
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    background: var(--bg);
    color: var(--fg);
    font-family: var(--vscode-editor-font-family, 'Consolas', 'Courier New', monospace);
    font-size: 13px;
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* ---- 顶部工具栏 ---- */
  .toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    background: var(--card-bg);
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .toolbar .btn {
    background: var(--accent);
    color: var(--accent-fg);
    border: none;
    padding: 5px 12px;
    border-radius: 3px;
    cursor: pointer;
    font-size: 12px;
    font-family: inherit;
    white-space: nowrap;
    transition: background 0.15s;
  }
  .toolbar .btn:hover { background: var(--accent-hover); }
  .toolbar .btn:active { transform: scale(0.97); }

  .toolbar .btn.secondary {
    background: transparent;
    color: var(--fg);
    border: 1px solid var(--border);
  }
  .toolbar .btn.secondary:hover {
    background: rgba(255,255,255,0.06);
  }

  .toolbar .sep {
    width: 1px;
    height: 20px;
    background: var(--border);
    margin: 0 4px;
  }

  .toolbar select {
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--border);
    padding: 4px 8px;
    border-radius: 3px;
    font-size: 12px;
    font-family: inherit;
    cursor: pointer;
  }

  /* ---- 状态指示 ---- */
  .status-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 4px 12px;
    font-size: 11px;
    border-bottom: 1px solid var(--border);
    background: var(--card-bg);
    min-height: 26px;
  }
  .status-bar .dot {
    width: 8px; height: 8px;
    border-radius: 50%;
    display: inline-block;
  }
  .dot.ok { background: var(--success); }
  .dot.err { background: var(--error); }
  .dot.warn { background: var(--warning); }
  .status-bar .msg { flex: 1; }
  .status-bar .info { opacity: 0.6; }

  /* ---- 主内容区域 ---- */
  .main {
    flex: 1;
    display: flex;
    overflow: hidden;
  }

  .pane {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .pane-header {
    padding: 6px 12px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    background: var(--card-bg);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
  }

  .pane textarea {
    flex: 1;
    background: var(--bg);
    color: var(--fg);
    border: none;
    padding: 12px;
    font-family: var(--vscode-editor-font-family, 'Consolas', monospace);
    font-size: var(--vscode-editor-font-size, 13px);
    line-height: 1.6;
    resize: none;
    outline: none;
    tab-size: 2;
  }
  .pane textarea::placeholder { color: rgba(255,255,255,0.25); }

  .divider {
    width: 3px;
    cursor: col-resize;
    background: var(--border);
    transition: background 0.15s;
  }
  .divider:hover, .divider.active { background: var(--accent); }

  /* ---- 底部 - 类型推断 ---- */
  .infer-panel {
    border-top: 1px solid var(--border);
    background: var(--card-bg);
    max-height: 200px;
    overflow: auto;
    display: none;
  }
  .infer-panel.show { display: block; }
  .infer-panel pre {
    padding: 10px 14px;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre;
    color: var(--fg);
  }
  .infer-panel .infer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 12px;
    font-size: 11px;
    border-bottom: 1px solid var(--border);
    user-select: none;
  }

  .hidden { display: none !important; }
</style>
</head>
<body>

<!-- 工具栏 -->
<div class="toolbar">
  <button class="btn" onclick="doFormat()">格式化</button>
  <button class="btn secondary" onclick="doMinify()">压缩</button>
  <div class="sep"></div>
  <button class="btn secondary" onclick="doSortKeys(false)">Key 升序</button>
  <button class="btn secondary" onclick="doSortKeys(true)">Key 降序</button>
  <div class="sep"></div>
  <button class="btn secondary" onclick="doValidate()">校验</button>
  <button class="btn secondary" onclick="doInferType()">类型推断</button>
  <div class="sep"></div>
  <button class="btn secondary" onclick="doAddEscape()">添加转义</button>
  <button class="btn secondary" onclick="doRemoveEscape()">去除转义</button>
  <div class="sep"></div>
  <label style="font-size:12px;opacity:0.7;">缩进:</label>
  <select id="indentSelect" onchange="onIndentChange()">
    <option value="2">2 空格</option>
    <option value="4">4 空格</option>
    <option value="tab">Tab</option>
  </select>
  <div class="sep"></div>
  <button class="btn secondary" onclick="doCopyOutput()">复制结果</button>
  <button class="btn secondary" onclick="doWriteToEditor()">写入编辑器</button>
  <button class="btn secondary" onclick="doClear()">清空</button>
</div>

<!-- 状态栏 -->
<div class="status-bar">
  <span class="dot ok" id="statusDot"></span>
  <span class="msg" id="statusMsg">就绪</span>
  <span class="info" id="statusInfo"></span>
</div>

<!-- 双栏编辑 -->
<div class="main">
  <div class="pane">
    <div class="pane-header">
      <span>输入 JSON</span>
      <span id="inputSize" style="font-weight:400;opacity:0.5;"></span>
    </div>
    <textarea
      id="inputArea"
      placeholder="在此粘贴或输入 JSON ..."
      spellcheck="false"
      oninput="onInputChange()"
    >${escaped}</textarea>
  </div>

  <div class="divider" id="divider"></div>

  <div class="pane">
    <div class="pane-header">
      <span>格式化结果</span>
      <span id="outputSize" style="font-weight:400;opacity:0.5;"></span>
    </div>
    <textarea
      id="outputArea"
      readonly
      spellcheck="false"
      style="color: #9cdcfe;"
    ></textarea>
  </div>
</div>

<!-- 类型推断面板 -->
<div class="infer-panel" id="inferPanel">
  <div class="infer-header">
    <span>TypeScript 类型定义</span>
    <div>
      <button class="btn secondary" style="padding:2px 8px;font-size:11px;" onclick="copyInferType()">复制</button>
      <button class="btn secondary" style="padding:2px 8px;font-size:11px;" onclick="openInferType()">打开为新文件</button>
      <button class="btn secondary" style="padding:2px 8px;font-size:11px;" onclick="toggleInferPanel()">关闭</button>
    </div>
  </div>
  <pre id="inferOutput"></pre>
</div>

<script>
// ============ 全局状态 ============
const inputArea = document.getElementById('inputArea');
const outputArea = document.getElementById('outputArea');
const indentSelect = document.getElementById('indentSelect');
const statusDot = document.getElementById('statusDot');
const statusMsg = document.getElementById('statusMsg');
const statusInfo = document.getElementById('statusInfo');
const inputSize = document.getElementById('inputSize');
const outputSize = document.getElementById('outputSize');
const inferPanel = document.getElementById('inferPanel');
const inferOutput = document.getElementById('inferOutput');

let currentInferType = '';

// ============ 工具函数 ============

function getIndent() {
  const v = indentSelect.value;
  return v === 'tab' ? '\\t' : parseInt(v, 10);
}

function getFormatIndent() {
  const v = indentSelect.value;
  return v === 'tab' ? '\\t' : parseInt(v, 10);
}

function setStatus(type, msg, info) {
  statusDot.className = 'dot ' + type;
  statusMsg.textContent = msg;
  statusInfo.textContent = info || '';
}

function tryParse(text) {
  try { return { obj: JSON.parse(text), error: null }; }
  catch (e) { return { obj: null, error: e.message }; }
}

function byteSize(str) {
  const b = new Blob([str]).size;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1024 / 1024).toFixed(2) + ' MB';
}

// ============ 核心操作 ============

// 实时格式化预览
function onInputChange() {
  const text = inputArea.value.trim();
  inputSize.textContent = byteSize(inputArea.value);

  if (!text) {
    outputArea.value = '';
    outputSize.textContent = '';
    setStatus('ok', '就绪', '');
    return;
  }

  const { obj, error } = tryParse(text);
  if (error) {
    outputArea.value = '';
    outputSize.textContent = '';
    setStatus('err', 'JSON 语法错误', error);
    return;
  }

  try {
    const fmt = JSON.stringify(obj, null, getFormatIndent()) + '\\n';
    outputArea.value = fmt;
    outputSize.textContent = byteSize(fmt);
    const lines = fmt.split('\\n').length;
    setStatus('ok', '格式化预览', lines + ' 行');
  } catch (e) {
    setStatus('err', '格式化失败', e.message);
  }
}

function onIndentChange() {
  onInputChange();  // 切换缩进时重新格式化
}

// 格式化按钮 - 将格式化结果写回输入框
function doFormat() {
  const text = inputArea.value.trim();
  if (!text) return;
  const { obj, error } = tryParse(text);
  if (error) { setStatus('err', '格式化失败', error); return; }
  const fmt = JSON.stringify(obj, null, getFormatIndent()) + '\\n';
  inputArea.value = fmt;
  onInputChange();
  setStatus('ok', '格式化完成', '');
}

// 压缩
function doMinify() {
  const text = inputArea.value.trim();
  if (!text) return;
  const { obj, error } = tryParse(text);
  if (error) { setStatus('err', '压缩失败', error); return; }
  const mini = JSON.stringify(obj);
  inputArea.value = mini;
  onInputChange();
  setStatus('ok', '压缩完成', byteSize(mini));
}

// 排序 Key
function doSortKeys(desc) {
  const text = inputArea.value.trim();
  if (!text) return;
  const { obj, error } = tryParse(text);
  if (error) { setStatus('err', '排序失败', error); return; }
  const sorted = deepSortKeys(obj, desc);
  const fmt = JSON.stringify(sorted, null, getFormatIndent()) + '\\n';
  inputArea.value = fmt;
  onInputChange();
  setStatus('ok', desc ? 'Key 降序排列完成' : 'Key 升序排列完成', '');
}

function deepSortKeys(value, desc) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(v => deepSortKeys(v, desc));
  const keys = Object.keys(value).sort((a, b) => desc ? b.localeCompare(a) : a.localeCompare(b));
  const result = {};
  for (const k of keys) result[k] = deepSortKeys(value[k], desc);
  return result;
}

// 校验
function doValidate() {
  const text = inputArea.value.trim();
  if (!text) { setStatus('warn', '内容为空', ''); return; }
  const { obj, error } = tryParse(text);
  if (error) {
    setStatus('err', '校验不通过', error);
    return;
  }
  // 额外检测尾部逗号
  const source = inputArea.value;
  const trailingMatches = source.match(/,\\s*[\\]}]/g);
  if (trailingMatches) {
    setStatus('warn', 'JSON 合法，但存在 ' + trailingMatches.length + ' 处尾部逗号', '');
    return;
  }
  setStatus('ok', '校验通过，JSON 格式正确', '');
}

// 类型推断
function doInferType() {
  const text = inputArea.value.trim();
  if (!text) return;
  const { obj, error } = tryParse(text);
  if (error) { setStatus('err', '类型推断失败', error); return; }

  currentInferType = inferTypeScript(obj, 'RootObject');
  inferOutput.textContent = currentInferType;
  inferPanel.classList.add('show');
  setStatus('ok', '类型推断完成', '');
}

function inferTypeScript(value, name) {
  if (value === null) return 'type ' + name + ' = null;';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'type ' + name + ' = never[];';
    const types = new Set();
    for (const item of value) {
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
        types.add(inferTypeScript(item, name + 'Item'));
      } else {
        types.add(getTypeName(item));
      }
    }
    const t = Array.from(types).join(' | ');
    return 'type ' + name + ' = ' + t + '[];';
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    const fields = entries.map(([k, v]) => {
      const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : '"' + k + '"';
      const fieldType = (v !== null && typeof v === 'object')
        ? inferTypeScript(v, name + cap(safeKey))
        : getTypeName(v);
      return '  ' + safeKey + ': ' + fieldType + ';';
    });
    return 'interface ' + name + ' {\\n' + fields.join('\\n') + '\\n}';
  }
  return 'type ' + name + ' = ' + getTypeName(value) + ';';
}

function getTypeName(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'any[]';
  return typeof v;
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// 复制结果
function doCopyOutput() {
  const text = outputArea.value;
  if (!text) { setStatus('warn', '没有可复制的内容', ''); return; }
  navigator.clipboard.writeText(text).then(() => {
    setStatus('ok', '已复制到剪贴板', '');
  });
}

// 写入编辑器
function doWriteToEditor() {
  const text = outputArea.value;
  if (!text) { setStatus('warn', '没有可写入的内容', ''); return; }
  vscode.postMessage({ command: 'copyToEditor', text });
}

// 添加转义：将 JSON 字符串转义为可嵌入代码的字符串字面量
// 例如 {"a":1} -> "{\\"a\\":1}"
function doAddEscape() {
  const text = inputArea.value;
  if (!text.trim()) { setStatus('warn', '内容为空', ''); return; }

  // 先校验是否为合法 JSON
  const trimmed = text.trim();
  const { error } = tryParse(trimmed);
  if (error) { setStatus('err', '添加转义失败: JSON 格式不合法', error); return; }

  // 将整个 JSON 字符串转义，使其可以作为字符串字面量嵌入代码
  const escaped = JSON.stringify(trimmed);
  inputArea.value = escaped;
  onInputChange();
  setStatus('ok', '已添加转义', '可直接粘贴到代码中作为字符串使用');
}

// 去除转义：将转义后的字符串还原为原始 JSON
// 例如 "{\\"a\\":1}" -> {"a":1}
function doRemoveEscape() {
  const text = inputArea.value.trim();
  if (!text) { setStatus('warn', '内容为空', ''); return; }

  try {
    // 尝试用 JSON.parse 解析，如果输入是一个合法的 JSON 字符串字面量，
    // parse 后会得到还原的原始内容
    const unescaped = JSON.parse(text);

    // 如果解析结果还是字符串，说明输入确实是一个转义字符串
    if (typeof unescaped === 'string') {
      inputArea.value = unescaped;
      onInputChange();
      setStatus('ok', '已去除转义', '');
      return;
    }

    // 如果解析结果是对象/数组等，说明输入可能带有多层转义或本身就不是转义字符串
    // 尝试多去一层
    const reStr = JSON.stringify(unescaped);
    const unescaped2 = JSON.parse(reStr);
    if (typeof unescaped2 === 'string') {
      inputArea.value = unescaped2;
      onInputChange();
      setStatus('ok', '已去除转义 (双层)', '');
      return;
    }

    // 输入本身就是普通 JSON，不是转义字符串
    setStatus('warn', '当前内容不是转义字符串，无需去除转义', '');
  } catch (e) {
    setStatus('err', '去除转义失败', '输入不是合法的转义字符串');
  }
}

// 清空
function doClear() {
  inputArea.value = '';
  outputArea.value = '';
  inputSize.textContent = '';
  outputSize.textContent = '';
  inferPanel.classList.remove('show');
  setStatus('ok', '已清空', '');
}

// 类型推断相关
function copyInferType() {
  if (!currentInferType) return;
  navigator.clipboard.writeText(currentInferType).then(() => {
    setStatus('ok', '类型定义已复制', '');
  });
}

function openInferType() {
  if (!currentInferType) return;
  vscode.postMessage({ command: 'showTypeInNewFile', text: currentInferType });
}

function toggleInferPanel() {
  inferPanel.classList.toggle('show');
}

// ============ 分隔条拖拽 ============
const divider = document.getElementById('divider');
const mainEl = document.querySelector('.main');
let isDragging = false;

divider.addEventListener('mousedown', (e) => {
  isDragging = true;
  divider.classList.add('active');
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  e.preventDefault();
});

document.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  const rect = mainEl.getBoundingClientRect();
  const ratio = (e.clientX - rect.left) / rect.width;
  const clamped = Math.max(0.2, Math.min(0.8, ratio));
  const panes = mainEl.querySelectorAll('.pane');
  panes[0].style.flex = 'none';
  panes[0].style.width = (clamped * 100) + '%';
  panes[1].style.flex = 'none';
  panes[1].style.width = ((1 - clamped) * 100 - 0.5) + '%';
});

document.addEventListener('mouseup', () => {
  if (!isDragging) return;
  isDragging = false;
  divider.classList.remove('active');
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
});

// ============ 初始化 ============
onInputChange();
</script>
</body>
</html>`;
  }
}
