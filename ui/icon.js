// ui/icon.js - encapsulates the floating translate icon UI
(function () {
    function createIcon(options = {}) {
        const {
            id = 'etranslate-icon',
            label = '译',
            expanded = false
        } = options;

        const icon = document.createElement('div');
        icon.id = id;
        icon.textContent = label;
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
            transition: transform 0.2s ease, opacity 0.15s ease, box-shadow 0.2s ease, background 0.2s ease;
            opacity: 0.95;
            font-family: 'Noto Sans SC','Microsoft YaHei','PingFang SC',sans-serif;
            pointer-events: auto;
            position: absolute;
            z-index: 2147483647;
            left: -9999px;
            top: -9999px;
        `;

        let isHovering = false;
        let isExpanded = !!expanded;
        let clickHandler = null;
        let clickListener = null;

        const applyRestState = () => {
            icon.style.background = isHovering ? 'hsla(212,72%,59%,0.72)' : 'hsla(212,72%,59%,0.55)';
            icon.style.boxShadow = isHovering ? '0 8px 20px rgba(0,0,0,0.28)' : '0 4px 12px rgba(0,0,0,0.25)';
            if (isExpanded) {
                icon.style.transform = isHovering ? 'scaleY(-1) scale(1.08)' : 'scaleY(-1)';
            } else {
                icon.style.transform = isHovering ? 'scale(1.08)' : 'scale(1)';
            }
        };

        const handleMouseOver = () => {
            isHovering = true;
            applyRestState();
        };

        const handleMouseOut = () => {
            isHovering = false;
            applyRestState();
        };

        icon.addEventListener('mouseover', handleMouseOver);
        icon.addEventListener('mouseout', handleMouseOut);

        const setExpanded = (expandedState) => {
            isExpanded = !!expandedState;
            if (isExpanded) {
                icon.setAttribute('aria-pressed', 'true');
                icon.dataset.etrExpanded = 'true';
            } else {
                icon.removeAttribute('aria-pressed');
                delete icon.dataset.etrExpanded;
            }
            applyRestState();
        };

        const setClickHandler = (handler) => {
            // remove previous listener if set
            try {
                if (clickListener) {
                    icon.removeEventListener('click', clickListener);
                    clickListener = null;
                }
            } catch (e) { }
            clickHandler = typeof handler === 'function' ? handler : null;
            if (clickHandler) {
                clickListener = (ev) => { try { clickHandler(ev); } catch (err) { console.warn('icon click handler error', err); } };
                icon.addEventListener('click', clickListener);
            }
        };

        const setPosition = (left, top) => {
            if (typeof left === 'number') {
                icon.style.left = `${left}px`;
            }
            if (typeof top === 'number') {
                icon.style.top = `${top}px`;
            }
        };

        const destroy = () => {
            icon.removeEventListener('mouseover', handleMouseOver);
            icon.removeEventListener('mouseout', handleMouseOut);
            clickHandler = null;
            try { if (clickListener) { icon.removeEventListener('click', clickListener); clickListener = null; } } catch (e) { }
            if (icon.parentNode) {
                icon.parentNode.removeChild(icon);
            }
        };

        setExpanded(isExpanded);

        return {
            element: icon,
            setExpanded,
            setClickHandler,
            setPosition,
            destroy
        };
    }

    window.etr_ui_icon = window.etr_ui_icon || {};
    window.etr_ui_icon.createIcon = createIcon;
})();
