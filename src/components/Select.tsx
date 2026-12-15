import React, { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { PopupOwner } from './PopupOwner';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { ICON_STROKE } from './Icons';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  muted?: boolean;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  id?: string;
  size?: 'sm' | 'md';
  placement?: 'auto' | 'top' | 'bottom';
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  triggerIcon?: React.ReactNode;
}

interface PopupCoords {
  top: number;
  left: number;
  width: number;
  openAbove: boolean;
  maxHeight: number;
}

/**
 * Custom accessible, portal-positioned, theme-aware Select dropdown.
 * Ensures dark, light, sepia, velvet, and high-contrast themes render cohesive
 * dropdown menus without OS white popup flashes or parent overflow clipping.
 */
export const Select: React.FC<SelectProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  id,
  size = 'md',
  placement = 'auto',
  disabled = false,
  className = '',
  placeholder = 'Select…',
  triggerIcon,
}) => {
  const autoId = useId();
  const owner = useContext(PopupOwner);
  const listboxId = `${autoId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastKeyCommitRef = useRef<number>(0);
  const committedOnMouseDownRef = useRef<boolean>(false);

  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === value)),
  );
  const [coords, setCoords] = useState<PopupCoords | null>(null);

  const selectedOption = options.find((o) => o.value === value) ?? null;
  const iconOnly = Boolean(triggerIcon);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Match trigger width without overflowing small viewports
    const desiredWidth = Math.min(Math.max(rect.width, iconOnly ? 300 : 124), Math.max(124, vw - 16));
    // A narrow icon trigger leaves enough room to keep the toolbar accessible beside the menu.
    if (iconOnly && rect.left >= desiredWidth + 26) {
      const maxHeight = Math.min(272, vh - 16);
      setCoords({
        left: rect.left - desiredWidth - 18,
        top: Math.max(8, Math.min(rect.top, vh - maxHeight - 8)),
        width: desiredWidth, maxHeight, openAbove: false,
      });
      return;
    }
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const estHeight = Math.min(264, options.length * 36 + 12);

    let openAbove = false;
    if (placement === 'top') {
      openAbove = true;
    } else if (placement === 'auto') {
      openAbove = spaceBelow < Math.min(estHeight, 180) && spaceAbove > spaceBelow;
    }

    const maxHeight = Math.max(
      64,
      Math.min(272, Math.floor(openAbove ? spaceAbove - 6 : spaceBelow - 6)),
    );
    const clampedLeft = Math.max(8, Math.min(rect.left, vw - desiredWidth - 8));

    setCoords({
      top: openAbove ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      width: desiredWidth,
      openAbove,
      maxHeight,
    });
  }, [options.length, placement, iconOnly]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = options.findIndex((o) => o.value === value);
    setHighlightedIndex(idx >= 0 ? idx : 0);
  }, [open, options, value, updatePosition]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    // Close menu immediately on outer page scroll or mouse-wheel outside the listbox
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };

    const onResize = () => setOpen(false);

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('wheel', onWheel, { passive: true, capture: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const activeEl = menuRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`,
    );
    const menu = menuRef.current;
    if (activeEl && menu) {
      const top = activeEl.offsetTop;
      const bottom = top + activeEl.offsetHeight;
      if (top < menu.scrollTop) menu.scrollTop = top;
      else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
    }
  }, [open, highlightedIndex]);

  const commit = useCallback(
    (nextValue: string, fromKeyboard = false) => {
      if (fromKeyboard) {
        lastKeyCommitRef.current = Date.now();
      }
      setOpen(false);
      onChange(nextValue);
      triggerRef.current?.focus({ preventScroll: true });
    },
    [onChange],
  );

  const handleTriggerClick = () => {
    if (disabled) return;
    // Ignore duplicate synthetic click fired right after keyboard Enter/Space commit
    if (Date.now() - lastKeyCommitRef.current < 160) return;
    setOpen((o) => !o);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setHighlightedIndex((i) => Math.min(options.length - 1, i + 1));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setHighlightedIndex((i) => Math.max(0, i - 1));
      }
    } else if (e.key === 'Home' && open) {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === 'End' && open) {
      e.preventDefault();
      setHighlightedIndex(Math.max(0, options.length - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (!open) {
        lastKeyCommitRef.current = Date.now();
        setOpen(true);
      } else if (options[highlightedIndex]) {
        commit(options[highlightedIndex].value, true);
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Tab' && open) {
      setOpen(false);
    }
  };

  return (
    <div className={`ruvie-select ${size === 'sm' ? 'ruvie-select-sm' : ''} ${className}`.trim()}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        disabled={disabled}
        className={`ruvie-select-trigger${open ? ' is-open' : ''}`}
        onClick={handleTriggerClick}
        onKeyDown={handleKeyDown}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (open && next && !menuRef.current?.contains(next) && !triggerRef.current?.contains(next)) {
            setOpen(false);
          }
        }}
      >
        {triggerIcon ?? (
          <>
            <span className="ruvie-select-value">
              {selectedOption ? selectedOption.label : placeholder}
            </span>
            <ChevronDown
              size={14}
              strokeWidth={ICON_STROKE}
              className="ruvie-select-chevron"
              aria-hidden="true"
            />
          </>
        )}
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            data-popup-owner={owner}
            aria-label={ariaLabel}
            className={`ruvie-select-menu${coords.openAbove ? ' is-above' : ''}`}
            style={{
              position: 'fixed',
              top: coords.openAbove ? undefined : coords.top,
              bottom: coords.openAbove ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
            }}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={opt.value || '__empty__'}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={isSelected}
                  data-muted={opt.muted && !isSelected || undefined}
                  aria-description={opt.description}
                  data-option-index={idx}
                  className={`ruvie-select-option${isSelected ? ' is-selected' : ''}${
                    isHighlighted ? ' is-highlighted' : ''
                  }`}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    committedOnMouseDownRef.current = true;
                    commit(opt.value, false);
                  }}
                  onClick={() => {
                    if (committedOnMouseDownRef.current) {
                      committedOnMouseDownRef.current = false;
                      return;
                    }
                    commit(opt.value, false);
                  }}
                >
                  <span className="ruvie-select-option-label">{opt.label}</span>
                  {isSelected && (
                    <Check
                      size={14}
                      strokeWidth={ICON_STROKE}
                      className="ruvie-select-check"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>,
          document.fullscreenElement instanceof HTMLElement
            ? document.fullscreenElement
            : triggerRef.current?.closest('dialog[open]') ?? document.body,
        )}
    </div>
  );
};
