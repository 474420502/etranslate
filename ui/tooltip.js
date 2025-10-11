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

        const icon = document.createElement('div');
        icon.id = 'etranslate-icon';
        icon.textContent = '译';
        icon.style.cssText = `
            width: 32px; height: 32px; background: hsla(212,72%,59%,0.5); color: rgba(255,255,255,0.7); border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:16px; font-weight:bold; cursor:pointer; box-shadow:0 4px 12px rgba(0,0,0,0.25); user-select:none; transition: transform .2s ease, opacity .15s ease; opacity:.95; border:1px solid rgba(255,255,255,0.06);
        `;
        icon.style.pointerEvents = 'auto';
        icon.onmouseover = () => { icon.style.transform = 'scale(1.1)'; };
        icon.onmouseout = () => { icon.style.transform = 'scale(1.0)'; };
        tooltip.appendChild(icon);

        const panel = document.createElement('div');
        panel.id = 'etranslate-panel';
        panel.style.display = 'none';
        panel.style.position = 'relative';
        panel.style.left = '0'; panel.style.top = '0'; panel.style.transform = 'none';
        panel.style.width = (savedPanelSize && savedPanelSize.width) ? `${savedPanelSize.width}px` : '500px';
        panel.style.height = (savedPanelSize && savedPanelSize.height) ? `${savedPanelSize.height}px` : '480px';
        panel.style.maxWidth = '90vw'; panel.style.minWidth = '300px'; panel.style.minHeight = '200px';
        panel.style.background = '#333'; panel.style.color = 'white'; panel.style.padding = '12px'; panel.style.borderRadius = '6px';
        panel.style.boxShadow = '0 6px 16px rgba(0,0,0,0.35)'; panel.style.textAlign = 'left'; panel.style.resize = 'both'; panel.style.overflow = 'auto'; panel.style.flexDirection = 'column';
        panel.style.pointerEvents = 'auto';

        const headerRow = document.createElement('div');
        headerRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:8px;';
        const title = document.createElement('div'); title.textContent = '划词翻译'; title.style.cssText = 'font-weight:600; flex-shrink:0;';
        const infoRow = document.createElement('div'); infoRow.textContent = ''; infoRow.style.cssText = 'font-size:12px; color:#bbb; white-space:nowrap;';
        tooltip._infoRow = infoRow;
        headerRow.appendChild(title); headerRow.appendChild(infoRow);

        const details = document.createElement('details'); details.style.cssText = 'margin-bottom:10px; flex-shrink:0;';
        const summary = document.createElement('summary'); summary.textContent = '显示原文'; summary.style.cssText = 'cursor:pointer; color:#bbb; font-size:13px;';
        const originalTextDiv = document.createElement('div'); originalTextDiv.textContent = selectedText; originalTextDiv.style.cssText = 'color:#ddd; background:rgba(255,255,255,0.08); padding:6px; border-radius:4px; margin-top:6px; max-height:80px; overflow-y:auto;';
        details.appendChild(summary); details.appendChild(originalTextDiv);

        const resultBlock = document.createElement('div'); resultBlock.style.cssText = 'flex-grow:1; overflow-y:auto; white-space:pre-wrap; line-height:1.5; padding:4px; background:rgba(255,255,255,0.05); border-radius:4px; margin:8px 0;';

        const thinkDetails = document.createElement('details'); thinkDetails.style.cssText = 'margin-top:6px; flex-shrink:0;';
        const thinkSummary = document.createElement('summary'); thinkSummary.textContent = '内部信息 (think)'; thinkSummary.style.cssText = 'cursor:pointer; color:#bbb; font-size:12px;';
        const thinkPre = document.createElement('pre'); thinkPre.style.cssText = 'max-height:120px; overflow:auto; background:rgba(255,255,255,0.03); color:#ddd; padding:6px; border-radius:4px; margin-top:6px; white-space:pre-wrap;';
        thinkPre.textContent = '';
        thinkDetails.appendChild(thinkSummary); thinkDetails.appendChild(thinkPre);

        const thinkToolbar = document.createElement('div'); thinkToolbar.style.cssText = 'display:flex; gap:6px; align-items:center; margin-bottom:6px;';
        const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.textContent = '复制'; copyBtn.dataset.etr = 'copy'; copyBtn.style.cssText = 'padding:4px 8px; font-size:12px; border-radius:4px; background:#555; color:#fff; border:none; cursor:pointer;'; copyBtn.disabled = true;
        const downloadBtn = document.createElement('button'); downloadBtn.type = 'button'; downloadBtn.textContent = '下载日志'; downloadBtn.dataset.etr = 'download'; downloadBtn.style.cssText = 'padding:4px 8px; font-size:12px; border-radius:4px; background:#666; color:#fff; border:none; cursor:pointer;'; downloadBtn.disabled = true;
        thinkToolbar.appendChild(copyBtn); thinkToolbar.appendChild(downloadBtn);
        try { thinkDetails.insertBefore(thinkToolbar, thinkPre); } catch (e) { }
        try { thinkPre._copyBtn = copyBtn; thinkPre._downloadBtn = downloadBtn; } catch (e) { }

        const actionBar = document.createElement('div'); actionBar.style.cssText = 'display:flex; gap:8px; align-items:center; margin-top:10px; border-top:1px solid #555; padding-top:8px; flex-shrink:0;';
        const statusSpan = document.createElement('span'); statusSpan.style.cssText = 'flex:1; font-size:12px; color:#bbb;';
        const autoTranslateLabel = document.createElement('label'); autoTranslateLabel.style.cssText = 'display:flex; align-items:center; gap:6px; font-size:12px; color:#bbb; cursor:pointer;';
        const autoTranslateCheckbox = document.createElement('input'); autoTranslateCheckbox.type = 'checkbox'; autoTranslateCheckbox.checked = !!isAutoTranslateEnabled; autoTranslateLabel.appendChild(autoTranslateCheckbox); autoTranslateLabel.appendChild(document.createTextNode('自动翻译'));
        actionBar.appendChild(statusSpan); actionBar.appendChild(autoTranslateLabel);

        panel.appendChild(headerRow); panel.appendChild(details); panel.appendChild(resultBlock); panel.appendChild(thinkDetails); panel.appendChild(actionBar);
        tooltip.appendChild(panel);

        tooltip.style.cssText = 'position:absolute; z-index:10000; pointer-events:none;';
        icon.style.pointerEvents = 'auto'; panel.style.pointerEvents = 'auto';
        document.body.appendChild(tooltip);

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
            panel.style.display = 'flex'; icon.style.display = 'none'; panel.style.pointerEvents = 'auto'; icon.style.pointerEvents = 'none';
            panel.style.left = '0'; panel.style.top = '0';

            const panelRect = panel.getBoundingClientRect();
            const panelWidth = panelRect.width || savedPanelSize.width;
            const panelHeight = panelRect.height || savedPanelSize.height;
            const margin = 12; const anchor = resolveAnchorPoint(position); const selectionRect = getSelectionRect();

            const candidatePositions = [];
            if (selectionRect) {
                const centerLeft = selectionRect.left + (selectionRect.width - panelWidth) / 2;
                candidatePositions.push({ left: centerLeft, top: selectionRect.bottom + margin });
                candidatePositions.push({ left: centerLeft, top: selectionRect.top - panelHeight - margin });
                candidatePositions.push({ left: selectionRect.right + margin, top: selectionRect.top });
                candidatePositions.push({ left: selectionRect.left - panelWidth - margin, top: selectionRect.top });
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

            tooltip.style.left = bestPlacement.left + 'px'; tooltip.style.top = bestPlacement.top + 'px';

            const handleResize = (entries) => {
                if (!entries || !entries[0]) return;
                const newSize = entries[0].contentRect;
                savedPanelSize.width = newSize.width; savedPanelSize.height = newSize.height;
                savePanelSizeDebounced(savedPanelSize);
            };

            const resizeObserver = new ResizeObserver(handleResize);
            resizeObserver.observe(panel); tooltip._resizeObserver = resizeObserver;

            // dragging
            let dragging = false; let dragStart = { x: 0, y: 0 }; let startPos = { left: 0, top: 0 };
            const onPointerDown = (ev) => {
                try { if (ev.button && ev.button !== 0) return; } catch (e) { }
                dragging = true; dragStart = { x: ev.pageX, y: ev.pageY }; const rect = tooltip.getBoundingClientRect(); startPos = { left: rect.left + (window.scrollX || window.pageXOffset), top: rect.top + (window.scrollY || window.pageYOffset) };
                document.addEventListener('pointermove', onPointerMove, { passive: false }); document.addEventListener('pointerup', onPointerUp, { passive: true }); ev.preventDefault();
            };
            const onPointerMove = (ev) => { if (!dragging) return; ev.preventDefault(); const dx = ev.pageX - dragStart.x; const dy = ev.pageY - dragStart.y; const rect = tooltip.getBoundingClientRect(); const candidateLeft = startPos.left + dx; const candidateTop = startPos.top + dy; const clamped = clampToViewport(candidateLeft, candidateTop, rect.width, rect.height, 12); tooltip.style.left = clamped.left + 'px'; tooltip.style.top = clamped.top + 'px'; };
            const onPointerUp = (ev) => { if (!dragging) return; dragging = false; document.removeEventListener('pointermove', onPointerMove); document.removeEventListener('pointerup', onPointerUp); try { const rect = tooltip.getBoundingClientRect(); const left = rect.left + (window.scrollX || window.pageXOffset); const top = rect.top + (window.scrollY || window.pageYOffset); const clamped = clampToViewport(left, top, rect.width, rect.height, 12); savedPanelPos = { left: clamped.left, top: clamped.top }; tooltip.style.left = clamped.left + 'px'; tooltip.style.top = clamped.top + 'px'; savePanelPosDebounced(savedPanelPos); } catch (e) { } };
            try { headerRow.style.cursor = 'move'; headerRow.addEventListener('pointerdown', onPointerDown); tooltip._dragHandlers = { onPointerDown, onPointerMove, onPointerUp }; } catch (e) { }

            // start translation via translate module
            try { if (translate && typeof translate.startTranslation === 'function') translate.startTranslation(tooltip, { thinkPre, thinkDetails }); else if (window.etr_translate && typeof window.etr_translate.startTranslation === 'function') window.etr_translate.startTranslation(tooltip, { thinkPre, thinkDetails }); } catch (e) { console.warn('启动翻译失败', e); }
        };

        icon.onclick = expandAndTranslate;
        if (isExpanded) expandAndTranslate();
        autoTranslateCheckbox.onchange = (e) => {
            isAutoTranslateEnabled = e.target.checked;
            try { storageSet('sync', { isAutoTranslateEnabled }); } catch (err) { try { storageSetFallback({ isAutoTranslateEnabled }); } catch (ee) { } }
        };

        const updateCopyBtnState = () => {
            try {
                const hasResult = resultBlock && resultBlock.textContent && resultBlock.textContent.trim().length > 0;
                const hasThink = thinkPre && thinkPre.textContent && thinkPre.textContent.trim().length > 0;
                copyBtn.disabled = !(hasResult || hasThink);
            } catch (e) { }
        };
        try { if (thinkPre) thinkPre._updateCopyBtn = updateCopyBtnState; } catch (e) { }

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
                    try { existing.panel._someRef = null; } catch (e) { }
                    existing.panel = null;
                }
            } catch (e) { }
            try { existing.remove(); } catch (e) { }
        }
        if (clearSelection) { try { const s = window.getSelection(); if (s && typeof s.removeAllRanges === 'function') s.removeAllRanges(); } catch (e) { } }
    }

    window.etr_ui = window.etr_ui || {};
    window.etr_ui._createTooltipImpl = _createTooltipImpl;
    window.etr_ui._removeTooltipImpl = _removeTooltipImpl;
    window.etr_ui.createTooltip = function (s, p, e) { return window.etr_ui._createTooltipImpl(s, p, e); };
    window.etr_ui.removeTooltip = function (o) { return window.etr_ui._removeTooltipImpl(o); };

})();
