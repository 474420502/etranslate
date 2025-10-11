// ui/tooltip.js - encapsulates tooltip DOM creation and removal (full impl)
(function () {
    const utils = window.etr_utils || {};
    const storage = window.etr_storage || {};
    const translate = window.etr_translate || {};

    const debounce = (utils && utils.debounce) ? utils.debounce : function (fn, t) { let to; return (...a) => { clearTimeout(to); to = setTimeout(() => fn.apply(this, a), t); }; };
    const clampToViewport = (utils && utils.clampToViewport) ? utils.clampToViewport : function (l, t/*,w,h,margin*/) { return { left: Math.max(8, l), top: Math.max(8, t) }; };
    const resolveAnchorPoint = (utils && utils.resolveAnchorPoint) ? utils.resolveAnchorPoint : (p) => ({ pageX: (p && p.pageX) || 0, pageY: (p && p.pageY) || 0 });
    const getSelectionRect = (utils && utils.getSelectionRect) ? utils.getSelectionRect : () => null;
    const getSelectedText = (utils && utils.getSelectedText) ? utils.getSelectedText : (() => { try { const s = window.getSelection(); return s ? s.toString().trim() : ''; } catch (e) { return ''; } });

    const storageGet = (storage && storage.storageGet) ? storage.storageGet : function (area, keys, cb) { if (cb) cb({}); };
    const storageSet = (storage && storage.storageSet) ? storage.storageSet : function (area, obj, cb) { if (cb) cb && cb(); };
    const storageSetFallback = (storage && storage.storageSetFallback) ? storage.storageSetFallback : function (obj, cb) { if (cb) cb && cb(); };

    // local cached panel size/pos used by the UI
    let savedPanelSize = { width: 500, height: 480 };
    let savedPanelPos = null;
    let isAutoTranslateEnabled = false;

    // try to load saved panel size/pos and autoTranslate state on first create
    function loadSavedStateOnce() {
        try {
            storageGet('sync', ['panelSize', 'panelPosition', 'isAutoTranslateEnabled'], (res) => {
                try { if (res && res.panelSize && res.panelSize.width && res.panelSize.height) savedPanelSize = res.panelSize; } catch (e) { }
                try { if (res && res.panelPosition && typeof res.panelPosition.left === 'number' && typeof res.panelPosition.top === 'number') savedPanelPos = res.panelPosition; } catch (e) { }
                try { isAutoTranslateEnabled = !!res.isAutoTranslateEnabled; } catch (e) { }
            });
        } catch (e) { }
    }
    loadSavedStateOnce();

    // debounced saves
    const savePanelSizeDebounced = debounce((newSize) => {
        try { storageSet('sync', { panelSize: newSize }, () => { }); } catch (e) { try { storageSetFallback({ panelSize: newSize }); } catch (ee) { } }
    }, 120);
    const savePanelPosDebounced = debounce((pos) => {
        try { storageSet('sync', { panelPosition: pos }, () => { }); } catch (e) { try { storageSetFallback({ panelPosition: pos }); } catch (ee) { } }
    }, 180);

    // the actual implementations
    function _createTooltipImpl(selectedText, position, isExpanded = false) {
        try {
            // remove existing
            _removeTooltipImpl({ clearSelection: false });
        } catch (e) { }

        const tooltip = document.createElement('div');
        tooltip.id = 'etranslate-tooltip';
        tooltip.dataset.selectedText = selectedText;
        tooltip.dataset.isExpanded = 'false';

        const icon = document.createElement('div');
        icon.id = 'etranslate-icon';
        icon.textContent = '译';
        icon.style.cssText = `
            width: 32px;
            height: 32px;
            background: hsla(212,72%,59%,0.55);
            color: rgba(255,255,255,0.82);
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 16px;
            font-weight: 600;
            line-height: 1;
            cursor: pointer;
            box-sizing: border-box;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
            border: 1px solid rgba(255,255,255,0.18);
            user-select: none;
            transition: transform 0.2s ease, opacity 0.15s ease, box-shadow 0.2s ease;
            opacity: 0.95;
            font-family: 'Noto Sans SC','Microsoft YaHei','PingFang SC',sans-serif;
        `;
        icon.style.pointerEvents = 'auto';
        icon.onmouseover = () => {
            icon.style.transform = 'scale(1.08)';
            icon.style.boxShadow = '0 8px 20px rgba(0,0,0,0.28)';
            icon.style.background = 'hsla(212,72%,59%,0.72)';
        };
        icon.onmouseout = () => {
            icon.style.transform = 'scale(1)';
            icon.style.boxShadow = '0 4px 12px rgba(0,0,0,0.25)';
            icon.style.background = 'hsla(212,72%,59%,0.55)';
        };
        tooltip.appendChild(icon);

        try {
            tooltip.style.background = 'transparent';
            tooltip.style.border = 'none';
            tooltip.style.boxShadow = 'none';
            tooltip.style.display = 'inline-flex';
            tooltip.style.alignItems = 'center';
            tooltip.style.justifyContent = 'center';
            tooltip.style.padding = '0';
            tooltip.style.width = 'auto';
            tooltip.style.height = 'auto';
        } catch (e) { }

        const panel = document.createElement('div');
        panel.id = 'etranslate-panel';
        panel.style.display = 'none';
        panel.style.visibility = 'hidden';
        panel.style.position = 'absolute';
        panel.style.left = '0'; panel.style.top = '0'; panel.style.transform = 'none';
        const resolvedPanelWidth = Math.max((savedPanelSize && savedPanelSize.width) ? savedPanelSize.width : 0, 640);
        panel.style.width = `${resolvedPanelWidth}px`;
        savedPanelSize.width = resolvedPanelWidth;
        panel.style.height = (savedPanelSize && savedPanelSize.height) ? `${savedPanelSize.height}px` : '480px';
        panel.style.maxWidth = '95vw'; panel.style.minWidth = '600px'; panel.style.minHeight = '240px';
        panel.style.background = '#333'; panel.style.color = 'white'; panel.style.padding = '12px'; panel.style.borderRadius = '6px';
        panel.style.boxShadow = '0 6px 16px rgba(0,0,0,0.35)'; panel.style.textAlign = 'left'; panel.style.resize = 'both'; panel.style.overflow = 'auto'; panel.style.flexDirection = 'column';
        panel.style.pointerEvents = 'auto';

        const headerRow = document.createElement('div');
        headerRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:8px;';
        const title = document.createElement('div'); title.textContent = '划词翻译'; title.style.cssText = 'font-weight:600; flex-shrink:0;';
        const infoRow = document.createElement('div'); infoRow.textContent = ''; infoRow.style.cssText = 'font-size:12px; color:#bbb; white-space:nowrap;';
        tooltip._infoRow = infoRow;
        headerRow.appendChild(title); headerRow.appendChild(infoRow);

        // Build left column with tabs for original and think
        const leftTabs = document.createElement('div');
        leftTabs.className = 'etr-left-tabs';
        leftTabs.style.cssText = 'display:flex; gap:8px; margin-bottom:12px; flex-wrap:wrap;';
        const originalTab = document.createElement('button');
        originalTab.textContent = '原文';
        originalTab.style.cssText = 'padding:6px 14px; font-size:13px; border:none; background:#555; color:#fff; border-radius:6px; cursor:pointer; letter-spacing:0.5px; transition:background 160ms ease,color 160ms ease;';
        const thinkTab = document.createElement('button');
        thinkTab.textContent = 'Think';
        thinkTab.style.cssText = 'padding:6px 14px; font-size:13px; border:none; background:#666; color:#fff; border-radius:6px; cursor:pointer; letter-spacing:0.5px; transition:background 160ms ease,color 160ms ease;';
        leftTabs.appendChild(originalTab);
        leftTabs.appendChild(thinkTab);

        const leftContent = document.createElement('div');
        leftContent.style.cssText = 'flex:1 1 auto; overflow-y:auto; display:flex; flex-direction:column; gap:12px; min-height:0;';

        // Original text content
        const originalTextDiv = document.createElement('div');
        originalTextDiv.textContent = selectedText;
        originalTextDiv.style.cssText = 'color:#ddd; background:rgba(255,255,255,0.06); padding:10px; border-radius:6px; display:none;';

        // Think content
        const thinkPre = document.createElement('pre');
        thinkPre.style.cssText = 'background:rgba(255,255,255,0.03); color:#ddd; padding:10px; border-radius:6px; white-space:pre-wrap; display:block; flex:1 1 auto; min-height:140px;';
        thinkPre.textContent = '';

        const thinkToolbar = document.createElement('div');
        thinkToolbar.style.cssText = 'display:flex; gap:8px; align-items:center; justify-content:flex-start;';
        const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.textContent = '复制'; copyBtn.dataset.etr = 'copy'; copyBtn.style.cssText = 'padding:6px 10px; font-size:12px; border-radius:4px; background:#555; color:#fff; border:none; cursor:pointer;'; copyBtn.disabled = true;
        const downloadBtn = document.createElement('button'); downloadBtn.type = 'button'; downloadBtn.textContent = '下载日志'; downloadBtn.dataset.etr = 'download'; downloadBtn.style.cssText = 'padding:6px 10px; font-size:12px; border-radius:4px; background:#666; color:#fff; border:none; cursor:pointer;'; downloadBtn.disabled = true;
        thinkToolbar.appendChild(copyBtn);
        thinkToolbar.appendChild(downloadBtn);
        try { thinkPre._copyBtn = copyBtn; thinkPre._downloadBtn = downloadBtn; } catch (e) { }

        leftContent.appendChild(originalTextDiv);
        leftContent.appendChild(thinkPre);
        leftContent.appendChild(thinkToolbar);

        // (initialization for tabs handled later to consolidate and allow local preference)

        const resultBlock = document.createElement('div'); resultBlock.style.cssText = 'flex-grow:1; overflow-y:auto; white-space:pre-wrap; line-height:1.6; padding:12px; background:rgba(255,255,255,0.04); border-radius:6px; margin:0; font-size:14px;';

        const actionBar = document.createElement('div'); actionBar.style.cssText = 'display:flex; gap:8px; align-items:center; margin-top:8px; border-top:1px solid #555; padding-top:8px; flex-shrink:0;';
        const statusSpan = document.createElement('span'); statusSpan.style.cssText = 'flex:1; font-size:12px; color:#bbb;';
        const autoTranslateLabel = document.createElement('label'); autoTranslateLabel.style.cssText = 'display:flex; align-items:center; gap:6px; font-size:12px; color:#bbb; cursor:pointer;';
        const autoTranslateCheckbox = document.createElement('input'); autoTranslateCheckbox.type = 'checkbox'; autoTranslateCheckbox.checked = !!isAutoTranslateEnabled; autoTranslateLabel.appendChild(autoTranslateCheckbox); autoTranslateLabel.appendChild(document.createTextNode('自动翻译'));
        actionBar.appendChild(statusSpan); actionBar.appendChild(autoTranslateLabel);

        // content wrapper: left column for original+think, right column for result+actions
        const contentWrapper = document.createElement('div');
        contentWrapper.className = 'etr-content-wrapper';
        contentWrapper.style.cssText = 'display:flex; gap:0; width:100%; align-items:stretch; flex-wrap:nowrap; position:relative;';

        const leftCol = document.createElement('div');
        leftCol.className = 'etr-left-col';
        leftCol.style.cssText = 'flex:0 0 auto; min-width:0; display:flex; flex-direction:column; gap:12px; padding:12px 16px 12px 12px;';
        const splitterHandle = document.createElement('div');
        splitterHandle.className = 'etr-splitter-handle';
        splitterHandle.setAttribute('role', 'separator');
        splitterHandle.setAttribute('aria-orientation', 'vertical');
        splitterHandle.setAttribute('aria-label', '调整原文宽度');
        splitterHandle.style.cssText = 'flex:0 0 4px; cursor:col-resize; background:rgba(120,130,150,0.35); align-self:stretch; border-radius:2px; transition:background 160ms ease; position:relative; z-index:3; touch-action:none;';
        splitterHandle.setAttribute('tabindex', '0');
        const rightCol = document.createElement('div');
        rightCol.className = 'etr-right-col';
        rightCol.style.cssText = 'flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:12px; padding:12px; padding-left:18px;';

        leftCol.appendChild(leftTabs);
        leftCol.appendChild(leftContent);
        rightCol.appendChild(resultBlock); rightCol.appendChild(actionBar);
        contentWrapper.appendChild(leftCol); contentWrapper.appendChild(splitterHandle); contentWrapper.appendChild(rightCol);

        const leftPanePrefsKey = 'etr_left_pane_prefs';
        const MIN_LEFT_WIDTH = 140;
        const COLLAPSE_THRESHOLD = 110;
        const MIN_RIGHT_WIDTH = 220;
        let leftPanePrefs = { width: Math.max((resolvedPanelWidth || 640) / 2, MIN_LEFT_WIDTH + 40), collapsed: false };
        try {
            const storedPrefs = localStorage.getItem(leftPanePrefsKey);
            if (storedPrefs) {
                const parsed = JSON.parse(storedPrefs);
                if (parsed && typeof parsed === 'object') {
                    if (typeof parsed.width === 'number' && !Number.isNaN(parsed.width)) leftPanePrefs.width = parsed.width;
                    if (typeof parsed.collapsed === 'boolean') leftPanePrefs.collapsed = parsed.collapsed;
                }
            }
        } catch (e) { }
        if (!leftPanePrefs || typeof leftPanePrefs !== 'object') leftPanePrefs = { width: Math.max((resolvedPanelWidth || 640) / 2, MIN_LEFT_WIDTH + 40), collapsed: false };
        if (typeof leftPanePrefs.width !== 'number' || Number.isNaN(leftPanePrefs.width)) {
            leftPanePrefs.width = Math.max((resolvedPanelWidth || 640) / 2, MIN_LEFT_WIDTH + 40);
        }

        let isDraggingSplitter = false;
        let dragStartX = 0;
        let dragStartWidth = 0;
        let dragRaf = null;
        let isLeftCollapsed = !!leftPanePrefs.collapsed;
        let lastExpandedWidth = Math.max(leftPanePrefs.width || 360, MIN_LEFT_WIDTH + 40);
        leftPanePrefs.width = lastExpandedWidth;
        splitterHandle.setAttribute('aria-expanded', isLeftCollapsed ? 'false' : 'true');
        if (isLeftCollapsed) {
            splitterHandle.classList.add('etr-handle-collapsed');
            leftCol.style.display = 'none';
            leftCol.classList.add('collapsed');
            rightCol.style.paddingLeft = '12px';
        }

        const persistLeftPanePrefs = () => {
            try {
                localStorage.setItem(leftPanePrefsKey, JSON.stringify({ width: lastExpandedWidth, collapsed: isLeftCollapsed }));
            } catch (e) { }
        };

        const applyLeftPaneLayout = (preferredWidth) => {
            const containerRect = contentWrapper.getBoundingClientRect();
            const containerWidth = containerRect && containerRect.width ? containerRect.width : resolvedPanelWidth;
            if (!containerWidth || containerWidth < MIN_LEFT_WIDTH) {
                leftCol.style.display = 'flex';
                leftCol.style.flex = '1 1 0';
                leftCol.style.width = '';
                leftCol.classList.remove('collapsed');
                splitterHandle.classList.remove('etr-handle-collapsed');
                splitterHandle.setAttribute('aria-expanded', 'true');
                rightCol.style.flex = '1 1 auto';
                rightCol.style.paddingLeft = '18px';
                isLeftCollapsed = false;
                leftPanePrefs.collapsed = false;
                return;
            }
            const maxAllowed = containerWidth - MIN_RIGHT_WIDTH;
            const targetWidth = Math.min(Math.max(preferredWidth || lastExpandedWidth, MIN_LEFT_WIDTH), Math.max(maxAllowed, MIN_LEFT_WIDTH));
            leftCol.style.display = 'flex';
            leftCol.style.flex = '0 0 auto';
            leftCol.style.width = `${targetWidth}px`;
            leftCol.classList.remove('collapsed');
            splitterHandle.classList.remove('etr-handle-collapsed');
            splitterHandle.setAttribute('aria-expanded', 'true');
            rightCol.style.flex = '1 1 auto';
            rightCol.style.paddingLeft = '18px';
            isLeftCollapsed = false;
            lastExpandedWidth = targetWidth;
            leftPanePrefs.width = targetWidth;
            leftPanePrefs.collapsed = false;
        };

        const collapseLeftPane = () => {
            leftCol.style.display = 'none';
            leftCol.style.width = '';
            leftCol.classList.add('collapsed');
            splitterHandle.classList.add('etr-handle-collapsed');
            splitterHandle.setAttribute('aria-expanded', 'false');
            rightCol.style.flex = '1 1 auto';
            rightCol.style.paddingLeft = '12px';
            isLeftCollapsed = true;
            leftPanePrefs.collapsed = true;
        };

        const updateLeftPaneFromPrefs = () => {
            if (isLeftCollapsed) {
                collapseLeftPane();
            } else {
                applyLeftPaneLayout(leftPanePrefs.width);
            }
        };

        const setNoSelectState = (enabled) => {
            try {
                document.body.classList.toggle('etr-no-select', !!enabled);
            } catch (e) { }
        };

        const scheduleSplitterLayout = () => {
            try {
                requestAnimationFrame(() => updateLeftPaneFromPrefs());
            } catch (e) {
                updateLeftPaneFromPrefs();
            }
        };

        const onSplitterMouseMove = (ev) => {
            if (!isDraggingSplitter) return;
            if (dragRaf) return;
            const { clientX } = ev;
            const performResize = () => {
                dragRaf = null;
                const delta = clientX - dragStartX;
                const containerRect = contentWrapper.getBoundingClientRect();
                const maxWidth = containerRect.width - MIN_RIGHT_WIDTH;
                let nextWidth = dragStartWidth + delta;
                if (nextWidth <= COLLAPSE_THRESHOLD) {
                    collapseLeftPane();
                } else {
                    if (nextWidth < MIN_LEFT_WIDTH) nextWidth = MIN_LEFT_WIDTH;
                    if (nextWidth > maxWidth) nextWidth = Math.max(maxWidth, MIN_LEFT_WIDTH);
                    applyLeftPaneLayout(nextWidth);
                }
            };
            try {
                dragRaf = requestAnimationFrame(performResize);
            } catch (e) {
                performResize();
            }
        };

        const onSplitterMouseUp = () => {
            if (!isDraggingSplitter) return;
            isDraggingSplitter = false;
            setNoSelectState(false);
            document.removeEventListener('mousemove', onSplitterMouseMove, true);
            document.removeEventListener('mouseup', onSplitterMouseUp, true);
            if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = null; }
            if (!isLeftCollapsed) {
                const currentWidth = leftCol.getBoundingClientRect().width;
                if (currentWidth > MIN_LEFT_WIDTH) lastExpandedWidth = currentWidth;
            }
            persistLeftPanePrefs();
            scheduleSplitterLayout();
        };

        const onSplitterMouseDown = (ev) => {
            if (ev.button !== 0) return;
            ev.preventDefault();
            const leftRect = leftCol.getBoundingClientRect();
            dragStartX = ev.clientX;
            dragStartWidth = leftRect && leftRect.width ? leftRect.width : (isLeftCollapsed ? lastExpandedWidth : MIN_LEFT_WIDTH);
            isDraggingSplitter = true;
            if (isLeftCollapsed) {
                applyLeftPaneLayout(Math.max(dragStartWidth, MIN_LEFT_WIDTH));
            }
            setNoSelectState(true);
            document.addEventListener('mousemove', onSplitterMouseMove, true);
            document.addEventListener('mouseup', onSplitterMouseUp, true);
        };

        const onSplitterDblClick = () => {
            if (isLeftCollapsed) {
                applyLeftPaneLayout(lastExpandedWidth || leftPanePrefs.width || 360);
            } else {
                collapseLeftPane();
            }
            persistLeftPanePrefs();
            scheduleSplitterLayout();
        };

        const onSplitterKeyDown = (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                onSplitterDblClick();
            }
        };

        splitterHandle.addEventListener('mousedown', onSplitterMouseDown);
        splitterHandle.addEventListener('dblclick', onSplitterDblClick);
        splitterHandle.addEventListener('keydown', onSplitterKeyDown);
        tooltip._splitterHandlers = { splitterHandle, onSplitterMouseDown, onSplitterMouseMove, onSplitterMouseUp, onSplitterDblClick, onSplitterKeyDown, setNoSelectState };

        panel.appendChild(headerRow);
        panel.appendChild(contentWrapper);

        tooltip.style.cssText = 'position:absolute; z-index:2147483647; pointer-events:none; isolation:isolate; contain:layout style paint; background:transparent; border:none; box-shadow:none; display:inline-flex; align-items:center; justify-content:center; padding:0; width:auto; height:auto;';
        icon.style.pointerEvents = 'auto'; panel.style.pointerEvents = 'auto';
        // Ensure tooltip is the last child of body to avoid stacking issues
        document.body.appendChild(tooltip);

        // Inject styles into document head
        try {
            const styleId = 'etr-tooltip-styles';
            if (!document.getElementById(styleId)) {
                const style = document.createElement('style');
                style.id = styleId;
                style.textContent = `
                #etranslate-panel { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial; color: #eee; transition: opacity 160ms ease; opacity:0; }
                .etr-panel-show { opacity:1; }
                .etr-content-wrapper { position:relative; display:flex; align-items:stretch; gap:0; }
                .etr-splitter-handle { position:relative; }
                .etr-splitter-handle::before { content:''; position:absolute; inset:8px 1px; border-radius:2px; background:rgba(220,230,255,0.08); transition:background 160ms ease; }
                .etr-splitter-handle:hover { background:rgba(120,130,150,0.48); }
                .etr-splitter-handle:hover::before { background:rgba(220,230,255,0.18); }
                .etr-splitter-handle.etr-handle-collapsed { background:rgba(120,130,150,0.42); }
                .etr-splitter-handle.etr-handle-collapsed::before { background:rgba(220,230,255,0.16); }
                .etr-splitter-handle:focus-visible { outline:2px solid rgba(255,255,255,0.35); outline-offset:2px; }
                .etr-left-tabs button { font-size:13px; }
                .etr-left-col { background: linear-gradient(180deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01)); border-radius:6px; display:flex; flex-direction:column; }
                .etr-left-col.collapsed { display:none !important; }
                .etr-right-col { background: linear-gradient(180deg, rgba(0,0,0,0.03), rgba(255,255,255,0.01)); border-radius:6px; display:flex; flex-direction:column; }
                .etr-left-col div, .etr-left-col pre { font-size:13px; line-height:1.6; color:#e6e6e6; }
                .etr-left-col pre { background: rgba(0,0,0,0.03); padding:10px; border-radius:6px; }
                #etranslate-panel ::-webkit-scrollbar { height:8px; width:8px; }
                #etranslate-panel ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius:6px; }
                #etranslate-panel ::-webkit-scrollbar-track { background: transparent; }
                .etr-left-col, .etr-right-col { box-shadow: inset 0 0 0 1px rgba(255,255,255,0.02); }
                .etr-no-select, .etr-no-select * { user-select: none !important; }
                /* strong isolation */
                #etranslate-tooltip { isolation: isolate; contain: layout style paint; z-index: 2147483647; }
                #etranslate-panel { z-index: 2147483647; }
                `;
                document.head.appendChild(style);
            }
        } catch (e) { }

        // Tab switching logic (consolidated)
        // Default: think tab shown, original collapsed. Persist user's original-tab expanded choice in localStorage (local only, no cloud sync).
        let currentTab = 'think'; // default to think
        const localStorageKey = 'etr_left_original_expanded';
        try {
            const stored = localStorage.getItem(localStorageKey);
            if (stored === '1') {
                // user previously expanded original -> show it
                currentTab = 'original';
            } else {
                currentTab = 'think';
            }
        } catch (e) { currentTab = 'think'; }

        const applyTabState = () => {
            if (currentTab === 'original') {
                originalTextDiv.style.display = 'block';
                thinkPre.style.display = 'none';
                thinkToolbar.style.display = 'none';
                originalTab.style.background = '#777';
                thinkTab.style.background = '#666';
            } else {
                originalTextDiv.style.display = 'none';
                thinkPre.style.display = 'block';
                thinkToolbar.style.display = 'flex';
                thinkTab.style.background = '#777';
                originalTab.style.background = '#666';
            }
        };

        originalTab.addEventListener('click', () => {
            currentTab = 'original';
            try { localStorage.setItem(localStorageKey, '1'); } catch (e) { }
            applyTabState();
        });
        thinkTab.addEventListener('click', () => {
            currentTab = 'think';
            try { localStorage.setItem(localStorageKey, '0'); } catch (e) { }
            applyTabState();
        });
        const scheduleInitialLayout = () => { scheduleSplitterLayout(); };

        // apply initial state
        applyTabState();
        scheduleInitialLayout();
        const onDocPointerDown = (ev) => {
            try {
                const target = ev.target;
                const inIcon = tooltip && tooltip.contains ? tooltip.contains(target) : false;
                const inPanel = panel && panel.contains ? panel.contains(target) : false;
                if (!inIcon && !inPanel) {
                    _removeTooltipImpl({ clearSelection: false });
                }
            } catch (e) { }
        };
        const onDocKeyDown = (ev) => {
            try { if (ev.key === 'Escape' || ev.key === 'Esc') _removeTooltipImpl({ clearSelection: false }); } catch (e) { }
        };
        document.addEventListener('pointerdown', onDocPointerDown, { passive: true });
        document.addEventListener('keydown', onDocKeyDown, { passive: true });
        tooltip._outsideHandlers = { onDocPointerDown, onDocKeyDown };

        // position icon
        (function setIconPosition() {
            const anchor = resolveAnchorPoint(position);
            const iconSize = 32; const iconHalf = iconSize / 2;
            let left = anchor.pageX - iconHalf; let top = anchor.pageY - iconHalf;
            const selectionRect = getSelectionRect();
            if (selectionRect) {
                const iconRect = { left, top, right: left + iconSize, bottom: top + iconSize };
                const overlap = !(iconRect.right < selectionRect.left || iconRect.left > selectionRect.right || iconRect.bottom < selectionRect.top || iconRect.top > selectionRect.bottom);
                if (overlap) {
                    const gap = 8;
                    const candidates = [
                        { left: selectionRect.right + gap, top: selectionRect.top },
                        { left: selectionRect.left - iconSize - gap, top: selectionRect.top },
                        { left: selectionRect.left, top: selectionRect.top - iconSize - gap },
                        { left: selectionRect.left, top: selectionRect.bottom + gap }
                    ];
                    let best = null;
                    for (const candidate of candidates) {
                        const clamped = clampToViewport(candidate.left, candidate.top, iconSize, iconSize, 8);
                        const adjustment = Math.abs(clamped.left - candidate.left) + Math.abs(clamped.top - candidate.top);
                        if (!best || adjustment < best.adjustment) { best = { left: clamped.left, top: clamped.top, adjustment }; if (adjustment === 0) break; }
                    }
                    if (best) { left = best.left; top = best.top; }
                }
            }
            const finalPos = clampToViewport(left, top, iconSize, iconSize, 8);
            tooltip.style.left = finalPos.left + 'px'; tooltip.style.top = finalPos.top + 'px';
        })();

        tooltip.icon = icon; tooltip.panel = panel; tooltip.statusSpan = statusSpan; tooltip.resultBlock = resultBlock; tooltip.autoTranslateCheckbox = autoTranslateCheckbox; tooltip._headerRow = headerRow;

        // expand & translate
        const expandAndTranslate = () => {
            if (tooltip.dataset.isExpanded === 'true') return;
            tooltip.dataset.isExpanded = 'true';
            if (!panel.parentNode) {
                try { document.body.appendChild(panel); } catch (e) { }
            }
            panel.style.display = 'flex';
            panel.style.visibility = 'hidden';
            icon.style.display = 'none';
            panel.style.pointerEvents = 'auto';
            icon.style.pointerEvents = 'none';
            tooltip.style.pointerEvents = 'none';
            panel.style.opacity = '1'; // force visible
            try { panel.classList.add('etr-panel-show'); } catch (e) { }
            scheduleSplitterLayout();

            // keep original and think collapsed by default; user can open when needed

            const panelRect = panel.getBoundingClientRect();
            const panelWidth = panelRect.width || savedPanelSize.width;
            const panelHeight = panelRect.height || savedPanelSize.height;
            const margin = 12; const anchor = resolveAnchorPoint(position); const selectionRect = getSelectionRect();

            const candidatePositions = [];
            if (selectionRect) {
                const centerLeft = selectionRect.left + (selectionRect.width - panelWidth) / 2;
                // Prefer left-of-selection first for better comparison UX
                candidatePositions.push({ left: selectionRect.left - panelWidth - margin, top: selectionRect.top });
                candidatePositions.push({ left: centerLeft, top: selectionRect.bottom + margin });
                candidatePositions.push({ left: centerLeft, top: selectionRect.top - panelHeight - margin });
                candidatePositions.push({ left: selectionRect.right + margin, top: selectionRect.top });
            }
            candidatePositions.push({ left: anchor.pageX + margin, top: anchor.pageY + margin });
            candidatePositions.push({ left: anchor.pageX - panelWidth - margin, top: anchor.pageY + margin });
            candidatePositions.push({ left: anchor.pageX + margin, top: anchor.pageY - panelHeight - margin });
            candidatePositions.push({ left: anchor.pageX - panelWidth - margin, top: anchor.pageY - panelHeight - margin });

            let bestPlacement = null; let bestAdjustment = Number.POSITIVE_INFINITY;
            const fallback = clampToViewport(anchor.pageX + margin, anchor.pageY + margin, panelWidth, panelHeight, margin);
            for (const pos of candidatePositions) {
                const clamped = clampToViewport(pos.left, pos.top, panelWidth, panelHeight, margin);
                const adjustment = Math.abs(clamped.left - pos.left) + Math.abs(clamped.top - pos.top);
                if (adjustment < bestAdjustment) { bestAdjustment = adjustment; bestPlacement = clamped; if (adjustment === 0) break; }
            }
            if (!bestPlacement) bestPlacement = fallback;

            if (savedPanelPos && typeof savedPanelPos.left === 'number' && typeof savedPanelPos.top === 'number') {
                try {
                    // best-effort visibility check
                    const clampedSaved = clampToViewport(savedPanelPos.left, savedPanelPos.top, panelWidth, panelHeight, margin);
                    const savedAdjustment = Math.abs(clampedSaved.left - savedPanelPos.left) + Math.abs(clampedSaved.top - savedPanelPos.top);
                    if (savedAdjustment < 120) bestPlacement = clampedSaved;
                } catch (e) { }
            }

            panel.style.left = bestPlacement.left + 'px';
            panel.style.top = bestPlacement.top + 'px';
            panel.style.visibility = 'visible';
            scheduleSplitterLayout();

            const handleResize = (entries) => {
                if (!entries || !entries[0]) return;
                const newSize = entries[0].contentRect;
                savedPanelSize.width = newSize.width; savedPanelSize.height = newSize.height;
                savePanelSizeDebounced(savedPanelSize);
                scheduleSplitterLayout();
            };

            const resizeObserver = new ResizeObserver(handleResize);
            resizeObserver.observe(panel); tooltip._resizeObserver = resizeObserver;

            // dragging
            let dragging = false; let dragStart = { x: 0, y: 0 }; let startPos = { left: 0, top: 0 };
            const onPointerDown = (ev) => {
                try { if (ev.button && ev.button !== 0) return; } catch (e) { }
                dragging = true;
                dragStart = { x: ev.pageX, y: ev.pageY };
                const rect = panel.getBoundingClientRect();
                startPos = {
                    left: rect.left + (window.scrollX || window.pageXOffset),
                    top: rect.top + (window.scrollY || window.pageYOffset)
                };
                document.addEventListener('pointermove', onPointerMove, { passive: false });
                document.addEventListener('pointerup', onPointerUp, { passive: true });
                ev.preventDefault();
            };
            const onPointerMove = (ev) => {
                if (!dragging) return;
                ev.preventDefault();
                const dx = ev.pageX - dragStart.x;
                const dy = ev.pageY - dragStart.y;
                const rect = panel.getBoundingClientRect();
                const candidateLeft = startPos.left + dx;
                const candidateTop = startPos.top + dy;
                const clamped = clampToViewport(candidateLeft, candidateTop, rect.width, rect.height, 12);
                panel.style.left = clamped.left + 'px';
                panel.style.top = clamped.top + 'px';
            };
            const onPointerUp = (ev) => {
                if (!dragging) return;
                dragging = false;
                document.removeEventListener('pointermove', onPointerMove);
                document.removeEventListener('pointerup', onPointerUp);
                try {
                    const rect = panel.getBoundingClientRect();
                    const left = rect.left + (window.scrollX || window.pageXOffset);
                    const top = rect.top + (window.scrollY || window.pageYOffset);
                    const clamped = clampToViewport(left, top, rect.width, rect.height, 12);
                    savedPanelPos = { left: clamped.left, top: clamped.top };
                    panel.style.left = clamped.left + 'px';
                    panel.style.top = clamped.top + 'px';
                    savePanelPosDebounced(savedPanelPos);
                } catch (e) { }
            };
            try {
                headerRow.style.cursor = 'move';
                headerRow.addEventListener('pointerdown', onPointerDown);
                tooltip._dragHandlers = { onPointerDown, onPointerMove, onPointerUp };
            } catch (e) { }

            // start translation via translate module
            try { if (translate && typeof translate.startTranslation === 'function') translate.startTranslation(tooltip, { thinkPre, thinkDetails: null }); else if (window.etr_translate && typeof window.etr_translate.startTranslation === 'function') window.etr_translate.startTranslation(tooltip, { thinkPre, thinkDetails: null }); } catch (e) { console.warn('启动翻译失败', e); }
        };

        icon.onclick = expandAndTranslate;
        // Only expand if explicitly requested by caller (isExpanded) or via icon click.
        try {
            if (isExpanded) expandAndTranslate();
        } catch (e) { }
        autoTranslateCheckbox.onchange = (e) => {
            isAutoTranslateEnabled = e.target.checked;
            try { storageSet('sync', { isAutoTranslateEnabled }); } catch (err) { try { storageSetFallback({ isAutoTranslateEnabled }); } catch (ee) { } }
        };

        const updateCopyBtnState = () => {
            try {
                const hasResult = resultBlock && resultBlock.textContent && resultBlock.textContent.trim().length > 0;
                const hasThink = thinkPre && thinkPre.textContent && thinkPre.textContent.trim().length > 0;
                copyBtn.disabled = !(hasResult || hasThink);
                downloadBtn.disabled = !hasThink;
            } catch (e) { }
        };
        try { if (thinkPre) thinkPre._updateCopyBtn = updateCopyBtnState; } catch (e) { }
        updateCopyBtnState();

        copyBtn.addEventListener('click', async () => {
            let txt = '';
            try { if (resultBlock && resultBlock.textContent && resultBlock.textContent.trim().length > 0) txt = resultBlock.textContent; else if (thinkPre && thinkPre.textContent) txt = thinkPre.textContent; } catch (e) { txt = ''; }
            if (!txt) return;
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(txt);
                else { const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.left = '-9999px'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
                statusSpan.textContent = '已复制到剪贴板'; statusSpan.style.color = '#188038'; setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 1200);
            } catch (err) { statusSpan.textContent = '复制失败: ' + (err && err.message ? err.message : String(err)); statusSpan.style.color = '#d93025'; setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 2000); }
        });

        downloadBtn.addEventListener('click', () => {
            const txt = (thinkPre && thinkPre.textContent) ? thinkPre.textContent : '';
            if (!txt) return;
            try { const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `etr-think-${Date.now()}.txt`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); statusSpan.textContent = '已开始下载'; statusSpan.style.color = '#188038'; setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 1200); } catch (err) { statusSpan.textContent = '下载失败: ' + (err && err.message ? err.message : String(err)); statusSpan.style.color = '#d93025'; setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 2000); }
        });

        return tooltip;
    }

    function _removeTooltipImpl(options = {}) {
        const { clearSelection = false } = options || {};
        const existing = document.getElementById('etranslate-tooltip');
        if (existing) {
            try {
                if (existing.isTranslating) {
                    console.log('正在移除正在翻译的 tooltip');
                }
            } catch (e) { }
            try {
                if (existing._resizeObserver) {
                    try { existing._resizeObserver.disconnect(); } catch (e) { }
                    existing._resizeObserver = null;
                }
            } catch (e) { }
            try {
                if (existing._headerRow && existing._dragHandlers) {
                    try { existing._headerRow.removeEventListener('pointerdown', existing._dragHandlers.onPointerDown); } catch (e) { }
                    try { document.removeEventListener('pointermove', existing._dragHandlers.onPointerMove); } catch (e) { }
                    try { document.removeEventListener('pointerup', existing._dragHandlers.onPointerUp); } catch (e) { }
                    existing._dragHandlers = null;
                }
            } catch (e) { }
            try {
                // clear any inline handlers and references to help GC
                if (existing.icon) {
                    try { existing.icon.onclick = null; existing.icon.onmouseover = null; existing.icon.onmouseout = null; } catch (e) { }
                    existing.icon = null;
                }
                if (existing.panel) {
                    try {
                        if (existing.panel.parentNode) existing.panel.parentNode.removeChild(existing.panel);
                    } catch (e) { try { existing.panel.remove(); } catch (ee) { } }
                    try {
                        existing.panel.style.display = 'none';
                        existing.panel.style.visibility = 'hidden';
                    } catch (e) { }
                    try { existing.panel.classList.remove('etr-panel-show'); } catch (e) { }
                    try { existing.panel._someRef = null; } catch (e) { }
                    existing.panel = null;
                }
            } catch (e) { }
            try {
                if (existing._splitterHandlers) {
                    const { splitterHandle, onSplitterMouseDown, onSplitterMouseMove, onSplitterMouseUp, onSplitterDblClick, onSplitterKeyDown, setNoSelectState } = existing._splitterHandlers;
                    if (splitterHandle) {
                        try { splitterHandle.removeEventListener('mousedown', onSplitterMouseDown); } catch (e) { }
                        try { splitterHandle.removeEventListener('dblclick', onSplitterDblClick); } catch (e) { }
                        try { splitterHandle.removeEventListener('keydown', onSplitterKeyDown); } catch (e) { }
                    }
                    try { document.removeEventListener('mousemove', onSplitterMouseMove, true); } catch (e) { }
                    try { document.removeEventListener('mouseup', onSplitterMouseUp, true); } catch (e) { }
                    if (typeof setNoSelectState === 'function') {
                        try { setNoSelectState(false); } catch (e) { }
                    }
                    existing._splitterHandlers = null;
                }
            } catch (e) { }
            try {
                if (existing._outsideHandlers) {
                    try { document.removeEventListener('pointerdown', existing._outsideHandlers.onDocPointerDown); } catch (e) { }
                    try { document.removeEventListener('keydown', existing._outsideHandlers.onDocKeyDown); } catch (e) { }
                    existing._outsideHandlers = null;
                }
            } catch (e) { }
            try { document.body.classList.remove('etr-no-select'); } catch (e) { }
            try { existing.remove(); } catch (e) { }
        }
        if (clearSelection) { try { const s = window.getSelection(); if (s && typeof s.removeAllRanges === 'function') s.removeAllRanges(); } catch (e) { } }
    }

    window.etr_ui = window.etr_ui || {};
    window.etr_ui._createTooltipImpl = _createTooltipImpl;
    try { existing.dataset.isExpanded = 'false'; } catch (e) { }
    window.etr_ui._removeTooltipImpl = _removeTooltipImpl;
    window.etr_ui.createTooltip = function (s, p, e) { return window.etr_ui._createTooltipImpl(s, p, e); };
    window.etr_ui.removeTooltip = function (o) { return window.etr_ui._removeTooltipImpl(o); };

})();
