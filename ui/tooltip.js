// ui/tooltip.js - 专注式选项卡 Splitter 布局
(function () {
    const utils = window.etr_utils || {};
    const storage = window.etr_storage || {};
    const translate = window.etr_translate || {};

    const debounce = typeof utils.debounce === 'function'
        ? utils.debounce
        : (fn, wait) => { let to; return (...args) => { clearTimeout(to); to = setTimeout(() => fn.apply(this, args), wait); }; };
    const clampToViewport = typeof utils.clampToViewport === 'function'
        ? utils.clampToViewport
        : (left, top, width = 0, height = 0, margin = 8) => {
            const maxLeft = (window.scrollX || window.pageXOffset || 0) + (window.innerWidth || document.documentElement.clientWidth || 0) - width - margin;
            const maxTop = (window.scrollY || window.pageYOffset || 0) + (window.innerHeight || document.documentElement.clientHeight || 0) - height - margin;
            return {
                left: Math.min(Math.max((window.scrollX || window.pageXOffset || 0) + margin, left), maxLeft),
                top: Math.min(Math.max((window.scrollY || window.pageYOffset || 0) + margin, top), maxTop)
            };
        };
    const resolveAnchorPoint = typeof utils.resolveAnchorPoint === 'function'
        ? utils.resolveAnchorPoint
        : (pt = {}) => ({ pageX: pt.pageX || 0, pageY: pt.pageY || 0 });
    const getSelectionRect = typeof utils.getSelectionRect === 'function'
        ? utils.getSelectionRect
        : () => null;

    const storageGet = typeof storage.storageGet === 'function'
        ? storage.storageGet
        : (_area, _keys, cb) => cb && cb({});
    const storageSet = typeof storage.storageSet === 'function'
        ? storage.storageSet
        : (_area, _obj, cb) => cb && cb();
    const storageSetFallback = (typeof storage.storageSetFallback === 'function')
        ? storage.storageSetFallback
        : (typeof window !== 'undefined' && window.etr_shared_storage && typeof window.etr_shared_storage.storageSetFallback === 'function')
            ? window.etr_shared_storage.storageSetFallback
            : (_obj, cb) => cb && cb();

    let savedPanelSize = { width: 720, height: 480 };
    let savedPanelPos = null;
    let savedLeftWidth = null;
    let savedLeftCollapsed = false;
    let isAutoTranslateEnabled = false;

    function loadSavedStateOnce() {
        storageGet('sync', ['panelSize', 'panelPosition', 'leftPaneWidth', 'isAutoTranslateEnabled', 'leftPaneCollapsed'], (res) => {
            try { if (res && res.panelSize && res.panelSize.width && res.panelSize.height) savedPanelSize = res.panelSize; } catch (e) { }
            try { if (res && res.panelPosition && typeof res.panelPosition.left === 'number' && typeof res.panelPosition.top === 'number') savedPanelPos = res.panelPosition; } catch (e) { }
            try { if (res && res.leftPaneWidth && typeof res.leftPaneWidth === 'number') savedLeftWidth = res.leftPaneWidth; } catch (e) { }
            try { isAutoTranslateEnabled = !!(res && res.isAutoTranslateEnabled); } catch (e) { isAutoTranslateEnabled = false; }
            try { savedLeftCollapsed = !!(res && res.leftPaneCollapsed); } catch (e) { savedLeftCollapsed = false; }
        });
    }
    loadSavedStateOnce();

    const persistPanelSize = debounce((size) => {
        try { storageSet('sync', { panelSize: size }); } catch (err) { try { storageSetFallback({ panelSize: size }); } catch (ee) { } }
    }, 150);
    const persistPanelPos = debounce((pos) => {
        try { storageSet('sync', { panelPosition: pos }); } catch (err) { try { storageSetFallback({ panelPosition: pos }); } catch (ee) { } }
    }, 180);
    const persistLeftWidth = debounce((width) => {
        try { storageSet('sync', { leftPaneWidth: width }); } catch (err) { try { storageSetFallback({ leftPaneWidth: width }); } catch (ee) { } }
    }, 200);
    const persistLeftCollapsed = debounce((val) => {
        try { storageSet('sync', { leftPaneCollapsed: !!val }); } catch (err) { try { storageSetFallback({ leftPaneCollapsed: !!val }); } catch (ee) { } }
    }, 200);

    function injectStyles() {
        const styleId = 'etr-tooltip-modern-styles';
        if (document.getElementById(styleId)) return;
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            #etranslate-panel { opacity: 0; transform: translateY(8px); transition: opacity 160ms ease, transform 160ms ease; }
            #etranslate-panel.etr-visible { opacity: 1; transform: translateY(0); }
            #etranslate-panel .etr-tab-btn { border: none; background: transparent; color: rgba(240,240,240,0.82); font-size: 12px; padding: 8px 12px; cursor: pointer; border-radius: 6px; transition: background 0.18s ease, color 0.18s ease; }
            #etranslate-panel .etr-tab-btn[data-active="true"] { background: rgba(255,255,255,0.12); color: #fff; }
            #etranslate-panel .etr-tab-btn:hover { background: rgba(255,255,255,0.08); }
            #etranslate-panel .etr-splitter { position: relative; }
            #etranslate-panel .etr-splitter::after { content: ''; position: absolute; inset: 18px 2px; border-radius: 2px; background: rgba(255,255,255,0.18); opacity: 0; transition: opacity 0.18s ease; }
            #etranslate-panel .etr-splitter:hover::after { opacity: 1; }
            #etranslate-panel .etr-footer { font-size: 12px; }
            #etranslate-panel .etr-info-row { font-size: 12px; color: rgba(220,220,230,0.6); padding-bottom: 6px; margin-bottom: 10px; border-bottom: 1px solid rgba(255,255,255,0.08); }
            #etranslate-panel .etr-result { scrollbar-width: thin; }
            #etranslate-panel .etr-result::-webkit-scrollbar { width: 8px; }
            #etranslate-panel .etr-result::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 8px; }
            #etranslate-panel .etr-original, #etranslate-panel .etr-think { scrollbar-width: thin; }
            #etranslate-panel .etr-original::-webkit-scrollbar, #etranslate-panel .etr-think::-webkit-scrollbar { width: 8px; }
            #etranslate-panel .etr-original::-webkit-scrollbar-thumb, #etranslate-panel .etr-think::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 8px; }
            #etranslate-panel button[disabled] { opacity: 0.5; cursor: not-allowed; }
        `;
        document.head.appendChild(style);
    }

    function setTabActive(tabButtons, views, target) {
        Object.keys(tabButtons).forEach((key) => {
            const isActive = key === target;
            tabButtons[key].dataset.active = isActive ? 'true' : 'false';
            tabButtons[key].setAttribute('aria-pressed', isActive ? 'true' : 'false');
            views[key].style.display = isActive ? 'flex' : 'none';
        });
    }

    function attachOutsideDismiss(panel, handler) {
        const onPointerDown = (ev) => {
            try {
                if (!panel.contains(ev.target)) handler();
            } catch (e) { handler(); }
        };
        const onKeyDown = (ev) => {
            if (ev.key === 'Escape') handler();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        panel._outsideHandlers = { onPointerDown, onKeyDown };
    }

    function detachOutsideDismiss(panel) {
        const handlers = panel && panel._outsideHandlers;
        if (!handlers) return;
        try { document.removeEventListener('pointerdown', handlers.onPointerDown, true); } catch (e) { }
        try { document.removeEventListener('keydown', handlers.onKeyDown, true); } catch (e) { }
        panel._outsideHandlers = null;
    }

    function _createPanelImpl(selectedText, position, options = {}) {
        try { _removePanelImpl({ clearSelection: false }); } catch (e) { }
        injectStyles();

        const onClose = (typeof options.onClose === 'function') ? options.onClose : null;

        const panel = document.createElement('div');
        panel.id = 'etranslate-panel';
        panel.dataset.selectedText = selectedText;
        panel.dataset.isExpanded = 'true';
        panel.style.cssText = `
            position: absolute;
            z-index: 2147483646;
            display: flex;
            flex-direction: column;
            width: ${Math.max(savedPanelSize.width || 720, 520)}px;
            height: ${Math.max(savedPanelSize.height || 480, 360)}px;
            min-width: 520px;
            min-height: 320px;
            max-width: 95vw;
            max-height: 92vh;
            background: linear-gradient(165deg, rgba(45,48,58,0.98), rgba(28,30,38,0.98));
            color: #f3f5f7;
            border-radius: 12px;
            box-shadow: 0 18px 48px rgba(0,0,0,0.42);
            border: 1px solid rgba(255,255,255,0.05);
            overflow: hidden;
            resize: both;
        `;

        // Header
        const header = document.createElement('div');
        header.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:2px; padding:2px 3px; background:rgba(0,0,0,0.18); flex-shrink:0; cursor:grab;';
        const headerTitleWrap = document.createElement('div');
        headerTitleWrap.style.cssText = 'display:flex; align-items:center; gap:2px; font-weight:480; letter-spacing:0.4px;';
        const headerIcon = document.createElement('span');
        headerIcon.textContent = '译';
        headerIcon.style.cssText = 'display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:6px; background:rgba(76,143,255,0.28); color:#dbe8ff; font-size:13px; font-weight:600;';
        const headerTitle = document.createElement('span');
        headerTitle.textContent = '划词翻译';
        headerTitle.style.cssText = 'font-size:12px;';
        headerTitleWrap.appendChild(headerIcon);
        headerTitleWrap.appendChild(headerTitle);

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.innerHTML = '&times;';
        closeBtn.style.cssText = 'border:none; background:transparent; color:rgba(255,255,255,0.72); font-size:22px; width:32px; height:32px; border-radius:8px; cursor:pointer; transition:background 0.18s ease, color 0.18s ease;';
        closeBtn.addEventListener('mouseenter', () => { closeBtn.style.background = 'rgba(255,255,255,0.12)'; closeBtn.style.color = '#fff'; });
        closeBtn.addEventListener('mouseleave', () => { closeBtn.style.background = 'transparent'; closeBtn.style.color = 'rgba(255,255,255,0.72)'; });
        closeBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (onClose) onClose(); else _removePanelImpl();
        });

        header.appendChild(headerTitleWrap);
        header.appendChild(closeBtn);

        // Main content area
        const mainArea = document.createElement('div');
        mainArea.style.cssText = 'display:flex; flex:1 1 auto; min-height:0; position:relative;';

        // Left pane with tabs
        const leftPane = document.createElement('div');
        leftPane.style.cssText = 'display:flex; flex-direction:column; min-width:220px; width:40%; max-width:60%; background:rgba(0,0,0,0.08); border-right:1px solid rgba(255,255,255,0.04);';

        const tabBar = document.createElement('div');
        tabBar.style.cssText = 'display:flex; gap:4px; padding:4px 6px; flex-shrink:0;';
        const originalTab = document.createElement('button');
        originalTab.className = 'etr-tab-btn';
        originalTab.type = 'button';
        originalTab.textContent = '原文';
        originalTab.dataset.tab = 'original';
        const thinkTab = document.createElement('button');
        thinkTab.className = 'etr-tab-btn';
        thinkTab.type = 'button';
        thinkTab.textContent = 'Think';
        thinkTab.dataset.tab = 'think';
        tabBar.appendChild(originalTab);
        tabBar.appendChild(thinkTab);

        const tabViews = document.createElement('div');
        tabViews.style.cssText = 'flex:1 1 auto; min-height:0; position:relative; display:flex;';

        const originalView = document.createElement('div');
        originalView.className = 'etr-original';
        originalView.style.cssText = 'display:flex; flex-direction:column; flex:1 1 auto; min-height:0; padding:0 16px 16px;';
        const originalScroll = document.createElement('div');
        originalScroll.style.cssText = 'flex:1 1 auto; overflow-y:auto; padding:8px 4px 0; font-size:15px; line-height:1.68; color:#e6e9f0; white-space:pre-wrap; word-break:break-word;';
        originalScroll.textContent = selectedText || '';
        originalView.appendChild(originalScroll);

        const thinkView = document.createElement('div');
        thinkView.className = 'etr-think';
        thinkView.style.cssText = 'display:none; flex-direction:column; flex:1 1 auto; min-height:0; padding:0 16px 16px;';
        const thinkToolbar = document.createElement('div');
        thinkToolbar.style.cssText = 'display:flex; gap:4px; align-items:center; justify-content:flex-start; padding:4px 4px;';
        const thinkCopyBtn = document.createElement('button');
        thinkCopyBtn.type = 'button';
        thinkCopyBtn.textContent = '复制';
        thinkCopyBtn.style.cssText = 'padding:4px 8px; border-radius:6px; font-size:10px; border:1px solid rgba(255,255,255,0.12); background:rgba(255,255,255,0.05); color:#fff; cursor:pointer;';
        const thinkDownloadBtn = document.createElement('button');
        thinkDownloadBtn.type = 'button';
        thinkDownloadBtn.textContent = '下载日志';
        thinkDownloadBtn.style.cssText = thinkCopyBtn.style.cssText;
        thinkToolbar.appendChild(thinkCopyBtn);
        thinkToolbar.appendChild(thinkDownloadBtn);

        const thinkScroll = document.createElement('pre');
        thinkScroll.style.cssText = 'flex:1 1 auto; overflow-y:auto; margin:0; padding:10px 4px; white-space:pre-wrap; word-break:break-word; font-size:13px; line-height:1.65; color:#d4d9e5; background:rgba(0,0,0,0.08); border-radius:8px;';
        thinkScroll.textContent = '';
        thinkView.appendChild(thinkToolbar);
        thinkView.appendChild(thinkScroll);

        tabViews.appendChild(originalView);
        tabViews.appendChild(thinkView);

        leftPane.appendChild(tabBar);
        leftPane.appendChild(tabViews);

        // Splitter
        const splitter = document.createElement('div');
        splitter.className = 'etr-splitter';
        splitter.style.cssText = 'flex:0 0 6px; cursor:col-resize; background:linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02)); display:flex; align-items:center; justify-content:center;';
        // collapse/expand button
        const collapseBtn = document.createElement('button');
        collapseBtn.type = 'button';
        collapseBtn.title = '折叠/展开 左侧面板';
        collapseBtn.ariaLabel = '折叠或展开左侧面板';
        collapseBtn.style.cssText = 'width:28px;height:28px;border-radius:14px;border:none;background:rgba(0,0,0,0.12);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:12px;';
        collapseBtn.textContent = '<';
        splitter.appendChild(collapseBtn);

        // Right pane
        const rightPane = document.createElement('div');
        rightPane.style.cssText = 'flex:1 1 auto; display:flex; flex-direction:column; min-width:0; padding:16px 18px 12px;';
        const infoRow = document.createElement('div');
        infoRow.className = 'etr-info-row';
        infoRow.textContent = '';
        const resultBlock = document.createElement('div');
        resultBlock.className = 'etr-result';
        resultBlock.style.cssText = 'flex:1 1 auto; overflow-y:auto; font-size:15px; line-height:1.74; white-space:pre-wrap; word-break:break-word; color:#f7f8fc; padding-right:4px;';
        rightPane.appendChild(infoRow);
        rightPane.appendChild(resultBlock);

        mainArea.appendChild(leftPane);
        mainArea.appendChild(splitter);
        mainArea.appendChild(rightPane);

        // Footer
        const footer = document.createElement('div');
        footer.className = 'etr-footer';
        footer.style.cssText = 'display:flex; align-items:center; gap:6px; padding:4px 6px; background:rgba(0,0,0,0.16); flex-shrink:0; border-top:1px solid rgba(255,255,255,0.04);';
        const statusSpan = document.createElement('span');
        statusSpan.style.cssText = 'flex:1 1 auto; color:#aeb7c6;';
        const autoLabel = document.createElement('label');
        autoLabel.style.cssText = 'display:flex; align-items:center; gap:4px; color:#d8dbe4; cursor:pointer; user-select:none; font-size:12px;';
        const autoCheckbox = document.createElement('input');
        autoCheckbox.type = 'checkbox';
        autoCheckbox.checked = !!isAutoTranslateEnabled;
        const autoLabelText = document.createElement('span');
        autoLabelText.textContent = '自动翻译';
        autoLabel.appendChild(autoCheckbox);
        autoLabel.appendChild(autoLabelText);
        footer.appendChild(statusSpan);
        footer.appendChild(autoLabel);

        // Assemble panel
        panel.appendChild(header);
        panel.appendChild(mainArea);
        panel.appendChild(footer);
        document.body.appendChild(panel);

        // Tab behaviour
        const tabButtons = { original: originalTab, think: thinkTab };
        const views = { original: originalView, think: thinkView };
        const activateTab = (tab) => setTabActive(tabButtons, views, tab);
        originalTab.addEventListener('click', () => activateTab('original'));
        thinkTab.addEventListener('click', () => activateTab('think'));
        activateTab('original');

        // Think toolbar actions
        const updateThinkButtons = () => {
            const hasThink = !!(thinkScroll.textContent && thinkScroll.textContent.trim().length > 0);
            thinkCopyBtn.disabled = !hasThink;
            thinkDownloadBtn.disabled = !hasThink;
        };
        updateThinkButtons();
        thinkScroll._updateCopyBtn = updateThinkButtons;
        thinkScroll._copyBtn = thinkCopyBtn;
        thinkScroll._downloadBtn = thinkDownloadBtn;

        thinkCopyBtn.addEventListener('click', async () => {
            if (!thinkScroll.textContent) return;
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(thinkScroll.textContent);
                } else {
                    const ta = document.createElement('textarea');
                    ta.value = thinkScroll.textContent;
                    ta.style.position = 'fixed';
                    ta.style.left = '-9999px';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    ta.remove();
                }
                statusSpan.textContent = 'Think 内容已复制';
                statusSpan.style.color = '#67e0a3';
                setTimeout(() => { if (statusSpan.textContent === 'Think 内容已复制') { statusSpan.textContent = ''; statusSpan.style.color = '#aeb7c6'; } }, 1600);
            } catch (err) {
                statusSpan.textContent = '复制失败';
                statusSpan.style.color = '#ff8080';
            }
        });

        thinkDownloadBtn.addEventListener('click', () => {
            if (!thinkScroll.textContent) return;
            try {
                const blob = new Blob([thinkScroll.textContent], { type: 'text/plain;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `etr-think-${Date.now()}.txt`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1500);
                statusSpan.textContent = 'Think 日志已下载';
                statusSpan.style.color = '#67e0a3';
                setTimeout(() => { if (statusSpan.textContent === 'Think 日志已下载') { statusSpan.textContent = ''; statusSpan.style.color = '#aeb7c6'; } }, 1600);
            } catch (err) {
                statusSpan.textContent = '下载失败';
                statusSpan.style.color = '#ff8080';
            }
        });

        // Splitter dragging
        let splitterDragging = false;
        let splitterStart = { x: 0, width: 0 };
        const onSplitterPointerDown = (ev) => {
            if (panel._leftCollapsed) return; // disable dragging when collapsed
            splitterDragging = true;
            splitterStart = { x: ev.clientX, width: leftPane.getBoundingClientRect().width };
            document.addEventListener('pointermove', onSplitterPointerMove, true);
            document.addEventListener('pointerup', onSplitterPointerUp, true);
            ev.preventDefault();
        };
        const onSplitterPointerMove = (ev) => {
            if (!splitterDragging) return;
            const delta = ev.clientX - splitterStart.x;
            const containerWidth = panel.getBoundingClientRect().width;
            const newWidth = Math.min(Math.max(splitterStart.width + delta, 220), containerWidth - 260);
            leftPane.style.width = `${newWidth}px`;
            leftPane.style.flex = '0 0 auto';
            persistLeftWidth(newWidth);
        };
        const onSplitterPointerUp = () => {
            splitterDragging = false;
            document.removeEventListener('pointermove', onSplitterPointerMove, true);
            document.removeEventListener('pointerup', onSplitterPointerUp, true);
        };
        splitter.addEventListener('pointerdown', onSplitterPointerDown);
        panel._splitterElement = splitter;
        panel._splitterHandlers = { onSplitterPointerDown, onSplitterPointerMove, onSplitterPointerUp };

        // collapse/expand behaviour
        const setCollapsedState = (collapsed) => {
            panel._leftCollapsed = !!collapsed;
            if (panel._leftCollapsed) {
                // hide left pane, increase splitter hit area
                leftPane.style.display = 'none';
                splitter.style.flex = '0 0 32px';
                collapseBtn.textContent = '>';
            } else {
                leftPane.style.display = '';
                splitter.style.flex = '0 0 6px';
                // restore width if saved
                if (typeof savedLeftWidth === 'number' && savedLeftWidth > 200) {
                    leftPane.style.width = `${savedLeftWidth}px`;
                    leftPane.style.flex = '0 0 auto';
                } else {
                    leftPane.style.width = '';
                    leftPane.style.flex = '';
                }
                collapseBtn.textContent = '<';
            }
            persistLeftCollapsed(panel._leftCollapsed);
        };

        collapseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setCollapsedState(!panel._leftCollapsed);
        });

        if (typeof savedLeftWidth === 'number' && savedLeftWidth > 200) {
            leftPane.style.width = `${savedLeftWidth}px`;
            leftPane.style.flex = '0 0 auto';
        }

        // Panel dragging
        let isDragging = false;
        let dragOrigin = null;
        const onHeaderPointerDown = (ev) => {
            if (ev.target === closeBtn || closeBtn.contains(ev.target)) return;
            isDragging = true;
            header.style.cursor = 'grabbing';
            const rect = panel.getBoundingClientRect();
            dragOrigin = {
                x: ev.clientX,
                y: ev.clientY,
                left: rect.left + (window.scrollX || window.pageXOffset || 0),
                top: rect.top + (window.scrollY || window.pageYOffset || 0)
            };
            document.addEventListener('pointermove', onHeaderPointerMove, true);
            document.addEventListener('pointerup', onHeaderPointerUp, true);
            ev.preventDefault();
        };
        const onHeaderPointerMove = (ev) => {
            if (!isDragging || !dragOrigin) return;
            const deltaX = ev.clientX - dragOrigin.x;
            const deltaY = ev.clientY - dragOrigin.y;
            const width = panel.getBoundingClientRect().width;
            const height = panel.getBoundingClientRect().height;
            const clamped = clampToViewport(dragOrigin.left + deltaX, dragOrigin.top + deltaY, width, height, 12);
            panel.style.left = `${clamped.left}px`;
            panel.style.top = `${clamped.top}px`;
        };
        const onHeaderPointerUp = () => {
            if (!isDragging) return;
            isDragging = false;
            header.style.cursor = 'grab';
            document.removeEventListener('pointermove', onHeaderPointerMove, true);
            document.removeEventListener('pointerup', onHeaderPointerUp, true);
            const rect = panel.getBoundingClientRect();
            const left = rect.left + (window.scrollX || window.pageXOffset || 0);
            const top = rect.top + (window.scrollY || window.pageYOffset || 0);
            const clamped = clampToViewport(left, top, rect.width, rect.height, 12);
            panel.style.left = `${clamped.left}px`;
            panel.style.top = `${clamped.top}px`;
            persistPanelPos({ left: clamped.left, top: clamped.top });
        };
        header.addEventListener('pointerdown', onHeaderPointerDown);
        panel._headerElement = header;
        panel._dragHandlers = { onHeaderPointerDown, onHeaderPointerMove, onHeaderPointerUp };

        const resizeObserver = new ResizeObserver((entries) => {
            if (!entries || !entries[0]) return;
            const contentRect = entries[0].contentRect;
            const size = { width: Math.round(contentRect.width), height: Math.round(contentRect.height) };
            savedPanelSize = size;
            persistPanelSize(size);
        });
        try { resizeObserver.observe(panel); } catch (e) { }
        panel._resizeObserver = resizeObserver;

        const ensureVisible = () => {
            const rect = panel.getBoundingClientRect();
            const clamped = clampToViewport(rect.left + (window.scrollX || window.pageXOffset || 0), rect.top + (window.scrollY || window.pageYOffset || 0), rect.width, rect.height, 12);
            panel.style.left = `${clamped.left}px`;
            panel.style.top = `${clamped.top}px`;
            persistPanelPos({ left: clamped.left, top: clamped.top });
        };

        const placePanel = () => {
            const margin = 16;
            let left = null;
            let top = null;
            const width = panel.getBoundingClientRect().width;
            const height = panel.getBoundingClientRect().height;

            if (savedPanelPos && typeof savedPanelPos.left === 'number' && typeof savedPanelPos.top === 'number') {
                left = savedPanelPos.left;
                top = savedPanelPos.top;
            } else if (position && (typeof position.pageX === 'number' || typeof position.pageY === 'number')) {
                const anchor = resolveAnchorPoint(position);
                left = anchor.pageX + margin;
                top = anchor.pageY + margin;
            } else {
                const viewLeft = (window.scrollX || window.pageXOffset || 0) + ((window.innerWidth || document.documentElement.clientWidth || width) - width) / 2;
                const viewTop = (window.scrollY || window.pageYOffset || 0) + ((window.innerHeight || document.documentElement.clientHeight || height) - height) / 3;
                left = viewLeft;
                top = viewTop;
            }

            const clamped = clampToViewport(left, top, width, height, margin);
            panel.style.left = `${clamped.left}px`;
            panel.style.top = `${clamped.top}px`;
            persistPanelPos({ left: clamped.left, top: clamped.top });
        };

        requestAnimationFrame(() => {
            placePanel();
            panel.classList.add('etr-visible');
        });

        attachOutsideDismiss(panel, () => { if (onClose) onClose(); else _removePanelImpl(); });

        autoCheckbox.addEventListener('change', (ev) => {
            isAutoTranslateEnabled = !!ev.target.checked;
            try { storageSet('sync', { isAutoTranslateEnabled }); } catch (err) { try { storageSetFallback({ isAutoTranslateEnabled }); } catch (ee) { } }
        });

        // Connect to translation module
        panel.resultBlock = resultBlock;
        panel.statusSpan = statusSpan;
        panel._infoRow = infoRow;
        panel.thinkPre = thinkScroll;

        const translateOpts = { thinkPre: thinkScroll };
        try {
            if (translate && typeof translate.startTranslation === 'function') {
                translate.startTranslation(panel, translateOpts);
            } else if (window.etr_translate && typeof window.etr_translate.startTranslation === 'function') {
                window.etr_translate.startTranslation(panel, translateOpts);
            }
        } catch (err) {
            console.warn('启动翻译失败:', err);
            statusSpan.textContent = '启动翻译失败';
            statusSpan.style.color = '#ff8080';
        }

        panel.ensureVisible = ensureVisible;

        return panel;
    }

    function _removePanelImpl(options = {}) {
        const existing = document.getElementById('etranslate-panel');
        if (!existing) {
            if (options && options.clearSelection) {
                try { const sel = window.getSelection(); if (sel && typeof sel.removeAllRanges === 'function') sel.removeAllRanges(); } catch (e) { }
            }
            return null;
        }

        detachOutsideDismiss(existing);

        try {
            if (existing._resizeObserver) {
                try { existing._resizeObserver.disconnect(); } catch (e) { }
                existing._resizeObserver = null;
            }
        } catch (e) { }

        try {
            if (existing._dragHandlers) {
                const { onHeaderPointerDown, onHeaderPointerMove, onHeaderPointerUp } = existing._dragHandlers;
                if (existing._headerElement) {
                    existing._headerElement.removeEventListener('pointerdown', onHeaderPointerDown);
                }
                document.removeEventListener('pointermove', onHeaderPointerMove, true);
                document.removeEventListener('pointerup', onHeaderPointerUp, true);
                existing._dragHandlers = null;
                existing._headerElement = null;
            }
        } catch (e) { }

        try {
            if (existing._splitterHandlers) {
                const { onSplitterPointerDown, onSplitterPointerMove, onSplitterPointerUp } = existing._splitterHandlers;
                if (existing._splitterElement) {
                    existing._splitterElement.removeEventListener('pointerdown', onSplitterPointerDown);
                }
                document.removeEventListener('pointermove', onSplitterPointerMove, true);
                document.removeEventListener('pointerup', onSplitterPointerUp, true);
                existing._splitterHandlers = null;
                existing._splitterElement = null;
            }
        } catch (e) { }

        try { existing.remove(); } catch (e) { }

        if (options && options.clearSelection) {
            try { const sel = window.getSelection(); if (sel && typeof sel.removeAllRanges === 'function') sel.removeAllRanges(); } catch (e) { }
        }

        return null;
    }

    window.etr_ui = window.etr_ui || {};
    window.etr_ui.createPanel = _createPanelImpl;
    window.etr_ui.removePanel = _removePanelImpl;
    window.etr_ui.createTooltip = _createPanelImpl;
    window.etr_ui.removeTooltip = _removePanelImpl;
})();