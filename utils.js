(function () {
    // Shared utilities for content script. Exposed as window.etr_utils
    const lastMouse = { x: 0, y: 0, t: 0 };

    function throttle(func, limit) {
        let inThrottle;
        return function executedFunction(...args) {
            if (!inThrottle) {
                func.apply(this, args);
                inThrottle = true;
                setTimeout(() => inThrottle = false, limit);
            }
        };
    }

    function debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            clearTimeout(timeout);
            timeout = setTimeout(() => {
                timeout = null;
                func.apply(this, args);
            }, wait);
        };
    }

    function getViewportState() {
        const doc = document.documentElement || document.body || { clientWidth: window.innerWidth, clientHeight: window.innerHeight };
        const vw = Math.max(window.innerWidth || 0, doc.clientWidth || 0);
        const vh = Math.max(window.innerHeight || 0, doc.clientHeight || 0);
        const sx = window.scrollX != null ? window.scrollX : (window.pageXOffset != null ? window.pageXOffset : doc.scrollLeft || 0);
        const sy = window.scrollY != null ? window.scrollY : (window.pageYOffset != null ? window.pageYOffset : doc.scrollTop || 0);
        return { vw, vh, sx, sy };
    }

    function clampToViewport(candidateLeft, candidateTop, width, height, margin = 10) {
        const { vw, vh, sx, sy } = getViewportState();
        const safeWidth = Math.max(0, vw - margin * 2);
        const safeHeight = Math.max(0, vh - margin * 2);

        let left = candidateLeft;
        let top = candidateTop;

        if (width >= safeWidth) {
            left = sx + margin;
        } else {
            const minLeft = sx + margin;
            const maxLeft = sx + vw - width - margin;
            left = Math.max(minLeft, Math.min(left, maxLeft));
        }

        if (height >= safeHeight) {
            top = sy + margin;
        } else {
            const minTop = sy + margin;
            const maxTop = sy + vh - height - margin;
            top = Math.max(minTop, Math.min(top, maxTop));
        }

        return { left, top };
    }

    function isRectFullyVisible(left, top, width, height, margin = 10) {
        const { vw, vh, sx, sy } = getViewportState();
        const minLeft = sx + margin;
        const minTop = sy + margin;
        const maxLeft = sx + vw - width - margin;
        const maxTop = sy + vh - height - margin;
        if (width > vw - margin * 2 || height > vh - margin * 2) {
            return false;
        }
        return left >= minLeft && top >= minTop && left <= maxLeft && top <= maxTop;
    }

    function getSelectionRect() {
        try {
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0) return null;
            const rect = sel.getRangeAt(0).getBoundingClientRect();
            if (!rect || (!rect.width && !rect.height)) return null;
            const { sx, sy } = getViewportState();
            return {
                left: rect.left + sx,
                top: rect.top + sy,
                right: rect.right + sx,
                bottom: rect.bottom + sy,
                width: rect.width,
                height: rect.height
            };
        } catch (e) {
            return null;
        }
    }

    function resolveAnchorPoint(position) {
        if (position && typeof position.pageX === 'number' && typeof position.pageY === 'number') {
            return { pageX: position.pageX, pageY: position.pageY };
        }
        const selectionRect = getSelectionRect();
        if (selectionRect) {
            return {
                pageX: selectionRect.left + selectionRect.width / 2,
                pageY: selectionRect.top + selectionRect.height / 2
            };
        }
        if (lastMouse && typeof lastMouse.x === 'number' && typeof lastMouse.y === 'number') {
            return { pageX: lastMouse.x, pageY: lastMouse.y };
        }
        const { vw, vh, sx, sy } = getViewportState();
        return { pageX: sx + vw / 2, pageY: sy + vh / 2 };
    }

    function getSelectedText() {
        try {
            const selection = window.getSelection();
            return selection ? selection.toString().trim() : '';
        } catch (e) {
            return '';
        }
    }

    function isInteractiveElement(target) {
        if (!target || !target.closest) return false;
        const interactiveSelector = 'a, button, input, textarea, select, [contenteditable="true"], [role="button"], [onclick]';
        return !!target.closest(interactiveSelector);
    }

    // keep last mouse updated (used by anchor resolution)
    document.addEventListener('mousemove', throttle((e) => {
        lastMouse.x = e.pageX;
        lastMouse.y = e.pageY;
        lastMouse.t = performance.now();
    }, 50), { passive: true });

    window.etr_utils = {
        throttle,
        debounce,
        getViewportState,
        clampToViewport,
        isRectFullyVisible,
        getSelectionRect,
        resolveAnchorPoint,
        getSelectedText,
        isInteractiveElement,
        lastMouse
    };
})();
