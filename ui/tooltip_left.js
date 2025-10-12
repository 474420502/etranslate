// ui/tooltip_left.js - 左侧原文 / Think 面板
(function () {
    class TooltipLeftPane {
        constructor({
            selectedText = '',
            onTabChange,
            onStatus,
            onThinkContentChange,
            onMessagesChange,
            onModeChange,
            onChatSend
        } = {}) {
            this._callbacks = {
                onTabChange: typeof onTabChange === 'function' ? onTabChange : null,
                onStatus: typeof onStatus === 'function' ? onStatus : null,
                onThinkContentChange: typeof onThinkContentChange === 'function' ? onThinkContentChange : null,
                onMessagesChange: typeof onMessagesChange === 'function' ? onMessagesChange : null,
                onModeChange: typeof onModeChange === 'function' ? onModeChange : null,
                onChatSend: typeof onChatSend === 'function' ? onChatSend : null
            };

            this._collapsed = false;
            this._lastKnownWidth = null;

            this._root = document.createElement('div');
            this._root.className = 'etr-left';
            // keep an explicit original min-width so we can restore it after collapsing
            this._root.style.cssText = 'display:flex; flex-direction:column; min-width:220px; width:40%; max-width:60%; background:rgba(0,0,0,0.08); border-right:1px solid rgba(255,255,255,0.04);';
            this._originalMinWidth = '220px';
            this._selectedText = selectedText || '';

            // Tab bar: use same horizontal padding as right pane so edges align; add bottom divider
            // Use negative horizontal margins to let the underline span to the panel edges while keeping tab content padded
            this._tabBar = document.createElement('div');
            this._tabBar.className = 'etr-tab-bar etr-inline-bar';

            this._tabs = {
                original: this._createTabButton('原文', 'original'),
                think: this._createTabButton('Think', 'think'),
                chat: this._createTabButton('Chat', 'chat'),
                debug: this._createTabButton('Debug', 'debug')
            };
            this._tabBar.appendChild(this._tabs.original);
            this._tabBar.appendChild(this._tabs.think);
            this._tabBar.appendChild(this._tabs.chat);
            this._tabBar.appendChild(this._tabs.debug);
            this._tabs.debug.style.display = 'none';

            this._tabViews = document.createElement('div');
            this._tabViews.style.cssText = 'flex:1 1 auto; min-height:0; position:relative; display:flex;';

            this._originalView = document.createElement('div');
            this._originalView.className = 'etr-original';
            this._originalView.style.cssText = 'display:flex; flex-direction:column; flex:1 1 auto; min-height:0; padding:8px 8px 16px;';
            this._originalScroll = document.createElement('div');
            this._originalScroll.style.cssText = 'flex:1 1 auto; overflow-y:auto; padding:4px 0 0; font-size:15px; line-height:1.68; color:#e6e9f0; white-space:pre-wrap; word-break:break-word;';
            this._originalScroll.textContent = selectedText || '';
            this._originalView.appendChild(this._originalScroll);

            // Chat view will be a separate tab - build the chat view container now
            this._chatView = document.createElement('div');
            this._chatView.className = 'etr-chat';
            this._chatView.style.cssText = 'display:none; flex-direction:column; flex:1 1 auto; min-height:0; padding:8px; gap:10px;';
            const chatHeader = document.createElement('div');
            chatHeader.textContent = 'Chat';
            chatHeader.style.cssText = 'font-size:13px; color:rgba(220,220,230,0.9);';

            const chatForm = document.createElement('div');
            chatForm.style.cssText = 'display:flex; flex-direction:column; flex:1 1 auto; min-height:0; gap:8px;';

            const userGroup = document.createElement('label');
            userGroup.style.cssText = 'display:flex; flex-direction:column; gap:4px; font-size:12px; color:rgba(220,220,230,0.85); flex:1 1 auto; min-height:0;';
            userGroup.textContent = '输入要发送的内容（留空则使用选中文本）';
            this._chatUserInput = document.createElement('textarea');
            this._chatUserInput.placeholder = '直接输入文本即可，无需 JSON。';
            this._chatUserInput.style.cssText = 'flex:1 1 auto; width:100%; min-height:0; resize:none; font-size:13px; padding:10px; background:rgba(0,0,0,0.06); color:#e6e9f0; border:1px solid rgba(255,255,255,0.06); border-radius:10px;';
            userGroup.appendChild(this._chatUserInput);

            chatForm.appendChild(userGroup);

            const chatBtnRow = document.createElement('div');
            chatBtnRow.style.cssText = 'display:flex; width:100%;';
            this._chatSendBtn = document.createElement('button');
            this._chatSendBtn.type = 'button';
            this._chatSendBtn.textContent = '发送';
            this._chatSendBtn.style.cssText = 'flex:1 1 auto; padding:10px; border-radius:10px; background:rgba(76,143,255,0.95); color:#fff; border:none; cursor:pointer;';
            chatBtnRow.appendChild(this._chatSendBtn);

            this._chatView.appendChild(chatHeader);
            this._chatView.appendChild(chatForm);
            this._chatView.appendChild(chatBtnRow);

            this._thinkView = document.createElement('div');
            this._thinkView.className = 'etr-think';
            this._thinkView.style.cssText = 'display:none; flex-direction:column; flex:1 1 auto; min-height:0; padding:4px 8px 12px;';

            this._thinkToolbar = document.createElement('div');
            this._thinkToolbar.style.cssText = 'display:flex; gap:6px; align-items:center; justify-content:flex-start; padding:2px 0 4px;';

            this._thinkCopyBtn = this._createToolbarBtn('复制');
            this._thinkDownloadBtn = this._createToolbarBtn('下载日志');

            this._thinkToolbar.appendChild(this._thinkCopyBtn);
            this._thinkToolbar.appendChild(this._thinkDownloadBtn);

            this._thinkScroll = document.createElement('pre');
            this._thinkScroll.style.cssText = 'flex:1 1 auto; overflow-y:auto; margin:0; padding:8px 4px 10px; white-space:pre-wrap; word-break:break-word; font-size:13px; line-height:1.65; color:#d4d9e5; background:rgba(0,0,0,0.08); border-radius:8px;';
            this._thinkScroll.textContent = '';

            this._thinkView.appendChild(this._thinkToolbar);
            this._thinkView.appendChild(this._thinkScroll);

            this._tabViews.appendChild(this._originalView);
            this._tabViews.appendChild(this._thinkView);
            this._tabViews.appendChild(this._chatView);

            this._debugView = document.createElement('div');
            this._debugView.className = 'etr-debug';
            this._debugView.style.cssText = 'display:none; flex-direction:column; flex:1 1 auto; min-height:0; padding:6px 8px 12px; gap:10px;';

            this._debugEmpty = document.createElement('div');
            this._debugEmpty.style.cssText = 'font-size:12px; color:rgba(230,233,240,0.62);';
            this._debugEmpty.textContent = '开启调试模式后，请求与响应内容会显示在此处。';
            this._debugView.appendChild(this._debugEmpty);

            const buildDebugSection = (labelText) => {
                const container = document.createElement('div');
                container.style.cssText = 'display:flex; flex-direction:column; gap:4px;';
                const label = document.createElement('div');
                label.style.cssText = 'font-size:11px; text-transform:uppercase; letter-spacing:0.05em; color:rgba(255,255,255,0.68);';
                label.textContent = labelText;
                const pre = document.createElement('pre');
                pre.style.cssText = 'margin:0; padding:8px; border-radius:6px; background:rgba(0,0,0,0.12); color:#e6e9f0; font-family:Menlo,Consolas,monospace; font-size:12px; line-height:1.55; white-space:pre-wrap; word-break:break-word; max-height:160px; overflow:auto;';
                container.appendChild(label);
                container.appendChild(pre);
                this._debugView.appendChild(container);
                return pre;
            };

            this._debugRequestPre = buildDebugSection('Request');
            this._debugResponsePre = buildDebugSection('Response');

            this._tabViews.appendChild(this._debugView);

            this._root.appendChild(this._tabBar);
            this._root.appendChild(this._tabViews);

            this._bindEvents();
            this._activeTab = 'original';
            this._debugEnabled = false;
            this._mode = 'translate'; // 'translate' or 'chat'
            this.setActiveTab('original');
            this._updateThinkButtons();

            // expose helpers for translation module compatibility
            this._thinkScroll._updateCopyBtn = () => this._updateThinkButtons();
            this._thinkScroll._copyBtn = this._thinkCopyBtn;
            this._thinkScroll._downloadBtn = this._thinkDownloadBtn;
        }

        _showChatEditor() {
            try {
                if (this._chatView) this._chatView.style.display = '';
            } catch (e) { }
        }

        _hideChatEditor() {
            try {
                if (this._chatView) this._chatView.style.display = 'none';
            } catch (e) { }
        }

        _createTabButton(label, key) {
            const btn = document.createElement('button');
            btn.className = 'etr-tab-btn';
            btn.type = 'button';
            btn.textContent = label;
            btn.dataset.tab = key;
            btn.setAttribute('aria-pressed', 'false');
            return btn;
        }

        _createToolbarBtn(label) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.style.cssText = 'padding:4px 8px; border-radius:6px; font-size:10px; border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.05); color:#fff; cursor:pointer;';
            btn.disabled = true;
            return btn;
        }

        _bindEvents() {
            this._onTabClick = (ev) => {
                const key = ev.currentTarget.dataset.tab;
                this.setActiveTab(key);
            };
            this._tabs.original.addEventListener('click', this._onTabClick);
            this._tabs.think.addEventListener('click', this._onTabClick);
            this._tabs.chat.addEventListener('click', this._onTabClick);
            if (this._tabs.debug) {
                this._tabs.debug.addEventListener('click', this._onTabClick);
            }

            // Chat send handling
            this._onChatSend = () => {
                const rawValue = this._chatUserInput && typeof this._chatUserInput.value === 'string'
                    ? this._chatUserInput.value
                    : '';
                if (!rawValue || rawValue.trim().length === 0) {
                    this._reportStatus({ text: '请输入要发送的内容', color: '#ff8080', timeout: 1600 });
                    return;
                }
                const messages = [{ role: 'user', content: rawValue }];
                this._selectedText = rawValue;
                this.setOriginalText(rawValue);
                if (this._callbacks.onModeChange) {
                    try { this._callbacks.onModeChange('chat'); } catch (e) { /* ignore */ }
                }
                if (this._callbacks.onMessagesChange) {
                    try { this._callbacks.onMessagesChange(messages); } catch (e) { /* ignore */ }
                }
                if (this._callbacks.onChatSend) {
                    try { this._callbacks.onChatSend(messages); } catch (e) { /* ignore */ }
                }
            };
            this._chatSendBtn.addEventListener('click', this._onChatSend);

            this._onCopyClick = async () => {
                if (!this._thinkScroll.textContent) return;
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(this._thinkScroll.textContent);
                    } else {
                        const ta = document.createElement('textarea');
                        ta.value = this._thinkScroll.textContent;
                        ta.style.position = 'fixed';
                        ta.style.left = '-9999px';
                        document.body.appendChild(ta);
                        ta.select();
                        document.execCommand('copy');
                        ta.remove();
                    }
                    this._reportStatus({ text: 'Think 内容已复制', color: '#67e0a3', timeout: 1600 });
                } catch (err) {
                    this._reportStatus({ text: '复制失败', color: '#ff8080', timeout: 1600 });
                }
            };
            this._thinkCopyBtn.addEventListener('click', this._onCopyClick);

            this._onDownloadClick = () => {
                if (!this._thinkScroll.textContent) return;
                try {
                    const blob = new Blob([this._thinkScroll.textContent], { type: 'text/plain;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `etr-think-${Date.now()}.txt`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1500);
                    this._reportStatus({ text: 'Think 日志已下载', color: '#67e0a3', timeout: 1600 });
                } catch (err) {
                    this._reportStatus({ text: '下载失败', color: '#ff8080', timeout: 1600 });
                }
            };
            this._thinkDownloadBtn.addEventListener('click', this._onDownloadClick);
        }

        setOriginalText(text = '') {
            if (this._originalScroll) {
                this._originalScroll.textContent = text;
            }
        }

        _reportStatus(info) {
            if (this._callbacks.onStatus) {
                this._callbacks.onStatus(info);
            }
        }

        _updateThinkButtons() {
            const hasThink = !!(this._thinkScroll.textContent && this._thinkScroll.textContent.trim().length > 0);
            this._thinkCopyBtn.disabled = !hasThink;
            this._thinkDownloadBtn.disabled = !hasThink;
            if (this._callbacks.onThinkContentChange) {
                this._callbacks.onThinkContentChange(hasThink);
            }
        }

        setActiveTab(tabKey) {
            const allowed = ['original', 'think', 'chat', 'debug'];
            let target = allowed.includes(tabKey) ? tabKey : 'original';
            if (target === 'debug' && !this._debugEnabled) {
                target = 'original';
            }
            this._activeTab = target;
            Object.keys(this._tabs).forEach((key) => {
                const isActive = key === target;
                this._tabs[key].dataset.active = isActive ? 'true' : 'false';
                this._tabs[key].setAttribute('aria-pressed', isActive ? 'true' : 'false');
                if (key === 'original') {
                    this._originalView.style.display = isActive ? 'flex' : 'none';
                } else if (key === 'think') {
                    this._thinkView.style.display = isActive ? 'flex' : 'none';
                } else if (key === 'chat') {
                    if (this._chatView) this._chatView.style.display = isActive ? 'flex' : 'none';
                } else if (key === 'debug') {
                    this._debugView.style.display = (isActive && this._debugEnabled) ? 'flex' : 'none';
                }
            });
            if (this._callbacks.onTabChange) {
                this._callbacks.onTabChange(target);
            }
        }

        setCollapsed(collapsed, { preserveWidth = false } = {}) {
            this._collapsed = !!collapsed;
            if (this._collapsed) {
                if (!preserveWidth) {
                    this._lastKnownWidth = this.getCurrentWidth();
                }
                // allow width:0 to take effect by removing min-width constraint
                try { this._root.style.minWidth = '0px'; } catch (e) { }
                this._root.classList.add('collapsed');
            } else {
                this._root.classList.remove('collapsed');
                // restore original min-width so layout constraints return
                try { this._root.style.minWidth = this._originalMinWidth || ''; } catch (e) { }
                if (this._lastKnownWidth && this._lastKnownWidth > 200) {
                    this.applyWidth(this._lastKnownWidth);
                } else {
                    this.clearWidth();
                }
            }
        }

        applyWidth(width) {
            if (typeof width !== 'number' || Number.isNaN(width)) return;
            const rounded = Math.round(width);
            this._root.style.width = `${rounded}px`;
            this._root.style.flex = '0 0 auto';
            if (rounded > 200) {
                this._lastKnownWidth = rounded;
            }
        }

        clearWidth() {
            this._root.style.width = '';
            this._root.style.flex = '';
        }

        rememberWidth(width) {
            if (typeof width === 'number' && width > 200) {
                this._lastKnownWidth = Math.round(width);
            }
        }

        getLastWidth() {
            return this._lastKnownWidth;
        }

        getCurrentWidth() {
            try {
                return this._root.getBoundingClientRect().width;
            } catch (e) {
                return this._lastKnownWidth || 240;
            }
        }

        focusFirstInteractive() {
            try {
                const target = this._root.querySelector('button, [tabindex], input, textarea');
                if (target && typeof target.focus === 'function') {
                    target.focus();
                }
            } catch (e) { }
        }

        setThinkContent(text = '') {
            this._thinkScroll.textContent = text;
            this._updateThinkButtons();
        }

        setDebugEnabled(enabled) {
            this._debugEnabled = !!enabled;
            if (this._tabs.debug) {
                this._tabs.debug.style.display = this._debugEnabled ? '' : 'none';
            }
            if (!this._debugEnabled && this._activeTab === 'debug') {
                this.setActiveTab('original');
            } else if (this._debugEnabled && this._activeTab === 'debug') {
                this._debugView.style.display = 'flex';
            }
            this._updateDebugEmptyState();
        }

        resetDebug() {
            if (this._debugRequestPre) this._debugRequestPre.textContent = '';
            if (this._debugResponsePre) this._debugResponsePre.textContent = '';
            this._updateDebugEmptyState();
        }

        updateDebug(info) {
            if (!info || typeof info !== 'object') return;
            if (!this._debugEnabled) return;
            const formatSection = (data) => {
                if (!data) return '';
                if (typeof data === 'string') return data;
                try { return JSON.stringify(data, null, 2); } catch (e) { return String(data); }
            };

            if (info.type === 'request') {
                const parts = [];
                if (info.method || info.url) {
                    parts.push(`${info.method || 'POST'} ${info.url || ''}`.trim());
                }
                if (info.headers) {
                    parts.push('Headers:\n' + formatSection(info.headers));
                }
                if (info.body) {
                    parts.push('Body:\n' + formatSection(info.body));
                }
                if (this._debugRequestPre) {
                    this._debugRequestPre.textContent = parts.join('\n\n').trim();
                }
            } else if (info.type === 'response') {
                const parts = [];
                if (info.status) {
                    parts.push(`Status: ${info.status}`);
                }
                if (info.headers) {
                    parts.push('Headers:\n' + formatSection(info.headers));
                }
                if (info.body) {
                    parts.push('Body:\n' + formatSection(info.body));
                }
                if (info.think) {
                    parts.push('Think:\n' + formatSection(info.think));
                }
                if (this._debugResponsePre) {
                    this._debugResponsePre.textContent = parts.join('\n\n').trim();
                }
            }
            this._updateDebugEmptyState();
        }

        _updateDebugEmptyState() {
            if (!this._debugEmpty) return;
            const hasRequest = this._debugRequestPre && this._debugRequestPre.textContent.trim().length > 0;
            const hasResponse = this._debugResponsePre && this._debugResponsePre.textContent.trim().length > 0;
            this._debugEmpty.style.display = (hasRequest || hasResponse) ? 'none' : 'block';
        }

        get thinkPre() {
            return this._thinkScroll;
        }

        get originalContainer() {
            return this._originalScroll;
        }

        get debugRequestPre() {
            return this._debugRequestPre;
        }

        get debugResponsePre() {
            return this._debugResponsePre;
        }

        get debugEnabled() {
            return !!this._debugEnabled;
        }

        get element() {
            return this._root;
        }

        destroy() {
            this._tabs.original.removeEventListener('click', this._onTabClick);
            this._tabs.think.removeEventListener('click', this._onTabClick);
            if (this._tabs.debug) {
                this._tabs.debug.removeEventListener('click', this._onTabClick);
            }
            this._thinkCopyBtn.removeEventListener('click', this._onCopyClick);
            this._thinkDownloadBtn.removeEventListener('click', this._onDownloadClick);
            this._thinkScroll._updateCopyBtn = null;
            this._thinkScroll._copyBtn = null;
            this._thinkScroll._downloadBtn = null;
            this._callbacks = {};
        }
    }

    window.etr_tooltip_parts = window.etr_tooltip_parts || {};
    window.etr_tooltip_parts.TooltipLeftPane = TooltipLeftPane;
})();
