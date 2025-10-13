// ui/tooltip.js - 专注式选项卡 Splitter 布局
(function () {
    const utils = window.etr_utils || {};
    const storage = window.etr_storage || {};
    const translate = window.etr_translate || {};
    const tooltipParts = window.etr_tooltip_parts || {};
    const fetchActiveSettingsCached = typeof storage.fetchActiveSettingsCached === 'function'
        ? storage.fetchActiveSettingsCached
        : (cb) => cb && cb({});

    const HeaderCls = tooltipParts.TooltipHeader || null;
    const LeftPaneCls = tooltipParts.TooltipLeftPane || null;
    const SplitterCls = tooltipParts.TooltipSplitter || null;
    const RightPaneCls = tooltipParts.TooltipRightPane || null;
    const FooterCls = tooltipParts.TooltipFooter || null;

    if (!HeaderCls || !LeftPaneCls || !SplitterCls || !RightPaneCls || !FooterCls) {
        console.warn('[etranslate] tooltip parts未加载，无法构建 UI');
        return;
    }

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
    let savedPanelScroll = { result: 0, think: 0 };
    let savedLeftWidth = null;
    let savedLeftCollapsed = false;
    let isAutoTranslateEnabled = false;
    // last width to restore when expanding
    let lastLeftWidth = null;

    function loadSavedStateOnce() {
        // Load most UI state from sync (panel size/pos/left width). Load collapsed state from local only.
        storageGet('sync', ['panelSize', 'panelPosition', 'leftPaneWidth', 'isAutoTranslateEnabled'], (res) => {
            try { if (res && res.panelSize && res.panelSize.width && res.panelSize.height) savedPanelSize = res.panelSize; } catch (e) { }
            try { if (res && res.panelPosition && typeof res.panelPosition.left === 'number' && typeof res.panelPosition.top === 'number') savedPanelPos = res.panelPosition; } catch (e) { }
            try { if (res && res.leftPaneWidth && typeof res.leftPaneWidth === 'number') savedLeftWidth = res.leftPaneWidth; } catch (e) { }
            try { isAutoTranslateEnabled = !!(res && res.isAutoTranslateEnabled); } catch (e) { isAutoTranslateEnabled = false; }
        });

        // leftPaneCollapsed should be stored locally only (do not sync)
        try {
            storageGet('local', ['leftPaneCollapsed', 'panelScroll'], (localRes) => {
                try { savedLeftCollapsed = !!(localRes && localRes.leftPaneCollapsed); } catch (e) { savedLeftCollapsed = false; }
                try {
                    if (localRes && localRes.panelScroll && (typeof localRes.panelScroll.result === 'number' || typeof localRes.panelScroll.think === 'number')) {
                        savedPanelScroll = { ...savedPanelScroll, ...localRes.panelScroll };
                    }
                } catch (e) { }
            });
        } catch (e) {
            // fallback: attempt to read from sync if local fails
            try { storageGet('sync', ['leftPaneCollapsed'], (res2) => { savedLeftCollapsed = !!(res2 && res2.leftPaneCollapsed); }); } catch (ee) { savedLeftCollapsed = false; }
        }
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
    // keep lastLeftWidth in sync
    const persistLeftWidthAndRemember = (width) => {
        if (typeof width === 'number' && width > 200) lastLeftWidth = Math.round(width);
        persistLeftWidth(width);
    };
    // Persist collapsed state to local storage only (do not sync this preference)
    const persistLeftCollapsed = debounce((val) => {
        try { storageSet('local', { leftPaneCollapsed: !!val }); } catch (err) { try { storageSetFallback({ leftPaneCollapsed: !!val }); } catch (ee) { } }
    }, 200);

    const persistPanelScroll = debounce((scroll) => {
        try { storageSet('local', { panelScroll: scroll }); } catch (err) { try { storageSetFallback({ panelScroll: scroll }); } catch (ee) { } }
    }, 180);

    function injectStyles() {
        const styleId = 'etr-tooltip-modern-styles';
        if (document.getElementById(styleId)) return;
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = `
            #etranslate-panel { opacity: 0; transform: translateY(8px); transition: opacity 160ms ease, transform 160ms ease; }
            #etranslate-panel.etr-visible { opacity: 1; transform: translateY(0); }
            #etranslate-panel .etr-tab-btn { border: none; background: transparent; color: rgba(240,240,240,0.82); font-size: 11px; padding: 6px 10px; cursor: pointer; border-radius: 6px; transition: background 0.18s ease, color 0.18s ease; }
            #etranslate-panel .etr-tab-btn[data-active="true"] { background: rgba(255,255,255,0.12); color: #fff; }
            #etranslate-panel .etr-tab-btn:hover { background: rgba(255,255,255,0.08); }
            #etranslate-panel .etr-inline-bar { display:flex; align-items:center; gap:6px; padding:4px 8px; margin:0 -2px 4px -2px; border-bottom:1px solid rgba(255,255,255,0.06); flex-shrink:0; }
            #etranslate-panel .etr-splitter { position: relative; }
            #etranslate-panel .etr-splitter::after { content: ''; position: absolute; inset: 18px 2px; border-radius: 2px; background: rgba(255,255,255,0.18); opacity: 0; transition: opacity 0.18s ease; }
            #etranslate-panel .etr-splitter:hover::after { opacity: 1; }
            /* left pane animated collapse */
            #etranslate-panel .etr-left { transition: width 220ms cubic-bezier(.2,.9,.2,1), opacity 180ms ease; overflow: hidden; }
            #etranslate-panel .etr-left.collapsed { width: 0 !important; opacity: 0; pointer-events: none; }
            #etranslate-panel .etr-splitter { display:flex; align-items:center; justify-content:center; }
            /* collapse button shares inline bar aesthetic */
            #etranslate-panel .etr-collapse-btn { width:28px; height:28px; border-radius:8px; border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.06); color: rgba(240,240,240,0.88); cursor:pointer; display:flex; align-items:center; justify-content:center; transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease, transform 0.18s ease; }
            #etranslate-panel .etr-collapse-btn:hover,
            #etranslate-panel .etr-collapse-btn:focus-visible { background: rgba(255,255,255,0.12); border-color: rgba(255,255,255,0.26); color:#fff; }
            #etranslate-panel .etr-collapse-btn:active { transform: scale(0.94); }
            #etranslate-panel .etr-collapse-btn:focus { outline: 2px solid rgba(76,143,255,0.32); outline-offset: 2px; }
            #etranslate-panel .etr-collapse-btn svg { width:16px; height:16px; transition: transform 180ms cubic-bezier(.2,.9,.2,1); transform-origin: 50% 50%; }
            #etranslate-panel .etr-retry-btn { margin-left:auto; border-radius:8px; border:1px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.08); color: rgba(248,250,255,0.92); font-size:12px; padding:4px 12px; cursor:pointer; transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease; }
            #etranslate-panel .etr-retry-btn:hover,
            #etranslate-panel .etr-retry-btn:focus-visible { background: rgba(255,255,255,0.18); border-color: rgba(255,255,255,0.32); color:#fff; box-shadow: 0 0 0 2px rgba(82,140,255,0.22); }
            #etranslate-panel .etr-retry-btn:focus { outline: none; }
            #etranslate-panel .etr-retry-btn:active { transform: scale(0.97); }
            #etranslate-panel .etr-retry-btn:disabled { opacity:0.55; cursor: not-allowed; background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.12); color: rgba(238,240,245,0.65); box-shadow: none; }
            #etranslate-panel .etr-retry-btn[aria-busy="true"] { position: relative; cursor: progress; padding-right: 28px; }
            #etranslate-panel .etr-retry-btn[aria-busy="true"]::after { content: ''; position: absolute; top: 50%; right: 8px; width: 12px; height: 12px; border-radius: 50%; border: 2px solid rgba(248,250,255,0.75); border-top-color: transparent; transform: translateY(-50%); animation: etr-spin 0.8s linear infinite; opacity: 0.85; }
            #etranslate-panel .etr-footer { font-size: 12px; }
            #etranslate-panel .etr-info-row { font-size: 12px; color: rgba(220,220,230,0.68); }
            #etranslate-panel .etr-info-text { flex:1 1 auto; min-width:0; color: rgba(220,220,230,0.72); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
            #etranslate-panel .etr-result { scrollbar-width: thin; }
            #etranslate-panel .etr-result::-webkit-scrollbar { width: 8px; }
            #etranslate-panel .etr-result::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 8px; }
            #etranslate-panel .etr-original, #etranslate-panel .etr-think { scrollbar-width: thin; }
            #etranslate-panel .etr-original::-webkit-scrollbar, #etranslate-panel .etr-think::-webkit-scrollbar { width: 8px; }
            #etranslate-panel .etr-original::-webkit-scrollbar-thumb, #etranslate-panel .etr-think::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 8px; }
            #etranslate-panel button[disabled] { opacity: 0.5; cursor: not-allowed; }

            /* Style selects to match dark panel theme (history dropdown) */
            #etranslate-panel select {
                background: rgba(255,255,255,0.04) !important;
                color: #ffffff !important;
                border: 1px solid rgba(255,255,255,0.12) !important;
                padding: 2px 6px !important;
                border-radius: 6px !important;
                -webkit-appearance: none !important;
                appearance: none !important;
            }
            #etranslate-panel select option {
                background: rgba(20,24,28,0.98) !important;
                color: #e6e9f0 !important;
            }
            #etranslate-panel select option:checked,
            #etranslate-panel select option[selected] {
                background: rgba(255,255,255,0.08) !important;
                color: #ffffff !important;
            }
            @keyframes etr-spin { from { transform: translateY(-50%) rotate(0deg); } to { transform: translateY(-50%) rotate(360deg); } }
        `;
        document.head.appendChild(style);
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
        const preferAnchor = !!(options && options.preferAnchor);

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

        const footerComponent = new FooterCls({ isAutoTranslateEnabled });
        const footer = footerComponent.element;
        const statusSpan = footerComponent.statusSpan;
        const autoCheckbox = footerComponent.checkbox;

        const emitStatus = (info = {}) => {
            try { footerComponent.setStatus(info); } catch (e) { }
        };

        const headerComponent = new HeaderCls({
            onClose: () => { if (onClose) onClose(); else _removePanelImpl(); }
        });
        const header = headerComponent.element;
        const closeBtn = headerComponent.closeButton;

        const leftPaneComponent = new LeftPaneCls({
            selectedText,
            onStatus: emitStatus,
            onThinkContentChange: (hasThink) => {
                // Think content change callback - no auto-switching
            },
            onChatSend: (messages) => {
                // messages may be null -> use selectedText as single user message
                const msgs = Array.isArray(messages) ? messages : (messages == null ? [{ role: 'user', content: selectedText || '' }] : null);
                try {
                    // prepare chat-mode data
                    if (Array.isArray(msgs)) {
                        const firstUser = msgs.find((m) => m && m.role === 'user' && typeof m.content === 'string');
                        if (firstUser && firstUser.content) {
                            try { panel.dataset.selectedText = firstUser.content; } catch (e) { }
                        }
                        try { panel.dataset.messages = JSON.stringify(msgs); } catch (e) { }
                        if (leftPaneComponent && typeof leftPaneComponent.setOriginalText === 'function') {
                            try { leftPaneComponent.setOriginalText(firstUser ? firstUser.content : ''); } catch (e) { }
                        }
                    }
                    // set dataset mode for translate.js to recognize chat
                    try { panel.dataset.mode = 'chat'; } catch (e) { }
                    // reuse the same retry flow so debug/request/response are handled identically
                    if (typeof triggerTranslation === 'function') triggerTranslation();
                } catch (e) { console.warn('触发 Chat 发送失败:', e); }
            }
        });
        const leftPane = leftPaneComponent.element;
        const thinkScroll = leftPaneComponent.thinkPre;

        const splitterComponent = new SplitterCls({
            panelElement: panel,
            leftPane: leftPaneComponent,
            onWidthCommit: persistLeftWidthAndRemember,
            onToggleRequest: (nextCollapsed) => setCollapsedState(nextCollapsed)
        });
        const splitter = splitterComponent.element;

        const rightPaneComponent = new RightPaneCls({
            onToggleCollapse: (nextCollapsed) => setCollapsedState(nextCollapsed)
        });
        const rightPane = rightPaneComponent.element;
        const collapseInlineBtn = rightPaneComponent.collapseButton;
        const infoText = rightPaneComponent.infoText;
        const resultBlock = rightPaneComponent.resultBlock;

        splitterComponent.setCollapsed(false);
        rightPaneComponent.setCollapsed(false);

        const mainArea = document.createElement('div');
        mainArea.style.cssText = 'display:flex; flex:1 1 auto; min-height:0; position:relative;';

        mainArea.appendChild(leftPane);
        mainArea.appendChild(splitter);
        mainArea.appendChild(rightPane);

        panel.appendChild(header);
        panel.appendChild(mainArea);
        panel.appendChild(footer);
        document.body.appendChild(panel);

        panel._components = {
            header: headerComponent,
            left: leftPaneComponent,
            splitter: splitterComponent,
            right: rightPaneComponent,
            footer: footerComponent
        };

        // initialize panel dataset mode
        try { panel.dataset.mode = ''; } catch (e) { }

        // collapse/expand behaviour
        let lastLeftWidth = (typeof savedLeftWidth === 'number' && savedLeftWidth > 200) ? savedLeftWidth : null;
        if (typeof savedLeftWidth === 'number' && savedLeftWidth > 200) {
            leftPaneComponent.applyWidth(savedLeftWidth);
            leftPaneComponent.rememberWidth(savedLeftWidth);
        }
        function setCollapsedState(collapsed, opts = {}) {
            const suppressFocus = !!(opts && opts.suppressFocus);
            const nextState = !!collapsed;
            const previous = panel._leftCollapsed;
            panel._leftCollapsed = nextState;
            try { panel.setAttribute('aria-expanded', nextState ? 'false' : 'true'); } catch (e) { }
            rightPaneComponent.setCollapsed(nextState);
            splitterComponent.setCollapsed(nextState);
            if (previous === nextState) {
                if (nextState) {
                    leftPaneComponent.setCollapsed(true, { preserveWidth: true });
                } else {
                    leftPaneComponent.setCollapsed(false, { preserveWidth: true });
                }
                persistLeftCollapsed(panel._leftCollapsed);
                return;
            }
            if (nextState) {
                try {
                    const rectWidth = leftPaneComponent.getCurrentWidth();
                    if (!lastLeftWidth || lastLeftWidth < 220) {
                        lastLeftWidth = Math.round(rectWidth);
                    }
                    leftPaneComponent.rememberWidth(lastLeftWidth);
                } catch (e) { }
                leftPaneComponent.setCollapsed(true);
                try { if (collapseInlineBtn && typeof collapseInlineBtn.focus === 'function') collapseInlineBtn.focus({ preventScroll: true }); } catch (e) { try { collapseInlineBtn && collapseInlineBtn.focus && collapseInlineBtn.focus(); } catch (ee) { } }
            } else {
                const restoreWidth = (lastLeftWidth && lastLeftWidth > 200)
                    ? lastLeftWidth
                    : (typeof savedLeftWidth === 'number' && savedLeftWidth > 200 ? savedLeftWidth : null);
                if (restoreWidth) {
                    leftPaneComponent.applyWidth(restoreWidth);
                    leftPaneComponent.rememberWidth(restoreWidth);
                } else {
                    leftPaneComponent.clearWidth();
                }
                leftPaneComponent.setCollapsed(false, { preserveWidth: true });
                if (!suppressFocus && previous === true && typeof leftPaneComponent.focusFirstInteractive === 'function') {
                    // Only autofocus when user actively expanded from a collapsed state; avoid on initial open to prevent page scroll jumps
                    try { leftPaneComponent.focusFirstInteractive(); } catch (e) { }
                }
            }
            persistLeftCollapsed(panel._leftCollapsed);
        }

        // apply saved collapsed state (if any) - read from local storage and apply when available
        try {
            storageGet('local', ['leftPaneCollapsed'], (localRes) => {
                try { setCollapsedState(!!(localRes && localRes.leftPaneCollapsed), { suppressFocus: true }); } catch (e) { try { setCollapsedState(!!savedLeftCollapsed, { suppressFocus: true }); } catch (ee) { } }
            });
        } catch (e) {
            try { setCollapsedState(!!savedLeftCollapsed, { suppressFocus: true }); } catch (ee) { }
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

            if (!preferAnchor && savedPanelPos && typeof savedPanelPos.left === 'number' && typeof savedPanelPos.top === 'number') {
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

        const isRestoreOnlyOpen = !!(options && options.restoreOnly);
        requestAnimationFrame(() => {
            placePanel();
            panel.classList.add('etr-visible');
            // Always start at top to avoid page jump to bottom
            try { resultBlock.scrollTop = 0; } catch (e) { }
            try { if (thinkScroll) thinkScroll.scrollTop = 0; } catch (e) { }
        });

        attachOutsideDismiss(panel, () => { if (onClose) onClose(); else _removePanelImpl(); });

        autoCheckbox.addEventListener('change', (ev) => {
            isAutoTranslateEnabled = !!ev.target.checked;
            try { storageSet('sync', { isAutoTranslateEnabled }); } catch (err) { try { storageSetFallback({ isAutoTranslateEnabled }); } catch (ee) { } }
        });

        // no 'callApiOnOpen' setting anymore

        // Connect to translation module
        panel.resultBlock = resultBlock;
        panel.statusSpan = statusSpan;
        // expose the compact info text element for translate module
        panel._infoRow = infoText;
        panel.thinkPre = thinkScroll;
        panel._debugPane = leftPaneComponent;

        const translateOpts = { thinkPre: thinkScroll, debugPane: leftPaneComponent, debugEnabled: false };
        try { leftPaneComponent.setDebugEnabled(false); } catch (e) { }
        fetchActiveSettingsCached((settings) => {
            try {
                const debugEnabled = !!(settings && settings.debugMode);
                translateOpts.debugEnabled = debugEnabled;
                panel._debugEnabled = debugEnabled;
                if (typeof leftPaneComponent.setDebugEnabled === 'function') {
                    leftPaneComponent.setDebugEnabled(debugEnabled);
                }
            } catch (e) {
                console.warn('初始化调试设置失败:', e);
            }
        });

        const triggerTranslation = () => {
            if (panel._retryButton) {
                try {
                    panel._retryButton.disabled = true;
                    panel._retryButton.setAttribute('aria-busy', 'true');
                } catch (e) { }
            }
            const launch = () => {
                try {
                    try {
                        translateOpts.debugEnabled = !!leftPaneComponent.debugEnabled;
                        panel._debugEnabled = translateOpts.debugEnabled;
                    } catch (e) { }
                    if (translate && typeof translate.startTranslation === 'function') {
                        translate.startTranslation(panel, translateOpts);
                    } else if (window.etr_translate && typeof window.etr_translate.startTranslation === 'function') {
                        window.etr_translate.startTranslation(panel, translateOpts);
                    } else {
                        throw new Error('翻译模块不可用');
                    }
                } catch (err) {
                    console.warn('启动翻译失败:', err);
                    if (statusSpan) {
                        statusSpan.textContent = '翻译启动失败';
                        statusSpan.style.color = '#ff8080';
                    }
                    if (panel._retryButton) {
                        try {
                            panel._retryButton.disabled = false;
                            panel._retryButton.removeAttribute('aria-busy');
                        } catch (e) { }
                    }
                }
            };

            fetchActiveSettingsCached((settings) => {
                try {
                    const debugEnabled = !!(settings && settings.debugMode);
                    translateOpts.debugEnabled = debugEnabled;
                    panel._debugEnabled = debugEnabled;
                    if (typeof leftPaneComponent.setDebugEnabled === 'function') {
                        leftPaneComponent.setDebugEnabled(debugEnabled);
                    }
                } catch (e) {
                    console.warn('刷新调试设置失败:', e);
                } finally {
                    launch();
                }
            });
        };

        panel._retryButton = rightPaneComponent.retryButton || null;
        if (typeof rightPaneComponent.setRetryHandler === 'function') {
            rightPaneComponent.setRetryHandler(() => {
                if (panel.isTranslating) return;
                triggerTranslation();
            });
        } else if (panel._retryButton) {
            panel._retryButton.disabled = false;
        }

        // Persist scroll on change
        try {
            resultBlock.addEventListener('scroll', () => {
                savedPanelScroll.result = resultBlock.scrollTop || 0;
                persistPanelScroll({ ...savedPanelScroll });
            }, { passive: true });
            if (thinkScroll) {
                thinkScroll.addEventListener('scroll', () => {
                    savedPanelScroll.think = thinkScroll.scrollTop || 0;
                    persistPanelScroll({ ...savedPanelScroll });
                }, { passive: true });
            }
        } catch (e) { }

        // Load translation history (best effort) and render selector if supported by right pane
        try {
            storageGet('local', ['translationHistory'], (res) => {
                try {
                    const histRaw = (res && Array.isArray(res.translationHistory)) ? res.translationHistory : (window.etr_translationHistory || []);
                    const hist = Array.isArray(histRaw) ? histRaw.slice(0, 10) : [];
                    if (!Array.isArray(window.etr_translationHistory)) window.etr_translationHistory = hist.slice();
                    if (typeof rightPaneComponent.setHistory === 'function') {
                        rightPaneComponent.setHistory(hist);
                        const sel = rightPaneComponent.historySelect;
                        if (sel) {
                            sel.addEventListener('change', () => {
                                const idx = parseInt(sel.value, 10);
                                const item = hist[idx];
                                if (!item) return;
                                try { panel.dataset.selectedText = item.selectedText || ''; } catch (e) { }
                                if (leftPaneComponent && typeof leftPaneComponent.setOriginalText === 'function') {
                                    try { leftPaneComponent.setOriginalText(item.selectedText || ''); } catch (e) { }
                                }
                                resultBlock.textContent = item.final || '';
                                if (thinkScroll) thinkScroll.textContent = item.think || '';
                                // reset scroll positions when switching history entry
                                try { resultBlock.scrollTop = 0; } catch (e) { }
                                try { if (thinkScroll) thinkScroll.scrollTop = 0; } catch (e) { }
                                try { if (panel.thinkPre && panel.thinkPre._updateCopyBtn) panel.thinkPre._updateCopyBtn(); } catch (e) { }
                                if (statusSpan) {
                                    statusSpan.textContent = '已恢复 · ' + (new Date(item.time)).toLocaleString();
                                    statusSpan.style.color = '#188038';
                                }
                            });
                        }
                    }
                } catch (e) { }
            });
        } catch (e) { }

        // If caller requested restore-only (from context menu or option), populate UI from last translation and skip re-translation
        try {
            const restoreOnly = !!(options && options.restoreOnly);
            if (restoreOnly) {
                // Populate result and think from in-memory cache if available
                try {
                    const last = (window && window.etr_lastTranslation) ? window.etr_lastTranslation : null;
                    if (last) {
                        if (resultBlock) resultBlock.textContent = last.final || '无翻译内容';
                        try { if (panel.thinkPre) panel.thinkPre.textContent = last.think || ''; } catch (e) { }
                        try { panel.dataset.selectedText = last.selectedText || panel.dataset.selectedText || ''; } catch (e) { }
                        if (statusSpan) {
                            statusSpan.textContent = '已恢复 · ' + (new Date(last.time)).toLocaleString();
                            statusSpan.style.color = '#188038';
                        }
                        // Reset scroll to top on restore-only open
                        try { resultBlock.scrollTop = 0; } catch (e) { }
                        try { if (thinkScroll) thinkScroll.scrollTop = 0; } catch (e) { }
                    } else {
                        // No in-memory last translation: if history exists, show the first item
                        const hist = (window && Array.isArray(window.etr_translationHistory)) ? window.etr_translationHistory : null;
                        if (hist && hist.length > 0) {
                            const first = hist[0];
                            if (resultBlock) resultBlock.textContent = first.final || '无翻译内容';
                            try { if (panel.thinkPre) panel.thinkPre.textContent = first.think || ''; } catch (e) { }
                            try { panel.dataset.selectedText = first.selectedText || panel.dataset.selectedText || ''; } catch (e) { }
                            if (statusSpan) {
                                statusSpan.textContent = '已恢复 · ' + (new Date(first.time)).toLocaleString();
                                statusSpan.style.color = '#188038';
                            }
                            // Reset scroll to top on restore-only open
                            try { resultBlock.scrollTop = 0; } catch (e) { }
                            try { if (thinkScroll) thinkScroll.scrollTop = 0; } catch (e) { }
                        } else {
                            // No history available either: show friendly empty-state
                            if (resultBlock) resultBlock.textContent = '暂无历史翻译内容\n\n选择文本后点击“重新翻译”或在左侧输入后发送。';
                            try { if (panel.thinkPre) panel.thinkPre.textContent = ''; } catch (ee) { }
                            try { if (panel.thinkPre && panel.thinkPre._updateCopyBtn) panel.thinkPre._updateCopyBtn(); } catch (ee) { }
                            if (statusSpan) {
                                statusSpan.textContent = '仅恢复 · 无历史';
                                statusSpan.style.color = '#aeb7c6';
                            }
                            try { resultBlock.scrollTop = 0; } catch (e) { }
                            try { if (thinkScroll) thinkScroll.scrollTop = 0; } catch (e) { }
                        }
                    }
                } catch (e) { /* ignore restore errors */ }
            } else {
                triggerTranslation();
            }
        } catch (e) {
            try { triggerTranslation(); } catch (ee) { }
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
            if (existing._components) {
                Object.values(existing._components).forEach((comp) => {
                    try {
                        if (comp && typeof comp.destroy === 'function') {
                            comp.destroy();
                        }
                    } catch (err) { }
                });
                existing._components = null;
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